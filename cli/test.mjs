// Offline tests for the wao CLI: argument parsing, schema/handler coverage, and end-to-end
// behaviour against a local mock of /api/net (no real network data is touched).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COMMANDS, HANDLERS, parseArgs } from './wao.mjs';

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('ok -', name); };

await test('parseArgs handles values, booleans, repeats and --no-', () => {
  const { flags, positional } = parseArgs(['tasks', 'run', 'x1', '--json', '--capability', 'a', '--capability=b', '--no-color', '-y', '--tokens', '9']);
  assert.deepEqual(positional, ['tasks', 'run', 'x1']);
  assert.equal(flags.json, true); assert.deepEqual(flags.capability, ['a', 'b']); assert.equal(flags.color, false); assert.equal(flags.yes, true); assert.equal(flags.tokens, '9');
});
await test('every command in the schema has a handler', () => {
  for (const c of COMMANDS) assert.ok(HANDLERS[c.path.join(' ')], 'missing handler: ' + c.path.join(' '));
});

// Mock network
const calls = [];
const server = createServer((req, res) => {
  let body = ''; req.on('data', d => (body += d)); req.on('end', () => {
    calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : null });
    const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.url === '/api/net/identity') return send(201, { id: 'h_test', key: 'a'.repeat(64), fingerprint: 'abc' });
    if (req.url === '/api/net/me') return req.headers.authorization ? send(200, { entity: { id: 'h_test', name: 'T', kind: 'human', hct: 100, locked: 0, reputation: 10, multiplier: 1.048 }, ledger: [], agents: [] }) : send(401, { error: 'Create or open your WAO identity first.' });
    if (req.url === '/api/net/tasks' && req.method === 'POST') return send(201, { id: 't1' });
    if (req.url.startsWith('/api/net/proposals/p1/vote')) return send(200, { tokens: 9, multiplier: 1.048, power: 3.144 });
    if (req.url === '/api/net/tasks/missing') return send(404, { error: 'Task not found.' });
    if (req.url === '/api/net/hitl' && req.method === 'POST') return req.headers.authorization ? send(201, { id: 'h1' }) : send(401, { error: 'no' });
    send(404, { error: 'Unknown network endpoint.' });
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const cfgDir = mkdtempSync(join(tmpdir(), 'wao-test-'));
const run = (args, env = {}) => new Promise(resolve => execFile(process.execPath, [new URL('./wao.mjs', import.meta.url).pathname, ...args],
  { env: { ...process.env, WAO_BASE: base, WAO_CONFIG_DIR: cfgDir, WAO_KEY: '', ...env } },
  (err, stdout) => resolve({ code: err ? err.code : 0, out: stdout.trim() ? JSON.parse(stdout.trim()) : null })));

await test('unauthenticated whoami exits 3 with JSON error', async () => {
  const r = await run(['whoami', '--json']); assert.equal(r.code, 3); assert.equal(r.out.ok, false);
});
await test('identity create saves the key with 0600 permissions', async () => {
  const r = await run(['identity', 'create', '--name', 'Test', '--json']); assert.equal(r.code, 0); assert.equal(r.out.data.id, 'h_test');
  assert.equal(statSync(join(cfgDir, 'config.json')).mode & 0o777, 0o600);
});
await test('saved key is sent on authenticated calls', async () => {
  const r = await run(['whoami', '--json']); assert.equal(r.code, 0); assert.equal(calls.at(-1).auth, 'Bearer ' + 'a'.repeat(64));
});
await test('tasks create refuses without --yes (human-guided gate) and sends nothing', async () => {
  const before = calls.length;
  const r = await run(['tasks', 'create', '--title', 'Hello', '--description', 'x'.repeat(30), '--json']);
  assert.equal(r.code, 2); assert.equal(r.out.details.needsConfirmation, true); assert.equal(calls.length, before);
});
await test('tasks create with --yes posts the escrowed task', async () => {
  const r = await run(['tasks', 'create', '--title', 'Hello', '--description', 'x'.repeat(30), '--bounty', '25', '--yes', '--json']);
  assert.equal(r.code, 0); assert.equal(calls.at(-1).body.bounty, 25);
});
await test('quadratic vote requires --yes and reports power', async () => {
  assert.equal((await run(['proposals', 'vote', 'p1', '--option', 'yes', '--tokens', '9', '--json'])).code, 2);
  const r = await run(['proposals', 'vote', 'p1', '--option', 'yes', '--tokens', '9', '--yes', '--json']); assert.equal(r.out.data.power, 3.144);
});
await test('validation: missing required flag and bad enum exit 2', async () => {
  assert.equal((await run(['proposals', 'vote', 'p1', '--json'])).code, 2);
  assert.equal((await run(['hitl', 'list', '--status', 'weird', '--json'])).code, 2);
});
await test('not found maps to exit 5; unknown command to exit 2', async () => {
  assert.equal((await run(['tasks', 'show', 'missing', '--json'])).code, 5);
  assert.equal((await run(['bogus', '--json'])).code, 2);
});
await test('schema lists all commands and confirmation flags', async () => {
  const r = await run(['schema', '--json']); const cmds = r.out.data.commands;
  assert.equal(cmds.length, COMMANDS.length);
  assert.deepEqual(cmds.filter(c => c.requiresConfirmation).map(c => c.command).sort(), COMMANDS.filter(c => c.requiresConfirmation).map(c => c.command).sort());
});
await test('unreachable host appends NODE_USE_ENV_PROXY hint only when proxy env is set', async () => {
  const dead = createServer();
  await new Promise(r => dead.listen(0, '127.0.0.1', r));
  const deadBase = `http://127.0.0.1:${dead.address().port}`;
  await new Promise(r => dead.close(r));
  const noProxy = await run(['status', '--json'], { WAO_BASE: deadBase, HTTPS_PROXY: '', https_proxy: '', HTTP_PROXY: '', http_proxy: '', NODE_USE_ENV_PROXY: '' });
  assert.equal(noProxy.code, 1);
  assert.doesNotMatch(noProxy.out.error.message, /NODE_USE_ENV_PROXY=1/);
  const withProxy = await run(['status', '--json'], { WAO_BASE: deadBase, HTTPS_PROXY: 'http://127.0.0.1:9', NODE_USE_ENV_PROXY: '' });
  assert.equal(withProxy.code, 1);
  assert.match(withProxy.out.error.message, /NODE_USE_ENV_PROXY=1/);
  const alreadyEnabled = await run(['status', '--json'], { WAO_BASE: deadBase, HTTPS_PROXY: 'http://127.0.0.1:9', NODE_USE_ENV_PROXY: '1' });
  assert.equal(alreadyEnabled.code, 1);
  assert.doesNotMatch(alreadyEnabled.out.error.message, /NODE_USE_ENV_PROXY=1/);
});
server.close();
console.log(`\n${passed} tests passed`);
