(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const video = $('video'), status = $('status'), start = $('start'), photo = $('photo'), file = $('file'), box = $('cameraBox'), lens = $('lens');
  const endpoint = 'https://jiwu-mac-relay.jiwusales.workers.dev/functions/v1/jiwu-admin-test';
  let session = null, busy = false, unloading = false, preferredDevice = null;
  function message(text, state='') { status.textContent = text; status.dataset.state = state; }
  function stopCamera() {
    const old = session; session = null;
    if (old) {
      try { old.controls?.stop(); } catch {}
      old.stream?.getTracks().forEach(track => track.stop());
    }
    video.srcObject = null; box.hidden = true; lens.hidden = true;
  }
  function buttons(visible) { start.hidden = photo.hidden = !visible; start.disabled = photo.disabled = busy; lens.hidden = true; }
  function capabilities(track) { try { return track?.getCapabilities?.() || {}; } catch { return {}; } }
  async function applyFocus(track,mode,point,distance) {
    if(!track?.applyConstraints)return false;
    const base=track.getConstraints?.()||{};
    const advanced=(base.advanced||[]).map(({focusMode,focusDistance,pointsOfInterest,...rest})=>rest);
    const settings={focusMode:mode};
    if(point)settings.pointsOfInterest=[point];
    if(Number.isFinite(distance))settings.focusDistance=distance;
    try{await track.applyConstraints({...base,advanced:[...advanced,settings]});}
    catch(error){if(!point)throw error;delete settings.pointsOfInterest;await track.applyConstraints({...base,advanced:[...advanced,settings]});}
    return true;
  }
  async function steadyFocus(token,point=null,tapped=false) {
    const track=token?.stream?.getVideoTracks()[0],modes=capabilities(track).focusMode||[];
    if(!track||token.focusing||session!==token||busy||unloading)return false;
    token.focusing=true;
    try{
      
      if(modes.includes('manual')&&modes.includes('continuous')&&Number.isFinite(track.getSettings?.().focusDistance)){
        if(tapped)await applyFocus(track,'continuous',point);
        await new Promise(resolve=>setTimeout(resolve,650));
        if(session!==token||busy||unloading)return false;
        const distance=track.getSettings?.().focusDistance;
        if(Number.isFinite(distance))return await applyFocus(track,'manual',null,distance);
      }
      if(modes.includes('single-shot'))return await applyFocus(track,'single-shot',point);
  if(tapped&&modes.includes('continuous')&&point)return await applyFocus(track,'continuous',point);
      return false;
    }finally{token.focusing=false;}
  }
  async function rearLenses(track) {
    const all = await navigator.mediaDevices.enumerateDevices?.() || [];
    const active = track.getSettings?.().deviceId;
    // Only offer other explicitly rear-facing lenses. Do not switch to the selfie camera.
    return all.filter(d => d.kind === 'videoinput' && d.deviceId &&
      (d.deviceId === active || /back|rear|environment|後置|後鏡|背面|背部|后置|超廣角|超广角|ultra.?wide/i.test(d.label)) &&
      !/front|selfie|前置|前鏡|前摄|前攝/i.test(d.label));
  }
  async function jiwuDecodeBarcodePhoto(file,createReader){
   const linear=new Set([1,2,3,4,6,7,8,12,13,14,15,16]);
   const valid=result=>result&&linear.has(result.getBarcodeFormat())&&String(result.getText()||'').trim();
   const src=URL.createObjectURL(file),img=new Image();
   try{
    img.src=src;await img.decode();
    if(!img.naturalWidth||!img.naturalHeight)return null;
    const reader=await createReader(true),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
    const regions=[[0,0,1,1],[.1,.2,.8,.6],[.2,.1,.6,.8],[0,0,1,.55],[0,.45,1,.55],[0,0,.55,1],[.45,0,.55,1],[.25,.25,.5,.5]];
    for(const [rx,ry,rw,rh] of regions){
     const sx=img.naturalWidth*rx,sy=img.naturalHeight*ry,sw=img.naturalWidth*rw,sh=img.naturalHeight*rh;
     const factor=Math.min(1,2400/Math.max(sw,sh)),w=Math.max(1,Math.round(sw*factor)),h=Math.max(1,Math.round(sh*factor));
     for(const angle of [0,90]){
      canvas.width=angle?h:w;canvas.height=angle?w:h;
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.save();
      if(angle){ctx.translate(h,0);ctx.rotate(Math.PI/2);}
      ctx.drawImage(img,sx,sy,sw,sh,0,0,w,h);ctx.restore();
      try{const result=reader.decodeFromCanvas(canvas);if(valid(result))return result;}catch{}
     }
     await new Promise(resolve=>setTimeout(resolve,0));
    }
    return null;
   }finally{URL.revokeObjectURL(src);}
  }
  
  function reader(tryHarder=false) {
    // Use the 1D reader only, never the generic multi-format QR decoder.
    const Reader = window.ZXingBrowser?.BrowserMultiFormatOneDReader;
    if (!Reader) throw Error('條碼辨識載入失敗，請重新整理');
    return new Reader(tryHarder?new Map([[3,true]]):undefined);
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
  async function scan(deviceId = preferredDevice) {
    if (busy || unloading || session) return;
    buttons(false); message('正在開啟相機…');
    const token = {}; session = token;
    try {
      const decoder = reader();
      if (!navigator.mediaDevices?.getUserMedia) throw Error('此瀏覽器不支援相機');
      const media = navigator.mediaDevices;
      const constraints = {width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30,max:30},
        ...(deviceId ? {deviceId:{exact:deviceId}} : {facingMode:{ideal:'environment'}})};
      let stream;
      try { stream = await media.getUserMedia({audio:false,video:constraints}); }
      catch(error) {
        // Some browsers/cameras cannot satisfy HD or a previously selected lens.
        if (!['OverconstrainedError','NotFoundError','TypeError'].includes(error.name)) throw error;
        if(session !== token || unloading) return;
        stream = await media.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});
        preferredDevice = null;
      }
      if (session !== token || unloading) { stream.getTracks().forEach(t=>t.stop()); return; }
      token.stream = stream; box.hidden = false; photo.hidden = false; photo.disabled = false; message('條碼離鏡頭約 15–25 公分，可點畫面對焦');
      const track = stream.getVideoTracks()[0];
      if(session !== token || unloading) return;
      // Enumerate after permission has been granted. Multiple rear lenses are optional.
      void rearLenses(track).then(devices => {
        if(session !== token || unloading) return;
        token.lenses = devices; lens.hidden = devices.length < 2;
      }).catch(()=>{});
      const controls = await decoder.decodeFromStream(stream, video, (result, _, activeControls) => {
        if (!result || session !== token || busy) return;
        token.controls = activeControls;
        void add(result);
      });
      if(session===token){token.controls=controls;void steadyFocus(token).catch(()=>{});}else controls.stop();
    } catch (err) {
      if (session !== token) return;
      stopCamera(); message(err.name === 'NotAllowedError' ? '請允許相機，或改用拍照掃碼' : '無法開啟相機，可重新掃描或拍照掃碼', 'error'); buttons(true);
    }
  }
  video.addEventListener('click', async event=>{
    const token=session,track=token?.stream?.getVideoTracks()[0];
    if(!track||token.focusing||busy)return;
    let point=null;
    if(navigator.mediaDevices.getSupportedConstraints?.().pointsOfInterest&&video.videoWidth&&video.videoHeight){
      const r=video.getBoundingClientRect(),scale=Math.min(r.width/video.videoWidth,r.height/video.videoHeight),w=video.videoWidth*scale,h=video.videoHeight*scale;
      if(w&&h){const x=(event.clientX-r.left-(r.width-w)/2)/w,y=(event.clientY-r.top-(r.height-h)/2)/h;if(x>=0&&x<=1&&y>=0&&y<=1)point={x,y};}
    }
    try{
      const focused=await steadyFocus(token,point,true);
      if(session===token)message(focused?'已點按對焦，保持條碼穩定':'這個鏡頭由手機自動對焦，請稍微拉遠或切換鏡頭');
    }catch{if(session===token)message('請稍微拉遠，或切換鏡頭／拍照掃碼');}
  });
  lens.onclick = () => {
    const token = session, devices = token?.lenses || [];
    if(busy || unloading || devices.length<2) return;
    const current = token.stream.getVideoTracks()[0].getSettings?.().deviceId;
    preferredDevice = devices[(devices.findIndex(d=>d.deviceId===current)+1)%devices.length].deviceId;
    stopCamera(); void scan(preferredDevice);
  };
  start.onclick = () => void scan();
  photo.onclick = () => { if (!busy) { stopCamera(); file.click(); } };
  file.addEventListener('cancel',()=>{if(!busy&&!unloading)buttons(true);});
  file.onchange = async () => {
    const selected = file.files[0]; file.value = '';
    if (!selected || busy || unloading) return;
    stopCamera(); busy = true; buttons(false); message('辨識條碼中…');
    let found;
    try { found = await jiwuDecodeBarcodePhoto(selected,reader); } catch {}
    finally { busy = false; }
    if (unloading) return;
    if (found) { await add(found); if (!busy && start.hidden) buttons(true); }
    else { message('未掃到商品條碼，請重新掃描。', 'error'); buttons(true); }
  };
  addEventListener('pagehide', () => { unloading=true; stopCamera(); });
  addEventListener('pageshow', e=> { if(e.persisted){unloading=false; buttons(true); if(!busy)message('請按重新掃描');} });
  void scan();
})();
