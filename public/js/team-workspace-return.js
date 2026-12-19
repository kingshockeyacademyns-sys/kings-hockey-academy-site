(() => {
  const params=new URLSearchParams(location.search);
  const team=params.get('team');
  const names={'nova-scotia-kings':'Nova Scotia Kings','nova-scotia-vipers':'Nova Scotia Vipers',
    'quebec-predators':'Quebec Predators','montreal-sentinels':'Montreal Sentinels'};
  if(!Object.hasOwn(names,team))return;
  const age=(params.get('age')||params.get('age_group')||'').toUpperCase();
  const validAge=['U9','U11','U13','U15'].includes(age);
  const main=document.querySelector('main');
  if(!main)return;
  // The scoped schedule and roster already have a team breadcrumb.
  if(validAge&&document.querySelector('[data-schedule-context],[data-roster-context]'))return;
  const nav=document.createElement('nav');nav.className='workspace-return';nav.setAttribute('aria-label','Team workspace');
  const link=document.createElement('a');
  const query=new URLSearchParams({team});if(validAge)query.set('age',age);
  link.href='admin-team.html?'+query;link.textContent='← '+names[team]+' workspace'+(validAge?' · '+age:'');
  nav.append(link);main.prepend(nav);
})();
