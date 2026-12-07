import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { publicParticipation, moderateContribution } from '../team/participation.mjs';

const origin = 'https://local-public-api.test';
const input = { site: 'wao-platform', kind: 'challenge', title: 'Local public API regression', summary: 'Build an isolated synthetic regression for contribution receipt and human review.', audience: 'Local test builders', criteria: 'Receipt is pending until explicit owner review and duplicate retries do not create records.', byline: 'Local-only test agent' };
const send = (db, path, method = 'GET', body) => {
  const url = new URL(path, origin);
  const request = new Request(url, { method, headers: { 'CF-Connecting-IP': '127.0.0.1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return publicParticipation(request, { TEAM_DB: db }, url);
};

test('real local D1 preserves pending receipt, deduplication and human-only promotion trigger', async () => {
  const db = createD1();
  try {
    await seedD1(db);
    await db.prepare("INSERT INTO team_members(id,name,home,role,key_hash) VALUES('local-owner','Local reviewer','wao-platform','owner',?)").bind('a'.repeat(64)).run();
    const submitted = await send(db, '/api/public/contributions', 'POST', input);
    assert.equal(submitted.status, 202);
    const receipt = await submitted.json();
    assert.equal(receipt.status, 'pending');
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM public_contributions').first()).n, 1);
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM team_proposals').first()).n, 0);
    assert.deepEqual(await (await send(db, '/api/public/contributions', 'POST', input)).json(), receipt);
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM public_contributions').first()).n, 1);
    const before = await (await send(db, '/api/public/contributions/' + receipt.receiptId)).json();
    assert.equal(before.status, 'pending');
    assert.equal(before.missionStatus, null);
    const url = new URL('/api/team/contributions/' + receipt.receiptId, origin);
    const reviewed = await moderateContribution(new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ status: 'promoted' }) }), url, db, { id: 'local-owner' }, '/contributions/' + receipt.receiptId);
    assert.deepEqual(await reviewed.json(), { receiptId: receipt.receiptId, status: 'promoted' });
    const after = await (await send(db, '/api/public/contributions/' + receipt.receiptId)).json();
    assert.equal(after.status, 'promoted');
    assert.equal(after.missionStatus, 'open');
    const proposal = await db.prepare('SELECT id,proposer,problem FROM team_proposals WHERE id=?').bind(receipt.receiptId).first();
    assert.equal(proposal.proposer, 'local-owner');
    assert.match(proposal.problem, /Public contribution by Local-only test agent/);
  } finally { db.close(); }
});

test('real local D1 rejects a sixth unique daily contribution but permits an exact retry', async () => {
  const db = createD1();
  try {
    await seedD1(db);
    let first;
    for (let i = 0; i < 5; i++) {
      const response = await send(db, '/api/public/contributions', 'POST', { ...input, title: input.title + ' ' + i });
      assert.equal(response.status, 202);
      const receipt = await response.json();
      if (!i) first = receipt;
    }
    const limited = await send(db, '/api/public/contributions', 'POST', { ...input, title: input.title + ' sixth' });
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).error.code, 'rate_limited');
    assert.ok(Number(limited.headers.get('Retry-After')) > 0);
    assert.equal(limited.headers.get('RateLimit-Remaining'), '0');
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM public_contributions').first()).n, 5);
    const retry = await send(db, '/api/public/contributions', 'POST', { ...input, title: input.title + ' 0' });
    assert.equal(retry.status, 202);
    assert.deepEqual(await retry.json(), first);
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM team_proposals').first()).n, 0);
  } finally { db.close(); }
});
