#!/usr/bin/env node
// Human approval CLI for WAO payment proposals. This is the human side of the approval gate and is
// intentionally not exposed over MCP.
//
//   node bin/approve.mjs register --approver human:greg --name "Greg Kerr" [--sponsor human:existing]
//   node bin/approve.mjs list
//   node bin/approve.mjs show <proposalId>
//   node bin/approve.mjs approve <proposalId> --approver human:greg
//   node bin/approve.mjs reject  <proposalId> --approver human:greg [--reason "..."]
//   node bin/approve.mjs recover <proposalId> --approver human:greg   (stuck in settling after a crash)
//   node bin/approve.mjs ledger
//
// register, approve, reject and recover need an interactive terminal: the approver types their
// passphrase (never echoed, never stored in plain text) and re-types the settle amount. There is no
// --yes flag and no way to pass a passphrase as an argument or environment variable. This is an attestation by whoever sits at the keyboard, not
// proof of identity; keep the state file readable only by the approver's account.

import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { paymentsFromEnv } from '../src/runtime.mjs';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { approver: { type: 'string' }, name: { type: 'string' }, sponsor: { type: 'string' }, reason: { type: 'string' }, json: { type: 'boolean' } },
});
const [command, proposalId] = positionals;
const out = value => process.stdout.write((typeof value === 'string' ? value : JSON.stringify(value, null, 2)) + '\n');
const die = (message, code = 1) => { process.stderr.write(message + '\n'); process.exit(code); };

// Show stored text safely: control characters, line breaks and direction overrides are escaped so
// a crafted memo or id cannot redraw or spoof lines of this approval screen.
const safe = value => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, c => `\\u{${c.codePointAt(0).toString(16)}}`);

function summary(raw) {
  const p = JSON.parse(JSON.stringify(raw), (key, value) => typeof value === 'string' ? safe(value) : value);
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

function requireTerminal(verb) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) die(`${verb} needs an interactive terminal so a human can confirm. Nothing was changed.`, 3);
}

// Reads a line without echoing it.
async function secret(prompt) {
  requireTerminal('This step');
  return new Promise((resolve, reject) => {
    process.stdout.write(prompt);
    const stdin = process.stdin;
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = chunk => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') { cleanup(); process.stdout.write('\n'); return resolve(value); }
        if (ch === '\u0003') { cleanup(); process.stdout.write('\n'); return reject(Object.assign(new Error('Cancelled. Nothing was changed.'), { code: 'cancelled' })); }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1); else value += ch;
      }
    };
    const cleanup = () => { stdin.off('data', onData); stdin.setRawMode(false); stdin.pause(); };
    stdin.on('data', onData);
  });
}

async function confirmAtKeyboard(p, verb) {
  requireTerminal(verb);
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
      else for (const p of all) out(`${p.proposalId}  ${p.state.padEnd(16)}  ${p.settle.amount} ${p.settle.asset} -> ${safe(p.recipient)}  (${safe(p.contributionRef)})`);
      break;
    }
    case 'show': {
      const p = await payments.getProposal(proposalId);
      if (!p) die('No proposal with that id.', 2);
      out(values.json ? p : summary(p));
      break;
    }
    case 'register': {
      if (!values.approver || !values.name) die('register needs --approver <human-id> and --name "<full name>".', 2);
      requireTerminal('register');
      const passphrase = await secret(`New passphrase for ${values.approver} (12+ characters): `);
      const again = await secret('Type it again: ');
      if (passphrase !== again) die('Passphrases do not match. Nothing was changed.', 4);
      const sponsorPassphrase = values.sponsor ? await secret(`Passphrase for sponsor ${values.sponsor}: `) : undefined;
      const result = await payments.registerApprover({ approverId: values.approver, approverName: values.name, passphrase, sponsorId: values.sponsor, sponsorPassphrase });
      out(`Registered ${result.approverName} (${result.approverId})${result.bootstrap ? ' as the first approver' : ''}.`);
      break;
    }
    case 'approve': {
      if (!values.approver) die('approve needs --approver <human-id>.', 2);
      const p = await payments.getProposal(proposalId);
      if (!p) die('No proposal with that id.', 2);
      await confirmAtKeyboard(p, 'approve');
      const approverPassphrase = await secret(`Passphrase for ${values.approver}: `);
      const { approvalToken, proposal } = await payments.confirmProposal(proposalId, { approverId: values.approver, approverPassphrase });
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
      const approverPassphrase = await secret(`Passphrase for ${values.approver}: `);
      const result = await payments.rejectProposal(proposalId, { approverId: values.approver, approverPassphrase, reason: values.reason ?? '' });
      out(`Rejected. State: ${result.state}. Any escrow was released.`);
      break;
    }
    case 'recover': {
      if (!values.approver) die('recover needs --approver <human-id>.', 2);
      const p = await payments.getProposal(proposalId);
      if (!p) die('No proposal with that id.', 2);
      await confirmAtKeyboard(p, 'recover');
      const approverPassphrase = await secret(`Passphrase for ${values.approver}: `);
      const result = await payments.recoverProposal(proposalId, { approverId: values.approver, approverPassphrase });
      out(`Recovered. State: ${result.state}. Retry settlement or reject it.`);
      break;
    }
    case 'ledger':
      out(await payments.ledgerView());
      break;
    default:
      die('Usage: approve.mjs register --approver <id> --name "<name>" [--sponsor <id>] | list | show <id> | approve <id> --approver <id> | reject <id> --approver <id> [--reason "..."] | recover <id> --approver <id> | ledger', 2);
  }
} catch (error) {
  die(`${error.code ? error.code + ': ' : ''}${error.message}`);
}
