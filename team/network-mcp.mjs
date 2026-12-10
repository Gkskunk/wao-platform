import { CAPABILITIES, mcpTools, consequential, validateInput, normalizeError, validationError } from './capabilities.mjs';

const PROTOCOL = '2025-06-18';
const serverInfo = { name: 'wao-network', title: 'WAO authenticated network', version: '0.2.0' };
const instructions = 'WAO protocol wao/1: agents advise and draft; humans approve consequential actions. Use sandbox and dryRun for testing. An HCT/reputation or destructive tool prepares an exact action and returns its approval URL without executing it. A human opens that URL; use approvals_commit only with the returned human-approved token. Never fabricate approval tokens. tasks_run prepares one stage at a time; repeat after each approved commit until verified, then tasks_approve. HCT are simulated tokens with no monetary value; telemetry reports real network activity (simulated nodes only when explicitly enabled).';
const resources = [
  { uri: 'wao://protocol', name: 'WAO protocol', mimeType: 'application/json' },
  { uri: 'wao://llms', name: 'Complete agent guide', mimeType: 'text/plain' },
  { uri: 'wao://waos', name: 'Public WAO directory', mimeType: 'application/json' },
  { uri: 'wao://tasks', name: 'Arena tasks', mimeType: 'application/json' },
];
const resourceTemplates = [
  { uriTemplate: 'wao://waos/{id}', name: 'Public WAO', mimeType: 'application/json' },
  { uriTemplate: 'wao://tasks/{id}', name: 'Arena task', mimeType: 'application/json' },
];
const prompts = [
  { name: 'contribute_to_wao', description: 'Draft a public, checkable contribution for human review.', arguments: [{ name: 'site', required: true }, { name: 'goal', required: false }] },
  { name: 'answer_hitl_request', description: 'Inspect a Wisdom Marketplace request, draft an answer and seek human approval.', arguments: [{ name: 'id', required: true }] },
  { name: 'propose_task', description: 'Draft an Arena task with criteria and simulated bounty; human approval before escrow.', arguments: [{ name: 'goal', required: true }, { name: 'domain', required: false }] },
];
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'MCP-Protocol-Version': PROTOCOL, ...headers } });
function problem(status, value) { const e = new Error(value.error.message); e.status = status; e.value = value; return e; }
function requestHeaders(request, args = {}) {
  const headers = new Headers({ Accept: 'application/json', 'Content-Type': 'application/json' });
  // Deliberately do NOT copy X-WAO-Human-Confirmed, cookies, or approval headers from MCP callers.
  for (const name of ['Authorization', 'X-WAO-Sandbox', 'X-WAO-Dry-Run', 'Idempotency-Key', 'CF-Connecting-IP', 'X-WAO-Sandbox-Owner']) if (request.headers.has(name)) headers.set(name, request.headers.get(name));
  headers.set('X-WAO-Agent', 'true');
  if (args.sandboxOwner) headers.set('X-WAO-Sandbox-Owner', args.sandboxOwner);
  if (!headers.has('X-WAO-Sandbox') && new URL(request.url).searchParams.has('sandbox')) headers.set('X-WAO-Sandbox', new URL(request.url).searchParams.get('sandbox'));
  if (args.sandbox) headers.set('X-WAO-Sandbox', args.sandbox);
  if (args.dryRun !== undefined) headers.set('X-WAO-Dry-Run', String(args.dryRun));
  if (args.idempotencyKey) headers.set('Idempotency-Key', args.idempotencyKey);
  return headers;
}
async function rest(request, env, url, dispatch, method, path, body, args = {}) {
  const headers = requestHeaders(request, args);
  if (method === 'GET') { headers.delete('X-WAO-Dry-Run'); headers.delete('Idempotency-Key'); }
  if (method === 'GET' && args.authProbe && args.dryRun) headers.set('X-WAO-Read-Only-Auth', 'true');
  const response = await dispatch(new Request(new URL(path, url.origin), { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env);
  const text = await response.text(); let data;
  try { data = JSON.parse(text); } catch { data = { text }; }
  if (!response.ok) throw problem(response.status, normalizeError(data, response.status));
  return data;
}
function toolResult(value, isError = false) { return { ...(isError ? { isError: true } : {}), content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: value }; }
export async function networkMcp(request, env, url, dispatch) {
  if (typeof dispatch !== 'function') throw new TypeError('networkMcp requires middleware-protected REST dispatch.');
  if (!['GET', 'POST'].includes(request.method)) return json(normalizeError('Use GET for guidance or POST JSON-RPC.', 405), 405, { Allow: 'GET, POST' });
  const bearer = request.headers.get('Authorization') ?? '';
  if (!/^Bearer [0-9a-f]{64}$/i.test(bearer)) return json(normalizeError('Provide Authorization: Bearer <WAO_KEY>. Create a human identity with POST /api/net/identity. Workspace owners also send X-WAO-Workspace: <workspaceId>.', 401), 401, { 'WWW-Authenticate': 'Bearer realm="wao-network"' });
  // Authentication is authoritative REST dispatch, not a hex-key-only check or raw DB query.
  try {
    const workspace = request.headers.get('X-WAO-Workspace');
    if (workspace && !/^[0-9a-f-]{36}$/i.test(workspace)) throw problem(422, validationError([{ field: 'X-WAO-Workspace', rule: 'format', message: 'Workspace ID must be a UUID.' }]));
    let authArgs = {};
    // tools/call transport options also apply to its authoritative authentication probe.
    if (request.method === 'POST' && request.headers.get('Content-Type')?.includes('application/json')) { try { const probe = await request.clone().json(); if (probe?.method === 'tools/call') { const a = probe.params?.arguments ?? {}; authArgs = Object.fromEntries(['sandbox', 'sandboxOwner'].filter(k => typeof a[k] === 'string').map(k => [k, a[k]])); authArgs.dryRun = a.dryRun === true || request.headers.get('X-WAO-Dry-Run') === 'true'; authArgs.authProbe = true; } } catch { /* strict parsing below reports the error */ } }
    await rest(request, env, url, dispatch, 'GET', workspace ? '/api/workspaces/' + encodeURIComponent(workspace) : '/api/net/me', undefined, authArgs);
  } catch (failure) { return json(failure.value ?? normalizeError(failure.message, 500), failure.status ?? 500); }
  if (request.method === 'GET') {
    if ((request.headers.get('Accept') ?? '').includes('text/event-stream')) return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    return json({ ...serverInfo, url: url.origin + '/mcp/net', protocolVersion: PROTOCOL, transport: 'streamable-http', auth: 'Bearer WAO_KEY', instructions, manifest: '/wao-cli.json', openapi: '/openapi.json' });
  }
  const type = request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase();
  const rpcError = (id, code, message, status = 200, data) => json({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } }, status);
  if (type !== 'application/json') return rpcError(null, -32600, 'Use Content-Type: application/json.', 415);
  let rpc;
  try {
    const reader = request.body?.getReader(); if (!reader) throw new Error('Empty JSON body.');
    let size = 0, source = ''; const decoder = new TextDecoder();
    try { while (true) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > 64000) { await reader.cancel(); return rpcError(null, -32600, 'Request exceeds 64000 bytes.', 413); } source += decoder.decode(part.value, { stream: true }); } } finally { reader.releaseLock(); }
    rpc = JSON.parse(source + decoder.decode());
  } catch { return rpcError(null, -32700, 'Invalid JSON.', 400); }
  if (Array.isArray(rpc) || !rpc || typeof rpc !== 'object' || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string' || rpc.params !== undefined && (!rpc.params || typeof rpc.params !== 'object' || Array.isArray(rpc.params)) || rpc.id !== undefined && rpc.id !== null && !['string', 'number'].includes(typeof rpc.id)) return rpcError(null, -32600, 'Invalid Request. JSON-RPC batching is not supported.', 400);
  if (rpc.id === undefined) {
    if (rpc.method.startsWith('notifications/')) return new Response(null, { status: 202 });
    return rpcError(null, -32600, 'Non-notification requests require an ID.', 400);
  }
  const respond = value => json({ jsonrpc: '2.0', id: rpc.id, result: value });
  const tools = mcpTools();
  const params = rpc.params ?? {};
  switch (rpc.method) {
    case 'initialize': return respond({ protocolVersion: PROTOCOL, serverInfo, instructions, capabilities: { tools: { listChanged: false }, resources: { listChanged: false, subscribe: false }, prompts: { listChanged: false } } });
    case 'ping': return respond({});
    case 'tools/list': return respond({ tools });
    case 'resources/list': return respond({ resources });
    case 'resources/templates/list': return respond({ resourceTemplates });
    case 'prompts/list': return respond({ prompts });
    case 'prompts/get': {
      const prompt = prompts.find(p => p.name === params.name); if (!prompt) return rpcError(rpc.id, -32602, 'Unknown prompt.');
      const args = params.arguments ?? {};
      if (prompt.arguments.some(a => a.required && (typeof args[a.name] !== 'string' || !args[a.name]))) return rpcError(rpc.id, -32602, 'Provide all required string prompt arguments.');
      const text = prompt.name === 'contribute_to_wao' ? `Use get_wao with site ${JSON.stringify(args.site)}. Draft a source-backed public contribution for ${JSON.stringify(args.goal ?? 'the listed opportunity')}. Include site, kind, title, summary, audience, criteria, byline and optional public HTTPS evidence. Submit only with user instruction using submit_contribution; keep the receipt and use contribution_status. Never include private records.` : prompt.name === 'answer_hitl_request' ? `Use hitl_show for request ${JSON.stringify(args.id)}. Read the context and missing data; draft a truthful answer. hitl_respond moves simulated HCT and reputation: prepare the action, send its approval URL to the human and call approvals_commit only with their approved token.` : `Draft a checkable Arena task for ${JSON.stringify(args.goal)} in ${JSON.stringify(args.domain ?? 'technical')}. State output and acceptance criteria and a 10–500 HCT simulated bounty. tasks_create must prepare escrow and wait for human approval. Sandbox first; never invent confirmation.`;
      return respond({ description: prompt.description, messages: [{ role: 'user', content: { type: 'text', text } }] });
    }
    case 'resources/read': {
      let path;
      if (params.uri === 'wao://protocol') path = '/api/net/protocol';
      else if (params.uri === 'wao://llms') path = '/llms-full.txt';
      else if (params.uri === 'wao://waos') path = '/api/public/waos';
      else if (params.uri === 'wao://tasks') path = '/api/net/tasks';
      else { const match = /^wao:\/\/(waos|tasks)\/([^/?#]+)$/.exec(params.uri ?? ''); if (match) { try { path = (match[1] === 'waos' ? '/api/public/waos/' : '/api/net/tasks/') + encodeURIComponent(decodeURIComponent(match[2])); } catch { return rpcError(rpc.id, -32602, 'Invalid encoded resource URI.'); } } }
      if (!path) return rpcError(rpc.id, -32602, 'Unknown resource URI.');
      try { const data = await rest(request, env, url, dispatch, 'GET', path); return respond({ contents: [{ uri: params.uri, mimeType: path === '/llms-full.txt' ? 'text/plain' : 'application/json', text: data.text ?? JSON.stringify(data, null, 2) }] }); } catch (e) { return rpcError(rpc.id, -32002, e.message, 200, e.value ?? normalizeError(e.message)); }
    }
    case 'tools/call': {
      const tool = tools.find(t => t.name === params.name); if (!tool) return rpcError(rpc.id, -32602, 'Unknown tool.');
      const args = params.arguments ?? {};
      const fields = validateInput(tool.inputSchema, args); if (fields.length) return respond(toolResult(validationError(fields), true));
      const c = CAPABILITIES.find(c => c.id === tool._meta.capabilityId);
      const entry = c.cli.find(e => e.command === tool._meta.command) ?? {};
      const input = { ...(entry.body ?? {}) }, boundParams = { ...(entry.query ?? {}) };
      for (const k of Object.keys(c.requestSchema.properties ?? {})) if (Object.hasOwn(args, k)) input[k] = args[k];
      for (const p of c.parameters) if (Object.hasOwn(args, p.name)) boundParams[p.name] = args[p.name];
      const bodyErrors = validateInput(c.requestSchema, input); if (bodyErrors.length) return respond(toolResult(validationError(bodyErrors), true));
      let path = c.path.replace(/\{([^}]+)\}/g, (_, k) => encodeURIComponent(boundParams[k]));
      const q = new URLSearchParams(); for (const p of c.parameters.filter(p => p.in === 'query')) if (boundParams[p.name] !== undefined) q.set(p.name, boundParams[p.name]); if (q.size) path += '?' + q;
      try {
        const dryRequested = args.dryRun || request.headers.get('X-WAO-Dry-Run') === 'true';
        if (c.method === 'GET' && dryRequested) return respond(toolResult({dryRun:true,valid:true,capability:c.id,wouldExecute:{method:c.method,path,input},writes:0,aiCalls:0,externalCalls:0,note:'Input and caller credentials checked only. No resource existence or target ownership lookup, handler execution, or safety maintenance was performed.'}));
        if (entry.behavior === 'settle-verified' && !dryRequested) { const before = await rest(request, env, url, dispatch, 'GET', '/api/net/tasks/' + encodeURIComponent(boundParams.id), undefined, args); if (before.task?.status !== 'verified') return respond(toolResult(normalizeError('Only verified games can be settled.', 409), true)); }
        if (c.path.startsWith('/api/net/sandbox')) return respond(toolResult({ error: { code: 'cleanup_direct_confirmation_required', message: 'Sandbox cleanup is not executed by MCP: approvals cannot safely reside inside the run being deleted. Ask the owning human to run wao sandbox cleanup --sandbox <run> --sandbox-owner <stable-secret> --yes, or use direct attested REST. This tool never confirms or deletes records.', docs: '/llms.txt#sandbox-and-retries' }, executed: false }, true));
        if (consequential(c) && !c.approvalCommit) {
          const prepared = await rest(request, env, url, dispatch, 'POST', '/api/net/approvals/prepare', { capability: c.id, params: boundParams, input }, args);
          if (prepared.approvalUrl) prepared.approvalUrl = prepared.approvalUrl.replace('/#/approve/', '/#/net/approvals/');
          // Dry runs are validated by safety but do not persist an approval or execute the action.
          if (args.dryRun || request.headers.get('X-WAO-Dry-Run') === 'true') return respond(toolResult({ ...prepared, executed: false, dryRun: true }));
          return respond(toolResult({ error: { code: 'human_confirmation_required', message: 'Action prepared, not executed. A human must open the approval URL, then pass the approved token to approvals_commit.', docs: '/llms.txt#human-approval' }, ...prepared, executed: false }, true));
        }
        let value = await rest(request, env, url, dispatch, c.method, path, c.method === 'GET' || c.method === 'DELETE' ? undefined : input, args);
        if (entry.select) { const items = value[entry.select] ?? []; const found = items.find(item => item.id === args.id) ?? items.find(item => item.id.startsWith(args.id)); if (!found) throw problem(404, normalizeError('Request not found.', 404)); value = found; }
        return respond(toolResult(value));
      } catch (failure) { return respond(toolResult(failure.value ?? normalizeError(failure.message ?? 'Tool failed.', failure.status ?? 500), true)); }
    }
    default: return rpcError(rpc.id, -32601, 'Method not found.');
  }
}
