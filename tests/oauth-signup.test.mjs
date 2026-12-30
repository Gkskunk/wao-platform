import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import worker from '../team/worker.mjs';
import { authApi } from '../team/oauth.mjs';
import { problemResponse } from '../team/http.mjs';

// Google/GitHub sign-in alongside open signup (production WAO_SIGNUP_MODE = "open", no invite codes ever).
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
  const provider = { google: null, github: null, calls: [], hang: false };
  const fakeFetch = async (input, init = {}) => {
    const href = String(input);
    provider.calls.push({ href, body: init.body ? String(init.body) : '' });
    // A stalled provider: settle only when the caller's timeout aborts. Node's
    // AbortSignal.timeout timer is unref'd, so hold the event loop open with a
    // ref'd timer until the abort, or node:test cancels the test as "still pending".
    if (provider.hang) return new Promise((_, reject) => {
      const hold = setTimeout(() => { provider.neverAborted = true; reject(new Error('stalled provider was never aborted')); }, 5000);
      init.signal?.addEventListener('abort', () => { clearTimeout(hold); reject(init.signal.reason); }, { once: true });
    });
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
  const sessionPost = (cookie, body = {}, origin = ORIGIN) => auth('/auth/session', { method: 'POST', cookie, headers: { 'Content-Type': 'application/json', Origin: origin, 'Sec-Fetch-Site': 'same-origin' }, body: JSON.stringify(body) });
  // Runs start -> callback -> session claim (-> join with a profile for a new person), as the browser would.
  async function signIn(name, { profile = {}, tamper } = {}) {
    const start = await auth(`/auth/${name}/start`);
    assert.equal(start.status, 302);
    const target = new URL(start.headers.get('Location'));
    const params = Object.fromEntries(target.searchParams);
    if (name === 'google' && provider.google && !provider.google.nonce) provider.google = { ...provider.google, nonce: params.nonce };
    let state = params.state;
    if (tamper === 'state') state = 'forged-state';
    const callback = await auth(`/auth/${name}/callback?code=abc&state=${encodeURIComponent(state)}`, { cookie: cookieOf(start) });
    const location = callback.headers.get('Location');
    if (location !== '/?signin=oauth#/net') return { start, params, callback, location };
    const sessionCookie = cookieOf(callback);
    let session = await sessionPost(sessionCookie);
    let data = await session.json();
    const first = data;
    if (data.needsProfile && profile) { session = await sessionPost(sessionCookie, { join: true, ...profile }); data = await session.json(); }
    return { start, params, callback, location, session, sessionCookie, first, data };
  }
  const net = async (path, { key, body, headers = {} } = {}) => {
    const r = await worker.fetch(new Request(ORIGIN + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env);
    return { status: r.status, data: await r.json() };
  };
  const counter = (key, count) => db.sqlite.prepare('INSERT INTO workspace_usage(key,count) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count').run(key, count);
  const google = (sub, email, extraClaims = {}) => { provider.google = { iss: 'https://accounts.google.com', aud: 'google-client', exp: Math.floor(Date.now() / 1000) + 600, sub, email, email_verified: true, name: 'Greg Google', ...extraClaims }; };
  const github = (id, emails, login = 'octo') => { provider.github = { user: { id, login, name: null }, emails }; };
  const humans = () => db.sqlite.prepare("SELECT COUNT(*) n FROM net_entities WHERE kind='human'").get().n;
  return { env, db, auth, signIn, sessionPost, net, counter, google, github, provider, cookieOf, humans };
}

test('providers endpoint reports configured providers and keeps anonymous signup closed in oauth mode', async t => {
  const { auth } = await setup(t, { GITHUB_CLIENT_SECRET: '' });
  const r = await auth('/auth/providers');
  assert.deepEqual(await r.json(), { google: true, github: false, directSignup: false });
});

test('start sets a host-only HttpOnly cookie and redirects with state, PKCE S256 and the exact callback URL', async t => {
  const { auth } = await setup(t);
  const r = await auth('/auth/google/start');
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
  const { signIn, net, google, provider, sessionPost } = await setup(t);
  google('g-123', 'greg@example.com');
  const first = await signIn('google', { profile: { name: 'Greg Kerr', domain: 'technical' } });
  assert.deepEqual(first.first, { needsProfile: true, provider: 'google', suggestedName: 'Greg Google' });
  assert.equal(first.session.status, 200, JSON.stringify(first.data));
  assert.match(first.session.headers.get('Set-Cookie'), /^__Host-wao-oauth=; Path=\/; Max-Age=0/);
  assert.equal(first.data.created, true); assert.equal(first.data.name, 'Greg Kerr'); assert.match(first.data.key, /^[0-9a-f]{64}$/);
  const tokenCall = provider.calls.find(c => c.href === 'https://oauth2.googleapis.com/token');
  assert.match(tokenCall.body, /code_verifier=/); assert.match(tokenCall.body, /redirect_uri=https%3A%2F%2Fwao.example%2Fauth%2Fgoogle%2Fcallback/);
  const me = await net('/api/net/me', { key: first.data.key });
  assert.equal(me.status, 200); assert.equal(me.data.entity.id, first.data.id); assert.equal(me.data.entity.domain, 'technical'); assert.equal(me.data.entity.hct, 100);
  // The handoff is single use.
  assert.equal((await sessionPost(first.sessionCookie)).status, 401);
  assert.equal((await sessionPost(first.sessionCookie, { join: true, name: 'Replay' })).status, 401);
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

test('a second provider account with the same verified email is refused, never linked silently', async t => {
  const { signIn, google, github, humans } = await setup(t);
  google('g-1', 'Greg@Example.com');
  const viaGoogle = await signIn('google');
  assert.equal(viaGoogle.data.created, true);
  const before = humans();
  github(42, [{ email: 'other@example.com', verified: false, primary: true }, { email: 'greg@example.com', verified: true, primary: false }]);
  assert.equal((await signIn('github')).location, '/?signin_error=email_in_use_google#/net');
  assert.equal(humans(), before);
  github(77, [{ email: 'new@example.com', verified: true, primary: true }], 'newperson');
  const fresh = await signIn('github');
  assert.equal(fresh.data.created, true); assert.equal(fresh.data.name, 'newperson'); assert.notEqual(fresh.data.id, viaGoogle.data.id);
  // The GitHub-made identity's email is now taken for Google too.
  google('g-other', 'new@example.com');
  assert.equal((await signIn('google')).location, '/?signin_error=email_in_use_github#/net');
});

test('nothing is created until the new person joins; the profile step is single use', async t => {
  const { signIn, sessionPost, google, humans, net } = await setup(t);
  const before = humans();
  google('g-new', 'new@example.com');
  const pending = await signIn('google', { profile: false });
  assert.equal(pending.data.needsProfile, true); assert.equal(humans(), before);
  // Asking again without joining does not consume it.
  assert.equal((await (await sessionPost(pending.sessionCookie)).json()).needsProfile, true);
  const [a, b] = await Promise.all([
    sessionPost(pending.sessionCookie, { join: true, name: 'Tab one', domain: 'creative' }),
    sessionPost(pending.sessionCookie, { join: true, name: 'Tab two' }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 401]);
  assert.equal(humans(), before + 1);
  const winner = await (a.status === 200 ? a : b).json();
  assert.equal((await net('/api/net/me', { key: winner.key })).status, 200);
});

test('a completed sign-in for a known account can be claimed only once, even concurrently', async t => {
  const { signIn, sessionPost, google, auth, cookieOf } = await setup(t);
  google('g-c', 'c@example.com');
  await signIn('google');
  const start = await auth('/auth/google/start');
  const params = Object.fromEntries(new URL(start.headers.get('Location')).searchParams);
  google('g-c', 'c@example.com', { nonce: params.nonce });
  const callback = await auth(`/auth/google/callback?code=abc&state=${params.state}`, { cookie: cookieOf(start) });
  assert.equal(callback.headers.get('Location'), '/?signin=oauth#/net');
  const results = await Promise.all([sessionPost(cookieOf(callback)), sessionPost(cookieOf(callback))]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 401]);
  // The provider callback itself is single use too.
  const replay = await auth(`/auth/google/callback?code=abc&state=${params.state}`, { cookie: cookieOf(start) });
  assert.equal(replay.headers.get('Location'), '/?signin_error=expired#/net');
});

test('a login started for one provider cannot finish at another provider\'s callback', async t => {
  const { auth, cookieOf } = await setup(t);
  const start = await auth('/auth/google/start');
  const state = new URL(start.headers.get('Location')).searchParams.get('state');
  const r = await auth(`/auth/github/callback?code=abc&state=${state}`, { cookie: cookieOf(start) });
  assert.equal(r.headers.get('Location'), '/?signin_error=state_mismatch#/net');
});

test('Google ID tokens with a wrong issuer or past expiry are refused', async t => {
  const { signIn, google, humans } = await setup(t);
  const before = humans();
  google('g-t', 't@example.com', { iss: 'https://evil.example' });
  assert.equal((await signIn('google')).location, '/?signin_error=failed#/net');
  google('g-t', 't@example.com', { exp: Math.floor(Date.now() / 1000) - 5 });
  assert.equal((await signIn('google')).location, '/?signin_error=failed#/net');
  assert.equal(humans(), before);
});

test('an OAuth-issued key works on authenticated safety paths (dry-run) and sign-out revokes only that key', async t => {
  const { signIn, google, net, auth } = await setup(t);
  google('g-k', 'k@example.com');
  const one = await signIn('google');
  google('g-k', 'k@example.com');
  const two = await signIn('google');
  const dry = await net('/api/net/agents', { key: one.data.key, body: { name: 'Claude', template: 'auditor' }, headers: { 'X-WAO-Dry-Run': 'true' } });
  assert.equal(dry.status, 200, JSON.stringify(dry.data)); assert.equal(dry.data.dryRun, true);
  assert.equal((await net('/api/net/agents', { key: 'f'.repeat(64), body: { name: 'Claude', template: 'auditor' }, headers: { 'X-WAO-Dry-Run': 'true' } })).status, 401);
  const out = await auth('/auth/sign-out', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Authorization: 'Bearer ' + one.data.key }, body: '{}' });
  assert.deepEqual(await out.json(), { revoked: true });
  assert.equal((await net('/api/net/me', { key: one.data.key })).status, 401);
  assert.equal((await net('/api/net/me', { key: two.data.key })).status, 200);
  const crossSite = await auth('/auth/sign-out', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example', Authorization: 'Bearer ' + two.data.key }, body: '{}' });
  assert.equal(crossSite.status, 403);
  assert.equal((await net('/api/net/me', { key: two.data.key })).status, 200);
});

test('forged state, unverified email, wrong audience, stale nonce and denied consent create nothing', async t => {
  const { signIn, google, github, auth, humans } = await setup(t);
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
  const capped = await signIn('google');
  assert.equal(capped.session.status, 429); assert.match(capped.session.headers.get('Set-Cookie'), /Max-Age=0/);
  counter(`net-id|${day()}`, 0); counter(`net-grant|${day()}`, 100);
  google('g-cap', 'cap@example.com');
  assert.equal((await signIn('google')).session.status, 429);
});

test('the session claim refuses cross-site requests without using up the sign-in', async t => {
  const { google, auth, cookieOf, sessionPost } = await setup(t);
  google('g-x', 'xs@example.com');
  const start = await auth('/auth/google/start');
  const params = Object.fromEntries(new URL(start.headers.get('Location')).searchParams);
  google('g-x', 'xs@example.com', { nonce: params.nonce });
  const callback = await auth(`/auth/google/callback?code=abc&state=${params.state}`, { cookie: cookieOf(start) });
  const evil = await auth('/auth/session', { method: 'POST', cookie: cookieOf(callback), headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify({ join: true, name: 'Evil' }) });
  assert.equal(evil.status, 403);
  assert.equal((await sessionPost(cookieOf(callback), { join: true, name: 'Real' })).status, 200);
});

test('unconfigured providers redirect back with provider_unavailable', async t => {
  const { auth } = await setup(t, { GITHUB_CLIENT_ID: '' });
  const r = await auth('/auth/github/start');
  assert.equal(r.headers.get('Location'), '/?signin_error=provider_unavailable#/net');
});

test('oauth mode refuses anonymous API signup with no invite-code fallback; open mode stays open', async t => {
  const INVITE = 'admin-fallback-invite';
  const closed = await setup(t, { WAO_INVITE_CODE_HASHES: digest(INVITE) });
  const anonymous = await closed.net('/api/net/identity', { body: { name: 'Anonymous minter' } });
  assert.equal(anonymous.status, 403); assert.equal(anonymous.data.error.code, 'oauth_required');
  const withInvite = await closed.net('/api/net/identity', { body: { name: 'Invite holder', invite: INVITE } });
  assert.equal(withInvite.status, 403); assert.equal(withInvite.data.error.code, 'oauth_required');
  const open = await setup(t, { WAO_SIGNUP_MODE: 'open' });
  assert.equal((await open.net('/api/net/identity', { body: { name: 'Open signup' } })).status, 201);
  assert.equal((await open.net('/api/net/identity', { body: { name: 'Open agent', kind: 'agent' } })).status, 201);
});

test('auth routes carry the platform security headers', async t => {
  const { env } = await setup(t);
  const r = await worker.fetch(new Request(ORIGIN + '/auth/google/start'), env);
  assert.equal(r.status, 302);
  assert.match(r.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('Referrer-Policy'), 'no-referrer');
});

test('identity revoke kills issued browser keys; issued keys work on public MCP', async t => {
  const { signIn, google, net } = await setup(t);
  google('g-r', 'r@example.com');
  const one = await signIn('google');
  const mcp = await net('/mcp', { key: one.data.key, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_my_status', arguments: {} } } });
  assert.equal(mcp.status, 200, JSON.stringify(mcp.data));
  assert.match(JSON.stringify(mcp.data), new RegExp(one.data.id));
  assert.equal((await net('/api/net/identity/revoke', { key: one.data.key, body: {} })).status, 200);
  assert.equal((await net('/api/net/me', { key: one.data.key })).status, 401);
  const mcpAfter = await net('/mcp', { key: one.data.key, body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_my_status', arguments: {} } } });
  assert.match(JSON.stringify(mcpAfter.data), /unauthorized|Identity not found/i);
  // A fresh sign-in is the way back in and issues a working key.
  google('g-r', 'r@example.com');
  const two = await signIn('google');
  assert.equal((await net('/api/net/me', { key: two.data.key })).status, 200);
});

test('a stalled provider token endpoint fails the callback instead of hanging it', async t => {
  const { auth, provider, cookieOf } = await setup(t, { WAO_OAUTH_FETCH_TIMEOUT_MS: '20' });
  provider.hang = true;
  const start = await auth('/auth/google/start');
  const state = new URL(start.headers.get('Location')).searchParams.get('state');
  const began = Date.now();
  const callback = await auth(`/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`, { cookie: cookieOf(start) });
  // The provider timeout (20 ms here) must end the call, not the test's 5 s safety timer.
  assert.notEqual(provider.neverAborted, true, 'the provider fetch was never aborted by its timeout');
  assert.ok(Date.now() - began < 2000, 'callback took too long');
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.get('Location'), '/?signin_error=failed#/net');
});
