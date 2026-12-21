/* Central admin navigation tree; all links resolve from the project root. */
(() => {
  const base = new URL('../', document.currentScript.src);
  const url = p => new URL(p, base).href;
  const teams = [['nova-scotia-kings', 'Nova Scotia Kings'], ['nova-scotia-vipers', 'Nova Scotia Vipers'], ['quebec-predators', 'Quebec Predators'], ['montreal-sentinels', 'Montreal Sentinels']];
  const link = (label, path, cls = '') => `<a ${cls ? `class="${cls}"` : ''} href="${url(path)}">${label}</a>`;

  document.querySelectorAll('.admin-head .admin-top-actions').forEach(actions => {
    const page = location.pathname.split('/').pop();
    const programPages = ['admin-program-dashboard.html', 'admin-programs.html', 'admin-submissions.html', 'admin-tryouts.html', 'admin-tryout-editor.html', 'admin-academy-evaluations.html', 'admin-waivers.html', 'admin-waiver-editor.html', 'admin-announcements.html', 'admin-announcement-editor.html', 'admin-accounts.html'];
    const activeProgramPage = programPages.includes(page);
    const programLinks = [
      ['Programs', 'admin-programs.html', 'admin-programs.html'],
      ['Submissions', 'admin-submissions.html', 'admin-submissions.html'],
      ['Tryout Registrations', 'admin-tryouts.html', 'admin-tryouts.html'],
      ['Academy Evaluations', 'admin-academy-evaluations.html', 'admin-academy-evaluations.html'],
      ['Waivers', 'admin-waivers.html', 'admin-waivers.html'],
      ['Program Announcements', 'admin-announcements.html', 'admin-announcements.html'],
      ['Parent Accounts', 'admin-accounts.html?view=all', 'admin-accounts.html']
    ];
    actions.innerHTML = `
      <a class="admin-top-link${page === 'admin-dashboard.html' ? ' is-current' : ''}" data-admin-nav="dashboard" href="${url('admin-dashboard.html')}" ${page === 'admin-dashboard.html' ? 'aria-current="page"' : ''}>DASHBOARD</a>
      <div class="admin-program-dropdown" data-admin-program-dropdown>
        <a data-admin-nav="programs" href="${url('admin-program-dashboard.html')}" class="admin-top-link admin-program-link${activeProgramPage ? ' is-current' : ''}" ${page === 'admin-program-dashboard.html' ? 'aria-current="page"' : ''}>PROGRAMS</a>
        <button class="admin-program-toggle" type="button" aria-label="Show Programs subpages" aria-expanded="false">⌄</button>
        <div class="admin-program-submenu">${programLinks.map(([label, path, matchPage]) => `<a href="${url(path)}"${page === matchPage || (page === 'admin-tryout-editor.html' && matchPage === 'admin-tryouts.html') || (page === 'admin-waiver-editor.html' && matchPage === 'admin-waivers.html') || (page === 'admin-announcement-editor.html' && matchPage === 'admin-announcements.html') ? ' class="active" aria-current="page"' : ''}>${label}</a>`).join('')}</div>
      </div>
      <div class="admin-team-dropdown" data-admin-team-dropdown>
        <a class="admin-top-link${['admin-teams.html', 'admin-team.html', 'admin-team-age-group.html', 'admin-team-roster.html', 'admin-team-staff.html', 'admin-team-schedule.html'].includes(page) ? ' is-current' : ''}" data-admin-nav="teams" href="${url('admin-teams.html')}">TEAMS</a>
        <button class="admin-team-toggle" type="button" aria-label="Show Teams subpages" aria-expanded="false">⌄</button>
        <div class="admin-team-submenu"></div>
      </div>
      <a class="admin-top-link${page==='admin-accounting.html'?' is-current':''}" href="${url('admin-accounting.html')}" ${page==='admin-accounting.html'?'aria-current="page"':''}>ACCOUNTING</a>
      <a class="admin-top-link${['coaching-tools.html','admin-practice-planner.html','admin-drill-maker.html'].includes(page) ? ' is-current' : ''}" href="${url('coaching-tools.html')}" ${page==='coaching-tools.html'?'aria-current="page"':''}>COACHING TOOLS</a>
      <a class="admin-top-link" href="${url('messages.html')}">MESSAGES</a>
      <a class="admin-top-link${['admin-notes.html','admin-test-pages.html','admin-tryout-lab.html'].includes(page) ? ' is-current' : ''}" href="${url('admin-notes.html')}" ${page === 'admin-notes.html' ? 'aria-current="page"' : ''}>SYSTEM IMPROVEMENTS</a>`;

    const programRoot = actions.querySelector('[data-admin-program-dropdown]');
    const programButton = programRoot.querySelector('.admin-program-toggle');
    programButton.addEventListener('click', event => {
      event.preventDefault();
      const open = programRoot.classList.toggle('is-open');
      programButton.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', event => {
      if (!programRoot.contains(event.target)) {
        programRoot.classList.remove('is-open');
        programButton.setAttribute('aria-expanded', 'false');
      }
    });
  });

  document.querySelectorAll('[data-admin-team-dropdown]').forEach(root => {
    const menu = root.querySelector('.admin-team-submenu');
    if (!menu) return;
    menu.classList.remove('admin-team-tree');
    menu.innerHTML = link('All Teams','admin-teams.html') +
      teams.map(([slug,name])=>link(name,`admin-team.html?team=${slug}`)).join('') +
      '<div aria-hidden="true" style="border-top:1px solid rgba(217,173,75,.3);margin:5px 12px"></div>' +
      link('Team Staff','admin-team-staff.html') + link('Team Schedules','admin-team-schedule.html');

    const params = new URLSearchParams(location.search);
    const team = params.get('team');
    const age = (params.get('age') || '').toUpperCase();
    const file = location.pathname.split('/').pop();
    menu.querySelectorAll('a').forEach(anchor => {
      const target = new URL(anchor.href);
      const teamPage=['admin-team.html','admin-team-age-group.html','admin-team-roster.html','admin-team-schedule.html','admin-team-staff.html'].includes(file);
      if(teamPage&&team&&target.searchParams.get('team')===team)anchor.classList.add('active');
      if (target.pathname.split('/').pop() === file &&
          (!['admin-team-staff.html','admin-team-schedule.html'].includes(file) || !team) &&
          (!target.searchParams.get('team') || target.searchParams.get('team') === team) &&
          (!target.searchParams.get('age') || target.searchParams.get('age').toUpperCase() === age)) {
        anchor.classList.add('active');
        anchor.setAttribute('aria-current', 'page');
      }
    });

    const button = root.querySelector('.admin-team-toggle');
    if (button) {
      button.addEventListener('click', event => {
        event.preventDefault();
        const open = root.classList.toggle('is-open');
        button.setAttribute('aria-expanded', String(open));
      });
      document.addEventListener('click', event => {
        if (!root.contains(event.target)) {
          root.classList.remove('is-open');
          button.setAttribute('aria-expanded', 'false');
        }
      });
    }
  });
})();
