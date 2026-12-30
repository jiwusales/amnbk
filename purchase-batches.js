function purchaseCurrencyChoices(index){const o=purchaseOrders[index],currency=o?.payCurrency||'CNY';return `<span class="purchaseCurrencyChoices" role="group" aria-label="付款幣別"><button type="button" class="btn ${currency==='CNY'?'':'light'}" style="font-size:12px;padding:3px 8px" aria-pressed="${currency==='CNY'}" title="人民幣付款" onclick="event.stopPropagation();purchaseSetCurrency(${index},'CNY')">R</button> <button type="button" class="btn ${currency==='TWD'?'':'light'}" style="font-size:12px;padding:3px 8px" aria-pressed="${currency==='TWD'}" title="台幣付款" onclick="event.stopPropagation();purchaseSetCurrency(${index},'TWD')">T</button></span>`;}
function purchaseSetCurrency(index,currency){const order=purchaseOrders[index];if(!order||purchaseOrderRegion(order)!=='cn'||!['CNY','TWD'].includes(currency))return;purchaseQueueEdit(order,{payCurrency:currency});}
// China packing batches retain source orders and item check signatures.
let purchaseBatchBusy=false;
function purchaseBatchMembers(id){return purchaseOrders.filter(o=>o.packId===id&&purchaseOrderRegion(o)==='cn');}
function purchaseBatchProducts(id){return purchaseDailyTotals(purchaseBatchMembers(id).map(o=>({...o,date:'2000-01-01'})))[0]?.items||[];}
function purchaseBatchSnapshot(orders){return JSON.stringify(orders.map(o=>[o.number,o.packId||'',o.packedAt||'',String(o.packWeight??''),String(o.packShipping??''),o.packShippingCurrency||'TWD',o.packParcels||[],purchaseSplitSnapshot(o)]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));}
function purchaseBatchPayload(orders){return orders.map(o=>({number:o.number,expected:purchaseSplitSnapshot(o)}));}
function purchaseBatchBlocked(orders){return purchaseBatchBusy||orders.some(purchaseSplitBlocked);}
async function purchaseSaveBatch(payload,button,successMessage='打包批次已儲存'){
 if(purchaseBatchBusy)return;purchaseBatchBusy=true;if(button)button.disabled=true;
 const packingDraft=payload.mode==='pack'?purchasePackingCurrent:null;
 try{await api('purchaseBatch',payload);if(payload.mode==='pack')purchasePackingFinishDraft(packingDraft);closeDialog();await purchaseLoad(true);purchaseEditToast(successMessage);}
 catch(error){purchaseEditToast(error.message,true);}
 finally{purchaseBatchBusy=false;if(button?.isConnected)button.disabled=false;}
}
async function purchaseCancelBatch(button){
 if(purchaseView!=='arrived'||purchaseRegion!=='cn')return;
 const packId=button.dataset.packId,members=purchaseBatchMembers(packId);
 if(!members.length)return;
 if(purchaseBatchBlocked(members)){
  purchaseEditToast('這批訂單正在同步，請稍後再取消打包',true);
  return;
 }
 if(!confirm(`確定取消打包，將這批 ${members.length} 筆訂單退回打包區？`))return;
 await purchaseSaveBatch({mode:'cancel',packId,expectedBatch:purchaseBatchSnapshot(members)},button,`${members.length} 筆訂單已退回打包區`);
}
purchaseConfirmPacking=async function(){
 const plan=purchasePackingCurrent;if(!plan?.included.length)return;
 const orders=purchasePackingSelectedOrders(plan.included);
 if(!orders||orders.some(o=>!o||o.status!=='集運中')||purchaseBatchBlocked(orders)){purchaseEditToast('訂單正在同步或狀態已變更，請稍後重新開啟打包明細');return;}
 if(purchaseRegion!=='cn'){
  if(!confirm(`確定將 ${orders.length} 筆訂單移至點貨區？`))return;
  purchaseQueuePackingOrders(orders);purchaseKeepPending();purchasePackingFinishDraft(plan);purchasePackingCurrent=null;closeDialog();renderPurchase();void purchaseDrainEdits();return;
 }
 if(!confirm(`確定將 ${orders.length} 筆訂單打包為一張點貨訂單？`))return;
 await purchaseSaveBatch({mode:'pack',orders:purchaseBatchPayload(orders)},document.querySelector('#purchasePackingBody .btn.green'));
};
function purchaseFormCurrency(currency='CNY'){return `<div class="purchaseCurrencyChoices" role="group" aria-label="付款幣別" style="display:flex;align-items:center;gap:8px"><input type="hidden" name="payCurrency" value="${currency==='TWD'?'TWD':'CNY'}"><button type="button" class="btn ${currency==='TWD'?'light':''}" data-pay-currency="CNY" aria-pressed="${currency!=='TWD'}" onclick="purchaseChooseFormCurrency(this)">R</button><button type="button" class="btn ${currency==='TWD'?'':'light'}" data-pay-currency="TWD" aria-pressed="${currency==='TWD'}" onclick="purchaseChooseFormCurrency(this)">T</button></div>`;}
function purchaseChooseFormCurrency(button){button.form.elements.payCurrency.value=button.dataset.payCurrency;button.form.querySelectorAll('[data-pay-currency]').forEach(b=>{b.classList.toggle('light',b!==button);b.setAttribute('aria-pressed',String(b===button));});}
function purchaseOldBatchDialog(){
 closeDialog();document.body.insertAdjacentHTML('beforeend',`<div id="appDialog" class="dialogOverlay"><div class="dialogCard purchasePackingDialog"><form onsubmit="purchaseMergeOldBatch(event)"><h3>匯入</h3><div class="purchaseBatchImportFields"><label class="purchaseBatchImportRow"><span>打包時間</span><input name="packedDate" aria-label="打包時間" type="text" inputmode="numeric" maxlength="4" placeholder="月／日，例如 1003" required></label><div class="purchaseBatchImportRow"><label><span>總重量</span><input name="totalWeight" aria-label="總重量" type="number" inputmode="decimal" min="0" step="0.001" required></label><label><span>運費</span><input name="shipping" aria-label="運費" type="number" inputmode="decimal" min="0" step="0.01"></label><input type="hidden" name="shippingCurrency" value="TWD"><button type="button" class="btn light" data-freight-currency="CNY" aria-label="人民幣" aria-pressed="false" onclick="purchaseChooseFreightCurrency(this)">R</button><button type="button" class="btn" data-freight-currency="TWD" aria-label="台幣" aria-pressed="true" onclick="purchaseChooseFreightCurrency(this)">T</button></div><label style="display:grid;gap:10px">訂單內容<textarea name="orderLines" aria-label="訂單內容" rows="8" placeholder="每行一筆：訂單編號 重量&#10;1234567890123 0.12&#10;9876543210987 0.25" required></textarea></label></div><p id="purchaseBatchImportError" role="alert" style="margin:12px 0"></p><div class="dialogActions" style="margin-top:20px"><button type="button" class="btn light" onclick="closeDialog()">取消</button><button class="btn" type="submit">匯入</button></div></form></div></div>`);
}
function purchaseParseBatchImport(text){const seen=new Set();return String(text||'').normalize('NFKC').split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map((line,i)=>{const parts=line.split(/[\s,，]+/);if(parts.length!==2||!/^\d+(?:\.\d{1,3})?$/.test(parts[1]))throw Error('第 '+(i+1)+' 行請輸入「訂單編號 重量」');const key=parts[0],exact=purchaseOrders.filter(o=>o.number===key||o.tracking===key),matches=exact.length?exact:purchaseOrders.filter(o=>purchaseNumericOrderNumber(o.number)===key||(o.originalNumbers||[]).includes(key));if(matches.length!==1)throw Error('第 '+(i+1)+' 行訂單 '+key+(matches.length?' 對應多張訂單，請改填完整訂單編號':' 找不到'));const order=matches[0];if(purchaseOrderRegion(order)!=='cn'||order.status==='砍單')throw Error('第 '+(i+1)+' 行不是可匯入的中國訂單');if(order.packId)throw Error('第 '+(i+1)+' 行已在其他批次內');if(seen.has(order.number))throw Error('第 '+(i+1)+' 行訂單重複');seen.add(order.number);return {order,weight:parts[1]};});}
async function purchaseMergeOldBatch(event){
 event.preventDefault();const form=event.target,f=new FormData(form),error=form.querySelector('[role=alert]');error.textContent='';
 try{const date=launchNormalizeOpenDate(f.get('packedDate'));if(!date)throw Error('請輸入有效打包時間，例如 1003');const entries=purchaseParseBatchImport(f.get('orderLines'));if(!entries.length)throw Error('請輸入訂單內容');if(purchaseBatchBlocked(entries.map(x=>x.order)))throw Error('訂單正在同步，請稍後重試');await purchaseSaveBatch({mode:'import',orders:entries.map(x=>({number:x.order.number,expected:purchaseSplitSnapshot(x.order),weight:x.weight})),packedAt:new Date(date+'T00:00:00+08:00').toISOString(),totalWeight:f.get('totalWeight'),shipping:f.get('shipping'),shippingCurrency:f.get('shippingCurrency')},form.querySelector('[type=submit]'));}catch(e){error.textContent=jiwuErrorText(e);}
}
function purchaseCanAppendBatchOrder(order){
 return Boolean(order&&!order.packId&&purchaseOrderRegion(order)==='cn'&&['集運中','已打包'].includes(order.status));
}
function purchaseWeightGrams(value){
 if(typeof value!=='number'&&typeof value!=='string')return 0;
 const grams=Math.round(Number(value)*1000);
 return Number.isSafeInteger(grams)&&grams>0?grams:0;
}
function purchaseChooseOrdersByWeight(orders,targetGrams){
 if(!Number.isSafeInteger(targetGrams)||targetGrams<=0)return [];
 const weighted=orders.map(order=>({order,grams:purchaseWeightGrams(order.weight)}))
  .filter(({grams})=>grams>0&&grams<=targetGrams);
 if(weighted.reduce((total,{grams})=>total+grams,0)<=targetGrams)return weighted.map(({order})=>order);

 const sums=[0],choices=new Map();
 let best=0;
 for(const {order,grams} of weighted){
  // Only totals reachable before this order can be extended with it.
  const priorCount=sums.length;
  for(let index=0;index<priorCount;index++){
   const previous=sums[index];
   if(grams>targetGrams-previous)continue;
   const sum=previous+grams;
   if(choices.has(sum))continue;
   choices.set(sum,{order,previous});
   sums.push(sum);
   if(sum>best)best=sum;
  }
  if(best===targetGrams)break;
 }

 const selected=[];
 while(best){
  const {order,previous}=choices.get(best);
  selected.push(order);
  best=previous;
 }
 return selected.reverse();
}
function purchaseEditBatchDialog(id){
 const members=purchaseBatchMembers(id);if(!members.length)return;
 const candidates=purchaseOrders.filter(purchaseCanAppendBatchOrder);
 const targetKg=Math.floor(purchaseWeightGrams(members[0].packWeight)/1000)+1;
 const autoSelect=`<div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:12px 0"><label for="purchaseBatchTarget">批次目標總重</label><input id="purchaseBatchTarget" name="targetWeight" type="text" inputmode="decimal" value="${targetKg}" style="width:6rem" onkeydown="if(event.key==='Enter'&&!event.isComposing){event.preventDefault();purchaseAutoSelectBatchOrders(this.form)}"><span>kg</span><button type="button" class="btn light" onclick="purchaseAutoSelectBatchOrders(this.form)">自動配重</button><span id="purchaseBatchAutoResult" role="status"></span></div>`;
 closeDialog();document.body.insertAdjacentHTML('beforeend',`<div id="appDialog" class="dialogOverlay"><div class="dialogCard purchasePackingDialog"><form onsubmit="purchaseAppendBatch(event)" oninput="purchaseBatchSelectionChanged(event)"><h3>新增訂單至此批</h3><input type="hidden" name="packId" value="${esc(id)}"><p style="margin:16px 0">此批已有 ${members.length} 筆訂單，請勾選要加入的訂單。</p>${autoSelect}<div style="max-height:55vh;overflow:auto">${candidates.map(o=>`<label style="display:flex;align-items:center;gap:10px;padding:12px 0;border-bottom:1px solid #eee"><input type="checkbox" name="orders" value="${esc(o.number)}" ${purchaseSplitBlocked(o)?'disabled':''}><span>${esc(purchaseDateLabel(o.date))} · ${esc(o.channel||'')} · ${esc(o.tracking||o.number)}<br>${esc(o.items.map(purchaseProductName).join('、'))}<br>${esc(o.status)} · ${esc(o.weight||'未填')} kg</span></label>`).join('')||'<p>打包區目前沒有可加入的訂單</p>'}</div><div id="purchaseBatchNewParcels" style="display:grid;gap:12px;margin-top:16px"></div><p id="purchaseBatchAppendError" role="alert"></p><div class="dialogActions" style="margin-top:20px"><button type="button" class="btn light" onclick="closeDialog()">取消</button><button type="button" class="btn light" onclick="purchaseAddBatchParcel(this.form)">新增</button><button class="btn" type="submit">加入</button></div></form></div></div>`);
 document.querySelector('#appDialog form').purchaseExpectedBatch=purchaseBatchSnapshot(members);
}
function purchaseAddBatchParcel(form){const area=form.querySelector('#purchaseBatchNewParcels');area.insertAdjacentHTML('beforeend',`<div class="purchaseBatchNewParcel" style="display:flex;align-items:center;gap:10px;min-width:0"><label style="display:flex;align-items:center;gap:8px;flex:2;min-width:0"><span style="white-space:nowrap">出貨單號</span><input name="extraTracking" aria-label="新增出貨單號" style="flex:1;min-width:0;width:0" required></label><label style="display:flex;align-items:center;gap:8px;flex:1;min-width:0"><span style="white-space:nowrap">重量 kg</span><input name="extraWeight" aria-label="新增重量" type="number" inputmode="decimal" min="0" step="0.001" style="flex:1;min-width:0;width:0" required></label><button type="button" class="btn light" aria-label="移除此包裹" style="padding:8px" onclick="this.form.querySelector('#purchaseBatchAutoResult')?.replaceChildren();this.parentElement.remove()">－</button></div>`);area.lastElementChild.querySelector('input').focus();}
function purchaseBatchSelectionChanged(event){
 const form=event.currentTarget;
 if(event.target.name==='orders')delete event.target.dataset.autoSelected;
 form.querySelector('#purchaseBatchAutoResult').textContent='';
 form.querySelector('[role=alert]').textContent='';
}
function purchaseReadBatchSelection(form,ignoreAutoSelected=false){
 const numbers=[...form.querySelectorAll('input[name="orders"]:checked:enabled')]
  .filter(box=>!ignoreAutoSelected||!box.dataset.autoSelected).map(box=>box.value);
 const ordersByNumber=new Map(purchaseOrders.map(order=>[order.number,order]));
 const orders=numbers.map(number=>ordersByNumber.get(number)),weights=new Map(),parcels=[],seen=new Set(numbers);
 if(orders.some(o=>!purchaseCanAppendBatchOrder(o)))throw Error('只能新增打包區的訂單，請重新開啟清單');
 for(const row of form.querySelectorAll('.purchaseBatchNewParcel')){
  const tracking=row.querySelector('[name=extraTracking]').value.normalize('NFKC').trim(),weight=row.querySelector('[name=extraWeight]').value.trim();
  if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(tracking)||!/^\d+(?:\.\d{1,3})?$/.test(weight)||!Number.isFinite(Number(weight)))throw Error('請輸入有效出貨單號及重量（最多三位小數）');
  const matches=purchaseOrders.filter(o=>o.tracking===tracking);
  if(matches.length>1)throw Error('出貨單號 '+tracking+' 對應多筆訂單，請改用勾選');
  if(matches.length){
   const order=matches[0];
   if(!purchaseCanAppendBatchOrder(order))throw Error('出貨單號 '+tracking+' 不在可加入的打包區訂單中');
   if(seen.has(order.number))throw Error('出貨單號 '+tracking+' 已勾選');
   seen.add(order.number);orders.push(order);weights.set(order.number,weight);
  }else{
   if(parcels.some(p=>p.tracking===tracking)||purchaseOrders.some(o=>(o.packParcels||[]).some(p=>p.tracking===tracking)))throw Error('出貨單號 '+tracking+' 已登記');
   parcels.push({tracking,weight});
  }
 }
 return {id:form.elements.packId.value,ordersByNumber,orders,weights,parcels,seen};
}
function purchaseAutoSelectBatchOrders(form){
 const result=form.querySelector('#purchaseBatchAutoResult'),error=form.querySelector('[role=alert]');
 result.textContent='';error.textContent='';
 try{
  const target=form.elements.targetWeight.value.normalize('NFKC').trim(),targetGrams=purchaseWeightGrams(target);
  if(!/^(?:\d+(?:\.\d{1,3})?|\.\d{1,3})$/.test(target)||!targetGrams)throw Error('請輸入有效的目標重量（最多三位小數）');
  const {id,ordersByNumber,orders,weights,parcels,seen}=purchaseReadBatchSelection(form,true);
  const members=purchaseBatchMembers(id);
  if(!members.length||purchaseBatchSnapshot(members)!==form.purchaseExpectedBatch)throw Error('打包批次已變更，請重新開啟編輯');
  const batchGrams=purchaseWeightGrams(members[0].packWeight);
  if(targetGrams<batchGrams)throw Error('目標總重低於目前批次的 '+(batchGrams/1000).toFixed(3)+' kg，請輸入更高的重量');
  const plannedGrams=batchGrams+orders.reduce((sum,order)=>sum+purchaseWeightGrams(weights.get(order.number)??order.weight),0)
   +parcels.reduce((sum,parcel)=>sum+purchaseWeightGrams(parcel.weight),0);
  const remaining=targetGrams-plannedGrams;
  if(remaining<0)throw Error('加上手動選取後的總重為 '+(plannedGrams/1000).toFixed(3)+' kg，請提高目標或調整選取');
  const boxes=[...form.querySelectorAll('input[name="orders"]:enabled')];
  const candidates=boxes.map(box=>ordersByNumber.get(box.value))
   .filter(order=>purchaseCanAppendBatchOrder(order)&&!seen.has(order.number)&&!purchaseSplitBlocked(order));
  const selection=purchaseChooseOrdersByWeight(candidates,remaining);
  const selected=new Set(selection.map(order=>order.number));
  for(const box of boxes){
   if(selected.has(box.value)){
    box.checked=true;box.dataset.autoSelected='true';
   }else if(box.dataset.autoSelected){
    box.checked=false;delete box.dataset.autoSelected;
   }
  }
  const total=plannedGrams+selection.reduce((sum,order)=>sum+purchaseWeightGrams(order.weight),0);
  result.textContent=(remaining&&!selection.length?'沒有符合剩餘重量的訂單，':'')+'預計總重 '+(total/1000).toFixed(3)+' kg';
 }catch(e){error.textContent=jiwuErrorText(e.message);}
}
async function purchaseAppendBatch(event){
 event.preventDefault();const form=event.target,error=form.querySelector('[role=alert]');error.textContent='';
 try{
  const {id,orders,weights,parcels}=purchaseReadBatchSelection(form);
  if(!orders.length&&!parcels.length)throw Error('請勾選訂單或新增出貨單號與重量');
  const members=purchaseBatchMembers(id);if(purchaseBatchBlocked([...members,...orders]))throw Error('訂單正在同步，請稍後重試');
  await purchaseSaveBatch({mode:'append',packId:id,expectedBatch:form.purchaseExpectedBatch,orders:orders.map(o=>({number:o.number,expected:purchaseSplitSnapshot(o),...(weights.has(o.number)?{weight:weights.get(o.number)}:{})})),parcels},form.querySelector('[type=submit]'));
 }catch(e){error.textContent=jiwuErrorText(e.message);}
}
function purchaseBatchShippingDialog(id){
 const members=purchaseBatchMembers(id);if(!members.length)return;
 const fee=members[0].packShipping??'';closeDialog();document.body.insertAdjacentHTML('beforeend',`<div id="appDialog" class="dialogOverlay"><div class="dialogCard"><form onsubmit="purchaseSubmitBatchShipping(event)"><h3>打包運費</h3><input type="hidden" name="packId" value="${esc(id)}"><div style="display:flex;align-items:center;gap:8px"><label for="purchaseBatchFreightAmount" style="flex:none;white-space:nowrap">運費</label><input id="purchaseBatchFreightAmount" name="shipping" aria-label="打包運費" inputmode="decimal" type="number" min="0" step="0.01" value="${esc(fee)}" style="flex:1;width:0;min-width:0" required><input type="hidden" name="shippingCurrency" value="${members[0].packShippingCurrency==='CNY'?'CNY':'TWD'}"><button type="button" class="btn ${members[0].packShippingCurrency==='CNY'?'':'light'}" data-freight-currency="CNY" aria-label="人民幣" aria-pressed="${members[0].packShippingCurrency==='CNY'}" style="flex:none;padding:9px 12px" onclick="purchaseChooseFreightCurrency(this)">R</button><button type="button" class="btn ${members[0].packShippingCurrency!=='CNY'?'':'light'}" data-freight-currency="TWD" aria-label="台幣" aria-pressed="${members[0].packShippingCurrency!=='CNY'}" style="flex:none;padding:9px 12px" onclick="purchaseChooseFreightCurrency(this)">T</button></div><div class="dialogActions"><button type="button" class="btn light" onclick="closeDialog()">取消</button><button type="submit" class="btn">SAVE</button></div></form></div></div>`);
}
function purchaseChooseFreightCurrency(button){const form=button.form;form.elements.shippingCurrency.value=button.dataset.freightCurrency;form.querySelectorAll('[data-freight-currency]').forEach(option=>{const selected=option===button;option.classList.toggle('light',!selected);option.setAttribute('aria-pressed',String(selected));});}
async function purchaseSubmitBatchShipping(event){event.preventDefault();const f=new FormData(event.target);if(purchaseBatchBlocked(purchaseBatchMembers(f.get('packId')))){purchaseEditToast('訂單正在同步，請稍後重試');return;}await purchaseSaveBatch({mode:'shipping',packId:f.get('packId'),shipping:f.get('shipping'),shippingCurrency:f.get('shippingCurrency')},event.target.querySelector('[type=submit]'));}
function purchaseCheckBatch(id){
 if(purchaseView!=='arrived')return;const members=purchaseBatchMembers(id).filter(o=>['已到貨','已完成'].includes(o.status));if(!members.length)return;
 const checked=!members.every(o=>o.items.every(i=>Number(i.checkedAt)>0));purchaseQueueCheck({type:'items',checked,orders:members.map(o=>({number:o.number,signature:purchaseCheckSignature(o),indexes:o.items.map((_,i)=>i)}))});
}
const purchaseExpandedBatches=new Set(),purchaseCollapsedBatchDetails=new Set();
function purchaseToggleBatchDetails(button){const id=button.dataset.packId,collapsed=!purchaseCollapsedBatchDetails.has(id);if(collapsed)purchaseCollapsedBatchDetails.add(id);else purchaseCollapsedBatchDetails.delete(id);button.setAttribute('aria-expanded',String(!collapsed));button.innerHTML='明細 <span aria-hidden="true">'+(collapsed?'◂':'▾')+'</span>';button.closest('.purchaseBatchCard').querySelector('.purchaseBatchText').hidden=collapsed;}
function purchaseToggleBatch(button){const id=button.dataset.packId,collapsed=purchaseExpandedBatches.has(id);if(collapsed)purchaseExpandedBatches.delete(id);else purchaseExpandedBatches.add(id);button.setAttribute('aria-expanded',String(!collapsed));const arrow=button.querySelector('.purchaseBatchArrow');if(arrow)arrow.textContent=collapsed?'◂':'▾';button.closest('.purchaseBatchCard').querySelector('.purchaseBatchItems').hidden=collapsed;}
function purchaseBatchCard(id){
 const members=purchaseBatchMembers(id),first=members[0];if(!first)return '';
 const checkable=purchaseView==='arrived',done=members.every(o=>o.items.every(i=>Number(i.checkedAt)>0)),fee=first.packShipping;
 const at=new Date(first.packedAt),time=Number.isFinite(at.getTime())?new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit'}).format(at):'';
 const collapsed=!purchaseExpandedBatches.has(id),detailsCollapsed=purchaseCollapsedBatchDetails.has(id),feeText=String(fee??'')===''?'':(first.packShippingCurrency==='CNY'?'R':'')+money(fee)+'元';
 const cancelButton=checkable?`<button type="button" class="btn light" style="font-size:12px;padding:4px 8px;color:#9c343c" data-pack-id="${esc(id)}" onclick="purchaseCancelBatch(this)">取消打包</button>`:'';
 return `<article class="purchaseBatchCard ${done?'isChecked':''}"><header class="purchaseBatchHeading"><div class="purchaseBatchTop" style="display:flex;align-items:center;justify-content:space-between;gap:12px"><button type="button" class="purchaseBatchDate" style="display:inline-flex;align-items:center;gap:7px" data-pack-id="${esc(id)}" aria-expanded="${!collapsed}" onclick="purchaseToggleBatch(this)">${esc(time)}<span class="purchaseBatchArrow" aria-hidden="true" style="display:inline-flex;align-items:center;justify-content:center;font-size:.9em;line-height:1;flex:none">${collapsed?'◂':'▾'}</span></button><div style="display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px"><button type="button" class="btn light purchaseBatchDetailsToggle" style="font-size:12px;padding:4px 8px" data-pack-id="${esc(id)}" aria-expanded="${!detailsCollapsed}" onclick="purchaseToggleBatchDetails(this)">明細 <span aria-hidden="true">${detailsCollapsed?'◂':'▾'}</span></button><button type="button" class="btn light" style="font-size:12px;padding:4px 8px" data-pack-id="${esc(id)}" onclick="purchaseEditBatchDialog(this.dataset.packId)">編輯</button>${cancelButton}</div></div><div class="purchaseBatchSummary" style="display:flex;align-items:center;column-gap:16px;flex-wrap:nowrap;white-space:nowrap;overflow-x:auto"><span>重量：${Number(first.packWeight||0).toFixed(2)} kg</span><span>${members.length+(first.packParcels||[]).length}筆訂單</span><button type="button" class="purchaseBatchFreight" style="appearance:none;-webkit-appearance:none;background:transparent!important;border:0;border-radius:0;box-shadow:none!important;padding:0;margin:0;color:inherit;font:inherit" data-pack-id="${esc(id)}" title="點擊輸入運費" onclick="purchaseBatchShippingDialog(this.dataset.packId)">運費：${feeText}</button></div></header><div class="purchaseBatchItems" ${collapsed?'hidden':''}><div class="purchaseBatchText" ${detailsCollapsed?'hidden':''}>${members.map(o=>{const i=purchaseOrders.indexOf(o);return `<section><div class="purchaseBatchSource"><span>${esc(o.channel||'')} · ${esc(o.tracking||o.number)}</span><button class="btn light" onclick="purchaseEditDialog(${i})">編輯</button></div>${purchaseDisplayItems(o).map(x=>{const checked=x.indexes.every(n=>Number(o.items[n].checkedAt)>0);return `<button type="button" class="purchaseBatchItem ${checked?'isChecked':''}" ${checkable?`onclick='purchaseCheckOrderItems(${i},${JSON.stringify(x.indexes)})'`:'disabled'}><span>${checked?'✓ ':''}${esc(purchaseProductName(x))}</span><b>× ${Number(x.quantity)||0}</b></button>`;}).join('')}</section>`;}).join('')}${(first.packParcels||[]).map(p=>`<section class="purchaseBatchParcel"><div class="purchaseBatchSource"><span>${esc(p.tracking)}</span></div><div style="padding:8px;color:#888">重量：${esc(p.weight)} kg</div></section>`).join('')}</div><div class="purchaseBatchProducts" style="grid-column:1/-1;min-width:0;padding-top:4px">${purchaseProductCards(purchaseBatchProducts(id),id)}</div></div></article>`;
}
const purchaseOriginalOrderCards=purchaseOrderCards;
purchaseOrderCards=function(orders=purchaseVisibleOrders()){
 if(purchaseRegion!=='cn'||purchaseView!=='arrived')return purchaseOriginalOrderCards(orders);
 const ids=[...new Set(orders.map(o=>o.packId).filter(Boolean))],normal=orders.filter(o=>!o.packId);
 return ids.map(purchaseBatchCard).join('')+(normal.length?purchaseOriginalOrderCards(normal):ids.length?'':purchaseOriginalOrderCards([]));
};
const purchaseOriginalVisibleOrders=purchaseVisibleOrders;
purchaseVisibleOrders=function(){
 const visible=purchaseOriginalVisibleOrders();if(purchaseRegion!=='cn'||purchaseView!=='arrived')return visible;
 const ids=new Set(purchaseFilteredOrders().map(o=>o.packId).filter(Boolean));return purchaseOrders.filter(o=>visible.includes(o)||(ids.has(o.packId)&&['已到貨','已完成'].includes(o.status)));
};

