// Payments core: quote -> propose (pending) -> human confirm (escrow + token) -> settle (commit).
// This is the wao-platform prepare / confirm / commit approval flow (team/safety.mjs) applied to
// Digital Cash contribution credits:
//   - the proposed action is canonicalised and hashed; approval and settlement re-verify the hash
//   - confirmation is human-only and is NOT an MCP tool (see bin/approve.mjs); the proposer can
//     never confirm its own proposal
//   - confirmation returns a one-time approval token; only its SHA-256 is stored; it expires
//   - settlement claims the proposal with a unique transient state before touching the backend,
//     so a retry or a race can never settle twice (the claim pattern in team/ledger.mjs)
//   - idempotency keys replay the original response and refuse a changed payload

import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { APPROVAL_TOKEN_TTL_MS, DIGITAL_CASH, MAX_TRANSFER, PROPOSAL_TTL_MS, TREASURY_ID } from './config.mjs';
import { fromMinor, toMinor } from './amounts.mjs';
import { CURRENCIES } from './fx.mjs';
import { balanceOf, lock, refundEscrow, settleFromEscrow, transfer } from './ledger.mjs';
import { WAO_ID, getTreasury, isTreasuryAccount, spentInWindow, treasuryAccount, treasurySettings, treasuryView } from './treasuries.mjs';

export class PaymentError extends Error {
  constructor(code, message, details) { super(message); this.code = code; if (details) this.details = details; }
}

const sha256 = text => createHash('sha256').update(text).digest('hex');
const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])])) : value;
export const canonical = value => JSON.stringify(stable(value));
export const actionHashOf = action => sha256(canonical(action));

const IDENTITY = /^[A-Za-z0-9][A-Za-z0-9:_.@-]{0,63}$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const KEY = /^[\x21-\x7e]{1,200}$/;
const LIVE_STATES = new Set(['pending_approval', 'approved', 'settling', 'settled']);
export const contributionKey = ref => String(ref).trim().toLowerCase();
const REF = /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,119}$/;
// Control characters, line breaks and bidi overrides could spoof the approval screen.
const UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const RECOVER_AFTER_MS = 10 * 60_000;
const PASSPHRASE_MIN = 12;

// Approver registry: a human approver proves themselves with a passphrase whose scrypt hash is
// stored; the plain passphrase is never stored. The first approver bootstraps the registry; every
// later approver must be sponsored by an existing one. This stops an agent that can call the
// library in-process (no TTY) from approving without the passphrase. It does not stop a process
// that can rewrite the state file itself; see README "Honest limits".
function passphraseHash(passphrase, salt) {
  return scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
}
function verifyApprover(state, approverId, passphrase) {
  need(typeof approverId === 'string' && IDENTITY.test(approverId), 'validation_failed', 'approverId must be a WAO identity id.');
  need(!/^agent:/i.test(approverId), 'human_required', 'Agents cannot approve, reject or recover transfers. A registered human approver is required.');
  need(typeof passphrase === 'string' && passphrase.length > 0, 'validation_failed', 'The approver passphrase is required.');
  const entry = state.approvers?.[approverId];
  need(entry, 'approver_unknown', `${approverId} is not a registered approver. Register with bin/approve.mjs register.`);
  const supplied = Buffer.from(passphraseHash(passphrase, entry.salt), 'hex');
  const stored = Buffer.from(entry.hash, 'hex');
  need(supplied.length === stored.length && timingSafeEqual(supplied, stored), 'approver_auth_failed', 'Approver passphrase does not match.');
  return entry;
}

function need(condition, code, message, details) { if (!condition) throw new PaymentError(code, message, details); }

function idempotent(state, scope, key, payload, now) {
  need(typeof key === 'string' && KEY.test(key), 'invalid_idempotency_key', 'idempotencyKey must be 1–200 printable ASCII characters with no spaces. Use a new key per logical action and reuse it only to retry.');
  const id = `${scope}:${sha256(key)}`;
  const payloadHash = sha256(canonical(payload));
  const row = state.idempotency[id];
  if (row) {
    need(row.payloadHash === payloadHash, 'idempotency_conflict', 'This idempotencyKey was already used for a different request. Do not change a key to work around an uncertain request.');
    need(row.state === 'done', 'idempotency_pending', 'The original request with this key is still running or its result is uncertain. Retry the same key; do not create another action.');
    return { replay: { ...row.response, idempotentReplay: true } };
  }
  return { id, payloadHash };
}

function remember(state, slot, response, now) {
  state.idempotency[slot.id] = { payloadHash: slot.payloadHash, state: 'done', response, at: new Date(now).toISOString() };
}

function expireStale(state, now) {
  for (const p of Object.values(state.proposals)) {
    if (p.state === 'pending_approval' && Date.parse(p.expiresAt) <= now) {
      p.state = 'expired';
      p.history.push({ at: new Date(now).toISOString(), event: 'expired' });
    } else if (p.state === 'approved' && Date.parse(p.approval.tokenExpiresAt) + PROPOSAL_TTL_MS <= now) {
      // An approval nobody used within a day of its token lapsing: release the escrow.
      refundEscrow(state, p.action.payer, p.action.settleAmountMinor, { reason: 'Escrow released, approved proposal lapsed unused', ref: p.id, now });
      p.state = 'expired';
      p.history.push({ at: new Date(now).toISOString(), event: 'approval_lapsed' });
    }
  }
  for (const [id, q] of Object.entries(state.quotes)) if (Date.parse(q.expiresAt) + 3600_000 <= now) delete state.quotes[id];
}

// What an agent or a human sees. Never includes token hashes.
export function publicProposal(p) {
  if (!p) return null;
  const a = p.action;
  return {
    proposalId: p.id,
    state: p.state,
    kind: a.type,
    wao: a.wao ?? null,
    payer: a.payer,
    recipient: a.recipient,
    recipientAddress: a.recipientAddress,
    contributionRef: a.contributionRef,
    memo: a.memo,
    source: { currency: a.sourceCurrency, amount: a.sourceAmount },
    settle: { asset: a.asset, amount: fromMinor(a.settleAmountMinor, DIGITAL_CASH.decimals), simulated: true },
    quote: a.quote,
    actionHash: p.actionHash,
    proposedBy: p.proposedBy,
    proposedAt: p.proposedAt,
    expiresAt: p.expiresAt,
    approval: p.approval ? { approverId: p.approval.approverId, approverName: p.approval.approverName, approvedAt: p.approval.approvedAt, tokenExpiresAt: p.approval.tokenExpiresAt } : null,
    rejection: p.rejection ?? null,
    settlement: p.settlement ?? null,
    lastError: p.lastError ?? null,
  };
}

export function approvalInstructions(proposalId) {
  return `This transfer cannot settle until a human approves it. The approver runs: node telcoin-wao-mcp/bin/approve.mjs approve ${proposalId} --approver <human-id> --name "<full name>". The approver checks the amount and recipient, then gives the one-time approval token to the agent for settle_contribution_credit. Agents cannot approve.`;
}

export function createPayments({ store, fx, backend, clock = () => Date.now() }) {
  need(store && fx && backend, 'misconfigured', 'createPayments needs store, fx and backend.');

  async function quoteFx({ from, to = DIGITAL_CASH.symbol, amount } = {}) {
    const now = clock();
    return store.transact(state => {
      expireStale(state, now);
      const q = fx.quote({ from, to, amount }, now);
      state.quotes[q.quoteId] = q;
      const { rateScaled, ...shown } = q;
      return shown;
    });
  }

  async function proposeTransfer(input = {}, { proposer = 'agent:mcp-client' } = {}) {
    const now = clock();
    const { contributorId, recipientAddress = null, amount, currency = DIGITAL_CASH.symbol, quoteId = null, contributionRef, memo = '', idempotencyKey, waoId } = input;
    await sweep(now);
    return store.transact(state => {
      expireStale(state, now);
      const slot = idempotent(state, 'propose', idempotencyKey, { contributorId, recipientAddress, amount, currency, quoteId, contributionRef, memo, waoId }, now);
      if (slot.replay) {
        const current = state.proposals[slot.replay.proposalId];
        return current ? { ...slot.replay, ...publicProposal(current), idempotentReplay: true } : slot.replay;
      }

      need(typeof contributorId === 'string' && IDENTITY.test(contributorId), 'validation_failed', 'contributorId must be a WAO identity id (letters, digits and : _ . @ -, up to 64 characters).');
      need(!isTreasuryAccount(contributorId), 'validation_failed', 'A treasury cannot be the recipient.');
      let treasury = null;
      if (waoId !== undefined) {
        need(typeof waoId === 'string' && WAO_ID.test(waoId), 'validation_failed', 'waoId must be a WAO site id such as telcoin-builder-wao (lowercase letters, digits and -).');
        treasury = getTreasury(state, waoId);
        need(treasury, 'treasury_not_found', `${waoId} has no treasury yet. A human approver opens one with bin/approve.mjs treasury-open.`);
        need(treasury.status === 'active', 'treasury_paused', `The ${waoId} treasury is paused. A human approver can resume it.`);
      }
      need(recipientAddress === null || (typeof recipientAddress === 'string' && ADDRESS.test(recipientAddress)), 'validation_failed', 'recipientAddress, if given, must be a 0x-prefixed 20-byte testnet address.');
      need(typeof contributionRef === 'string' && REF.test(contributionRef), 'validation_failed', 'contributionRef (the contribution receipt id) is required: ASCII letters, digits and : _ . -, up to 120 characters.');
      need(typeof memo === 'string' && memo.length <= 280 && !UNSAFE_TEXT.test(memo), 'validation_failed', 'memo must be at most 280 characters with no control characters, line breaks or direction overrides.');
      const cur = fx.normalize(currency);
      const sourceMinor = toMinor(amount, CURRENCIES[cur].decimals);
      need(sourceMinor > 0n, 'validation_failed', 'amount must be greater than zero.');

      let settleMinor;
      let quote = null;
      if (cur === DIGITAL_CASH.symbol) {
        need(quoteId === null || quoteId === undefined, 'validation_failed', `No quote is needed when the amount is already in ${DIGITAL_CASH.symbol}; omit quoteId.`);
        settleMinor = sourceMinor;
      } else {
        need(typeof quoteId === 'string', 'quote_required', `Amounts in ${cur} need a quoteId from quote_fx (from ${cur} to ${DIGITAL_CASH.symbol}).`);
        const q = state.quotes[quoteId];
        need(q, 'quote_not_found', 'That quote does not exist or has been cleaned up. Request a new quote.');
        need(Date.parse(q.expiresAt) > now, 'quote_expired', 'That quote has expired. Request a new quote and propose again.');
        need(q.from === cur && q.to === DIGITAL_CASH.symbol, 'quote_mismatch', `That quote is ${q.from}->${q.to}; this transfer needs ${cur}->${DIGITAL_CASH.symbol}.`);
        need(!q.usedBy, 'quote_used', 'That quote already locked the rate for another proposal. Request a new quote.');
        settleMinor = fx.convertWithQuote(q, sourceMinor);
        quote = { quoteId: q.quoteId, rate: q.rate, source: q.source, live: q.live, asOf: q.asOf };
      }
      need(settleMinor > 0n, 'validation_failed', 'The converted amount rounds to zero.');
      need(settleMinor <= toMinor(MAX_TRANSFER, DIGITAL_CASH.decimals), 'over_limit', `The prototype caps one transfer at ${MAX_TRANSFER} ${DIGITAL_CASH.symbol}.`);
      if (treasury) need(settleMinor <= BigInt(treasury.perTransferCapMinor), 'over_limit', `The ${waoId} treasury caps one transfer at ${fromMinor(treasury.perTransferCapMinor, DIGITAL_CASH.decimals)} ${DIGITAL_CASH.symbol}.`);

      const duplicate = Object.values(state.proposals).find(p => contributionKey(p.action.contributionRef) === contributionKey(contributionRef) && LIVE_STATES.has(p.state));
      need(!duplicate, 'duplicate_contribution', `Contribution ${contributionRef} already has a live proposal (${duplicate?.id}, ${duplicate?.state}). One contribution earns one credit.`);

      const action = {
        type: 'contribution_credit',
        ...(treasury ? { wao: waoId } : {}),
        payer: treasury ? treasury.account : TREASURY_ID,
        recipient: contributorId,
        recipientAddress,
        asset: DIGITAL_CASH.symbol,
        settleAmountMinor: settleMinor.toString(),
        sourceCurrency: cur,
        sourceAmount: fromMinor(sourceMinor, CURRENCIES[cur].decimals),
        quote,
        contributionRef,
        memo,
      };
      const id = `tp_${randomUUID()}`;
      if (quote) state.quotes[quote.quoteId].usedBy = id;
      state.proposals[id] = {
        id, state: 'pending_approval', action, actionHash: actionHashOf(action),
        proposedBy: proposer, proposedAt: new Date(now).toISOString(), expiresAt: new Date(now + PROPOSAL_TTL_MS).toISOString(),
        approval: null, rejection: null, settlement: null, lastError: null,
        history: [{ at: new Date(now).toISOString(), event: 'proposed', by: proposer }],
      };
      const response = { ...publicProposal(state.proposals[id]), requiresHumanApproval: true, nextStep: approvalInstructions(id) };
      remember(state, slot, response, now);
      return response;
    });
  }

  // Human-only. The first call bootstraps the registry; later approvers need a registered sponsor.
  async function registerApprover({ approverId, approverName, passphrase, sponsorId, sponsorPassphrase } = {}) {
    const now = clock();
    return store.transact(state => {
      state.approvers ??= {};
      need(typeof approverId === 'string' && IDENTITY.test(approverId), 'validation_failed', 'approverId must be a WAO identity id.');
      need(!/^agent:/i.test(approverId), 'human_required', 'Agents cannot be approvers.');
      need(typeof approverName === 'string' && approverName.trim().length >= 2 && approverName.length <= 120 && !UNSAFE_TEXT.test(approverName), 'validation_failed', 'approverName (the human approver\'s full name) is required.');
      need(typeof passphrase === 'string' && passphrase.length >= PASSPHRASE_MIN && passphrase.length <= 1024, 'weak_passphrase', `The passphrase must be at least ${PASSPHRASE_MIN} characters.`);
      need(!state.approvers[approverId], 'approver_exists', `${approverId} is already registered.`);
      const bootstrap = Object.keys(state.approvers).length === 0;
      if (!bootstrap) {
        need(sponsorId, 'sponsor_required', 'Adding an approver needs an existing approver as sponsor (--sponsor).');
        verifyApprover(state, sponsorId, sponsorPassphrase);
      }
      const salt = randomBytes(16).toString('hex');
      state.approvers[approverId] = { name: approverName.trim(), salt, hash: passphraseHash(passphrase, salt), registeredAt: new Date(now).toISOString(), registeredBy: bootstrap ? 'bootstrap' : sponsorId };
      return { approverId, approverName: approverName.trim(), bootstrap };
    });
  }

  // Runs the expiry sweep in its own transaction so a later failing call cannot roll it back.
  async function sweep(now) {
    await store.transact(state => { expireStale(state, now); });
  }

  // Human-only. Called by bin/approve.mjs, never by an MCP tool.
  async function confirmProposal(proposalId, { approverId, approverPassphrase } = {}) {
    const now = clock();
    await sweep(now);
    return store.transact(state => {
      expireStale(state, now);
      const approver = verifyApprover(state, approverId, approverPassphrase);
      const approverName = approver.name;
      const p = state.proposals[proposalId];
      need(p, 'not_found', 'No proposal with that id.');
      need(approverId !== p.proposedBy, 'self_approval', 'The proposer cannot approve its own proposal.');
      need(actionHashOf(p.action) === p.actionHash, 'action_tampered', 'The stored action no longer matches its hash. Do not approve; propose again.');
      const reissue = p.state === 'approved' && p.approval && Date.parse(p.approval.tokenExpiresAt) <= now;
      need(p.state === 'pending_approval' || reissue, p.state === 'expired' ? 'proposal_expired' : 'invalid_state', `Proposal is ${p.state}; only a pending proposal (or an approved one whose token expired) can be approved.`);
      if (p.action.wao) {
        const t = getTreasury(state, p.action.wao);
        need(t && t.account === p.action.payer, 'treasury_not_found', `The ${p.action.wao} treasury no longer matches this proposal. Reject it and propose again.`);
        need(t.status === 'active', 'treasury_paused', `The ${p.action.wao} treasury is paused. Resume it before approving.`);
      }
      if (!reissue) {
        if (p.action.wao) {
          const t = getTreasury(state, p.action.wao);
          const spent = spentInWindow(state, p.action.wao, now);
          const amount = BigInt(p.action.settleAmountMinor);
          need(spent + amount <= BigInt(t.dailyBudgetMinor), 'budget_exceeded', `Approving this would take the ${p.action.wao} treasury past its 24 hour budget of ${fromMinor(t.dailyBudgetMinor, DIGITAL_CASH.decimals)} ${DIGITAL_CASH.symbol} (${fromMinor(spent, DIGITAL_CASH.decimals)} already approved). Wait, or raise the budget first.`);
        }
        lock(state, p.action.payer, p.action.settleAmountMinor, { reason: `Escrow for contribution credit ${p.action.contributionRef}`, ref: p.id, now });
      } else {
        need(p.approval.approverId === approverId, 'approver_mismatch', `Only the original approver (${p.approval.approverId}) can reissue this token.`);
      }
      const token = randomBytes(32).toString('hex');
      p.state = 'approved';
      const firstApprovedAt = reissue ? (p.approval.firstApprovedAt ?? p.approval.approvedAt) : new Date(now).toISOString();
      p.approval = {
        approverId, approverName: approverName.trim(), approvedAt: new Date(now).toISOString(), firstApprovedAt,
        actionHash: p.actionHash, tokenHash: sha256(token), tokenExpiresAt: new Date(now + APPROVAL_TOKEN_TTL_MS).toISOString(),
      };
      p.history.push({ at: new Date(now).toISOString(), event: reissue ? 'approval_token_reissued' : 'approved', by: approverId });
      return { approvalToken: token, proposal: publicProposal(p) };
    });
  }

  // Human-only. Rejects a pending or approved (unsettled) proposal and releases any escrow.
  async function rejectProposal(proposalId, { approverId, approverPassphrase, reason = '' } = {}) {
    const now = clock();
    await sweep(now);
    return store.transact(state => {
      verifyApprover(state, approverId, approverPassphrase);
      const p = state.proposals[proposalId];
      need(p, 'not_found', 'No proposal with that id.');
      need(['pending_approval', 'approved'].includes(p.state), 'invalid_state', `Proposal is ${p.state} and cannot be rejected.`);
      if (p.state === 'approved') refundEscrow(state, p.action.payer, p.action.settleAmountMinor, { reason: `Escrow released, proposal rejected`, ref: p.id, now });
      p.state = 'rejected';
      p.rejection = { by: approverId, at: new Date(now).toISOString(), reason: String(reason).slice(0, 280) };
      p.history.push({ at: new Date(now).toISOString(), event: 'rejected', by: approverId });
      return publicProposal(p);
    });
  }

  async function settleContributionCredit({ proposalId, approvalToken, idempotencyKey } = {}) {
    const now = clock();
    await sweep(now);
    const claimed = await store.transact(state => {
      expireStale(state, now);
      const slot = idempotent(state, 'settle', idempotencyKey, { proposalId, tokenHash: sha256(String(approvalToken ?? '')) }, now);
      if (slot.replay) return { replay: slot.replay };
      const p = state.proposals[proposalId];
      need(p, 'not_found', 'No proposal with that id.');
      need(p.state !== 'pending_approval', 'approval_required', 'This transfer is waiting for human approval and cannot settle yet.', { nextStep: approvalInstructions(p.id) });
      need(p.state !== 'settled', 'already_settled', 'This proposal is already settled.', { settlement: p.settlement });
      need(p.state !== 'settling', 'settlement_in_progress', 'Settlement for this proposal is already running. Retry with the same idempotencyKey.');
      need(p.state === 'approved', 'invalid_state', `Proposal is ${p.state} and cannot settle.`);
      need(typeof approvalToken === 'string' && /^[0-9a-f]{64}$/.test(approvalToken), 'invalid_approval_token', 'Supply the approval token the human approver received.');
      const supplied = Buffer.from(sha256(approvalToken), 'hex');
      const stored = Buffer.from(p.approval.tokenHash, 'hex');
      need(supplied.length === stored.length && timingSafeEqual(supplied, stored), 'invalid_approval_token', 'That approval token does not match this proposal.');
      need(Date.parse(p.approval.tokenExpiresAt) > now, 'approval_expired', 'The approval token has expired. The approver can reissue it with bin/approve.mjs approve.');
      need(actionHashOf(p.action) === p.actionHash && p.approval.actionHash === p.actionHash, 'action_tampered', 'The action changed after approval. Settlement refused.');
      if (p.action.wao) {
        const t = getTreasury(state, p.action.wao);
        need(t && t.account === p.action.payer, 'treasury_not_found', `The ${p.action.wao} treasury no longer matches this proposal. Settlement refused.`);
        need(t.status === 'active', 'treasury_paused', `The ${p.action.wao} treasury is paused, so nothing pays out. Escrow stays locked until a human resumes the treasury or rejects the proposal.`);
      }
      const claim = randomUUID();
      p.state = 'settling';
      p.claim = claim;
      p.settleSlot = slot.id;
      p.settlingSince = new Date(now).toISOString();
      p.history.push({ at: new Date(now).toISOString(), event: 'settlement_started', backend: backend.name });
      state.idempotency[slot.id] = { payloadHash: slot.payloadHash, state: 'pending', at: new Date(now).toISOString() };
      return { claim, slotId: slot.id, proposal: structuredClone(p) };
    });
    if (claimed.replay) return claimed.replay;

    let outcome;
    try {
      outcome = await backend.settle({ proposal: { ...claimed.proposal, settleAmountMinor: claimed.proposal.action.settleAmountMinor, recipientAddress: claimed.proposal.action.recipientAddress }, now });
    } catch (error) {
      await store.transact(state => {
        const p = state.proposals[proposalId];
        if (p?.state === 'settling' && p.claim === claimed.claim) {
          p.state = 'approved';
          delete p.claim;
          delete p.settleSlot;
          delete p.settlingSince;
          p.lastError = { at: new Date(clock()).toISOString(), code: error.code || 'settlement_failed', message: error.message };
          p.history.push({ at: new Date(clock()).toISOString(), event: 'settlement_failed', code: error.code || 'settlement_failed' });
        }
        delete state.idempotency[claimed.slotId]; // nothing moved; the same key may retry
      });
      throw new PaymentError(error.code || 'settlement_failed', error.message);
    }

    return store.transact(state => {
      const p = state.proposals[proposalId];
      need(p?.state === 'settling' && p.claim === claimed.claim, 'claim_lost', 'The settlement claim was lost. Nothing was credited; check the proposal state.');
      const finishedAt = clock();
      settleFromEscrow(state, p.action.payer, p.action.recipient, p.action.settleAmountMinor, { reason: `Contribution credit ${p.action.contributionRef}`, ref: p.id, now: finishedAt });
      p.state = 'settled';
      delete p.claim;
      delete p.settleSlot;
      delete p.settlingSince;
      p.lastError = null;
      p.settlement = { reference: outcome.reference, backend: backend.name, chainId: backend.chainId, simulated: backend.simulated, settledAt: new Date(finishedAt).toISOString(), approvedBy: p.approval.approverId };
      p.history.push({ at: new Date(finishedAt).toISOString(), event: 'settled', reference: outcome.reference });
      const bal = balanceOf(state, p.action.recipient);
      const response = {
        ...publicProposal(p),
        recipientBalance: { asset: DIGITAL_CASH.symbol, available: fromMinor(bal.available, DIGITAL_CASH.decimals), simulated: true },
        note: backend.simulated ? 'Settled on the simulated ledger. No chain transaction was made and no real funds moved.' : 'Settled through the configured backend.',
      };
      state.idempotency[claimed.slotId] = { payloadHash: state.idempotency[claimed.slotId]?.payloadHash, state: 'done', response, at: new Date(finishedAt).toISOString() };
      return response;
    });
  }

  // Human-only. Returns a proposal stuck in 'settling' (process crashed between claim and finish)
  // to 'approved' so it can be retried or rejected. With a real chain backend the approver must first
  // confirm on the explorer that no release transaction landed; the simulated backend moves nothing.
  async function recoverProposal(proposalId, { approverId, approverPassphrase } = {}) {
    const now = clock();
    return store.transact(state => {
      verifyApprover(state, approverId, approverPassphrase);
      const p = state.proposals[proposalId];
      need(p, 'not_found', 'No proposal with that id.');
      need(p.state === 'settling', 'invalid_state', `Proposal is ${p.state}; only a proposal stuck in settling can be recovered.`);
      need(now - Date.parse(p.settlingSince ?? 0) >= RECOVER_AFTER_MS, 'recover_too_soon', 'Settlement started less than 10 minutes ago and may still be running. Wait, then recover.');
      if (p.settleSlot) delete state.idempotency[p.settleSlot];
      delete p.claim;
      delete p.settleSlot;
      delete p.settlingSince;
      p.state = 'approved';
      p.lastError = { at: new Date(now).toISOString(), code: 'recovered', message: `Returned to approved by ${approverId} after an interrupted settlement.` };
      p.history.push({ at: new Date(now).toISOString(), event: 'recovered', by: approverId });
      return publicProposal(p);
    });
  }

  // Human-only (bin/approve.mjs). Opens a treasury for one WAO with its own caps. Starts empty.
  async function openTreasury({ approverId, approverPassphrase, waoId, name, perTransferCap, dailyBudget } = {}) {
    const now = clock();
    return store.transact(state => {
      verifyApprover(state, approverId, approverPassphrase);
      need(typeof waoId === 'string' && WAO_ID.test(waoId), 'validation_failed', 'waoId must be a WAO site id such as telcoin-builder-wao (lowercase letters, digits and -).');
      need(typeof name === 'string' && name.trim().length >= 2 && name.length <= 120 && !UNSAFE_TEXT.test(name), 'validation_failed', 'name (the WAO\'s display name) is required, plain text, up to 120 characters.');
      state.treasuries ??= {};
      need(!getTreasury(state, waoId), 'treasury_exists', `${waoId} already has a treasury.`);
      const account = treasuryAccount(waoId);
      need(!state.accounts[account] && !state.ledger.some(r => r.entity === account), 'treasury_exists', `The account ${account} already has history. Nothing was opened.`);
      const settings = treasurySettings({ perTransferCap, dailyBudget }, need);
      state.treasuries[waoId] = { waoId, name: name.trim(), account, status: 'active', ...settings, openedBy: approverId, openedAt: new Date(now).toISOString(), history: [{ at: new Date(now).toISOString(), event: 'opened', by: approverId }] };
      return treasuryView(state, waoId, now);
    });
  }

  // Human-only. Moves mock teUSD from the root treasury into one WAO's treasury. Nothing is minted.
  async function fundTreasury({ approverId, approverPassphrase, waoId, amount } = {}) {
    const now = clock();
    return store.transact(state => {
      verifyApprover(state, approverId, approverPassphrase);
      const t = getTreasury(state, waoId);
      need(t, 'treasury_not_found', `${waoId} has no treasury.`);
      const minor = toMinor(amount, DIGITAL_CASH.decimals);
      need(minor > 0n, 'validation_failed', 'amount must be greater than zero.');
      transfer(state, TREASURY_ID, t.account, minor, { reason: `Fund ${waoId} treasury (simulated, no value)`, ref: `fund:${waoId}`, now });
      t.history.push({ at: new Date(now).toISOString(), event: 'funded', by: approverId, amount: fromMinor(minor, DIGITAL_CASH.decimals) });
      return treasuryView(state, waoId, now);
    });
  }

  // Human-only. Pause stops new proposals and approvals for that WAO; resume reopens it.
  async function setTreasuryStatus({ approverId, approverPassphrase, waoId, status } = {}) {
    const now = clock();
    return store.transact(state => {
      verifyApprover(state, approverId, approverPassphrase);
      const t = getTreasury(state, waoId);
      need(t, 'treasury_not_found', `${waoId} has no treasury.`);
      need(status === 'active' || status === 'paused', 'validation_failed', 'status must be active or paused.');
      t.status = status;
      t.history.push({ at: new Date(now).toISOString(), event: status === 'paused' ? 'paused' : 'resumed', by: approverId });
      return treasuryView(state, waoId, now);
    });
  }

  // Read only; safe for agents. One WAO, or every WAO treasury.
  async function treasuryStatus({ waoId } = {}) {
    const now = clock();
    const state = await store.read();
    if (waoId !== undefined) {
      const view = treasuryView(state, waoId, now);
      need(view, 'treasury_not_found', `${waoId} has no treasury.`);
      return view;
    }
    return { asset: DIGITAL_CASH.symbol, simulated: true, treasuries: Object.keys(state.treasuries ?? {}).sort().map(id => treasuryView(state, id, now)) };
  }

  async function getProposal(proposalId) {
    const state = await store.read();
    return publicProposal(state.proposals[proposalId]);
  }

  async function listProposals() {
    const state = await store.read();
    return Object.values(state.proposals).map(publicProposal);
  }

  async function ledgerView() {
    const state = await store.read();
    return {
      asset: DIGITAL_CASH.symbol,
      simulated: true,
      accounts: Object.fromEntries(Object.entries(state.accounts).map(([id, a]) => [id, { available: fromMinor(a.available, DIGITAL_CASH.decimals), locked: fromMinor(a.locked, DIGITAL_CASH.decimals) }])),
      rows: state.ledger.map(r => ({ ...r, available: fromMinor(r.available, DIGITAL_CASH.decimals), locked: fromMinor(r.locked, DIGITAL_CASH.decimals) })),
    };
  }

  return { quoteFx, proposeTransfer, openTreasury, fundTreasury, setTreasuryStatus, treasuryStatus, registerApprover, confirmProposal, rejectProposal, recoverProposal, settleContributionCredit, getProposal, listProposals, ledgerView, backend };
}
