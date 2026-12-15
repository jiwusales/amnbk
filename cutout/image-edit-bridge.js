/* Return an explicitly uploaded image to the product editor that opened this page. */
export function isProductEditorOrigin(value){
 try{
  const url=new URL(value);
  if(url.origin!==value||!['http:','https:'].includes(url.protocol)||url.username||url.password)return false;
  if(['https://jiwusales.github.io','https://jiwu-mac-relay.jiwusales.workers.dev'].includes(url.origin))return true;
  const hostname=url.hostname.toLowerCase();
  if(hostname==='localhost'||hostname==='127.0.0.1'||hostname==='[::1]'||hostname.endsWith('.local'))return true;
  if(url.protocol==='https:'&&(/\.(?:proxy\.netbird\.io|netbird\.services)$/.test(hostname)))return true;
  const parts=hostname.split('.').map(Number);
  if(parts.length!==4||parts.some(part=>!Number.isInteger(part)||part<0||part>255))return false;
  return parts[0]===10||(parts[0]===172&&parts[1]>=16&&parts[1]<=31)||(parts[0]===192&&parts[1]===168)||(parts[0]===100&&parts[1]>=64&&parts[1]<=127);
 }catch{return false;}
}

export function createImageEditBridge({onSource,onError,onApplied},root=window){
 const params=new URLSearchParams(root.location.search);
 let requestId=params.get('request')||'',parentOrigin=params.get('parentOrigin')||'';
 const opener=root.opener;
 const active=params.get('edit')==='launch'&&/^[A-Za-z0-9_-]{16,128}$/.test(requestId)&&isProductEditorOrigin(parentOrigin)&&!!opener;
 let sourceLoading=false,sourceLoaded=false,resultUrl='',pendingUpload=null;
 const awaiting=new Map();
 function post(type,extra={},id=requestId){
  if(!active)return false;
  try{if(opener.closed)return false;opener.postMessage({type,requestId:id,...extra},parentOrigin);return true;}catch{return false;}
 }
 function sourceError(message){onError(message);post('jiwu-image-edit-error',{message});}
 function ready(){
  if(!active||sourceLoaded||sourceLoading||!root.jiwuTools?.authenticated)return;
  post('jiwu-image-edit-ready');
 }
 async function receive(event){
  if(!active||event.origin!==parentOrigin||event.source!==opener)return;
  const data=event.data;
  if(!data||typeof data!=='object')return;
  // Earlier staged images keep their own ticket across print and source switches.
  if(data.type==='jiwu-image-edit-ack'&&awaiting.has(data.requestId)){
   const ack=awaiting.get(data.requestId);
   if(data.url===ack.url&&typeof data.applied==='boolean')ack.finish(data.applied,data.message);
   return;
  }
  if(data.requestId!==requestId)return;
  if(data.type==='jiwu-image-edit-switch'){
   if(sourceLoading||pendingUpload||typeof data.nextRequestId!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(data.nextRequestId))return;
   requestId=data.nextRequestId;sourceLoaded=false;resultUrl='';
   ready();return;
  }
  if(data.type==='jiwu-image-edit-upload-start-ack'){
   if(pendingUpload){const resolve=pendingUpload;pendingUpload=null;resolve(data.accepted===true?{
    confirmed:data.confirmApply===true,lan:data.lanUpload===true&&parentOrigin==='http://kidm4.local:7791'
   }:false);}
   return;
  }
  if(data.type==='jiwu-image-edit-ack'){
   if(resultUrl&&data.url===resultUrl)onApplied(resultUrl);
   return;
  }
  if(data.type==='jiwu-image-edit-error'){
   if(!sourceLoaded&&!sourceLoading&&typeof data.message==='string')onError(data.message.slice(0,300));
   return;
  }
  if(data.type!=='jiwu-image-edit-source'||sourceLoaded||sourceLoading||!root.jiwuTools?.authenticated)return;
  if(typeof data.dataUrl!=='string'||data.dataUrl.length>15*1024*1024||!/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(data.dataUrl)){
   sourceError('商品圖片資料不正確，請回後台重新點選去背');return;
  }
  // Only the authenticated opener can supply a temporary aligned repair layer.
  let repairDataUrl;
  if('repairDataUrl' in data){
   const layer=data.repairDataUrl;
   repairDataUrl=typeof layer==='string'&&layer.length<=3*1024*1024&&
    /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(layer)?layer:'';
  }
  sourceLoading=true;
  try{await onSource({dataUrl:data.dataUrl,...(repairDataUrl===undefined?{}:{repairDataUrl}),sourceUrl:typeof data.sourceUrl==='string'?data.sourceUrl:'',batchKey:typeof data.batchKey==='string'&&/^[A-Za-z0-9_-]{16,128}$/.test(data.batchKey)?data.batchKey:''});sourceLoaded=true;}
  catch(error){sourceError(error?.message||'商品圖片載入失敗');}
  finally{sourceLoading=false;}
 }
 root.addEventListener('message',receive);
 root.addEventListener('tools-ready',ready);
 ready();
 return Object.freeze({
  active,
  async backgroundTicket({staged=false}={}){
   if(!active||!sourceLoaded||pendingUpload)return null;
   const id=requestId;
   const accepted=await new Promise(resolve=>{
    const timeout=setTimeout(()=>{pendingUpload=null;resolve(false);},2500);
    pendingUpload=ok=>{clearTimeout(timeout);resolve(ok);};
    if(!post('jiwu-image-edit-upload-start',{staged,confirmApply:true,lanUpload:parentOrigin==='http://kidm4.local:7791'}))pendingUpload(false);
   });
   return accepted?Object.freeze({
    id,
    uploading(position,total,applyOnly,batchIds){return post('jiwu-image-edit-uploading',{position,total,applyOnly,batchIds},id);},
    // Only the opener that accepted this exact ticket may upload it on the LAN.
    // Each attempt has a separate reply port. Neither window passes login details.
    saveLocal:accepted.lan?({dataUrl,stamp})=>new Promise((resolve,reject)=>{
     const {port1,port2}=new MessageChannel();
     let timer;
     const finish=(url,message)=>{
      clearTimeout(timer);port1.close();
      if(url)resolve(url);else reject(Error(message||'區網未確認上傳，請重試。'));
     };
     const wait=ms=>{clearTimeout(timer);timer=setTimeout(()=>finish('','區網未回應，已保留暫存，請重試。'),ms);};
     port1.onmessage=({data})=>{
      if(data?.started===true){wait(200000);return;}
      if(data?.setup===true){wait(21*60*1000);return;}
      const url=data?.url;
      if(typeof url==='string'&&/^https:\/\/raw\.githubusercontent\.com\/jiwusales\/imgh\/main\/images\/jwimg_(\d{8}_\d{6})(?:_(?:[a-f0-9]{8}|[a-f0-9]{16}|[a-f0-9]{40}))?\.(png|jpg|webp)$/.exec(url)?.[1]===stamp)finish(url);
      else finish('',typeof data?.error==='string'?data.error.slice(0,180):'');
     };
     wait(8000);
     try{
      if(opener.closed)throw Error();
      opener.postMessage({type:'jiwu-image-edit-lan-upload',requestId:id,dataUrl,stamp},parentOrigin,[port2]);
     }catch{finish('','原商品卡已關閉，請下載備份。');}
    }):null,
    pending(message){return post('jiwu-image-edit-pending',{message:String(message||'尚未回填').slice(0,180)},id);},
    complete(url,repairFrame){
     if(!accepted.confirmed){
      post('jiwu-image-edit-result',{url,...(repairFrame?{repairFrame}:{})},id);
      return Promise.reject(Error('舊版後台未提供回填確認，請先核對商品圖片。'));
     }
     return new Promise((resolve,reject)=>{
      if(awaiting.has(id))return reject(Error('仍在等候回填確認'));
      const finish=(applied,reason)=>{
       clearTimeout(timer);
       awaiting.delete(id);
       if(applied)resolve();
       else reject(Error(String(reason||'後台尚未確認回填').slice(0,180)));
      };
      const timer=setTimeout(()=>finish(false,'未收到回填確認，重試不會重複上傳。'),6000);
      awaiting.set(id,{url,finish});
      if(!post('jiwu-image-edit-result',{url,...(repairFrame?{repairFrame}:{})},id))finish(false,'原商品卡已關閉，請下載備份。');
     });
    },
    fail(message){return post('jiwu-image-edit-error',{message:String(message||'上傳失敗').slice(0,220)},id);}
   }):null;
  },
  publish(url){
   if(!active||!sourceLoaded)return false;
   try{const parsed=new URL(url);if(parsed.protocol!=='https:'||parsed.username||parsed.password)return false;}catch{return false;}
   resultUrl=url;
   return post('jiwu-image-edit-result',{url});
  }
 });
}
