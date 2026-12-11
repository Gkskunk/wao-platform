import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CAPABILITIES, matchCapability, validateInput, commandSchema, mcpTools, agentExamples, consequential } from '../team/capabilities.mjs';
import { discoveryResponse, discoveryDocuments, openApi, capabilityManifest, networkDescriptor, llmsText } from '../team/discovery.mjs';
import { publicManifest, publicTools } from '../team/participation.mjs';
import { generate } from '../scripts/generate-contracts.mjs';
import { COMMANDS, CAPABILITIES as EMBEDDED } from '../cli/wao.mjs';

const base = 'https://contract.test';
const make = (path, method = 'GET') => new Request(base + path, { method });

test('each registry action has an exact REST method/path, schemas, UI metadata and CLI/MCP parity', () => {
  const ids = new Set(), toolNames = new Set(), commands = new Set();
  for (const c of CAPABILITIES) {
    assert.ok(!ids.has(c.id), c.id); ids.add(c.id);
    assert.ok(c.path.startsWith('/api/')); assert.equal(c.requestSchema.type, 'object'); assert.equal(c.responseSchema.type, 'object');
    assert.ok(c.ui.route && c.ui.action, c.id);
    const placeholders = [...c.path.matchAll(/\{([^}]+)\}/g)].map(m => m[1]);
    assert.deepEqual(placeholders, c.parameters.filter(p => p.in === 'path').map(p => p.name));
    const concrete = c.path.replace(/\{[^}]+\}/g, 'record-id'); assert.equal(matchCapability(c.method, concrete)?.id, c.id);
    if (c.humanOnly) { assert.equal(c.mcp.length, 0); continue; }
    assert.ok(c.cli.length > 0, c.id); assert.equal(c.mcp.length, c.cli.length);
    for (const cli of c.cli) { assert.ok(!commands.has(cli.command), cli.command); commands.add(cli.command); assert.ok(c.mcp.some(t => t.command === cli.command)); }
    for (const m of c.mcp) { assert.ok(!toolNames.has(m.name), m.name); toolNames.add(m.name); }
  }
  assert.equal(matchCapability('GET', '/api/nope'), null); assert.equal(matchCapability('GET', '/api/net/tasks/a/extra'), null); assert.equal(matchCapability('GET', '/api/netx'), null);
});

test('all contribution errors are collected, including unknown fields and URI credentials', () => {
  const c = CAPABILITIES.find(c => c.id === 'public.contributions.submit');
  const errors = validateInput(c.requestSchema, { title: 'x', summary: 'short', evidenceUrl: 'https://user:pass@example.org/', unexpected: true });
  assert.ok(errors.some(e => e.field === 'title' && e.rule === 'minLength'));
  assert.ok(errors.some(e => e.field === 'summary' && e.rule === 'minLength'));
  assert.ok(errors.some(e => e.field === 'site' && e.rule === 'required'));
  assert.ok(errors.some(e => e.field === 'evidenceUrl' && e.rule === 'format'));
  assert.ok(errors.some(e => e.field === 'unexpected' && e.rule === 'additionalProperties'));
  assert.ok(errors.length >= 9);
});

test('UUID, numeric bounds, nested arrays and conditional workspace/webhook inputs validate', () => {
  const receipt = CAPABILITIES.find(c => c.id === 'public.contributions.status').parameters[0].schema;
  assert.ok(validateInput(receipt, 'not-uuid').some(e => e.rule === 'format'));
  assert.deepEqual(validateInput(receipt, '11111111-1111-4111-8111-111111111111'), []);
  const vote = CAPABILITIES.find(c => c.id === 'proposals.vote'); assert.ok(validateInput(vote.requestSchema, { option: 'yes', tokens: 10001 }).some(e => e.rule === 'maximum'));
  const agent = CAPABILITIES.find(c => c.id === 'agents.create'); assert.ok(validateInput(agent.requestSchema, { name: 'Agent', protocol: 'webhook' }).some(e => e.field === 'endpoint'));
  assert.ok(validateInput(agent.requestSchema, { name: 'Agent', heuristics: { riskTolerance: -1 }, guardrails: [4] }).some(e => e.field === 'guardrails[0]'));
  const workspace = CAPABILITIES.find(c => c.id === 'workspaces.create'); assert.ok(validateInput(workspace.requestSchema, {}).some(e => e.rule === 'anyOf'));
  const sources = CAPABILITIES.find(c => c.id === 'workspaces.sources.add'); assert.ok(validateInput(sources.requestSchema, { kind: 'file', text: 'a'.repeat(30) }).some(e => e.field === 'title'));
});

test('every generated write example is schema-valid and shell variable interpolation works', () => {
  for (const c of CAPABILITIES) {
    const examples = agentExamples(c.id); assert.deepEqual(validateInput(c.requestSchema, examples.input), [], c.id);
    assert.ok(examples.curl.includes('"${WAO_BASE}'), c.id); assert.ok(!examples.curl.includes("'${WAO_BASE}"));
    if (!c.humanOnly) assert.equal(examples.mcp.params.name, c.mcp[0].name);
  }
  assert.equal(agentExamples('missing'), null);
  const supplied = agentExamples('tasks.create', { input: { title: 'Real synthetic title', description: 'A complete synthetic description for a reproducible test.', bounty: 25 } });
  assert.equal(supplied.input.bounty, 25); assert.ok(supplied.cli.includes('--bounty')); assert.ok(supplied.cli.includes('--yes'));
});

test('CLI registry is embedded and schema/tools retain accurate safety metadata', () => {
  assert.deepEqual(EMBEDDED, CAPABILITIES);
  assert.deepEqual(COMMANDS, commandSchema().commands);
  for (const c of CAPABILITIES) for (const entry of c.cli) {
    const cmd = COMMANDS.find(cmd => cmd.command === entry.command); assert.equal(cmd.requiresConfirmation, consequential(c) && !c.approvalCommit);
    const tool = mcpTools().find(t => t.name === c.mcp.find(m => m.command === entry.command).name);
    assert.equal(tool.annotations.readOnlyHint, c.method === 'GET');
    assert.equal(tool.annotations.idempotentHint, c.method === 'GET' || !!c.idempotent);
  }
  assert.ok(!mcpTools().some(t => /confirm/.test(t.name)));
  for (const flag of ['sandbox', 'sandbox-owner', 'dry-run', 'idempotency-key']) assert.ok(commandSchema().globalFlags.some(f => f.name === flag));
});

test('OpenAPI 3.1, network descriptor, public tools and manifest derive from registry schemas', () => {
  const api = openApi(base), manifest = capabilityManifest(base), descriptor = networkDescriptor(base);
  assert.equal(api.openapi, '3.1.0'); assert.equal(api.jsonSchemaDialect, 'https://json-schema.org/draft/2020-12/schema');
  for (const c of CAPABILITIES) {
    const op = api.paths[c.path][c.method.toLowerCase()]; assert.equal(op.operationId, c.id); assert.deepEqual(op['x-wao-auth'], c.auth);
    assert.deepEqual(api.components.schemas[c.id.replaceAll('.', '_') + '_Request'], c.requestSchema);
    assert.deepEqual(api.components.schemas[c.id.replaceAll('.', '_') + '_Response'], c.responseSchema);
    if (c.path.startsWith('/api/net')) assert.ok(descriptor.endpoints.some(e => e.method === c.method && e.path === c.path && e.movesHct === c.movesHct));
  }
  assert.deepEqual(manifest.mcp.tools, publicTools);
  for (const t of publicTools) { const c = CAPABILITIES.find(c => c.id === t._meta.capabilityId); assert.deepEqual(t.inputSchema.properties, { ...c.requestSchema.properties, ...Object.fromEntries(c.parameters.map(p => [p.name, p.schema])) }); }
  const original = publicManifest(base);
  for (const field of ['schemaVersion', 'site', 'mode', 'auth', 'guide', 'api', 'business']) assert.deepEqual(manifest[field], original[field]);
  for (const field of ['resources', 'resourceTemplates', 'prompts']) assert.deepEqual(manifest.mcp[field], original.mcp[field]);
  assert.deepEqual(manifest.network.mcp.tools, mcpTools());
});

test('all discovery files have real content-types, HEAD and method errors rather than app shells', async () => {
  const expected = { '/openapi.json': 'application/json', '/wao-cli.json': 'application/json', '/api/net': 'application/json', '/llms.txt': 'text/plain', '/llms-full.txt': 'text/plain', '/AGENTS.md': 'text/markdown', '/robots.txt': 'text/plain', '/sitemap.xml': 'application/xml', '/manifest.json': 'application/json' };
  for (const [path, type] of Object.entries(expected)) {
    const response = discoveryResponse(make(path)); assert.equal(response.status, 200); assert.ok(response.headers.get('Content-Type').startsWith(type)); assert.ok((await response.text()).length > 20);
    const head = discoveryResponse(make(path, 'HEAD')); assert.equal(await head.text(), '');
    const wrong = discoveryResponse(make(path, 'POST')); assert.equal(wrong.status, 405); assert.equal(wrong.headers.get('Allow'), 'GET, HEAD'); assert.equal((await wrong.json()).error.code, 'method_not_allowed');
  }
  assert.equal(discoveryResponse(make('/not-owned')), null);
  const docs = discoveryDocuments(base); assert.ok(docs['/robots.txt'].includes('Sitemap: ' + base)); assert.ok(docs['/sitemap.xml'].includes(base + '/llms.txt'));
});

test('agent guide documents every write, auth, sandbox, limits, errors and approval boundary', () => {
  const text = llmsText(base, true);
  for (const c of CAPABILITIES.filter(c => c.method !== 'GET')) assert.ok(text.includes(c.path), c.path);
  for (const term of ['wao/1', 'simulated', 'X-WAO-Sandbox-Owner', 'Idempotency-Key', 'RateLimit-', 'Retry-After', 'workspace owner key', 'approvalToken', 'biometric', 'receiptId', 'human_confirmation_required', 'NODE_USE_ENV_PROXY=1', 'get_business_brief', 'search_business_knowledge', 'list_agents', 'ask_agent', 'do not participate in public Arena games']) assert.ok(text.includes(term), term);
});

test('generation is reproducible and --check detects tampered embedded registry and discovery artifacts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wao-drift-'));
  try {
    await mkdir(join(dir, 'cli')); await mkdir(join(dir, 'team'));
    await writeFile(join(dir, 'team/capabilities.mjs'), await readFile(new URL('../team/capabilities.mjs', import.meta.url)));
    await writeFile(join(dir, 'cli/wao.mjs'), await readFile(new URL('../cli/wao.mjs', import.meta.url)));
    await generate({ baseDir: dir }); await generate({ baseDir: dir, check: true });
    await writeFile(join(dir, 'cli/contracts.json'), '{}\n'); await assert.rejects(generate({ baseDir: dir, check: true }), /drifted/);
    await generate({ baseDir: dir });
    const cli = await readFile(join(dir, 'cli/wao.mjs'), 'utf8'); await writeFile(join(dir, 'cli/wao.mjs'), cli.replace("export const SCHEMA_VERSION", 'const DRIFT') .replace("const SCHEMA_VERSION = '2020-12';", "const SCHEMA_VERSION = 'wrong';"));
    await assert.rejects(generate({ baseDir: dir, check: true }), /drifted/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
