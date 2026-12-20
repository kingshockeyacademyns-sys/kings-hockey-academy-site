// Match the signed-in account navigation on coaching pages.
export async function mountCoachAccountNav(root, client, session) {
  const { data, error } = await client.rpc('kha_my_access');
  const family = !error && data?.has_family_access === true;
  const {data: messaging, error: messagingError} = await client.rpc('kha_messaging_access');
  const links = [
    ['Dashboard', 'parent-account.html?view=dashboard'],
    ...(family ? [
      ['Family account', 'parent-account.html?view=account'],
      ['Registrations', 'parent-account.html?view=registrations'],
      ['Payments', 'parent-account.html?view=payments'],
      ['My Programs', 'parent-account.html?view=teams']
    ] : []),
    ...( !messagingError && messaging?.enabled && messaging.scopes?.length ? [['Messages', 'messages.html']] : []),
    ['Coaching tools', 'coaching-tools.html']
  ];
  const bar = document.createElement('div');
  bar.className = 'coach-account-bar';
  const identity = document.createElement('div');
  identity.className = 'coach-account-identity';
  const label = document.createElement('span');
  label.textContent = 'Signed in as';
  const email = document.createElement('strong');
  email.textContent = session.user.email || '';
  identity.append(label, email);
  const nav = document.createElement('nav');
  nav.className = 'family-portal-nav';
  nav.setAttribute('aria-label', 'Account dashboard pages');
  for (const [title, href] of links) {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = title;
    if (title === 'Coaching tools') link.setAttribute('aria-current', 'page');
    nav.append(link);
  }
  bar.append(identity, nav);
  root.prepend(bar);
}
