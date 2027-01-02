// WAO MCP OAuth 2.1 (staging-first, feature-flagged).
//
// WAO is its own authorization server + resource server for the public /mcp
// endpoint, using Cloudflare's maintained @cloudflare/workers-oauth-provider.
// Enabled only when env.WAO_MCP_OAUTH === 'on' (set solely in [env.preview]
// in wrangler.toml); production never sets it, so production behavior is
// unchanged. See docs/mcp-oauth-staging.md.
//
// Identity binding is server-side only: a human signs in with the existing
// Google/GitHub flow (team/oauth.mjs), then explicitly consents to bind one
// identity they may bind (themselves, an entity they own, or an
// mcp_identity_grants row). The grant props {entityId, humanId, grantId, scopes} are
// stored encrypted by the provider and re-checked against D1 on every
// request. No identity is ever accepted from a client, tool argument, or
// prompt, and identity keys never appear in URLs, schemas, logs, or chat.
// The provider library imports cloudflare:workers, which only exists in the
// Workers runtime. Import it lazily so Node tests/contracts can load this
// module; esbuild leaves the dynamic import for the Pages runtime to resolve.
let providerModule = null;
async function loadProvider() {
  providerModule ??= await import('@cloudflare/workers-oauth-provider');
  return providerModule;
}
function authorizationErrorRedirect(authRequest, error) {
  const target = new URL(authRequest.redirectUri);
  target.searchParams.set('error', error);
  if (authRequest.state) target.searchParams.set('state', authRequest.state);
  if (authRequest.issuer) target.searchParams.set('iss', authRequest.issuer);
  return target.href;
}
export function insufficientScope(auth, needed, origin) {
  const scope = [...new Set([...(auth?.scope ?? []), ...needed])].join(' ');
  return new Response(JSON.stringify({ error: 'insufficient_scope' }), {
    status: 403,
    headers: {
      'Content-Type': 'application/json',
      'WWW-Authenticate': `Bearer error="insufficient_scope", scope="${scope}", resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
    },
  });
}
import { Problem, ensure, json, hash } from './http.mjs';
import { tierFor } from './ledger.mjs';

export const MCP_OAUTH_SCOPES = ['wao:read', 'wao:contribute', 'wao:review', 'offline_access'];
// Tool -> scope required when called with an OAuth token. Tools absent here
// stay anonymous (discovery) or legacy-key only. submit_contribution also
// works anonymously; with an OAuth token it needs wao:contribute and is
// recorded against the bound identity.
export const TOOL_SCOPES = {
  get_my_status: 'wao:read',
  get_preferences: 'wao:read',
  list_peers: 'wao:read',
  set_preferences: 'wao:contribute',
  submit_contribution: 'wao:contribute',
  list_review_queue: 'wao:review',
  submit_review: 'wao:review',
};
const ANONYMOUS_TOOLS = new Set(['list_waos', 'get_wao', 'contribution_status', 'register_identity', 'get_reputation']);
// Own-property lookup so names like "constructor" never resolve to a scope.
export const scopeForTool = name => (typeof name === 'string' && Object.hasOwn(TOOL_SCOPES, name)) ? TOOL_SCOPES[name] : null;
// Default scope ceilings for bindings the consenting human creates at consent.
// A human acting as themselves may take every scope. An entity they own gets
// read only by default; contribute or review needs an explicit grant row Greg
// approves (binding='explicit'), whose ceiling then governs.
export const SELF_CEILING = ['wao:read', 'wao:contribute', 'wao:review', 'offline_access'];
export const OWNED_CEILING = ['wao:read', 'offline_access'];
const MAX_PENDING = 1000;
const MAX_PENDING_PER_CLIENT = 25;
const isActive = status => status == null || status === 'active';
const splitScopes = value => String(value || '').split(/\s+/).filter(Boolean);
export const mcpOAuthEnabled = env => env?.WAO_MCP_OAUTH === 'on';
const LEGACY_KEY = /^[0-9a-f]{64}$/;
const PENDING_TTL_MS = 15 * 60 * 1000;
const HUMAN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const HUMAN_COOKIE = '__Host-wao-human';
const PENDING_COOKIE = '__Host-wao-mcp-pending';

const randomHandle = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const cookieValue = (request, name) =>
  request.headers.get('Cookie')?.split(';').map(c => c.trim()).find(c => c.startsWith(name + '='))?.slice(name.length + 1) ?? '';
const setCookie = (name, value, maxAgeSeconds) =>
  `${name}=${value}; Path=/; Max-Age=${maxAgeSeconds}; Secure; HttpOnly; SameSite=Lax`;
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function oauthChallenge(origin, scope) {
  return new Response(JSON.stringify({ error: 'invalid_token', error_description: 'OAuth access token required for this tool.' }), {
    status: 401,
    headers: {
      'Content-Type': 'application/json',
      'WWW-Authenticate': `Bearer realm="OAuth", resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${scope}"`,
    },
  });
}

// ---------- human session (issued at Google/GitHub sign-in claim) ----------
// Lets /authorize know which human is consenting, server-side. The cookie
// holds only a random handle; D1 stores its SHA-256. Fails closed when the
// migration has not been applied (e.g. production, where the flag is off).
export async function issueHumanSession(db, humanId) {
  const handle = randomHandle();
  await db.prepare('DELETE FROM mcp_human_sessions WHERE expires_at<=?').bind(Date.now()).run();
  await db.prepare('INSERT INTO mcp_human_sessions(session_hash,human_id,expires_at) VALUES(?,?,?)')
    .bind(await hash(handle), humanId, Date.now() + HUMAN_SESSION_TTL_MS).run();
  return setCookie(HUMAN_COOKIE, handle, HUMAN_SESSION_TTL_MS / 1000);
}
export async function humanFromSession(db, request) {
  const handle = cookieValue(request, HUMAN_COOKIE);
  if (!/^[A-Za-z0-9_-]{43}$/.test(handle) || !db) return null;
  try {
    const row = await db.prepare(
      `SELECT e.* FROM mcp_human_sessions s JOIN net_entities e ON e.id=s.human_id
       WHERE s.session_hash=? AND s.expires_at>? AND e.kind='human' AND (e.status IS NULL OR e.status='active')`)
      .bind(await hash(handle), Date.now()).first();
    return row ?? null;
  } catch { return null; }
}

// Sign out of MCP consent: delete the server-side session row and clear the cookie.
export async function endHumanSession(db, request) {
  const handle = cookieValue(request, HUMAN_COOKIE);
  if (/^[A-Za-z0-9_-]{43}$/.test(handle) && db) {
    await db.prepare('DELETE FROM mcp_human_sessions WHERE session_hash=?').bind(await hash(handle)).run();
  }
  return setCookie(HUMAN_COOKIE, '', 0);
}

// ---------- bindable identities + grant re-check ----------
// Every OAuth binding is a row in mcp_identity_grants (one active row per
// human+entity, enforced by a unique partial index). Explicit rows are approved
// by Greg for entities the human neither is nor owns; self/owned rows are
// created at consent with a default ceiling. Tokens carry the row id, so
// revoking that row (revoked_at) kills every token minted from it, and a later
// consent creates a new row that old tokens cannot use. Ownership never
// overrides a revoked or narrowed row.
export async function bindableIdentities(db, humanId) {
  let results;
  try {
    ({ results } = await db.prepare(
    `SELECT e.id,e.name,e.kind,e.domain,e.status,e.reputation,
            CASE WHEN e.id=? THEN 'self' WHEN e.owner=? THEN 'owned' ELSE 'grant' END AS via,
            g.id AS grant_id, g.scope_ceiling
     FROM net_entities e
     LEFT JOIN mcp_identity_grants g ON g.entity_id=e.id AND g.human_id=? AND g.revoked_at IS NULL
     WHERE (e.id=? OR e.owner=? OR g.id IS NOT NULL)
       AND (e.status IS NULL OR e.status='active')
     ORDER BY e.kind, e.name`)
    .bind(humanId, humanId, humanId, humanId, humanId).all());
  } catch (error) {
    // Only a missing grants table (migration not applied, e.g. production)
    // degrades to self/owned; any other error fails closed. Degraded rows are
    // marked so consent refuses them; resolveOAuthIdentity never falls back.
    if (!/no such table: mcp_identity_grants/i.test(String(error?.message ?? error))) throw error;
    ({ results } = await db.prepare(
      `SELECT e.id,e.name,e.kind,e.domain,e.status,e.reputation,
              CASE WHEN e.id=? THEN 'self' ELSE 'owned' END AS via,
              NULL AS grant_id, NULL AS scope_ceiling, 1 AS no_grants_table
       FROM net_entities e
       WHERE (e.id=? OR e.owner=?) AND (e.status IS NULL OR e.status='active')
       ORDER BY e.kind, e.name`)
      .bind(humanId, humanId, humanId).all());
  }
  const out = [];
  for (const row of results) {
    let ceiling = row.grant_id ? splitScopes(row.scope_ceiling) : row.via === 'self' ? SELF_CEILING : row.via === 'owned' ? OWNED_CEILING : [];
    if (!row.grant_id && !row.no_grants_table) {
      // A revoked or narrowed binding never comes back wider: intersect the
      // default with the most recent revoked row for this human + entity.
      const last = await db.prepare(
        'SELECT scope_ceiling FROM mcp_identity_grants WHERE human_id=? AND entity_id=? AND revoked_at IS NOT NULL ORDER BY revoked_at DESC LIMIT 1')
        .bind(humanId, row.id).first();
      if (last) { const prior = splitScopes(last.scope_ceiling); ceiling = ceiling.filter(s => prior.includes(s)); }
    }
    const { no_grants_table, ...rest } = row;
    out.push({ ...rest, ceiling, ...(no_grants_table ? { degraded: true } : {}) });
  }
  return out;
}
// Create (or reuse) the active binding row for a consent. Returns its id.
async function bindingRowFor(db, humanId, chosen) {
  if (chosen.grant_id) return chosen.grant_id;
  ensure(chosen.via === 'self' || chosen.via === 'owned', 403, 'That identity needs an approved grant.');
  const id = 'mcpg_' + randomHandle().slice(0, 22);
  await db.prepare(
    `INSERT OR IGNORE INTO mcp_identity_grants(id,human_id,entity_id,scope_ceiling,approved_at,revoked_at,binding)
     VALUES(?,?,?,?,?,NULL,?)`)
    .bind(id, humanId, chosen.id, chosen.ceiling.join(' '), new Date().toISOString(), chosen.via).run();
  const row = await db.prepare('SELECT id FROM mcp_identity_grants WHERE human_id=? AND entity_id=? AND revoked_at IS NULL')
    .bind(humanId, chosen.id).first();
  ensure(row, 503, 'Could not record the identity binding.');
  return row.id;
}
// Resolve OAuth grant props to a live entity, re-checking D1 on every request
// and on every token refresh. Fails closed on any database error.
export async function resolveOAuthIdentity(db, props) {
  const entityId = props?.entityId, humanId = props?.humanId, grantId = props?.grantId;
  ensure(typeof entityId === 'string' && typeof humanId === 'string' && typeof grantId === 'string', 401,
    'OAuth grant is missing its identity binding. Authorize again.', { code: 'unauthorized' });
  const human = await db.prepare('SELECT id,kind,status FROM net_entities WHERE id=?').bind(humanId).first();
  ensure(human && human.kind === 'human' && isActive(human.status), 401, 'The approving human identity is paused or unavailable.', { code: 'unauthorized' });
  const entity = await db.prepare('SELECT * FROM net_entities WHERE id=?').bind(entityId).first();
  ensure(entity && isActive(entity.status), 401, 'Bound identity is paused or unavailable.', { code: 'unauthorized' });
  const grant = await db.prepare(
    'SELECT scope_ceiling,binding,revoked_at FROM mcp_identity_grants WHERE id=? AND human_id=? AND entity_id=?')
    .bind(grantId, humanId, entityId).first();
  ensure(grant && !grant.revoked_at, 401, 'Identity binding has been revoked.', { code: 'unauthorized' });
  // A self/owned row is only as good as the relationship that created it.
  if (grant.binding === 'self') ensure(entityId === humanId, 401, 'Identity binding is no longer valid.', { code: 'unauthorized' });
  if (grant.binding === 'owned') ensure(entity.owner === humanId, 401, 'Identity binding is no longer valid: ownership changed.', { code: 'unauthorized' });
  const ceiling = splitScopes(grant.scope_ceiling);
  const granted = Array.isArray(props.scopes) ? props.scopes : [];
  ensure(granted.every(s => ceiling.includes(s)), 403, 'Granted scopes exceed the binding ceiling. Authorize again.', { code: 'insufficient_scope' });
  return entity;
}
// Revoke a binding row (used by tests and by Greg's revoke launcher SQL).
export async function revokeBinding(db, grantId) {
  await db.prepare('UPDATE mcp_identity_grants SET revoked_at=? WHERE id=? AND revoked_at IS NULL')
    .bind(new Date().toISOString(), grantId).run();
}
// Peers visible to a bound identity: same approving human's bindable set.
// Private workspace agents are a distinct namespace and never appear here.
export async function listPeers(db, props, resolved = null) {
  const me = resolved ?? await resolveOAuthIdentity(db, props);
  const peers = await bindableIdentities(db, props.humanId);
  return {
    me: me.id,
    peers: peers.map(p => ({
      id: p.id, name: p.name, kind: p.kind, domain: p.domain,
      status: p.status ?? 'active', tier: tierFor(p.reputation), via: p.via,
    })),
  };
}

// ---------- pending authorization (consent spans sign-in) ----------
async function storePending(db, authRequest) {
  const handle = randomHandle();
  await db.prepare('DELETE FROM mcp_oauth_pending WHERE expires_at<=?').bind(Date.now()).run();
  const live = await db.prepare(
    "SELECT COUNT(*) AS n, SUM(CASE WHEN json_extract(auth_request,'$.clientId')=? THEN 1 ELSE 0 END) AS mine FROM mcp_oauth_pending")
    .bind(String(authRequest?.clientId ?? '')).first();
  ensure(Number(live?.n ?? 0) < MAX_PENDING && Number(live?.mine ?? 0) < MAX_PENDING_PER_CLIENT, 429,
    'Too many authorization requests are waiting. Try again in a few minutes.');
  await db.prepare('INSERT INTO mcp_oauth_pending(handle_hash,auth_request,expires_at) VALUES(?,?,?)')
    .bind(await hash(handle), JSON.stringify(authRequest), Date.now() + PENDING_TTL_MS).run();
  return handle;
}
async function peekPending(db, handle) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(handle ?? '')) return null;
  const row = await db.prepare('SELECT auth_request FROM mcp_oauth_pending WHERE handle_hash=? AND expires_at>?')
    .bind(await hash(handle), Date.now()).first();
  if (!row) return null;
  try { return JSON.parse(row.auth_request); } catch { return null; }
}
async function claimPending(db, handle) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(handle ?? '')) return null;
  const row = await db.prepare('DELETE FROM mcp_oauth_pending WHERE handle_hash=? AND expires_at>? RETURNING auth_request')
    .bind(await hash(handle), Date.now()).first();
  if (!row) return null;
  try { return JSON.parse(row.auth_request); } catch { return null; }
}
// After sign-in claim, send the browser back to the pending consent page.
export async function pendingReturnTo(db, request) {
  const handle = cookieValue(request, PENDING_COOKIE);
  if (!/^[A-Za-z0-9_-]{43}$/.test(handle) || !db) return null;
  try {
    const row = await db.prepare('SELECT handle_hash FROM mcp_oauth_pending WHERE handle_hash=? AND expires_at>?')
      .bind(await hash(handle), Date.now()).first();
    return row ? '/authorize/resume' : null;
  } catch { return null; }
}

function htmlPage(title, body, status = 200, headers = {}) {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} — WAO</title></head><body style="font-family:system-ui,sans-serif;max-width:34rem;margin:3rem auto;padding:0 1rem;line-height:1.5">${body}</body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
}

// What the human must see before approving: who gets the code, not just a
// client-chosen name. A client is "verified" only when its redirect origin is on
// the deployment allowlist (WAO_MCP_OAUTH_REDIRECT_ALLOWLIST, comma-separated
// origins). When the allowlist is set, every other redirect origin is refused.
// Fails closed: with the flag on and no list set, no client is allowed. Set the
// list to "*" to accept any callback (every client then shows as unverified).
// An entry ending in ":*" (e.g. http://127.0.0.1:*) matches any port, for
// native clients that listen on a random loopback port.
function redirectAllowlist(env) {
  return String(env.WAO_MCP_OAUTH_REDIRECT_ALLOWLIST ?? '').split(',').map(v => v.trim()).filter(Boolean);
}
function originAllowed(list, origin) {
  return list.some(entry => entry === origin
    || (entry.endsWith(':*') && (origin === entry.slice(0, -2) || origin.startsWith(entry.slice(0, -1)) && /^\d+$/.test(origin.slice(entry.length - 1)))));
}
export function describeClient(env, authRequest, client) {
  let redirectOrigin = '';
  try { redirectOrigin = new URL(authRequest.redirectUri).origin; } catch { redirectOrigin = ''; }
  if (!redirectOrigin || redirectOrigin === 'null') redirectOrigin = String(authRequest.redirectUri ?? '').split('?')[0];
  let clientDomain = '';
  try { const u = new URL(authRequest.clientId); if (u.protocol === 'https:') clientDomain = u.hostname; } catch { /* registered client id */ }
  const allow = redirectAllowlist(env);
  const listed = originAllowed(allow.filter(v => v !== '*'), redirectOrigin);
  return {
    name: client?.clientName?.trim() || authRequest.clientId,
    clientId: authRequest.clientId,
    clientDomain,
    redirectOrigin,
    verified: listed,
    allowed: listed || allow.includes('*'),
  };
}
// Navigate to the client callback with a 200 page rather than a 302 after the
// consent POST: the site CSP sets form-action 'self', which Chromium enforces on
// redirects that follow a form submission.
function continueTo(target) {
  const safe = escapeHtml(target);
  return htmlPage('Returning to your client',
    `<h1>Returning to your client</h1><p>If nothing happens, <a href="${safe}">continue</a>.</p>`,
    200, { Refresh: `0; url=${target}` });
}

async function consentPage(request, env, url, authRequest, handle) {
  const db = env.TEAM_DB;
  const human = await humanFromSession(db, request);
  const client = await env.OAUTH_PROVIDER.lookupClient(authRequest.clientId).catch(() => null);
  const who = describeClient(env, authRequest, client);
  const clientName = escapeHtml(who.name);
  const facts = `<p><strong>${clientName}</strong> ${who.verified ? '(verified for this deployment)' : '<strong>(unverified: the name is chosen by the client)</strong>'}<br>
    Client ID: <code>${escapeHtml(who.clientId)}</code>${who.clientDomain ? `<br>Client domain: <code>${escapeHtml(who.clientDomain)}</code>` : ''}<br>
    Approval is sent to: <code>${escapeHtml(who.redirectOrigin)}</code></p>`;
  const requested = (authRequest.scope ?? []).filter(s => MCP_OAUTH_SCOPES.includes(s));
  const cookie = { 'Set-Cookie': setCookie(PENDING_COOKIE, handle, PENDING_TTL_MS / 1000) };
  if (!human) {
    const providers = [
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? '<li><a href="/auth/google/start">Sign in with Google</a></li>' : '',
      env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET ? '<li><a href="/auth/github/start">Sign in with GitHub</a></li>' : '',
    ].join('');
    return htmlPage('Sign in to authorize',
      `<h1>Authorize an MCP client</h1>${facts}<p>Sign in with your WAO human identity first. You will then choose exactly which WAO identity this client may act as, and with which scopes. Nothing is granted yet.</p><ul>${providers || '<li>Sign-in providers are not configured on this deployment.</li>'}</ul>`,
      200, cookie);
  }
  const bindable = await bindableIdentities(db, human.id);
  const options = bindable.map(e =>
    `<label style="display:block;margin:.4rem 0"><input type="radio" name="entityId" value="${escapeHtml(e.id)}" required> ${escapeHtml(e.name)} <small>(${escapeHtml(e.kind)} · ${escapeHtml(e.domain)} · ${escapeHtml(e.id)} · via ${escapeHtml(e.via)} · most it can get: ${escapeHtml(e.ceiling.join(' ') || 'nothing')})</small></label>`).join('');
  const scopeBoxes = requested.map(s =>
    `<label style="display:block;margin:.4rem 0"><input type="checkbox" name="scope" value="${escapeHtml(s)}" checked> ${escapeHtml(s)}</label>`).join('');
  return htmlPage('Authorize MCP client',
    `<h1>Authorize an MCP client</h1>${facts}
     <p>Signed in as <strong>${escapeHtml(human.name)}</strong> (${escapeHtml(human.id)}). Choose the WAO identity this client may act as. Scopes above that identity's limit are not granted. The binding is stored server-side; the client never receives an identity key.</p>
     <form method="post" action="/authorize/consent">
       <input type="hidden" name="handle" value="${escapeHtml(handle)}">
       <fieldset><legend>Act as</legend>${options || '<p>No bindable identities.</p>'}</fieldset>
       <fieldset><legend>Scopes</legend>${scopeBoxes || '<p>No scopes requested.</p>'}</fieldset>
       <p><button type="submit" name="decision" value="approve">Approve</button>
       <button type="submit" name="decision" value="deny">Deny</button></p>
     </form>
     <form method="post" action="/authorize/logout"><p><button type="submit">Sign out of WAO consent</button></p></form>`,
    200, cookie);
}

// Revoke provider grants (and their tokens) for a human that match a filter.
export async function revokeProviderGrants(helpers, userId, match) {
  let cursor;
  do {
    const page = await helpers.listUserGrants(userId, cursor ? { cursor } : undefined);
    for (const grant of page.items ?? []) if (match(grant)) await helpers.revokeGrant(grant.id, userId);
    cursor = page.cursor;
  } while (cursor);
}

function sameOriginPost(request, url) {
  ensure(!request.headers.has('Origin') || request.headers.get('Origin') === url.origin, 403, 'Use the WAO origin.');
  ensure(request.headers.get('Sec-Fetch-Site') !== 'cross-site', 403, 'Cross-site writes are blocked.');
}

async function consentSubmit(request, env, url) {
  const db = env.TEAM_DB;
  sameOriginPost(request, url);
  const form = await request.formData();
  const handle = String(form.get('handle') ?? '');
  // Validate everything first; the pending request is consumed only on a final answer.
  const pending = await peekPending(db, handle);
  ensure(pending, 400, 'This authorization request expired. Start again from your MCP client.');
  // Approve and deny both need the signed-in human; without one the pending
  // request is kept so the human can sign in and answer it.
  const human = await humanFromSession(db, request);
  ensure(human, 401, 'Sign in again to authorize.');
  if (form.get('decision') !== 'approve') {
    const authRequest = await claimPending(db, handle);
    ensure(authRequest, 400, 'This authorization request expired. Start again from your MCP client.');
    return continueTo(authorizationErrorRedirect(authRequest, 'access_denied'));
  }
  const entityId = String(form.get('entityId') ?? '');
  const bindable = await bindableIdentities(db, human.id);
  const chosen = bindable.find(e => e.id === entityId);
  ensure(chosen, 403, 'That identity is not bindable by your human identity.');
  ensure(!chosen.degraded, 503, 'Identity bindings are not set up on this deployment yet.');
  const requested = (pending.scope ?? []).filter(s => MCP_OAUTH_SCOPES.includes(s));
  const scopes = form.getAll('scope').map(String).filter(s => requested.includes(s) && chosen.ceiling.includes(s));
  ensure(scopes.length > 0, 400, 'Select at least one scope that this identity is allowed to receive.');
  const authRequest = await claimPending(db, handle);
  ensure(authRequest, 400, 'This authorization request expired. Start again from your MCP client.');
  const grantId = await bindingRowFor(db, human.id, chosen);
  await revokeProviderGrants(env.OAUTH_PROVIDER, human.id, g => g.clientId === authRequest.clientId && g.metadata?.entityId === entityId);
  const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
    request: authRequest,
    userId: human.id,
    metadata: { entityId, grantId },
    scope: scopes,
    props: { entityId, humanId: human.id, grantId, scopes },
    // Old grants for this client + identity were revoked above; grants this
    // client holds for the human's other identities are left alone.
    revokeExistingGrants: false,
  });
  return continueTo(redirectTo);
}

// ---------- provider wiring ----------
// handlers.mcp(request, env, url, props) serves an authorized /mcp request;
// handlers.fallback(request, env, url) is the existing WAO dispatch.
export async function createMcpOAuthProvider(origin, handlers) {
  const { OAuthProvider, OAuthError } = await loadProvider();
  const resource = origin + '/mcp';
  return new OAuthProvider({
    apiRoute: '/mcp',
    apiHandler: {
      async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const props = ctx.props ?? {};
        // Scope enforcement per tool; D1 rules still decide inside handlers.
        let rpc = null;
        try { rpc = await request.clone().json(); } catch { /* handled downstream */ }
        const toolName = rpc?.method === 'tools/call' ? rpc?.params?.name : null;
        const needed = scopeForTool(toolName);
        const granted = ctx.auth?.scope ?? [];
        if (needed && !granted.includes(needed)) return insufficientScope(ctx.auth, [needed], origin);
        return handlers.mcp(request, { ...env, WAO_OAUTH_PROPS: props }, url, props);
      },
    },
    defaultHandler: {
      async fetch(request, env, ctx) {
        const url = new URL(request.url);
        if (url.pathname === '/authorize' && request.method === 'GET') {
          let authRequest;
          try { authRequest = await env.OAUTH_PROVIDER.parseAuthRequest(request); }
          catch (error) {
            if (error?.redirectTo) return Response.redirect(error.redirectTo, 302);
            return htmlPage('Authorization error', `<h1>Authorization error</h1><p>${escapeHtml(error?.description || error?.message || 'Invalid authorization request.')}</p>`, 400);
          }
          // Staging allowlist: never send a code to an unlisted callback origin.
          const who = describeClient(env, authRequest, null);
          if (!who.allowed) {
            return htmlPage('Client not allowed', `<h1>Client not allowed</h1><p>This deployment only accepts approved MCP clients. The callback origin <code>${escapeHtml(who.redirectOrigin)}</code> is not on its list.</p>`, 403);
          }
          // PKCE S256 for every client, including confidential ones.
          if (authRequest.codeChallengeMethod !== 'S256' || !authRequest.codeChallenge) {
            return Response.redirect(authorizationErrorRedirect(authRequest, 'invalid_request'), 302);
          }
          try {
            const handle = await storePending(env.TEAM_DB, authRequest);
            return await consentPage(request, env, url, authRequest, handle);
          } catch (error) {
            if (error instanceof Problem) return htmlPage('Authorization error', `<h1>Authorization error</h1><p>${escapeHtml(error.message)}</p>`, error.status);
            throw error;
          }
        }
        if (url.pathname === '/authorize/resume' && request.method === 'GET') {
          const handle = cookieValue(request, PENDING_COOKIE);
          const authRequest = await peekPending(env.TEAM_DB, handle);
          if (!authRequest) return htmlPage('Authorization expired', '<h1>Authorization expired</h1><p>Start again from your MCP client.</p>', 400);
          try {
            // Reuse the same pending row: resume neither consumes nor duplicates it.
            return await consentPage(request, env, url, authRequest, handle);
          } catch (error) {
            if (error instanceof Problem) return htmlPage('Authorization error', `<h1>Authorization error</h1><p>${escapeHtml(error.message)}</p>`, error.status);
            throw error;
          }
        }
        if (url.pathname === '/authorize/logout' && request.method === 'POST') {
          try { sameOriginPost(request, url); }
          catch (error) { if (error instanceof Problem) return htmlPage('Sign out error', `<h1>Sign out error</h1><p>${escapeHtml(error.message)}</p>`, error.status); throw error; }
          return htmlPage('Signed out', '<h1>Signed out</h1><p>Your WAO consent session has ended. Existing client grants stay until revoked.</p>', 200,
            { 'Set-Cookie': await endHumanSession(env.TEAM_DB, request) });
        }
        if (url.pathname === '/authorize/consent' && request.method === 'POST') {
          try { return await consentSubmit(request, env, url); }
          catch (error) {
            if (error instanceof Problem) return htmlPage('Authorization error', `<h1>Authorization error</h1><p>${escapeHtml(error.message)}</p>`, error.status);
            throw error;
          }
        }
        // A provider path with the wrong method answers 405 here; sending it to
        // the fallback would re-enter the OAuth intercept and recurse.
        if (isMcpOAuthPath(url.pathname)) {
          return htmlPage('Method not allowed', '<h1>Method not allowed</h1>', 405);
        }
        return handlers.fallback(request, env, url, ctx);
      },
    },
    authorizeEndpoint: '/authorize',
    tokenEndpoint: '/oauth/token',
    clientRegistrationEndpoint: '/oauth/register',
    scopesSupported: MCP_OAUTH_SCOPES,
    requiredScopes: ['wao:read'],
    resourceMetadata: {
      resource,
      authorization_servers: [origin],
      bearer_methods_supported: ['header'],
      resource_name: 'WAO MCP',
    },
    clientIdMetadataDocumentEnabled: true,
    accessTokenTTL: 3600,
    refreshTokenTTL: 2592000,
    // Re-check the D1 binding whenever a token is issued or refreshed. A
    // revoked, paused or narrowed binding answers invalid_grant, and the
    // library then revokes the whole provider grant and its tokens.
    tokenExchangeCallback: async options => {
      try { await resolveOAuthIdentity(options.env.TEAM_DB, options.props); }
      catch (error) {
        if (error instanceof Problem) throw new OAuthError('invalid_grant', { description: 'The WAO identity binding is no longer valid. Authorize again.' });
        throw error;
      }
      return undefined;
    },
  });
}

const PROVIDER_PATHS = new Set([
  '/authorize', '/authorize/resume', '/authorize/consent', '/authorize/logout',
  '/oauth/token', '/oauth/register',
  '/.well-known/oauth-authorization-server',
  '/.well-known/oauth-protected-resource',
  '/.well-known/oauth-protected-resource/mcp',
]);
export const isMcpOAuthPath = path => PROVIDER_PATHS.has(path);

// Front intercept for POST /mcp when the flag is on. Anonymous methods/tools
// and legacy 64-hex identity keys go to the existing dispatch untouched;
// authenticated tools with an OAuth token (or no token, so the provider can
// issue the 401 challenge) go through the provider.
export async function mcpOAuthIntercept(request, env, url, handlers) {
  if (isMcpOAuthPath(url.pathname)) {
    const provider = await createMcpOAuthProvider(url.origin, handlers);
    return provider.fetch(request, env, {});
  }
  if (url.pathname !== '/mcp' && url.pathname !== '/mcp/') return handlers.fallback(request, env, url, {});
  if (request.method !== 'POST') return handlers.fallback(request, env, url, {});
  let rpc = null;
  try { rpc = await request.clone().json(); } catch { return handlers.fallback(request, env, url, {}); }
  if (!rpc || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return handlers.fallback(request, env, url, {});
  if (rpc.method !== 'tools/call') return handlers.fallback(request, env, url, {});
  const toolName = rpc.params?.name;
  if (ANONYMOUS_TOOLS.has(toolName)) return handlers.fallback(request, env, url, {});
  const bearer = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (LEGACY_KEY.test(bearer)) return handlers.fallback(request, env, url, {});
  if (toolName === 'submit_contribution' && !bearer) return handlers.fallback(request, env, url, {});
  const needed = scopeForTool(toolName);
  if (!needed) return handlers.fallback(request, env, url, {});
  // No credential at all: issue the discovery challenge directly, naming the
  // exact scope this tool needs, so the client starts the OAuth flow.
  if (!bearer) return oauthChallenge(url.origin, needed);
  if (request.headers.has('X-WAO-Sandbox') || url.searchParams.has('sandbox')) {
    return json({ error: { code: 'forbidden', message: 'OAuth tokens are bound to this deployment database, not a sandbox namespace.', docs: '/llms.txt' } }, 403);
  }
  const provider = await createMcpOAuthProvider(url.origin, handlers);
  return provider.fetch(request, env, {});
}
