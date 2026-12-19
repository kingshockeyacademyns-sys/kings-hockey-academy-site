import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const teams = {
  'nova-scotia-kings': { name:'Nova Scotia Kings', logo:'assets/nova-scotia-kings.png' },
  'nova-scotia-vipers': { name:'Nova Scotia Vipers', logo:'assets/nova-scotia-vipers.png' },
  'quebec-predators': { name:'Quebec Predators', logo:'assets/quebec-predators-transparent.png' },
  'montreal-sentinels': { name:'Montreal Sentinels', logo:'assets/montreal-sentinels-transparent.png' }
};
const ages = ['U9','U11','U13','U15'];
const params = new URLSearchParams(location.search);
const slug = params.get('team');
const team = teams[slug];
let age = ages.includes((params.get('age')||'').toUpperCase()) ? params.get('age').toUpperCase() : 'all';
const $ = selector => document.querySelector(selector);
const notice = (text) => { const box=$('[data-team-page-message]');box.textContent=text;box.hidden=!text; };
const configured = window.KHA_SUPABASE_URL?.startsWith('https://') && window.KHA_SUPABASE_PUBLISHABLE_KEY && !window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_');
const client = configured ? createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;

function renderScope() {
  const query = new URLSearchParams({team:slug});
  if(age!=='all')query.set('age',age);
  history.replaceState(null,'','admin-team.html?'+query);
  document.querySelectorAll('[data-workspace-age]').forEach(button => {
    button.setAttribute('aria-pressed',String(button.dataset.workspaceAge===age));
  });
  $('[data-workspace-scope-label]').textContent=age==='all'?'All age groups':age;
  $('[data-workspace-note]').textContent=age==='all'
    ? 'All age groups are selected. Choose an age group to open its specific workspace.'
    : 'Roster, schedule and staff links open with '+age+' selected. Tryouts are managed for the whole team.';
  const teamQuery=new URLSearchParams({team:slug});
  if(age!=='all')teamQuery.set('age',age);
  const staffQuery=new URLSearchParams({team:slug});
  if(age!=='all')staffQuery.set('age_group',age);
  $('[data-workspace-tool="roster"]').href='admin-team-roster.html?'+teamQuery;
  $('[data-workspace-tool="schedule"]').href='admin-team-schedule.html?'+teamQuery;
  $('[data-workspace-tool="staff"]').href='admin-team-staff.html?'+staffQuery;
  $('[data-workspace-tool="tryouts"]').href='admin-tryouts.html?team='+encodeURIComponent(slug);
}

async function init() {
  if(!team){notice('Select a team from the All Teams page.');return;}
  if(!client){notice('The account portal is not configured.');return;}
  const {data,error}=await client.auth.getSession();
  if(error||!data.session){location.replace('parent-account.html');return;}
  const permissions=['rosters.view','rosters.manage','schedules.manage','staff.manage','tryouts.manage'];
  const checks=await Promise.all(permissions.map(p_permission=>client.rpc('kha_has_admin_permission',{p_permission})));
  const allowed=Object.fromEntries(permissions.map((p,i)=>[p,!checks[i].error&&checks[i].data===true]));
  if(!Object.values(allowed).some(Boolean)){notice('This workspace requires team management access.');return;}
  document.title=team.name+' | Team Workspace | Kings Hockey Academy';
  $('[data-team-heading]').textContent=team.name;
  $('[data-team-breadcrumb]').textContent=team.name;
  const logo=$('[data-team-logo]');logo.src=team.logo;logo.alt=team.name+' logo';
  $('[data-team-page-email]').textContent=data.session.user.email||'';
  const select=$('[data-workspace-team]');select.value=slug;
  select.addEventListener('change',()=>{const q=new URLSearchParams({team:select.value});if(age!=='all')q.set('age',age);location.assign('admin-team.html?'+q);});
  document.querySelectorAll('[data-workspace-age]').forEach(button=>button.addEventListener('click',()=>{age=button.dataset.workspaceAge;renderScope();}));
  $('[data-workspace-tool="roster"]').hidden=!(allowed['rosters.view']||allowed['rosters.manage']);
  $('[data-workspace-tool="schedule"]').hidden=!allowed['schedules.manage'];
  $('[data-workspace-tool="staff"]').hidden=!allowed['staff.manage'];
  $('[data-workspace-tool="tryouts"]').hidden=!allowed['tryouts.manage'];
  $('[data-workspace-tryouts]').hidden=!allowed['tryouts.manage'];
  renderScope();
  $('.team-workspace').hidden=false;
  $('[data-team-page-logout]')?.addEventListener('click',async()=>{await client.auth.signOut();location.replace('parent-account.html');});
}
init().catch(()=>notice('The team workspace could not be loaded. Please refresh and try again.'));
