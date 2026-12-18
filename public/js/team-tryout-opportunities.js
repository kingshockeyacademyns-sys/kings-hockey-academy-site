import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const slug=document.body.dataset.teamSlug;
const root=document.querySelector('[data-team-tryouts]');
const teams={'nova-scotia-kings':'Nova Scotia Kings','nova-scotia-vipers':'Nova Scotia Vipers','quebec-predators':'Quebec Predators','montreal-sentinels':'Montreal Sentinels'};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function load() {
  if(!root||!teams[slug]||!window.KHA_SUPABASE_URL||!window.KHA_SUPABASE_PUBLISHABLE_KEY)return;
  const client=createClient(window.KHA_SUPABASE_URL,window.KHA_SUPABASE_PUBLISHABLE_KEY);
  const {data,error}=await client.from('tryout_opportunities')
    .select('id,title,description,dates,location,age_groups,fee_cents,tryout_sessions(session_number,session_title,session_date,start_time,end_time,location,is_cancelled)')
    .eq('team_slug',slug).eq('is_published',true).eq('is_open',true).order('created_at',{ascending:false});
  if(error||!data?.length){root.hidden=true;return;}
  root.hidden=false;
  root.innerHTML='<div class="wrap"><p class="eyebrow dark"><span></span> TEAM OPPORTUNITIES</p><h2>TRYOUT<br><em>REGISTRATION.</em></h2><div class="team-tryout-grid">'+
    data.map(t=>{
      const sessions=(t.tryout_sessions||[]).filter(s=>!s.is_cancelled).sort((a,b)=>a.session_number-b.session_number);
      const schedule=sessions.length?'<ul>'+sessions.map(s=>'<li>'+esc([s.session_title,s.session_date,String(s.start_time).slice(0,5)+'–'+String(s.end_time).slice(0,5),s.location].join(' · '))+'</li>').join('')+'</ul>':
        '<p>'+esc(t.dates)+' · '+esc(t.location)+'</p>';
      const fee=t.fee_cents?new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(t.fee_cents/100):'Free';
      return '<article class="team-tryout-card"><p class="eyebrow dark">'+esc(teams[slug])+'</p><h3>'+esc(t.title)+'</h3><p>'+esc(t.description)+'</p>'+schedule+
        '<p>Age groups: '+esc((t.age_groups||[]).join(', '))+' · '+esc(fee)+'</p><a class="button button-gold" href="team-tryout-registration.html?id='+encodeURIComponent(t.id)+'&team='+encodeURIComponent(slug)+'">REGISTER FOR TRYOUTS ↗</a></article>';
    }).join('')+'</div></div>';
}
load();
