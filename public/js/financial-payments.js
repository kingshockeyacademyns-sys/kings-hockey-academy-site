const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
import { paymentRequest as invoke, showPaymentSignIn } from './payment-request.js?v=1';
const money=v=>v===null?'Awaiting amount':new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(Number(v||0)/100);
const method=v=>({etransfer:'E-transfer',cash:'Cash',cheque:'Cheque'}[v]||v);
const today=()=>new Date().toISOString().slice(0,10);
const title=r=>r.source_type==='tryout'?(r.tryout?.title||'Tryout'):(r.program?.title||r.program_type||'Program');

function paymentForm(index,admin) {
  return '<form class="account-campaign-form" data-payment-form="'+index+'"><div class="form-row">'+
    '<label>Amount (CAD)<input name="amount" type="number" min="0.01" step="0.01" required></label>'+
    '<label>Method<select name="method"><option value="etransfer">E-transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option></select></label>'+
    '<label>Date<input name="date" type="date" max="'+today()+'" value="'+today()+'" required></label>'+
    '<label>Reference<input name="reference" maxlength="160"></label></div>'+
    (admin?'<label>Admin note<textarea name="note" maxlength="1000"></textarea></label>':'')+
    '<button class="button button-gold" type="submit">'+(admin?'Record confirmed payment':'Report payment')+'</button></form>';
}
function refundedAmount(row) {
  return Number(row.refund?.amount_cents||0)+(row.refunds||[]).reduce((sum,r)=>sum+Number(r.amount_cents||0),0);
}
function refundStatus(r) {
  const total=refundedAmount(r);
  return total>0?(total>=Number(r.confirmed_cents)?'Fully refunded':'Partially refunded'):'';
}
function paymentStatusLabel(r) {
  return ({paid:'Paid',partial:'Part paid',unpaid:'Outstanding',amount_to_confirm:'Amount to confirm',cancelled:'Cancelled'})[r.payment_status]||'Payment details';
}
function printRefundReceipt(r,f,message) {
  const win=window.open('','_blank');
  if(!win){message('Allow pop-ups to print the receipt.');return;}
  win.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Refund receipt</title><style>body{font:16px Arial;max-width:700px;margin:40px auto;padding:20px;color:#171717}button{padding:12px}@media print{button{display:none}}</style></head><body>'+
    '<h1>Kings Hockey Academy</h1><h2>Refund receipt</h2><p>'+esc(title(r))+' · '+esc([r.player_first,r.player_last].join(' '))+'</p>'+
    (r.invoice?'<p>Invoice '+esc(r.invoice.invoice_number)+'</p>':'')+
    '<p>Refunded: <strong>'+money(f.amount_cents)+'</strong></p><p>Date: '+esc(f.refund_date||f.recorded_at?.slice(0,10)||'Not recorded')+'</p>'+
    '<p>Method: '+esc(method(f.method)||'Not recorded')+'</p><p>Reference: '+esc(f.reference||'—')+'</p>'+
    '<button onclick="window.print()">Print or save as PDF</button></body></html>');
  win.document.close();win.focus();
}
function refundForm(index,available) {
  return '<details class="payment-refund-form"><summary>Record refund</summary>'+
    '<p>Record money already returned to the family. This does not transfer money. You can optionally cancel after a full refund.</p>'+
    '<form data-refund-form="'+index+'"><div class="form-row">'+
    '<label>Refund amount (CAD)<input name="amount" type="number" min="0.01" step="0.01" max="'+(available/100).toFixed(2)+'" value="'+(available/100).toFixed(2)+'" required></label>'+
    '<label>Method<select name="method"><option value="etransfer">E-transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option></select></label>'+
    '<label>Refund date<input name="date" type="date" max="'+today()+'" value="'+today()+'" required></label>'+
    '<label>Reference<input name="reference" minlength="3" maxlength="160" required></label></div>'+
    '<label>Reason<textarea name="reason" minlength="3" maxlength="1000" required></textarea></label>'+
    '<label class="refund-check"><input type="checkbox" name="returned" required> I confirm this money has already been returned.</label>'+
    '<label class="refund-check"><input type="checkbox" name="cancel"> Cancel registration after full refund</label>'+
    '<label>Cancellation reason (if cancelling)<textarea name="cancel_reason" maxlength="1000"></textarea></label>'+
    '<button class="button button-gold" type="submit">Record refund</button></form></details>';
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
    (refundedAmount(r)>0?'<h3>Refund history</h3><p>'+esc(refundStatus(r))+' · Total refunded: '+money(refundedAmount(r))+'</p><ul class="family-payment-history">'+
      (r.refund?'<li>'+money(r.refund.amount_cents)+' · '+esc(r.refund.reference)+' <button class="button button-light" data-refund-receipt="-1" data-index="'+index+'">Print receipt</button></li>':'')+
      (r.refunds||[]).map((f,i)=>'<li><strong>'+money(f.amount_cents)+'</strong> · '+esc(method(f.method))+' · '+esc(f.refund_date)+
        '<small>'+esc(f.reference)+(admin?' · '+esc(f.reason):'')+'</small><button class="button button-light" data-refund-receipt="'+i+'" data-index="'+index+'">Print receipt</button></li>').join('')+'</ul>':'')+
    '<div class="account-stats">'+[['Amount due',r.amount_due_cents],['Confirmed',r.confirmed_cents],['Outstanding',r.balance_cents],['Awaiting verification',r.reported_cents]].map(([label,value])=>'<article><strong>'+money(value)+'</strong><span>'+label+'</span></article>').join('')+'</div>'+
    (r.invoice?'<p>Invoice '+esc(r.invoice.invoice_number)+'</p>':'')+invoice+
    '<h3>Payment history</h3>'+history+reviews+(r.available_to_report_cents>0?paymentForm(index,admin):'')+
    (admin&&r.refunds_available&&r.payment_status!=='cancelled'&&r.confirmed_cents>refundedAmount(r)
      ?refundForm(index,r.confirmed_cents-refundedAmount(r)):'')+
    (admin&&r.payment_status!=='cancelled'&&refundedAmount(r)>0&&refundedAmount(r)===Number(r.confirmed_cents)&&!r.reported_cents
      ?'<button class="button button-light" data-cancel-refunded="'+index+'">Cancel fully refunded registration</button>':'')+'</section>';
}
function familyCard(r,index) {
  const status=r.payment_status==='cancelled'?'Cancelled · '+(refundStatus(r)||'Closed'):refundStatus(r)||paymentStatusLabel(r);
  const statusClass=r.payment_status==='paid'?'paid':r.payment_status==='cancelled'?'cancelled':'open';
  const balance=r.balance_cents===null?'—':money(r.balance_cents);
  return '<details class="family-payment-item" data-payment-key="'+esc(r.source_type+'-'+r.source_id)+'" name="family-payment">'+
    '<summary><span class="family-payment-name"><span class="family-payment-type">'+(r.source_type==='tryout'?'Tryout':'Program')+'</span>'+
    '<strong>'+esc(title(r))+'</strong></span>'+
    '<span class="family-payment-balance"><strong>'+balance+'</strong><span>Outstanding</span></span>'+
    '<span class="family-payment-status '+statusClass+'">'+status+'</span><span class="family-payment-chevron" aria-hidden="true"></span></summary>'+
    card(r,index,false,true)+'</details>';
}
// Hockey seasons begin at the academy's July 31 cutoff.
export function seasonForDate(value) {
  const match=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(value||''));
  if(!match)return null;
  const year=Number(match[1]), month=Number(match[2]), day=Number(match[3]);
  if(month<1||month>12||day<1||day>31)return null;
  return month>7||(month===7&&day>=31)?year:year-1;
}
export function currentSeason() {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Halifax',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
  return seasonForDate(parts.year+'-'+parts.month+'-'+parts.day);
}
export const seasonLabel=year=>year===null?'Season not set':year+'–'+(year+1);
function paymentSeason(row,metadata) {
  if(row.source_type==='tryout') {
    const dates=(Array.isArray(row.sessions_snapshot)?row.sessions_snapshot:[]).map(s=>s.session_date).filter(Boolean).sort();
    return seasonForDate(dates[0]);
  }
  const info=metadata.get(String(row.source_id));
  const session=seasonForDate(info?.session_date);
  if(session!==null)return session;
  const start=seasonForDate(info?.program?.program_start_date);
  if(start!==null)return start;
  const match=String(row.program?.season||'').match(/\b(20\d{2})\s*[-–/]\s*(20\d{2}|\d{2})\b/);
  return match?Number(match[1]):null;
}
function playerKey(row,metadata) {
  const dob=row.date_of_birth||metadata.get(String(row.source_id))?.date_of_birth;
  const name=[row.player_first,row.player_last].map(v=>String(v||'').trim().toLowerCase()).join('|');
  return dob?name+'|'+dob:row.source_type+'-'+row.source_id;
}
function familyDashboard(rows,metadata,selection,openPlayers=new Set(),openPayment=null) {
  const current=currentSeason();
  const entries=rows.map((row,index)=>({row,index,season:paymentSeason(row,metadata),player:playerKey(row,metadata)}));
  const years=[...new Set(entries.map(e=>e.season).filter(y=>y!==null).concat(current))].sort((a,b)=>b-a);
  const unknown=entries.some(e=>e.season===null);
  const active=rows.filter(r=>r.payment_status!=='cancelled');
  const outstanding=active.reduce((sum,r)=>sum+Number(r.balance_cents||0),0);
  const pending=active.reduce((sum,r)=>sum+Number(r.reported_cents||0),0);
  const paid=active.flatMap(r=>r.payments||[]).filter(p=>p.status==='confirmed'&&(selection==='all'||(selection!=='unknown'&&seasonForDate(p.payment_date)===Number(selection))))
    .reduce((sum,p)=>sum+Number(p.amount_cents||0),0);
  const visible=entries.filter(e=>selection==='all'||(selection==='unknown'?e.season===null:e.season===Number(selection)));
  const players=new Map();
  visible.forEach(entry=>{
    if(!players.has(entry.player))players.set(entry.player,[]);
    players.get(entry.player).push(entry);
  });
  const selectedPaid=selection==='all'?'Paid all years':selection==='unknown'?'Paid season not set':'Paid in '+seasonLabel(Number(selection));
  const options=years.map(y=>'<option value="'+y+'"'+(String(y)===selection?' selected':'')+'>'+seasonLabel(y)+(y===current?' · Current':'')+'</option>').join('')+
    (unknown?'<option value="unknown"'+(selection==='unknown'?' selected':'')+'>Season not set</option>':'')+
    '<option value="all"'+(selection==='all'?' selected':'')+'>All seasons</option>';
  const groups=[...players].sort((a,b)=>String(a[1][0].row.player_last||'').localeCompare(String(b[1][0].row.player_last||''))||String(a[1][0].row.player_first||'').localeCompare(String(b[1][0].row.player_first||''))).map(([key,items])=>{
    const name=[items[0].row.player_first,items[0].row.player_last].filter(Boolean).join(' ')||'Player';
    const balance=items.filter(e=>e.row.payment_status!=='cancelled').reduce((sum,e)=>sum+Number(e.row.balance_cents||0),0);
    const seasons=new Map();
    items.forEach(e=>{if(!seasons.has(e.season))seasons.set(e.season,[]);seasons.get(e.season).push(e);});
    const content=[...seasons].sort((a,b)=>(b[0]??-1)-(a[0]??-1)).map(([year,list])=>
      '<section class="family-payment-season"><h3>'+seasonLabel(year)+'</h3>'+list.map(e=>familyCard(e.row,e.index)).join('')+'</section>').join('');
    const target=items.some(e=>e.row.source_type+'-'+e.row.source_id===openPayment);
    return '<details class="family-payment-player" data-player-key="'+esc(key)+'"'+(openPlayers.has(key)||target?' open':'')+'>'+
      '<summary><span><strong>'+esc(name)+'</strong><small>'+items.length+' registration'+(items.length===1?'':'s')+'</small></span>'+
      '<span class="family-player-balance">'+money(balance)+'<small>Outstanding</small></span><span class="family-payment-chevron" aria-hidden="true"></span></summary>'+
      '<div class="family-payment-player-content">'+content+'</div></details>';
  }).join('');
  return '<div class="family-payment-overview"><div><strong>'+money(outstanding)+'</strong><span>Outstanding · all seasons</span></div>'+
    '<div><strong>'+money(pending)+'</strong><span>Awaiting verification</span></div>'+
    '<div><strong>'+money(paid)+'</strong><span>'+esc(selectedPaid)+'</span></div></div>'+
    '<label class="family-payment-filter">Season<select data-payment-season>'+options+'</select></label>'+
    '<p class="family-payment-note">Outstanding balances include reported payments until the academy confirms them.'+
    (unknown&&selection!=='unknown'&&selection!=='all'?' Some registrations have no season set. Choose All seasons to see them.':'')+'</p>'+
    (groups||'<p class="family-payment-empty">No registrations found for this season. Select another season to view older records.</p>');
}
function adminFamilyKey(row) {
  const email=String(row.email||'').trim().toLowerCase();
  return row.family_user_id || (email?'email:'+email:row.source_type+'-'+row.source_id);
}
function adminFamilyCounts(rows) {
  const families=new Map();
  rows.forEach(row=>{
    const key=adminFamilyKey(row);
    if(!families.has(key))families.set(key,{balance:0,pending:0,active:false,allPaid:true});
    const f=families.get(key);
    if(row.payment_status!=='cancelled'){
      f.active=true;f.balance+=Number(row.balance_cents||0);f.pending+=Number(row.reported_cents||0);
      if(row.payment_status!=='paid')f.allPaid=false;
    }
  });
  const list=[...families.values()];
  return {all:list.length,review:list.filter(f=>f.pending>0).length,
    outstanding:list.filter(f=>f.balance>0).length,paid:list.filter(f=>f.active&&f.allPaid).length};
}
function adminFamilyGroups(rows,query='',filter='all',openKeys=new Set()) {
  const families=new Map();
  rows.forEach((row,index)=>{
    const email=String(row.email||'').trim().toLowerCase();
    const key=adminFamilyKey(row);
    if(!families.has(key))families.set(key,{name:row.guardian_name||row.email||'Unlinked family',email:row.email||'',items:[]});
    families.get(key).items.push({row,index});
  });
  const needle=query.trim().toLowerCase();
  const groups=[...families].map(([key,f])=>{
    const active=f.items.filter(e=>e.row.payment_status!=='cancelled');
    const balance=active.reduce((n,e)=>n+Number(e.row.balance_cents||0),0);
    const pending=active.reduce((n,e)=>n+Number(e.row.reported_cents||0),0);
    return {key,...f,active,balance,pending};
  }).filter(f=>{
    const text=[f.name,f.email,...f.items.flatMap(e=>[e.row.player_first,e.row.player_last,title(e.row)])].join(' ').toLowerCase();
    return (!needle||text.includes(needle))&&(filter==='all'||(filter==='review'&&f.pending>0)||
      (filter==='outstanding'&&f.balance>0)||(filter==='paid'&&f.active.length>0&&f.active.every(e=>e.row.payment_status==='paid')));
  }).sort((a,b)=>Number(b.pending>0)-Number(a.pending>0)||b.balance-a.balance||a.name.localeCompare(b.name));
  if(!groups.length)return '<p class="admin-payment-empty">No families match this view.</p>';
  return groups.map(f=>{
    const players=new Map();
    f.items.forEach(e=>{
      const name=[e.row.player_first,e.row.player_last].filter(Boolean).join(' ')||'Player';
      const key=name.toLowerCase().trim();
      if(!players.has(key))players.set(key,{name,items:[]});
      players.get(key).items.push(e);
    });
    const playerHtml=[...players].sort((a,b)=>a[1].name.localeCompare(b[1].name)).map(([key,p])=>{
      const playerKey='player:'+f.key+':'+key;
      const balance=p.items.reduce((n,e)=>n+Number(e.row.balance_cents||0),0);
      const items=p.items.map(({row:r,index})=>{
        const itemKey='registration:'+r.source_type+'-'+r.source_id;
        const status=r.payment_status==='cancelled'?'Cancelled'+(refundStatus(r)?' · '+refundStatus(r):''):refundStatus(r)||paymentStatusLabel(r);
        return '<details class="admin-payment-registration" data-admin-open-key="'+esc(itemKey)+'"'+(openKeys.has(itemKey)?' open':'')+'>'+
          '<summary><span><small>'+(r.source_type==='tryout'?'Tryout':'Program')+'</small><strong>'+esc(title(r))+'</strong></span>'+
          '<span class="admin-registration-status">'+esc(status)+(r.reported_cents>0?' · Review pending':'')+'</span>'+
          '<span class="admin-registration-balance">'+(r.balance_cents===null?'—':money(r.balance_cents))+'<small>Outstanding</small></span><i class="family-payment-chevron" aria-hidden="true"></i></summary>'+
          card(r,index,true,true)+'</details>';
      }).join('');
      return '<details class="admin-payment-player" data-admin-open-key="'+esc(playerKey)+'"'+(openKeys.has(playerKey)?' open':'')+'>'+
        '<summary><span><strong>'+esc(p.name)+'</strong><small>'+p.items.length+' registration'+(p.items.length===1?'':'s')+'</small></span>'+
        '<span>'+money(balance)+' outstanding</span><i class="family-payment-chevron" aria-hidden="true"></i></summary>'+
        '<div class="admin-payment-player-content">'+items+'</div></details>';
    }).join('');
    return '<details class="admin-payment-family" data-admin-open-key="'+esc(f.key)+'"'+(openKeys.has(f.key)?' open':'')+'>'+
      '<summary><span><strong>'+esc(f.name)+'</strong><small>'+esc(f.email)+(f.email?' · ':'')+players.size+' player'+(players.size===1?'':'s')+' · '+f.items.length+' registration'+(f.items.length===1?'':'s')+'</small></span>'+
      '<span class="admin-family-balance"><strong>'+money(f.balance)+'</strong><small>Outstanding</small></span>'+
      (f.pending>0?'<span class="family-payment-status">Review pending</span>':'')+
      '<i class="family-payment-chevron" aria-hidden="true"></i></summary><div class="admin-payment-family-content">'+playerHtml+'</div></details>';
  }).join('');
}
function businessLedger(rows) {
  if(!rows.length)return '<p>No payment records available.</p>';
  return '<div class="admin-business-table-wrap"><table class="admin-business-table"><thead><tr>'+
    ['Family','Player','Registration','Amount due','Confirmed','Refunded','Net received','Outstanding','Awaiting verification','Status'].map(h=>'<th>'+h+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.guardian_name||r.email||'Unlinked family')+'</td><td>'+
    esc([r.player_first,r.player_last].filter(Boolean).join(' '))+'</td><td>'+esc(title(r))+'</td>'+
    [r.amount_due_cents,r.confirmed_cents,refundedAmount(r),Number(r.confirmed_cents||0)-refundedAmount(r),r.balance_cents,r.reported_cents].map(v=>'<td>'+money(v)+'</td>').join('')+
    '<td>'+esc(r.payment_status)+'</td></tr>').join('')+'</tbody></table></div>';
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
export async function fetchAdminPaymentPage(client,page=1,search='',filter='all',size=10) {
  const {data,error}=await client.rpc('kha_admin_payment_page',{
    p_page:page,p_size:size,p_search:search,p_filter:filter
  });
  if(error)throw error;
  return data;
}
export async function fetchAllAdminPayments(client) {
  const first=await fetchAdminPaymentPage(client,1,'','all',50);
  const rows=[...(first.registrations||[])];
  for(let page=2;page<=first.pages;page++){
    const next=await fetchAdminPaymentPage(client,page,'','all',50);
    rows.push(...(next.registrations||[]));
  }
  return rows;
}
export function mountPayments(client,root,box,admin=false,onLoad=()=>{}) {
  if(!root||!box)return async()=>{};
  let rows=[],metadata=new Map(),selection=null;
  const business=admin&&new URLSearchParams(window.location.search).get('view')==='business';
  let adminQuery='',adminFilter='all';
  let adminPage=1,adminMeta=null,adminRequest=0,searchTimer;
  const adminOpen=new Set();
  const openPlayers=new Set();
  let openPayment=null;
  function rememberFamilyState(){
    if(admin)return;
    root.querySelectorAll('.family-payment-player').forEach(item=>{
      if(item.open)openPlayers.add(item.dataset.playerKey);else openPlayers.delete(item.dataset.playerKey);
    });
    openPayment=root.querySelector('.family-payment-item[open]')?.dataset.paymentKey||null;
  }
  function renderFamily(){
    root.innerHTML=rows.length?familyDashboard(rows,metadata,selection,openPlayers,openPayment):'<p>No linked payments are available yet.</p>';
    if(openPayment)root.querySelectorAll('.family-payment-item').forEach(item=>{if(item.dataset.paymentKey===openPayment)item.open=true;});
  }
  function rememberAdmin(){
    root.querySelectorAll('[data-admin-open-key]').forEach(el=>{
      if(el.open)adminOpen.add(el.dataset.adminOpenKey);else adminOpen.delete(el.dataset.adminOpenKey);
    });
  }
  function renderAdminGroups(){
    const groups=root.querySelector('[data-admin-family-groups]');
    if(groups)groups.innerHTML=adminFamilyGroups(rows,'','all',adminOpen);
  }
  function adminPager(){
    if(!adminMeta)return '';
    const {page,pages,family_count:count,page_size:size}=adminMeta;
    const start=count?(page-1)*size+1:0,end=Math.min(page*size,count);
    return '<nav class="admin-payment-pagination" aria-label="Payment pages">'+
      '<span>Families '+start+'–'+end+' of '+count+' · Page '+page+' of '+pages+'</span>'+
      '<div><button type="button" data-payment-page="'+(page-1)+'" '+(page<=1?'disabled':'')+'>Previous</button>'+
      '<button type="button" data-payment-page="'+(page+1)+'" '+(page>=pages?'disabled':'')+'>Next</button></div></nav>';
  }
  function renderAdmin(){
    if(business){root.innerHTML=adminPager()+businessLedger(rows)+adminPager();return;}
    const activeSearch=document.activeElement?.matches('[data-admin-family-search]');
    const cursor=activeSearch?document.activeElement.selectionStart:null;
    const counts=adminMeta?.counts||adminFamilyCounts(rows);
    root.innerHTML='<div class="admin-payment-filters"><label>Search families, players or programs'+
      '<input type="search" data-admin-family-search placeholder="Search" value="'+esc(adminQuery)+'"></label>'+
      '</div><div class="admin-payment-filter-tabs" aria-label="Filter families">'+[['all','All families'],['review','Review pending'],['outstanding','Outstanding'],['paid','Paid']].map(([v,l])=>
        '<button type="button" data-admin-family-filter="'+v+'" aria-pressed="'+(v===adminFilter)+'">'+l+' <span>'+counts[v]+'</span></button>').join('')+'</div>'+
      adminPager()+'<div data-admin-family-groups></div>'+adminPager();
    renderAdminGroups();
    if(activeSearch){
      const input=root.querySelector('[data-admin-family-search]');
      input?.focus();if(cursor!==null)input?.setSelectionRange(cursor,cursor);
    }
  }
  const message=(text,kind='error')=>{box.textContent=text;box.className='alert '+kind;box.hidden=!text;};
  const reportError=error=>{
    if(error.code==='PAYMENT_SIGN_IN_REQUIRED')showPaymentSignIn(box,client);
    else message(error.message);
  };
  async function loadAdminPage(){
    rememberAdmin();
    const request=++adminRequest;
    if(!adminMeta)root.textContent='Loading payments…';
    try{
      const result=await fetchAdminPaymentPage(client,adminPage,adminQuery,adminFilter);
      if(request!==adminRequest)return;
      adminMeta=result;adminPage=result.page;rows=result.registrations||[];
      renderAdmin();onLoad(rows,result.totals);message('');
    }catch(error){
      if(request!==adminRequest)return;
      if(!adminMeta)root.textContent='Payments could not be loaded.';
      reportError(error);
    }
  }
  async function load(){
    if(admin)return loadAdminPage();
    rememberFamilyState();
    if(admin&&!business)rememberAdmin();
    root.textContent='Loading payments…';
    try{
      rows=((await invoke(client,{action:admin?'admin_list':'parent_list'})).registrations||[])
        .filter(r=>r.source_type!=='tryout'||Number(r.amount_due_cents)>0);
      const {data:refunds,error:refundError}=await client.rpc('kha_refund_history',{
        p_program_ids:rows.filter(r=>r.source_type==='program').map(r=>r.source_id),
        p_tryout_ids:rows.filter(r=>r.source_type==='tryout').map(r=>r.source_id)
      });
      if(refundError&&refundError.code!=='PGRST202')throw refundError;
      const programIds=rows.filter(r=>r.source_type==='program').map(r=>r.source_id);
      let cancellations=[];
      if(programIds.length){
        const {data,error}=await client.rpc('kha_program_cancellation_history',{p_ids:programIds});
        if(error&&error.code!=='PGRST202')throw error;
        cancellations=data||[];
      }
      rows.forEach(r=>{
        if(r.source_type==='program'&&cancellations.some(c=>String(c.registration_id)===String(r.source_id))){
          r.payment_status='cancelled';r.balance_cents=0;r.available_to_report_cents=0;
        }
        r.refunds=(refunds||[]).filter(f=>f.source_type===r.source_type&&String(f.source_id)===String(r.source_id));
        r.refunds_available=!refundError;
      });
      if(admin)renderAdmin();
      else {
        metadata=new Map();
        const programs=rows.filter(r=>r.source_type==='program');
        if(programs.length){
          const {data}=await client.from('registrations').select('id,date_of_birth,program:programs(program_start_date)').in('id',programs.map(r=>r.source_id));
          (data||[]).forEach(r=>metadata.set(String(r.id),r));
          const programIds=[...new Set(programs.filter(r=>!metadata.get(String(r.source_id))?.program?.program_start_date).map(r=>r.program_id).filter(Boolean))];
          if(programIds.length){
            const {data:sessions}=await client.from('program_sessions').select('id,program_id,session_date').in('program_id',programIds).order('session_date');
            (sessions||[]).forEach(s=>{
              programs.filter(r=>String(r.program_id)===String(s.program_id)).forEach(r=>{
                const info=metadata.get(String(r.source_id));
                if(!info||info.session_date)return;
                if(Array.isArray(r.selected_session_ids)&&r.selected_session_ids.length&&!r.selected_session_ids.some(id=>String(id)===String(s.id)))return;
                info.session_date=s.session_date;
              });
            });
          }
        }
        if(selection===null){
          openPayment=new URLSearchParams(window.location.search).get('payment');
          const target=rows.find(r=>r.source_type+'-'+r.source_id===openPayment);
          const current=String(currentSeason());
          const hasCurrent=rows.some(r=>paymentSeason(r,metadata)===Number(current));
          selection=target?(paymentSeason(target,metadata)===null?'unknown':String(paymentSeason(target,metadata))):hasCurrent?current:'all';
          if(!target)openPayment=null;
        }
        renderFamily();
      }
      onLoad(rows);
      message('');
    }catch(error){
      root.textContent='Payments could not be loaded.';
      reportError(error);
    }
  }
  root.addEventListener('change',event=>{
    if(admin||!event.target.matches('[data-payment-season]'))return;
    rememberFamilyState();
    selection=event.target.value;
    openPayment=null;
    renderFamily();
    root.querySelector('[data-payment-season]')?.focus();
  });
  root.addEventListener('input',event=>{
    if(!admin||business||!event.target.matches('[data-admin-family-search]'))return;
    rememberAdmin();adminQuery=event.target.value.slice(0,200);adminPage=1;
    ++adminRequest;clearTimeout(searchTimer);searchTimer=setTimeout(loadAdminPage,250);
  });
  root.addEventListener('submit',async event=>{
    const refund=event.target.closest('[data-refund-form]');
    if(admin&&refund){
      event.preventDefault();
      const row=rows[Number(refund.dataset.refundForm)];
      const amount=Math.round(Number(refund.elements.amount.value)*100);
      if(!Number.isSafeInteger(amount)||amount<1||amount>row.confirmed_cents-refundedAmount(row)||!refund.elements.returned.checked){
        message('Enter an amount within the remaining refundable balance.');return;
      }
      const cancel=refund.elements.cancel.checked;
      const cancelReason=refund.elements.cancel_reason.value.trim();
      if(cancel&&(amount!==row.confirmed_cents-refundedAmount(row)||row.reported_cents||cancelReason.length<3)){
        message('Cancellation requires a full refund, no pending payments and a cancellation reason.');return;
      }
      const button=refund.querySelector('button');button.disabled=true;
      refund.dataset.requestId ||= crypto.randomUUID();
      try{
        const reference=refund.elements.reference.value.trim();
        const {data:count,error:countError}=await client.rpc('kha_refund_reference_count',{p_reference:reference});
        if(countError)throw countError;
        if(Number(count)>0&&!confirm('This refund reference is already recorded. Continue only if this is a separate refund.')){button.disabled=false;return;}
        if(cancel&&!confirm('Record the refund and cancel this registration? The invoice and history will be retained.')){button.disabled=false;return;}
        const args={
          p_kind:row.source_type,p_source_id:String(row.source_id),p_amount:amount,
          p_method:refund.elements.method.value,p_date:refund.elements.date.value,
          p_reference:reference,p_reason:refund.elements.reason.value.trim(),
          p_request_id:refund.dataset.requestId
        };
        if(cancel)args.p_cancel_reason=cancelReason;
        const {error}=await client.rpc(cancel?'kha_record_refund_and_cancel':'kha_record_refund',args);
        if(error)throw error;
        await load();message(cancel?'Refund recorded and registration cancelled.':'Refund recorded. Original payment and invoice retained.','success');
      }catch(error){button.disabled=false;message(error.message||'Refund could not be recorded.');}
      return;
    }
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
    }catch(error){button.disabled=false;reportError(error);}
  });
  root.addEventListener('click',async event=>{
    const pageButton=event.target.closest('[data-payment-page]');
    if(admin&&pageButton){
      rememberAdmin();adminPage=Number(pageButton.dataset.paymentPage);adminOpen.clear();
      await loadAdminPage();
      root.querySelector('.admin-payment-pagination')?.scrollIntoView({block:'nearest'});
      return;
    }
    const filter=event.target.closest('[data-admin-family-filter]');
    if(admin&&!business&&filter){
      rememberAdmin();adminFilter=filter.dataset.adminFamilyFilter;adminPage=1;adminOpen.clear();
      clearTimeout(searchTimer);await loadAdminPage();return;
    }
    const receipt=event.target.closest('[data-refund-receipt]');
    if(receipt){
      const row=rows[Number(receipt.dataset.index)], i=Number(receipt.dataset.refundReceipt);
      const f=i===-1?row.refund:row.refunds[i];
      if(f)printRefundReceipt(row,f,message);
      return;
    }
    const cancelButton=event.target.closest('[data-cancel-refunded]');
    if(cancelButton&&admin){
      const row=rows[Number(cancelButton.dataset.cancelRefunded)];
      const reason=prompt('Why should this registration be cancelled?');
      if(reason===null)return;
      if(reason.trim().length<3||reason.trim().length>1000){message('Enter a reason between 3 and 1000 characters.');return;}
      if(!confirm('Cancel this fully refunded registration? The invoice and history will be retained.'))return;
      cancelButton.disabled=true;
      try{
        const {error}=await client.rpc('kha_cancel_refunded_registration',{p_kind:row.source_type,p_source_id:String(row.source_id),p_reason:reason.trim()});
        if(error)throw error;
        await load();message('Registration cancelled. Financial history retained.','success');
      }catch(error){cancelButton.disabled=false;message(error.message);}
      return;
    }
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
    }catch(error){b.disabled=false;reportError(error);}
  });
  return load;
}
