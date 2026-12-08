// The canonical contract for the public, network and owner-workspace REST surfaces.
// JSON Schema 2020-12; portable to Workers, browser forms and the zero-dependency CLI.
export const SCHEMA_VERSION = '2020-12';
export const DOMAINS = ['technical', 'hardware', 'education', 'community'];
const str = (min = 0, max, extra = {}) => ({ type: 'string', minLength: min, ...(max === undefined ? {} : { maxLength: max }), ...extra });
const number = (minimum, maximum, extra = {}) => ({ type: 'number', minimum, maximum, ...extra });
const enumeration = values => ({ type: 'string', enum: values });
const object = (properties = {}, required = [], extra = {}) => ({ type: 'object', properties, required, additionalProperties: false, ...extra });
const array = (items, maxItems = 100) => ({ type: 'array', items, maxItems });
const opaque = { type: 'object', additionalProperties: true };
const id = str(1, 120);
const uuid = str(36, 36, { format: 'uuid' });
const key = str(64, 64, { pattern: '^[0-9a-f]{64}$' });
const domain = enumeration(DOMAINS);
const https = str(1, 1000, { format: 'uri', pattern: '^https://', description: 'Public HTTPS URL without embedded credentials.' });
const empty = object();
const ok = object({ ok: { type: 'boolean' } }, ['ok']);
const created = object({ id }, ['id']);
const entity = object({ id, name: str(), kind: enumeration(['human', 'agent', 'app']), domain, status: str(), reputation: { type: 'number' }, hct: { type: 'number' }, locked: { type: 'number' }, multiplier: { type: 'number' }, demo: { type: 'boolean' } }, ['id', 'name'], { additionalProperties: true });
const task = object({ id, title: str(), description: str(), status: str(), domain, bounty: { type: 'number' }, stage: { type: 'integer' }, demo: { type: 'boolean' }, hitl: array(opaque) }, ['id', 'title', 'status'], { additionalProperties: true });
const site = object({ id, name: str(), focus: str(), opportunity: str(), website: { type: ['string', 'null'] }, status: str() }, ['id', 'name'], { additionalProperties: true });
const receipt = object({ receiptId: uuid, status: enumeration(['pending', 'promoted', 'declined']), site: id, receivedAt: str(), reviewedAt: { type: ['string', 'null'] }, missionStatus: { type: ['string', 'null'] } }, ['receiptId', 'status'], { additionalProperties: true });
const workspace = object({ id: uuid, name: str(), website: str(), description: str(), brief: { type: ['object', 'null'] }, receipt: { type: ['string', 'null'] }, sources: array(opaque, 40), agents: array(opaque, 16), connectUrl: str(1, 1000, { format: 'uri' }), createdAt: str() }, ['id', 'name', 'sources', 'agents', 'connectUrl']);
export const ERROR_SCHEMA = object({ error: object({ code: str(1), message: str(1), fields: array(object({ field: str(), rule: str(), message: str(), min: { type: 'number' }, max: { type: 'number' }, expected: {} }, ['field', 'rule', 'message'])), docs: str(), status: { type: 'integer' } }, ['code', 'message'], { additionalProperties: true }) }, ['error']);
const pathParam = (name = 'id', schema = id) => ({ name, in: 'path', required: true, schema });
const query = (name, schema) => ({ name, in: 'query', required: false, schema });
const cli = (command, options = {}) => ({ command, ...options });
function capability(id, method, path, summary, auth, requestSchema, responseSchema, commands, options = {}) {
  const entries = (Array.isArray(commands) ? commands : [commands]).filter(Boolean).map(c => typeof c === 'string' ? cli(c) : c);
  return { id, method, path, summary, auth, movesHct: false, movesReputation: false, destructive: false,
    requestSchema, responseSchema, parameters: [], cli: entries, mcp: entries.map(c => ({ name: c.tool ?? c.command.replaceAll(' ', '_'), command: c.command })),
    ui: { route: path.startsWith('/api/public') ? '/#/connect' : path.startsWith('/api/workspaces') ? '/#/w/{id}' : '/#/net', action: id.replaceAll('.', '-') }, ...options };
}
const agentInput = object({ mode: enumeration(['native', 'external']), name: str(2, 60), template: enumeration(['auditor', 'allocator', 'curator', 'researcher', 'steward', 'educator']), domain, role: str(0, 60), focus: str(0, 300), framework: str(0, 40), protocol: enumeration(['pull', 'webhook']), endpoint: https, guardrails: array(str(1, 120), 8), capabilities: array(str(1, 120), 12), heuristics: object({ riskTolerance: number(0, 1), escalationThreshold: number(0.3, 0.95), honestyWeight: number(0, 1) }) }, ['name'], { allOf: [{ if: { properties: { protocol: { const: 'webhook' } }, required: ['protocol'] }, then: { required: ['endpoint'] } }] });
const agentFlags = [{ name: 'guardrail', field: 'guardrails', repeat: true }, { name: 'capability', field: 'capabilities', repeat: true }, { name: 'risk', field: 'heuristics.riskTolerance', type: 'number' }, { name: 'threshold', field: 'heuristics.escalationThreshold', type: 'number' }];
const contribution = object({ site: str(1, 80), kind: enumeration(['challenge', 'wao']), title: str(5, 120), summary: str(20, 1400), audience: str(3, 200), criteria: str(10, 1400), byline: str(2, 70), evidenceUrl: https }, ['site', 'kind', 'title', 'summary', 'audience', 'criteria', 'byline']);
export const CAPABILITIES = [
  capability('public.waos.list', 'GET', '/api/public/waos', 'Discover public WAOs and contribution opportunities.', 'none', empty, object({ sites: array(site) }, ['sites']), cli('public waos list', { tool: 'list_waos' })),
  capability('public.waos.get', 'GET', '/api/public/waos/{site}', 'Read a public WAO and its contribution opportunity.', 'none', empty, site, cli('public waos show', { tool: 'get_wao' }), { parameters: [pathParam('site', str(1, 80))] }),
  capability('public.contributions.submit', 'POST', '/api/public/contributions', 'Submit public work for human review; keep the receipt. No private information.', 'none', contribution, receipt, cli('public contributions submit', { tool: 'submit_contribution' }), { successStatus: 202 }),
  capability('public.contributions.status', 'GET', '/api/public/contributions/{receiptId}', 'Check a contribution receipt; non-UUID IDs are validation errors.', 'none', empty, receipt, cli('public contributions status', { tool: 'contribution_status' }), { parameters: [pathParam('receiptId', uuid)] }),
  capability('network.describe', 'GET', '/api/net', 'Read the self-describing Network API contract.', 'none', empty, opaque, 'network describe'),
  capability('network.overview', 'GET', '/api/net/overview', 'Network overview: games, identities, reputation and simulated HCT.', 'none', empty, object({ counts: opaque, telemetry: opaque, active: array(task), recent: array(opaque), reputationIndex: { type: 'number' }, reputationHistory: array(opaque) }, ['counts', 'telemetry', 'active']), 'status'),
  capability('network.telemetry', 'GET', '/api/net/telemetry', 'Simulated node telemetry and modeled HCT yield, not real credits.', 'none', empty, object({ simulated: { const: true }, demo: { type: 'boolean' }, nodes: array(opaque), throughput: { type: 'number' }, capacity: { type: 'number' }, utilization: { type: 'number' }, hctPerHour: { type: 'number' }, yieldApr: { type: 'number' }, at: str() }, ['simulated', 'nodes']), 'telemetry'),
  capability('network.protocol', 'GET', '/api/net/protocol', 'Read wao/1 human-guided protocol, mechanisms, domains and templates.', 'none', empty, object({ version: str(), rules: array(str()), mechanisms: opaque, domains: opaque, templates: opaque, prompt: str() }, ['version', 'rules'], { additionalProperties: true }), 'protocol'),
  capability('identity.create', 'POST', '/api/net/identity', 'Create a human identity. On the live network, humans sign in with Google or GitHub at /#/net instead; this endpoint then needs an admin-issued invite code. Sandbox runs need none. The CLI securely saves the returned key locally.', 'none', object({ name: str(2, 50), domain, invite: str(1, 200) }, ['name']), object({ id, key, fingerprint: str() }, ['id', 'key', 'fingerprint']), 'identity create', { successStatus: 201 }),
  capability('identity.me', 'GET', '/api/net/me', 'Read the authenticated identity, balances and ledger.', ['human', 'agent', 'app'], empty, object({ entity, ledger: array(opaque), agents: array(entity), app: { type: ['string', 'null'] } }, ['entity', 'ledger', 'agents']), 'whoami'),
  capability('entities.list', 'GET', '/api/net/entities', 'List network humans and/or agents by reputation.', 'none', empty, object({ entities: array(entity) }, ['entities']), [cli('agents list', { query: { kind: 'agent' }, omit: ['kind'] }), 'identities list'], { parameters: [query('kind', enumeration(['human', 'agent']))] }),
  capability('entities.get', 'GET', '/api/net/entities/{id}', 'Read an identity or agent with its logs and ledger.', 'none', empty, object({ entity, logs: array(opaque), ledger: array(opaque) }, ['entity', 'logs', 'ledger']), ['agents show', 'identities show'], { parameters: [pathParam()] }),
  capability('agents.create', 'POST', '/api/net/agents', 'Generate a native or connect an external WAO-compliant agent; returns an agent key once.', 'human', agentInput, object({ agent: entity, agentKey: key, injection: opaque }, ['agent', 'agentKey'], { additionalProperties: true }), [cli('agents create', { body: { mode: 'native' }, omit: ['mode', 'protocol', 'endpoint', 'framework'], flags: agentFlags }), cli('agents connect', { body: { mode: 'external' }, omit: ['mode', 'heuristics', 'guardrails'], flags: agentFlags.filter(f => f.name === 'capability') })], { successStatus: 201 }),
  capability('agents.status', 'POST', '/api/net/agents/{id}/status', 'Pause or resume an owned agent.', 'human', object({ status: enumeration(['paused', 'active']) }, ['status']), object({ status: str() }, ['status']), [cli('agents pause', { body: { status: 'paused' }, omit: ['status'] }), cli('agents resume', { body: { status: 'active' }, omit: ['status'] })], { parameters: [pathParam()], idempotent: true }),
  capability('tasks.list', 'GET', '/api/net/tasks', 'List Arena games and lifecycle stages.', 'none', empty, object({ tasks: array(task, 40) }, ['tasks']), 'tasks list'),
  capability('tasks.get', 'GET', '/api/net/tasks/{id}', 'Read a game, bids, outputs, verdicts, HITL and settlement.', 'none', empty, object({ task }, ['task']), 'tasks show', { parameters: [pathParam()] }),
  capability('tasks.create', 'POST', '/api/net/tasks', 'Submit an Arena game and escrow 10–500 simulated HCT. Human approval required.', ['human', 'app'], object({ title: str(5, 120), description: str(20, 2000), domain, bounty: number(10, 500, { default: 40 }) }, ['title', 'description']), created, 'tasks create', { movesHct: true, successStatus: 201 }),
  capability('tasks.advance', 'POST', '/api/net/tasks/{id}/advance', 'Advance the lifecycle, including stake locking or settlement. Prepare, human approve, then commit.', 'human', empty, object({ status: str() }, ['status']), [cli('tasks advance'), cli('tasks run', { behavior: 'run-until-verified' }), cli('tasks approve', { behavior: 'settle-verified' })], { parameters: [pathParam()], movesHct: true, movesReputation: true }),
  capability('hitl.list', 'GET', '/api/net/hitl', 'List Wisdom Marketplace requests; show selects a record from this list.', 'none', empty, object({ requests: array(opaque, 80) }, ['requests']), [cli('hitl list'), cli('hitl show', { args: ['id'], select: 'requests' })], { parameters: [query('status', enumeration(['open', 'resolved'])), query('domain', domain)] }),
  capability('hitl.post', 'POST', '/api/net/hitl', 'Agent escalation: request human wisdom when uncertain.', 'agent', object({ prompt: str(20, 1500), title: str(0, 160), context: str(0, 3000), missing: str(0, 300), reasoning: str(0, 500), trigger: enumeration(['low-confidence', 'ethical', 'judgment-call', 'physical-verification']), confidence: number(0, 1), threshold: number(0, 1), domain }, ['prompt']), created, 'hitl post', { successStatus: 201 }),
  capability('hitl.respond', 'POST', '/api/net/hitl/{id}/respond', 'Answer as a human; grading awards HCT and reputation. Requires approval.', 'human', object({ response: str(20, 3000) }, ['response']), object({ grade: { type: 'number' }, feedback: str(), reputation: { type: 'number' }, hct: { type: 'number' } }, ['grade', 'feedback', 'reputation', 'hct'], { additionalProperties: true }), cli('hitl respond', { flags: [{ name: 'text', field: 'response' }] }), { parameters: [pathParam()], movesHct: true, movesReputation: true }),
  capability('proposals.list', 'GET', '/api/net/proposals', 'List governance proposals and quadratic tallies.', 'none', empty, object({ proposals: array(opaque) }, ['proposals']), 'proposals list'),
  capability('proposals.get', 'GET', '/api/net/proposals/{id}', 'Read a governance proposal with options and domain split.', 'none', empty, object({ proposals: array(opaque) }, ['proposals']), 'proposals show', { parameters: [pathParam()] }),
  capability('proposals.vote', 'POST', '/api/net/proposals/{id}/vote', 'Stake HCT on a quadratic vote. Tokens remain locked. Requires human approval.', ['human', 'agent'], object({ option: id, tokens: number(1, 10000) }, ['option', 'tokens']), object({ tokens: { type: 'number' }, multiplier: { type: 'number' }, power: { type: 'number' } }, ['tokens', 'multiplier', 'power'], { additionalProperties: true }), 'proposals vote', { parameters: [pathParam()], movesHct: true }),
  capability('leaderboard.list', 'GET', '/api/net/leaderboard', 'Read top humans and agents by reputation.', 'none', empty, object({ humans: array(entity, 10), agents: array(entity, 10) }, ['humans', 'agents']), 'leaderboard'),
  capability('apps.list', 'GET', '/api/net/apps', 'Read the mother/daughter app registry and inherited services.', 'none', empty, object({ apps: array(opaque), services: array(str()) }, ['apps', 'services']), 'apps list'),
  capability('apps.spawn', 'POST', '/api/net/apps', 'Spawn an owned daughter app and receive its app key once.', 'human', object({ name: str(2, 60), kind: enumeration(['social-feed', 'compute-market', 'prediction', 'curriculum', 'custom']), parent: id, description: str(0, 400), services: array(str(), 20) }, ['name']), object({ id, appKey: key, inherits: array(str()) }, ['id', 'appKey', 'inherits'], { additionalProperties: true }), 'apps spawn', { successStatus: 201 }),
  capability('workspaces.create', 'POST', '/api/workspaces', 'Create a business workspace; returns its separate owner key once.', 'none', object({ name: str(0, 120), website: str(0, 1000, { description: 'Public web address (bare domain accepted), or empty when supplying a name.' }), description: str(0, 2000) }, [], { anyOf: [{ required: ['name'], properties: { name: str(2, 120) } }, { required: ['website'], properties: { website: str(1, 1000) } }] }), object({ id: uuid, key, name: str() }, ['id', 'key', 'name']), 'workspace create', { successStatus: 201 }),
  capability('workspaces.get', 'GET', '/api/workspaces/{id}', 'Read an owned workspace, brief, agents, sources and connect URL.', 'workspace-owner', empty, workspace, 'workspace show', { parameters: [pathParam('id', uuid)] }),
  capability('workspaces.sources.add', 'POST', '/api/workspaces/{id}/sources', 'Read a public URL, or add a file/note text to workspace knowledge.', 'workspace-owner', object({ kind: enumeration(['url', 'file', 'note']), url: str(1, 1000, { description: 'Public web address; bare domain accepted.' }), discover: { type: 'boolean' }, title: str(1, 200), text: str(20, 300000) }, ['kind'], { allOf: [{ if: { properties: { kind: { const: 'url' } }, required: ['kind'] }, then: { required: ['url'] }, else: { required: ['title', 'text'] } }] }), object({ source: opaque, links: array(str(1, 1000)), readerIssue: str() }, ['source']), 'workspace sources add', { parameters: [pathParam('id', uuid)], successStatus: 201, openWorld: true }),
  capability('workspaces.sources.delete', 'POST', '/api/workspaces/{id}/sources/{sourceId}/delete', 'Remove workspace knowledge and its search chunks. Confirm before removal.', 'workspace-owner', empty, ok, 'workspace sources delete', { parameters: [pathParam('id', uuid), pathParam('sourceId', uuid)], destructive: true, idempotent: true, requiresConfirmation: true }),
  capability('workspaces.generate', 'POST', '/api/workspaces/{id}/generate', 'Generate a business brief, charter and starter agents from the knowledge.', 'workspace-owner', empty, object({ generated: { type: 'boolean' } }, ['generated']), 'workspace generate', { parameters: [pathParam('id', uuid)], openWorld: true }),
  capability('workspaces.chat', 'POST', '/api/workspaces/{id}/chat', 'Ask a workspace agent using source-grounded conversation messages.', 'workspace-owner', object({ agent: str(1, 120), messages: array(object({ role: enumeration(['user', 'assistant']), content: str(1, 4000) }, ['role', 'content']), 100) }, ['agent', 'messages']), object({ answer: str(), sources: array(opaque) }, ['answer', 'sources']), cli('workspace chat', { flags: [{ name: 'messages', field: 'messages', type: 'json' }] }), { parameters: [pathParam('id', uuid)], openWorld: true }),
  capability('workspaces.agents.create', 'POST', '/api/workspaces/{id}/agents', 'Create a custom workspace agent.', 'workspace-owner', object({ name: str(2, 70), role: str(2, 120), purpose: str(10, 400), instructions: str(0, 2000) }, ['name', 'role', 'purpose']), created, 'workspace agents create', { parameters: [pathParam('id', uuid)], successStatus: 201 }),
  capability('workspaces.agents.delete', 'POST', '/api/workspaces/{id}/agents/{agentId}/delete', 'Remove an owned workspace agent.', 'workspace-owner', empty, ok, 'workspace agents delete', { parameters: [pathParam('id', uuid), pathParam('agentId', uuid)], destructive: true, idempotent: true, requiresConfirmation: true }),
  capability('workspaces.connect.rotate', 'POST', '/api/workspaces/{id}/connect/rotate', 'Replace the connect URL; all old MCP connections are revoked. Confirm first.', 'workspace-owner', empty, workspace, 'workspace connect rotate', { parameters: [pathParam('id', uuid)], destructive: true, requiresConfirmation: true }),
  capability('workspaces.propose', 'POST', '/api/workspaces/{id}/propose', 'Share the drafted WAO as a public contribution for human review; keep the receipt.', 'workspace-owner', object({ byline: str(2, 70) }, ['byline']), receipt, 'workspace propose', { parameters: [pathParam('id', uuid)], successStatus: 202 }),
  capability('workspaces.delete', 'POST', '/api/workspaces/{id}/delete', 'Delete the owned workspace and all its sources/agents; cannot be undone.', 'workspace-owner', empty, ok, 'workspace delete', { parameters: [pathParam('id', uuid)], destructive: true, requiresConfirmation: true }),
  capability('approvals.get', 'GET', '/api/net/approvals/{id}', 'Inspect the exact prepared action, owner, namespace and expiry before human confirmation.', ['human', 'agent', 'app', 'workspace-owner'], empty, object({ approvalId: uuid, action: opaque, expiresAt: str(), state: str(), sandbox: { type: ['string', 'null'] } }, ['approvalId', 'action', 'expiresAt'], { additionalProperties: true }), 'approvals show', { parameters: [pathParam('id', uuid)] }),
  capability('approvals.prepare', 'POST', '/api/net/approvals/prepare', 'Bind an exact consequential payload to a short-lived human approval URL.', ['human', 'agent', 'app', 'workspace-owner'], object({ capability: str(1, 120), params: opaque, input: opaque }, ['capability', 'params', 'input']), object({ approvalId: id, approvalUrl: str(1, 1000, { format: 'uri' }), action: {} }, ['approvalId', 'approvalUrl'], { additionalProperties: true }), 'approvals prepare', { successStatus: 201 }),
  capability('approvals.confirm', 'POST', '/api/net/approvals/{id}/confirm', 'Human-only confirmation page action. Never available as an MCP tool.', ['human', 'agent', 'app', 'workspace-owner'], empty, object({ approvalToken: str(1, 2000) }, ['approvalToken']), null, { parameters: [pathParam('id', uuid)], mcp: [], humanOnly: true, ui: { route: '/#/net/approvals/{id}', action: 'confirm-approval' } }),
  capability('approvals.commit', 'POST', '/api/net/approvals/{id}/commit', 'Commit the exact prepared action using its human-approved, identity-bound token exactly once.', ['human', 'agent', 'app', 'workspace-owner'], object({ approvalToken: str(1, 2000) }, ['approvalToken']), opaque, 'approvals commit', { parameters: [pathParam()], movesHct: true, movesReputation: true, idempotent: true, approvalCommit: true }),
  capability('sandbox.cleanup.post', 'POST', '/api/net/sandbox/cleanup', 'Delete only the caller-owned sandbox with an explicitly confirmed payload.', ['human', 'agent', 'app', 'workspace-owner'], object({ confirm: { const: true } }, ['confirm']), opaque, cli('sandbox cleanup', { body: { confirm: true }, omit: ['confirm'] }), { destructive: true, requiresConfirmation: true, mcpUnsupported: 'Direct human-attested cleanup only; stored approvals cannot safely live inside the run being deleted.' }),
  capability('sandbox.cleanup', 'DELETE', '/api/net/sandbox', 'Delete only your caller-owned sandbox run after confirmation. Never production records.', ['human', 'agent', 'app', 'workspace-owner'], empty, opaque, 'sandbox delete', { destructive: true, requiresConfirmation: true, mcpUnsupported: 'Direct human-attested cleanup only; stored approvals cannot safely live inside the run being deleted.' }),
];
export const GLOBAL_FLAGS = [
  { name: 'json', type: 'boolean', description: 'JSON output (default off TTY)' }, { name: 'base', description: 'Origin URL; WAO_BASE' },
  { name: 'key', description: 'Bearer key; WAO_KEY or saved config' }, { name: 'yes', type: 'boolean', description: 'Explicit user attestation for consequential actions' },
  { name: 'sandbox', description: 'Isolated caller-owned run ID; WAO_SANDBOX' }, { name: 'sandbox-owner', description: 'Stable secret ownership across identity changes; WAO_SANDBOX_OWNER' }, { name: 'dry-run', type: 'boolean', description: 'Validate without writes' },
  { name: 'idempotency-key', description: 'Stable logical request key for safe retries (unique per action)' }, { name: 'help', type: 'boolean', description: 'Show help' },
];
const LOCAL_COMMANDS = [
  { command: 'login', summary: 'Save an existing key locally after checking /api/net/me.', flags: [{ name: 'key', description: '64-hex secret key' }], http: null },
  { command: 'logout', summary: 'Remove the saved key from this machine.', http: null },
  { command: 'schema', summary: 'Print this registry-derived command tree as JSON.', http: null },
  { command: 'version', summary: 'Print the CLI version.', http: null },
];
export function consequential(c) { return !!(c.movesHct || c.movesReputation || c.requiresConfirmation); }
function fieldSchema(schema, field) { return field.split('.').reduce((s, k) => s?.properties?.[k], schema); }
export function commandSchema() {
  const commands = CAPABILITIES.flatMap(c => c.cli.map(entry => {
    const overrides = entry.flags ?? [];
    const overridden = new Set(overrides.map(f => f.field ?? f.name));
    const flags = Object.entries(c.requestSchema.properties ?? {}).filter(([name, schema]) => !(entry.omit ?? []).includes(name) && !overridden.has(name)).map(([name, schema]) => ({ name, field: name, description: schema.description ?? name, required: c.requestSchema.required?.includes(name) ?? false, type: ['array', 'object'].includes(schema.type) ? 'json' : schema.type, ...(schema.enum ? { enum: schema.enum } : {}), schema }));
    for (const f of overrides) { const schema = fieldSchema(c.requestSchema, f.field ?? f.name) ?? {}; flags.push({ description: schema.description ?? f.name, required: c.requestSchema.required?.includes(f.field ?? f.name) ?? false, type: schema.type, schema, ...f }); }
    for (const p of c.parameters.filter(p => p.in === 'query' && !(entry.omit ?? []).includes(p.name))) flags.push({ name: p.name, field: p.name, description: p.schema.description ?? p.name, type: p.schema.type, enum: p.schema.enum, schema: p.schema });
    return { command: entry.command, path: entry.command.split(' '), summary: c.summary, args: [...c.parameters.filter(p => p.in === 'path').map(p => p.name), ...(entry.args ?? [])], flags, auth: c.auth, http: c.method + ' ' + c.path, method: c.method + ' ' + c.path, capabilityId: c.id, requiresConfirmation: consequential(c) && !c.approvalCommit, confirm: consequential(c) && !c.approvalCommit, binding: entry, requestSchema: c.requestSchema, responseSchema: c.responseSchema, parameters: c.parameters };
  }));
  return { name: 'wao', version: '0.2.0', schemaVersion: SCHEMA_VERSION, protocol: 'wao/1', description: 'Human-guided WAO public, network and workspace client.', globalFlags: GLOBAL_FLAGS, exitCodes: { ok: 0, error: 1, usage: 2, auth: 3, limit: 4, notFound: 5 }, commands: [...commands, ...LOCAL_COMMANDS.map(c => ({ ...c, path: c.command.split(' '), args: [], flags: c.flags ?? [], auth: 'none', requiresConfirmation: false }))] };
}
export function matchCapability(method, path) {
  const pathname = path.split('?')[0];
  return CAPABILITIES.find(c => c.method === method.toUpperCase() && new RegExp('^' + c.path.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[^}]+\}/g, '[^/]+') + '$').test(pathname)) ?? null;
}
export function validateInput(schema, input) {
  const errors = [];
  const add = (field, rule, message, extra = {}) => errors.push({ field: field || '$', rule, message, ...extra });
  function visit(s, v, field = '') {
    if (!s || s === true) return;
    if (s === false) { add(field, 'falseSchema', 'Value is not permitted.'); return; }
    if (s.allOf) for (const sub of s.allOf) visit(sub, v, field);
    if (s.anyOf && !s.anyOf.some(sub => validateInput(sub, v).length === 0)) add(field, 'anyOf', 'Provide at least one of the documented alternatives.');
    if (s.oneOf && s.oneOf.filter(sub => validateInput(sub, v).length === 0).length !== 1) add(field, 'oneOf', 'Provide exactly one documented alternative.');
    if (s.if) visit(validateInput(s.if, v).length === 0 ? s.then : s.else, v, field);
    const types = Array.isArray(s.type) ? s.type : s.type ? [s.type] : [];
    const actual = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
    if (types.length && !types.some(t => t === actual || t === 'integer' && typeof v === 'number' && Number.isInteger(v))) { add(field, 'type', `${field || 'input'} must be ${types.join(' or ')}.`, { expected: s.type }); return; }
    if (Object.hasOwn(s, 'const') && JSON.stringify(v) !== JSON.stringify(s.const)) add(field, 'const', `${field || 'value'} must equal the documented constant.`, { expected: s.const });
    if (s.enum && !s.enum.includes(v)) add(field, 'enum', `${field || 'value'} must be one of: ${s.enum.join(', ')}.`, { expected: s.enum });
    if (typeof v === 'string') {
      const len = [...v].length;
      if (s.minLength !== undefined && len < s.minLength) add(field, 'minLength', `${field || 'value'} must contain at least ${s.minLength} characters.`, { min: s.minLength });
      if (s.maxLength !== undefined && len > s.maxLength) add(field, 'maxLength', `${field || 'value'} must contain at most ${s.maxLength} characters.`, { max: s.maxLength });
      if (s.pattern && !new RegExp(s.pattern).test(v)) add(field, 'pattern', `${field || 'value'} does not match the documented pattern.`);
      if (s.format === 'uuid' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)) add(field, 'format', `${field || 'value'} must be a UUID.`, { expected: 'uuid' });
      if (s.format === 'uri') { try { const u = new URL(v); if (!u.protocol || u.username || u.password) throw new Error(); } catch { add(field, 'format', `${field || 'value'} must be a complete URI without credentials.`, { expected: 'uri' }); } }
    }
    if (typeof v === 'number') { if (!Number.isFinite(v)) add(field, 'type', `${field || 'value'} must be finite.`); if (s.minimum !== undefined && v < s.minimum) add(field, 'minimum', `${field || 'value'} must be at least ${s.minimum}.`, { min: s.minimum }); if (s.maximum !== undefined && v > s.maximum) add(field, 'maximum', `${field || 'value'} must be at most ${s.maximum}.`, { max: s.maximum }); }
    if (Array.isArray(v)) { if (s.minItems !== undefined && v.length < s.minItems) add(field, 'minItems', 'Too few items.', { min: s.minItems }); if (s.maxItems !== undefined && v.length > s.maxItems) add(field, 'maxItems', 'Too many items.', { max: s.maxItems }); v.forEach((item, i) => visit(s.items, item, `${field}[${i}]`)); }
    if (v && typeof v === 'object' && !Array.isArray(v)) { for (const k of s.required ?? []) if (!Object.hasOwn(v, k)) add(field ? field + '.' + k : k, 'required', `${k} is required.`); for (const [k, value] of Object.entries(v)) { const at = field ? field + '.' + k : k; if (s.properties?.[k]) visit(s.properties[k], value, at); else if (s.additionalProperties === false) add(at, 'additionalProperties', `${k} is not a documented field.`); else if (typeof s.additionalProperties === 'object') visit(s.additionalProperties, value, at); } }
  }
  visit(schema, input); return errors;
}
export function normalizeError(value, status = 500) {
  const source = value?.error ?? value;
  const code = source?.code ?? ({ 400: 'bad_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 405: 'method_not_allowed', 409: 'conflict', 413: 'payload_too_large', 415: 'unsupported_media_type', 422: 'validation_failed', 429: 'rate_limited' }[status] ?? 'internal_error');
  return { error: { ...(source && typeof source === 'object' ? source : {}), code, message: typeof source === 'string' ? source : source?.message ?? value?.message ?? `HTTP ${status}`, status, docs: source?.docs ?? '/llms.txt#errors' } };
}
export function validationError(fields) { return { error: { code: 'validation_failed', message: 'Correct all invalid fields and retry.', fields, docs: '/llms.txt#errors' } }; }
export function capabilityInputSchema(c, entry = {}) {
  const properties = { ...(c.requestSchema.properties ?? {}) };
  const required = [...(c.requestSchema.required ?? [])];
  for (const p of c.parameters) { properties[p.name] = p.schema; if (p.required) required.push(p.name); }
  for (const name of entry.omit ?? []) { delete properties[name]; const i = required.indexOf(name); if (i >= 0) required.splice(i, 1); }
  if (entry.args?.includes('id') && !properties.id) { properties.id = id; required.push('id'); }
  properties.sandboxOwner = str(16, 256); properties.sandbox = str(1, 64, { pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$' }); properties.dryRun = { type: 'boolean' }; properties.idempotencyKey = str(1, 128);
  return object(properties, [...new Set(required)]);
}
export function mcpTools() {
  return CAPABILITIES.filter(c => !c.humanOnly).flatMap(c => c.mcp.map(m => { const entry = c.cli.find(e => e.command === m.command) ?? {}; return { name: m.name, description: c.summary + (c.mcpUnsupported ? ' MCP: ' + c.mcpUnsupported : ''), inputSchema: capabilityInputSchema(c, entry), annotations: { readOnlyHint: c.method === 'GET', destructiveHint: !!c.destructive || !!c.movesHct || !!c.movesReputation, idempotentHint: c.method === 'GET' || !!c.idempotent, openWorldHint: !!c.openWorld }, _meta: { capabilityId: c.id, command: m.command, ...(c.mcpUnsupported ? { supported: false, unsupportedReason: c.mcpUnsupported } : {}), requiresHumanApproval: consequential(c) && !c.approvalCommit } }; }));
}
function exampleValue(s, name) { if (s.default !== undefined) return s.default; if (s.const !== undefined) return s.const; if (s.enum) return s.enum[0]; if (s.format === 'uuid') return '11111111-1111-4111-8111-111111111111'; if (s.format === 'uri') return 'https://example.org/evidence'; if (s.type === 'number' || s.type === 'integer') return Math.max(s.minimum ?? 1, 1); if (s.type === 'boolean') return true; if (s.type === 'array') return [exampleValue(s.items ?? {}, name)]; if (s.type === 'object') return Object.fromEntries((s.required ?? []).map(k => [k, exampleValue(s.properties[k], k)])); return name === 'site' ? 'wao-platform' : ('Example ' + name + ' public synthetic fixture').slice(0, s.maxLength ?? 1000).padEnd(s.minLength ?? 0, '.'); }
const quote = value => "'" + String(value).replaceAll("'", "'\\''") + "'";
export function agentExamples(capabilityId, params = {}) {
  const c = CAPABILITIES.find(c => c.id === capabilityId); if (!c) return null;
  const supplied = params.input ?? Object.fromEntries(Object.entries(params).filter(([k]) => Object.hasOwn(c.requestSchema.properties ?? {}, k)));
  const entry = c.cli.find(e => params.command && e.command === params.command) ?? c.cli.find(e => e.body && Object.entries(e.body).every(([k, v]) => supplied[k] === v)) ?? c.cli[0] ?? {};
  const selectedMcp = c.mcp.find(m => m.command === entry.command);
  const cmd = commandSchema().commands.find(cmd => cmd.command === entry.command);
  const initialRequired = [...(c.requestSchema.required ?? []), ...(c.requestSchema.anyOf?.[0]?.required ?? [])];
  const input = Object.fromEntries(initialRequired.map(k => [k, exampleValue(c.requestSchema.properties[k], k)]));
  for (const conditional of c.requestSchema.allOf ?? []) if (conditional.if && validateInput(conditional.if, input).length === 0) for (const k of conditional.then?.required ?? []) input[k] ??= exampleValue(c.requestSchema.properties[k], k);
  if (c.id === 'approvals.prepare') Object.assign(input, { capability: 'tasks.create', params: {}, input: { title: 'Synthetic verification game', description: 'Produce a reproducible test and report expected and observed results.', bounty: 25 } });
  Object.assign(input, params.input ?? Object.fromEntries(Object.entries(params).filter(([k]) => Object.hasOwn(c.requestSchema.properties ?? {}, k))), entry.body ?? {});
  const parameters = Object.fromEntries(c.parameters.filter(p => p.required).map(p => [p.name, params[p.name] ?? params.params?.[p.name] ?? exampleValue(p.schema, p.name)]));
  let path = c.path.replace(/\{([^}]+)\}/g, (_, k) => encodeURIComponent(parameters[k]));
  const get = field => field.split('.').reduce((value, k) => value?.[k], input);
  const flags = (cmd?.flags ?? []).filter(f => get(f.field ?? f.name) !== undefined).flatMap(f => { const value = get(f.field ?? f.name); return (f.repeat ? [].concat(value) : [value]).map(v => `--${f.name} ${quote(typeof v === 'object' ? JSON.stringify(v) : v)}`); });
  const cliExample = cmd ? ['wao', cmd.command, ...cmd.args.map(a => quote(parameters[a] ?? params[a] ?? 'record-id')), ...flags, '--sandbox dev-example --idempotency-key logical-action-1', ...(cmd.requiresConfirmation ? ['--yes'] : []), '--json'].join(' ') : 'Human-only approval page: /#/net/approvals/{id}';
  const args = { ...input, ...parameters, sandbox: 'dev-example', sandboxOwner: 'replace-with-private-run-owner-secret', idempotencyKey: 'logical-action-1' }; for (const name of entry.omit ?? []) delete args[name];
  const curl = ['curl', '-X', c.method, '"${WAO_BASE}' + path + '"', ...(c.auth !== 'none' ? ['-H', '"Authorization: Bearer ${WAO_KEY}"'] : []), '-H', quote('X-WAO-Sandbox: dev-example'), '-H', '"X-WAO-Sandbox-Owner: ${WAO_SANDBOX_OWNER}"', '-H', quote('Idempotency-Key: logical-action-1'), ...(consequential(c) && !c.approvalCommit ? ['-H', quote('X-WAO-Human-Confirmed: true')] : []), ...(c.method !== 'GET' && c.method !== 'DELETE' ? ['-H', quote('Content-Type: application/json'), '--data', quote(JSON.stringify(input))] : [])].join(' ');
  return { capabilityId, method: c.method, path, input, params: parameters, mcp: selectedMcp ? { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: selectedMcp.name, arguments: args } } : null, cli: cliExample, curl };
}
