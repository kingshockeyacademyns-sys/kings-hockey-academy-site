import {createClient} from 'https://esm.sh/@supabase/supabase-js@2';
import {rosterCsv,rosterTeamName} from './roster-csv.mjs';

const panel=document.querySelector('[data-roster-export]');
const button=panel?.querySelector('button');
const status=panel?.querySelector('[role=status]');
const params=new URLSearchParams(location.search);
const team=params.get('team') || '';
const validTeams=['nova-scotia-kings','nova-scotia-vipers','quebec-predators','montreal-sentinels'];
const requestedAge=(params.get('age') || '').toUpperCase();
const fixedAge=['U9','U11','U13','U15'].includes(requestedAge) ? requestedAge : '';
const ageFilter=document.querySelector('[data-roster-age-filter]');
let client;
async function adminAccess() {
  const {data,error}=await client.rpc('kha_is_admin');
  return !error && data===true;
}
async function download() {
  button.disabled=true;status.textContent='Preparing CSV…';
  try {
    if(!await adminAccess())throw new Error('Administrator access is required.');
    const age=fixedAge || ageFilter?.value || 'all';
    const grants=[];
    for(let offset=0;;offset+=500){
      let query=client.from('team_age_group_access')
        .select('id,team_slug,age_group,jersey_number,position,leadership_role')
        .not('player_id','is',null).order('id').range(offset,offset+499);
      if(team)query=query.eq('team_slug',team);
      if(age!=='all')query=query.eq('age_group',age);
      const {data,error}=await query;
      if(error)throw new Error('Could not read roster details.');
      grants.push(...(data || []));
      if(!data || data.length<500)break;
    }
    if(!grants.length)throw new Error('No players in this roster selection.');
    // The existing administrator-only roster service supplies player names.
    const {data,error}=await client.functions.invoke('manage-family-accounts',{body:{action:'list_team_rosters'}});
    if(error || data?.error || !Array.isArray(data?.roster))throw new Error('Could not read player names.');
    const names=new Map(data.roster.map(row=>[row.id,[row.player?.first_name,row.player?.last_name].filter(Boolean).join(' ')]));
    if(grants.some(row=>!names.get(row.id)))throw new Error('Some player names are unavailable. The CSV was not downloaded.');
    const rows=grants.map(row=>({...row,player:names.get(row.id)}));
    const blob=new Blob([rosterCsv(rows)],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob), link=document.createElement('a');
    link.href=url;
    link.download='kings-roster-'+(team || 'all-teams')+(age==='all'?'':'-'+age.toLowerCase())+'.csv';
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
    status.textContent='Downloaded '+rows.length+' roster entries.';
  } catch(err) { status.textContent=err.message || 'Could not download the roster.'; }
  finally { button.disabled=false; }
}
async function initialize() {
  if(!panel || (team && !validTeams.includes(team)))return;
  client=createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY);
  const {data:{session}}=await client.auth.getSession();
  if(!session || !await adminAccess())return;
  button.textContent=team ? 'Download roster CSV' : 'Download all rosters CSV';
  panel.hidden=false;
  button.addEventListener('click',download);
  client.auth.onAuthStateChange((_event,session)=>{if(!session)panel.hidden=true;});
}
initialize().catch(()=>{if(panel)panel.hidden=true;});
