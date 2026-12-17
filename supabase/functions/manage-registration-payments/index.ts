import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const configuredOrigins = [
  ...(Deno.env.get('SITE_ORIGINS') || '').split(','),
  Deno.env.get('SITE_ORIGIN') || '',
  'https://kingshockeyacademy.ca',
  'https://www.kingshockeyacademy.ca',
  'https://kingshockeyacademyns-sys.github.io',
].map(value => value.trim().replace(/\/$/, '').toLowerCase()).filter(Boolean);
const allowedOrigins = new Set(configuredOrigins);
const corsHeaders = (requestOrigin: string) => ({
  'Access-Control-Allow-Origin': allowedOrigins.has(requestOrigin.toLowerCase()) ? requestOrigin : 'null',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
});
const json = (body: unknown, status = 200, requestOrigin = '') => new Response(JSON.stringify(body), { status, headers: corsHeaders(requestOrigin) });
const methods = new Set(['etransfer', 'cash', 'cheque']);
const validDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const cents = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;

function suggestedAmountCents(registration: Record<string, any>) {
  const program = Array.isArray(registration.program) ? registration.program[0] : registration.program;
  const numericFee = String(program?.fee ?? '').replace(/,/g, '').replace(/[^\d.]/g, '');
  const fee = Number(numericFee);
  if (!numericFee || !Number.isFinite(fee) || fee < 0) return null;
  const selectedCount = Array.isArray(registration.selected_session_ids) ? registration.selected_session_ids.length : 0;
  const sessionCount = Number(program?.session_count);
  if (selectedCount > 0) {
    if (!Number.isInteger(sessionCount) || sessionCount < 1 || selectedCount > sessionCount) return null;
    const oneSessionCents = Math.round((fee / sessionCount + Number.EPSILON) * 100);
    return oneSessionCents * selectedCount;
  }
  return Math.round((fee + Number.EPSILON) * 100);
}

function summarize(registration: Record<string, any>, rows: Record<string, any>[]) {
  const due = registration.amount_due_cents === null ? null : Number(registration.amount_due_cents);
  const confirmed = rows.filter(row => row.status === 'confirmed').reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const reported = rows.filter(row => row.status === 'reported').reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const balance = due === null ? null : Math.max(0, due - confirmed);
  const paymentStatus = due === null ? 'amount_to_confirm' : balance === 0 ? 'paid' : confirmed > 0 ? 'partial' : 'unpaid';
  const program = Array.isArray(registration.program) ? registration.program[0] : registration.program;
  return {
    ...registration,
    program: program || null,
    amount_due_cents: due,
    suggested_due_cents: due === null ? suggestedAmountCents(registration) : null,
    confirmed_cents: confirmed,
    reported_cents: reported,
    balance_cents: balance,
    payment_status: paymentStatus,
    payments: rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
  };
}

Deno.serve(async request => {
  const requestOrigin = request.headers.get('Origin') || '';
  const respond = (body: unknown, status = 200) => json(body, status, requestOrigin);
  if (!allowedOrigins.has(requestOrigin.toLowerCase())) return respond({ error: 'Origin not allowed.' }, 403);
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(requestOrigin) });
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);

  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!token || !url || !anonKey || !serviceKey) return respond({ error: 'Sign in to continue.' }, 401);

  const caller = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: authData, error: authError } = await caller.auth.getUser(token);
  if (authError || !authData.user) return respond({ error: 'Your session has expired. Sign in again.' }, 401);
  const userId = authData.user.id;
  const service = createClient(url, serviceKey, { auth: { persistSession: false } });

  const requireFamilyAdmin = async () => {
    const { data, error } = await caller.rpc('kha_has_admin_permission', { p_permission: 'families.manage' });
    return !error && data === true;
  };
  const loadRegistration = async (id: number) => {
    const { data, error } = await service.from('registrations')
      .select('id,program_id,program_type,player_first,player_last,email,guardian_first,guardian_last,guardian_name,family_user_id,admin_approved,selected_session_ids,amount_due_cents,created_at,program:programs(title,season,fee,session_count)')
      .eq('id', id).maybeSingle();
    if (error) throw error;
    return data;
  };
  const loadPayments = async (registrationIds: number[]) => {
    if (!registrationIds.length) return [];
    const { data, error } = await service.from('registration_payments')
      .select('id,registration_id,amount_cents,method,payment_date,reference,status,reported_by,created_by,created_at,verified_by,verified_at,admin_note')
      .in('registration_id', registrationIds).order('created_at', { ascending: false }).limit(10000);
    if (error) throw error;
    return data || [];
  };

  try {
    const body = await request.json();
    const action = String(body?.action ?? '');

    if (action === 'parent_list') {
      const { data: registrations, error } = await service.from('registrations')
        .select('id,program_id,program_type,player_first,player_last,email,guardian_first,guardian_last,guardian_name,family_user_id,admin_approved,selected_session_ids,amount_due_cents,created_at,program:programs(title,season,fee,session_count)')
        .eq('family_user_id', userId).eq('admin_approved', true).not('program_id', 'is', null)
        .order('created_at', { ascending: false }).limit(1000);
      if (error) throw error;
      const rows = await loadPayments((registrations || []).map(row => Number(row.id)));
      const byRegistration = new Map<number, Record<string, any>[]>();
      rows.forEach(row => byRegistration.set(Number(row.registration_id), [...(byRegistration.get(Number(row.registration_id)) || []), row]));
      return respond({ registrations: (registrations || []).map(row => summarize(row, byRegistration.get(Number(row.id)) || [])) });
    }

    if (action === 'report_payment') {
      const registrationId = Number(body?.registration_id);
      const amountCents = Number(body?.amount_cents);
      const method = String(body?.method ?? '');
      const paymentDate = String(body?.payment_date ?? '');
      const reference = String(body?.reference ?? '').trim();
      if (!Number.isSafeInteger(registrationId) || registrationId < 1) return respond({ error: 'Choose a valid registration.' }, 400);
      if (!Number.isSafeInteger(amountCents) || amountCents < 1) return respond({ error: 'Enter a payment amount greater than zero.' }, 400);
      if (!methods.has(method)) return respond({ error: 'Choose e-transfer, cash, or cheque.' }, 400);
      if (!validDate(paymentDate) || paymentDate > new Date().toISOString().slice(0, 10)) return respond({ error: 'Enter a valid payment date that is not in the future.' }, 400);
      if (reference.length > 160) return respond({ error: 'The reference must be 160 characters or fewer.' }, 400);
      const registration = await loadRegistration(registrationId);
      if (!registration || registration.family_user_id !== userId || registration.admin_approved !== true) return respond({ error: 'That registration is not available to this family account.' }, 404);
      if (registration.amount_due_cents === null) return respond({ error: 'The academy needs to confirm the amount due before a payment can be reported.' }, 409);
      const existing = await loadPayments([registrationId]);
      const committed = existing.filter(row => row.status === 'confirmed' || row.status === 'reported').reduce((sum, row) => sum + Number(row.amount_cents), 0);
      if (committed + amountCents > Number(registration.amount_due_cents)) return respond({ error: 'That amount is greater than the remaining amount available to report.' }, 409);
      const { data, error } = await service.from('registration_payments').insert({
        registration_id: registrationId,
        amount_cents: amountCents,
        method,
        payment_date: paymentDate,
        reference: reference || null,
        status: 'reported',
        reported_by: userId,
        created_by: userId,
      }).select('id').single();
      if (error) throw error;
      return respond({ ok: true, id: data.id, message: 'Payment report submitted. The balance changes after the academy verifies receipt.' });
    }

    if (!await requireFamilyAdmin()) return respond({ error: 'This account is not approved to manage family payments.' }, 403);

    if (action === 'admin_list') {
      const { data: registrations, error } = await service.from('registrations')
        .select('id,program_id,program_type,player_first,player_last,email,guardian_first,guardian_last,guardian_name,family_user_id,admin_approved,selected_session_ids,amount_due_cents,created_at,program:programs(title,season,fee,session_count)')
        .eq('admin_approved', true).not('program_id', 'is', null)
        .order('created_at', { ascending: false }).limit(2000);
      if (error) throw error;
      const rows = await loadPayments((registrations || []).map(row => Number(row.id)));
      const byRegistration = new Map<number, Record<string, any>[]>();
      rows.forEach(row => byRegistration.set(Number(row.registration_id), [...(byRegistration.get(Number(row.registration_id)) || []), row]));
      return respond({ registrations: (registrations || []).map(row => summarize(row, byRegistration.get(Number(row.id)) || [])) });
    }

    if (action === 'set_amount_due') {
      const registrationId = Number(body?.registration_id);
      const amountDueCents = Number(body?.amount_due_cents);
      if (!Number.isSafeInteger(registrationId) || registrationId < 1 || !cents(amountDueCents)) return respond({ error: 'Enter a valid CAD amount due.' }, 400);
      const registration = await loadRegistration(registrationId);
      if (!registration || registration.admin_approved !== true) return respond({ error: 'That approved registration could not be found.' }, 404);
      const { error } = await service.from('registrations').update({ amount_due_cents: amountDueCents }).eq('id', registrationId);
      if (error) return respond({ error: error.message }, 409);
      return respond({ ok: true });
    }

    if (action === 'record_payment') {
      const registrationId = Number(body?.registration_id);
      const amountCents = Number(body?.amount_cents);
      const method = String(body?.method ?? '');
      const paymentDate = String(body?.payment_date ?? '');
      const reference = String(body?.reference ?? '').trim();
      const adminNote = String(body?.admin_note ?? '').trim();
      if (!Number.isSafeInteger(registrationId) || registrationId < 1) return respond({ error: 'Choose a valid registration.' }, 400);
      if (!Number.isSafeInteger(amountCents) || amountCents < 1) return respond({ error: 'Enter a payment amount greater than zero.' }, 400);
      if (!methods.has(method)) return respond({ error: 'Choose e-transfer, cash, or cheque.' }, 400);
      if (!validDate(paymentDate) || paymentDate > new Date().toISOString().slice(0, 10)) return respond({ error: 'Enter a valid payment date that is not in the future.' }, 400);
      if (reference.length > 160 || adminNote.length > 1000) return respond({ error: 'The reference or note is too long.' }, 400);
      const registration = await loadRegistration(registrationId);
      if (!registration || registration.admin_approved !== true) return respond({ error: 'That approved registration could not be found.' }, 404);
      const { data, error } = await service.from('registration_payments').insert({
        registration_id: registrationId,
        amount_cents: amountCents,
        method,
        payment_date: paymentDate,
        reference: reference || null,
        status: 'confirmed',
        created_by: userId,
        verified_by: userId,
        verified_at: new Date().toISOString(),
        admin_note: adminNote || null,
      }).select('id').single();
      if (error) return respond({ error: error.message }, 409);
      return respond({ ok: true, id: data.id });
    }

    if (action === 'review_report') {
      const paymentId = String(body?.payment_id ?? '');
      const decision = String(body?.decision ?? '');
      const adminNote = String(body?.admin_note ?? '').trim();
      if (!paymentId || !['confirm', 'reject'].includes(decision)) return respond({ error: 'Choose a payment report and a valid decision.' }, 400);
      if (adminNote.length > 1000) return respond({ error: 'The note must be 1,000 characters or fewer.' }, 400);
      const { data: payment, error: paymentError } = await service.from('registration_payments').select('id,status').eq('id', paymentId).maybeSingle();
      if (paymentError) throw paymentError;
      if (!payment || payment.status !== 'reported') return respond({ error: 'That payment report is no longer waiting for review.' }, 409);
      const update = decision === 'confirm'
        ? { status: 'confirmed', verified_by: userId, verified_at: new Date().toISOString(), admin_note: adminNote || null }
        : { status: 'rejected', admin_note: adminNote || null };
      const { error } = await service.from('registration_payments').update(update).eq('id', paymentId).eq('status', 'reported');
      if (error) return respond({ error: error.message }, 409);
      return respond({ ok: true });
    }

    return respond({ error: 'Unsupported payment action.' }, 400);
  } catch (error) {
    console.error('Registration payment request failed:', error);
    const code = String((error as Record<string, unknown>)?.code || '');
    const detail = String((error as Error)?.message || error || '');
    if (/^(PGRST20[45]|42P01|42703)$/.test(code) || /registration_payments|amount_due_cents/i.test(detail)) {
      return respond({ error: 'The payment database is not ready yet. Apply 01-payment-tracking.sql.txt in the Supabase SQL Editor, then retry.' }, 503);
    }
    return respond({ error: 'The payment request could not be completed. Refresh and try again.' }, 500);
  }
});
