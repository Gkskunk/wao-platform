import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const exec = promisify(execFile);
const uuid = '11111111-1111-4111-8111-111111111111';
async function fixture(t) {
  const calls = [], dir = await mkdtemp(join(tmpdir(), 'wao-cap-cli-'));
  const server = createServer((req, res) => {
    let source = ''; req.on('data', data => source += data); req.on('end', () => {
      const body = source ? JSON.parse(source) : undefined;
      calls.push({ method: req.method, path: req.url, headers: req.headers, body });
      const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
      if (req.headers['x-wao-dry-run'] === 'true') return send(200, { dryRun: true, valid: true, writes: 0, wouldExecute: { method: req.method, path: req.url, input: body } });
      if (req.url === '/api/net/identity') return send(201, { id: 'h_cli', key: 'a'.repeat(64), fingerprint: 'abc' });
      if (req.url === '/api/net/me') return send(200, { entity: { id: 'h_cli', name: 'CLI', kind: 'human', hct: 100, locked: 0, reputation: 10, multiplier: 1 }, agents: [], ledger: [] });
      if (req.url === '/api/public/waos') return send(200, { sites: [{ id: 'wao-platform', name: 'WAO' }] });
      if (req.url === '/api/public/contributions') return send(202, { receiptId: uuid, status: 'pending' });
      if (req.url === '/api/workspaces') return send(201, { id: uuid, key: 'b'.repeat(64), name: 'Workspace' });
      if (req.url === '/api/net/approvals/prepare') return send(201, { approvalId: uuid, approvalUrl: '/#/net/approvals/' + uuid });
      if (req.url === '/api/net/tasks/missing') return send(404, { error: { code: 'not_found', message: 'Task not found.', docs: '/llms.txt#errors' } });
      if (req.url === '/api/net/tasks/verified') return send(200, { task: { id: 'verified', status: 'verified' } });
      if (req.url.includes('/delete')) return send(200, { ok: true });
      if (req.url.includes('/sources')) return send(201, { source: { id: uuid } });
      return send(200, { ok: true });
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dir, { force: true, recursive: true }); });
  const env = { ...process.env, WAO_BASE: `http://127.0.0.1:${server.address().port}`, WAO_CONFIG_DIR: dir, WAO_KEY: '', WAO_SANDBOX: '', WAO_SANDBOX_OWNER: '' };
  async function run(args, overrides = {}) {
    try { const r = await exec(process.execPath, [new URL('../cli/wao.mjs', import.meta.url).pathname, ...args, '--json'], { env: { ...env, ...overrides } }); return { code: 0, data: JSON.parse(r.stdout) }; }
    catch (error) { return { code: error.code, data: JSON.parse(error.stdout) }; }
  }
  return { calls, run, dir };
}

test('CLI public commands use /api/public and preserve success exit JSON envelopes', async t => {
  const f = await fixture(t); const out = await f.run(['public', 'waos', 'list']);
  assert.equal(out.code, 0); assert.equal(out.data.ok, true); assert.equal(out.data.command, 'public waos list'); assert.equal(f.calls.at(-1).path, '/api/public/waos');
  const submitted = await f.run(['public', 'contributions', 'submit', '--site', 'wao-platform', '--kind', 'challenge', '--title', 'Synthetic test', '--summary', 'A sufficiently detailed public synthetic test contribution.', '--audience', 'Developers', '--criteria', 'Run the synthetic regression and verify its output.', '--byline', 'Test Agent', '--idempotency-key', 'submission-1']);
  assert.equal(submitted.code, 0); assert.equal(submitted.data.data.status, 'pending'); assert.equal(f.calls.at(-1).path, '/api/public/contributions'); assert.equal(f.calls.at(-1).headers['idempotency-key'], 'submission-1');
});

test('CLI workspace sources/chat/actions use owner API and JSON-valued flags', async t => {
  const f = await fixture(t), key = 'b'.repeat(64);
  const add = await f.run(['workspace', 'sources', 'add', uuid, '--kind', 'note', '--title', 'Public note', '--text', 'A sufficiently long synthetic note for local tests.'], { WAO_KEY: key });
  assert.equal(add.code, 0); assert.equal(f.calls.at(-1).path, '/api/workspaces/' + uuid + '/sources'); assert.equal(f.calls.at(-1).headers.authorization, 'Bearer ' + key);
  const chat = await f.run(['workspace', 'chat', uuid, '--agent', 'concierge', '--messages', '[{"role":"user","content":"What is the synthetic mission?"}]'], { WAO_KEY: key });
  assert.equal(chat.code, 0); assert.ok(Array.isArray(f.calls.at(-1).body.messages));
  const prepared = await f.run(['approvals', 'prepare', '--capability', 'tasks.create', '--params', '{}', '--input', '{"title":"Synthetic task","description":"Synthetic description with sufficient details."}'], { WAO_KEY: 'a'.repeat(64) });
  assert.equal(prepared.code, 0); assert.deepEqual(f.calls.at(-1).body.params, {}); assert.equal(f.calls.at(-1).body.input.title, 'Synthetic task');
});

test('CLI sandbox owner secret is stable across anonymous identity create and authenticated followup', async t => {
  const f = await fixture(t);
  const identity = await f.run(['identity', 'create', '--name', 'Synthetic CLI', '--sandbox', 'isolated-run']); assert.equal(identity.code, 0);
  const first = f.calls.at(-1).headers['x-wao-sandbox-owner']; assert.ok(first.length >= 16);
  const me = await f.run(['whoami', '--sandbox', 'isolated-run']); assert.equal(me.code, 0); assert.equal(f.calls.at(-1).headers['x-wao-sandbox-owner'], first); assert.equal(f.calls.at(-1).headers.authorization, 'Bearer ' + 'a'.repeat(64));
  const cfg = JSON.parse(await readFile(join(f.dir, 'config.json'))); assert.equal(cfg.sandboxOwners['isolated-run'], first);
  await f.run(['whoami', '--sandbox', 'isolated-run', '--sandbox-owner', 'override-private-run-owner']); assert.equal(f.calls.at(-1).headers['x-wao-sandbox-owner'], 'override-private-run-owner');
});

test('CLI dry-run avoids confirmation and secret/config side effects of legacy identity handler', async t => {
  const f = await fixture(t);
  const identity = await f.run(['identity', 'create', '--name', 'Synthetic dry-run', '--dry-run']); assert.equal(identity.code, 0); assert.equal(identity.data.data.writes, 0); await assert.rejects(readFile(join(f.dir, 'config.json')));
  const task = await f.run(['tasks', 'create', '--title', 'Synthetic task', '--description', 'A synthetic description sufficient for all schema validation.', '--dry-run'], { WAO_KEY: 'a'.repeat(64) });
  assert.equal(task.code, 0); assert.equal(task.data.data.dryRun, true); assert.equal(f.calls.at(-1).headers['x-wao-dry-run'], 'true'); assert.equal(f.calls.at(-1).headers['x-wao-human-confirmed'], undefined); assert.ok(f.calls.at(-1).headers['idempotency-key']);
});

test('CLI destructive workspace calls require --yes and forward explicit user attestation only after confirmation', async t => {
  const f = await fixture(t), env = { WAO_KEY: 'b'.repeat(64) };
  const blocked = await f.run(['workspace', 'delete', uuid], env); assert.equal(blocked.code, 2); assert.equal(blocked.data.details.needsConfirmation, true); assert.equal(f.calls.length, 0);
  const approved = await f.run(['workspace', 'delete', uuid, '--yes'], env); assert.equal(approved.code, 0); assert.equal(f.calls.at(-1).headers['x-wao-human-confirmed'], 'true');
});

test('CLI normalized errors retain typed exits and aggregate validation without dispatch', async t => {
  const f = await fixture(t);
  const missing = await f.run(['tasks', 'show', 'missing']); assert.equal(missing.code, 5); assert.equal(missing.data.error.code, 'not_found'); assert.equal(missing.data.error.message, 'Task not found.');
  const before = f.calls.length; const invalid = await f.run(['public', 'contributions', 'submit', '--title', 'x']); assert.equal(invalid.code, 2); assert.equal(invalid.data.error.code, 'validation_failed'); assert.ok(invalid.data.error.fields.length >= 7); assert.equal(f.calls.length, before);
});

test('CLI advance never settles a verified task before telling the user to approve', async t => {
  const f = await fixture(t); const out = await f.run(['tasks', 'advance', 'verified', '--yes'], { WAO_KEY: 'a'.repeat(64) });
  assert.equal(out.code, 2); assert.ok(out.data.error.message.includes('tasks approve')); assert.equal(f.calls.some(c => c.method === 'POST'), false);
});
