(()=>{
'use strict';
const API='https://img88.jiwusales.workers.dev';
const AUTH='https://jiwu-mac-relay.jiwusales.workers.dev/functions/v1/jiwu-admin-test';
const KEY='jiwu_image_tools_session';
let token=sessionStorage.getItem(KEY)||'',authenticated=false,busy=false;
const login=document.getElementById('toolLogin'),error=document.getElementById('toolLoginError');
function lock(message=''){authenticated=false;token='';sessionStorage.removeItem(KEY);document.body.classList.remove('tools-authenticated');document.documentElement.classList.remove('tools-restoring');error.textContent=message;}
async function admin(action,params={}){
 const res=await fetch(AUTH,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...params}),signal:AbortSignal.timeout(25000)});
 const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||'登入服務暫時無法使用');return data;
}
// New product images use the same authenticated asset store as the launch page.
// An ID is reused until the editor produces a different PNG. A lost response
// can be replayed safely via jiwu_requests, including on the backup transport.
let productRetryAt=0;
function productWait(){
 const seconds=Math.ceil((productRetryAt-Date.now())/1000);
 if(seconds>0)throw Error('上傳暫停，請在 '+seconds+' 秒後重試。');
}
async function saveProductImage(dataUrl,requestId){
 productWait();
 if(!authenticated)throw Error('請重新登入');
 if(busy)throw Error('圖片正在上傳，請稍候');
 if(!/^data:image\/(?:png|jpeg|webp);base64,/.test(dataUrl)||dataUrl.length>8*1024*1024+32)throw Error('圖片格式或大小無法上傳');
 if(!/^[a-zA-Z0-9_-]{16,100}$/.test(requestId))throw Error('缺少去背圖片識別碼');
 busy=true;
 try{
  const session=token;
  const response=await fetch('https://jiwu-api.eu1.netbird.services/functions/v1/jiwu-admin-test',{
   method:'POST',credentials:'omit',redirect:'error',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({action:'launchUpload',image:dataUrl,requestId,token:session}),
   signal:AbortSignal.timeout(90000)
  });
  if(!authenticated||token!==session)throw Error('登入狀態已變更');
  if(response.status===401){lock('登入已失效，請重新登入');throw Error('請重新登入');}
  if(response.status===429||response.status===503){
   const after=response.headers.get('Retry-After')?.trim()||'';
   const ms=/^\d+$/.test(after)?Number(after)*1000:Date.parse(after)-Date.now();
   productRetryAt=Date.now()+(Number.isFinite(ms)&&ms>0?ms:30000);
   productWait();
  }
  const data=await response.json().catch(()=>null);
  if(!response.ok||data?.ok!==true||!data.url)throw Error(data?.error||'後台暫時無法儲存圖片');
  const url=new URL(data.url),route='/functions/v1/jiwu-admin-test/assets/';
  if(!['https://jiwu-api.eu1.netbird.services','https://jiwu-mac-relay.jiwusales.workers.dev'].includes(url.origin)||
     url.username||url.password||url.hash||url.search||!url.pathname.startsWith(route)||
     !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(url.pathname.slice(route.length)))throw Error('後台回傳的圖片網址不正確');
  return {url:'https://jiwu-api.eu1.netbird.services'+url.pathname};
 }catch(error){
  // Avoid submitting the rest of the batch into a known outage.
  if(['TypeError','NetworkError','TimeoutError','AbortError'].includes(error?.name))
   productRetryAt=Math.max(productRetryAt,Date.now()+5000);
  throw error;
 }finally{busy=false;}
}

async function request(path,body){
 if(!authenticated)throw Error('請先登入');
 if(path==='/upload'&&busy)throw Error('圖片正在上傳，請稍候');
 if(path==='/upload')busy=true;
 try{
 const res=await fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify(body||{}),signal:AbortSignal.timeout(90000)});
 const data=await res.json();if(res.status===401)lock('登入已失效，請重新登入');if(!res.ok)throw Error(data.error||'操作失敗');return data;
 }finally{if(path==='/upload')busy=false;}
}
function unlock(){document.documentElement.classList.remove('tools-restoring');authenticated=true;document.body.classList.add('tools-authenticated');window.dispatchEvent(new Event('tools-ready'));}
window.jiwuTools={request,saveProductImage,get authenticated(){return authenticated},get busy(){return busy}};
document.querySelectorAll('.tool-header a').forEach(a=>{if(new URL(a.href).pathname===location.pathname||(location.pathname.endsWith('/')&&a.pathname.endsWith('/index.html')))a.setAttribute('aria-current','page');});
document.getElementById('logout').onclick=()=>lock();
document.getElementById('reuseAdmin').onclick=async()=>{
 const saved=localStorage.getItem('jiwu_supabase_test_admin_auth_token_trusted')||sessionStorage.getItem('jiwu_supabase_test_admin_auth_token');
 if(!saved){error.textContent='這台裝置沒有已儲存的後台登入，請輸入後台密碼';return;}
 error.textContent='驗證後台登入中…';
 try{await admin('authCheck',{token:saved});token=saved;sessionStorage.setItem(KEY,token);error.textContent='';unlock();}catch(e){error.textContent=e.message;}
};
document.getElementById('toolLoginForm').onsubmit=async e=>{
 e.preventDefault();const input=document.getElementById('toolPassword'),button=e.target.querySelector('button');button.disabled=true;error.textContent='登入中…';
 try{const data=await admin('authLogin',{password:input.value,trusted:false});token=data.token;sessionStorage.setItem(KEY,token);input.value='';error.textContent='';unlock();}catch(e){error.textContent=e.message;}finally{button.disabled=false;}
};
if(token)admin('authCheck',{token}).then(unlock).catch(e=>lock(e.message));
})();
