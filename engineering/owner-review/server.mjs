// Standalone Engineering fixture. Never imported by the Worker or MCP.
import { createServer } from 'node:http';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const assets = new Map([['/', 'index.html'], ['/app.js', 'app.js'], ['/style.css', 'style.css']]);
const digest = object => createHash('sha256').update(JSON.stringify(object)).digest('hex');
const exact = (obj, fields) => Object.keys(obj).sort().join(' ') === fields &&
  Object.keys(obj).every(k => !k.includes(' '));
const owner = { id: 'fixture-owner', kind: 'human', role: 'owner' };
export function fixtures() {
  return [
    ['Sales', 'Draft a sample sales brief. No contact or sending.', 'Example product outline'],
    ['Preparedness', 'Draft a tabletop checklist. No alerts or dispatch.', 'Fictional drill scenario'],
    ['Alignment', 'Compare two sample goals. No policy changes.', 'Example goals A and B']
  ].map(([name, scope, evidence]) => ({
    id: name.toLowerCase(), name: name + ' WAO', action: 'Propose activation',
    version: 1, scope, evidence, owner: owner.id, proposer: 'fixture-builder'
  }));
}

// Test seams are process-local only. No HTTP identity selection or fixture editing.
export async function start({ now = Date.now, rows = fixtures(), actor = owner } = {}) {
  const launch = randomUUID();
  const deadline = now() + 60000;
  let session, expires, origin;
  const challenges = new Map(), receipts = [], retries = new Map();
  const history = row => receipts.filter(r => r.id === row.id && r.version === row.version);
  const permitted = row => actor.kind === 'human' && actor.role === 'owner' &&
    actor.id === row.owner && actor.id !== row.proposer;
  const server = createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    const fail = (status, error) => send(status, { error });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
    if ('http://' + req.headers.host !== origin) return fail(403, 'Wrong host');
    if (req.method === 'GET' && assets.has(req.url)) {
      const file = assets.get(req.url);
      res.setHeader('Content-Type', ({ html:'text/html', js:'text/javascript', css:'text/css' })[file.split('.')[1]] + '; charset=utf-8');
      return res.end(readFileSync(new URL(file, import.meta.url)));
    }
    if (req.method !== 'POST' || req.url !== '/fixture') return fail(404, 'Mock only');
    if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')
      return fail(403, 'Same-origin JSON required');
    let b;
    try {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 4096) return fail(413, 'Too large');
      }
      b = JSON.parse(raw);
      if (!b || typeof b !== 'object' || Array.isArray(b)) throw Error();
    } catch { return fail(400, 'Invalid JSON'); }
    // No await from authentication through append: one atomic turn in one process.
    if (b.op === 'open' && exact(b, 'launch op') && !session && b.launch === launch && now() < deadline) {
      session = randomUUID();
      expires = now() + 900000;
      return send(200, { session });
    }
    if (!session || now() >= expires || req.headers.authorization !== 'Bearer ' + session)
      return fail(401, 'Reopen the local demo to sign in');
    if (b.op === 'list' && exact(b, 'op')) {
      if (!rows.some(permitted)) return fail(403, 'Not the reviewing owner');
      return send(200, rows.filter(permitted).map(row => ({
        ...row, digest: digest(row), receipts: history(row), active: false, reputationChange: 0
      })));
    }
    const row = rows.find(r => r.id === b.id);
    if (!row || !permitted(row)) return fail(403, 'Not the reviewing owner');
    if (row.version !== b.version || digest(row) !== b.digest)
      return fail(409, 'Proposal changed. Reload to review.');
    const binding = [session, actor.id, b.id, b.version, b.digest, b.choice];
    if (b.op === 'cancel' && exact(b, 'choice digest id nonce op version')) {
      const pending = challenges.get(row.id);
      if (!pending || pending.nonce !== b.nonce || pending.bound !== digest(binding))
        return fail(409, 'Confirmation already replaced');
      challenges.delete(row.id);
      return send(200, { cancelled:true });
    }
    const last = history(row).at(-1);
    if (last && last.digest !== b.digest) return fail(409, 'Revision mismatch');
    if (b.op === 'confirm') {
      if (!exact(b, 'choice confirmed digest id key nonce op version') || b.confirmed !== true ||
          typeof b.key !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(b.key))
        return fail(400, 'Fresh confirmation required');
      const prior = retries.get(b.key);
      if (prior) {
        if (prior.signature !== digest([...binding, b.nonce]) || last !== prior.receipt)
          return fail(409, 'Conflicting or superseded retry');
        return send(200, last);
      }
    } else if (b.op !== 'challenge' || !exact(b, 'choice digest id op version')) {
      return fail(400, 'Unsupported fixture request');
    }
    const allowed = !last ? ['approve', 'decline'] : last.choice === 'approve' ? ['revoke'] : [];
    if (!allowed.includes(b.choice)) return fail(409, 'Decision closed or conflicting');
    if (b.op === 'challenge') {
      const nonce = randomUUID();
      challenges.set(row.id, { nonce, bound: digest(binding), until: now() + 60000 });
      return send(200, { nonce });
    }
    const challenge = challenges.get(row.id);
    if (!challenge || challenge.nonce !== b.nonce || challenge.bound !== digest(binding) || now() >= challenge.until)
      return fail(409, 'Confirmation invalid or expired. Review again.');
    challenges.delete(row.id);
    const receipt = Object.freeze({
      receipt: randomUUID(), mockOnly: true, reviewer: actor.id, id: row.id, action: row.action,
      version: row.version, digest: b.digest, choice: b.choice, at: new Date(now()).toISOString(),
      supersedes: last?.receipt ?? null, active: false, reputationChange: 0
    });
    receipts.push(receipt);
    retries.set(b.key, { signature: digest([...binding, b.nonce]), receipt });
    return send(201, receipt);
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  return { server, origin, launch };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server, origin, launch } = await start();
  console.log('Opening Engineering mock. Ctrl+C stops the server and clears receipts.');
  execFile('/usr/bin/open', [origin + '/#' + launch], err => {
    if (err) { console.error('Browser launch failed'); server.close(); }
  });
}
