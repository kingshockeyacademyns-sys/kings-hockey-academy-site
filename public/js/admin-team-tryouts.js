import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const teams = {
  'nova-scotia-kings': 'Nova Scotia Kings',
  'nova-scotia-vipers': 'Nova Scotia Vipers',
  'quebec-predators': 'Quebec Predators',
  'montreal-sentinels': 'Montreal Sentinels'
};
const params = new URLSearchParams(location.search);
const slug = params.get('team');
const root = document.querySelector('[data-team-tryout-admin-list]');
const manageLink = document.querySelector('[data-team-tryout-manage]');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]));

async function init() {
  if (!root || !teams[slug]) {
    if (root) root.textContent = 'Select a valid team to view its tryout registrations.';
    return;
  }
  if (manageLink) manageLink.href = `admin-tryouts.html?team=${encodeURIComponent(slug)}`;
  if (!window.KHA_SUPABASE_URL || !window.KHA_SUPABASE_PUBLISHABLE_KEY) {
    root.textContent = 'Supabase is not configured.';
    return;
  }
  const client = createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY);
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) { location.replace('parent-account.html'); return; }
  const { data: canManageTryouts, error: adminError } = await client.rpc('kha_has_admin_permission', { p_permission: 'tryouts.manage' });
  if (adminError || canManageTryouts !== true) {
    root.textContent = 'This section is restricted to approved academy administrators.';
    if (manageLink) manageLink.hidden = true;
    return;
  }

  const { data: opportunities, error } = await client
    .from('tryout_opportunities').select('*').eq('team_slug', slug)
    .order('created_at', { ascending: false });
  if (error) { root.textContent = `Could not load team tryouts: ${error.message}`; return; }
  if (!opportunities?.length) {
    root.innerHTML = '<p class="team-page-description">No tryout registrations have been created for this team yet.</p>';
    return;
  }

  const rendered = await Promise.all(opportunities.map(async opportunity => {
    const { data: submissions, error: submissionsError } = await client
      .from('tryout_submissions').select('*').eq('tryout_id', opportunity.id)
      .order('created_at', { ascending: false });
    return { opportunity, submissions: submissions || [], submissionsError };
  }));

  root.innerHTML = rendered.map(({ opportunity: t, submissions, submissionsError }) => `
    <article class="team-tryout-admin-card">
      <div class="team-tryout-admin-card-head">
        <div><h3>${esc(t.title)}</h3><p>${esc(t.age_groups?.join(', ') || '')} · ${esc(t.dates || '')} · ${esc(t.location || '')}</p></div>
        <span class="team-tryout-status">${t.is_published ? (t.is_open ? 'PUBLISHED · OPEN' : 'PUBLISHED · CLOSED') : 'PRIVATE · NOT PUBLISHED'}</span>
      </div>
      <h4>SUBMISSIONS (${submissions.length})</h4>
      ${submissionsError ? `<p>Could not load submissions: ${esc(submissionsError.message)}</p>` :
        submissions.length ? submissions.map(s => `
          <details class="team-tryout-submission">
            <summary><strong>${esc(s.player_first)} ${esc(s.player_last)}</strong> · ${esc(s.age_group)} · DOB ${esc(s.date_of_birth)} · ${esc(new Date(s.created_at).toLocaleString())}</summary>
            <div class="team-tryout-submission-details">
              <p>Parent/guardian: ${esc(s.guardian_name)} · <a href="mailto:${esc(s.email)}">${esc(s.email)}</a> · ${esc(s.phone)}</p>
              <pre>${esc(JSON.stringify({
                emergency_contact: s.emergency_contact,
                player_details: s.player_details,
                additional_answers: s.custom_answers,
                waiver_acceptances: s.waiver_acceptances
              }, null, 2))}</pre>
            </div>
          </details>`).join('') : '<p>No applications have been received for this tryout yet.</p>'}
      <p><a class="button button-light" href="admin-tryouts.html?team=${encodeURIComponent(slug)}">MANAGE THIS TRYOUT ↗</a></p>
    </article>`).join('');
}
const panel=document.querySelector('[data-workspace-tryouts]');
if(panel){
  let loaded=false;
  panel.addEventListener('toggle',()=>{
    if(panel.open&&!loaded){loaded=true;void init().catch(()=>{root.textContent='Tryout submissions could not be loaded. Please refresh.';});}
  });
}else void init();
