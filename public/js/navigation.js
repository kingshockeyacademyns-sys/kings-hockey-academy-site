/* Central Kings Hockey Academy navigation renderer. */
(() => {
  'use strict';
  const base = new URL('../', document.currentScript.src);
  const url = p => new URL(p, base).href;
  const teams = [
    ['nova-scotia-kings','Nova Scotia Kings'],['nova-scotia-vipers','Nova Scotia Vipers'],
    ['quebec-predators','Quebec Predators'],['montreal-sentinels','Montreal Sentinels']
  ];
  document.querySelectorAll('nav.main-nav').forEach(nav => {
    nav.innerHTML = `<a href="${url('index.html')}">Home</a>
      <a href="${url('about.html')}">About</a>
      <div class="nav-dropdown"><a href="${url('teams.html')}">Teams</a>
      <button class="nav-dropdown-toggle" type="button" aria-label="Show Teams subpages" aria-expanded="false"><span aria-hidden="true">⌄</span></button>
      <div class="nav-submenu">${teams.map(([slug,name])=>`<a href="${url(`teams/${slug}.html`)}">${name}</a>`).join('')}</div></div>
      <a href="${url('schedule.html')}">Schedule</a>
      <a class="nav-register" href="${url('registration.html')}">Registration</a>
      <div class="nav-account-controls" data-account-controls><a class="nav-account-link" data-account-nav href="${url('parent-account.html?view=dashboard')}"><span data-account-status>Login</span><span class="nav-account-identity" data-account-identity hidden></span></a><button class="nav-signout" data-nav-signout type="button" hidden>Sign out</button></div>`;
  });
  document.querySelectorAll('nav.main-nav').forEach(nav => {
    const file = location.pathname.split('/').pop() || 'index.html';
    const direct = {'index.html':'index.html','about.html':'about.html','schedule.html':'schedule.html','registration.html':'registration.html'};
    const target = direct[file];
    if (target) nav.querySelectorAll('a').forEach(a => {
      if (new URL(a.href).pathname.endsWith('/' + target)) a.classList.add('is-current');
    });
    if (file.startsWith('team') || file === 'teams.html' || location.pathname.includes('/teams/')) nav.querySelector('.nav-dropdown')?.classList.add('is-current');
  });
  document.querySelectorAll('.nav-dropdown-toggle').forEach(btn=>btn.addEventListener('click',e=>{
    e.preventDefault(); const d=btn.closest('.nav-dropdown'); const open=d.classList.toggle('is-open'); btn.setAttribute('aria-expanded',String(open));
  }));
  document.addEventListener('click',e=>document.querySelectorAll('.nav-dropdown.is-open').forEach(d=>{
    if(!d.contains(e.target)){d.classList.remove('is-open');d.querySelector('.nav-dropdown-toggle')?.setAttribute('aria-expanded','false');}
  }));
})();
