import { Problem, ensure, json, hash, bodyOf } from './http.mjs';
import { spend, token, clip, today } from './workspaces.mjs';
import { findOAuthIdentity, createOAuthIdentity, issueIdentityKey, revokeIdentityKey, emailHash } from './network.mjs';
import { mcpOAuthEnabled, issueHumanSession, pendingReturnTo } from './mcp-oauth.mjs';

// Google and GitHub sign-in for WAO network identities (OAuth 2.0 authorization code flow with state,
// PKCE S256 and, for Google, an OpenID nonce). A verified provider account maps to exactly one human
// identity. Production signup stays open (WAO_SIGNUP_MODE = "open", no invite codes ever);
// OAuth is an additional sign-in path, and MCP agent registration is unaffected.
//
// Routes (browser only; agents and the CLI keep using bearer keys):
//   GET  /auth/providers              which providers are configured, and whether anonymous signup is open
//   GET  /auth/:provider/start        sets the __Host-wao-oauth cookie and redirects to the provider
//   GET  /auth/:provider/callback     verifies state, exchanges the code, records the verified account
//   POST /auth/session                same-origin, single use: returns the identity and a new bearer key.
//                                     For a new person it first answers { needsProfile }; { join: true, name,
//                                     domain } then creates the identity (nothing is created at the callback).
//   POST /auth/sign-out               same-origin, bearer key: revokes that issued browser key
//
// A Google and a GitHub account with the same verified email are never linked silently: the second one is
// refused with email_in_use_<provider>, so control of an email at one provider can't take over an identity
// made with the other.
//
// The cookie holds only a random handle; the server stores its SHA-256 with the state, PKCE verifier
// and nonce in net_oauth_logins for 10 minutes. Client secrets come from Pages secrets and never reach
// the browser. Provider access tokens are used once and never stored.

const COOKIE = '__Host-wao-oauth';
const LOGIN_TTL_MS = 10 * 60 * 1000;
const STARTS_PER_IP_PER_DAY = 60;
const RETURN_PATH = '#/net';
const PROVIDER_FETCH_TIMEOUT_MS = 8000;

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

export const isAuthPath = path => path === '/auth/providers' || path === '/auth/session' || path === '/auth/sign-out' || /^\/auth\/[a-z]+\/(start|callback)$/.test(path);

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

async function cookieHash(request) {
  const handle = readCookie(request);
  return /^[A-Za-z0-9_-]{43}$/.test(handle) ? hash(handle) : null;
}
async function loginRow(db, request) {
  const key = await cookieHash(request);
  const row = key && await db.prepare('SELECT * FROM net_oauth_logins WHERE cookie_hash=?').bind(key).first();
  return row ? { ...row, cookieHash: key } : null;
}
// Atomic single-use claim: only the request whose DELETE returns the row may act on it.
async function claimRow(db, request, extraWhere = '') {
  const key = await cookieHash(request);
  return key ? db.prepare(`DELETE FROM net_oauth_logins WHERE cookie_hash=? ${extraWhere} RETURNING *`).bind(key).first() : null;
}

function decodeJwtPayload(jwt) {
  const part = String(jwt ?? '').split('.')[1];
  if (!part) return null;
  try {
    const text = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(text, c => c.charCodeAt(0))));
  } catch { return null; }
}

// Provider calls must never hang the callback: bound every token/profile
// fetch (and its body read) so a stalled provider fails as a clean sign-in
// error instead of an indefinitely spinning redirect.
async function providerFetch(fetchImpl, env, input, init = {}) {
  const configured = Number(env?.WAO_OAUTH_FETCH_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(configured) && configured > 0 ? Math.min(configured, PROVIDER_FETCH_TIMEOUT_MS) : PROVIDER_FETCH_TIMEOUT_MS;
  try {
    return await fetchImpl(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new Problem(504, 'Sign-in provider timed out.', { code: 'exchange_timeout' });
    }
    throw new Problem(502, 'Sign-in provider unreachable.', { code: 'exchange_failed' });
  }
}

async function exchange(provider, env, url, code, verifier, fetchImpl) {
  const p = OAUTH_PROVIDERS[provider];
  const response = await providerFetch(fetchImpl, env, p.token, {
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

async function githubAccount(env, tokens, fetchImpl) {
  ensure(tokens.access_token, 502, 'GitHub returned no access token.', { code: 'exchange_failed' });
  const headers = { Authorization: `Bearer ${tokens.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'wao-platform', 'X-GitHub-Api-Version': '2022-11-28' };
  const [userResponse, emailResponse] = await Promise.all([
    providerFetch(fetchImpl, env, 'https://api.github.com/user', { headers }),
    providerFetch(fetchImpl, env, 'https://api.github.com/user/emails', { headers }),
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

  if (path === '/auth/sign-out') {
    ensure(request.method === 'POST', 405, 'Use POST.', { headers: { Allow: 'POST' } });
    await bodyOf(request, url, { max: 200 });
    const key = request.headers.get('Authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
    return json({ revoked: await revokeIdentityKey(db, key) });
  }

  if (path === '/auth/session') {
    ensure(request.method === 'POST', 405, 'Use POST.', { headers: { Allow: 'POST' } });
    const body = await bodyOf(request, url, { max: 1000 }); // same-origin and cross-site write checks
    const gone = { code: 'no_signin', headers: { 'Set-Cookie': clearCookie() } };
    const row = await loginRow(db, request);
    ensure(row && !row.state && Number(row.expires_at) > Date.now(), 401, 'No completed sign-in on this browser. Sign in with Google or GitHub again.', gone);
    const label = OAUTH_PROVIDERS[row.provider]?.label ?? 'OAuth';
    let entity, created = false;
    if (row.entity) {
      ensure(await claimRow(db, request, 'AND entity IS NOT NULL AND expires_at>' + Date.now()), 401, 'This sign-in was already used.', gone);
      entity = await db.prepare("SELECT * FROM net_entities WHERE id=? AND kind='human'").bind(row.entity).first();
    } else {
      // A new person picks a public name and domain before an identity exists.
      if (body?.join !== true) return json({ needsProfile: true, provider: row.provider, suggestedName: row.name || '' }, 200, { 'Cache-Control': 'no-store' });
      const claimed = await claimRow(db, request, 'AND entity IS NULL AND expires_at>' + Date.now());
      ensure(claimed?.subject && claimed.email_hash, 401, 'This sign-in was already used.', gone);
      const account = { provider: claimed.provider, subject: claimed.subject, emailHash: claimed.email_hash, name: claimed.name };
      const found = await findOAuthIdentity(db, account);
      ensure(!found.conflict, 409, `That email already belongs to a WAO identity made with ${OAUTH_PROVIDERS[found.conflict]?.label}. Sign in with ${OAUTH_PROVIDERS[found.conflict]?.label} instead.`, { code: `email_in_use_${found.conflict}`, headers: { 'Set-Cookie': clearCookie() } });
      entity = found.entity;
      if (!entity) {
        // New identities only in open/oauth modes; existing accounts can always sign in.
        ensure(['open', 'oauth'].includes(env.WAO_SIGNUP_MODE), 403, 'New identities are closed on this deployment.', { code: 'signup_closed', headers: { 'Set-Cookie': clearCookie() } });
        try {
          entity = await createOAuthIdentity(request, db, account, { name: body.name, domain: body.domain });
          created = true;
        } catch (error) {
          // A second tab may have created the identity for this account a moment earlier.
          const again = await findOAuthIdentity(db, account).catch(() => ({}));
          entity = again.entity;
          if (!entity && again.conflict) throw new Problem(409, `That email already belongs to a WAO identity made with ${OAUTH_PROVIDERS[again.conflict]?.label}. Sign in with ${OAUTH_PROVIDERS[again.conflict]?.label} instead.`, { code: `email_in_use_${again.conflict}`, headers: { 'Set-Cookie': clearCookie() } });
          if (!entity) {
            if (error instanceof Problem) error.headers = { ...error.headers, 'Set-Cookie': clearCookie() };
            throw error;
          }
        }
      }
    }
    ensure(entity, 404, 'Identity not found.', gone);
    const key = await issueIdentityKey(db, entity.id, `${label} sign-in`);
    // MCP OAuth (flag-gated): also issue a server-side human session cookie so
    // /authorize knows who is consenting, and return the browser to a pending
    // consent page when one exists. Fails closed if the migration is absent.
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    headers.append('Set-Cookie', clearCookie());
    let returnTo = null;
    if (mcpOAuthEnabled(env)) {
      try {
        headers.append('Set-Cookie', await issueHumanSession(db, entity.id));
        returnTo = await pendingReturnTo(db, request);
      } catch { /* MCP OAuth tables not migrated yet; sign-in itself still succeeds */ }
    }
    return json({ id: entity.id, key, name: entity.name, fingerprint: entity.key_hash ? entity.key_hash.slice(0, 16) : '', provider: row.provider, created, ...(returnTo ? { returnTo } : {}) }, 200, headers);
  }

  const match = path.match(/^\/auth\/([a-z]+)\/(start|callback)$/);
  ensure(match, 404, 'Unknown sign-in endpoint.');
  const [, provider, step] = match;
  ensure(request.method === 'GET', 405, 'Use GET.', { headers: { Allow: 'GET' } });
  if (!OAUTH_PROVIDERS[provider]) return failure('unknown_provider');
  if (!providers[provider]) return failure('provider_unavailable');
  const p = OAUTH_PROVIDERS[provider];

  if (step === 'start') {
    const ip = request.headers.get('CF-Connecting-IP')?.trim().toLowerCase() || 'local';
    if (!await spend(db, `net-oauth|${today()}|${ip}`, STARTS_PER_IP_PER_DAY)) return failure('limit');
    const handle = randomString();
    const state = randomString(), verifier = randomString(48), nonce = randomString();
    await db.batch([
      db.prepare('DELETE FROM net_oauth_logins WHERE expires_at<=?').bind(Date.now()),
      db.prepare('INSERT INTO net_oauth_logins(cookie_hash,provider,state,verifier,nonce,expires_at) VALUES(?,?,?,?,?,?)')
        .bind(await hash(handle), provider, state, verifier, nonce, Date.now() + LOGIN_TTL_MS),
    ]);
    const target = new URL(p.authorize);
    target.search = new URLSearchParams({
      client_id: p.clientId(env), redirect_uri: `${url.origin}/auth/${provider}/callback`, response_type: 'code',
      scope: p.scope, state, code_challenge: await pkceChallenge(verifier), code_challenge_method: 'S256',
      ...(provider === 'google' ? { nonce, prompt: 'select_account' } : { allow_signup: 'true' }),
    }).toString();
    return redirect(target.href, setCookie(handle, LOGIN_TTL_MS / 1000));
  }

  // Callback: the row is single use whatever happens next, claimed atomically.
  const row = await claimRow(db, request);
  if (!row || !row.state || Number(row.expires_at) <= Date.now()) return failure('expired');
  if (row.provider !== provider || !url.searchParams.get('state') || url.searchParams.get('state') !== row.state) return failure('state_mismatch');
  if (url.searchParams.get('error')) return failure('denied');
  const code = url.searchParams.get('code');
  if (!code) return failure('denied');
  let account, found;
  try {
    const tokens = await exchange(provider, env, url, code, row.verifier, fetchImpl);
    account = provider === 'google' ? await googleAccount(env, tokens, row) : await githubAccount(env, tokens, fetchImpl);
    account.emailHash = await emailHash(account.email);
    found = await findOAuthIdentity(db, account);
  } catch (error) {
    if (error instanceof Problem) return failure(error.status === 429 ? 'limit' : error.code === 'unverified_email' ? 'unverified_email' : 'failed');
    return failure('failed');
  }
  if (found.conflict) return failure(`email_in_use_${found.conflict}`);
  // Hand the verified sign-in to the page under a fresh cookie handle; POST /auth/session claims it once.
  // Only the account's subject, email hash and display name are kept, never the email or provider tokens.
  const handle = randomString();
  await db.prepare('INSERT INTO net_oauth_logins(cookie_hash,provider,state,verifier,nonce,name,entity,subject,email_hash,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .bind(await hash(handle), provider, '', '', '', clip(account.name, 50), found.entity?.id ?? null, account.subject, account.emailHash, Date.now() + LOGIN_TTL_MS).run();
  return redirect(`/?signin=oauth${RETURN_PATH}`, setCookie(handle, LOGIN_TTL_MS / 1000));
}
