
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const origin = (Deno.env.get('SITE_ORIGIN') || 'https://kingshockeyacademyns-sys.github.io').replace(/\/$/, '');

const corsHeaders = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type AuthUser = {
  id: string;
  email?: string;
  banned_until?: string | null;
  user_metadata?: Record<string, unknown>;
};

function displayName(user?: AuthUser | null) {
  const meta = user?.user_metadata || {};

  const full = String(meta.full_name || meta.profile_full_name || meta.name || '').trim();
  const first = String(meta.first_name || meta.profile_first_name || '').trim();
  const last = String(meta.last_name || meta.profile_last_name || '').trim();

  return full || [first, last].filter(Boolean).join(' ') || '';
}

async function findUserByEmail(
  service: ReturnType<typeof createClient>,
  email: string
) {
  for (let page = 1; page <= 500; page += 1) {
    const { data, error } = await service.auth.admin.listUsers({
      page,
      perPage: 100,
    });

    if (error) throw error;

    const found = data.users.find(
      user => String(user.email || '').trim().toLowerCase() === email
    );

    if (found) return found;

    if (data.users.length < 100) return null;
  }

  throw new Error(
    'The account lookup could not be completed. Please try again.'
  );
}

async function searchUsers(
  service: ReturnType<typeof createClient>,
  query: string,
  callerId: string,
  adminIds: Set<string>
) {
  const accounts: Array<{
    user_id: string;
    email: string;
    display_name: string;
    is_admin: boolean;
  }> = [];

  for (
    let page = 1;
    page <= 500 && accounts.length < 15;
    page += 1
  ) {
    const { data, error } = await service.auth.admin.listUsers({
      page,
      perPage: 100,
    });

    if (error) throw error;

    for (const user of data.users) {
      // Never offer the Master Admin account as a promotion target.
      if (user.id === callerId) continue;

      const email = String(user.email || '').trim();

      if (!email) continue;

      const name = displayName(user as AuthUser);

      if (
        email.toLowerCase().includes(query) ||
        name.toLowerCase().includes(query)
      ) {
        accounts.push({
          user_id: user.id,
          email,
          display_name: name,
          is_admin: adminIds.has(user.id),
        });

        if (accounts.length >= 15) break;
      }
    }

    if (data.users.length < 100) break;
  }

  return accounts;
}

Deno.serve(async request => {

  if (
    request.headers.get('Origin') &&
    request.headers.get('Origin') !== origin
  ) {
    return json({ error: 'Origin not allowed.' }, 403);
  }

  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return json({ error: 'Method not allowed.' }, 405);
  }

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!url || !anonKey || !serviceKey) {
    return json({
      error: 'Administrator management is not configured.',
    }, 500);
  }

  const token = (
    request.headers.get('Authorization') || ''
  ).replace(/^Bearer\s+/i, '');

  if (!token) {
    return json({
      error: 'Sign in as the Master Admin to continue.',
    }, 401);
  }

  let body: Record<string, unknown>;

  try {
    body = await request.json();
  } catch {
    return json({
      error: 'A valid JSON request is required.',
    }, 400);
  }

  const action = String(body?.action || '');

  const caller = createClient(url, anonKey, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data: authData, error: authError } =
    await caller.auth.getUser(token);

  if (authError || !authData.user) {
    return json({
      error: 'Your session has expired. Sign in again.',
    }, 401);
  }

  const { data: isMaster, error: roleError } =
    await caller.rpc('kha_is_master_admin');

  if (roleError || isMaster !== true) {
    return json({
      error: 'Only the Master Admin can manage administrator accounts.',
    }, 403);
  }

  const service = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  try {

    const { data: currentAdmins, error: directoryError } =
      await caller.rpc('kha_admin_directory');

    if (directoryError) throw directoryError;

    const adminRows = currentAdmins || [];

    const adminIds = new Set<string>(
      adminRows.map((admin: { user_id: string }) => admin.user_id)
    );

    // SEARCH EXISTING ACCOUNTS

    if (action === 'search_accounts') {

      const query = String(body?.query || '')
        .trim()
        .toLowerCase();

      if (query.length < 2 || query.length > 100) {
        return json({ accounts: [] });
      }

      const accounts = await searchUsers(
        service,
        query,
        authData.user.id,
        adminIds
      );

      return json({ accounts });
    }

    // GRANT ACCESS TO AN EXISTING ACCOUNT

    if (action === 'grant_existing') {

      const userId = String(body?.user_id || '').trim();

      if (!uuidPattern.test(userId)) {
        return json({
          error: 'Select an existing account from the search results.',
        }, 400);
      }

      if (userId === authData.user.id) {
        return json({
          error: 'The Master Admin account cannot be promoted or changed here.',
        }, 403);
      }

      if (adminIds.has(userId)) {
        return json({
          ok: true,
          already_admin: true,
          invitation_sent: false,
        });
      }

      const { data: targetData, error: targetError } =
        await service.auth.admin.getUserById(userId);

      if (targetError || !targetData.user) {
        return json({
          error: 'That account could not be found. Search again.',
        }, 404);
      }

      const target = targetData.user as AuthUser;

      if (
        target.banned_until &&
        new Date(target.banned_until).getTime() > Date.now()
      ) {
        return json({
          error: 'This account is currently disabled. Enable it before granting administrator access.',
        }, 409);
      }

      const { error: grantError } = await caller.rpc(
        'kha_grant_admin_access',
        { p_user_id: userId }
      );

      if (grantError) throw grantError;

      return json({
        ok: true,
        already_admin: false,
        invitation_sent: false,
        email: target.email || '',
      });
    }

    // INVITE OR GRANT BY EMAIL

    if (action === 'grant') {

      const email = String(body?.email || '')
        .trim()
        .toLowerCase();

      if (!emailPattern.test(email) || email.length > 254) {
        return json({
          error: 'Enter a valid email address.',
        }, 400);
      }

      if (
        adminRows.some(
          (admin: { email?: string }) =>
            String(admin.email || '').toLowerCase() === email
        )
      ) {
        return json({
          ok: true,
          already_admin: true,
          invitation_sent: false,
        });
      }

      let user = await findUserByEmail(service, email);

      let invitationSent = false;

      if (!user) {

        const siteBase =
          `${origin}/kings-hockey-academy-site`;

        const { data, error } =
          await service.auth.admin.inviteUserByEmail(email, {
            redirectTo: `${siteBase}/parent-account.html`,
            data: { kha_account_type: 'admin' },
          });

        if (error) throw error;

        user = data.user;
        invitationSent = true;
      }

      if (!user?.id) {
        return json({
          error: 'The account could not be resolved.',
        }, 500);
      }

      if (user.id === authData.user.id) {
        return json({
          error: 'The Master Admin account cannot be promoted or changed here.',
        }, 403);
      }

      const { error: grantError } = await caller.rpc(
        'kha_grant_admin_access',
        { p_user_id: user.id }
      );

      if (grantError) throw grantError;

      return json({
        ok: true,
        invitation_sent: invitationSent,
        email,
      });
    }

    return json({
      error: 'Unknown administrator management action.',
    }, 400);

  } catch (error) {

    console.error('manage-admin-accounts error:', error);

    return json({
      error: error instanceof Error
        ? error.message
        : 'Administrator access could not be updated.',
    }, 500);
  }
});
