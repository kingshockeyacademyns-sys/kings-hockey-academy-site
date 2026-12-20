import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { mountCoachAccountNav } from './coach-account-nav.js?v=1';

const status=document.querySelector('[data-coaching-status]');
const workspace=document.querySelector('[data-coaching-workspace]');
async function initialize() {
  const client=createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY);
  const {data:{session},error}=await client.auth.getSession();
  if(error)throw error;
  if(!session){location.replace('parent-account.html');return;}
  const {data:role,error:roleError}=await client.rpc('kha_practice_access');
  let access=role||{};
  if(roleError) {
    if(roleError.code!=='PGRST202')throw roleError;
    const {data:isAdmin,error:adminError}=await client.rpc('kha_is_admin');
    if(adminError)throw adminError;
    access={is_admin:isAdmin===true};
  }
  if(!access.is_admin&&(!access.is_head_coach||!(access.delete_version>=2))) {
    status.textContent='Coaching tools are available to administrators and assigned head coaches.';
    return;
  }
  if(access.is_admin) {
    document.querySelector('.admin-head').hidden=false;
  } else {
    await mountCoachAccountNav(workspace, client, session);
  }
  status.hidden=true;workspace.hidden=false;
}
initialize().catch(()=>{status.textContent='Coaching access could not be verified. Please reload or contact the academy.';});
