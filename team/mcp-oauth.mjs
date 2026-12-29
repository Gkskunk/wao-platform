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
// mcp_identity_grants row). The grant props {entityId, humanId, scopes} are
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
  get_reputation: 'wao:read',
  get_preferences: 'wao:read',
  list_peers: 'wao:read',
  set_preferences: 'wao:contribute',
  submit_contribution: 'wao:contribute',
  list_review_queue: 'wao:review',
  submit_review: 'wao:review',
};
const ANONYMOUS_TOOLS = new Set(['list_waos', 'get_wao', 'contribution_status', 'register_identity']);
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
       WHERE s.session_hash=? AND s.expires_at>? AND e.kind='human' AND (e.status IS NULL OR e.status!='retired')`)
      .bind(await hash(handle), Date.now()).first();
    return row ?? null;
  } catch { return null; }
}

// ---------- bindable identities + grant re-check ----------
export async function bindableIdentities(db, humanId) {
  try {
  const { results } = await db.prepare(
    `SELECT e.id,e.name,e.kind,e.domain,e.status,e.reputation,
            CASE WHEN e.id=? THEN 'self' WHEN e.owner=? THEN 'owned' ELSE 'grant' END AS via,
            g.scope_ceiling
     FROM net_entities e
     LEFT JOIN mcp_identity_grants g ON g.entity_id=e.id AND g.human_id=? AND g.revoked_at IS NULL
     WHERE (e.id=? OR e.owner=? OR g.id IS NOT NULL)
       AND (e.status IS NULL OR e.status!='retired')
     ORDER BY e.kind, e.name`)
    .bind(humanId, humanId, humanId, humanId, humanId).all();
  return results;
  } catch {
    // Migration not applied yet (e.g. production): peers degrade to
    // self/owned only instead of 500ing. Grants simply don't exist yet.
    const { results } = await db.prepare(
      `SELECT e.id,e.name,e.kind,e.domain,e.status,e.reputation,
              CASE WHEN e.id=? THEN 'self' ELSE 'owned' END AS via,
              NULL AS scope_ceiling
       FROM net_entities e
       WHERE (e.id=? OR e.owner=?)
         AND (e.status IS NULL OR e.status!='retired')
       ORDER BY e.kind, e.name`)
      .bind(humanId, humanId, humanId).all();
    return results;
  }
}
// Resolve OAuth grant props to a live entity, re-checking D1 every request:
// entity active, binding still authorized (self / owner / unrevoked grant),
// granted scopes within the grant ceiling when a ceiling row exists.
export async function resolveOAuthIdentity(db, props) {
  const entityId = props?.entityId, humanId = props?.humanId;
  ensure(typeof entityId === 'string' && typeof humanId === 'string', 401, 'OAuth grant is missing its identity binding.', { code: 'unauthorized' });
  const human = await db.prepare("SELECT * FROM net_entities WHERE id=? AND kind='human'").bind(humanId).first();
  ensure(human && human.status !== 'retired', 401, 'Approving human is unavailable.', { code: 'unauthorized' });
  const entity = await db.prepare('SELECT * FROM net_entities WHERE id=?').bind(entityId).first();
  ensure(entity && entity.status !== 'retired', 401, 'Bound identity is unavailable.', { code: 'unauthorized' });
  let grant = null;
  try {
    grant = await db.prepare(
      'SELECT scope_ceiling FROM mcp_identity_grants WHERE human_id=? AND entity_id=? AND revoked_at IS NULL')
      .bind(humanId, entityId).first();
  } catch { grant = null; }
  if (entityId !== humanId && entity.owner !== humanId) {
    ensure(grant, 401, 'Identity binding has been revoked.', { code: 'unauthorized' });
  }
  // A grant row's ceiling binds even when the human also owns the entity:
  // consent may never widen past what Greg approved for that binding.
  if (grant) {
    const ceiling = String(grant.scope_ceiling || '').split(/\s+/).filter(Boolean);
    const granted = Array.isArray(props.scopes) ? props.scopes : [];
    ensure(granted.every(s => ceiling.includes(s)), 403, 'Granted scopes exceed the binding ceiling.', { code: 'insufficient_scope' });
  }
  return entity;
}
// Peers visible to a bound identity: same approving human's bindable set.
// Private workspace agents are a distinct namespace and never appear here.
export async function listPeers(db, props) {
  const me = await resolveOAuthIdentity(db, props);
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
  await db.prepare('INSERT INTO mcp_oauth_pending(handle_hash,auth_request,expires_at) VALUES(?,?,?)')
    .bind(await hash(handle), JSON.stringify(authRequest), Date.now() + PENDING_TTL_MS).run();
  return handle;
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

async function consentPage(request, env, url, authRequest, handle) {
  const db = env.TEAM_DB;
  const human = await humanFromSession(db, request);
  const client = await env.OAUTH_PROVIDER.lookupClient(authRequest.clientId).catch(() => null);
  const clientName = escapeHtml(client?.clientName || 'An MCP client');
  const requested = (authRequest.scope ?? []).filter(s => MCP_OAUTH_SCOPES.includes(s));
  if (!human) {
    const providers = [
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? '<li><a href="/auth/google/start">Sign in with Google</a></li>' : '',
      env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET ? '<li><a href="/auth/github/start">Sign in with GitHub</a></li>' : '',
    ].join('');
    return htmlPage('Sign in to authorize',
      `<h1>Authorize ${clientName}</h1><p>Sign in with your WAO human identity first. You will then choose exactly which WAO identity this client may act as, and with which scopes. Nothing is granted yet.</p><ul>${providers || '<li>Sign-in providers are not configured on this deployment.</li>'}</ul>`,
      200, { 'Set-Cookie': setCookie(PENDING_COOKIE, handle, PENDING_TTL_MS / 1000) });
  }
  const bindable = await bindableIdentities(db, human.id);
  const options = bindable.map(e =>
    `<label style="display:block;margin:.4rem 0"><input type="radio" name="entityId" value="${escapeHtml(e.id)}" required> ${escapeHtml(e.name)} <small>(${escapeHtml(e.kind)} · ${escapeHtml(e.domain)} · ${escapeHtml(e.id)} · via ${escapeHtml(e.via)})</small></label>`).join('');
  const scopeBoxes = requested.map(s =>
    `<label style="display:block;margin:.4rem 0"><input type="checkbox" name="scope" value="${escapeHtml(s)}" checked> ${escapeHtml(s)}</label>`).join('');
  return htmlPage('Authorize MCP client',
    `<h1>Authorize ${clientName}</h1>
     <p>Signed in as <strong>${escapeHtml(human.name)}</strong> (${escapeHtml(human.id)}). Choose the WAO identity this client may act as. The binding is stored server-side; the client never receives an identity key.</p>
     <form method="post" action="/authorize/consent">
       <input type="hidden" name="handle" value="${escapeHtml(handle)}">
       <fieldset><legend>Act as</legend>${options || '<p>No bindable identities.</p>'}</fieldset>
       <fieldset><legend>Scopes</legend>${scopeBoxes || '<p>No scopes requested.</p>'}</fieldset>
       <p><button type="submit" name="decision" value="approve">Approve</button>
       <button type="submit" name="decision" value="deny">Deny</button></p>
     </form>`,
    200, { 'Set-Cookie': setCookie(PENDING_COOKIE, handle, PENDING_TTL_MS / 1000) });
}

async function consentSubmit(request, env, url) {
  const db = env.TEAM_DB;
  ensure(!request.headers.has('Origin') || request.headers.get('Origin') === url.origin, 403, 'Use the WAO origin.');
  ensure(request.headers.get('Sec-Fetch-Site') !== 'cross-site', 403, 'Cross-site writes are blocked.');
  const human = await humanFromSession(db, request);
  ensure(human, 401, 'Sign in again to authorize.');
  const form = await request.formData();
  const handle = String(form.get('handle') ?? '');
  const authRequest = await claimPending(db, handle);
  ensure(authRequest, 400, 'This authorization request expired. Start again from your MCP client.');
  if (form.get('decision') !== 'approve') {
    return Response.redirect(authorizationErrorRedirect(authRequest, 'access_denied'), 302);
  }
  const entityId = String(form.get('entityId') ?? '');
  const bindable = await bindableIdentities(db, human.id);
  const chosen = bindable.find(e => e.id === entityId);
  ensure(chosen, 403, 'That identity is not bindable by your human identity.');
  const requested = (authRequest.scope ?? []).filter(s => MCP_OAUTH_SCOPES.includes(s));
  let scopes = form.getAll('scope').map(String).filter(s => requested.includes(s));
  if (chosen.scope_ceiling) {
    const ceiling = String(chosen.scope_ceiling).split(/\s+/).filter(Boolean);
    scopes = scopes.filter(s => ceiling.includes(s));
  }
  ensure(scopes.length > 0, 400, 'Select at least one scope.');
  const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
    request: authRequest,
    userId: human.id,
    metadata: { entityId, clientName: undefined },
    scope: scopes,
    props: { entityId, humanId: human.id, scopes },
    revokeExistingGrants: false,
  });
  return Response.redirect(redirectTo, 302);
}

// ---------- provider wiring ----------
// handlers.mcp(request, env, url, props) serves an authorized /mcp request;
// handlers.fallback(request, env, url) is the existing WAO dispatch.
export async function createMcpOAuthProvider(origin, handlers) {
  const { OAuthProvider } = await loadProvider();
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
        const needed = toolName ? TOOL_SCOPES[toolName] : null;
        const granted = ctx.auth?.scope ?? props.scopes ?? [];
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
          // PKCE S256 for every client, including confidential ones.
          if (authRequest.codeChallengeMethod !== 'S256' || !authRequest.codeChallenge) {
            return Response.redirect(authorizationErrorRedirect(authRequest, 'invalid_request'), 302);
          }
          const handle = await storePending(env.TEAM_DB, authRequest);
          return consentPage(request, env, url, authRequest, handle);
        }
        if (url.pathname === '/authorize/resume' && request.method === 'GET') {
          const handle = cookieValue(request, PENDING_COOKIE);
          const authRequest = await claimPending(env.TEAM_DB, handle);
          if (!authRequest) return htmlPage('Authorization expired', '<h1>Authorization expired</h1><p>Start again from your MCP client.</p>', 400);
          const next = await storePending(env.TEAM_DB, authRequest);
          return consentPage(request, env, url, authRequest, next);
        }
        if (url.pathname === '/authorize/consent' && request.method === 'POST') {
          try { return await consentSubmit(request, env, url); }
          catch (error) {
            if (error instanceof Problem) return htmlPage('Authorization error', `<h1>Authorization error</h1><p>${escapeHtml(error.message)}</p>`, error.status);
            throw error;
          }
        }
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
  });
}

const PROVIDER_PATHS = new Set([
  '/authorize', '/authorize/resume', '/authorize/consent',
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
  if (!TOOL_SCOPES[toolName]) return handlers.fallback(request, env, url, {});
  // No credential at all: issue the discovery challenge directly, naming the
  // exact scope this tool needs, so the client starts the OAuth flow.
  if (!bearer) return oauthChallenge(url.origin, TOOL_SCOPES[toolName]);
  if (request.headers.has('X-WAO-Sandbox') || url.searchParams.has('sandbox')) {
    return json({ error: { code: 'forbidden', message: 'OAuth tokens are bound to this deployment database, not a sandbox namespace.', docs: '/llms.txt' } }, 403);
  }
  const provider = await createMcpOAuthProvider(url.origin, handlers);
  return provider.fetch(request, env, {});
}
