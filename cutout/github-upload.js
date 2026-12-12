import {putImage} from './github-api.js?v=20261212-github-direct-1';
const $=id=>document.getElementById(id);
const args=new URLSearchParams(location.hash.slice(1)),id=args.get('id'),source=args.get('source');
const owner=window.opener;
let channel,job,token='',idle,controller,limit=0;
const announce=(msg,bad=false)=>{$('message').textContent=msg;$('message').classList.toggle('bad',bad);};
function resetIdle(){
 clearTimeout(idle);
 $('state').textContent=token?'已授權 · 僅此視窗':'尚未授權';
 $('forget').hidden=!token;
 if(token)idle=setTimeout(clear,1200000);
}
function clear(){
 token='';$('access').value='';
 resetIdle();
 if(job&&!controller){$('login').hidden=false;$('submit').hidden=false;}
}
function finish(error=''){
 if(!job)return;
 const count=job.dataUrls.length;
 channel.postMessage({kind:'done',job:job.job,error});
 job=null;controller=null;
 $('photos').replaceChildren();
 $('name').hidden=$('login').hidden=$('submit').hidden=$('cancel').hidden=true;
 $('access').value='';
 $('heading').textContent=error?'上傳尚未完成':count+' 張已上傳';
 announce(error||'已存入 GitHub。可回原頁繼續操作，保留這個視窗就能接著上傳。',!!error);
 resetIdle();
}
function shutdown(){
 controller?.abort();
 clear();
 if(job)finish('已取消，尚未完成的圖片可重試。');
 channel?.close();window.close();
}
function validInput(m){
 return m&&m.kind==='upload'&&/^[a-f0-9]{32}$/.test(m.job)&&Array.isArray(m.dataUrls)&&m.dataUrls.length>0&&m.dataUrls.length<=40&&m.dataUrls.every(x=>typeof x==='string'&&x.length<=14*1024*1024&&/^data:image\/(?:png|jpe?g|webp);base64,/i.test(x))&&(!(m.options?.path||m.options?.sha)||m.dataUrls.length===1);
}
async function save(){
 if(controller||!job)return;
 const credential=token||$('access').value.trim();
 $('access').value='';
 if(!/^github_pat_[A-Za-z0-9_]{40,200}$/.test(credential)){announce('請輸入只授權 imgh 的 GitHub 細部權限權杖。',true);$('access').focus();return;}
 if(limit>Date.now()){finish('GitHub 暫停上傳，請在 '+Math.ceil((limit-Date.now())/1000)+' 秒後重試。');return;}
 $('login').hidden=$('submit').hidden=$('forget').hidden=true;
 clearTimeout(idle);
 const current=job;
 controller=new AbortController();
 const signal=controller.signal;
 try{
  for(let i=0;i<current.dataUrls.length;i++){
   if(signal.aborted)throw Error('已取消。');
   announce('正在上傳第 '+(i+1)+' 張，共 '+current.dataUrls.length+' 張…');
   const opts={signal:AbortSignal.any([signal,AbortSignal.timeout(90000)])};
   const input=current.options||{};
   if(input.stamps?.[i])opts.stamp=input.stamps[i];
   if(input.path!=null||input.sha!=null){opts.path=input.path;opts.sha=input.sha;}
   const result=await putImage(credential,current.dataUrls[i],opts);
   if(signal.aborted||job!==current)return;
   channel.postMessage({kind:'saved',job:current.job,i,result});
   token=credential;
   if(i<current.dataUrls.length-1)await new Promise(r=>setTimeout(r,1100));
  }
  finish();
 }catch(error){
  if(current!==job)return;
  if(error.retryAt)limit=error.retryAt;
  if(error.status===401||error.status===403&&!error.retryAt)clear();
  const message=signal.aborted?'已取消上傳，請先確認圖片記錄。':typeof error.status==='number'?error.message:'無法連線至 GitHub，請重試。';
  finish(message);
 }
}
function receive({data:m}){
 if(m?.kind==='disconnect'){shutdown();return;}
 if(job||!validInput(m)){channel.postMessage({kind:'done',job:m?.job,error:'上傳作業忙碌或圖片格式不符。'});return;}
 job=m;
 const replace=m.options?.path;
 $('heading').textContent=replace?'覆蓋 1 張圖片':'上傳 '+m.dataUrls.length+' 張圖片';
 $('photos').replaceChildren();
 for(const dataUrl of m.dataUrls){
  const img=new Image();img.src=dataUrl;img.alt='待上傳圖片';$('photos').append(img);
 }
 $('name').textContent=replace||'';$('name').hidden=!replace;
 $('cancel').hidden=false;$('login').hidden=!!token;
 $('submit').hidden=false;$('submit').textContent=replace?'確認覆蓋':'確認上傳';
 announce('');
 if(token&&!replace){void save();return;}
 channel.postMessage({kind:'focus',job:m.job});
 if(!token)$('access').focus();
}
$('cancel').onclick=()=>{controller?.abort();finish('已取消上傳，請保留原圖。');};
$('forget').onclick=()=>{clear();announce('授權已清除。');};
$('submit').onclick=save;
$('access').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();void save();}};
window.addEventListener('pagehide',()=>{controller?.abort();channel?.close();clear();});
if(window===window.top&&owner&&/^[a-f0-9]{32}$/.test(id)&&['http://kidm4.local:7791','https://jiwusales.github.io'].includes(source)){
 history.replaceState(null,'',location.pathname+location.search);
 window.addEventListener('message',function connect(event){
  if(channel||event.source!==owner||event.origin!==source||event.data?.kind!=='jiwu-gh-connect'||event.data.id!==id||!event.ports?.[0])return;
  window.removeEventListener('message',connect);
  channel=event.ports[0];channel.onmessage=receive;
 });
 owner.postMessage({kind:'jiwu-gh-ready',id},source);
 setInterval(()=>{if(owner.closed)shutdown();},2000);
}
