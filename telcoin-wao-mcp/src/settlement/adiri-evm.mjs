// Adiri EVM settlement backend: the plug-in point for the future WaoEscrow / ContributionCredit
// contracts on Telcoin Adiri testnet (chain 2017).
//
// This is deliberately a guarded placeholder. settle() refuses until all of these exist and
// Greg gives an explicit go for on-chain action:
//   1. deployed escrow and credit contract addresses on Adiri
//   2. a signer that lives in Greg's own wallet (the stub only ever prepares unsigned intents)
//   3. network access to the Adiri RPC from the machine running the stub (cloud sessions get 403)
// It never accepts or reads a private key, and it refuses every chain except 2017.

import { ADIRI_CHAIN_ID, DIGITAL_CASH } from '../config.mjs';
import { SettlementError, assertNoKeyMaterial, assertTestnet } from './backend.mjs';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function adiriEvmBackend(options = {}, env = process.env) {
  assertNoKeyMaterial(options, env);
  const chainId = options.chainId ?? ADIRI_CHAIN_ID;
  assertTestnet(chainId);
  const escrowAddress = options.escrowAddress ?? null;
  if (escrowAddress !== null && !ADDRESS.test(escrowAddress)) throw new SettlementError('invalid_address', 'escrowAddress must be a 0x-prefixed 20-byte address.');
  const rpcUrl = options.rpcUrl ?? 'https://rpc.adiri.tel';
  if (!/^https:\/\/[^\s/@]+(\/[^\s]*)?$/.test(rpcUrl)) throw new SettlementError('invalid_rpc_url', 'rpcUrl must be an https URL with no credentials.');

  return Object.freeze({
    name: 'adiri-evm',
    chainId,
    simulated: false,
    // The unsigned release intent a human would sign in their own wallet once contracts exist.
    // It is data for review only; nothing here signs or sends.
    releaseIntent(proposal) {
      return {
        chainId,
        escrow: escrowAddress,
        method: 'release(bytes32 proposalId, address recipient, uint256 amount)',
        args: { proposalId: proposal.id, recipient: proposal.recipientAddress ?? null, amount: proposal.settleAmountMinor, decimals: DIGITAL_CASH.decimals, asset: DIGITAL_CASH.symbol },
        signedBy: 'the approving human, in their own testnet wallet',
      };
    },
    async settle() {
      throw new SettlementError('onchain_disabled', 'On-chain settlement on Adiri is not enabled. It needs deployed escrow and credit contracts, a human-held testnet signer, and Greg\'s go. Use the simulated backend.');
    },
    describe() {
      return { name: 'adiri-evm', simulated: false, chainId, rpcUrl, escrowAddress, enabled: false, note: 'Placeholder. Refuses to settle until contracts exist and Greg approves on-chain action.' };
    },
  });
}
