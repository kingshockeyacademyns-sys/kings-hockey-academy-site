import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const origin = (Deno.env.get('SITE_ORIGIN') || 'https://kingshockeyacademyns-sys.github.io').replace(/\/$/, '');
const corsHeaders = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: corsHeaders });
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function findUserByEmail(service: ReturnType<typeof createClient>, email: string) {
  for (let page = 1; page <= 500; page += 1) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw error;
    const found = data.users.find(user => String(user.email || '').trim().toLowerCase() === email);
    if (found) return found;
    if (data.users.length < 100) return null;
  }
  throw new Error('The account lookup could not be completed. Please try again.');
}

Deno.serve(async request => {
  if (request.headers.get('Origin') && request.headers.get('Origin') !== origin) return json({ error: 'Origin not allowed.' }, 403);
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return json({ error: 'Administrator management is not configured.' }, 500);

  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Sign in as the Master Admin to continue.' }, 401);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: 'A valid JSON request is required.' }, 400); }
  const email = String(body?.email || '').trim().toLowerCase();
  if (body?.action !== 'grant' || !emailPattern.test(email) || email.length > 254) {
    return json({ error: 'Enter a valid email address.' }, 400);
  }

  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await caller.auth.getUser(token);
  if (authError || !authData.user) return json({ error: 'Your session has expired. Sign in again.' }, 401);
  const { data: isMaster, error: roleError } = await caller.rpc('kha_is_master_admin');
  if (roleError || isMaster !== true) return json({ error: 'Only the Master Admin can manage administrator accounts.' }, 403);

  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const { data: currentAdmins, error: directoryError } = await caller.rpc('kha_admin_directory');
    if (directoryError) throw directoryError;
    if ((currentAdmins || []).some((admin: { email?: string }) => String(admin.email || '').toLowerCase() === email)) {
      return json({ ok: true, already_admin: true, invitation_sent: false });
    }

    let user = await findUserByEmail(service, email);
    let invitationSent = false;
    if (!user) {
      const siteBase = `${origin}/kings-hockey-academy-site`;
      const { data, error } = await service.auth.admin.inviteUserByEmail(email, {
        redirectTo: `${siteBase}/parent-account.html`,
        data: { kha_account_type: 'admin' },
      });
      if (error) throw error;
      user = data.user;
      invitationSent = true;
    }
    if (!user?.id) return json({ error: 'The account could not be resolved.' }, 500);

    const { error: grantError } = await caller.rpc('kha_grant_admin_access', { p_user_id: user.id });
    if (grantError) throw grantError;
    return json({ ok: true, invitation_sent: invitationSent, email });
  } catch (error) {
    console.error('manage-admin-accounts error:', error);
    return json({ error: error instanceof Error ? error.message : 'Administrator access could not be updated.' }, 500);
  }
});
