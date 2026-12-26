#!/usr/bin/env node
// Human approval CLI for WAO payment proposals. This is the human side of the approval gate and is
// intentionally not exposed over MCP.
//
//   node bin/approve.mjs list
//   node bin/approve.mjs show <proposalId>
//   node bin/approve.mjs approve <proposalId> --approver human:greg --name "Greg Kerr"
//   node bin/approve.mjs reject  <proposalId> --approver human:greg [--reason "..."]
//   node bin/approve.mjs recover <proposalId> --approver human:greg   (stuck in settling after a crash)
//   node bin/approve.mjs ledger
//
// approve and reject need an interactive terminal: the approver re-types the settle amount to
// confirm. There is no --yes flag. This is an attestation by whoever sits at the keyboard, not
// proof of identity; keep the state file readable only by the approver's account.

import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { paymentsFromEnv } from '../src/runtime.mjs';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { approver: { type: 'string' }, name: { type: 'string' }, reason: { type: 'string' }, json: { type: 'boolean' } },
});
const [command, proposalId] = positionals;
const out = value => process.stdout.write((typeof value === 'string' ? value : JSON.stringify(value, null, 2)) + '\n');
const die = (message, code = 1) => { process.stderr.write(message + '\n'); process.exit(code); };

function summary(p) {
  return [
    `Proposal   ${p.proposalId}  [${p.state}]`,
    `Pay        ${p.settle.amount} ${p.settle.asset} (simulated, no value)`,
    `To         ${p.recipient}${p.recipientAddress ? ' / ' + p.recipientAddress : ''}`,
    `From       ${p.payer}`,
    `For        contribution ${p.contributionRef}${p.memo ? ' — ' + p.memo : ''}`,
    `Source     ${p.source.amount} ${p.source.currency}${p.quote ? ` at ${p.quote.rate} (${p.quote.source}, quote not live price)` : ''}`,
    `Proposed   by ${p.proposedBy} at ${p.proposedAt}; expires ${p.expiresAt}`,
    `Action     ${p.actionHash}`,
  ].join('\n');
}

async function confirmAtKeyboard(p, verb) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) die(`${verb} needs an interactive terminal so a human can confirm. Nothing was changed.`, 3);
  out(summary(p));
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const typed = (await rl.question(`\nType the amount (${p.settle.amount}) to ${verb}, or anything else to cancel: `)).trim();
    if (typed !== p.settle.amount) die('Cancelled. Nothing was changed.', 4);
  } finally { rl.close(); }
}

const payments = paymentsFromEnv();
try {
  switch (command) {
    case 'list': {
      const all = await payments.listProposals();
      if (values.json) out(all);
      else if (!all.length) out('No proposals.');
      else for (const p of all) out(`${p.proposalId}  ${p.state.padEnd(16)}  ${p.settle.amount} ${p.settle.asset} -> ${p.recipient}  (${p.contributionRef})`);
      break;
    }
    case 'show': {
      const p = await payments.getProposal(proposalId);
      if (!p) die('No proposal with that id.', 2);
      out(values.json ? p : summary(p));
      break;
    }
    case 'approve': {
      if (!values.approver || !values.name) die('approve needs --approver <human-id> and --name "<full name>".', 2);
      const p = await payments.getProposal(proposalId);
      if (!p) die('No proposal with that id.', 2);
      await confirmAtKeyboard(p, 'approve');
      const { approvalToken, proposal } = await payments.confirmProposal(proposalId, { approverId: values.approver, approverName: values.name });
      out(`\nApproved by ${proposal.approval.approverName} (${proposal.approval.approverId}). Escrow locked.`);
      out(`One-time approval token (expires ${proposal.approval.tokenExpiresAt}):\n${approvalToken}`);
      out('Give this token to the agent for settle_contribution_credit. Anyone holding it can settle this one proposal.');
      break;
    }
    case 'reject': {
      if (!values.approver) die('reject needs --approver <human-id>.', 2);
      const p = await payments.getProposal(proposalId);
      if (!p) die('No proposal with that id.', 2);
      await confirmAtKeyboard(p, 'reject');
      const result = await payments.rejectProposal(proposalId, { approverId: values.approver, reason: values.reason ?? '' });
      out(`Rejected. State: ${result.state}. Any escrow was released.`);
      break;
    }
    case 'recover': {
      if (!values.approver) die('recover needs --approver <human-id>.', 2);
      const p = await payments.getProposal(proposalId);
      if (!p) die('No proposal with that id.', 2);
      await confirmAtKeyboard(p, 'recover');
      const result = await payments.recoverProposal(proposalId, { approverId: values.approver });
      out(`Recovered. State: ${result.state}. Retry settlement or reject it.`);
      break;
    }
    case 'ledger':
      out(await payments.ledgerView());
      break;
    default:
      die('Usage: approve.mjs list | show <id> | approve <id> --approver <id> --name "<name>" | reject <id> --approver <id> [--reason "..."] | recover <id> --approver <id> | ledger', 2);
  }
} catch (error) {
  die(`${error.code ? error.code + ': ' : ''}${error.message}`);
}
