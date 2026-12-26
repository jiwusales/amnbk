(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const video = $('video'), status = $('status'), start = $('start'), photo = $('photo'), file = $('file'), box = $('cameraBox');
  const endpoint = 'https://jiwu-mac-relay.jiwusales.workers.dev/functions/v1/jiwu-admin-test';
  let session = null, busy = false, unloading = false;
  function message(text, state='') { status.textContent = text; status.dataset.state = state; }
  function stopCamera() {
    const old = session; session = null;
    if (old) {
      try { old.controls?.stop(); } catch {}
      old.stream?.getTracks().forEach(track => track.stop());
    }
    video.srcObject = null; box.hidden = true;
  }
  function buttons(visible) { start.hidden = photo.hidden = !visible; start.disabled = photo.disabled = busy; }
  function reader() {
    // Use the 1D reader only, never the generic multi-format QR decoder.
    const Reader = window.ZXingBrowser?.BrowserMultiFormatOneDReader;
    if (!Reader) throw Error('條碼辨識載入失敗，請重新整理');
    return new Reader();
  }
  async function add(result) {
    if (busy || unloading) return;
    // ZXing BarcodeFormat enum: only linear 1D symbologies, no 2D QR/DataMatrix/PDF417.
    if (![1,2,3,4,6,7,8,12,13,14,15,16].includes(result.getBarcodeFormat())) return;
    const code = String(result.getText() ?? '').trim();
    if (!code || code.length > 128 || /[\x00-\x1f\x7f]/.test(code)) return;
    busy = true; stopCamera(); buttons(false); message('已辨識條碼，加入購物車中…');
    try {
      const url = new URL(endpoint);
      url.searchParams.set('id', code); url.searchParams.set('format', 'text');
      // Exactly the existing shortcut action, once per deliberate scan; no automatic retry.
      const res = await fetch(url, {cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
      const text = await res.text();
      if (!res.ok || !text.startsWith('✅')) {
        message(text.startsWith('❌') ? text : '無法確認加入結果，請先查看購物車。', 'error');
      } else message(text, 'success');
    } catch {
      message('連線中斷，請先確認購物車再重新掃描，避免重複加入。', 'error');
    } finally { busy = false; buttons(true); start.textContent = '再掃一件'; }
  }
  async function scan() {
    if (busy || unloading || session) return;
    buttons(false); message('正在開啟相機…');
    const token = {}; session = token;
    try {
      const decoder = reader();
      if (!navigator.mediaDevices?.getUserMedia) throw Error('此瀏覽器不支援相機');
      const stream = await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});
      if (session !== token || unloading) { stream.getTracks().forEach(t=>t.stop()); return; }
      token.stream = stream; box.hidden = false; message('對準商品條碼');
      const track = stream.getVideoTracks()[0];
      try {
        if (track.getCapabilities?.().focusMode?.includes('continuous')) await track.applyConstraints({advanced:[{focusMode:'continuous'}]});
      } catch {}
      const controls = await decoder.decodeFromStream(stream, video, (result, _, activeControls) => {
        if (!result || session !== token || busy) return;
        token.controls = activeControls;
        void add(result);
      });
      if (session === token) token.controls = controls; else controls.stop();
    } catch (err) {
      if (session !== token) return;
      stopCamera(); message(err.name === 'NotAllowedError' ? '請允許相機，或改用拍照掃碼' : '無法開啟相機，可重新掃描或拍照掃碼', 'error'); buttons(true);
    }
  }
  video.addEventListener('click', async () => {
    const track = session?.stream?.getVideoTracks()[0]; if (!track) return;
    try {
      const modes = track.getCapabilities?.().focusMode || [];
      if (modes.includes('single-shot')) {
        await track.applyConstraints({advanced:[{focusMode:'single-shot'}]});
        if (modes.includes('continuous')) setTimeout(()=>{if(session?.stream?.getVideoTracks()[0]===track)track.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(()=>{});},650);
      }
    } catch {}
  });
  start.onclick = scan;
  photo.onclick = () => { if (!busy) { stopCamera(); file.click(); } };
  file.onchange = async () => {
    const selected = file.files[0]; file.value = '';
    if (!selected || busy || unloading) return;
    stopCamera(); busy = true; buttons(false); message('辨識條碼中…');
    const url = URL.createObjectURL(selected);
    let found;
    try { found = await reader().decodeFromImageUrl(url); } catch {}
    finally { URL.revokeObjectURL(url); busy = false; }
    if (unloading) return;
    if (found) { await add(found); if (!busy && start.hidden) buttons(true); }
    else { message('未掃到商品條碼，請重新掃描。', 'error'); buttons(true); }
  };
  addEventListener('pagehide', () => { unloading=true; stopCamera(); });
  addEventListener('pageshow', e=> { if(e.persisted){unloading=false; buttons(true); if(!busy)message('請按重新掃描');} });
  void scan();
})();
