// KidM4 keeps the private key. Do not accept a replacement key from the opener.
const spki='MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAiUS1EpBq7cRZomW63Yvam0R3qQOI/xAOlMcxMmlhcTxTC4HVO51hS+XuVapN+32P5VaTS53cG7R4aTI36FfVEZpM8+Ev+SSfhfbEZG8D4nyaZoBHbKiASnJgLikI2JCgpFhfhxnM6EzdYm+8Bw4qKBpFqRXlerltHM7LX61E4VSJb1plKzdBrg/AiNzY2aTwwhYolBv9YXETwHMX6p4IsV2uznVfJqnbIRbW3hyX2EzrJ23UzYtfDBtd3rGEwSTmuGkIas1yDZq8/BLe5MHsdgIZtL3Tu9Ei7A6JftgI3qq/i4E7G3+5C7LX65I+zd61mRFgCgrwesRJ5ik8iH6HVPs/oMv6YAjEzC8gKD6jJGh0f7zp3MdiDEDcguc2AKemmk6+o/NfAlJGuHID5vpNQXuqdK90J7eFRVXqR/uX8AvzUZoW6M/DYC8JdGvTIE+vPgotIfJCtWqLPDiAfdSdwbs3KNZkn9V3hOInD5/PVosALHi1IkBv8A4iF0ujknkXAgMBAAE=';
const $=id=>document.getElementById(id);
const args=new URLSearchParams(location.hash.slice(1)),id=args.get('id'),source=args.get('source');
const owner=window.opener;
const message=(text,bad=false)=>{$('message').textContent=text;$('message').classList.toggle('bad',bad);};
let port,finished=false;
function send(data){
 if(finished||!port)return;
 finished=true;
 $('access').value='';
 $('login').hidden=true;
 port.postMessage(data);
 message(data.kind==='sealed'?'已加密，請回原頁查看上傳結果。':'已取消授權。');
}
async function submit(){
 if(!port||finished||$('submit').disabled)return;
 const value=$('access').value.trim();
 $('access').value='';
 if(!/^github_pat_[A-Za-z0-9_]{40,200}$/.test(value)){
  message('請輸入只授權 imgh 的 GitHub 細部權限權杖。',true);
  $('access').focus();return;
 }
 $('submit').disabled=true;
 try{
  const key=await crypto.subtle.importKey('spki',Uint8Array.from(atob(spki),c=>c.charCodeAt(0)),
   {name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
  const bytes=await crypto.subtle.encrypt({name:'RSA-OAEP'},key,new TextEncoder().encode(value));
  send({kind:'sealed',sealed:btoa(String.fromCharCode(...new Uint8Array(bytes)))});
 }catch{
  message('無法加密授權，請用一般瀏覽器重新開啟圖片工具。',true);
  $('submit').disabled=false;
 }
}
if(window===window.top&&owner&&/^[a-f0-9]{32}$/.test(id)&&['http://kidm4.local:7791','https://jiwusales.github.io'].includes(source)){
 history.replaceState(null,'',location.pathname+location.search);
 window.addEventListener('message',function connect(event){
  if(port||event.source!==owner||event.origin!==source||event.data?.kind!=='jiwu-gh-connect'||event.data.id!==id||!event.ports?.[0])return;
  window.removeEventListener('message',connect);
  port=event.ports[0];
  port.onmessage=({data})=>{
   if(data?.kind==='disconnect'){window.close();return;}
   if(data?.kind==='upload'){
    // Previously opened editors still use the retired direct-upload protocol.
    const error='上傳方式已更新，請保留圖片並重新整理原頁。';
    $('login').hidden=true;message(error,true);
    port.postMessage({kind:'done',job:data.job,error});
   }
  };
  if(new URLSearchParams(location.search).get('v')!=='20261212-github-m4-1')return;
  $('login').hidden=false;
  message('瀏覽器不會儲存權杖。可在圖片管理頁清除 M4 上的授權。');
  $('access').focus();
 });
 owner.postMessage({kind:'jiwu-gh-ready',id},source);
 $('cancel').onclick=()=>send({kind:'cancel'});
 $('submit').onclick=submit;
 $('access').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();void submit();}};
 window.addEventListener('pagehide',()=>{$('access').value='';port?.close();});
 setInterval(()=>{if(owner.closed)window.close();},2000);
}
