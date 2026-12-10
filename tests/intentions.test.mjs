import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { networkApi } from '../team/network.mjs';
import { CAPABILITIES, mcpTools } from '../team/capabilities.mjs';

// Game of Intentions PR 1: create / join / status / manage. The game link grants a seat in
// one game only; registration stays open and separate (no invite codes, ever). Games are
// visible only to their two players and write no public events.
async function network(t, extra = {}) {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  const env = { TEAM_DB: db, AI: createFixtureAI(), WAO_SIGNUP_MODE: 'open', ...extra };
  let n = 0;
  const call = async (path, { body, key, method } = {}) => {
    const request = new Request('https://wao.example' + path, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `198.51.100.${++n % 250}`, ...(key ? { Authorization: 'Bearer ' + key } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const response = await networkApi(request, env, new URL(request.url));
    return { status: response.status, data: await response.json() };
  };
  const human = async name => (await call('/api/net/identity', { body: { name } })).data;
  return { call, human, db, env };
}

test('host creates a game, guest joins by link, both can read status', async t => {
  const { call, human, db } = await network(t);
  const host = await human('Host');
  const guest = await human('Guest');

  assert.equal((await call('/api/net/intentions', { body: {} })).status, 401);
  const created = await call('/api/net/intentions', { body: {}, key: host.key });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  assert.match(created.data.id, /^gi_[0-9a-f]{32}$/);
  assert.equal(created.data.status, 'open');
  assert.equal(created.data.role, 'host');
  assert.equal(created.data.guest, null);
  assert.ok(created.data.joinLink.endsWith('/#/net/intentions/' + created.data.id));
  const days = (Date.parse(created.data.linkExpiresAt) - Date.now()) / 86_400_000;
  assert.ok(days > 13 && days <= 14, `link expiry ~14 days, got ${days}`);

  const id = created.data.id;
  const hostJoin = await call(`/api/net/intentions/${id}/join`, { body: {}, key: host.key });
  assert.equal(hostJoin.status, 409); assert.equal(hostJoin.data.error.code, 'game_host_cannot_join');

  const joined = await call(`/api/net/intentions/${id}/join`, { body: {}, key: guest.key });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  assert.equal(joined.data.role, 'guest');
  assert.equal(joined.data.guest, guest.id);
  assert.ok(joined.data.joinedAt);

  // Duplicate join by the same guest is idempotent.
  const again = await call(`/api/net/intentions/${id}/join`, { body: {}, key: guest.key });
  assert.equal(again.status, 200); assert.equal(again.data.guest, guest.id);

  // A third identity cannot take the seat or even see the game.
  const third = await human('Third');
  const seat = await call(`/api/net/intentions/${id}/join`, { body: {}, key: third.key });
  assert.equal(seat.status, 409); assert.equal(seat.data.error.code, 'game_seat_taken');
  assert.equal((await call(`/api/net/intentions/${id}`, { key: third.key })).status, 404);
  assert.equal((await call(`/api/net/intentions/${id}`)).status, 401);

  for (const key of [host.key, guest.key]) {
    const status = await call(`/api/net/intentions/${id}`, { key });
    assert.equal(status.status, 200);
    assert.equal(status.data.host, host.id); assert.equal(status.data.guest, guest.id);
  }

  // Gameplay is private: no public events were written for this game.
  const events = db.sqlite.prepare("SELECT COUNT(*) n FROM net_events WHERE type LIKE 'intention%' OR message LIKE '%intention%'").get();
  assert.equal(events.n, 0);
});

test('expired and revoked links refuse joins with coded errors', async t => {
  const { call, human, db } = await network(t);
  const host = await human('Host');
  const guest = await human('Guest');

  const { data: expired } = await call('/api/net/intentions', { body: {}, key: host.key });
  db.sqlite.prepare("UPDATE net_intention_games SET link_expires_at=datetime('now','-1 day') WHERE id=?").run(expired.id);
  const late = await call(`/api/net/intentions/${expired.id}/join`, { body: {}, key: guest.key });
  assert.equal(late.status, 410); assert.equal(late.data.error.code, 'game_link_expired');
  const seen = await call(`/api/net/intentions/${expired.id}`, { key: host.key });
  assert.equal(seen.data.status, 'expired');

  const { data: revoked } = await call('/api/net/intentions', { body: {}, key: host.key });
  const byGuest = await call(`/api/net/intentions/${revoked.id}/manage`, { body: { action: 'revoke' }, key: guest.key });
  assert.equal(byGuest.status, 403);
  const done = await call(`/api/net/intentions/${revoked.id}/manage`, { body: { action: 'revoke' }, key: host.key });
  assert.equal(done.status, 200); assert.equal(done.data.linkRevoked, true);
  const refused = await call(`/api/net/intentions/${revoked.id}/join`, { body: {}, key: guest.key });
  assert.equal(refused.status, 403); assert.equal(refused.data.error.code, 'game_link_revoked');
});

test('host can reset the guest seat pre-reveal and regenerate the link', async t => {
  const { call, human } = await network(t);
  const host = await human('Host');
  const guest = await human('Guest');
  const other = await human('Other');

  const { data: game } = await call('/api/net/intentions', { body: {}, key: host.key });
  await call(`/api/net/intentions/${game.id}/join`, { body: {}, key: guest.key });
  const reset = await call(`/api/net/intentions/${game.id}/manage`, { body: { action: 'reset-seat' }, key: host.key });
  assert.equal(reset.status, 200, JSON.stringify(reset.data));
  assert.equal(reset.data.guest, null); assert.equal(reset.data.status, 'open');
  assert.equal((await call(`/api/net/intentions/${game.id}`, { key: guest.key })).status, 404);

  const rejoined = await call(`/api/net/intentions/${game.id}/join`, { body: {}, key: other.key });
  assert.equal(rejoined.status, 200); assert.equal(rejoined.data.guest, other.id);

  const { data: fresh } = await call('/api/net/intentions', { body: {}, key: host.key });
  const regen = await call(`/api/net/intentions/${fresh.id}/manage`, { body: { action: 'regenerate' }, key: host.key });
  assert.equal(regen.status, 200, JSON.stringify(regen.data));
  assert.match(regen.data.id, /^gi_[0-9a-f]{32}$/);
  assert.notEqual(regen.data.id, fresh.id);
  assert.equal((await call(`/api/net/intentions/${fresh.id}`, { key: host.key })).status, 404);
  const joined = await call(`/api/net/intentions/${regen.data.id}/join`, { body: {}, key: guest.key });
  assert.equal(joined.status, 200);

  const bad = await call(`/api/net/intentions/${regen.data.id}/manage`, { body: { action: 'explode' }, key: host.key });
  assert.equal(bad.status, 422);
});

test('intentions capabilities are registered for MCP, CLI and REST alike', async () => {
  const ids = CAPABILITIES.filter(c => c.id.startsWith('intentions.')).map(c => c.id);
  assert.deepEqual(ids, ['intentions.create', 'intentions.join', 'intentions.status', 'intentions.manage']);
  const tools = mcpTools().map(tool => tool.name);
  for (const name of ['intentions_create', 'intentions_join', 'intentions_status', 'intentions_manage']) {
    assert.ok(tools.includes(name), `MCP tool ${name}`);
  }
  for (const c of CAPABILITIES.filter(c => c.id.startsWith('intentions.'))) {
    assert.deepEqual(c.auth, ['human', 'agent']);
    assert.equal(c.movesHct, false); assert.equal(c.movesReputation, false);
  }
});
