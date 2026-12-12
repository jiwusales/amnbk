// GitHub Contents API only. The caller keeps the credential and retry stamp in memory.
const API = 'https://api.github.com/repos/jiwusales/imgh/contents/';
const RAW = 'https://raw.githubusercontent.com/jiwusales/imgh/main/';
const LIMIT = 10 * 1024 * 1024;

function failure(status, message, retryAt) {
  const error = new Error(message);
  error.status = status;
  if (retryAt) error.retryAt = retryAt;
  return error;
}

function canceled() {
  const error = failure(0, '已取消上傳，請確認圖片記錄後再試。');
  error.name = 'AbortError';
  return error;
}

function taipeiStamp() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date());
  const t = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return t.year + t.month + t.day + '_' + t.hour + t.minute + t.second;
}

function stampDate(stamp) {
  const m = typeof stamp === 'string' && stamp.match(/^(20\d\d)(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)$/);
  if (!m) return '';
  const date = m.slice(1, 4).join('-'), iso = date + 'T' + m.slice(4).join(':') + 'Z';
  const time = Date.parse(iso);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 19) === iso.slice(0, 19) ? date : '';
}

function imageBytes(dataUrl) {
  const prefix = typeof dataUrl === 'string' && dataUrl.slice(0, 40).match(/^data:image\/(png|jpeg|jpg|webp);base64,/i);
  if (!prefix) throw failure(415, '請選擇 PNG、JPEG 或 WebP 圖片。');
  const ext = prefix[1].toLowerCase().replace('jpeg', 'jpg');
  const content = dataUrl.slice(prefix[0].length);
  const padding = content.endsWith('==') ? 2 : content.endsWith('=') ? 1 : 0;
  if (content.length * 3 / 4 - padding > LIMIT) throw failure(413, '圖片大小不可超過 10 MB。');
  if (content.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) throw failure(400, '圖片資料格式不正確。');
  let bytes;
  try { bytes = atob(content); } catch { throw failure(400, '圖片資料無法解碼。'); }
  const valid = ext === 'png' ? bytes.startsWith('\x89PNG\r\n\x1a\n') :
    ext === 'jpg' ? bytes.startsWith('\xff\xd8\xff') :
    bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP';
  if (!valid) throw failure(415, '圖片內容與格式不符。');
  return {ext, content, bytes};
}

async function blobSHA(bytes) {
  try {
    const header = new TextEncoder().encode('blob ' + bytes.length + '\0');
    const blob = new Uint8Array(header.length + bytes.length);
    blob.set(header);
    for (let i = 0; i < bytes.length; i++) blob[header.length + i] = bytes.charCodeAt(i);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', blob));
    return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
  } catch {
    throw failure(0, '無法計算圖片版本，請以 HTTPS 開啟圖片工具。');
  }
}

function historyPath(path, sha) {
  // The editor always exports PNG, including edits of existing JPG/WebP/GIF files.
  // A replacement must target the exact path and original version chosen in history.
  if (typeof path !== 'string' || typeof sha !== 'string' || !/^[a-f0-9]{40}$/i.test(sha) ||
      !/^(images|images_1350)\/(?![. ])[^/\\%?#\x00-\x1f\x7f]+\.(?:png|jpe?g|webp|gif)$/i.test(path) ||
      !['images', 'images_1350'].includes(path.split('/')[0]) ||
      new TextEncoder().encode(path.split('/')[1]).length > 255 || /github_pat_/i.test(path)) {
    throw failure(400, '圖片路徑或版本不正確，請重新選取圖片。');
  }
  try { encodeURIComponent(path); } catch { throw failure(400, '圖片路徑格式不正確。'); }
  return path;
}

function retryTime(headers, defaultSeconds) {
  const now = Date.now(), raw = headers.get('retry-after')?.trim() || '';
  const after = /^\d+$/.test(raw) ? now + Number(raw) * 1000 : Date.parse(raw);
  const reset = headers.get('x-ratelimit-remaining') === '0' ? Number(headers.get('x-ratelimit-reset')) * 1000 : 0;
  const until = Math.max(Number.isFinite(after) ? after : 0, Number.isFinite(reset) ? reset : 0);
  return until > now ? until : now + defaultSeconds * 1000;
}

async function responseError(response) {
  const {status, headers} = response;
  if (status === 401) return failure(status, 'GitHub 授權無效或已過期，請重新授權。');
  if (status === 403 || status === 429) {
    let quota = status === 429 || headers.get('x-ratelimit-remaining') === '0' || headers.has('retry-after');
    if (!quota) {
      // Secondary limits can arrive without a Retry-After header. Never expose the response text.
      const body = await response.json().catch(() => null);
      quota = /rate limit|abuse detection/i.test(String(body?.message || ''));
    }
    return quota ? failure(status, 'GitHub 暫時限制上傳次數，請稍後再試。', retryTime(headers, 60)) :
      failure(status, '目前的 GitHub 授權沒有圖庫寫入權限。');
  }
  if (status === 503) return failure(status, 'GitHub 服務暫時無法使用，請稍後再試。', retryTime(headers, 30));
  if (status === 404) return failure(status, '找不到圖庫或沒有存取權限。');
  if (status === 409 || status === 422) return failure(status, '圖片版本或檔名衝突，請重新查詢圖片記錄。');
  return failure(status, 'GitHub 未完成上傳，請確認圖片記錄後重試。');
}

export async function putImage(token, dataUrl, options = {}) {
  if (typeof token !== 'string' || !/^github_pat_[A-Za-z0-9_]{40,200}$/.test(token)) {
    throw failure(401, '請提供有效的 GitHub 精細權限存取權杖。');
  }
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw failure(400, '上傳參數不正確。');
  const {stamp = taipeiStamp(), signal, path: target, sha: previousSHA} = options;
  if (signal?.aborted) throw canceled();
  const date = stampDate(stamp);
  if (!date) throw failure(400, '上傳日期或時間不正確。');
  const hasPath = Object.hasOwn(options, 'path'), hasSHA = Object.hasOwn(options, 'sha');
  if (hasPath !== hasSHA) throw failure(400, '請一併提供圖片路徑和原始版本。');
  const replacing = hasPath;
  const previous = replacing ? historyPath(target, previousSHA) : '';
  const {bytes, content, ext} = imageBytes(dataUrl);
  const sha = await blobSHA(bytes);
  const path = previous || 'images/jwimg_' + stamp + '_' + sha + '.' + ext;
  const name = path.split('/')[1];
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  const expected = file => !!file && file.path === path && file.sha === sha &&
    (!file.type || file.type === 'file');
  const result = {url: RAW + encoded, path, sha, name, date};

  async function send(method, body) {
    if (signal?.aborted) throw canceled();
    try {
      const headers = {
        Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token,
        'X-GitHub-Api-Version': '2022-11-28'
      };
      if (body) headers['Content-Type'] = 'application/json';
      return await fetch(API + encoded + (method === 'GET' ? '?ref=main' : ''), {
        method, headers, body: body && JSON.stringify(body), redirect: 'error',
        credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
        signal: signal || AbortSignal.timeout(90000)
      });
    } catch {
      if (signal?.aborted) throw canceled();
      throw failure(0, '無法連線至 GitHub，請確認圖片記錄後重試。');
    }
  }

  const payload = {branch: 'main', message: (replacing ? 'Replace ' : 'Upload ') + name, content};
  if (replacing) payload.sha = previousSHA.toLowerCase();
  const response = await send('PUT', payload);
  if (signal?.aborted) throw canceled();
  if (response.ok) {
    const data = await response.json().catch(() => null);
    if (signal?.aborted) throw canceled();
    if (expected(data?.content)) return result;
    throw failure(502, 'GitHub 回傳的圖片路徑或版本不符，請查詢圖片記錄。');
  }
  if (response.status === 409 || response.status === 422) {
    // The first PUT may have committed before its acknowledgment was lost.
    // A retry may only confirm identical bytes at this exact path, never force an update.
    const check = await send('GET');
    if (check.ok) {
      const current = await check.json().catch(() => null);
      if (signal?.aborted) throw canceled();
      if (expected(current)) return result;
    } else if (check.status !== 404) throw await responseError(check);
  }
  throw await responseError(response);
}
