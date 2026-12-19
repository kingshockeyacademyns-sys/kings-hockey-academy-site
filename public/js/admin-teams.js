import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const configured=window.KHA_SUPABASE_URL?.startsWith('https://')&&window.KHA_SUPABASE_PUBLISHABLE_KEY&&!window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_');
const client=configured?createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY):null;
const message=document.querySelector('[data-teams-admin-message]');
function notice(text,error=false){if(!message)return;message.textContent=text;message.className=`alert ${error?'error':'success'} admin-message`;message.hidden=!text;}
async function init(){
  if(!client){notice('Supabase configuration is missing. Check public/supabase-config.js.',true);return;}
  const {data,error}=await client.auth.getSession();
  if(error||!data.session){location.replace('parent-account.html');return;}
  const permissions=['rosters.view','rosters.manage','schedules.manage','staff.manage','tryouts.manage'];
  const results=await Promise.all(permissions.map(p_permission=>client.rpc('kha_has_admin_permission',{p_permission})));
  const allowed=results.map(r=>!r.error&&r.data===true);
  if(!allowed.some(Boolean)){notice('This page requires team management access.',true);document.querySelector('.admin-team-grid')?.setAttribute('hidden','');return;}
  document.querySelector('[data-teams-staff]').hidden=!allowed[3];
  document.querySelector('[data-teams-schedule]').hidden=!allowed[2];
  const email=document.querySelector('[data-teams-admin-email]');if(email)email.textContent=data.session.user.email||'';
  document.querySelector('[data-teams-admin-logout]')?.addEventListener('click',async()=>{await client.auth.signOut();location.replace('parent-account.html');});
}
init();
