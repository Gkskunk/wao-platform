import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { webcrypto } from 'node:crypto';
const root = dirname(dirname(fileURLToPath(import.meta.url)));
let temporary, api, view, intentions;
const originals = {};
before(async () => {
  temporary = await mkdtemp(join(root, 'tests/.network-ui-client-'));
  for (const name of ['fetch', 'window', 'localStorage', 'location', 'crypto']) originals[name] = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  globalThis.window = new EventTarget();
  const storage = new Map([['wao-net-identity', JSON.stringify({ id: 'h1', key: 'a'.repeat(64), name: 'Human', fingerprint: 'f'.repeat(64) })]]);
  globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  globalThis.location = { search: '?sandbox=network-ui-run', hash: '#/net' };
  await build({ entryPoints: [join(root, 'team/net-api.ts'), join(root, 'team/netview.tsx'), join(root, 'team/intentions-view.tsx')], outdir: temporary, bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic', loader: { '.css': 'empty' } });
  api = await import(pathToFileURL(join(temporary, 'net-api.js')));
  view = await import(pathToFileURL(join(temporary, 'netview.js')));
  intentions = await import(pathToFileURL(join(temporary, 'intentions-view.js')));
});
after(async () => {
  await rm(temporary, { recursive: true, force: true });
  for (const [name, descriptor] of Object.entries(originals)) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; }
});
test('unknown network routes reject before loading; detail routes are exact', () => {
  for (const route of ['does-not-exist', 'apps/nope', 'market/h1/extra', 'gov/', 'approvals', 'arena//oops', 'intentions/', 'intentions/not-a-game-id', 'intentions/gi_0123456789abcdef0123456789abcdef/extra']) assert.equal(api.networkRoute(route), null, route);
  for (const route of ['', 'agents/a1', 'arena/t1', 'market/h1', 'gov/p1', 'apps', 'approvals/11111111-1111-4111-8111-111111111111', 'intentions', 'intentions/gi_0123456789abcdef0123456789abcdef']) assert.ok(api.networkRoute(route), route);
  assert.deepEqual(api.networkRoute('intentions/gi_0123456789ABCDEF0123456789ABCDEF'), { view: 'intentions', selected: 'gi_0123456789abcdef0123456789abcdef' });
});
test('Game of Intentions helpers parse links, dedupe tags and validate sealed declarations', () => {
  const id = 'gi_0123456789abcdef0123456789abcdef';
  assert.equal(api.parseIntentionId(id), id);
  assert.equal(api.parseIntentionId(id.toUpperCase()), id);
  assert.equal(api.parseIntentionId(`https://wao-platform-team.pages.dev/#/net/intentions/${id}`), id);
  assert.equal(api.parseIntentionId(`https://wao-platform-team.pages.dev/#/net/intentions/${id}?sandbox=run1`), id);
  assert.equal(api.parseIntentionId(''), null);
  assert.equal(api.parseIntentionId('https://example.com/#/net/intentions/gi_short'), null);

  assert.deepEqual(intentions.parseTags(' MCP, cloudflare-d1 , mcp, , a, b, c, d, e, f, g '), ['MCP', 'cloudflare-d1', 'a', 'b', 'c', 'd', 'e', 'f']);

  assert.match(intentions.buildDeclarationPayload([{ text: '', tags: '', stake: '' }], [{ text: '  ', tags: '', stake: '' }], '').error, /at least one/);
  assert.match(intentions.buildDeclarationPayload([{ text: 'ab', tags: '', stake: '' }], [], '').error, /at least 3/);
  assert.match(intentions.buildDeclarationPayload(Array.from({ length: 9 }, (_, i) => ({ text: `Seeking item ${i + 1}`, tags: '', stake: '' })), [], '').error, /at most 8/);
  assert.match(intentions.buildDeclarationPayload([{ text: 'Valid seeking item', tags: '', stake: '' }], [], 'x'.repeat(501)).error, /500/);

  const built = intentions.buildDeclarationPayload(
    [{ text: '  Need Cloudflare D1 audit  ', tags: 'mcp, Cloudflare-D1, mcp', stake: ' 40 HCT ' }, { text: '', tags: '', stake: '' }],
    [{ text: 'React UI accessibility review', tags: 'react, a11y', stake: '' }],
    '  Escrow via Arena  ',
  );
  assert.equal(built.error, undefined);
  assert.deepEqual(built.payload, {
    seeking: [{ text: 'Need Cloudflare D1 audit', tags: ['mcp', 'Cloudflare-D1'], stake: '40 HCT' }],
    offering: [{ text: 'React UI accessibility review', tags: ['react', 'a11y'] }],
    stakes: 'Escrow via Arena',
  });
});
test('confidence uses all three comparators with explanatory text', () => {
  assert.deepEqual(api.confidenceStatus(.8, .75), { comparator: '≥', label: 'meets threshold' });
  assert.deepEqual(api.confidenceStatus(.75, .75), { comparator: '=', label: 'meets threshold' });
  assert.deepEqual(api.confidenceStatus(.5, .75), { comparator: '<', label: 'below threshold' });
});
test('blank/whitespace identity and key submissions have explicit errors', () => {
  for (const blank of ['', '   ']) { assert.match(view.validateIdentityForm('new', blank), /2–50/); assert.match(view.validateIdentityForm('import', blank), /64-character/); }
  assert.equal(view.validateIdentityForm('new', 'Ada'), '');
  assert.equal(view.validateIdentityForm('import', 'a'.repeat(64)), '');
});
test('reads preserve sandbox and identity, with no approval attestation', async () => {
  let call;
  globalThis.fetch = async (url, options) => { call = { url, options }; return Response.json({ entity: { id: 'h1' } }); };
  await api.net('/me');
  assert.equal(call.url, '/api/net/me');
  const headers = new Headers(call.options.headers);
  assert.equal(headers.get('X-WAO-Sandbox'), 'network-ui-run');
  assert.equal(headers.get('Authorization'), 'Bearer ' + 'a'.repeat(64));
  assert.equal(headers.get('X-WAO-Human-Confirmed'), null);
  assert.equal(headers.get('Idempotency-Key'), null);
});
test('approved writes attest human approval, refresh state, and use fresh logical keys', async () => {
  const calls = []; let changes = 0;
  const listen = () => ++changes; window.addEventListener('wao-net-change', listen);
  globalThis.fetch = async (url, options) => { calls.push(options); return Response.json({ power: 4 }); };
  await api.net('/proposals/p1/vote', { option: 'yes', tokens: 16 }, true, { humanConfirmed: true });
  await api.net('/proposals/p1/vote', { option: 'yes', tokens: 16 }, true, { humanConfirmed: true });
  assert.equal(calls[0].headers['X-WAO-Human-Confirmed'], 'true');
  assert.notEqual(calls[0].headers['Idempotency-Key'], calls[1].headers['Idempotency-Key']);
  await api.net('/proposals/p1/vote', { option: 'yes', tokens: 16 }, true, { humanConfirmed: true, idempotencyKey: 'retry-original' });
  assert.equal(calls[2].headers['Idempotency-Key'], 'retry-original');
  assert.equal(changes, 3); window.removeEventListener('wao-net-change', listen);
});
test('shared registry prevents malformed payload HTTP writes with all validation fields', async () => {
  let calls = 0; globalThis.fetch = async () => { ++calls; return Response.json({}); };
  await assert.rejects(api.net('/tasks', { title: '', description: '', bounty: 1 }), error => error.status === 422 && /title/.test(error.message) && /description/.test(error.message) && /bounty/.test(error.message));
  assert.equal(calls, 0);
});
test('structured API errors preserve human-readable messages and fields', async () => {
  globalThis.fetch = async () => Response.json({ error: { code: 'validation_failed', message: 'Correct all fields.', fields: [{ message: 'Bad option.' }, { message: 'Insufficient stake.' }] } }, { status: 422 });
  await assert.rejects(api.net('/me'), /Correct all fields\. Bad option\. Insufficient stake\./);
});
test('stalled response and stalled JSON body both have bounded errors', async () => {
  globalThis.fetch = () => new Promise(() => {});
  await assert.rejects(api.net('/me', undefined, true, { timeoutMs: 15 }), /timed out/);
  globalThis.fetch = async () => new Response(new ReadableStream({ start() {} }), { headers: { 'Content-Type': 'application/json' } });
  await assert.rejects(api.net('/me', undefined, true, { timeoutMs: 15 }), /timed out/);
});
test('identity-key import uses bounded sandbox-aware client with supplied key', async () => {
  let headers; globalThis.fetch = async (_, options) => { headers = new Headers(options.headers); return Response.json({ entity: {} }); };
  await api.net('/me', undefined, false, { key: 'b'.repeat(64) });
  assert.equal(headers.get('Authorization'), 'Bearer ' + 'b'.repeat(64));
  assert.equal(headers.get('X-WAO-Sandbox'), 'network-ui-run');
});

test('GET is bounded at 15s while live AI POST actions get a 120s budget', async () => {
  const originalTimer = globalThis.setTimeout; const budgets = [];
  globalThis.setTimeout = (callback, ms, ...args) => { budgets.push(ms); return originalTimer(callback, ms, ...args); };
  globalThis.fetch = async () => Response.json({ status: 'designed' });
  try {
    await api.net('/me'); assert.ok(budgets.includes(15000)); budgets.length = 0;
    await api.net('/tasks/task1/advance', {}, true, { humanConfirmed: true }); assert.ok(budgets.includes(120000)); assert.ok(!budgets.includes(12000));
    const owner = new Headers(api.sandboxHeaders()).get('X-WAO-Sandbox-Owner'); assert.ok(owner.length >= 16); assert.equal(new Headers(api.sandboxHeaders()).get('X-WAO-Sandbox-Owner'), owner);
  } finally { globalThis.setTimeout = originalTimer; }
});
