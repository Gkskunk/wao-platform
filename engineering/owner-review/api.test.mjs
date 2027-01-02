import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { start, fixtures } from './server.mjs';

async function setup(t) {
  const actor = { id:'fixture-owner', kind:'human', role:'owner' };
  const rows = fixtures();
  let clock = 100000, session;
  const { server, origin, launch } = await start({ actor, rows, now:() => clock });
  t.after(() => server.close());
  async function call(body, status = 200, headers = {}, path = '/fixture') {
    const res = await fetch(origin + path, {
      method:'POST', headers:{ origin, 'content-type':'application/json', authorization:'Bearer ' + session, ...headers },
      body:JSON.stringify(body)
    });
    const data = await res.json();
    assert.equal(res.status, status, data.error);
    return data;
  }
  const open = { op:'open', launch };
  const list = { op:'list' };
  await call(list, 401);
  session = (await call(open)).session;
  const [row] = await call(list);
  assert.equal(row.digest, createHash('sha256').update(JSON.stringify(rows[0])).digest('hex'));
  const challenge = { op:'challenge', id:row.id, version:row.version, digest:row.digest, choice:'approve' };
  const prepare = async (choice = 'approve') => ({
    ...challenge, choice, ...await call({ ...challenge, choice }), op:'confirm', confirmed:true, key:randomUUID()
  });
  return { call, open, list, rows, actor, challenge, prepare, advance:ms => clock += ms };
}

test('one-time bootstrap, no caller role, foreign origin, bearer or expired session', async t => {
  const { call, open, list, advance, prepare } = await setup(t);
  await call(open, 403);
  await call(list, 403, { origin:'https://example.invalid' });
  await call(list, 401, { authorization:'Bearer fake', 'X-WAO-Human-Confirmed':'true' });
  const b = await prepare();
  await call({ ...b, role:'owner' }, 400);
  advance(900000);
  await call(b, 401);
});

test('role, kind, principal and proposer checked again at decision time', async t => {
  const { actor, call, list, prepare, rows } = await setup(t);
  const b = await prepare();
  for (const change of [{ role:'reader' }, { kind:'agent' }, { id:'different' }]) {
    const saved = { ...actor };
    Object.assign(actor, change);
    await call(list, 403);
    await call(b, 403);
    Object.assign(actor, saved);
  }
  rows[0].proposer = actor.id;
  await call(b, 403);
  assert.equal((await call(list)).length, 2);
});

test('fresh, scoped, explicit challenge only; replacement and timeout invalidate', async t => {
  const { call, list, prepare, advance } = await setup(t);
  const b = await prepare();
  await call({ ...b, confirmed:false }, 400);
  await call({ ...b, nonce:'old' }, 409);
  await call({ ...b, choice:'decline' }, 409);
  const other = (await call(list))[1];
  await call({ ...b, id:other.id, digest:other.digest }, 409);
  const next = await prepare();
  await call(b, 409);
  advance(60000);
  await call(next, 409);
  assert.ok((await call(list)).every(r => !r.receipts.length));
});

test('reject old revision, digest mismatch and changed underlying proposal', async t => {
  const { call, prepare, rows, list } = await setup(t);
  const b = await prepare();
  await call({ ...b, digest:'tampered' }, 409);
  rows[0].scope += ' modified';
  await call(b, 409);
  rows[0].version++;
  await call({ ...b, digest:(await call(list))[0].digest }, 409);
  assert.deepEqual((await call(list))[0].receipts, []);
});

test('cancel invalidates the exact challenge without a receipt', async t => {
  const { call, prepare, challenge, list } = await setup(t);
  const b = await prepare();
  await call({ ...challenge, op:'cancel', nonce:b.nonce });
  await call(b, 409);
  assert.deepEqual((await call(list))[0].receipts, []);
});

test('concurrent retries append once; conflict, replay, revoked retry and execution fail', async t => {
  const { call, prepare, challenge, list } = await setup(t);
  const b = await prepare();
  const receipt = await call(b, 201);
  for (const r of await Promise.all([call(b), call(b)])) assert.deepEqual(r, receipt);
  await call({ ...b, key:randomUUID() }, 409);
  await call({ ...b, choice:'decline' }, 409);
  await call({ ...challenge, choice:'decline' }, 409);
  const revoke = await prepare('revoke');
  const revoked = await call(revoke, 201);
  assert.equal(revoked.supersedes, receipt.receipt);
  await call(b, 409);
  await call(challenge, 409);
  await call({ op:'activate' }, 404, {}, '/activate');
  await call({ ...challenge, op:'commit' }, 400);
  const rows = await call(list);
  assert.deepEqual(rows[0].receipts, [receipt, revoked]);
  assert.ok(rows.every(r => !r.active && r.reputationChange === 0));
});

test('decline is terminal and cannot be converted to approval', async t => {
  const { call, prepare, challenge, list } = await setup(t);
  const b = await prepare('decline');
  await call(b, 201);
  await call(challenge, 409);
  await call({ ...b, choice:'approve', key:randomUUID() }, 409);
  assert.equal((await call(list))[0].receipts[0].choice, 'decline');
});
