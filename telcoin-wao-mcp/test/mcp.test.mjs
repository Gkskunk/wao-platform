import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDispatcher, SUPPORTED_PROTOCOL_VERSIONS } from '../src/server.mjs';
import { harness, key, HUMAN, registerApprovers } from './helpers.mjs';
import { fileStore } from '../src/store.mjs';
import { createFx } from '../src/fx.mjs';
import { createPayments } from '../src/payments.mjs';
import { simulatedBackend } from '../src/settlement/simulated.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const call = (dispatch, id, name, args) => dispatch({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });

test('initialize negotiates a supported protocol and lists exactly four tools, no approve tool', async () => {
  const { payments } = await harness();
  const dispatch = createDispatcher(payments);
  const init = await dispatch({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.match(init.result.instructions, /Never invent or guess an approval token/);
  const odd = await dispatch({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } });
  assert.equal(odd.result.protocolVersion, SUPPORTED_PROTOCOL_VERSIONS[0]);
  const list = await dispatch({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
  assert.deepEqual(list.result.tools.map(t => t.name), ['quote_fx', 'propose_transfer', 'treasury_status', 'settle_contribution_credit']);
  assert.ok(!list.result.tools.some(t => /approve|confirm/.test(t.name)));
  assert.equal(await dispatch({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.equal((await dispatch({ jsonrpc: '2.0', id: 4, method: 'nope' })).error.code, -32601);
});

test('tools/call validates arguments and returns tool errors, not protocol errors', async () => {
  const { payments } = await harness();
  const dispatch = createDispatcher(payments, { proposer: 'agent:cowork' });
  const bad = await call(dispatch, 1, 'propose_transfer', { contributorId: 'human:ada', amount: '-5', contributionRef: 'r', idempotencyKey: 'k', extra: 1 });
  assert.equal(bad.result.isError, true);
  assert.equal(bad.result.structuredContent.error.code, 'validation_failed');
  assert.ok(bad.result.structuredContent.error.details.fields.some(f => /extra/.test(f)));
  const unknown = await call(dispatch, 2, 'approve_transfer', {});
  assert.equal(unknown.error.code, -32602);
});

test('MCP flow end to end through the dispatcher with an out-of-band human approval', async () => {
  const { payments } = await harness();
  const dispatch = createDispatcher(payments, { proposer: 'agent:cowork' });
  const quote = (await call(dispatch, 1, 'quote_fx', { from: 'CAD', amount: '137' })).result.structuredContent;
  assert.equal(quote.convertedAmount, '99.500000');
  const proposal = (await call(dispatch, 2, 'propose_transfer', { contributorId: 'human:ada', amount: '137', currency: 'CAD', quoteId: quote.quoteId, contributionRef: 'rcpt-42', idempotencyKey: key() })).result.structuredContent;
  assert.equal(proposal.proposedBy, 'agent:cowork');
  const early = await call(dispatch, 3, 'settle_contribution_credit', { proposalId: proposal.proposalId, approvalToken: 'c'.repeat(64), idempotencyKey: key() });
  assert.equal(early.result.structuredContent.error.code, 'approval_required');
  const { approvalToken } = await payments.confirmProposal(proposal.proposalId, HUMAN);
  const done = (await call(dispatch, 4, 'settle_contribution_credit', { proposalId: proposal.proposalId, approvalToken, idempotencyKey: key() })).result.structuredContent;
  assert.equal(done.state, 'settled');
  assert.equal(done.recipientBalance.available, '99.500000');
  assert.match(done.note, /No chain transaction/);
});

test('stdio server speaks newline-delimited JSON-RPC and shares a state file with the approver', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'telcoin-wao-'));
  const statePath = join(dir, 'state.json');
  try {
    const child = spawn(process.execPath, [join(root, 'bin/telcoin-wao-mcp.mjs')], { env: { PATH: process.env.PATH, WAO_TELCOIN_STATE: statePath, WAO_AGENT_ID: 'agent:cowork' }, stdio: ['pipe', 'pipe', 'pipe'] });
    const replies = new Map();
    let buffer = '';
    child.stdout.on('data', chunk => {
      buffer += chunk;
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) { const msg = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1); replies.set(msg.id, msg); }
    });
    const ask = (id, method, params) => new Promise((resolve, reject) => {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      const started = Date.now();
      const poll = setInterval(() => {
        if (replies.has(id)) { clearInterval(poll); resolve(replies.get(id)); }
        else if (Date.now() - started > 5000) { clearInterval(poll); reject(new Error('timeout ' + method)); }
      }, 5);
    });
    assert.equal((await ask(1, 'initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'telcoin-wao-mcp');
    const proposal = (await ask(2, 'tools/call', { name: 'propose_transfer', arguments: { contributorId: 'human:ada', amount: '10', contributionRef: 'rcpt-stdio', idempotencyKey: 'stdio-1' } })).result.structuredContent;
    assert.equal(proposal.state, 'pending_approval');

    // The human approves from another process sharing the same file (what bin/approve.mjs does).
    const approver = createPayments({ store: fileStore(statePath), fx: createFx(), backend: simulatedBackend() });
    await registerApprovers(approver);
    const { approvalToken } = await approver.confirmProposal(proposal.proposalId, HUMAN);

    const settled = (await ask(3, 'tools/call', { name: 'settle_contribution_credit', arguments: { proposalId: proposal.proposalId, approvalToken, idempotencyKey: 'stdio-2' } })).result.structuredContent;
    assert.equal(settled.state, 'settled');
    child.stdin.end();
    await new Promise(resolve => child.on('close', resolve));
    const info = await stat(statePath);
    assert.equal(info.mode & 0o077, 0, 'state file is private to its owner');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('approval CLI refuses without an interactive terminal and has no bypass flag', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'telcoin-wao-'));
  try {
    const env = { PATH: process.env.PATH, WAO_TELCOIN_STATE: join(dir, 'state.json') };
    const p = await createPayments({ store: fileStore(env.WAO_TELCOIN_STATE), fx: createFx(), backend: simulatedBackend() })
      .proposeTransfer({ contributorId: 'human:ada', amount: '3', contributionRef: 'r-cli', idempotencyKey: 'cli-1' }, { proposer: 'agent:cowork' });
    const run = args => spawnSync(process.execPath, [join(root, 'bin/approve.mjs'), ...args], { env, encoding: 'utf8', input: '3.000000\n' });
    const res = run(['approve', p.proposalId, '--approver', 'human:greg', '--name', 'Greg Kerr']);
    assert.equal(res.status, 3);
    assert.match(res.stderr, /interactive terminal/);
    assert.notEqual(run(['approve', p.proposalId, '--approver', 'human:greg', '--name', 'Greg Kerr', '--yes']).status, 0);
    const list = run(['list']);
    assert.equal(list.status, 0);
    assert.match(list.stdout, /pending_approval/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
