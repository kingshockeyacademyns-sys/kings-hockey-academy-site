const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function mountAccountingDiscounts(client){
  const manager=document.querySelector('[data-discount-manager]');
  const form=manager.querySelector('[data-code-form]');
  const status=manager.querySelector('[data-code-status]');
  const list=manager.querySelector('[data-code-list]');
  const settings=document.querySelector('[data-program-discount-form]');
  const settingsStatus=document.querySelector('[data-program-discount-status]');
  let programs=[];
  async function refreshCodes(){
    const {data,error}=await client.from('program_discount_codes').select('*').order('created_at',{ascending:false});
    if(error){status.textContent=error.message;return;}
    list.innerHTML=(data||[]).map(c=>`<p><strong>${esc(c.code)}</strong> · ${esc(c.value)}${c.kind==='percent'?'%':' CAD'} · ${c.active?'Active':'Inactive'} <button type="button" data-toggle-code="${esc(c.id)}" data-active="${c.active}">${c.active?'Deactivate':'Activate'}</button></p>`).join('')||'<p>No codes yet.</p>';
  }
  manager.open=true;
  void refreshCodes();
  form.addEventListener('submit',async e=>{
    e.preventDefault();const v=Object.fromEntries(new FormData(form));
    if(v.kind==='percent'&&Number(v.value)>100){status.textContent='Percentage cannot exceed 100.';return;}
    const {error}=await client.from('program_discount_codes').insert({
      code:v.code.trim().toUpperCase(),kind:v.kind,value:Number(v.value),program_id:v.program_id||null,
      starts_on:v.starts_on||null,ends_on:v.ends_on||null,max_uses:v.max_uses?Number(v.max_uses):null,
      max_per_family:Number(v.max_per_family),stack_with_siblings:v.stack==='on'
    });
    status.textContent=error?error.message:'Discount code saved.';
    if(!error){form.reset();await refreshCodes();}
  });
  list.addEventListener('click',async e=>{
    const b=e.target.closest('[data-toggle-code]');if(!b)return;
    b.disabled=true;
    const {error}=await client.from('program_discount_codes').update({active:b.dataset.active!=='true'}).eq('id',b.dataset.toggleCode);
    status.textContent=error?error.message:'Code updated.';await refreshCodes();
  });
  void (async()=>{
    const {data,error}=await client.from('programs')
      .select('id,title,session_price_cents,session_count,full_program_discount_pct,full_program_price_cents,sibling_discount_enabled,sibling_discount_tiers')
      .order('title');
    if(error){settingsStatus.textContent=error.message;return;}
    programs=data||[];
    for(const p of programs){
      form.elements.program_id.add(new Option(p.title,p.id));
      if(p.session_price_cents!=null)settings.elements.program.add(new Option(p.title,p.id));
    }
    if(!programs.some(p=>p.session_price_cents!=null))settingsStatus.textContent='Set a session price and count in Programs to configure program discounts.';
  })();
  settings.elements.program.addEventListener('change',()=>{
    const p=programs.find(item=>item.id===settings.elements.program.value);
    if(!p)return;
    settings.elements.percent.value=p.full_program_discount_pct??0;
    settings.elements.override.value=p.full_program_price_cents==null?'':p.full_program_price_cents/100;
    settings.elements.enabled.checked=Boolean(p.sibling_discount_enabled);
    settings.elements.tiers.value=(p.sibling_discount_tiers||[0,10,15,20]).join(', ');
    settingsStatus.textContent='';
  });
  settings.addEventListener('submit',async e=>{
    e.preventDefault();const v=Object.fromEntries(new FormData(settings));
    const tiers=v.tiers.split(',').map(x=>Number(x.trim()));
    if(tiers.length>20||v.tiers.split(',').some(x=>!x.trim())||tiers.some(x=>!Number.isFinite(x)||x<0||x>100)){
      settingsStatus.textContent='Enter up to 20 percentages between 0 and 100.';return;
    }
    const {error}=await client.from('programs').update({
      full_program_discount_pct:Number(v.percent),full_program_price_cents:v.override===''?null:Math.round(Number(v.override)*100),
      sibling_discount_enabled:v.enabled==='on',sibling_discount_tiers:tiers
    }).eq('id',v.program);
    settingsStatus.textContent=error?error.message:'Discounts saved. Existing registration totals stay unchanged.';
  });
}
