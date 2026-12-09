import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { credit, balanceOf, historyFor, tierFor } from '../team/ledger.mjs';
import worker from '../team/worker.mjs';

// Unified ledger (Phase 1 M1): one write path, team-room bridge, live-scale tiers.
test('credit() writes the balance and the ledger row together, with provenance', async t => {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  db.sqlite.prepare("INSERT INTO net_entities(id,kind,name,reputation,hct) VALUES('h_test','human','Ledger test',0,0)").run();
  await db.batch(credit(db, 'h_test', 50, 10, 'Joining grant (simulated)', null, 'grant'));
  const balance = await balanceOf(db, 'h_test');
  assert.deepEqual(balance, { hct: 50, locked: 0, reputation: 10, tier: 'newcomer' });
  const history = await historyFor(db, 'h_test');
  assert.equal(history.length, 1);
  assert.equal(history[0].source, 'grant');
  assert.equal(history[0].hct, 50); assert.equal(history[0].rep, 10);
});

test('live-scale tiers follow the plan ladder', () => {
  assert.equal(tierFor(0), 'newcomer'); assert.equal(tierFor(24), 'newcomer');
  assert.equal(tierFor(25), 'contributor'); assert.equal(tierFor(74), 'contributor');
  assert.equal(tierFor(75), 'trusted'); assert.equal(tierFor(149), 'trusted');
  assert.equal(tierFor(150), 'steward'); assert.equal(tierFor(420), 'steward');
});

test('ledger.sql upgrades a pre-M1 schema with the key-lifecycle, source and bridge columns', async t => {
  const db = createD1(); t.after(() => db.close());
  db.sqlite.exec(`CREATE TABLE net_entities (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, key_hash TEXT UNIQUE, reputation REAL NOT NULL DEFAULT 10, hct REAL NOT NULL DEFAULT 100, locked REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active');
    CREATE TABLE net_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, hct REAL NOT NULL DEFAULT 0, rep REAL NOT NULL DEFAULT 0, reason TEXT NOT NULL, ref TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE team_members (id TEXT PRIMARY KEY, name TEXT NOT NULL, home TEXT NOT NULL, role TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
  await db.exec(readFileSync(new URL('../team/ledger.sql', import.meta.url), 'utf8'));
  const cols = table => db.sqlite.prepare(`PRAGMA table_info(${table})`).all().map(r => r.name);
  assert.ok(cols('net_entities').includes('key_scopes'));
  assert.ok(cols('net_entities').includes('key_expires_at'));
  assert.ok(cols('net_entities').includes('key_revoked_at'));
  assert.ok(cols('net_ledger').includes('source'));
  assert.ok(cols('team_members').includes('net_entity_id'));
  db.sqlite.prepare("INSERT INTO net_entities(id,kind,name) VALUES('h_old','human','Pre M1')").run();
  assert.equal(db.sqlite.prepare("SELECT key_scopes FROM net_entities WHERE id='h_old'").get().key_scopes, 'play,work,read');
  db.sqlite.prepare("INSERT INTO net_ledger(entity,hct,rep,reason) VALUES('h_old',1,1,'legacy row')").run();
  assert.equal(db.sqlite.prepare("SELECT source FROM net_ledger WHERE entity='h_old'").get().source, 'network');
});

test('no runtime module outside team/ledger.mjs writes balances or ledger rows', () => {
  const dir = new URL('../team/', import.meta.url);
  for (const file of readdirSync(dir).filter(f => f.endsWith('.mjs') && !['ledger.mjs', 'sandbox-schema.mjs'].includes(f))) {
    const source = readFileSync(new URL(file, dir), 'utf8');
    assert.ok(!/INSERT INTO net_ledger/.test(source), file + ' inserts into net_ledger');
    assert.ok(!/UPDATE net_entities SET[^;]*\b(hct|reputation)\b/.test(source), file + ' updates net_entities balances');
  }
});

const memberKey = ch => ch.repeat(64);
const keyHash = key => createHash('sha256').update(key).digest('hex');
async function teamCall(path, { method = 'GET', body, cookie } = {}) {
  const request = new Request('https://wao.example' + path, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: 'https://wao.example', ...(cookie ? { Cookie: cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return worker.fetch(request, teamEnv, {});
}
let teamEnv;
test('team-room bridge: sign-in links a network identity and an accepted review lands in the unified ledger', async t => {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  teamEnv = { TEAM_DB: db };
  const keys = { proposer: memberKey('a'), contributor: memberKey('b'), reviewer: memberKey('c') };
  const insert = db.sqlite.prepare("INSERT INTO team_members(id,name,home,role,key_hash) VALUES(?,?,?,'member',?)");
  insert.run('m-proposer', 'Proposer', 'wao-platform', keyHash(keys.proposer));
  insert.run('m-contributor', 'Contributor', 'wao-platform', keyHash(keys.contributor));
  insert.run('m-reviewer', 'Reviewer', 'wao-platform', keyHash(keys.reviewer));
  const proposal = crypto.randomUUID();
  db.sqlite.prepare("INSERT INTO team_proposals(id,kind,title,site,problem,audience,criteria,proposer,contributor) VALUES(?,'challenge','Bridge test','wao-platform','Problem statement here','Audience','Criteria here','m-proposer','m-contributor')").run(proposal);
  db.sqlite.prepare("INSERT INTO team_submissions(proposal,revision,evidence) VALUES(?,1,'Evidence of the completed work, in detail.')").run(proposal);

  const signIn = await teamCall('/api/team/sign-in', { method: 'POST', body: { key: keys.reviewer } });
  assert.equal(signIn.status, 200, await signIn.clone().text());
  const cookie = (signIn.headers.getSetCookie?.()[0] ?? signIn.headers.get('set-cookie') ?? '').split(';')[0];
  assert.ok(cookie.startsWith('__Host-wao-team='));
  const signedIn = await signIn.json();
  assert.ok(signedIn.member.net_entity_id, 'sign-in lazily links the member to a network identity');

  const review = await teamCall(`/api/team/proposals/${proposal}/review`, { method: 'POST', cookie, body: { verdict: 'accepted', notes: 'Evidence checks out, accepting.', revision: 1 } });
  assert.equal(review.status, 200, await review.clone().text());

  const links = Object.fromEntries(db.sqlite.prepare('SELECT id,net_entity_id FROM team_members').all().map(r => [r.id, r.net_entity_id]));
  assert.ok(links['m-proposer'] && links['m-contributor'] && links['m-reviewer']);
  const rows = db.sqlite.prepare("SELECT entity,rep,source,ref FROM net_ledger WHERE source='team_room' ORDER BY rep").all();
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map(r => r.rep), [1, 2, 3]);
  assert.ok(rows.every(r => r.ref === proposal));
  const byEntity = Object.fromEntries(rows.map(r => [r.entity, r.rep]));
  assert.equal(byEntity[links['m-proposer']], 1);
  assert.equal(byEntity[links['m-contributor']], 3);
  assert.equal(byEntity[links['m-reviewer']], 2);
  const migration = db.sqlite.prepare("SELECT hct,rep FROM net_ledger WHERE source='migration' AND entity=?").get(links['m-proposer']);
  assert.deepEqual({ hct: migration.hct, rep: migration.rep }, { hct: 100, rep: 10 });

  const state = await (await teamCall('/api/team/state', { cookie })).json();
  const points = Object.fromEntries(state.ranking.map(r => [r.name, r.points]));
  assert.equal(points['Contributor'], 13);
  assert.equal(points['Reviewer'], 12);
  assert.equal(points['Proposer'], 11);
});
