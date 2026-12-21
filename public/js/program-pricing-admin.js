import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const client=createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const manager=document.querySelector('[data-discount-manager]');
const form=manager?.querySelector('[data-code-form]');
const status=manager?.querySelector('[data-code-status]');
const list=manager?.querySelector('[data-code-list]');
async function refreshCodes(){
  const {data,error}=await client.from('program_discount_codes').select('*').order('created_at',{ascending:false});
  if(error){status.textContent=error.message;return}
  list.innerHTML=(data||[]).map(c=>`<p><strong>${esc(c.code)}</strong> · ${esc(c.value)}${c.kind==='percent'?'%':' CAD'} · ${c.active?'Active':'Inactive'} <button type="button" data-toggle-code="${esc(c.id)}" data-active="${c.active}">${c.active?'Deactivate':'Activate'}</button></p>`).join('')||'<p>No codes yet.</p>';
}
if(form){
  manager.addEventListener('toggle',async()=>{
    if(!manager.open||manager.dataset.loaded)return;
    const {data,error}=await client.from('programs').select('id,title').order('title');
    if(error){status.textContent=error.message;return}
    for(const p of data) form.elements.program_id.add(new Option(p.title,p.id));
    manager.dataset.loaded='1';await refreshCodes();
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();const v=Object.fromEntries(new FormData(form));
    if(v.kind==='percent'&&Number(v.value)>100){status.textContent='Percentage cannot exceed 100.';return}
    const {error}=await client.from('program_discount_codes').insert({
      code:v.code.trim().toUpperCase(),kind:v.kind,value:Number(v.value),program_id:v.program_id||null,
      starts_on:v.starts_on||null,ends_on:v.ends_on||null,max_uses:v.max_uses?Number(v.max_uses):null,
      max_per_family:Number(v.max_per_family),stack_with_siblings:v.stack==='on'
    });
    status.textContent=error?error.message:'Discount code saved.';
    if(!error){form.reset();await refreshCodes()}
  });
  list.addEventListener('click',async e=>{
    const b=e.target.closest('[data-toggle-code]');if(!b)return;
    b.disabled=true;const {error}=await client.from('program_discount_codes').update({active:b.dataset.active!=='true'}).eq('id',b.dataset.toggleCode);
    status.textContent=error?error.message:'Code updated.';await refreshCodes();
  });
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-edit-program-pricing]');if(!b)return;
  const panel=b.closest('[data-program-card]')?.querySelector('[data-program-pricing-editor]');if(!panel)return;
  if(!panel.hidden){panel.hidden=true;return}
  const {data:p,error}=await client.from('programs').select('*').eq('id',b.dataset.editProgramPricing).single();
  if(error){alert(error.message);return}
  const legacy=Number(String(p.fee||'').replace(/[^0-9.]/g,''))||0;
  const price=p.session_price_cents==null?(p.session_count?legacy/p.session_count:0):p.session_price_cents/100;
  panel.innerHTML=`<h4>Program pricing</h4><form class="program-editor">
    <label>Total sessions<input name="count" type="number" min="1" max="1000" required value="${esc(p.session_count||'')}"></label>
    <label>Price per session (CAD)<input name="price" type="number" min="0" step="0.01" required value="${price.toFixed(2)}"></label>
    <label>Full program discount (%)<input name="pct" type="number" min="0" max="100" step="0.01" required value="${esc(p.full_program_discount_pct||0)}"></label>
    <label>Full price override (CAD)<input name="override" type="number" min="0" step="0.01" value="${p.full_program_price_cents==null?'':p.full_program_price_cents/100}"></label>
    <label><input name="enabled" type="checkbox" ${p.sibling_discount_enabled?'checked':''}> Multi-player discount</label>
    <label>Discount tiers (%)<input name="tiers" required value="${esc((p.sibling_discount_tiers||[0,10,15,20]).join(', '))}"></label>
    <button class="button button-gold" type="submit">SAVE PRICING</button><p role="status"></p></form>`;
  panel.hidden=false;
  panel.querySelector('form').addEventListener('submit',async event=>{
    event.preventDefault();const v=Object.fromEntries(new FormData(event.currentTarget));
    const tiers=v.tiers.split(',').map(x=>Number(x.trim()));
    const msg=panel.querySelector('[role=status]');
    if(tiers.length>20||v.tiers.split(',').some(x=>!x.trim())||tiers.some(x=>!Number.isFinite(x)||x<0||x>100)){msg.textContent='Enter up to 20 valid percentages.';return}
    const total=v.override!==''?Number(v.override):Math.round(Number(v.price)*Number(v.count)*(1-Number(v.pct)/100)*100)/100;
    const {error}=await client.from('programs').update({session_count:Number(v.count),session_price_cents:Math.round(Number(v.price)*100),
      full_program_discount_pct:Number(v.pct),full_program_price_cents:v.override===''?null:Math.round(Number(v.override)*100),
      sibling_discount_enabled:v.enabled==='on',sibling_discount_tiers:tiers,fee:total.toFixed(2)}).eq('id',p.id);
    msg.textContent=error?error.message:'Pricing saved. Existing registrations keep their original totals.';
  });
});
