import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const $ = selector => document.querySelector(selector);
const notice = $('[data-admin-message]');
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const fail = message => { notice.textContent = message; notice.hidden = false; };

const groups = [
  {
    title: 'Registration management',
    links: [
      ['Programs', 'admin-programs.html', 'Create and manage registration forms.', ['programs.manage']],
      ['Submissions', 'admin-submissions.html', 'Review and export program registrations.', ['registrations.view', 'registrations.manage']],
      ['Tryout registrations', 'admin-tryouts.html', 'Manage tryouts and their submissions.', ['tryouts.manage']],
      ['Academy evaluations', 'admin-academy-evaluations.html', 'Score registered players and review selection decisions.', ['tryouts.manage']],
      ['Waivers', 'admin-waivers.html', 'Update registration waiver wording.', ['waivers.manage']]
    ]
  },
  {
    title: 'Families & administration',
    links: [
      ['Parent accounts', 'admin-accounts.html?view=all', 'Manage family accounts and access.', ['families.manage']],
      ['Program announcements', 'admin-announcements.html', 'Prepare communications for families.', ['families.manage']],
      ['Accounting', 'admin-accounting.html', 'Manage balances, reports and discounts.', ['families.manage', 'programs.manage']]
    ]
  }
];

async function initialize() {
  if (!window.KHA_SUPABASE_URL?.startsWith('https://') || !window.KHA_SUPABASE_PUBLISHABLE_KEY ||
      window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_')) {
    fail('Admin sign-in is not connected yet.');
    return;
  }
  const client = createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY);
  const { data: { session }, error: sessionError } = await client.auth.getSession();
  if (sessionError) { fail('Could not verify your sign-in. Please reload and try again.'); return; }
  if (!session) { location.replace('parent-account.html'); return; }
  const { data: access, error: accessError } = await client.rpc('kha_my_access');
  if (accessError || !access) { fail('Could not verify administrator access. Please reload and try again.'); return; }
  const permissions = new Set(Array.isArray(access.admin_permissions) ? access.admin_permissions : []);
  const allowed = list => access.is_master_admin === true || list.some(permission => permissions.has(permission));
  if (!groups.some(group => group.links.some(link => allowed(link[3])))) {
    location.replace('parent-account.html');
    return;
  }
  $('[data-program-email]').textContent = session.user.email || 'administrator';
  $('[data-program-groups]').innerHTML = groups.map(group => {
    const links = group.links.filter(link => allowed(link[3]));
    if (!links.length) return '';
    return '<article class="dashboard-group"><h3>' + escapeText(group.title) + '</h3><div class="dashboard-links">' +
      links.map(([label, path, description]) => '<a href="' + path + '"><span><strong>' + escapeText(label) +
        '</strong><small>' + escapeText(description) + '</small></span><span aria-hidden="true">↗</span></a>').join('') +
      '</div></article>';
  }).join('');

  const canRegistrations = allowed(['registrations.view', 'registrations.manage']);
  const canTryouts = allowed(['tryouts.manage']);
  const checked = async query => {
    const result = await query;
    if (result.error) throw result.error;
    return result;
  };
  const metrics = [];
  if (allowed(['programs.manage'])) metrics.push({
    label: 'Open programs', path: 'admin-programs.html',
    load: async () => {
      const { data } = await checked(client.from('programs').select('is_open,registration_closes_on'));
      const now = new Date();
      const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0')].join('-');
      return (data || []).filter(row => row.is_open &&
        (!row.registration_closes_on || row.registration_closes_on >= today)).length;
    }
  });
  if (canRegistrations) metrics.push({
    label: 'Program submissions', path: 'admin-submissions.html',
    load: async () => (await checked(client.from('registrations').select('id', { count: 'exact', head: true }))).count ?? 0
  });
  if (canTryouts) metrics.push({
    label: 'Open tryouts', path: 'admin-tryouts.html',
    load: async () => (await checked(client.from('tryout_opportunities').select('id', { count: 'exact', head: true })
      .eq('is_published', true).eq('is_open', true))).count ?? 0
  }, {
    label: 'Tryout submissions', path: 'admin-tryouts.html',
    load: async () => (await checked(client.from('tryout_submissions').select('id', { count: 'exact', head: true }))).count ?? 0
  });
  if (allowed(['waivers.manage'])) metrics.push({
    label: 'Active waivers', path: 'admin-waivers.html',
    load: async () => (await checked(client.from('waivers').select('id', { count: 'exact', head: true })
      .eq('is_active', true))).count ?? 0
  });
  const metricRoot = $('[data-program-metrics]');
  metricRoot.innerHTML = metrics.map(metric => '<a class="dashboard-metric" href="' + metric.path +
    '"><span>' + escapeText(metric.label) + '</span><strong>—</strong></a>').join('');
  const values = [...metricRoot.querySelectorAll('strong')];
  $('[data-program-overview]').hidden = !metrics.length;
  $('[data-program-activity]').hidden = !canRegistrations && !canTryouts;
  const refreshButton = $('[data-program-refresh]');
  const recent = $('[data-program-recent]');

  async function refresh() {
    refreshButton.disabled = true;
    values.forEach(value => { value.textContent = '…'; value.title = ''; });
    const tasks = metrics.map(async (metric, index) => {
      try { values[index].textContent = String(await metric.load()); }
      catch { values[index].textContent = '—'; values[index].title = 'Could not load this total'; }
    });
    if (canRegistrations || canTryouts) tasks.push((async () => {
      recent.textContent = 'Loading recent submissions…';
      const sources = [
        ...(canRegistrations ? [{ type: 'Program', query: () => client.from('registrations')
          .select('player_first,player_last,created_at,programs(title)').order('created_at', { ascending: false }).limit(5) }] : []),
        ...(canTryouts ? [{ type: 'Tryout', query: () => client.from('tryout_submissions')
          .select('player_first,player_last,created_at').order('created_at', { ascending: false }).limit(5) }] : [])
      ];
      const results = await Promise.all(sources.map(async source => {
        try { return { type: source.type, rows: (await checked(source.query())).data || [] }; }
        catch { return { type: source.type, rows: null }; }
      }));
      const rows = results.flatMap(result => (result.rows || []).map(row => ({ ...row, type: result.type })))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 5);
      const unavailable = results.filter(result => !result.rows).map(result => result.type);
      recent.innerHTML = rows.map(row => {
        const name = [row.player_first, row.player_last].filter(Boolean).join(' ') || 'Player';
        const date = row.created_at ? new Date(row.created_at).toLocaleDateString('en-CA',
          { year: 'numeric', month: 'short', day: 'numeric' }) : 'Date unavailable';
        const path = row.type === 'Tryout' ? 'admin-tryouts.html' : 'admin-submissions.html';
        const detail = row.type === 'Tryout' ? 'Tryout' : row.programs?.title || 'Program';
        return '<div class="dashboard-activity-row"><div><strong>' + escapeText(name) + '</strong><span>' +
          escapeText(detail) + '</span></div><a href="' + path + '"><time>' + escapeText(date) + '</time> ↗</a></div>';
      }).join('');
      if (!rows.length) recent.textContent = unavailable.length ? 'Recent submissions could not be loaded.' : 'No submissions received yet.';
      else if (unavailable.length) {
        const message = document.createElement('p');
        message.className = 'program-activity-note';
        message.textContent = unavailable.join(' and ') + ' submissions could not be loaded.';
        recent.append(message);
      }
    })());
    await Promise.all(tasks);
    refreshButton.disabled = false;
  }
  $('[data-program-dashboard]').hidden = false;
  refreshButton.addEventListener('click', refresh);
  await refresh();
}

initialize().catch(() => fail('Could not load the program dashboard. Please reload and try again.'));
