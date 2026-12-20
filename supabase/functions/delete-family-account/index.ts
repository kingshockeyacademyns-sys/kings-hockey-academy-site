import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const origin = (Deno.env.get('SITE_ORIGIN') || 'https://kingshockeyacademyns-sys.github.io').replace(/\/$/, '');
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

Deno.serve(async request => {
  if (request.headers.get('Origin') !== origin) return json({ error: 'Origin not allowed.' }, 403);
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!token || !url || !anon || !key) return json({ error: 'Sign in again to continue.' }, 401);
  const caller = createClient(url, anon, { global: { headers: { Authorization: 'Bearer ' + token } }, auth: { persistSession: false } });
  const { data: identity, error: identityError } = await caller.auth.getUser(token);
  if (identityError || !identity.user?.email) return json({ error: 'Sign in again to continue.' }, 401);

  // The token has already been verified by Supabase Auth above.
  let claims: { amr?: Array<{ method: string; timestamp: number }>; aal?: string };
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    claims = JSON.parse(atob(part));
  } catch { return json({ error: 'Sign in again to continue.' }, 401); }
  const recent = Array.isArray(claims.amr) && claims.amr.some(a =>
    a.method === 'password' && Number.isFinite(a.timestamp) &&
    a.timestamp <= Date.now()/1000 + 30 && Date.now()/1000 - a.timestamp <= 300);
  if (!recent) return json({ error: 'Confirm your password again before deleting your account.' }, 401);
  if (identity.user.factors?.some(f => f.status === 'verified') && claims.aal !== 'aal2')
    return json({ error: 'Complete multi-factor verification or contact the academy.' }, 403);

  try {
    const { data: access, error: accessError } = await caller.rpc('kha_my_access');
    if (accessError) throw accessError;
    if (!access?.has_family_access || access.is_admin || access.is_master_admin ||
      (Array.isArray(access.admin_permissions) && access.admin_permissions.length) ||
      (Array.isArray(access.team_staff) && access.team_staff.length))
      return json({ error: 'Accounts with academy access need an administrator to review deletion.' }, 409);
    const service = createClient(url, key, { auth: { persistSession: false } });
    const id = identity.user.id;
    // Retain registration, consent, roster and assignment records for review.
    const checks = await Promise.all([
      service.from('registrations').select('id', { count: 'exact', head: true }).eq('family_user_id', id),
      service.from('tryout_submissions').select('id', { count: 'exact', head: true }).eq('family_user_id', id),
      service.from('registrations').select('id', { count: 'exact', head: true }).ilike('email', identity.user.email),
      service.from('tryout_submissions').select('id', { count: 'exact', head: true }).ilike('email', identity.user.email),
      service.from('registration_approval_requests').select('id', { count: 'exact', head: true }).or('parent_id.eq.' + id + ',created_by.eq.' + id),
      service.from('team_age_group_access').select('id', { count: 'exact', head: true }).or('parent_id.eq.' + id + ',granted_by.eq.' + id),
      service.from('team_staff_memberships').select('id', { count: 'exact', head: true }).eq('user_id', id),
    ]);
    for (const check of checks) if (check.error) throw check.error;
    if (checks.some(check => (check.count || 0) > 0))
      return json({ error: 'Your account has registration, consent or team records. Contact kingshockeyacademyns@gmail.com to request deletion and review retained records.' }, 409);
    const { error } = await service.auth.admin.deleteUser(id);
    if (error) throw error;
    return json({ ok: true });
  } catch {
    return json({ error: 'Your account could not be deleted right now. Please contact the academy for help.' }, 500);
  }
});
