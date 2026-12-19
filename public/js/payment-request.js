function signInRequired() {
  const error = new Error('Your sign-in has expired. Sign in again to view payments.');
  error.code = 'PAYMENT_SIGN_IN_REQUIRED';
  return error;
}

export async function paymentRequest(client, body) {
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError || !sessionData.session) throw signInRequired();
  const send = token => client.functions.invoke('manage-registration-payments', {
    body, headers: { Authorization: 'Bearer ' + token }
  });
  let result = await send(sessionData.session.access_token);
  // The payment function checks authentication before performing any action.
  // Retry only an explicit authentication rejection, never a network failure.
  if (result.error?.context?.status === 401) {
    const { data, error } = await client.auth.refreshSession();
    if (error || !data.session) throw signInRequired();
    result = await send(data.session.access_token);
    if (result.error?.context?.status === 401) throw signInRequired();
  }
  if (result.error || result.data?.error) {
    let detail = result.data?.error;
    if (!detail && result.error?.context?.clone) {
      try { detail = (await result.error.context.clone().json()).error; } catch {}
    }
    throw new Error(detail || result.error?.message || 'Payment request failed.');
  }
  return result.data;
}

export function showPaymentSignIn(box, client) {
  box.textContent = 'Your sign-in has expired. Please sign in again to view payments. ';
  box.className = 'alert error';
  box.hidden = false;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button button-light';
  button.textContent = 'Sign in again';
  button.addEventListener('click', async () => {
    button.disabled = true;
    await client.auth.signOut({ scope: 'local' });
    window.location.assign('parent-account.html?view=payments');
  });
  box.append(button);
}
