document.getElementById('year')?.replaceChildren(String(new Date().getFullYear()));

// Shared public header account controls.
const accountControls = document.querySelector('[data-account-controls]');
if (accountControls) {
  const accountLink = accountControls.querySelector('[data-account-nav]');
  const statusEl = accountControls.querySelector('[data-account-status]');
  const identityEl = accountControls.querySelector('[data-account-identity]');
  const signoutButton = accountControls.querySelector('[data-nav-signout]');
  let authClient;

  const renderAccount = user => {
    if (!user) {
      statusEl.textContent = 'Login';
      identityEl.hidden = true;
      identityEl.textContent = '';
      signoutButton.hidden = true;
      accountControls.classList.remove('is-account-active');
      accountLink.setAttribute('aria-label', 'Login to your account');
      return;
    }
    statusEl.textContent = 'Account';
    identityEl.textContent = user.email || user.user_metadata?.full_name || user.user_metadata?.name || '';
    identityEl.hidden = !identityEl.textContent;
    signoutButton.hidden = false;
    accountControls.classList.add('is-account-active');
    accountLink.setAttribute('aria-label', `Open your account${identityEl.textContent ? ` for ${identityEl.textContent}` : ''}`);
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
      renderAccount(data.session?.user || null);
      authClient.auth.onAuthStateChange((_event, session) => renderAccount(session?.user || null));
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
