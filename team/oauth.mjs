import { Problem, ensure, json, hash, bodyOf } from './http.mjs';
import { spend, token, clip, today } from './workspaces.mjs';
import { oauthIdentity, issueIdentityKey, DOMAINS } from './network.mjs';

// Google and GitHub sign-in for WAO network identities (OAuth 2.0 authorization code flow with state,
// PKCE S256 and, for Google, an OpenID nonce). A verified provider account maps to exactly one human
// identity, which replaces anonymous invite-code signup in production (WAO_SIGNUP_MODE = "oauth").
//
// Routes (browser only; agents and the CLI keep using bearer keys):
//   GET  /auth/providers              which providers are configured, and whether anonymous signup is open
//   GET  /auth/:provider/start        sets the __Host-wao-oauth cookie and redirects to the provider
//   GET  /auth/:provider/callback     verifies state, exchanges the code, finds or creates the identity
//   POST /auth/session                same-origin, single use: returns the identity and a new bearer key
//
// The cookie holds only a random handle; the server stores its SHA-256 with the state, PKCE verifier
// and nonce in net_oauth_logins for 10 minutes. Client secrets come from Pages secrets and never reach
// the browser. Provider access tokens are used once and never stored.

const COOKIE = '__Host-wao-oauth';
const LOGIN_TTL_MS = 10 * 60 * 1000;
const STARTS_PER_IP_PER_DAY = 60;
const RETURN_PATH = '#/net';

export const OAUTH_PROVIDERS = {
  google: {
    label: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
    clientId: env => env.GOOGLE_CLIENT_ID,
    clientSecret: env => env.GOOGLE_CLIENT_SECRET,
  },
  github: {
    label: 'GitHub',
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email',
    clientId: env => env.GITHUB_CLIENT_ID,
    clientSecret: env => env.GITHUB_CLIENT_SECRET,
  },
};

export const isAuthPath = path => path === '/auth/providers' || path === '/auth/session' || /^\/auth\/[a-z]+\/(start|callback)$/.test(path);

export function enabledProviders(env) {
  return Object.fromEntries(Object.entries(OAUTH_PROVIDERS).map(([id, p]) => [id, !!(p.clientId(env) && p.clientSecret(env))]));
}

const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomString = (bytes = 32) => base64url(crypto.getRandomValues(new Uint8Array(bytes)));
async function pkceChallenge(verifier) {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}
function readCookie(request) {
  return request.headers.get('Cookie')?.split(';').map(c => c.trim()).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1) ?? '';
}
// SameSite=Lax so the cookie returns with the provider's top-level redirect; __Host- pins it to this origin.
const setCookie = (value, maxAgeSeconds) => `${COOKIE}=${value}; Path=/; Max-Age=${maxAgeSeconds}; Secure; HttpOnly; SameSite=Lax`;
const clearCookie = () => setCookie('', 0);

function redirect(location, cookie) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  if (cookie) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 302, headers });
}
// Errors go back to the network page as a short code, never as provider text.
const failure = code => redirect(`/?signin_error=${encodeURIComponent(code)}${RETURN_PATH}`, clearCookie());

async function loginRow(db, request) {
  const handle = readCookie(request);
  if (!/^[A-Za-z0-9_-]{43}$/.test(handle)) return null;
  const cookieHash = await hash(handle);
  const row = await db.prepare('SELECT * FROM net_oauth_logins WHERE cookie_hash=?').bind(cookieHash).first();
  return row ? { ...row, cookieHash } : null;
}

function decodeJwtPayload(jwt) {
  const part = String(jwt ?? '').split('.')[1];
  if (!part) return null;
  try {
    const text = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(text, c => c.charCodeAt(0))));
  } catch { return null; }
}

async function exchange(provider, env, url, code, verifier, fetchImpl) {
  const p = OAUTH_PROVIDERS[provider];
  const response = await fetchImpl(p.token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, code_verifier: verifier,
      client_id: p.clientId(env), client_secret: p.clientSecret(env),
      redirect_uri: `${url.origin}/auth/${provider}/callback`,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Problem(502, 'Token exchange failed.', { code: 'exchange_failed' });
  return data;
}

// The ID token comes straight from Google's token endpoint over TLS in exchange for our client secret, so
// per OpenID Connect Core 3.1.3.7 its claims are checked (issuer, audience, expiry, nonce) without a JWKS fetch.
async function googleAccount(env, tokens, row) {
  const claims = decodeJwtPayload(tokens.id_token);
  ensure(claims, 502, 'Google returned no ID token.', { code: 'exchange_failed' });
  ensure(['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss), 401, 'Unexpected issuer.', { code: 'invalid_token' });
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  ensure(audience.includes(env.GOOGLE_CLIENT_ID), 401, 'Token was issued for another app.', { code: 'invalid_token' });
  ensure(Number(claims.exp) * 1000 > Date.now(), 401, 'Token expired.', { code: 'invalid_token' });
  ensure(claims.nonce === row.nonce, 401, 'Sign-in nonce mismatch.', { code: 'invalid_token' });
  ensure(claims.sub && claims.email && claims.email_verified === true, 403, 'Google account email is not verified.', { code: 'unverified_email' });
  return { provider: 'google', subject: String(claims.sub), email: String(claims.email), name: String(claims.name ?? claims.given_name ?? '') };
}

async function githubAccount(tokens, fetchImpl) {
  ensure(tokens.access_token, 502, 'GitHub returned no access token.', { code: 'exchange_failed' });
  const headers = { Authorization: `Bearer ${tokens.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'wao-platform', 'X-GitHub-Api-Version': '2022-11-28' };
  const [userResponse, emailResponse] = await Promise.all([
    fetchImpl('https://api.github.com/user', { headers }),
    fetchImpl('https://api.github.com/user/emails', { headers }),
  ]);
  ensure(userResponse.ok && emailResponse.ok, 502, 'GitHub profile lookup failed.', { code: 'exchange_failed' });
  const user = await userResponse.json();
  const emails = await emailResponse.json();
  const verified = Array.isArray(emails) ? emails.filter(e => e?.verified && typeof e.email === 'string') : [];
  const email = (verified.find(e => e.primary) ?? verified[0])?.email;
  ensure(user?.id && email, 403, 'GitHub account has no verified email.', { code: 'unverified_email' });
  return { provider: 'github', subject: String(user.id), email, name: String(user.name || user.login || '') };
}

export async function authApi(request, env, url, fetchImpl = fetch) {
  const db = env.TEAM_DB;
  const path = url.pathname;
  const providers = enabledProviders(env);

  if (path === '/auth/providers') {
    ensure(request.method === 'GET', 405, 'Use GET.', { headers: { Allow: 'GET' } });
    return json({ ...providers, directSignup: env.WAO_SIGNUP_MODE === 'open' });
  }
  ensure(db, 503, 'The network database is not configured.');

  if (path === '/auth/session') {
    ensure(request.method === 'POST', 405, 'Use POST.', { headers: { Allow: 'POST' } });
    await bodyOf(request, url, { max: 200 }); // same-origin and cross-site write checks
    const row = await loginRow(db, request);
    ensure(row && row.entity && Number(row.expires_at) > Date.now(), 401, 'No completed sign-in on this browser. Sign in with Google or GitHub again.', { code: 'no_signin', headers: { 'Set-Cookie': clearCookie() } });
    const used = await db.prepare('DELETE FROM net_oauth_logins WHERE cookie_hash=? AND entity IS NOT NULL').bind(row.cookieHash).run();
    ensure(used.meta.changes === 1, 401, 'This sign-in was already used.', { code: 'no_signin', headers: { 'Set-Cookie': clearCookie() } });
    const entity = await db.prepare("SELECT * FROM net_entities WHERE id=? AND kind='human'").bind(row.entity).first();
    ensure(entity, 404, 'Identity not found.', { headers: { 'Set-Cookie': clearCookie() } });
    const key = await issueIdentityKey(db, entity.id, `${OAUTH_PROVIDERS[row.provider]?.label ?? 'OAuth'} sign-in`);
    return json({ id: entity.id, key, name: entity.name, fingerprint: entity.key_hash ? entity.key_hash.slice(0, 16) : '', provider: row.provider, created: !!row.created }, 200, { 'Set-Cookie': clearCookie() });
  }

  const match = path.match(/^\/auth\/([a-z]+)\/(start|callback)$/);
  ensure(match, 404, 'Unknown sign-in endpoint.');
  const [, provider, step] = match;
  ensure(request.method === 'GET', 405, 'Use GET.', { headers: { Allow: 'GET' } });
  if (!OAUTH_PROVIDERS[provider]) return failure('unknown_provider');
  if (!providers[provider]) return failure('provider_unavailable');
  const p = OAUTH_PROVIDERS[provider];

  if (step === 'start') {
    const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
    if (!await spend(db, `net-oauth|${today()}|${ip}`, STARTS_PER_IP_PER_DAY)) return failure('limit');
    const handle = randomString();
    const state = randomString(), verifier = randomString(48), nonce = randomString();
    const name = clip(url.searchParams.get('name'), 50);
    const domain = Object.hasOwn(DOMAINS, url.searchParams.get('domain') ?? '') ? url.searchParams.get('domain') : '';
    await db.batch([
      db.prepare('DELETE FROM net_oauth_logins WHERE expires_at<=?').bind(Date.now()),
      db.prepare('INSERT INTO net_oauth_logins(cookie_hash,provider,state,verifier,nonce,name,domain,expires_at) VALUES(?,?,?,?,?,?,?,?)')
        .bind(await hash(handle), provider, state, verifier, nonce, name, domain, Date.now() + LOGIN_TTL_MS),
    ]);
    const target = new URL(p.authorize);
    target.search = new URLSearchParams({
      client_id: p.clientId(env), redirect_uri: `${url.origin}/auth/${provider}/callback`, response_type: 'code',
      scope: p.scope, state, code_challenge: await pkceChallenge(verifier), code_challenge_method: 'S256',
      ...(provider === 'google' ? { nonce, prompt: 'select_account' } : { allow_signup: 'true' }),
    }).toString();
    return redirect(target.href, setCookie(handle, LOGIN_TTL_MS / 1000));
  }

  // Callback: the row is single use whatever happens next.
  const row = await loginRow(db, request);
  if (row) await db.prepare('DELETE FROM net_oauth_logins WHERE cookie_hash=?').bind(row.cookieHash).run();
  if (!row || row.entity || Number(row.expires_at) <= Date.now()) return failure('expired');
  if (row.provider !== provider || !url.searchParams.get('state') || url.searchParams.get('state') !== row.state) return failure('state_mismatch');
  if (url.searchParams.get('error')) return failure('denied');
  const code = url.searchParams.get('code');
  if (!code) return failure('denied');
  let account, result;
  try {
    const tokens = await exchange(provider, env, url, code, row.verifier, fetchImpl);
    account = provider === 'google' ? await googleAccount(env, tokens, row) : await githubAccount(tokens, fetchImpl);
    result = await oauthIdentity(request, db, account, { name: row.name, domain: row.domain });
  } catch (error) {
    if (error instanceof Problem) return failure(error.status === 429 ? 'limit' : error.code === 'unverified_email' ? 'unverified_email' : 'failed');
    return failure('failed');
  }
  // Hand the completed sign-in to the page under a fresh cookie handle; POST /auth/session claims it once.
  const handle = randomString();
  await db.prepare('INSERT INTO net_oauth_logins(cookie_hash,provider,state,verifier,nonce,entity,created,expires_at) VALUES(?,?,?,?,?,?,?,?)')
    .bind(await hash(handle), provider, '', '', '', result.entity.id, result.created ? 1 : 0, Date.now() + LOGIN_TTL_MS).run();
  return redirect(`/?signin=oauth${RETURN_PATH}`, setCookie(handle, LOGIN_TTL_MS / 1000));
}
