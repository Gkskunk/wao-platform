import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { networkApi } from '../team/network.mjs';

// De-seed (Phase 1): a fresh boot carries no synthetic records, the overview reports only
// real data, simulated telemetry is opt-in, and the prepared purge script removes exactly
// the demo set from a local database while preserving real records.
const HELPER_TABLES = "SELECT COUNT(*) n FROM sqlite_master WHERE name IN ('deseed_entities','deseed_tasks','deseed_real','deseed_hitl')";
const PURGE = readFileSync(new URL('../migrations/0001-deseed-purge.sql', import.meta.url), 'utf8');
const NET_TABLES = ['net_entities', 'net_tasks', 'net_hitl', 'net_votes', 'net_events', 'net_ledger', 'net_proposals', 'net_apps', 'net_site_proposals', 'net_site_comments', 'net_site_votes'];
const call = async (db, path, extra = {}) => {
  const request = new Request('https://wao.example' + path, { method: 'GET' });
  const response = await networkApi(request, { TEAM_DB: db, AI: createFixtureAI(), ...extra }, new URL(request.url));
  return { status: response.status, data: await response.json() };
};
const rows = (db, sql) => db.sqlite.prepare(sql).all().map(row => ({ ...row }));
const snapshot = db => Object.fromEntries(NET_TABLES.map(table => [table, rows(db, `SELECT * FROM ${table} ORDER BY rowid`)]));
// The purge script's own closing checks: every SELECT after its "-- Verification" comment.
const verificationChecks = () => PURGE.slice(PURGE.indexOf('-- Verification')).split(';')
  .map(sql => sql.replace(/--[^\n]*/g, '').trim()).filter(sql => sql.startsWith('SELECT'));

// Real activity mixed into the demo seed, in the shape staging held on 2026-12-09: seeded agents
// raised requests inside real games, and a real person answered seeded agents on demo tasks.
function addRealActivity(db) {
  const run = (sql, ...args) => db.sqlite.prepare(sql).run(...args);
  run("INSERT INTO net_entities(id,kind,name,key_hash,reputation,hct,seed) VALUES('h_realperson','human','Real Person',?,10,100,0)", 'e'.repeat(64));
  run("INSERT INTO net_entities(id,kind,name,key_hash,owner,reputation,hct,seed) VALUES('a_realagent','agent','Real Agent',?,'h_realperson',10,50,0)", 'd'.repeat(64));
  run("INSERT INTO net_tasks(id,title,description,domain,bounty,owner,demo) VALUES('t-real','A real task','A real task description here','technical',40,'h_realperson',0)");
  const request = (id, agent, task, responder) => run(
    "INSERT INTO net_hitl(id,task,agent,domain,title,prompt,status,response,responder,grade) VALUES(?,?,?,'technical',?,'A question for a human',?,?,?,?)",
    id, task, agent, 'Request ' + id, responder ? 'resolved' : 'open', responder ? 'A real answer with enough detail.' : null, responder, responder ? 0.8 : null);
  request('req-realgame-open', 'a_atlas', 't-real', null);
  request('req-realgame-answered', 'a_forge', 't-real', 'h_realperson');
  request('req-realgame-seededanswer', 'a_lumen', 't-real', 'h_diego');
  request('req-demo-answered', 'a_sentinel', 't-ledger-audit', 'h_realperson');
  request('req-realagent', 'a_realagent', 't-bench', null);
  request('req-demo-seeded', 'a_quorum', 't-content-standard', null);
  run("UPDATE net_hitl SET status='resolved', response='A real answer to a seeded request.', responder='h_realperson', grade=0.7 WHERE id='hitl-pdu'");
  run("INSERT INTO net_votes(proposal,voter,option,tokens,multiplier,power) VALUES('p-cap','h_realperson','a',4,1,2)");
  run("INSERT INTO net_proposals(id,kind,title,body,domain,options,closes_at) VALUES('p-real','policy','A real proposal','A real proposal, described','technical','[]','2099-01-01 00:00:00')");
  run("INSERT INTO net_votes(proposal,voter,option,tokens,multiplier,power) VALUES('p-real','h_maya','a',1,1,1),('p-real','h_realperson','a',1,1,1)");
  run("INSERT INTO net_events(task,actor,type,message) VALUES('t-ledger-audit','h_realperson','hitl.resolved','Real Person answered a request')");
  run("INSERT INTO net_events(task,actor,type,message) VALUES('t-real','a_gamemaster','game.designed','Game Master chose a mechanism')");
  run("INSERT INTO net_events(task,actor,type,message) VALUES('t-real','a_forge','game.output','Forge delivered')");
  run("INSERT INTO net_events(task,actor,type,message) VALUES(NULL,NULL,'system.note','A system event with no actor')");
  const ledger = (entity, hct, rep, reason, ref) => run('INSERT INTO net_ledger(entity,hct,rep,reason,ref,source) VALUES(?,?,?,?,?,?)', entity, hct, rep, reason, ref, 'network');
  ledger('a_forge', 19.5, 5, 'Task settlement', 't-real');
  ledger('a_forge', 0, 0.5, 'Escalated responsibly', 'req-realgame-answered');
  ledger('a_sentinel', 0, 0.5, 'Escalated responsibly', 'req-demo-answered');
  ledger('a_quorum', 0, 0.5, 'Escalated responsibly', 'req-demo-seeded');
  ledger('h_realperson', 8, 4, 'Wisdom Marketplace answer graded 0.8', 'req-demo-answered');
  run("INSERT INTO net_site_proposals(id,author,title,description,category) VALUES('sp-seeded','h_maya','A seeded site idea','A seeded site idea, described','feature')");
  run("INSERT INTO net_site_comments(proposal,author,body) VALUES('sp-seeded','h_realperson','A real comment'),('sp-seeded','h_priya','A seeded comment')");
  run("INSERT INTO net_site_votes(proposal,voter,value) VALUES('sp-seeded','h_realperson',1),('sp-seeded','h_diego',1)");
}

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
  assert.equal(count(HELPER_TABLES), 0, 'helper tables are dropped at the end of the run');
  // Idempotent: a second run deletes nothing further.
  await db.exec(readFileSync(new URL('../migrations/0001-deseed-purge.sql', import.meta.url), 'utf8'));
  assert.equal(count("SELECT COUNT(*) n FROM net_entities WHERE id='h_realperson'"), 1);
  assert.equal(count(HELPER_TABLES), 0);
});

test('the purge keeps Wisdom Marketplace requests tied to a real game or a real answer (local DB only)', async t => {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  addRealActivity(db);
  const kept = ['hitl-pdu', 'req-demo-answered', 'req-realagent', 'req-realgame-answered', 'req-realgame-open', 'req-realgame-seededanswer'];
  const before = rows(db, `SELECT * FROM net_hitl WHERE id IN (${kept.map(id => `'${id}'`).join(',')}) ORDER BY id`);
  assert.equal(before.length, kept.length);
  await db.exec(PURGE);
  // Seeded agents raised these inside a real game: kept whether open or answered, by anyone.
  // A real person answered these, one on a demo task and one a seeded request: kept.
  // A real agent raised this one on a demo task: kept.
  assert.deepEqual(rows(db, 'SELECT * FROM net_hitl ORDER BY id'), before, 'only the tied requests remain, unchanged');
  // The purely seeded requests are gone: the open one on a demo task and the other five seeded ones.
  assert.deepEqual(rows(db, "SELECT id FROM net_hitl WHERE id='req-demo-seeded' OR (id LIKE 'hitl-%' AND id!='hitl-pdu')"), []);
});

test('the purge keeps every other row of real activity and zeroes purely seeded data (local DB only)', async t => {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  addRealActivity(db);
  const seedRows = table => db.sqlite.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;
  assert.ok(seedRows('net_votes') > 1 && seedRows('net_events') > 3 && seedRows('net_ledger') > 5, 'seeded activity present for this test');
  await db.exec(PURGE);
  // Real input stays: real votes (a seeded voter's vote on a real proposal goes), a real
  // person's event on a demo task, real-game events, a system event with no actor, and real
  // comments and votes on a seeded site proposal.
  assert.deepEqual(rows(db, 'SELECT proposal, voter FROM net_votes ORDER BY proposal, voter'), [
    { proposal: 'p-cap', voter: 'h_realperson' },
    { proposal: 'p-real', voter: 'h_realperson' },
  ]);
  assert.deepEqual(rows(db, 'SELECT task, actor, type FROM net_events ORDER BY id'), [
    { task: 't-ledger-audit', actor: 'h_realperson', type: 'hitl.resolved' },
    { task: 't-real', actor: 'a_gamemaster', type: 'game.designed' },
    { task: 't-real', actor: 'a_forge', type: 'game.output' },
    { task: null, actor: null, type: 'system.note' },
  ]);
  assert.deepEqual(rows(db, 'SELECT author, body FROM net_site_comments'), [{ author: 'h_realperson', body: 'A real comment' }]);
  assert.deepEqual(rows(db, 'SELECT voter FROM net_site_votes'), [{ voter: 'h_realperson' }]);
  // Ledger: seeded agents keep only the rows pointing at a real game or a kept request.
  assert.deepEqual(rows(db, 'SELECT entity, ref FROM net_ledger ORDER BY id'), [
    { entity: 'a_forge', ref: 't-real' },
    { entity: 'a_forge', ref: 'req-realgame-answered' },
    { entity: 'a_sentinel', ref: 'req-demo-answered' },
    { entity: 'h_realperson', ref: 'req-demo-answered' },
  ]);
  // Purely seeded sets are empty: identities, demo tasks, seeded proposals, apps and site proposals.
  assert.deepEqual(rows(db, 'SELECT id FROM net_entities ORDER BY id'), [{ id: 'a_realagent' }, { id: 'h_realperson' }]);
  assert.deepEqual(rows(db, 'SELECT id FROM net_tasks'), [{ id: 't-real' }]);
  assert.deepEqual(rows(db, 'SELECT id FROM net_proposals'), [{ id: 'p-real' }]);
  for (const table of ['net_apps', 'net_site_proposals']) assert.equal(seedRows(table), 0, table);
  // The script's own closing checks all read 0, and its helper tables are gone.
  const checks = verificationChecks();
  assert.equal(checks.length, 8);
  for (const sql of checks) {
    const { check_name, remaining } = db.sqlite.prepare(sql).get();
    assert.equal(remaining, 0, check_name);
  }
  assert.equal(db.sqlite.prepare(HELPER_TABLES).get().n, 0);
  // A second run changes nothing.
  const after = snapshot(db);
  await db.exec(PURGE);
  assert.deepEqual(snapshot(db), after);
});

test('leftover purge helper tables from an interrupted run cannot widen the next run (local DB only)', async t => {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  db.sqlite.prepare("INSERT INTO net_entities(id,kind,name,key_hash,reputation,hct,seed) VALUES('h_realperson','human','Real Person',?,10,100,0)").run('e'.repeat(64));
  db.sqlite.prepare("INSERT INTO net_tasks(id,title,description,domain,bounty,owner,demo) VALUES('t-real','A real task','A real task description here','technical',40,'h_realperson',0)").run();
  db.sqlite.prepare("INSERT INTO net_hitl(id,task,agent,domain,title,prompt) VALUES('req-realgame-open','t-real','a_atlas','technical','Request','A question for a human')").run();
  // D1 rejects TEMP tables, so the purge uses regular helper tables, which outlive a run that
  // stops part-way. Simulate leftover sets that wrongly hold a real identity and a kept request.
  db.sqlite.exec("CREATE TABLE deseed_entities(id TEXT PRIMARY KEY); INSERT INTO deseed_entities VALUES('h_realperson');");
  db.sqlite.exec("CREATE TABLE deseed_hitl(id TEXT PRIMARY KEY); INSERT INTO deseed_hitl VALUES('req-realgame-open');");
  await db.exec(readFileSync(new URL('../migrations/0001-deseed-purge.sql', import.meta.url), 'utf8'));
  const count = sql => db.sqlite.prepare(sql).get().n;
  assert.equal(count("SELECT COUNT(*) n FROM net_entities WHERE id='h_realperson'"), 1);
  assert.equal(count("SELECT COUNT(*) n FROM net_hitl WHERE id='req-realgame-open'"), 1);
  assert.equal(count('SELECT COUNT(*) n FROM net_entities WHERE seed=1'), 0);
  assert.equal(count(HELPER_TABLES), 0);
});

test('migrations create no TEMP objects, which D1 rejects with SQLITE_AUTH', () => {
  const dir = new URL('../migrations/', import.meta.url);
  const files = readdirSync(dir).filter(file => file.endsWith('.sql'));
  assert.ok(files.includes('0001-deseed-purge.sql'));
  for (const file of files) {
    const sql = readFileSync(new URL(file, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
    assert.doesNotMatch(sql, /\bCREATE\s+(?:TEMP|TEMPORARY)\b/i, file + ' creates a TEMP object');
    assert.doesNotMatch(sql, /\btemp\s*\./i, file + ' uses the temp schema');
  }
});
