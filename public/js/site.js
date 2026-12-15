document.getElementById('year')?.replaceChildren(String(new Date().getFullYear()));

// Shared public header account controls.
const accountControls = document.querySelector('[data-account-controls]');
if (accountControls) {
  const accountLink = accountControls.querySelector('[data-account-nav]');
  const statusEl = accountControls.querySelector('[data-account-status]');
  const identityEl = accountControls.querySelector('[data-account-identity]');
  const signoutButton = accountControls.querySelector('[data-nav-signout]');
  let authClient;
  let activeUserId = null;

  const metadataFirstName = user => {
    const metadata = user?.user_metadata || {};
    const directName = metadata.first_name || metadata.profile_first_name || metadata.given_name;
    const fullName = metadata.full_name || metadata.name;
    return String(directName || (fullName ? fullName.trim().split(/\s+/)[0] : '')).trim();
  };

  const renderAccount = user => {
    if (!user) {
      activeUserId = null;
      statusEl.textContent = 'Login';
      identityEl.hidden = true;
      identityEl.textContent = '';
      signoutButton.hidden = true;
      accountControls.classList.remove('is-account-active');
      accountLink.setAttribute('aria-label', 'Login to your account');
      return;
    }

    activeUserId = user.id;
    statusEl.textContent = 'Account';
    identityEl.textContent = metadataFirstName(user);
    identityEl.hidden = !identityEl.textContent;
    signoutButton.hidden = false;
    accountControls.classList.add('is-account-active');
    accountLink.setAttribute('aria-label', `Open your account${identityEl.textContent ? ` for ${identityEl.textContent}` : ''}`);
  };

  const loadAccountFirstName = async user => {
    if (!user?.id || !authClient) return;
    const requestedUserId = user.id;

    try {
      const { data, error } = await authClient
        .from('parent_profiles')
        .select('first_name')
        .eq('user_id', requestedUserId)
        .maybeSingle();

      // The profile table is available to family accounts. Staff accounts may
      // not have a parent profile, so keep any name supplied in auth metadata.
      if (error || !data?.first_name || activeUserId !== requestedUserId) return;

      identityEl.textContent = String(data.first_name).trim();
      identityEl.hidden = !identityEl.textContent;
      accountLink.setAttribute('aria-label', `Open your account for ${identityEl.textContent}`);
    } catch (error) {
      console.warn('Unable to load the account first name for the site header:', error);
    }
  };

  const showAccount = user => {
    renderAccount(user);
    if (user) void loadAccountFirstName(user);
  };

  const initializeAccountNav = async () => {
    if (!window.KHA_SUPABASE_URL?.startsWith('https://') || !window.KHA_SUPABASE_PUBLISHABLE_KEY) {
      renderAccount(null);
      return;
    }
    try {
      const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
      authClient = createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY);
      const { data, error } = await authClient.auth.getSession();
      if (error) throw error;
      showAccount(data.session?.user || null);
      authClient.auth.onAuthStateChange((_event, session) => showAccount(session?.user || null));
    } catch (error) {
      console.error('Unable to read account session for site header:', error);
      renderAccount(null);
    }
  };

  signoutButton.addEventListener('click', async () => {
    if (!authClient) return;
    signoutButton.disabled = true;
    signoutButton.textContent = 'Signing out…';
    const { error } = await authClient.auth.signOut();
    if (error) {
      console.error('Unable to sign out:', error);
      signoutButton.disabled = false;
      signoutButton.textContent = 'Sign out';
      return;
    }
    renderAccount(null);
    window.location.reload();
  });

  initializeAccountNav();
}
