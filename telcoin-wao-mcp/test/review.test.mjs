// Adversarial tests from the second independent review (Dec 27, 2026). See REVIEW.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, key, HUMAN, OTHER } from './helpers.mjs';
import { memoryStore } from '../src/store.mjs';
import { createFx } from '../src/fx.mjs';
import { createPayments } from '../src/payments.mjs';
import { simulatedBackend } from '../src/settlement/simulated.mjs';
import { backendFromEnv } from '../src/settlement/index.mjs';
import { adiriEvmBackend } from '../src/settlement/adiri-evm.mjs';
import { createDispatcher } from '../src/server.mjs';
import { TREASURY_ID } from '../src/config.mjs';

const propose = (payments, over = {}) => payments.proposeTransfer({ contributorId: 'human:ada', amount: '10', contributionRef: `r-${key()}`.slice(0, 40), idempotencyKey: key(), ...over }, { proposer: 'agent:cowork' });

test('R1 in-process approval needs a registered approver and the right passphrase', async () => {
  const { payments } = await harness();
  const p = await propose(payments);
  await assert.rejects(payments.confirmProposal(p.proposalId, { approverId: 'human:greg' }), e => e.code === 'validation_failed');
  await assert.rejects(payments.confirmProposal(p.proposalId, { approverId: 'human:greg', approverPassphrase: 'wrong passphrase!!' }), e => e.code === 'approver_auth_failed');
  await assert.rejects(payments.confirmProposal(p.proposalId, { approverId: 'human:bot', approverPassphrase: 'anything at all here' }), e => e.code === 'approver_unknown');
  await assert.rejects(payments.rejectProposal(p.proposalId, { approverId: 'human:greg', approverPassphrase: 'nope' }), e => e.code === 'approver_auth_failed');
  assert.equal((await payments.getProposal(p.proposalId)).state, 'pending_approval');
});

test('R1 only the first approver bootstraps; later ones need a sponsor; agents cannot register', async () => {
  const { payments } = await harness();
  await assert.rejects(payments.registerApprover({ approverId: 'human:bot', approverName: 'Bot Person', passphrase: 'a long enough passphrase' }), e => e.code === 'sponsor_required');
  await assert.rejects(payments.registerApprover({ approverId: 'human:bot', approverName: 'Bot Person', passphrase: 'a long enough passphrase', sponsorId: 'human:greg', sponsorPassphrase: 'guess guess guess' }), e => e.code === 'approver_auth_failed');
  await assert.rejects(payments.registerApprover({ approverId: 'agent:bot', approverName: 'Bot', passphrase: 'a long enough passphrase', sponsorId: HUMAN.approverId, sponsorPassphrase: HUMAN.approverPassphrase }), e => e.code === 'human_required');
  await assert.rejects(payments.registerApprover({ approverId: 'human:new', approverName: 'New Person', passphrase: 'short', sponsorId: HUMAN.approverId, sponsorPassphrase: HUMAN.approverPassphrase }), e => e.code === 'weak_passphrase');
  await assert.rejects(payments.registerApprover({ approverId: OTHER.approverId, approverName: 'Again', passphrase: 'a long enough passphrase', sponsorId: HUMAN.approverId, sponsorPassphrase: HUMAN.approverPassphrase }), e => e.code === 'approver_exists');
  const fresh = createPayments({ store: memoryStore(), fx: createFx(), backend: simulatedBackend() });
  const first = await fresh.registerApprover({ approverId: 'human:first', approverName: 'First Person', passphrase: 'first long passphrase' });
  assert.equal(first.bootstrap, true);
});

test('R2 memo and contribution ref cannot carry control characters, line breaks or lookalikes', async () => {
  const { payments } = await harness();
  for (const memo of ['ok\nTo         bob-trusted', 'x\u001b[2K', 'a\u202eevil', 'line\u2028break']) {
    await assert.rejects(propose(payments, { memo }), e => e.code === 'validation_failed', JSON.stringify(memo));
  }
  for (const contributionRef of ['r\u001b[31mX', 'a7-q\u04301', 'has space', '']) {
    await assert.rejects(propose(payments, { contributionRef }), e => e.code === 'validation_failed', JSON.stringify(contributionRef));
  }
  const d = createDispatcher(payments);
  const r = await d({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'propose_transfer', arguments: { contributorId: 'human:ada', amount: '1', contributionRef: 'a\u04301', idempotencyKey: key() } } });
  assert.equal(r.result.structuredContent.error.code, 'validation_failed');
});

test('R3 a quote locks the rate for one proposal only', async () => {
  const { payments } = await harness();
  const q = await payments.quoteFx({ from: 'EUR' });
  await propose(payments, { currency: 'EUR', quoteId: q.quoteId });
  await assert.rejects(propose(payments, { currency: 'EUR', quoteId: q.quoteId }), e => e.code === 'quote_used');
});

test('R4 an idempotent replay reports the proposal as it is now', async () => {
  const { payments, advance } = await harness();
  const input = { contributorId: 'human:ada', amount: '1', contributionRef: 'r-replay', idempotencyKey: key() };
  await payments.proposeTransfer(input, { proposer: 'agent:cowork' });
  advance(25 * 3600_000);
  const replay = await payments.proposeTransfer(input, { proposer: 'agent:cowork' });
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.state, 'expired');
});

test('R5 the expiry sweep persists even when the call that triggered it fails', async () => {
  const { payments, store, advance } = await harness();
  const p = await propose(payments);
  const { approvalToken } = await payments.confirmProposal(p.proposalId, HUMAN);
  advance(15 * 60_000 + 24 * 3600_000 + 1);
  await assert.rejects(payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: key() }), e => e.code === 'invalid_state');
  const state = await store.read();
  assert.equal(state.proposals[p.proposalId].state, 'expired');
  assert.equal(state.accounts[TREASURY_ID].locked, '0');
});

test('R6 recovery is refused while a settlement may still be running', async () => {
  const { payments, store, advance } = await harness();
  const p = await propose(payments);
  await payments.confirmProposal(p.proposalId, HUMAN);
  await store.transact(state => { const pr = state.proposals[p.proposalId]; pr.state = 'settling'; pr.claim = 'x'; pr.settlingSince = new Date(Date.parse('2026-12-26T19:00:00Z')).toISOString(); });
  await assert.rejects(payments.recoverProposal(p.proposalId, HUMAN), e => e.code === 'recover_too_soon');
  advance(10 * 60_000);
  assert.equal((await payments.recoverProposal(p.proposalId, HUMAN)).state, 'approved');
});

test('R7 a tools/call sent as a notification is not executed', async () => {
  const { payments, store } = await harness();
  const d = createDispatcher(payments);
  const reply = await d({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'propose_transfer', arguments: { contributorId: 'human:ada', amount: '1', contributionRef: 'r-notify', idempotencyKey: key() } } });
  assert.equal(reply, null);
  assert.equal(Object.keys((await store.read()).proposals).length, 0);
});

test('R8 non-domain errors are returned generically, without paths', async () => {
  const broken = { kind: 'memory', async read() { return {}; }, async transact() { throw Object.assign(new Error("EACCES: permission denied, open '/secret/path/state.json'"), { code: 'EACCES' }); } };
  const payments = createPayments({ store: broken, fx: createFx(), backend: simulatedBackend() });
  const logs = [];
  const r = await createDispatcher(payments, { log: m => logs.push(m) })({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'quote_fx', arguments: { from: 'USD' } } });
  assert.equal(r.result.structuredContent.error.code, 'internal_error');
  assert.doesNotMatch(JSON.stringify(r.result), /secret\/path/);
  assert.match(logs.join('\n'), /EACCES/);
});

test('R9 key material in any env var name, short WAO key names and plain-http RPC are refused', () => {
  assert.throws(() => backendFromEnv({ PRIVATE_KEY: 'x' }), e => e.code === 'key_material_refused');
  assert.throws(() => backendFromEnv({ ETH_MNEMONIC: 'x' }), e => e.code === 'key_material_refused');
  assert.throws(() => backendFromEnv({ WAO_PK: 'x' }), e => e.code === 'key_material_refused');
  assert.equal(backendFromEnv({ AWS_SECRET_ACCESS_KEY: 'x' }).name, 'simulated', 'unrelated secrets on the machine do not block startup');
  assert.throws(() => adiriEvmBackend({ rpcUrl: 'http://evil.example' }, {}), e => e.code === 'invalid_rpc_url');
  assert.throws(() => adiriEvmBackend({ rpcUrl: 'https://user:pass@rpc.example' }, {}), e => e.code === 'invalid_rpc_url');
});

test('R10 amounts with surrounding spaces are refused', async () => {
  const { payments } = await harness();
  await assert.rejects(propose(payments, { amount: ' 5 ' }), e => e.code === 'invalid_amount');
});
