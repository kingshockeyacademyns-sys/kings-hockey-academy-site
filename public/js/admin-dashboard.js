import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const root = document.querySelector('[data-dashboard]');
const notice = document.querySelector('[data-admin-message]');
const find = selector => document.querySelector(selector);
const showMessage = message => {
  notice.textContent = message;
  notice.hidden = !message;
};
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

const groups = [
  {
    title: 'Programs & families',
    links: [
      ['Programs', 'admin-programs.html', ['programs.manage']],
      ['Submissions', 'admin-submissions.html', ['registrations.view', 'registrations.manage']],
      ['Tryout registrations', 'admin-tryouts.html', ['tryouts.view', 'tryouts.manage']],
      ['Waivers', 'admin-waivers.html', ['waivers.manage']],
      ['Program announcements', 'admin-announcements.html', ['families.manage']],
      ['Accounting', 'admin-accounting.html', ['families.manage', 'programs.manage']],
      ['Parent accounts', 'admin-accounts.html?view=all', ['families.manage']]
    ]
  },
  {
    title: 'Team operations',
    links: [
      ['Teams & rosters', 'admin-teams.html', ['rosters.view', 'rosters.manage']],
      ['Team staff', 'admin-team-staff.html', ['staff.manage']],
      ['Team schedules', 'admin-team-schedule.html', ['schedules.view', 'schedules.manage']]
    ]
  }
];

async function initialize() {
  if (!window.KHA_SUPABASE_URL?.startsWith('https://') || !window.KHA_SUPABASE_PUBLISHABLE_KEY ||
      window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_')) {
    showMessage('Admin sign-in is not connected yet.');
    return;
  }
  const client = createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY);
  const { data: { session }, error: sessionError } = await client.auth.getSession();
  if (sessionError) {
    showMessage('Could not verify your sign-in. Please reload and try again.');
    return;
  }
  if (!session) {
    location.replace('parent-account.html');
    return;
  }
  const { data: access, error: accessError } = await client.rpc('kha_my_access');
  if (accessError || !access) {
    showMessage('Could not verify administrator access. Please reload and try again.');
    return;
  }
  const permissions = new Set(Array.isArray(access.admin_permissions) ? access.admin_permissions : []);
  const allowed = list => access.is_master_admin === true || list.some(permission => permissions.has(permission));
  if (!groups.some(group => group.links.some(link => allowed(link[2])))) {
    location.replace('parent-account.html');
    return;
  }
  find('[data-admin-email]').textContent = session.user.email || 'administrator';
  const groupRoot = find('[data-dashboard-groups]');
  const testPagesLink = find('[data-test-pages-link]');
  if (testPagesLink) {
    const { data: practiceAccess, error: practiceError } = await client.rpc('kha_practice_access');
    testPagesLink.hidden = Boolean(practiceError || practiceAccess?.is_admin !== true);
  }
  groupRoot.innerHTML = groups.map(group => {
    const links = group.links.filter(link => allowed(link[2]));
    if (!links.length) return '';
    return '<article class="dashboard-group"><h3>' + escapeText(group.title) + '</h3><div class="dashboard-links">' +
      links.map(([label, path]) => '<a href="' + path + '"><span>' + escapeText(label) +
        '</span><span aria-hidden="true">↗</span></a>').join('') + '</div></article>';
  }).join('');

  const metrics = [];
  const canRegistrations = allowed(['registrations.view', 'registrations.manage']);
  if (canRegistrations) metrics.push({
    label: 'Registrations', path: 'admin-submissions.html',
    load: async () => {
      const result = await client.from('registrations').select('id', { count: 'exact', head: true });
      if (result.error) throw result.error;
      return result.count ?? 0;
    }
  });
  if (allowed(['programs.manage'])) metrics.push({
    label: 'Open programs', path: 'admin-programs.html',
    load: async () => {
      const result = await client.from('programs').select('is_open,registration_closes_on');
      if (result.error) throw result.error;
      const now = new Date();
      const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0')].join('-');
      return (result.data || []).filter(program => program.is_open &&
        (!program.registration_closes_on || program.registration_closes_on >= today)).length;
    }
  }, {
    label: 'All programs', path: 'admin-programs.html',
    load: async () => {
      const result = await client.from('programs').select('id', { count: 'exact', head: true });
      if (result.error) throw result.error;
      return result.count ?? 0;
    }
  });
  if (allowed(['waivers.manage'])) metrics.push({
    label: 'Active waivers', path: 'admin-waivers.html',
    load: async () => {
      const result = await client.from('waivers').select('id', { count: 'exact', head: true }).eq('is_active', true);
      if (result.error) throw result.error;
      return result.count ?? 0;
    }
  });
  const metricRoot = find('[data-dashboard-metrics]');
  const refreshButton = find('[data-dashboard-refresh]');
  const recentRoot = find('[data-dashboard-recent]');
  find('[data-dashboard-overview]').hidden = !metrics.length;
  find('[data-dashboard-activity]').hidden = !canRegistrations;
  metricRoot.innerHTML = metrics.map(metric => '<a class="dashboard-metric" href="' + metric.path +
    '"><span>' + escapeText(metric.label) + '</span><strong>—</strong></a>').join('');
  const values = [...metricRoot.querySelectorAll('strong')];

  async function refresh() {
    refreshButton.disabled = true;
    values.forEach(value => { value.textContent = '…'; });
    const tasks = metrics.map(async (metric, index) => {
      try { values[index].textContent = String(await metric.load()); }
      catch { values[index].textContent = '—'; values[index].title = 'Could not load this total'; }
    });
    if (canRegistrations) {
      recentRoot.textContent = 'Loading recent registrations…';
      tasks.push((async () => {
        try {
          const result = await client.from('registrations')
            .select('player_first,player_last,created_at,programs(title)')
            .order('created_at', { ascending: false }).limit(5);
          if (result.error) throw result.error;
          if (!result.data?.length) {
            recentRoot.textContent = 'No registrations received yet.';
            return;
          }
          recentRoot.innerHTML = result.data.map(row => {
            const name = [row.player_first, row.player_last].filter(Boolean).join(' ') || 'Player';
            const date = row.created_at ? new Date(row.created_at).toLocaleDateString('en-CA',
              { year: 'numeric', month: 'short', day: 'numeric' }) : 'Date unavailable';
            return '<div class="dashboard-activity-row"><div><strong>' + escapeText(name) +
              '</strong><span>' + escapeText(row.programs?.title || 'Registration') +
              '</span></div><time>' + escapeText(date) + '</time></div>';
          }).join('');
        } catch {
          recentRoot.textContent = 'Recent registrations could not be loaded. Please refresh to try again.';
        }
      })());
    }
    await Promise.all(tasks);
    refreshButton.disabled = false;
  }
  root.hidden = false;
  refreshButton.addEventListener('click', refresh);
  await refresh();
}

initialize().catch(() => showMessage('Could not load the dashboard. Please reload and try again.'));
