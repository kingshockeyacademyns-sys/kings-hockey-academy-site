import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const configured = window.KHA_SUPABASE_URL?.startsWith('https://')
  && window.KHA_SUPABASE_PUBLISHABLE_KEY
  && !window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_');

const client = configured
  ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY)
  : null;

const requestForm = document.querySelector('[data-reset-request]');
const passwordForm = document.querySelector('[data-reset-password]');
const messageBox = document.querySelector('[data-reset-message]');

const queryParams = new URLSearchParams(window.location.search);
const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));

const recoveryRequested = hashParams.get('type') === 'recovery'
  || queryParams.get('type') === 'recovery'
  || queryParams.has('code');

const callbackError = queryParams.get('error_description')
  || hashParams.get('error_description')
  || queryParams.get('error_code')
  || hashParams.get('error_code')
  || queryParams.get('error')
  || hashParams.get('error');

let recoveryAuthorized = false;
let recoveryTimer;

function showMessage(text, kind = 'error') {
  messageBox.textContent = text;
  messageBox.className = `alert ${kind}`;
  messageBox.hidden = !text;
}

function showExpiredLink() {
  requestForm.hidden = true;
  passwordForm.hidden = true;
  showMessage('This reset link is invalid, expired, or already used. Return to sign in to request a new link.');
}

function clearAuthCallbackFromAddress() {
  window.history.replaceState({}, '', window.location.pathname);
}

if (!client) {
  requestForm.hidden = true;
  passwordForm.hidden = true;
  showMessage('Account access is not connected yet. Please contact the academy.');
} else if (callbackError) {
  showExpiredLink();
} else if (recoveryRequested) {
  requestForm.hidden = true;

  recoveryTimer = window.setTimeout(showExpiredLink, 12000);

  client.auth.onAuthStateChange((event, session) => {
    if (event !== 'PASSWORD_RECOVERY' || !session) return;

    recoveryAuthorized = true;
    window.clearTimeout(recoveryTimer);
    requestForm.hidden = true;
    passwordForm.hidden = false;
    showMessage('');
    clearAuthCallbackFromAddress();
  });
}

requestForm?.addEventListener('submit', async event => {
  event.preventDefault();

  if (!client) {
    showMessage('Account access is not connected yet. Please contact the academy.');
    return;
  }

  const submitButton = requestForm.querySelector('button[type="submit"]');
  const email = String(new FormData(requestForm).get('email') || '').trim();
  const redirectTo = new URL('password-reset.html', window.location.href).toString();

  submitButton.disabled = true;
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
  submitButton.disabled = false;

  if (error) {
    showMessage('We could not send a reset link right now. Please try again shortly.');
    return;
  }

  requestForm.reset();
  showMessage('If an account exists for that email, a password reset link has been sent.', 'success');
});

passwordForm?.addEventListener('submit', async event => {
  event.preventDefault();

  if (!client || !recoveryAuthorized) {
    showExpiredLink();
    return;
  }

  const values = new FormData(passwordForm);
  const password = String(values.get('password') || '');
  const confirmation = String(values.get('confirm_password') || '');

  if (password.length < 8) {
    showMessage('Use a password with at least 8 characters.');
    return;
  }

  if (password !== confirmation) {
    showMessage('The passwords do not match.');
    return;
  }

  const submitButton = passwordForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;

  const { error } = await client.auth.updateUser({ password });

  if (error) {
    submitButton.disabled = false;
    showMessage('Your password could not be changed. The reset link may have expired; request a new one and try again.');
    return;
  }

  await client.auth.signOut();
  requestForm.hidden = true;
  passwordForm.hidden = true;
  showMessage('Your password was updated. Returning to sign in…', 'success');

  window.setTimeout(() => {
    window.location.replace('parent-account.html');
  }, 1800);
});
