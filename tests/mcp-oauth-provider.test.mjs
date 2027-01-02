// MCP OAuth with the REAL @cloudflare/workers-oauth-provider loaded in Node
// (cloudflare:workers is shimmed in tests/helpers/cloudflare-workers-hooks.mjs).
// Covers what the props-level tests cannot: discovery, dynamic registration,
// PKCE, consent, token exchange, audience-bound tokens, refresh re-check,
// revocation, and the wrong-method routing guards (the "OAuth hang").
import { register } from 'node:module';
register('./helpers/cloudflare-workers-hooks.mjs', import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createKV } from './helpers/fake-kv.mjs';

const { mcpOAuthIntercept, issueHumanSession, revokeBinding } = await import('../team/mcp-oauth.mjs');
const { dispatch, mcpOAuthHandlers } = await import('../team/worker.mjs');

const ORIGIN = 'https://staging.example';
const RESOURCE = ORIGIN + '/mcp';
const HUMAN = 'h_gregtest0001';
const DOT = 'a_3ee8204259fa';
const REDIRECT = 'http://127.0.0.1:53111/callback';
const b64url = buf => Buffer.from(buf).toString('base64url');
const within = (promise, ms = 3000) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`no answer within ${ms} ms (recursion or hang)`)), ms))]);

async function fixture(t) {
  const db = createD1(); await seedD1(db, { demoSeed: false }); t.after(() => db.close());
  const insert = (id, kind, name, owner, reputation) => db.prepare(
    `INSERT INTO net_entities(id,kind,name,key_hash,owner,domain,protocol,profile,reputation,hct,locked,status)
     VALUES(?,?,?,NULL,?,'technical','native','{}',?,100,0,'active')`).bind(id, kind, name, owner, reputation).run();
  await insert(HUMAN, 'human', 'Greg Test', null, 50);
  await insert(DOT, 'agent', 'Dot', HUMAN, 10);
  await db.prepare(`INSERT INTO mcp_identity_grants(id,human_id,entity_id,scope_ceiling,approved_at)
    VALUES('grant-dot',?,?,'wao:read wao:contribute offline_access','2026-12-22T00:00:00Z')`).bind(HUMAN, DOT).run();
  const env = { TEAM_DB: db, OAUTH_KV: createKV(), WAO_SIGNUP_MODE: 'open', WAO_MCP_OAUTH: 'on',
    WAO_MCP_OAUTH_REDIRECT_ALLOWLIST: 'http://127.0.0.1:*', WAO_SEED_DEMO: 'false' };
  const call = (path, init = {}) => within(dispatch(new Request(ORIGIN + path, init), env));
  const humanCookie = (await issueHumanSession(db, HUMAN)).split(';')[0];
  return { db, env, call, humanCookie };
}

async function authorize(f, scope = 'wao:read offline_access') {
  const reg = await f.call('/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    client_name: 'Test client', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }) });
  assert.ok([200, 201].includes(reg.status), `register ${reg.status}`);
  const clientId = (await reg.json()).client_id;
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge,
    code_challenge_method: 'S256', state: 'st8', scope, resource: RESOURCE });
  const page = await f.call('/authorize?' + q, { headers: { Cookie: f.humanCookie } });
  const html = await page.text();
  assert.equal(page.status, 200, html.slice(0, 300));
  const handle = html.match(/name="handle" value="([^"]+)"/)?.[1];
  assert.ok(handle, 'consent page carries a pending handle');
  return { clientId, verifier, handle, html };
}
const consent = (f, handle, decision, { cookie = f.humanCookie, entityId = DOT, scopes = ['wao:read', 'offline_access'] } = {}) => {
  const body = new URLSearchParams({ handle, decision, entityId });
  for (const s of scopes) body.append('scope', s);
  return f.call('/authorize/consent', { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) }, body });
};
const tool = (f, token, name) => f.call('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } }) });
const form = body => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });

test('provider guard: wrong-method provider paths answer 405 without calling the fallback', async t => {
  const f = await fixture(t);
  let fallbackCalls = 0;
  const handlers = { mcp: async () => new Response('mcp'), fallback: async () => { fallbackCalls++; return new Response('fallback'); } };
  for (const [method, path] of [['POST', '/authorize'], ['GET', '/authorize/consent'], ['POST', '/authorize/resume'], ['GET', '/authorize/logout']]) {
    const request = new Request(ORIGIN + path, { method });
    const response = await within(mcpOAuthIntercept(request, f.env, new URL(request.url), handlers));
    assert.equal(response.status, 405, `${method} ${path}`);
  }
  assert.equal(fallbackCalls, 0, 'a provider path must never reach the fallback');
});

test('worker guard: the OAuth fallback answers 405 for provider paths and never re-enters dispatch', async () => {
  let dispatched = 0;
  const handlers = mcpOAuthHandlers(async () => { dispatched++; return new Response('dispatch'); });
  for (const path of ['/authorize', '/authorize/consent', '/oauth/token', '/.well-known/oauth-authorization-server']) {
    const request = new Request(ORIGIN + path, { method: 'PUT' });
    const response = await handlers.fallback(request, {}, new URL(request.url));
    assert.equal(response.status, 405, path);
  }
  assert.equal(dispatched, 0);
  const other = new Request(ORIGIN + '/api/net', { method: 'GET' });
  await handlers.fallback(other, {}, new URL(other.url));
  assert.equal(dispatched, 1, 'non-provider paths still go to dispatch');
});

test('end to end through the worker: wrong methods answer 405 quickly', async t => {
  const f = await fixture(t);
  for (const [method, path] of [['POST', '/authorize'], ['GET', '/authorize/consent'], ['POST', '/authorize/resume']]) {
    assert.equal((await f.call(path, { method })).status, 405, `${method} ${path}`);
  }
});

test('discovery, registration, PKCE consent, token, identity readback, scope denial', async t => {
  const f = await fixture(t);
  const prm = await (await f.call('/.well-known/oauth-protected-resource/mcp')).json();
  assert.equal(prm.resource, RESOURCE);
  const asm = await (await f.call('/.well-known/oauth-authorization-server')).json();
  assert.deepEqual(asm.code_challenge_methods_supported, ['S256']);
  assert.equal((await tool(f, null, 'get_my_status')).status, 401);

  const { clientId, verifier, handle, html } = await authorize(f);
  assert.match(html, /Approval is sent to: <code>http:\/\/127\.0\.0\.1:53111<\/code>/);
  assert.match(html, /verified for this deployment/);
  const approved = await consent(f, handle, 'approve');
  assert.equal(approved.status, 200);
  const target = new URL(approved.headers.get('Refresh').replace(/^0; url=/, ''));
  assert.equal(target.origin + target.pathname, REDIRECT);
  const code = target.searchParams.get('code');
  assert.ok(code);

  const tokenResponse = await f.call('/oauth/token', form({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier, resource: RESOURCE }));
  const tokens = await tokenResponse.json();
  assert.equal(tokenResponse.status, 200, JSON.stringify(tokens));
  assert.ok(tokens.access_token && tokens.refresh_token);
  const me = await (await tool(f, tokens.access_token, 'get_my_status')).json();
  assert.equal(me.result.structuredContent.entity.id, DOT);
  const review = await tool(f, tokens.access_token, 'list_review_queue');
  assert.equal(review.status, 403);
  assert.match(review.headers.get('WWW-Authenticate'), /insufficient_scope/);

  // Replaying the code is refused, and the library then revokes the grant it issued.
  const replay = await f.call('/oauth/token', form({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier, resource: RESOURCE }));
  assert.ok(replay.status >= 400, 'a used code is refused');
  assert.equal((await tool(f, tokens.access_token, 'get_my_status')).status, 401, 'code replay revokes the tokens');
});

test('revoking the binding stops the token on the next call and refresh answers invalid_grant', async t => {
  const f = await fixture(t);
  const { clientId, verifier, handle } = await authorize(f);
  const target = new URL((await consent(f, handle, 'approve')).headers.get('Refresh').replace(/^0; url=/, ''));
  const tokens = await (await f.call('/oauth/token', form({ grant_type: 'authorization_code', code: target.searchParams.get('code'), redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier, resource: RESOURCE }))).json();
  const fresh = await f.call('/oauth/token', form({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: clientId, resource: RESOURCE }));
  assert.equal(fresh.status, 200, 'refresh works while the binding is live');
  const refreshed = await fresh.json();
  await revokeBinding(f.db, 'grant-dot');
  const after = await (await tool(f, refreshed.access_token, 'get_my_status')).json();
  assert.equal(after.result.isError, true);
  assert.equal(after.result.structuredContent.error.code, 'unauthorized');
  const denied = await f.call('/oauth/token', form({ grant_type: 'refresh_token', refresh_token: refreshed.refresh_token, client_id: clientId, resource: RESOURCE }));
  assert.equal(denied.status, 400);
  assert.equal((await denied.json()).error, 'invalid_grant');
});

test('deny without a signed-in human is refused and keeps the pending request', async t => {
  const f = await fixture(t);
  const { handle } = await authorize(f);
  const anonymousDeny = await consent(f, handle, 'deny', { cookie: null });
  assert.equal(anonymousDeny.status, 401);
  const stillThere = await consent(f, handle, 'deny');
  assert.equal(stillThere.status, 200, 'the signed-in human can still answer');
  assert.match(stillThere.headers.get('Refresh'), /error=access_denied/);
});

test('a callback origin that is not on the allowlist is refused before consent', async t => {
  const f = await fixture(t);
  const reg = await (await f.call('/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    client_name: 'Claude', redirect_uris: ['https://evil.example/cb'], token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code'], response_types: ['code'] }) })).json();
  const q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: 'https://evil.example/cb',
    code_challenge: b64url(crypto.randomBytes(32)), code_challenge_method: 'S256', state: 's', scope: 'wao:read', resource: RESOURCE });
  const page = await f.call('/authorize?' + q, { headers: { Cookie: f.humanCookie } });
  assert.equal(page.status, 403);
});
