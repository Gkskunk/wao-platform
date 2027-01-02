// Settlement adapter boundary. The payments core calls exactly one method, settle(), and records
// whatever reference it returns. Swapping the simulated backend for an Adiri EVM backend later
// changes nothing above this line.
//
// interface SettlementBackend {
//   name: string                 // 'simulated' | 'adiri-evm'
//   chainId: number | null       // null for simulated
//   simulated: boolean
//   settle({ proposal, now }) -> Promise<{ reference: string, status: 'settled', detail?: object }>
//   describe() -> object         // safe to show; never contains secrets
// }
//
// Rules every backend must keep:
//   - never accept, read, log or return a private key or seed phrase
//   - testnet only: refuse any chain other than Adiri (2017)
//   - settle() only runs for a proposal the payments core has already verified as human-approved

import { ADIRI_CHAIN_ID } from '../config.mjs';

export class SettlementError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const SECRET_NAMES = /private.?key|mnemonic|seed.?phrase|secret|signer.?key/i;

// Throws if anything that looks like key material is handed to a backend or present in its env.
export function assertNoKeyMaterial(options = {}, env = {}) {
  for (const name of Object.keys(options)) {
    if (SECRET_NAMES.test(name)) throw new SettlementError('key_material_refused', `Option "${name}" looks like key material. This stub never takes private keys; signing happens in Greg's own wallet.`);
  }
  for (const name of Object.keys(env)) {
    const anyPrefix = /private.?key|mnemonic|seed.?phrase/i.test(name);
    const waoNamed = /^WAO_/.test(name) && (SECRET_NAMES.test(name) || /_PK$/i.test(name));
    if (anyPrefix || waoNamed) throw new SettlementError('key_material_refused', `Environment variable ${name} looks like key material. Remove it; this stub never reads private keys.`);
  }
}

export function assertTestnet(chainId) {
  if (chainId !== ADIRI_CHAIN_ID) throw new SettlementError('testnet_only', `Chain ${chainId} refused. Only Telcoin Adiri testnet (chain ${ADIRI_CHAIN_ID}) is allowed.`);
}
