import { issuedKeyEntity } from './identity-keys.mjs';
import { bodyOf, hash, json } from './http.mjs';
import { initializeSafety, purgeExpired, scopeSandbox, sandboxDatabase, sandboxMember, purgeRun, safetyFailure, SANDBOX_TTL } from './sandbox-db.mjs';

const APPROVAL_TTL = 15 * 60_000;
const RESPONSE_LIMIT = 2 * 1024 * 1024;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
const codes = { 400: 'validation_failed', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 405: 'method_not_allowed', 409: 'conflict', 413: 'payload_too_large', 415: 'unsupported_media_type', 422: 'validation_failed', 429: 'rate_limited', 502: 'upstream_unavailable', 503: 'unavailable' };
export function normalizedError(error) {
  const status = Number(error?.status) || 500;
  const response = json({ error: { code: error?.code || codes[status] || 'internal_error', message: status >= 500 && !error?.status ? 'The request failed. Retry safely with the same idempotency key.' : error?.message || 'Request failed.', ...(error?.fields ? { fields: error.fields } : {}), docs: error?.docs || '/llms-full.txt#safety' } }, status, error?.headers || {});
  if (status === 429) response.headers.set('Retry-After', String(error?.retryAfter || 60));
  if (status === 409 && ['sandbox_busy', 'sandbox_expiring', 'idempotency_pending', 'approval_pending'].includes(error?.code)) response.headers.set('Retry-After', '1');
  return response;
}
export function requireHumanConfirmation(request) {
  if (request.headers.get('X-WAO-Human-Confirmed')?.toLowerCase() !== 'true') throw safetyFailure(403, 'human_confirmation_required', 'Explicit human approval is required. Use X-WAO-Human-Confirmed: true for a human-attested action, or prepare/confirm/commit an approval.');
}
let registry;
export async function capabilityRegistry() {
  if (registry) return registry;
  try { registry = await import('./capabilities.mjs'); return registry; }
  catch (error) { if (error.code === 'ERR_MODULE_NOT_FOUND' || /Cannot find module/.test(error.message)) return null; throw error; }
}
export async function validateCapabilityBody(method, path, body) {
  const r = await capabilityRegistry();
  if (!r) return null;
  const match = r.matchCapability(method, path);
  const capability = match?.capability || match;
  if (!capability) return null;
  const errors = r.validateInput(capability.requestSchema || {}, trimmed(body));
  if (errors.length) throw Object.assign(safetyFailure(422, 'validation_failed', 'Request validation failed.'), { fields: errors });
  return capability;
}
const trimmed = value => typeof value === 'string' ? value.trim() : Array.isArray(value) ? value.map(trimmed) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, trimmed(v)])) : value;
const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])])) : value;
const encoded = value => JSON.stringify(stable(value));
export function sandboxSelection(request, url) {
  const header = request.headers.get('X-WAO-Sandbox');
  const query = url.searchParams.get('sandbox');
  if (header && query && header !== query) throw safetyFailure(400, 'invalid_sandbox', 'Sandbox header and query must agree.');
  const namespace = header ?? query ?? '';
  if (namespace && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(namespace)) throw safetyFailure(400, 'invalid_sandbox', 'Sandbox run ID must be 1–64 letters, digits, hyphens or underscores.');
  return namespace;
}
function identityCredential(request, url) {
  return request.headers.get('Authorization') || request.headers.get('Cookie') || (url.pathname.startsWith('/mcp/w/') || url.pathname.startsWith('/mcp/i/') ? url.pathname : '') || 'anonymous:' + (request.headers.get('CF-Connecting-IP')?.trim().toLowerCase() || 'local');
}
async function ownerFingerprint(request, url) {
  const owner = request.headers.get('X-WAO-Sandbox-Owner');
  if (owner && (owner.length < 16 || owner.length > 256)) throw safetyFailure(400, 'invalid_sandbox_owner', 'X-WAO-Sandbox-Owner must be a stable secret of 16–256 characters.');
  return hash(owner ? 'sandbox-owner:' + owner : identityCredential(request, url));
}
async function requestMembership(request, url) {
  if (request.headers.has('X-WAO-Sandbox-Owner')) return {};
  const key = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const connection = url.pathname.match(/^\/mcp\/w\/([^/]+)\/([a-f0-9]{40})$/);
  return { keyHash: /^[a-f0-9]{64}$/.test(key) ? await hash(key) : null, connection: connection ? { id: connection[1], token: connection[2] } : null };
}
async function authenticate(request, db, capability, path) {
  const auth = capability?.auth;
  if (!auth || auth === 'none' || auth === 'public') return { kind: 'none' };
  const key = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!/^[0-9a-f]{64}$/.test(key)) throw safetyFailure(401, 'unauthorized', 'Supply the appropriate bearer key.');
  const keyHash = await hash(key);
  if (path.startsWith('/api/workspaces/')) {
    const id = path.split('/')[3];
    const workspace = await db.prepare('SELECT id FROM workspaces WHERE id=? AND key_hash=?').bind(id, keyHash).first();
    if (!workspace) throw safetyFailure(401, 'unauthorized', 'That owner key does not match this workspace.');
    return { kind: 'human', id };
  }
  const entity = await db.prepare('SELECT id,kind,owner FROM net_entities WHERE key_hash=?').bind(keyHash).first();
  const app = !entity && await db.prepare("SELECT id,owner FROM net_apps WHERE key_hash=? AND status!='retired'").bind(keyHash).first();
  const issued = !entity && !app && await issuedKeyEntity(db, keyHash);
  const actor = entity || (app ? { id: app.owner, owner: app.owner, kind: 'app' } : null) || (issued ? { id: issued.id, kind: issued.kind, owner: issued.owner } : null);
  if (!actor) throw safetyFailure(401, 'unauthorized', 'Identity not found for this key in this namespace.');
  if (Array.isArray(auth) && !auth.includes(actor.kind)) throw safetyFailure(403, 'forbidden', 'This identity kind is not allowed for this action.');
  if (['human', 'agent', 'app'].includes(auth) && actor.kind !== auth) throw safetyFailure(403, 'forbidden', `This action requires ${auth} authentication.`);
  if (auth === 'human-or-app' && !['human', 'app'].includes(actor.kind)) throw safetyFailure(403, 'forbidden', 'Only a human or app can submit tasks.');
  return actor;
}
async function snapshot(response) {
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > RESPONSE_LIMIT) throw safetyFailure(500, 'response_too_large', 'Response exceeds safe retry storage. Do not repeat this mutation with another key.');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return JSON.stringify({ status: response.status, statusText: response.statusText, headers: [...response.headers], body: btoa(binary) });
}
function restore(saved) {
  const row = JSON.parse(saved);
  const bytes = Uint8Array.from(atob(row.body), c => c.charCodeAt(0));
  return new Response([204, 205, 304].includes(row.status) ? null : bytes, { status: row.status, statusText: row.statusText, headers: row.headers });
}
function replay(saved) {
  const response = restore(saved);
  response.headers.set('Idempotency-Replayed', 'true');
  return response;
}
async function rate(db, scope, now, authenticated) {
  const limit = authenticated ? 120 : 60;
  const window = Math.floor(now / 60_000);
  const row = await db.prepare(`INSERT INTO wao_safety_rate(scope,window,count) VALUES(?,?,1)
    ON CONFLICT(scope,window) DO UPDATE SET count=count+1 WHERE count<? RETURNING count`).bind(scope, window, limit).first();
  const reset = 60 - Math.floor((now % 60_000) / 1000);
  return { limit, remaining: Math.max(0, limit - (row?.count || limit)), reset, exceeded: !row };
}
function headers(response, limits, namespace, dry) {
  const result = new Response(response.body, response);
  result.headers.set('RateLimit-Limit', String(limits.limit));
  result.headers.set('RateLimit-Remaining', String(limits.remaining));
  result.headers.set('RateLimit-Reset', String(limits.reset));
  result.headers.set('RateLimit-Policy', `${limits.limit};w=60`);
  if (result.status === 429 && !result.headers.has('Retry-After')) result.headers.set('Retry-After', String(limits.reset));
  if (namespace) { result.headers.set('X-WAO-Sandbox', namespace); result.headers.set('X-WAO-Sandbox-Expires-In', String(SANDBOX_TTL / 1000)); }
  if (dry) result.headers.set('X-WAO-Dry-Run', 'true');
  return result;
}
async function idempotent(db, scope, key, payloadHash, now, execute) {
  if (!key) return execute();
  if (key.length > 200 || !/^[\x21-\x7e]+$/.test(key)) throw safetyFailure(400, 'invalid_idempotency_key', 'Idempotency-Key must contain 1–200 printable non-space ASCII characters.');
  const keyHash = await hash(key);
  // Claim atomically. A pending operation is never reclaimed: uncertain mutations
  // cannot be silently replayed after a worker crash.
  const claim = await db.prepare(`INSERT OR IGNORE INTO wao_idempotency(scope,key_hash,payload_hash,expires_at)
    SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM wao_idempotency WHERE scope=?)<256
    AND (SELECT COUNT(*) FROM wao_idempotency)<10000 RETURNING key_hash`)
    .bind(scope, keyHash, payloadHash, now + SANDBOX_TTL, scope).first();
  if (!claim) {
    let row = await db.prepare('SELECT * FROM wao_idempotency WHERE scope=? AND key_hash=?').bind(scope, keyHash).first();
    if (!row) throw safetyFailure(429, 'idempotency_limit', 'Retry cache limit reached. Keep existing keys; wait for expiry.');
    if (row.payload_hash !== payloadHash) throw safetyFailure(409, 'idempotency_conflict', 'This idempotency key was already bound to a different request.');
    for (let i = 0; row.state === 'pending' && i < 20; i++) {
      await wait(50);
      row = await db.prepare('SELECT * FROM wao_idempotency WHERE scope=? AND key_hash=?').bind(scope, keyHash).first();
      if (!row) throw safetyFailure(409, 'idempotency_pending', 'Retry state is unavailable. Do not use a new key for this action.');
    }
    if (row.state !== 'done') throw safetyFailure(409, 'idempotency_pending', 'The original operation is still running or its result is uncertain. Retry this key; do not create another mutation.');
    return replay(row.response);
  }
  const result = await execute();
  if (result.status === 429 || result.status === 409) {
    const body = await result.clone().json().catch(() => null);
    if (['sandbox_busy', 'sandbox_expiring', 'rate_limited', 'sandbox_limit', 'approval_pending'].includes(body?.error?.code)) {
      await db.prepare("DELETE FROM wao_idempotency WHERE scope=? AND key_hash=? AND state='pending'").bind(scope, keyHash).run();
      return result;
    }
  }
  const saved = await snapshot(result);
  await db.prepare("UPDATE wao_idempotency SET state='done',response=? WHERE scope=? AND key_hash=? AND state='pending'").bind(saved, scope, keyHash).run();
  return restore(saved);
}
async function preparedAction(body) {
  const r = await capabilityRegistry();
  if (!r) throw safetyFailure(503, 'registry_unavailable', 'Capability registry is required for approvals.');
  const capability = r.CAPABILITIES.find(c => c.id === body.capability);
  if (capability?.path?.startsWith('/api/net/sandbox')) throw safetyFailure(409, 'cleanup_direct_confirmation_required', 'Sandbox cleanup requires direct caller-owner confirmation, not a stored approval inside the run being deleted. Use DELETE /api/net/sandbox with X-WAO-Human-Confirmed: true.');
  if (!capability || capability.method !== 'POST' || /\/approvals\//.test(capability.path)) throw safetyFailure(422, 'validation_failed', 'Choose a registered POST capability.');
  const params = body.params || {};
  if (!params || typeof params !== 'object' || Array.isArray(params)) throw safetyFailure(422, 'validation_failed', 'Params must be an object.');
  const input = body.input ?? {};
  const parameters = capability.parameters || [];
  const errors = [
    ...r.validateInput({ type: 'object', properties: Object.fromEntries(parameters.map(p => [p.name, p.schema])), required: parameters.filter(p => p.required).map(p => p.name), additionalProperties: false }, params).map(e => ({ ...e, field: 'params.' + e.field })),
    ...r.validateInput(capability.requestSchema || {}, trimmed(input)).map(e => ({ ...e, field: 'input.' + e.field })),
  ];
  if (errors.length) throw Object.assign(safetyFailure(422, 'validation_failed', 'Prepared action validation failed.'), { fields: errors });
  let path = capability.path.replace(/\{([^}]+)\}/g, (_, name) => {
    const value = params[name];
    if (typeof value !== 'string' || !value || /[/?#]/.test(value)) throw safetyFailure(422, 'validation_failed', `Supply a valid ${name} path parameter.`);
    return encodeURIComponent(value);
  });
  if (!/^\/api\/(?:net|workspaces)\//.test(path)) throw safetyFailure(403, 'forbidden', 'Only network/workspace actions can be approved here.');
  return { capability, action: { capability: capability.id, method: capability.method, path, input } };
}
async function approvalEndpoint(request, env, url, body, db, identityHash, namespace, handler) {
  const path = url.pathname;
  if (!path.startsWith('/api/net/approvals/')) return null;
  const details = /^\/api\/net\/approvals\/([a-f0-9-]{36})$/.exec(path);
  if (details) {
    if (request.method !== 'GET') return json({ error: { code: 'method_not_allowed', message: 'Use GET.', docs: '/llms-full.txt#approvals' } }, 405, { Allow: 'GET' });
    const row = await db.prepare('SELECT * FROM wao_approvals WHERE id=? AND namespace=?').bind(details[1], namespace).first();
    if (!row) throw safetyFailure(404, 'not_found', 'Approval not found in this namespace.');
    const action = JSON.parse(row.action);
    const actor = await authenticate(request, env.TEAM_DB, { auth: 'authenticated' }, action.path);
    if (row.identity_hash !== identityHash && (actor.kind !== 'human' || actor.id !== action.preparedBy?.owner)) throw safetyFailure(403, 'forbidden', 'Only the preparer or owning human can review this approval.');
    return json({ approvalId: row.id, action, expiresAt: new Date(row.expires_at).toISOString(), state: row.state, status: row.state, sandbox: namespace || null, expired: row.expires_at <= Date.now() });
  }
  if (request.method !== 'POST') return json({ error: { code: 'method_not_allowed', message: 'Use POST.', docs: '/llms-full.txt#approvals' } }, 405, { Allow: 'POST' });
  if (path === '/api/net/approvals/prepare') {
    const { capability, action } = await preparedAction(body);
    const actor = await authenticate(request, env.TEAM_DB, capability, action.path);
    action.preparedBy = { id: actor.id, kind: actor.kind, owner: actor.owner || actor.id };
    if (!request.headers.has('Authorization')) throw safetyFailure(401, 'unauthorized', 'Approvals require an authenticated key.');
    const id = crypto.randomUUID();
    const expiry = Date.now() + APPROVAL_TTL;
    const serialized = encoded(action);
    const inserted = await db.prepare(`INSERT INTO wao_approvals(id,identity_hash,namespace,action,action_hash,expires_at)
      SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM wao_approvals WHERE identity_hash=? AND namespace=?)<64
      AND (SELECT COUNT(*) FROM wao_approvals)<10000 RETURNING id`)
      .bind(id, identityHash, namespace, serialized, await hash(serialized), expiry, identityHash, namespace).first();
    if (!inserted) throw safetyFailure(429, 'approval_limit', 'Too many outstanding approvals. Wait for expiry.');
    return json({ approvalId: id, approvalUrl: `${url.origin}/#/net/approvals/${id}${namespace ? '?sandbox=' + encodeURIComponent(namespace) : ''}`, action, expiresAt: new Date(expiry).toISOString(), requiresHumanConfirmation: true }, 201);
  }
  const match = path.match(/^\/api\/net\/approvals\/([a-f0-9-]{36})\/(confirm|commit)$/);
  if (!match) throw safetyFailure(404, 'not_found', 'Approval endpoint not found.');
  const [, id, verb] = match;
  const row = verb === 'confirm'
    ? await db.prepare('SELECT * FROM wao_approvals WHERE id=? AND namespace=?').bind(id, namespace).first()
    : await db.prepare('SELECT * FROM wao_approvals WHERE id=? AND identity_hash=? AND namespace=?').bind(id, identityHash, namespace).first();
  if (!row) throw safetyFailure(404, 'not_found', 'Approval not found for this identity and namespace.');
  if (row.expires_at <= Date.now()) throw safetyFailure(409, 'approval_expired', 'Approval expired. Prepare the action again.');
  const action = JSON.parse(row.action);
  if (await hash(encoded(action)) !== row.action_hash) throw safetyFailure(409, 'approval_conflict', 'Prepared action hash mismatch.');
  const r = await capabilityRegistry();
  const capability = r?.CAPABILITIES.find(c => c.id === action.capability);
  if (!capability) throw safetyFailure(503, 'registry_unavailable', 'Prepared capability is unavailable.');
  if (verb === 'confirm') {
    requireHumanConfirmation(request);
    if (request.headers.get('X-WAO-Agent') === 'true') throw safetyFailure(403, 'human_confirmation_required', 'MCP agents cannot confirm approvals.');
    const actor = await authenticate(request, env.TEAM_DB, { ...capability, auth: 'authenticated' }, action.path);
    if (actor.kind !== 'human' || actor.id !== action.preparedBy?.owner) throw safetyFailure(403, 'human_confirmation_required', 'Only the owning human can confirm this action.');
    const approvalToken = randomToken();
    const changed = await db.prepare("UPDATE wao_approvals SET state='confirmed',token_hash=? WHERE id=? AND state='prepared' RETURNING id").bind(await hash(approvalToken), id).first();
    if (!changed) throw safetyFailure(409, 'approval_conflict', 'Approval was already confirmed or committed. Retry the original confirmation idempotency key to recover its token.');
    return json({ approvalId: id, approvalToken, action, expiresAt: new Date(row.expires_at).toISOString() });
  }
  if (typeof body.approvalToken !== 'string' || await hash(body.approvalToken) !== row.token_hash) throw safetyFailure(403, 'invalid_approval_token', 'Supply the token from explicit human confirmation.');
  await authenticate(request, env.TEAM_DB, capability, action.path);
  if (row.state === 'done') return replay(row.response);
  const claimed = await db.prepare("UPDATE wao_approvals SET state='executing' WHERE id=? AND state='confirmed' RETURNING id").bind(id).first();
  if (!claimed) throw safetyFailure(409, 'approval_pending', 'This action has already started. Do not prepare another duplicate action.');
  const target = new URL(action.path, url.origin);
  if (namespace) target.searchParams.set('sandbox', namespace);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Content-Type', 'application/json');
  requestHeaders.set('X-WAO-Human-Confirmed', 'true');
  requestHeaders.delete('Idempotency-Key');
  requestHeaders.delete('X-WAO-Dry-Run');
  const inner = new Request(target, { method: action.method, headers: requestHeaders, body: JSON.stringify(action.input) });
  let result;
  try { result = await handler(inner, { ...env, WAO_SAFETY_SCOPED: true, WAO_APPROVAL_ID: id }, target); }
  catch (error) { result = normalizedError(error); }
  const saved = await snapshot(result);
  await db.prepare("UPDATE wao_approvals SET state='done',response=? WHERE id=? AND state='executing'").bind(saved, id).run();
  return restore(saved);
}
async function dryRun(request, env, url, body, namespace, ownerHash, membership) {
  let db = env.TEAM_DB;
  if (namespace) {
    let run;
    try { run = await db.prepare('SELECT * FROM wao_sandbox_runs WHERE namespace=?').bind(namespace).first(); }
    catch (error) { if (!/no such table/i.test(error.message)) throw error; }
    if (run && run.owner_hash !== ownerHash && !await sandboxMember(db, run, membership.keyHash, membership.connection)) throw safetyFailure(403, 'sandbox_owner_mismatch', 'This sandbox belongs to another caller.');
    if (run && run.expires_at > Date.now() && run.initialized) db = sandboxDatabase(db, run.prefix, true);
    else db = null;
  }
  let capability;
  let input = body;
  let target = url.pathname;
  if (target === '/api/net/approvals/prepare') {
    const prepared = await preparedAction(body); capability = prepared.capability; input = prepared.action.input; target = prepared.action.path;
  } else capability = await validateCapabilityBody(request.method, target, input);
  if (!capability) throw safetyFailure(503, 'dry_run_schema_unavailable', 'Dry-run needs a registered request schema for this endpoint. No handler was executed.');
  if (!db && !['none', 'public'].includes(capability.auth)) throw safetyFailure(409, 'sandbox_not_initialized', 'Create this sandbox and identity normally before dry-running authenticated actions. No writes occurred.');
  if (db) await authenticate(request, db, capability, target);
  return json({ dryRun: true, valid: true, capability: capability.id, namespace: namespace || null, wouldExecute: { method: request.method, path: target, input }, writes: 0, aiCalls: 0, externalCalls: 0, requiresHumanConfirmation: !!capability.movesHct, note: 'Schema and authentication checked only; runtime balance, task stage and uniqueness constraints are checked at actual execution. No resource ID or AI result was generated.' });
}

async function mcpDryRun(request, env, url, rpc, namespace, ownerHash, membership) {
  let value, isError = false;
  try {
    if (rpc.method !== 'tools/call') value = { dryRun: true, valid: true, writes: 0, aiCalls: 0, externalCalls: 0, note: 'JSON-RPC envelope validated. No tool or discovery handler was executed.' };
    else {
      const r = await capabilityRegistry();
      const capability = r?.CAPABILITIES.find(c => c.mcp?.some(m => m.name === rpc.params?.name));
      if (!capability) throw safetyFailure(503, 'dry_run_schema_unavailable', 'This MCP tool has no registered dry-run schema. No handler was executed.');
      const args = rpc.params.arguments || {};
      const fields = r.validateInput(r.capabilityInputSchema ? r.capabilityInputSchema(capability) : capability.requestSchema, args);
      if (fields.length) throw Object.assign(safetyFailure(422, 'validation_failed', 'Tool input validation failed.'), { fields });
      const input = Object.fromEntries(Object.keys(capability.requestSchema.properties || {}).filter(k => Object.hasOwn(args, k)).map(k => [k, args[k]]));
      const path = capability.path.replace(/\{([^}]+)\}/g, (_, name) => encodeURIComponent(args[name]));
      const target = new URL(path, url.origin);
      const preview = await dryRun(new Request(target, { method: capability.method, headers: request.headers, ...(capability.method === 'POST' ? { body: JSON.stringify(input) } : {}) }), env, target, input, namespace, ownerHash, membership);
      value = await preview.json();
    }
  } catch (error) { isError = true; value = await normalizedError(error).json(); }
  return json({ jsonrpc: '2.0', id: rpc.id ?? null, result: { ...(isError ? { isError: true } : {}), content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value } });
}

export async function withSafety(request, env, url, handler) {
  if (env.WAO_SAFETY_SCOPED) return handler(request, env, url);
  let scoped, limits = { limit: 60, remaining: 60, reset: 60 }, namespace = '', dry = false;
  try {
    if (request.method === 'POST' && url.pathname.startsWith('/mcp')) {
      const { mcpPreflight } = await import('./mcp.mjs');
      const rejected = await mcpPreflight(request, url);
      if (rejected) return rejected;
      const rpc = await request.clone().json();
      if (!rpc || typeof rpc !== 'object' || Array.isArray(rpc) || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string' || rpc.params !== undefined && (!rpc.params || typeof rpc.params !== 'object' || Array.isArray(rpc.params)) || rpc.id !== undefined && rpc.id !== null && !['string', 'number'].includes(typeof rpc.id)) return handler(request, env, url);
      if (!Object.hasOwn(rpc, 'id')) return handler(request, env, url);
    }
    if (/^\/api\/(?:net|workspaces)(?:\/|$)/.test(url.pathname)) {
      const r = await capabilityRegistry();
      if (r) {
        const matches = r.CAPABILITIES.filter(c => new RegExp('^' + c.path.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[^}]+\}/g, '[^/]+') + '$').test(url.pathname));
        if (!matches.length) return headers(json({ error: { code: 'not_found', message: 'Unknown API endpoint.', docs: '/openapi.json' } }, 404), limits, '', false);
        if (!matches.some(c => c.method === request.method)) {
          const allow = [...new Set(matches.map(c => c.method))].join(', ');
          return headers(json({ error: { code: 'method_not_allowed', message: `Use ${allow}.`, docs: '/openapi.json' } }, 405, { Allow: allow }), limits, '', false);
        }
      }
    }
    namespace = sandboxSelection(request, url);
    dry = request.headers.get('X-WAO-Dry-Run')?.toLowerCase() === 'true' || url.searchParams.get('dryRun') === 'true';
    const ownerHash = await ownerFingerprint(request, url);
    const membership = await requestMembership(request, url);
    const identityHash = await hash(identityCredential(request, url) + '|owner:' + (request.headers.get('X-WAO-Sandbox-Owner') || ''));
    const scope = (namespace || 'production') + ':' + identityHash;
    const now = Date.now();
    // Internal GET authentication probe: never initialize, purge, lease, or mutate.
    // The marker cannot bypass authentication and is accepted only on credential-read paths.
    if (request.method === 'GET' && request.headers.get('X-WAO-Read-Only-Auth') === 'true' && (url.pathname === '/api/net/me' || /^\/api\/workspaces\/[^/]+$/.test(url.pathname))) {
      let db = env.TEAM_DB;
      if (!db) throw safetyFailure(503, 'unavailable', 'Safety storage is not configured.');
      if (namespace) {
        let run;
        try { run = await db.prepare('SELECT * FROM wao_sandbox_runs WHERE namespace=?').bind(namespace).first(); }
        catch (error) { if (!/no such table/i.test(error.message)) throw error; }
        if (!run?.initialized || run.expires_at <= now) throw safetyFailure(409, 'sandbox_not_initialized', 'Dry-run authentication needs an active initialized sandbox.');
        if (run.owner_hash !== ownerHash && !await sandboxMember(db, run, membership.keyHash, membership.connection)) throw safetyFailure(403, 'sandbox_owner_mismatch', 'This sandbox belongs to another caller.');
        db = sandboxDatabase(db, run.prefix, true);
      }
      const actor = await authenticate(request, db, { auth: 'authenticated' }, url.pathname);
      return headers(json({ authenticated: true, id: actor.id, kind: actor.kind }), limits, namespace, false);
    }
    const write = request.method === 'POST';
    const body = write ? await bodyOf(request.clone(), url, { crossOrigin: !/^\/api\/(?:workspaces|team)(?:\/|$)/.test(url.pathname), max: url.pathname.startsWith('/api/workspaces') || url.pathname.startsWith('/mcp') ? 420_000 : 24_000 }) : null;
    if (url.pathname.startsWith('/mcp') && body?.params?.arguments?.dryRun === true) dry = true;
    if (dry) {
      if (!write) throw safetyFailure(405, 'method_not_allowed', 'Dry-run is available for POST requests.');
      if (url.pathname.startsWith('/mcp')) return headers(await mcpDryRun(request, env, url, body, namespace, ownerHash, membership), limits, namespace, true);
      return headers(await dryRun(request, env, url, body, namespace, ownerHash, membership), limits, namespace, true);
    }
    if (!env.TEAM_DB) throw safetyFailure(503, 'unavailable', 'Safety storage is not configured.');
    await initializeSafety(env.TEAM_DB);
    await purgeExpired(env.TEAM_DB, now);
    if (write) limits = await rate(env.TEAM_DB, scope, now, !!request.headers.get('Authorization'));
    const payloadHash = write ? await hash(encoded({ method: request.method, path: url.pathname, query: url.search, body, confirmed: request.headers.get('X-WAO-Human-Confirmed') || '' })) : '';
    const execute = async () => {
      let result;
      try {
        if (limits.exceeded) throw Object.assign(safetyFailure(429, 'rate_limited', 'Request rate exceeded. Existing daily and resource limits also apply.'), { retryAfter: limits.reset });
        let scopedEnv = { ...env, WAO_SAFETY_SCOPED: true, WAO_SANDBOX: namespace || null };
        if (namespace) {
          scoped = await scopeSandbox(env.TEAM_DB, namespace, ownerHash, 'waos_' + (await hash(namespace)).slice(0, 24) + '_', now, membership, { seedDemo: env.WAO_SEED_DEMO !== 'false' });
          scopedEnv.TEAM_DB = scoped.db;
        }
        if (['/api/net/sandbox/cleanup', '/api/net/sandbox'].includes(url.pathname)) {
          if (!namespace) throw safetyFailure(403, 'sandbox_required', 'Cleanup only deletes a caller-owned sandbox, never production records.');
          if (scoped.run.owner_hash !== ownerHash) throw safetyFailure(403, 'sandbox_cleanup_owner_required', 'Only the original sandbox owner can delete the whole run. A member key is not enough; supply the original X-WAO-Sandbox-Owner secret.');
          const allowed = url.pathname === '/api/net/sandbox' ? 'DELETE' : 'POST';
          if (request.method !== allowed) return headers(json({ error: { code: 'method_not_allowed', message: `Use ${allowed}.`, docs: '/llms-full.txt#sandbox' } }, 405, { Allow: allowed }), limits, namespace, false);
          requireHumanConfirmation(request);
          if (allowed === 'POST' && body.confirm !== true) throw safetyFailure(422, 'validation_failed', 'Confirm sandbox deletion with {confirm:true}.');
          await purgeRun(env.TEAM_DB, scoped.run, scoped.lease);
          scoped = null;
          return headers(json({ ok: true, namespace, deleted: 'caller-owned sandbox only', productionDeleted: false }), limits, namespace, false);
        }
        if (write && /^\/api\/(?:net|workspaces)(?:\/|$)/.test(url.pathname)) await validateCapabilityBody(request.method, url.pathname, body);
        result = await approvalEndpoint(request, scopedEnv, url, body, env.TEAM_DB, identityHash, namespace, handler) || await handler(request, scopedEnv, url);
      } catch (error) { result = normalizedError(error); }
      return headers(result, limits, namespace, false);
    };
    // Cleanup removes its run's retry records; don't insert a retry row which
    // would be purged mid-operation. Deletion is naturally idempotent by namespace.
    return write && !['/api/net/sandbox/cleanup', '/api/net/sandbox'].includes(url.pathname)
      ? await idempotent(env.TEAM_DB, scope, request.headers.get('Idempotency-Key'), payloadHash, now, execute)
      : await execute();
  } catch (error) { return headers(normalizedError(error), limits, namespace, dry); }
  finally { if (scoped) await scoped.release(); }
}
