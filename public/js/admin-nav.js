/* Central admin navigation tree; all links resolve from the project root. */
(() => {
  const base = new URL('../', document.currentScript.src);
  const url = p => new URL(p,base).href;
  const teams=[['nova-scotia-kings','Nova Scotia Kings'],['nova-scotia-vipers','Nova Scotia Vipers'],['quebec-predators','Quebec Predators'],['montreal-sentinels','Montreal Sentinels']];
  const ages=['U9','U11','U13','U15'];
  const link=(label,path,cls='')=>`<a ${cls?`class="${cls}"`:''} href="${url(path)}">${label}</a>`;
  document.querySelectorAll('.admin-head .admin-top-actions').forEach(actions=>{
    const oldLogout=actions.querySelector('[data-admin-logout],[data-staff-admin-logout],.admin-logout');
    const logoutAttr=oldLogout?.hasAttribute('data-staff-admin-logout')?'data-staff-admin-logout':'data-admin-logout';
    const page=location.pathname.split('/').pop();
    const programPages=['admin-programs.html','admin-submissions.html','admin-waivers.html','admin-accounts.html'];
    actions.innerHTML=`
      <a class="admin-top-link${page==='admin-dashboard.html'?' is-current':''}" data-admin-nav="dashboard" href="${url('admin-dashboard.html')}" ${page==='admin-dashboard.html'?'aria-current="page"':''}>DASHBOARD</a>
      <div class="admin-program-dropdown" data-admin-program-dropdown>
        <a data-admin-nav="programs" href="${url('admin-programs.html')}" class="admin-top-link admin-program-link${['admin-programs.html','admin-submissions.html','admin-waivers.html','admin-accounts.html'].includes(page)?' is-current':''}">PROGRAMS</a>
        <button class="admin-program-toggle" type="button" aria-label="Show Programs subpages" aria-expanded="false">⌄</button>
        <div class="admin-program-submenu">${link('Submissions','admin-submissions.html')}${link('Waivers','admin-waivers.html')}${link('Parent Accounts','admin-accounts.html?view=all')}</div>
      </div>
      <div class="admin-team-dropdown" data-admin-team-dropdown>
        <a class="admin-top-link${page==='admin-teams.html'?' is-current':''}" data-admin-nav="teams" href="${url('admin-teams.html')}">TEAMS</a>
        <button class="admin-team-toggle" type="button" aria-label="Show Teams subpages" aria-expanded="false">⌄</button>
        <div class="admin-team-submenu"></div>
      </div>
      <a class="admin-top-link${page==='admin-team-staff.html'?' is-current':''}" data-admin-nav="staff" href="${url('admin-team-staff.html')}">TEAM STAFF</a>
      <a class="admin-top-link${page==='admin-team-schedule.html'?' is-current':''}" data-admin-nav="schedules" href="${url('admin-team-schedule.html')}">TEAM SCHEDULES</a>
      <button class="admin-logout" ${logoutAttr} type="button">Sign out</button>`;
    const root=actions.querySelector('[data-admin-program-dropdown]'),btn=root.querySelector('.admin-program-toggle');
    btn.addEventListener('click',e=>{e.preventDefault();const open=root.classList.toggle('is-open');btn.setAttribute('aria-expanded',String(open));});
    document.addEventListener('click',e=>{if(!root.contains(e.target)){root.classList.remove('is-open');btn.setAttribute('aria-expanded','false');}});
  });
  document.querySelectorAll('[data-admin-team-dropdown]').forEach(root=>{
    const menu=root.querySelector('.admin-team-submenu'); if(!menu)return;
    menu.classList.add('admin-team-tree');
    menu.innerHTML=link('All Teams','admin-teams.html','admin-tree-all')+teams.map(([slug,name])=>
      `<details class="admin-team-branch"><summary>${name}</summary><div class="admin-team-branch-content">`+
      link('Team Overview',`admin-team.html?team=${slug}`,'admin-tree-team-link')+
      link('Tryout Registrations',`admin-tryouts.html?team=${slug}`,'admin-tree-tryouts-link')+
      ages.map(age=>`<details class="admin-age-branch"><summary>${age}</summary><div class="admin-age-branch-content">`+
        link('Age Group Overview',`admin-team-age-group.html?team=${slug}&age=${age}`)+
        link('Team Roster',`admin-team-roster.html?team=${slug}&age=${age}`)+
        link('Team Schedule',`admin-team-schedule.html?team=${slug}&age=${age}`)+`</div></details>`).join('')+
      `</div></details>`).join('');
    const params=new URLSearchParams(location.search),team=params.get('team'),age=(params.get('age')||'').toUpperCase(),file=location.pathname.split('/').pop();
    menu.querySelectorAll('a').forEach(a=>{const u=new URL(a.href);if(u.pathname.split('/').pop()===file&&(!u.searchParams.get('team')||u.searchParams.get('team')===team)&&(!u.searchParams.get('age')||u.searchParams.get('age').toUpperCase()===age)){a.classList.add('active');a.setAttribute('aria-current','page');a.closest('details.admin-age-branch')?.setAttribute('open','');a.closest('details.admin-team-branch')?.setAttribute('open','');}});
    const btn=root.querySelector('.admin-team-toggle');if(btn){btn.addEventListener('click',e=>{e.preventDefault();const open=root.classList.toggle('is-open');btn.setAttribute('aria-expanded',String(open));});document.addEventListener('click',e=>{if(!root.contains(e.target)){root.classList.remove('is-open');btn.setAttribute('aria-expanded','false');}});}
  });
})();