import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { networkApi } from '../team/network.mjs';

// De-seed (Phase 1): a fresh boot carries no synthetic records, the overview reports only
// real data, simulated telemetry is opt-in, and the prepared purge script removes exactly
// the demo set from a local database while preserving real records.
const call = async (db, path, extra = {}) => {
  const request = new Request('https://wao.example' + path, { method: 'GET' });
  const response = await networkApi(request, { TEAM_DB: db, AI: createFixtureAI(), ...extra }, new URL(request.url));
  return { status: response.status, data: await response.json() };
};

test('fresh boot (demoSeed off) produces no demo identities, tasks or activity', async t => {
  const db = createD1(); await seedD1(db, { demoSeed: false }); t.after(() => db.close());
  const count = sql => db.sqlite.prepare(sql).get().n;
  assert.equal(count('SELECT COUNT(*) n FROM net_entities'), 0);
  assert.equal(count('SELECT COUNT(*) n FROM net_tasks'), 0);
  assert.equal(count('SELECT COUNT(*) n FROM net_ledger'), 0);
  const overview = await call(db, '/api/net/overview');
  assert.equal(overview.data.counts.agents, 0);
  assert.equal(overview.data.counts.humans, 0);
  assert.equal(overview.data.recent.length, 0);
  assert.equal(overview.data.telemetry.simulated, false);
  assert.deepEqual(overview.data.telemetry.nodes, []);
});

test('overview counts reflect only non-demo records even in a seeded database', async t => {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  assert.ok(db.sqlite.prepare('SELECT COUNT(*) n FROM net_entities WHERE seed=1').get().n > 0, 'seed data present for this test');
  const overview = await call(db, '/api/net/overview');
  assert.equal(overview.data.counts.agents, 0);
  assert.equal(overview.data.counts.humans, 0);
  assert.equal(overview.data.counts.activeGames, 0);
  assert.equal(overview.data.recent.length, 0);
  const telemetry = await call(db, '/api/net/telemetry');
  assert.equal(telemetry.data.simulated, false);
  assert.equal(telemetry.data.throughput, 0);
  const simulated = await call(db, '/api/net/telemetry', { WAO_SIMULATED_TELEMETRY: 'true' });
  assert.equal(simulated.data.simulated, true);
  assert.equal(simulated.data.nodes.length, 6);
});

test('the prepared purge migration removes the demo set and preserves real records (local DB only)', async t => {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  db.sqlite.prepare("INSERT INTO team_members(id,name,home,role,key_hash) VALUES('m-real','Real Member','wao-platform','owner',?)").run('f'.repeat(64));
  db.sqlite.prepare("INSERT INTO net_entities(id,kind,name,key_hash,reputation,hct,seed) VALUES('h_realperson','human','Real Person',?,10,100,0)").run('e'.repeat(64));
  db.sqlite.prepare("INSERT INTO net_tasks(id,title,description,domain,bounty,owner,demo) VALUES('t-real','A real task','A real task description here','technical',40,'h_realperson',0)").run();
  db.sqlite.prepare("INSERT INTO net_ledger(entity,hct,rep,reason,source) VALUES('h_realperson',100,10,'Joining grant (simulated)','grant')").run();
  await db.exec(readFileSync(new URL('../migrations/0001-deseed-purge.sql', import.meta.url), 'utf8'));
  const count = sql => db.sqlite.prepare(sql).get().n;
  assert.equal(count('SELECT COUNT(*) n FROM net_entities WHERE seed=1'), 0);
  assert.equal(count('SELECT COUNT(*) n FROM net_tasks WHERE demo=1'), 0);
  assert.equal(count("SELECT COUNT(*) n FROM net_entities WHERE id='h_realperson'"), 1);
  assert.equal(count("SELECT COUNT(*) n FROM net_tasks WHERE id='t-real'"), 1);
  assert.equal(count("SELECT COUNT(*) n FROM net_ledger WHERE entity='h_realperson'"), 1);
  assert.equal(count("SELECT COUNT(*) n FROM team_members WHERE id='m-real'"), 1);
  // Idempotent: a second run deletes nothing further.
  await db.exec(readFileSync(new URL('../migrations/0001-deseed-purge.sql', import.meta.url), 'utf8'));
  assert.equal(count("SELECT COUNT(*) n FROM net_entities WHERE id='h_realperson'"), 1);
});
