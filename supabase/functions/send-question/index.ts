import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

async function hashBucket(value: string, secret: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return [...new Uint8Array(signature)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function readLimitedBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Missing body');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 24000) { await reader.cancel(); throw new Error('Body too large'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

const allowedOrigin = Deno.env.get('SITE_ORIGIN');

const corsHeaders = {
  'Access-Control-Allow-Origin': allowedOrigin ?? '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);

Deno.serve(async (request) => {
  // Handle browser CORS preflight requests first.
  if (request.method === 'OPTIONS') {
    return new Response('ok', {
      status: 200,
      headers: corsHeaders,
    });
  }

  // Check that the website origin is configured.
  if (!allowedOrigin) {
    console.error('SITE_ORIGIN secret is missing.');

    return new Response('Email service is not configured.', {
      status: 503,
      headers: corsHeaders,
    });
  }

  // Only accept requests from the configured website.
  const requestOrigin = request.headers.get('Origin');

  if (requestOrigin !== allowedOrigin) {
    console.error('Request origin rejected:', requestOrigin);

    return new Response('Origin not allowed.', {
      status: 403,
      headers: corsHeaders,
    });
  }

  // Only allow POST requests.
  if (request.method !== 'POST') {
    return new Response('Method not allowed.', {
      status: 405,
      headers: corsHeaders,
    });
  }

  try {
    const { full_name, email, question, website } = await readLimitedBody(request);
    if (String(website ?? '').trim()) return json({ ok: true });
    // Clean and validate the submitted information.
    const name = String(full_name ?? '')
      .trim()
      .replace(/[\r\n]+/g, ' ');

    const replyTo = String(email ?? '').trim();
    const message = String(question ?? '').trim();

    if (
      !name ||
      name.length > 120 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo) ||
      replyTo.length > 254 ||
      !message ||
      message.length > 5000
    ) {
      return json({
        error: 'Invalid question details.',
      }, 400);
    }

    // Get Resend configuration from Supabase secrets.
    const apiKey = Deno.env.get('RESEND_API_KEY');
    const from = Deno.env.get('QUESTION_FROM_EMAIL');

    if (!apiKey || !from) {
      console.error('Resend configuration is missing.');

      return new Response('Email service is not configured.', {
        status: 503,
        headers: corsHeaders,
      });
    }

    const dbUrl = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!dbUrl || !serviceKey) return new Response('Email service is not configured.', { status: 503, headers: corsHeaders });
    const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-real-ip') ||
      request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
    const [ipHash, emailHash] = await Promise.all([
      hashBucket('ip:' + ip, serviceKey), hashBucket('email:' + replyTo.toLowerCase(), serviceKey),
    ]);
    const db = createClient(dbUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: allowed, error: limitError } = await db.rpc('check_question_rate_limit', {
      p_ip_hash: ipHash, p_email_hash: emailHash,
    });
    if (limitError) return new Response('Please try again later.', { status: 503, headers: corsHeaders });
    if (!allowed) return new Response('Please try again later.', { status: 429, headers: { ...corsHeaders, 'Retry-After': '900' } });

    // Escape submitted values before inserting them into the HTML email.
    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(replyTo);
    const safeMessage = escapeHtml(message).replace(/\r\n|\r|\n/g, '<br>');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <title>Website Question — Kings Hockey Academy</title>
</head>
<body style="margin:0;padding:0;background-color:#eeeae0;font-family:Arial,Helvetica,sans-serif;color:#24221d;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#eeeae0;margin:0;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:100%;max-width:600px;background-color:#f8f6f0;border-collapse:collapse;">
          <tr>
            <td align="center" style="background-color:#171717;padding:30px 24px 25px;">
              <img src="https://www.kingshockeyacademy.ca/assets/kha-email-logo.png" width="220" alt="Kings Hockey Academy" style="display:block;width:220px;max-width:80%;height:auto;border:0;">
            </td>
          </tr>
          <tr>
            <td style="height:4px;line-height:4px;font-size:4px;background-color:#bd902e;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:40px 42px 36px;">
              <p style="margin:0 0 12px;font-size:11px;line-height:16px;letter-spacing:2px;font-weight:bold;color:#9b7627;text-transform:uppercase;">Website enquiry</p>
              <h1 style="margin:0 0 22px;font-family:Georgia,'Times New Roman',serif;font-size:29px;line-height:1.2;font-weight:normal;color:#222019;">New website question</h1>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.7;color:#454137;">A visitor has submitted a question through the Kings Hockey Academy website.</p>

              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 22px;background:#f0ede5;border-collapse:collapse;">
                <tr>
                  <td style="padding:18px 20px;font-size:14px;line-height:1.8;color:#454137;">
                    <strong style="color:#24221d;">Name</strong><br>
                    ${safeName}<br><br>
                    <strong style="color:#24221d;">Email address</strong><br>
                    <a href="mailto:${safeEmail}" style="color:#80601d;text-decoration:underline;">${safeEmail}</a>
                  </td>
                </tr>
              </table>

              <h2 style="margin:0 0 12px;font-family:Georgia,'Times New Roman',serif;font-size:20px;line-height:1.3;font-weight:normal;color:#222019;">Question</h2>
              <div style="padding:20px;background:#ffffff;border-left:3px solid #bd902e;font-size:14px;line-height:1.8;color:#454137;overflow-wrap:anywhere;">
                ${safeMessage}
              </div>

              <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#777064;">You can reply directly to this email to respond to the sender.</p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#171717;padding:22px 24px;text-align:center;">
              <p style="margin:0 0 7px;color:#d0b36f;font-family:Georgia,'Times New Roman',serif;font-size:15px;letter-spacing:0.5px;">Kings Hockey Academy</p>
              <p style="margin:0;color:#c7c7c7;font-size:11px;line-height:1.6;">
                Developing Better Players. Building Better People.<br>
                <a href="https://www.kingshockeyacademy.ca" style="color:#d0b36f;text-decoration:none;">www.kingshockeyacademy.ca</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const text = `A question was sent through the Kings Hockey Academy website.

Full name: ${name}
Email address: ${replyTo}

Question:
${message}

You can reply directly to this email to respond to the sender.
`;

    // Send the branded HTML email and a plain-text fallback through Resend.
    const sent = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `Kings Hockey Academy Website <${from}>`,
        to: [
          'kingshockeyacademyns@gmail.com',
        ],
        reply_to: replyTo,
        subject: 'Website question for Kings Hockey Academy',
        html,
        text,
      }),
    });

    // Handle Resend rejection.
    if (!sent.ok) {
      const errorDetails = await sent.text();

      console.error(
        'Resend rejected the email:',
        sent.status,
        errorDetails,
      );

      return new Response('Email could not be sent.', {
        status: 502,
        headers: corsHeaders,
      });
    }

    // Return success to the website.
    return json({
      ok: true,
    });

  } catch (error) {
    console.error('Question handler failed:', error);

    return new Response('Invalid request.', {
      status: 400,
      headers: corsHeaders,
    });
  }
});
