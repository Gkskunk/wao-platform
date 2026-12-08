import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import worker from '../team/worker.mjs';
import { authApi } from '../team/oauth.mjs';
import { problemResponse } from '../team/http.mjs';

// Google and GitHub sign-in replace anonymous invite-code signup in production (WAO_SIGNUP_MODE = "oauth").
// Provider endpoints are faked; nothing here contacts Google, GitHub or Cloudflare.
const ORIGIN = 'https://wao.example';
const digest = s => createHash('sha256').update(s).digest('hex');
const day = () => new Date().toISOString().slice(0, 10);
const b64url = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const idToken = claims => `${b64url({ alg: 'RS256' })}.${b64url(claims)}.signature`;

async function setup(t, extra = {}) {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  const env = { TEAM_DB: db, AI: createFixtureAI(), WAO_SIGNUP_MODE: 'oauth',
    GOOGLE_CLIENT_ID: 'google-client', GOOGLE_CLIENT_SECRET: 'google-secret',
    GITHUB_CLIENT_ID: 'github-client', GITHUB_CLIENT_SECRET: 'github-secret', ...extra };
  // Fake provider: tests set `google` claims or `github` profile before each callback.
  const provider = { google: null, github: null, calls: [] };
  const fakeFetch = async (input, init = {}) => {
    const href = String(input);
    provider.calls.push({ href, body: init.body ? String(init.body) : '' });
    const reply = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
    if (href === 'https://oauth2.googleapis.com/token') return reply({ access_token: 'g-at', id_token: idToken(provider.google) });
    if (href === 'https://github.com/login/oauth/access_token') return reply({ access_token: 'gh-at', token_type: 'bearer' });
    if (href === 'https://api.github.com/user') return reply(provider.github.user);
    if (href === 'https://api.github.com/user/emails') return reply(provider.github.emails);
    return reply({ error: 'unexpected' }, 500);
  };
  let ip = 0;
  const request = (path, { method = 'GET', cookie, headers = {}, body } = {}) => new Request(ORIGIN + path, {
    method, headers: { 'CF-Connecting-IP': `198.51.100.${++ip % 250}`, ...(cookie ? { Cookie: cookie } : {}), ...headers }, ...(body === undefined ? {} : { body }),
  });
  // Same error handling as the worker's top-level fetch.
  const auth = async (path, options) => { const r = request(path, options); try { return await authApi(r, env, new URL(r.url), fakeFetch); } catch (error) { return problemResponse(error); } };
  const cookieOf = response => (response.headers.get('Set-Cookie') ?? '').split(';')[0];
  // Runs start -> callback -> session claim, as the browser would.
  async function signIn(name, { query = '', tamper } = {}) {
    const start = await auth(`/auth/${name}/start${query}`);
    assert.equal(start.status, 302);
    const target = new URL(start.headers.get('Location'));
    const params = Object.fromEntries(target.searchParams);
    if (name === 'google' && provider.google && !provider.google.nonce) provider.google = { ...provider.google, nonce: params.nonce };
    let state = params.state;
    if (tamper === 'state') state = 'forged-state';
    const callback = await auth(`/auth/${name}/callback?code=abc&state=${encodeURIComponent(state)}`, { cookie: cookieOf(start) });
    const location = callback.headers.get('Location');
    if (location !== '/?signin=oauth#/net') return { start, params, callback, location };
    const session = await auth('/auth/session', { method: 'POST', cookie: cookieOf(callback), headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin' }, body: '{}' });
    return { start, params, callback, location, session, sessionCookie: cookieOf(callback), data: await session.json() };
  }
  const net = async (path, { key, body } = {}) => {
    const r = await worker.fetch(new Request(ORIGIN + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', ...(key ? { Authorization: 'Bearer ' + key } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env);
    return { status: r.status, data: await r.json() };
  };
  const counter = (key, count) => db.sqlite.prepare('INSERT INTO workspace_usage(key,count) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count').run(key, count);
  const google = (sub, email, extraClaims = {}) => { provider.google = { iss: 'https://accounts.google.com', aud: 'google-client', exp: Math.floor(Date.now() / 1000) + 600, sub, email, email_verified: true, name: 'Greg Google', ...extraClaims }; };
  const github = (id, emails, login = 'octo') => { provider.github = { user: { id, login, name: null }, emails }; };
  return { env, db, auth, signIn, net, counter, google, github, provider, cookieOf };
}

test('providers endpoint reports configured providers and keeps anonymous signup closed in oauth mode', async t => {
  const { auth } = await setup(t, { GITHUB_CLIENT_SECRET: '' });
  const r = await auth('/auth/providers');
  assert.deepEqual(await r.json(), { google: true, github: false, directSignup: false });
});

test('start sets a host-only HttpOnly cookie and redirects with state, PKCE S256 and the exact callback URL', async t => {
  const { auth } = await setup(t);
  const r = await auth('/auth/google/start?name=Greg&domain=technical');
  assert.equal(r.status, 302);
  const cookie = r.headers.get('Set-Cookie');
  assert.match(cookie, /^__Host-wao-oauth=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=600; Secure; HttpOnly; SameSite=Lax$/);
  const target = new URL(r.headers.get('Location'));
  assert.equal(target.origin + target.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(target.searchParams.get('redirect_uri'), ORIGIN + '/auth/google/callback');
  assert.equal(target.searchParams.get('code_challenge_method'), 'S256');
  assert.match(target.searchParams.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/);
  assert.match(target.searchParams.get('state'), /^[A-Za-z0-9_-]{43}$/);
  assert.ok(target.searchParams.get('nonce'));
  assert.equal(target.searchParams.get('client_secret'), null);
  const gh = new URL((await auth('/auth/github/start')).headers.get('Location'));
  assert.equal(gh.origin + gh.pathname, 'https://github.com/login/oauth/authorize');
  assert.equal(gh.searchParams.get('scope'), 'read:user user:email');
});

test('Google sign-in creates one identity per verified account, issues a working key once, and reuses it on return', async t => {
  const { signIn, net, google, provider, auth } = await setup(t);
  google('g-123', 'greg@example.com');
  const first = await signIn('google', { query: '?name=Greg%20Kerr&domain=technical' });
  assert.equal(first.session.status, 200, JSON.stringify(first.data));
  assert.match(first.session.headers.get('Set-Cookie'), /^__Host-wao-oauth=; Path=\/; Max-Age=0/);
  assert.equal(first.data.created, true); assert.equal(first.data.name, 'Greg Kerr'); assert.match(first.data.key, /^[0-9a-f]{64}$/);
  const tokenCall = provider.calls.find(c => c.href === 'https://oauth2.googleapis.com/token');
  assert.match(tokenCall.body, /code_verifier=/); assert.match(tokenCall.body, /redirect_uri=https%3A%2F%2Fwao.example%2Fauth%2Fgoogle%2Fcallback/);
  const me = await net('/api/net/me', { key: first.data.key });
  assert.equal(me.status, 200); assert.equal(me.data.entity.id, first.data.id); assert.equal(me.data.entity.domain, 'technical'); assert.equal(me.data.entity.hct, 100);
  // The handoff is single use.
  const replay = await auth('/auth/session', { method: 'POST', cookie: first.sessionCookie, headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: '{}' });
  assert.equal(replay.status, 401);
  // Same Google account again: same identity, new key, both keys valid, no second joining grant.
  google('g-123', 'greg@example.com');
  const again = await signIn('google');
  assert.equal(again.data.id, first.data.id); assert.equal(again.data.created, false); assert.notEqual(again.data.key, first.data.key);
  assert.equal((await net('/api/net/me', { key: first.data.key })).status, 200);
  const after = await net('/api/net/me', { key: again.data.key });
  assert.equal(after.data.entity.hct, 100);
  // The OAuth key can register an agent (the Agent Hub flow).
  const agent = await net('/api/net/agents', { key: again.data.key, body: { name: 'Claude', template: 'auditor' } });
  assert.equal(agent.status, 201, JSON.stringify(agent.data));
});

test('a GitHub account with the same verified email links to the existing identity', async t => {
  const { signIn, google, github } = await setup(t);
  google('g-1', 'Greg@Example.com');
  const viaGoogle = await signIn('google');
  github(42, [{ email: 'other@example.com', verified: false, primary: true }, { email: 'greg@example.com', verified: true, primary: false }]);
  const viaGithub = await signIn('github');
  assert.equal(viaGithub.data.id, viaGoogle.data.id); assert.equal(viaGithub.data.created, false);
  github(77, [{ email: 'new@example.com', verified: true, primary: true }], 'newperson');
  const fresh = await signIn('github');
  assert.equal(fresh.data.created, true); assert.equal(fresh.data.name, 'newperson'); assert.notEqual(fresh.data.id, viaGoogle.data.id);
});

test('forged state, unverified email, wrong audience, stale nonce and denied consent create nothing', async t => {
  const { signIn, google, github, db, auth } = await setup(t);
  const humans = () => db.sqlite.prepare("SELECT COUNT(*) n FROM net_entities WHERE kind='human'").get().n;
  const before = humans();
  google('g-9', 'x@example.com');
  assert.equal((await signIn('google', { tamper: 'state' })).location, '/?signin_error=state_mismatch#/net');
  google('g-9', 'x@example.com', { email_verified: false });
  assert.equal((await signIn('google')).location, '/?signin_error=unverified_email#/net');
  google('g-9', 'x@example.com', { aud: 'someone-else' });
  assert.equal((await signIn('google')).location, '/?signin_error=failed#/net');
  google('g-9', 'x@example.com', { nonce: 'stale' });
  assert.equal((await signIn('google')).location, '/?signin_error=failed#/net');
  github(5, [{ email: 'x@example.com', verified: false, primary: true }]);
  assert.equal((await signIn('github')).location, '/?signin_error=unverified_email#/net');
  const start = await auth('/auth/google/start');
  const state = new URL(start.headers.get('Location')).searchParams.get('state');
  const denied = await auth(`/auth/google/callback?error=access_denied&state=${state}`, { cookie: start.headers.get('Set-Cookie').split(';')[0] });
  assert.equal(denied.headers.get('Location'), '/?signin_error=denied#/net');
  // No cookie at all (callback opened in another browser).
  assert.equal((await auth(`/auth/google/callback?code=abc&state=${state}`)).headers.get('Location'), '/?signin_error=expired#/net');
  assert.equal(humans(), before);
});

test('OAuth signups still obey the network-wide identity cap and HCT grant budget', async t => {
  const { signIn, google, counter } = await setup(t);
  counter(`net-id|${day()}`, 100);
  google('g-cap', 'cap@example.com');
  assert.equal((await signIn('google')).location, '/?signin_error=limit#/net');
  counter(`net-id|${day()}`, 0); counter(`net-grant|${day()}`, 100);
  google('g-cap', 'cap@example.com');
  assert.equal((await signIn('google')).location, '/?signin_error=limit#/net');
});

test('the session claim refuses cross-site requests', async t => {
  const { signIn, google, auth } = await setup(t);
  google('g-x', 'xs@example.com');
  const ok = await signIn('google');
  assert.equal(ok.session.status, 200);
  const evil = await auth('/auth/session', { method: 'POST', cookie: ok.sessionCookie, headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: '{}' });
  assert.equal(evil.status, 403);
});

test('unconfigured providers redirect back with provider_unavailable', async t => {
  const { auth } = await setup(t, { GITHUB_CLIENT_ID: '' });
  const r = await auth('/auth/github/start');
  assert.equal(r.headers.get('Location'), '/?signin_error=provider_unavailable#/net');
});

test('oauth mode refuses anonymous API signup but keeps a valid invite code as an admin fallback', async t => {
  const INVITE = 'admin-fallback-invite';
  const closed = await setup(t);
  const anonymous = await closed.net('/api/net/identity', { body: { name: 'Anonymous minter' } });
  assert.equal(anonymous.status, 403); assert.equal(anonymous.data.error.code, 'oauth_required');
  const withInvite = await closed.net('/api/net/identity', { body: { name: 'Invite without hashes', invite: INVITE } });
  assert.equal(withInvite.data.error.code, 'oauth_required');
  const fallback = await setup(t, { WAO_INVITE_CODE_HASHES: digest(INVITE) });
  assert.equal((await fallback.net('/api/net/identity', { body: { name: 'No invite' } })).data.error.code, 'oauth_required');
  assert.equal((await fallback.net('/api/net/identity', { body: { name: 'Bad invite', invite: 'guess' } })).data.error.code, 'invite_invalid');
  assert.equal((await fallback.net('/api/net/identity', { body: { name: 'Headless admin', invite: INVITE } })).status, 201);
});

test('auth routes carry the platform security headers', async t => {
  const { env } = await setup(t);
  const r = await worker.fetch(new Request(ORIGIN + '/auth/google/start'), env);
  assert.equal(r.status, 302);
  assert.match(r.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('Referrer-Policy'), 'no-referrer');
});
