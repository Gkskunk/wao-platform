import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, key, HUMAN, OTHER } from './helpers.mjs';
import { totalSupply } from '../src/ledger.mjs';
import { TREASURY_ID } from '../src/config.mjs';

async function proposeTeusd(payments, over = {}) {
  return payments.proposeTransfer({ contributorId: 'human:ada', amount: '25', contributionRef: `rcpt-${key()}`, idempotencyKey: key(), ...over }, { proposer: 'agent:cowork' });
}

test('full flow: propose -> human approve -> settle credits the contributor exactly once', async () => {
  const { payments, store } = await harness();
  const before = totalSupply(await store.read());
  const p = await proposeTeusd(payments);
  assert.equal(p.state, 'pending_approval');
  assert.equal(p.requiresHumanApproval, true);
  assert.match(p.nextStep, /approve\.mjs approve/);

  const { approvalToken, proposal } = await payments.confirmProposal(p.proposalId, HUMAN);
  assert.equal(proposal.state, 'approved');
  assert.equal(proposal.approval.approverId, 'human:greg');
  assert.equal(proposal.approval.approverName, 'Greg Kerr');
  const escrowed = (await store.read()).accounts[TREASURY_ID];
  assert.equal(escrowed.locked, '25000000');

  const settled = await payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: key() });
  assert.equal(settled.state, 'settled');
  assert.equal(settled.settlement.backend, 'simulated');
  assert.equal(settled.settlement.simulated, true);
  assert.equal(settled.settlement.approvedBy, 'human:greg');
  assert.match(settled.settlement.reference, /^sim:[0-9a-f]{32}$/);
  assert.equal(settled.recipientBalance.available, '25.000000');

  const state = await store.read();
  assert.equal(state.accounts[TREASURY_ID].locked, '0');
  assert.equal(totalSupply(state), before, 'settlement must not mint or burn');
  const sources = state.ledger.map(r => r.source);
  assert.deepEqual(sources, ['grant', 'escrow', 'contribution_credit', 'contribution_credit']);

  await assert.rejects(payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: key() }), e => e.code === 'already_settled');
});

test('pending proposal cannot settle, even with a well-formed token', async () => {
  const { payments } = await harness();
  const p = await proposeTeusd(payments);
  await assert.rejects(payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken: 'a'.repeat(64), idempotencyKey: key() }), e => e.code === 'approval_required' && /approve\.mjs/.test(e.details.nextStep));
});

test('wrong token, expired token and token reissue', async () => {
  const { payments, advance } = await harness();
  const p = await proposeTeusd(payments);
  const { approvalToken } = await payments.confirmProposal(p.proposalId, HUMAN);
  await assert.rejects(payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken: 'b'.repeat(64), idempotencyKey: key() }), e => e.code === 'invalid_approval_token');
  advance(15 * 60_000 + 1);
  await assert.rejects(payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: key() }), e => e.code === 'approval_expired');
  await assert.rejects(payments.confirmProposal(p.proposalId, OTHER), e => e.code === 'approver_mismatch');
  const reissued = await payments.confirmProposal(p.proposalId, HUMAN);
  assert.notEqual(reissued.approvalToken, approvalToken);
  const settled = await payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken: reissued.approvalToken, idempotencyKey: key() });
  assert.equal(settled.state, 'settled');
});

test('agents and the proposer cannot approve', async () => {
  const { payments } = await harness();
  const p = await proposeTeusd(payments);
  await assert.rejects(payments.confirmProposal(p.proposalId, { approverId: 'agent:cowork', approverPassphrase: 'x' }), e => e.code === 'human_required');
  const q = await payments.proposeTransfer({ contributorId: 'human:ada', amount: '1', contributionRef: 'r-self', idempotencyKey: key() }, { proposer: 'human:greg' });
  await assert.rejects(payments.confirmProposal(q.proposalId, HUMAN), e => e.code === 'self_approval');
  await assert.rejects(payments.confirmProposal(p.proposalId, { approverId: 'human:greg' }), e => e.code === 'validation_failed');
});

test('tampering with the stored action after approval blocks settlement', async () => {
  const { payments, store } = await harness();
  const p = await proposeTeusd(payments);
  const { approvalToken } = await payments.confirmProposal(p.proposalId, HUMAN);
  await store.transact(state => { state.proposals[p.proposalId].action.recipient = 'human:mallory'; });
  await assert.rejects(payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: key() }), e => e.code === 'action_tampered');
});

test('FX path: non-teUSD amount needs a fresh matching quote and locks its rate', async () => {
  const { payments, advance } = await harness();
  await assert.rejects(proposeTeusd(payments, { amount: '100', currency: 'EUR' }), e => e.code === 'quote_required');
  const wrong = await payments.quoteFx({ from: 'GBP', amount: '100' });
  await assert.rejects(proposeTeusd(payments, { amount: '100', currency: 'EUR', quoteId: wrong.quoteId }), e => e.code === 'quote_mismatch');
  const q = await payments.quoteFx({ from: 'EUR', amount: '100' });
  assert.equal(q.rateScaled, undefined, 'internal scaled rate is not shown');
  const p = await proposeTeusd(payments, { amount: '100', currency: 'EUR', quoteId: q.quoteId });
  assert.equal(p.settle.amount, q.convertedAmount);
  assert.equal(p.quote.quoteId, q.quoteId);
  advance(61_000);
  const stale = await payments.quoteFx({ from: 'EUR' });
  advance(61_000);
  await assert.rejects(proposeTeusd(payments, { amount: '5', currency: 'EUR', quoteId: stale.quoteId }), e => e.code === 'quote_expired');
  await assert.rejects(proposeTeusd(payments, { quoteId: q.quoteId }), e => e.code === 'validation_failed');
});

test('idempotency replays the original proposal and refuses a changed payload', async () => {
  const { payments } = await harness();
  const k = key();
  const a = await proposeTeusd(payments, { contributionRef: 'r-idem', idempotencyKey: k });
  const b = await proposeTeusd(payments, { contributionRef: 'r-idem', idempotencyKey: k });
  assert.equal(b.proposalId, a.proposalId);
  assert.equal(b.idempotentReplay, true);
  await assert.rejects(proposeTeusd(payments, { contributionRef: 'r-idem', idempotencyKey: k, amount: '26' }), e => e.code === 'idempotency_conflict');
  assert.equal((await payments.listProposals()).length, 1);
});

test('settle idempotency key replays the settled result without crediting twice', async () => {
  const { payments, store } = await harness();
  const p = await proposeTeusd(payments);
  const { approvalToken } = await payments.confirmProposal(p.proposalId, HUMAN);
  const k = key();
  const first = await payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: k });
  const again = await payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: k });
  assert.equal(again.idempotentReplay, true);
  assert.equal(again.settlement.reference, first.settlement.reference);
  assert.equal((await store.read()).accounts['human:ada'].available, '25000000');
});

test('concurrent settles with different keys settle once', async () => {
  const { payments, store } = await harness();
  const p = await proposeTeusd(payments);
  const { approvalToken } = await payments.confirmProposal(p.proposalId, HUMAN);
  const results = await Promise.allSettled([1, 2, 3].map(() => payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: key() })));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.ok(results.filter(r => r.status === 'rejected').every(r => ['settlement_in_progress', 'already_settled'].includes(r.reason.code)));
  assert.equal((await store.read()).accounts['human:ada'].available, '25000000');
});

test('one live proposal per contribution; rejection releases escrow and frees the ref', async () => {
  const { payments, store } = await harness();
  const p = await proposeTeusd(payments, { contributionRef: 'r-dup' });
  await assert.rejects(proposeTeusd(payments, { contributionRef: 'r-dup' }), e => e.code === 'duplicate_contribution');
  await payments.confirmProposal(p.proposalId, HUMAN);
  await assert.rejects(payments.rejectProposal(p.proposalId, { approverId: 'agent:cowork' }), e => e.code === 'human_required');
  const rejected = await payments.rejectProposal(p.proposalId, { ...HUMAN, reason: 'test' });
  assert.equal(rejected.state, 'rejected');
  assert.equal((await store.read()).accounts[TREASURY_ID].locked, '0');
  const again = await proposeTeusd(payments, { contributionRef: 'r-dup' });
  assert.equal(again.state, 'pending_approval');
});

test('pending proposals expire after 24 hours and cannot then be approved', async () => {
  const { payments, advance } = await harness();
  const p = await proposeTeusd(payments);
  advance(24 * 3600_000 + 1);
  await assert.rejects(payments.confirmProposal(p.proposalId, HUMAN), e => e.code === 'proposal_expired');
});

test('limits and validation: cap, treasury overdraft, bad ids', async () => {
  const { payments } = await harness();
  await assert.rejects(proposeTeusd(payments, { amount: '5000.000001' }), e => e.code === 'over_limit');
  await assert.rejects(proposeTeusd(payments, { contributorId: 'wao:treasury' }), e => e.code === 'validation_failed');
  await assert.rejects(proposeTeusd(payments, { recipientAddress: '0x123' }), e => e.code === 'validation_failed');
  await assert.rejects(proposeTeusd(payments, { amount: '0' }), e => e.code === 'validation_failed');
  // treasury holds 10,000: two 5,000 approvals fit, a third overdraws at escrow time
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push((await proposeTeusd(payments, { amount: '5000' })).proposalId);
  await payments.confirmProposal(ids[0], HUMAN);
  await payments.confirmProposal(ids[1], HUMAN);
  await assert.rejects(payments.confirmProposal(ids[2], HUMAN), e => e.code === 'insufficient_funds');
  assert.equal((await payments.getProposal(ids[2])).state, 'pending_approval', 'failed approval leaves no partial state');
});

test('backend failure rolls the proposal back to approved with nothing credited', async () => {
  const failing = { name: 'flaky', chainId: null, simulated: true, describe: () => ({}), async settle() { throw Object.assign(new Error('rpc down'), { code: 'upstream_unavailable' }); } };
  const { payments, store } = await harness({ backend: failing });
  const p = await proposeTeusd(payments);
  const { approvalToken } = await payments.confirmProposal(p.proposalId, HUMAN);
  const k = key();
  await assert.rejects(payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: k }), e => e.code === 'upstream_unavailable');
  const after = await payments.getProposal(p.proposalId);
  assert.equal(after.state, 'approved');
  assert.equal(after.lastError.code, 'upstream_unavailable');
  const state = await store.read();
  assert.equal(state.accounts['human:ada'], undefined);
  assert.equal(state.accounts[TREASURY_ID].locked, '25000000', 'escrow stays held for a retry');
});

test('checker fix: a settle replay with a different or missing token is refused', async () => {
  const { payments } = await harness();
  const p = await proposeTeusd(payments);
  const { approvalToken } = await payments.confirmProposal(p.proposalId, HUMAN);
  const k = key();
  await payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: k });
  await assert.rejects(payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken: 'd'.repeat(64), idempotencyKey: k }), e => e.code === 'idempotency_conflict');
  await assert.rejects(payments.settleContributionCredit({ proposalId: p.proposalId, idempotencyKey: k }), e => e.code === 'idempotency_conflict');
});

test('checker fix: contribution refs are compared trimmed and case-insensitively', async () => {
  const { payments } = await harness();
  await proposeTeusd(payments, { contributionRef: 'rcpt-1' });
  await assert.rejects(proposeTeusd(payments, { contributionRef: 'RCPT-1' }), e => e.code === 'duplicate_contribution');
  await assert.rejects(proposeTeusd(payments, { contributionRef: ' rcpt-1 ' }), e => e.code === 'validation_failed');
});

test('checker fix: an unused approval lapses and releases escrow', async () => {
  const { payments, store, advance } = await harness();
  const p = await proposeTeusd(payments);
  await payments.confirmProposal(p.proposalId, HUMAN);
  advance(15 * 60_000 + 24 * 3600_000 + 1);
  await payments.quoteFx({ from: 'USD' }); // any write runs the expiry sweep
  assert.equal((await payments.getProposal(p.proposalId)).state, 'expired');
  assert.equal((await store.read()).accounts[TREASURY_ID].locked, '0');
});

test('checker fix: a human can recover a proposal stuck in settling; nothing was credited', async () => {
  const { payments, store } = await harness();
  const p = await proposeTeusd(payments);
  const { approvalToken } = await payments.confirmProposal(p.proposalId, HUMAN);
  const k = key();
  // simulate a crash after the claim: mark settling the way the core does, with a pending slot
  await store.transact(state => {
    const pr = state.proposals[p.proposalId];
    pr.state = 'settling'; pr.claim = 'x'; pr.settleSlot = 'settle:stuck';
    state.idempotency['settle:stuck'] = { payloadHash: 'h', state: 'pending' };
  });
  await assert.rejects(payments.recoverProposal(p.proposalId, { approverId: 'agent:cowork' }), e => e.code === 'human_required');
  const recovered = await payments.recoverProposal(p.proposalId, HUMAN);
  assert.equal(recovered.state, 'approved');
  assert.equal((await store.read()).idempotency['settle:stuck'], undefined);
  const settled = await payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: k });
  assert.equal(settled.state, 'settled');
  assert.equal((await store.read()).accounts['human:ada'].available, '25000000');
});
