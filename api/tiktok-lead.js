// Receives TikTok leads from Make, Zapier or any server that knows the secret.
// POST stores a lead (and forwards it, if configured). DELETE erases one by email and
// remembers a hash of that address, so it is never stored or emailed again.
//
// Environment:
//   LEAD_WEBHOOK_SECRET  required, 24+ random characters
//   KV_REST_API_URL / KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_*)  required
//   LEAD_FORWARD_URL     optional, https URL that gets each new lead as JSON
const { createHash, timingSafeEqual } = require('node:crypto');

const keepSeconds = 365 * 86400; // matches site/lead-privacy.html
const fields = ['name', 'phone', 'stream_platform', 'weekly_hours', 'computer', 'main_need',
  'form_name', 'campaign_name', 'ad_name', 'lead_id', 'submitted_at'];
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const sha = value => createHash('sha256').update(value).digest();

function clean(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const text = String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
  // A leading = + - @ runs as a formula when the lead lands in a spreadsheet.
  return /^[=+\-@]/.test(text) && !/^\+[\d ()-]+$/.test(text) ? "'" + text : text;
}

function createHandler(env = process.env, fetchImpl = fetch) {
  return async (req, res) => {
    const send = (status, body) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(body));
    };
    res.setHeader('Cache-Control', 'no-store');

    const secret = env.LEAD_WEBHOOK_SECRET;
    const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
    const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
    if (!secret || secret.length < 24 || !url || !token) return send(503, { error: 'not_configured' });
    if (!timingSafeEqual(sha(req.headers.authorization || ''), sha('Bearer ' + secret))) {
      return send(401, { error: 'unauthorized' });
    }
    if (req.method !== 'POST' && req.method !== 'DELETE') return send(405, { error: 'method_not_allowed' });

    // Vercel parses JSON bodies and throws here when the JSON is malformed.
    let body;
    try { body = req.body; } catch { return send(400, { error: 'bad_json' }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'bad_json' });
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (email.length > 254 || !emailPattern.test(email)) return send(422, { error: 'invalid_email' });

    async function redis(...command) {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(4000)
      });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error('store unavailable');
      return data.result;
    }
    const id = sha(email).toString('hex');
    const key = 'clipspike:lead:v1:' + id;
    const optOutKey = 'clipspike:optout:v1:' + id; // no expiry: an opt-out does not lapse

    try {
      if (req.method === 'DELETE') {
        await redis('SET', optOutKey, '1');
        return send(200, { deleted: (await redis('DEL', key)) === 1 });
      }
      if (await redis('EXISTS', optOutKey)) return send(200, { suppressed: true });

      const lead = { email: clean(email), source: 'tiktok', received_at: new Date().toISOString() };
      for (const field of fields) if (clean(body[field])) lead[field] = clean(body[field]);

      // NX: a retried or repeated submission does not send a second welcome email.
      if (!(await redis('SET', key, JSON.stringify(lead), 'EX', keepSeconds, 'NX'))) {
        return send(200, { duplicate: true });
      }
      if (env.LEAD_FORWARD_URL) {
        try {
          const response = await fetchImpl(env.LEAD_FORWARD_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(lead),
            signal: AbortSignal.timeout(8000)
          });
          if (!response.ok) throw new Error('forward failed');
        } catch {
          await redis('DEL', key); // let the sender's retry try again
          return send(502, { error: 'forward_failed' });
        }
      }
      return send(201, { stored: true });
    } catch {
      return send(503, { error: 'unavailable' });
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
