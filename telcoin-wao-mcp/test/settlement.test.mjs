import test from 'node:test';
import assert from 'node:assert/strict';
import { adiriEvmBackend } from '../src/settlement/adiri-evm.mjs';
import { backendFromEnv } from '../src/settlement/index.mjs';
import { harness, key, HUMAN } from './helpers.mjs';

test('Adiri backend is testnet only (chain 2017)', () => {
  assert.equal(adiriEvmBackend({}, {}).chainId, 2017);
  assert.throws(() => adiriEvmBackend({ chainId: 1 }, {}), e => e.code === 'testnet_only');
  assert.throws(() => adiriEvmBackend({ chainId: 2026 }, {}), e => e.code === 'testnet_only');
});

test('Adiri backend refuses any key material in options or env', () => {
  assert.throws(() => adiriEvmBackend({ privateKey: '0xabc' }, {}), e => e.code === 'key_material_refused');
  assert.throws(() => adiriEvmBackend({ mnemonic: 'x' }, {}), e => e.code === 'key_material_refused');
  assert.throws(() => backendFromEnv({ WAO_SETTLEMENT_BACKEND: 'simulated', WAO_PRIVATE_KEY: 'x' }), e => e.code === 'key_material_refused');
});

test('Adiri backend refuses to settle and the proposal stays approved', async () => {
  const backend = adiriEvmBackend({ escrowAddress: '0x' + '1'.repeat(40) }, {});
  assert.equal(backend.describe().enabled, false);
  const intent = backend.releaseIntent({ id: 'tp_x', settleAmountMinor: '1000000', recipientAddress: null });
  assert.equal(intent.chainId, 2017);
  assert.match(intent.signedBy, /human/);
  const { payments } = await harness({ backend });
  const p = await payments.proposeTransfer({ contributorId: 'human:ada', amount: '1', contributionRef: 'r-chain', idempotencyKey: key() }, { proposer: 'agent:cowork' });
  const { approvalToken } = await payments.confirmProposal(p.proposalId, HUMAN);
  await assert.rejects(payments.settleContributionCredit({ proposalId: p.proposalId, approvalToken, idempotencyKey: key() }), e => e.code === 'onchain_disabled');
  assert.equal((await payments.getProposal(p.proposalId)).state, 'approved');
});

test('backend selection from env', () => {
  assert.equal(backendFromEnv({}).name, 'simulated');
  assert.equal(backendFromEnv({ WAO_SETTLEMENT_BACKEND: 'adiri-evm' }).name, 'adiri-evm');
  assert.throws(() => backendFromEnv({ WAO_SETTLEMENT_BACKEND: 'mainnet' }), e => e.code === 'unknown_backend');
  assert.throws(() => adiriEvmBackend({ escrowAddress: 'nope' }, {}), e => e.code === 'invalid_address');
});
