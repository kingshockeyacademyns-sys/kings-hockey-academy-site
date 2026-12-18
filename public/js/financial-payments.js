const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>v===null?'Awaiting amount':new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(Number(v||0)/100);
const method=v=>({etransfer:'E-transfer',cash:'Cash',cheque:'Cheque'}[v]||v);
const today=()=>new Date().toISOString().slice(0,10);
const title=r=>r.source_type==='tryout'?(r.tryout?.title||'Tryout'):(r.program?.title||r.program_type||'Program');

async function invoke(client,body) {
  const {data,error}=await client.functions.invoke('manage-registration-payments',{body});
  if(error||data?.error){
    let detail=data?.error;
    if(!detail&&error?.context){try{detail=(await error.context.clone().json()).error;}catch{}}
    throw new Error(detail||error?.message||'Payment request failed.');
  }
  return data;
}
function paymentForm(index,admin) {
  return '<form class="account-campaign-form" data-payment-form="'+index+'"><div class="form-row">'+
    '<label>Amount (CAD)<input name="amount" type="number" min="0.01" step="0.01" required></label>'+
    '<label>Method<select name="method"><option value="etransfer">E-transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option></select></label>'+
    '<label>Date<input name="date" type="date" max="'+today()+'" value="'+today()+'" required></label>'+
    '<label>Reference<input name="reference" maxlength="160"></label></div>'+
    (admin?'<label>Admin note<textarea name="note" maxlength="1000"></textarea></label>':'')+
    '<button class="button button-gold" type="submit">'+(admin?'Record confirmed payment':'Report payment')+'</button></form>';
}
function card(r,index,admin,compact=false) {
  const history=compact&&r.payments.length?'<ul class="family-payment-history">'+r.payments.map(p=>
    '<li><div><strong>'+money(p.amount_cents)+'</strong><span>'+esc(p.status==='reported'?'Awaiting verification':p.status)+'</span></div>'+
    '<small>'+esc(p.payment_date)+' · '+esc(method(p.method))+(p.reference?' · '+esc(p.reference):'')+'</small></li>').join('')+'</ul>':
    r.payments.length?'<div class="account-table-wrap"><table class="account-table"><thead><tr><th>Date</th><th>Method</th><th>Amount</th><th>Status</th><th>Reference</th></tr></thead><tbody>'+
    r.payments.map(p=>'<tr><td>'+esc(p.payment_date)+'</td><td>'+esc(method(p.method))+'</td><td>'+money(p.amount_cents)+'</td><td>'+esc(p.status==='reported'?'Awaiting verification':p.status)+'</td><td>'+esc(p.reference||'—')+'</td></tr>').join('')+'</tbody></table></div>':'<p>No payments recorded.</p>';
  const reviews=admin?r.payments.filter(p=>p.status==='reported').map(p=>'<div class="account-campaign-preview"><strong>'+money(p.amount_cents)+' · '+esc(method(p.method))+'</strong><p>Reported '+esc(p.payment_date)+'</p><label>Review note<textarea maxlength="1000" data-note="'+esc(p.id)+'"></textarea></label>'+
    '<button class="button button-gold" data-review="confirm" data-index="'+index+'" data-payment="'+esc(p.id)+'">Confirm</button> <button class="button button-light" data-review="reject" data-index="'+index+'" data-payment="'+esc(p.id)+'">Reject</button></div>').join(''):'';
  const invoice=r.invoice?'<button class="button button-light" data-invoice="'+esc(r.invoice.id)+'">Print invoice</button>':
    admin&&r.source_type==='program'&&r.amount_due_cents>0?'<button class="button button-light" data-issue="'+index+'">Issue invoice</button>':'';
  return (compact?'<section class="family-payment-content">':'<section class="account-admin-section"><p class="eyebrow red">'+esc(r.source_type==='tryout'?'TRYOUT':'PROGRAM')+'</p><h2>'+esc(title(r))+'</h2>'+
    '<p>Player: '+esc(r.player_first+' '+r.player_last)+(admin?' · '+esc(r.guardian_name||r.email):'')+'</p>')+
    (r.payment_status==='cancelled'?'<p>Registration cancelled.</p>':'')+
    (r.refund?'<p>Full refund recorded: '+money(r.refund.amount_cents)+' · '+esc(r.refund.reference)+'</p>':'')+
    '<div class="account-stats">'+[['Amount due',r.amount_due_cents],['Confirmed',r.confirmed_cents],['Outstanding',r.balance_cents],['Awaiting verification',r.reported_cents]].map(([label,value])=>'<article><strong>'+money(value)+'</strong><span>'+label+'</span></article>').join('')+'</div>'+
    (r.invoice?'<p>Invoice '+esc(r.invoice.invoice_number)+'</p>':'')+invoice+
    '<h3>Payment history</h3>'+history+reviews+(r.available_to_report_cents>0?paymentForm(index,admin):'')+'</section>';
}
function familyCard(r,index) {
  const status=({paid:'Paid',partial:'Part paid',unpaid:'Outstanding',amount_to_confirm:'Amount to confirm',cancelled:'Cancelled'})[r.payment_status]||'Payment details';
  const statusClass=r.payment_status==='paid'?'paid':r.payment_status==='cancelled'?'cancelled':'open';
  const balance=r.balance_cents===null?'—':money(r.balance_cents);
  return '<details class="family-payment-item" data-payment-key="'+esc(r.source_type+'-'+r.source_id)+'" name="family-payment">'+
    '<summary><span class="family-payment-name"><span class="family-payment-type">'+(r.source_type==='tryout'?'Tryout':'Program')+'</span>'+
    '<strong>'+esc(title(r))+'</strong><small>'+esc([r.player_first,r.player_last].filter(Boolean).join(' '))+'</small></span>'+
    '<span class="family-payment-balance"><strong>'+balance+'</strong><span>Outstanding</span></span>'+
    '<span class="family-payment-status '+statusClass+'">'+status+'</span><span class="family-payment-chevron" aria-hidden="true"></span></summary>'+
    card(r,index,false,true)+'</details>';
}
async function printInvoice(client,id,message) {
  const win=window.open('','_blank');
  if(!win){message('Allow pop-ups to print the invoice.');return;}
  win.document.write('<p>Preparing invoice…</p>');
  try{
    const {invoice:i}=await invoke(client,{action:'invoice',invoice_id:id});
    const items=(i.invoice_items||[]).sort((a,b)=>a.sort_order-b.sort_order);
    win.document.open();
    win.document.write('<!doctype html><html><head><meta charset="utf-8"><title>'+esc(i.invoice_number)+'</title><style>body{font:16px Arial;max-width:760px;margin:40px auto;padding:20px;color:#171717}table{width:100%;border-collapse:collapse}td,th{padding:10px;text-align:left;border-bottom:1px solid #ddd}button{padding:12px}@media print{button{display:none}}</style></head><body>'+
      '<h1>Kings Hockey Academy</h1><h2>Invoice '+esc(i.invoice_number)+'</h2><p>Issued '+esc(i.issued_at?.slice(0,10))+' · Due '+esc(i.due_at?.slice(0,10)||'Not specified')+'</p>'+
      '<p>Billed to '+esc(i.parent_snapshot?.name||'Parent / guardian')+' · '+esc(i.parent_snapshot?.email||'')+'</p>'+
      '<p>Player: '+esc([i.player_snapshot?.first_name,i.player_snapshot?.last_name].filter(Boolean).join(' '))+'</p>'+
      (i.registration_snapshot?.payment_terms?'<p>Payment instructions: '+esc(i.registration_snapshot.payment_terms)+'</p>':'')+
      '<table><thead><tr><th>Description</th><th>Amount</th></tr></thead><tbody>'+items.map(item=>'<tr><td>'+esc(item.description)+
      (item.item_type==='session'&&item.metadata?'<br>'+esc([item.metadata.start_time,item.metadata.end_time].filter(Boolean).join('–')):'')+
      '</td><td>'+money(item.total_amount_cents)+'</td></tr>').join('')+'</tbody></table><h3>Total '+money(i.total_cents)+'</h3><p>Status '+esc(i.invoice_status)+'</p><button onclick="window.print()">Print or save as PDF</button></body></html>');
    win.document.close();win.focus();
  }catch(error){win.close();message(error.message);}
}
export function mountPayments(client,root,box,admin=false,onLoad=()=>{}) {
  if(!root||!box)return async()=>{};
  let rows=[];
  const message=(text,kind='error')=>{box.textContent=text;box.className='alert '+kind;box.hidden=!text;};
  async function load(){
    const openKey=root.querySelector('.family-payment-item[open]')?.dataset.paymentKey||
      (!admin?new URLSearchParams(window.location.search).get('payment'):null);
    root.textContent='Loading payments…';
    try{
      rows=((await invoke(client,{action:admin?'admin_list':'parent_list'})).registrations||[])
        .filter(r=>r.source_type!=='tryout'||Number(r.amount_due_cents)>0);
      root.innerHTML=rows.length?rows.map((r,i)=>admin?card(r,i,true):familyCard(r,i)).join(''):'<p>No linked payments are available yet.</p>';
      if(openKey) root.querySelectorAll('.family-payment-item').forEach(item=>{if(item.dataset.paymentKey===openKey)item.open=true;});
      onLoad(rows);
      message('');
    }catch(error){root.textContent='Payments could not be loaded.';message(error.message);}
  }
  root.addEventListener('submit',async event=>{
    const form=event.target.closest('[data-payment-form]');if(!form)return;
    event.preventDefault();const row=rows[Number(form.dataset.paymentForm)];
    const amount=Math.round(Number(form.elements.amount.value)*100);
    if(!Number.isSafeInteger(amount)||amount<1||amount>row.available_to_report_cents){message('Enter an amount within the available balance.');return;}
    const button=form.querySelector('button');button.disabled=true;
    try{
      await invoke(client,{action:admin?'record_payment':'report_payment',source_type:row.source_type,source_id:row.source_id,
        amount_cents:amount,method:form.elements.method.value,payment_date:form.elements.date.value,
        reference:form.elements.reference.value.trim(),admin_note:form.elements.note?.value.trim()||''});
      await load();message(admin?'Payment recorded.':'Payment reported for verification.','success');
    }catch(error){button.disabled=false;message(error.message);}
  });
  root.addEventListener('click',async event=>{
    const b=event.target.closest('[data-invoice],[data-review],[data-issue]');if(!b)return;
    if(b.dataset.invoice){await printInvoice(client,b.dataset.invoice,message);return;}
    b.disabled=true;
    try{
      if(b.dataset.issue!==undefined){
        await invoke(client,{action:'issue_invoice',registration_id:rows[Number(b.dataset.issue)].source_id});
      }else{
        const row=rows[Number(b.dataset.index)];
        const note=[...root.querySelectorAll('[data-note]')].find(n=>n.dataset.note===b.dataset.payment)?.value.trim()||'';
        await invoke(client,{action:'review_report',source_type:row.source_type,payment_id:b.dataset.payment,decision:b.dataset.review,admin_note:note});
      }
      await load();message('Payment records updated.','success');
    }catch(error){b.disabled=false;message(error.message);}
  });
  return load;
}
