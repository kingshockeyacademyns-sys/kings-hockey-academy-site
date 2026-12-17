import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const configured = window.KHA_SUPABASE_URL?.startsWith('https://') && window.KHA_SUPABASE_PUBLISHABLE_KEY && !window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_');
const client = configured ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;
const list = document.querySelector('[data-parent-payment-list]');
const message = document.querySelector('[data-parent-payment-message]');
const money = cents => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(Number(cents || 0) / 100);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const methodLabel = method => ({ etransfer: 'E-transfer', cash: 'Cash', cheque: 'Cheque' }[method] || method);
let registrations = [];

function show(text, kind = 'error') {
  message.textContent = text;
  message.className = `alert ${kind}`;
  message.hidden = !text;
}

async function invoke(body) {
  const { data, error } = await client.functions.invoke('manage-registration-payments', { body });
  if (error || data?.error) {
    let detail = data?.error;
    if (!detail && error?.context) {
      try {
        const response = typeof error.context.clone === 'function' ? error.context.clone() : error.context;
        const payload = typeof response.json === 'function' ? await response.json() : null;
        detail = payload?.error || payload?.message;
      } catch { /* Fall back to the Edge Function client's message. */ }
    }
    throw new Error(detail || error?.message || 'The payment action failed.');
  }
  return data;
}

function render() {
  if (!registrations.length) {
    list.innerHTML = '<section class="account-admin-section"><p class="parent-empty-state">No approved program registrations are linked to this family account yet.</p></section>';
    return;
  }
  list.innerHTML = registrations.map(registration => {
    const program = registration.program || {};
    const status = registration.payment_status === 'paid' ? 'PAID' : registration.payment_status === 'partial' ? 'PARTIAL' : registration.payment_status === 'amount_to_confirm' ? 'AMOUNT BEING CONFIRMED' : 'UNPAID';
    const due = registration.amount_due_cents === null ? 'Being confirmed' : money(registration.amount_due_cents);
    const balance = registration.balance_cents === null ? 'Being confirmed' : money(registration.balance_cents);
    const payments = registration.payments.length
      ? `<div class="account-table-wrap"><table class="account-table"><thead><tr><th>Date</th><th>Method</th><th>Amount</th><th>Status</th><th>Reference</th></tr></thead><tbody>${registration.payments.map(payment => `<tr><td>${esc(payment.payment_date)}</td><td>${esc(methodLabel(payment.method))}</td><td>${money(payment.amount_cents)}</td><td>${esc(payment.status === 'reported' ? 'Awaiting verification' : payment.status)}</td><td>${esc(payment.reference || '—')}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="account-admin-note">No payments have been reported or recorded.</p>';
    const pending = registration.reported_cents > 0 ? `<p class="account-audience-count"><strong>${money(registration.reported_cents)}</strong> awaiting academy verification. This amount is not included in the confirmed total.</p>` : '';
    const reportable = registration.amount_due_cents !== null && registration.balance_cents > registration.reported_cents;
    const reportForm = reportable ? `<form class="account-campaign-form" data-report-payment="${esc(registration.id)}"><div class="form-row"><label>Amount paid (CAD)<input name="amount" type="number" min="0.01" max="100000" step="0.01" required></label><label>Payment method<select name="method" required><option value="etransfer">E-transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option></select></label><label>Date paid<input name="payment_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label><label>Reference (optional)<input name="reference" maxlength="160" placeholder="Transfer note or cheque number"></label></div><button class="button button-gold" type="submit">REPORT PAYMENT <b>↗</b></button><small class="form-security">The academy will verify receipt before updating your confirmed balance.</small></form>` : '';
    const adminNote = registration.payments.filter(payment => payment.status === 'rejected' && payment.admin_note).map(payment => `<p class="account-admin-note">Payment report on ${esc(payment.payment_date)}: ${esc(payment.admin_note)}</p>`).join('');
    return `<section class="account-admin-section"><div class="account-admin-section-heading"><div><p class="eyebrow red">${esc(program.season || 'PROGRAM REGISTRATION')}</p><h2>${esc(program.title || registration.program_type)}</h2><p class="account-admin-note">Player: ${esc(registration.player_first)} ${esc(registration.player_last)} · ${esc(status)}</p></div></div><div class="account-stats"><article><strong>${due}</strong><span>AMOUNT DUE</span></article><article><strong>${money(registration.confirmed_cents)}</strong><span>CONFIRMED PAID</span></article><article><strong>${balance}</strong><span>REMAINING BALANCE</span></article></div>${pending}${adminNote}<div class="pending-registration-heading"><h3>PAYMENT HISTORY</h3></div>${payments}${reportForm}</section>`;
  }).join('');
}

async function load() {
  list.innerHTML = '<p>Loading payment records…</p>';
  try {
    const data = await invoke({ action: 'parent_list' });
    registrations = data.registrations || [];
    render();
    show('');
  } catch (error) {
    list.innerHTML = '<section class="account-admin-section"><p class="parent-empty-state">Your payment records could not be loaded.</p></section>';
    show(error.message);
  }
}

list.addEventListener('submit', async event => {
  const form = event.target.closest('[data-report-payment]');
  if (!form) return;
  event.preventDefault();
  const amount = Number(form.elements.amount.value);
  if (!Number.isFinite(amount) || amount <= 0) { show('Enter a payment amount greater than zero.'); return; }
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    await invoke({ action: 'report_payment', registration_id: Number(form.dataset.reportPayment), amount_cents: Math.round(amount * 100), method: form.elements.method.value, payment_date: form.elements.payment_date.value, reference: form.elements.reference.value.trim() });
    await load();
    show('Payment report submitted. It will reduce your balance after the academy verifies receipt.', 'success');
  } catch (error) { submit.disabled = false; show(error.message); }
});

async function initialize() {
  if (!client) { show('The family payment page is not connected to Supabase.'); return; }
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) { window.location.replace('parent-account.html'); return; }
  await load();
  client.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') window.location.replace('parent-account.html'); });
}

initialize();
