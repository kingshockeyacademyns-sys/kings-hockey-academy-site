import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { mountPayments, fetchAllAdminPayments } from './financial-payments.js?v=payment-pages-1';
import { mountAccountingDiscounts } from './accounting-discounts.js?v=1';
const client=window.KHA_SUPABASE_URL&&window.KHA_SUPABASE_PUBLISHABLE_KEY
  ?createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY):null;
const $=s=>document.querySelector(s);
const box=$('[data-payment-message]');
const money=v=>new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(Number(v||0)/100);
function stats(data,totals){
  $('[data-stat-due]').textContent=money(totals.amount_due_cents);
  const confirmed=Number(totals.confirmed_cents||0);
  const refunded=Number(totals.refunded_cents||0);
  $('[data-stat-confirmed]').textContent=money(confirmed);
  $('[data-stat-refunded]').textContent=money(refunded);
  $('[data-stat-net]').textContent=money(confirmed-refunded);
  $('[data-stat-balance]').textContent=money(totals.balance_cents);
  const reports=$('[data-stat-reports]');
  if(reports) reports.textContent=String(totals.reports||0);
}
async function start(){
  const main=$('.account-admin-main');
  if(!client){box.textContent='Supabase is not configured.';box.hidden=false;return;}
  const {data:{session}}=await client.auth.getSession();
  if(!session){location.replace('parent-account.html');return;}
  const view=new URLSearchParams(location.search).get('view')||'tracker';
  const business=view==='business', discounts=view==='discounts';
  const [{data:allowed},{data:programManager}]=await Promise.all([
    client.rpc('kha_has_admin_permission',{p_permission:'families.manage'}),
    client.rpc('kha_has_admin_permission',{p_permission:'programs.manage'})
  ]);
  if(!allowed&&programManager&&!discounts){location.replace('admin-accounting.html?view=discounts');return;}
  if((discounts&&!programManager)||(!allowed&&!programManager)){box.textContent='Accounting management permission required.';box.hidden=false;return;}
  main.hidden=false;
  $(`[data-payment-view="${discounts?'discounts':business?'business':'tracker'}"]`).setAttribute('aria-current','page');
  $('[data-business-stats]').hidden=!business;
  $('[data-payment-export]').hidden=!business;
  $('[data-payment-list-section]').hidden=discounts;
  $('[data-payment-privacy]').hidden=discounts;
  $('[data-payment-refresh]').hidden=discounts;
  $('[data-discounts-view]').hidden=!discounts;
  if(!allowed){
    $('[data-payment-view="tracker"]').hidden=true;
    $('[data-payment-view="business"]').hidden=true;
  }
  if(!programManager)$('[data-payment-view="discounts"]').hidden=true;
  $('[data-payment-admin-email]').textContent=session.user.email||'';
  document.addEventListener('click',async e=>{if(e.target.closest('[data-admin-logout]')){await client.auth.signOut();location.replace('parent-account.html');}});
  if(discounts){
    $('[data-payment-intro]').textContent='Manage program discounts and discount codes.';
    mountAccountingDiscounts(client);
    return;
  }
  if(business){
    $('[data-payment-intro]').textContent='Review registration totals and export the payment ledger.';
    $('[data-payment-section-label]').textContent='REGISTRATION LEDGER';
    $('#payment-list-heading').textContent='Business ledger';
    $('[data-payment-list-help]').textContent='Amounts are shown in Canadian dollars.';
  }
  const load=mountPayments(client,$('[data-payment-list]'),$('[data-payment-feedback]'),true,stats);
  $('[data-payment-refresh]').onclick=load;
  $('[data-payment-export]').onclick=async()=>{
    const button=$('[data-payment-export]');button.disabled=true;
    try{
    const rows=await fetchAllAdminPayments(client);
    const cell=v=>{let s=String(v??'');if(/^[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
    const lines=[['Family','Email','Source','Title','Player','Amount due CAD','Confirmed CAD','Refunded CAD','Net received CAD','Outstanding CAD','Awaiting verification CAD','Status'],
      ...rows.map(r=>[r.guardian_name,r.email,r.source_type,r.tryout?.title||r.program?.title||r.program_type,r.player_first+' '+r.player_last,
        r.amount_due_cents===null?'':r.amount_due_cents/100,r.confirmed_cents/100,
        (Number(r.refund?.amount_cents||0)+(r.refunds||[]).reduce((n,f)=>n+Number(f.amount_cents||0),0))/100,
        (Number(r.confirmed_cents||0)-Number(r.refund?.amount_cents||0)-(r.refunds||[]).reduce((n,f)=>n+Number(f.amount_cents||0),0))/100,
        r.balance_cents===null?'':r.balance_cents/100,r.reported_cents/100,r.payment_status])];
    const url=URL.createObjectURL(new Blob(['\uFEFF',lines.map(line=>line.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='kha-payment-ledger.csv';a.click();URL.revokeObjectURL(url);
    }catch(error){box.textContent=error.message||'The full ledger could not be exported.';box.hidden=false;}
    finally{button.disabled=false;}
  };
  await load();
}
start();
