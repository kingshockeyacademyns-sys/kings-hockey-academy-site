import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const configured = window.KHA_SUPABASE_URL?.startsWith('https://') && window.KHA_SUPABASE_PUBLISHABLE_KEY && !window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_');
const client = configured ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;
const main = document.querySelector('.account-admin-main');
const notice = document.querySelector('[data-payment-message]');
const feedback = document.querySelector('[data-payment-feedback]');
const list = document.querySelector('[data-payment-list]');
const money = cents => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(Number(cents || 0) / 100);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const methodLabel = method => ({ etransfer: 'E-transfer', cash: 'Cash', cheque: 'Cheque' }[method] || method);
let registrations = [];

function show(box, text, kind = 'error') {
  if (!box) return;
  box.textContent = text;
  box.className = `alert ${kind}`;
  box.hidden = !text;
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
  const totalDue = registrations.reduce((sum, row) => sum + (row.amount_due_cents ?? 0), 0);
  const totalConfirmed = registrations.reduce((sum, row) => sum + row.confirmed_cents, 0);
  const totalBalance = registrations.reduce((sum, row) => sum + (row.balance_cents ?? 0), 0);
  const reportCount = registrations.reduce((sum, row) => sum + row.payments.filter(payment => payment.status === 'reported').length, 0);
  const dueReviewCount = registrations.filter(row => row.amount_due_cents === null).length;
  document.querySelector('[data-stat-due]').textContent = money(totalDue);
  document.querySelector('[data-stat-confirmed]').textContent = money(totalConfirmed);
  document.querySelector('[data-stat-balance]').textContent = money(totalBalance);
  document.querySelector('[data-stat-reports]').textContent = String(reportCount);
  document.querySelector('[data-stat-missing-due]').textContent = String(dueReviewCount);

  if (!registrations.length) {
    list.innerHTML = '<p class="parent-empty-state">There are no approved program registrations to track yet.</p>';
    return;
  }

  list.innerHTML = registrations.map(row => {
    const program = row.program || {};
    const programTitle = program.title || row.program_type || 'Program';
    const parentName = [row.guardian_first, row.guardian_last].filter(Boolean).join(' ') || row.guardian_name || row.email || 'Family';
    const statusLabel = row.payment_status === 'paid' ? 'PAID' : row.payment_status === 'partial' ? 'PARTIAL' : row.payment_status === 'amount_to_confirm' ? 'AMOUNT TO CONFIRM' : 'UNPAID';
    const suggested = row.amount_due_cents ?? row.suggested_due_cents ?? '';
    const due = row.amount_due_cents === null ? 'Not set' : money(row.amount_due_cents);
    const balance = row.balance_cents === null ? 'Set amount due' : money(row.balance_cents);
    const history = row.payments.length ? `<div class="account-table-wrap"><table class="account-table"><thead><tr><th>Date</th><th>Method</th><th>Amount</th><th>Status</th><th>Reference / note</th></tr></thead><tbody>${row.payments.map(payment => `<tr><td>${esc(payment.payment_date)}</td><td>${esc(methodLabel(payment.method))}</td><td>${money(payment.amount_cents)}</td><td>${esc(payment.status === 'reported' ? 'Awaiting verification' : payment.status)}</td><td>${esc([payment.reference, payment.admin_note].filter(Boolean).join(' · ') || '—')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="account-admin-note">No payments have been reported or recorded.</p>';
    const reports = row.payments.filter(payment => payment.status === 'reported').map(payment => `<div class="account-campaign-preview"><strong>${money(payment.amount_cents)} · ${esc(methodLabel(payment.method))}</strong><p>Reported ${esc(payment.payment_date)}${payment.reference ? ` · Reference: ${esc(payment.reference)}` : ''}</p><label>Admin note<textarea rows="2" maxlength="1000" data-review-note="${esc(payment.id)}" placeholder="Optional review note"></textarea></label><div class="parent-player-actions"><button class="button button-gold" type="button" data-review-payment="confirm" data-payment-id="${esc(payment.id)}">CONFIRM RECEIVED</button><button class="button button-light" type="button" data-review-payment="reject" data-payment-id="${esc(payment.id)}">REJECT REPORT</button></div></div>`).join('');
    const dueForm = `<form class="account-invite-form" data-set-due="${esc(row.id)}"><label>Confirmed amount due (CAD)<input name="amount_due" type="number" min="0" max="100000" step="0.01" value="${esc(suggested === '' ? '' : (Number(suggested) / 100).toFixed(2))}" required></label><button class="button button-gold" type="submit">${row.amount_due_cents === null ? 'SET AMOUNT DUE' : 'UPDATE AMOUNT DUE'}</button></form>${row.amount_due_cents === null && row.suggested_due_cents !== null ? '<small class="account-admin-note">Suggested from the current program price. Confirm the correct total before saving, especially for older registrations.</small>' : ''}`;
    const recordForm = row.amount_due_cents !== null && row.balance_cents > 0 ? `<form class="account-campaign-form" data-record-payment="${esc(row.id)}"><div class="form-row"><label>Amount received (CAD)<input name="amount" type="number" min="0.01" max="100000" step="0.01" required></label><label>Payment method<select name="method" required><option value="etransfer">E-transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option></select></label><label>Date received<input name="payment_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label><label>Reference (optional)<input name="reference" maxlength="160" placeholder="Transfer note or cheque number"></label></div><label>Admin note (optional)<textarea name="admin_note" rows="2" maxlength="1000"></textarea></label><button class="button button-gold" type="submit">RECORD CONFIRMED PAYMENT <b>↗</b></button></form>` : '';
    return `<article class="account-admin-section"><div class="account-admin-section-heading"><div><p class="eyebrow red">${esc(program.season || 'REGISTRATION')}</p><h2>${esc(row.player_first)} ${esc(row.player_last)} · ${esc(programTitle)}</h2><p class="account-admin-note">Parent: ${esc(parentName)} · ${esc(row.email || '')} · <strong>${esc(statusLabel)}</strong></p></div></div><div class="account-stats"><article><strong>${due}</strong><span>AMOUNT DUE</span></article><article><strong>${money(row.confirmed_cents)}</strong><span>CONFIRMED</span></article><article><strong>${balance}</strong><span>REMAINING</span></article><article><strong>${money(row.reported_cents)}</strong><span>AWAITING VERIFICATION</span></article></div>${dueForm}${reports ? `<div class="pending-registration-heading"><h3>PAYMENT REPORTS TO REVIEW</h3>${reports}</div>` : ''}<div class="pending-registration-heading"><h3>PAYMENT HISTORY</h3></div>${history}${recordForm}</article>`;
  }).join('');
}

function exportCsv() {
  const columns = ['Program', 'Player', 'Parent', 'Parent email', 'Amount due CAD', 'Confirmed CAD', 'Remaining CAD', 'Awaiting verification CAD', 'Status'];
  const rows = registrations.map(row => {
    const program = row.program || {};
    const status = row.payment_status === 'paid' ? 'Paid' : row.payment_status === 'partial' ? 'Partial' : row.payment_status === 'amount_to_confirm' ? 'Amount to confirm' : 'Unpaid';
    return [program.title || row.program_type, `${row.player_first} ${row.player_last}`, [row.guardian_first, row.guardian_last].filter(Boolean).join(' ') || row.guardian_name, row.email, row.amount_due_cents === null ? '' : (row.amount_due_cents / 100).toFixed(2), (row.confirmed_cents / 100).toFixed(2), row.balance_cents === null ? '' : (row.balance_cents / 100).toFixed(2), (row.reported_cents / 100).toFixed(2), status];
  });
  const cell = value => {
    let text = String(value ?? '');
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = [columns, ...rows].map(row => row.map(cell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `kha-payment-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function load() {
  list.innerHTML = '<p>Loading payment records…</p>';
  try {
    const data = await invoke({ action: 'admin_list' });
    registrations = data.registrations || [];
    render();
    show(feedback, '');
  } catch (error) {
    list.innerHTML = '<p class="parent-empty-state">Payment records could not be loaded.</p>';
    show(feedback, error.message);
  }
}

list.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const dueRegistration = form.dataset.setDue;
  const paymentRegistration = form.dataset.recordPayment;
  try {
    if (dueRegistration) {
      const amount = Number(form.elements.amount_due.value);
      if (!Number.isFinite(amount) || amount < 0) throw new Error('Enter a valid CAD amount due.');
      await invoke({ action: 'set_amount_due', registration_id: Number(dueRegistration), amount_due_cents: Math.round(amount * 100) });
      await load();
      show(feedback, 'Registration amount due saved.', 'success');
    } else if (paymentRegistration) {
      const amount = Number(form.elements.amount.value);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a payment amount greater than zero.');
      await invoke({ action: 'record_payment', registration_id: Number(paymentRegistration), amount_cents: Math.round(amount * 100), method: form.elements.method.value, payment_date: form.elements.payment_date.value, reference: form.elements.reference.value.trim(), admin_note: form.elements.admin_note.value.trim() });
      await load();
      show(feedback, 'Confirmed payment recorded.', 'success');
    }
  } catch (error) { show(feedback, error.message); }
});

list.addEventListener('click', async event => {
  const button = event.target.closest('[data-review-payment]');
  if (!button) return;
  button.disabled = true;
  try {
    const id = button.dataset.paymentId;
    await invoke({ action: 'review_report', payment_id: id, decision: button.dataset.reviewPayment, admin_note: list.querySelector(`[data-review-note="${CSS.escape(id)}"]`)?.value.trim() || '' });
    await load();
    show(feedback, button.dataset.reviewPayment === 'confirm' ? 'Parent payment report confirmed.' : 'Parent payment report rejected.', 'success');
  } catch (error) { button.disabled = false; show(feedback, error.message); }
});

document.querySelector('[data-payment-refresh]').addEventListener('click', () => { void load(); });
document.querySelector('[data-payment-export]').addEventListener('click', exportCsv);
document.addEventListener('click', async event => {
  if (!event.target.closest('[data-admin-logout]')) return;
  await client?.auth.signOut();
  window.location.replace('parent-account.html');
});

async function initialize() {
  main.hidden = true;
  if (!client) { show(notice, 'The payment tracker is not connected to Supabase.'); return; }
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) { window.location.replace('parent-account.html'); return; }
  const { data: allowed, error: permissionError } = await client.rpc('kha_has_admin_permission', { p_permission: 'families.manage' });
  if (permissionError || allowed !== true) { show(notice, 'This account is not approved to manage family payments.'); return; }
  document.querySelector('[data-payment-admin-email]').textContent = data.session.user.email || '';
  main.hidden = false;
  await load();
  client.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') window.location.replace('parent-account.html'); });
}

initialize();
