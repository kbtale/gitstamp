const ALLOWED_HOSTS = new Set(['gitstamp.carlosblog.com', 'localhost', '127.0.0.1']);

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readBoundedString(value, maxLen) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}

function isAllowedRedirectUri(raw) {
  try {
    const parsed = new URL(raw);
    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (!ALLOWED_HOSTS.has(parsed.hostname)) return false;
    return isLocal ? parsed.protocol === 'http:' || parsed.protocol === 'https:' : parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function attachOptionalFields(body, payload) {
  if (body.redirect_uri !== undefined) {
    const uri = readBoundedString(body.redirect_uri, 512);
    if (!uri || !isAllowedRedirectUri(uri)) return { error: 'Invalid redirect_uri', status: 400 };
    payload.redirect_uri = uri;
  }
  if (body.code_verifier !== undefined) {
    const verifier = readBoundedString(body.code_verifier, 256);
    if (!verifier) return { error: 'Invalid code_verifier', status: 400 };
    payload.code_verifier = verifier;
  }
  if (process.env.GITHUB_CLIENT_SECRET) {
    payload.client_secret = process.env.GITHUB_CLIENT_SECRET;
  }
  return null;
}

function buildTokenPayload(body) {
  const code = readBoundedString(body.code, 512);
  if (!code) return { error: 'Missing authorization code', status: 400 };

  const serverClientId = process.env.GITHUB_CLIENT_ID || process.env.VITE_GITHUB_APP_CLIENT_ID || '';
  const clientId = serverClientId || readBoundedString(body.client_id, 128);
  if (!clientId) return { error: 'OAuth client is not configured', status: 500 };

  const payload = { client_id: clientId, code };
  const fieldError = attachOptionalFields(body, payload);
  return fieldError || { payload };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!isPlainObject(req.body)) {
    return res.status(400).json({ error: 'Invalid request body' });
  }

  const built = buildTokenPayload(req.body);
  if (built.error) {
    return res.status(built.status).json({ error: built.error });
  }

  try {
    const response = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'GitStamp'
      },
      body: JSON.stringify(built.payload)
    });

    const data = await response.json().catch(() => null);
    if (!isPlainObject(data)) {
      return res.status(502).json({ error: 'Upstream token exchange returned an invalid response' });
    }
    return res.status(response.status).json(data);
  } catch {
    return res.status(502).json({ error: 'Token exchange failed' });
  }
}
