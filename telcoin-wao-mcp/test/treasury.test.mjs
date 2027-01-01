import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, key, HUMAN, OTHER } from './helpers.mjs';
import { totalSupply } from '../src/ledger.mjs';
import { TREASURY_ID } from '../src/config.mjs';
import { createDispatcher } from '../src/server.mjs';

const WAO = 'telcoin-builder-wao';
const ACCOUNT = `treasury:${WAO}`;

async function openFunded(payments, { fund = '1000', perTransferCap = '100', dailyBudget = '250' } = {}) {
  await payments.openTreasury({ ...HUMAN, waoId: WAO, name: 'Telcoin Builder WAO', perTransferCap, dailyBudget });
  return payments.fundTreasury({ ...HUMAN, waoId: WAO, amount: fund });
}

const propose = (payments, over = {}) => payments.proposeTransfer({ contributorId: 'human:ada', amount: '40', contributionRef: `rcpt-${key()}`, idempotencyKey: key(), waoId: WAO, ...over }, { proposer: 'agent:cowork' });

test('a human opens and funds a WAO treasury; funding moves teUSD and mints nothing', async () => {
  const { payments, store } = await harness();
  const before = totalSupply(await store.read());
  const opened = await payments.openTreasury({ ...HUMAN, waoId: WAO, name: 'Telcoin Builder WAO', perTransferCap: '100', dailyBudget: '250' });
  assert.equal(opened.account, ACCOUNT);
  assert.equal(opened.available, '0.000000');
  assert.equal(opened.status, 'active');
  const funded = await payments.fundTreasury({ ...HUMAN, waoId: WAO, amount: '1000' });
  assert.equal(funded.available, '1000.000000');
  const state = await store.read();
  assert.equal(state.accounts[TREASURY_ID].available, '9000000000');
  assert.equal(totalSupply(state), before);
  assert.deepEqual(state.ledger.slice(-2).map(r => [r.entity, r.source]), [[TREASURY_ID, 'treasury_funding'], [ACCOUNT, 'treasury_funding']]);
});

test('opening, funding and pausing are human-only and need the passphrase', async () => {
  const { payments } = await harness();
  const args = { waoId: WAO, name: 'Telcoin Builder WAO', perTransferCap: '100', dailyBudget: '250' };
  await assert.rejects(payments.openTreasury({ ...args, approverId: 'agent:cowork', approverPassphrase: 'x' }), e => e.code === 'human_required');
  await assert.rejects(payments.openTreasury({ ...args, approverId: HUMAN.approverId, approverPassphrase: 'wrong passphrase!!' }), e => e.code === 'approver_auth_failed');
  await payments.openTreasury({ ...HUMAN, ...args });
  await assert.rejects(payments.openTreasury({ ...HUMAN, ...args }), e => e.code === 'treasury_exists');
  await assert.rejects(payments.fundTreasury({ approverId: 'agent:cowork', approverPassphrase: 'x', waoId: WAO, amount: '10' }), e => e.code === 'human_required');
  await assert.rejects(payments.setTreasuryStatus({ approverId: 'agent:cowork', approverPassphrase: 'x', waoId: WAO, status: 'paused' }), e => e.code === 'human_required');
  await assert.rejects(payments.fundTreasury({ ...HUMAN, waoId: WAO, amount: '20000' }), e => e.code === 'insufficient_funds');
});

test('treasury settings are validated', async () => {
  const { payments } = await harness();
  const base = { ...HUMAN, waoId: WAO, name: 'Telcoin Builder WAO' };
  await assert.rejects(payments.openTreasury({ ...base, perTransferCap: '300', dailyBudget: '250' }), e => e.code === 'validation_failed');
  await assert.rejects(payments.openTreasury({ ...base, perTransferCap: '6000', dailyBudget: '9000' }), e => e.code === 'over_limit');
  await assert.rejects(payments.openTreasury({ ...base, perTransferCap: '0', dailyBudget: '250' }), e => e.code === 'validation_failed');
  await assert.rejects(payments.openTreasury({ ...base, waoId: 'Bad WAO', perTransferCap: '10', dailyBudget: '20' }), e => e.code === 'validation_failed');
  await assert.rejects(payments.openTreasury({ ...base, name: 'line\nbreak', perTransferCap: '10', dailyBudget: '20' }), e => e.code === 'validation_failed');
});

test('a WAO proposal pays from that WAO treasury only; the root treasury is untouched', async () => {
  const { payments, store } = await harness();
  await openFunded(payments);
  const rootBefore = (await store.read()).accounts[TREASURY_ID];
  const p = await propose(payments);
  assert.equal(p.wao, WAO);
  assert.equal(p.payer, ACCOUNT);
  const { approvalToken } = await payments.confirmProposal(p.proposalId, HUMAN);
  assert.equal((await store.read()).accounts[ACCOUNT].locked, '40000000');
  const settled = await payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: key() });
  assert.equal(settled.state, 'settled');
  const state = await store.read();
  assert.deepEqual(state.accounts[ACCOUNT], { available: '960000000', locked: '0' });
  assert.deepEqual(state.accounts[TREASURY_ID], rootBefore);
  assert.equal(state.accounts['human:ada'].available, '40000000');
  const view = await payments.treasuryStatus({ waoId: WAO });
  assert.equal(view.approvedLast24h, '40.000000');
  assert.equal(view.budgetLeft, '210.000000');
});

test('proposals without waoId still pay from the root treasury', async () => {
  const { payments } = await harness();
  await openFunded(payments);
  const p = await propose(payments, { waoId: undefined });
  assert.equal(p.wao, null);
  assert.equal(p.payer, TREASURY_ID);
});

test('the WAO per transfer cap is enforced at proposal time', async () => {
  const { payments } = await harness();
  await openFunded(payments);
  await assert.rejects(propose(payments, { amount: '100.000001' }), e => e.code === 'over_limit' && /telcoin-builder-wao/.test(e.message));
  const ok = await propose(payments, { amount: '100' });
  assert.equal(ok.state, 'pending_approval');
});

test('the 24 hour budget is checked at approval; reissue does not double count; the window rolls', async () => {
  const { payments, advance } = await harness();
  await openFunded(payments);
  const a = await propose(payments, { amount: '100' });
  const b = await propose(payments, { amount: '100' });
  const c = await propose(payments, { amount: '60' });
  await payments.confirmProposal(a.proposalId, HUMAN);
  await payments.confirmProposal(b.proposalId, HUMAN);
  await assert.rejects(payments.confirmProposal(c.proposalId, HUMAN), e => e.code === 'budget_exceeded');
  advance(15 * 60_000 + 1); // a's token expires; reissue keeps its first approval time
  await payments.confirmProposal(a.proposalId, HUMAN);
  assert.equal((await payments.treasuryStatus({ waoId: WAO })).approvedLast24h, '200.000000');
  const d = await propose(payments, { amount: '50' });
  await payments.confirmProposal(d.proposalId, HUMAN);
  assert.equal((await payments.treasuryStatus({ waoId: WAO })).budgetLeft, '0.000000');
  advance(24 * 3600_000);
  const e = await propose(payments, { amount: '60' });
  const approved = await payments.confirmProposal(e.proposalId, HUMAN);
  assert.equal(approved.proposal.state, 'approved');
});

test('rejecting an approved WAO proposal returns escrow to that treasury and frees budget', async () => {
  const { payments, store } = await harness();
  await openFunded(payments);
  const a = await propose(payments, { amount: '100' });
  await payments.confirmProposal(a.proposalId, HUMAN);
  await payments.rejectProposal(a.proposalId, { ...OTHER, reason: 'duplicate' });
  assert.deepEqual((await store.read()).accounts[ACCOUNT], { available: '1000000000', locked: '0' });
  assert.equal((await payments.treasuryStatus({ waoId: WAO })).budgetLeft, '250.000000');
});

test('a paused treasury refuses new proposals and approvals until resumed', async () => {
  const { payments } = await harness();
  await openFunded(payments);
  const pending = await propose(payments);
  await payments.setTreasuryStatus({ ...HUMAN, waoId: WAO, status: 'paused' });
  await assert.rejects(propose(payments), e => e.code === 'treasury_paused');
  await assert.rejects(payments.confirmProposal(pending.proposalId, HUMAN), e => e.code === 'treasury_paused');
  await payments.setTreasuryStatus({ ...HUMAN, waoId: WAO, status: 'active' });
  const { proposal } = await payments.confirmProposal(pending.proposalId, HUMAN);
  assert.equal(proposal.state, 'approved');
});

test('an unfunded WAO treasury cannot escrow', async () => {
  const { payments } = await harness();
  await openFunded(payments, { fund: '30' });
  const p = await propose(payments, { amount: '40' });
  await assert.rejects(payments.confirmProposal(p.proposalId, HUMAN), e => e.code === 'insufficient_funds');
});

test('unknown treasuries and treasury recipients are refused', async () => {
  const { payments } = await harness();
  await assert.rejects(propose(payments), e => e.code === 'treasury_not_found');
  await openFunded(payments);
  await assert.rejects(propose(payments, { contributorId: ACCOUNT }), e => e.code === 'validation_failed');
  await assert.rejects(propose(payments, { contributorId: 'Treasury:other-wao' }), e => e.code === 'validation_failed');
  await assert.rejects(propose(payments, { contributorId: TREASURY_ID, waoId: undefined }), e => e.code === 'validation_failed');
  await assert.rejects(payments.treasuryStatus({ waoId: 'other-wao' }), e => e.code === 'treasury_not_found');
});

test('the same idempotency key with a different waoId is a conflict', async () => {
  const { payments } = await harness();
  await openFunded(payments);
  const idempotencyKey = key();
  const contributionRef = `rcpt-${key()}`;
  await propose(payments, { idempotencyKey, contributionRef });
  await assert.rejects(propose(payments, { idempotencyKey, contributionRef, waoId: undefined }), e => e.code === 'idempotency_conflict');
});

test('agents can read treasury_status over MCP but cannot open or fund a treasury there', async () => {
  const { payments } = await harness();
  await openFunded(payments);
  const dispatch = createDispatcher(payments, { proposer: 'agent:cowork' });
  const one = await dispatch({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'treasury_status', arguments: { waoId: WAO } } });
  assert.equal(one.result.isError, false);
  assert.equal(one.result.structuredContent.available, '1000.000000');
  const all = await dispatch({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'treasury_status', arguments: {} } });
  assert.deepEqual(all.result.structuredContent.treasuries.map(t => t.waoId), [WAO]);
  for (const name of ['treasury_open', 'fund_treasury', 'treasury_fund', 'open_treasury']) {
    const r = await dispatch({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: {} } });
    assert.equal(r.error.code, -32602);
  }
  const viaMcp = await dispatch({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'propose_transfer', arguments: { contributorId: 'human:ada', amount: '10', contributionRef: 'rcpt-mcp-wao', idempotencyKey: 'mcp-wao-1', waoId: WAO } } });
  assert.equal(viaMcp.result.structuredContent.payer, ACCOUNT);
});

test('a paused treasury refuses settlement and token reissue; resume lets the same proposal settle', async () => {
  const { payments, store, advance } = await harness();
  await openFunded(payments);
  const a = await propose(payments);
  const b = await propose(payments);
  const { approvalToken } = await payments.confirmProposal(a.proposalId, HUMAN);
  await payments.confirmProposal(b.proposalId, HUMAN);
  await payments.setTreasuryStatus({ ...HUMAN, waoId: WAO, status: 'paused' });
  await assert.rejects(payments.settleContributionCredit({ proposalId: a.proposalId, approvalToken, idempotencyKey: key() }), e => e.code === 'treasury_paused');
  assert.equal((await payments.getProposal(a.proposalId)).state, 'approved');
  assert.equal((await store.read()).accounts[ACCOUNT].locked, '80000000', 'escrow stays locked while paused');
  advance(15 * 60_000 + 1);
  await assert.rejects(payments.confirmProposal(b.proposalId, HUMAN), e => e.code === 'treasury_paused');
  await payments.setTreasuryStatus({ ...HUMAN, waoId: WAO, status: 'active' });
  const { approvalToken: fresh } = await payments.confirmProposal(a.proposalId, HUMAN);
  const settled = await payments.settleContributionCredit({ proposalId: a.proposalId, approvalToken: fresh, idempotencyKey: key() });
  assert.equal(settled.state, 'settled');
});

test('prototype names never resolve to a treasury', async () => {
  const { payments } = await harness();
  for (const waoId of ['constructor', '__proto__', 'tostring', 'hasownproperty']) {
    await assert.rejects(payments.setTreasuryStatus({ ...HUMAN, waoId, status: 'paused' }), e => e.code === 'treasury_not_found');
    await assert.rejects(payments.fundTreasury({ ...HUMAN, waoId, amount: '1' }), e => e.code === 'treasury_not_found');
    await assert.rejects(payments.treasuryStatus({ waoId }), e => e.code === 'treasury_not_found');
  }
  assert.equal(Object.prototype.status, undefined);
  assert.equal(Object.status, undefined);
  const dispatch = createDispatcher(payments, { proposer: 'agent:cowork' });
  const r = await dispatch({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'treasury_status', arguments: { waoId: 'constructor' } } });
  assert.equal(r.result.isError, true);
  assert.equal(r.result.structuredContent.error.code, 'treasury_not_found');
});

test('the root treasury id is refused as a recipient in any case', async () => {
  const { payments } = await harness();
  await assert.rejects(payments.proposeTransfer({ contributorId: 'WAO:TREASURY', amount: '1', contributionRef: `rcpt-${key()}`, idempotencyKey: key() }, { proposer: 'agent:cowork' }), e => e.code === 'validation_failed');
});

test('a treasury cannot be opened over an account that already has history', async () => {
  const { payments, store } = await harness();
  await store.transact(state => { state.accounts[ACCOUNT] = { available: '0', locked: '0' }; });
  await assert.rejects(payments.openTreasury({ ...HUMAN, waoId: WAO, name: 'Telcoin Builder WAO', perTransferCap: '100', dailyBudget: '250' }), e => e.code === 'treasury_exists');
});
