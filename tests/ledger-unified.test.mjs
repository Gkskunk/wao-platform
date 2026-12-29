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
  assert.deepEqual(balance, { hct: 50, locked: 0, reputation: 10, tier: 'contributor' });
  const history = await historyFor(db, 'h_test');
  assert.equal(history.length, 1);
  assert.equal(history[0].source, 'grant');
  assert.equal(history[0].hct, 50); assert.equal(history[0].rep, 10);
});

test('live-scale tiers follow the plan ladder', () => {
  assert.equal(tierFor(0), 'newcomer'); assert.equal(tierFor(9), 'newcomer');
  assert.equal(tierFor(10), 'contributor'); assert.equal(tierFor(24), 'contributor'); assert.equal(tierFor(74), 'contributor');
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

test('Finding #1 team-room promotion + mission acceptance credits contribution author (+1 on promotion), NEVER the promoter', async t => {
  const db = createD1(); await seedD1(db, { demoSeed: false }); t.after(() => db.close());
  db.sqlite.exec('PRAGMA foreign_keys = ON');
  teamEnv = { TEAM_DB: db, WAO_SIGNUP_MODE: 'open' };
  const keys = { owner: memberKey('1'), builder: memberKey('2'), reviewer: memberKey('3') };
  const insert = db.sqlite.prepare('INSERT INTO team_members(id,name,home,role,key_hash) VALUES(?,?,?,?,?)');
  insert.run('m-owner', 'Room Owner', 'wao-platform', 'owner', keyHash(keys.owner));
  insert.run('m-builder', 'Team Builder', 'evervolve-wao', 'member', keyHash(keys.builder));
  insert.run('m-reviewer', 'Team Reviewer', 'wao-platform', 'member', keyHash(keys.reviewer));

  const signInAs = async k => {
    const res = await teamCall('/api/team/sign-in', { method: 'POST', body: { key: k } });
    assert.equal(res.status, 200);
    return (res.headers.getSetCookie?.()[0] ?? res.headers.get('set-cookie') ?? '').split(';')[0];
  };
  const ownerCookie = await signInAs(keys.owner);
  const builderCookie = await signInAs(keys.builder);
  const reviewerCookie = await signInAs(keys.reviewer);
  const ownerEntityId = db.sqlite.prepare("SELECT net_entity_id FROM team_members WHERE id='m-owner'").get().net_entity_id;

  // Register a keyed public author and submit a public contribution.
  const regRes = await worker.fetch(new Request('https://wao.example/api/public/identity', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Public Author' }),
  }), teamEnv, {});
  assert.equal(regRes.status, 201);
  const author = await regRes.json();

  const submitRes = await worker.fetch(new Request('https://wao.example/api/public/contributions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + author.key },
    body: JSON.stringify({
      site: 'wao-platform', kind: 'challenge', title: 'Public idea promoted to mission',
      summary: 'A concrete public contribution that becomes a team mission and completes review.',
      audience: 'WAO contributors', criteria: 'Independent reviewer accepts delivered evidence.', byline: 'Public Author',
    }),
  }), teamEnv, {});
  assert.equal(submitRes.status, 202);
  const { receiptId } = await submitRes.json();

  // Room owner promotes via /api/team/contributions/:id -> author gets +1 rep immediately; promoter gets 0; team mission opens.
  const promoteRes = await teamCall('/api/team/contributions/' + receiptId, { method: 'POST', cookie: ownerCookie, body: { status: 'promoted' } });
  assert.equal(promoteRes.status, 200);
  assert.equal((await balanceOf(db, author.id)).reputation, 11);
  assert.equal((await balanceOf(db, ownerEntityId)).reputation, 10, 'promoter receives 0 on promotion');

  // Team builder claims & submits; team reviewer accepts -> promoter STILL gets 0 proposer credit!
  assert.equal((await teamCall(`/api/team/proposals/${receiptId}/claim`, { method: 'POST', cookie: builderCookie, body: {} })).status, 200);
  assert.equal((await teamCall(`/api/team/proposals/${receiptId}/submit`, { method: 'POST', cookie: builderCookie, body: { revision: 0, evidence: 'Complete verified evidence for the promoted public contribution.' } })).status, 200);
  assert.equal((await teamCall(`/api/team/proposals/${receiptId}/review`, { method: 'POST', cookie: reviewerCookie, body: { revision: 1, verdict: 'accepted', notes: 'Evidence verified independently and accepted.' } })).status, 200);

  // Verify final unified ledger balances: promoter got 0, author kept +1 (not double-credited), builder +3, reviewer +2.
  const builderEntityId = db.sqlite.prepare("SELECT net_entity_id FROM team_members WHERE id='m-builder'").get().net_entity_id;
  const reviewerEntityId = db.sqlite.prepare("SELECT net_entity_id FROM team_members WHERE id='m-reviewer'").get().net_entity_id;
  assert.equal((await balanceOf(db, ownerEntityId)).reputation, 10, 'promoter must NOT receive proposer credit on mission acceptance');
  assert.equal((await balanceOf(db, author.id)).reputation, 11, 'author retains +1 reputation from promotion');
  assert.equal((await balanceOf(db, builderEntityId)).reputation, 13);
  assert.equal((await balanceOf(db, reviewerEntityId)).reputation, 12);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM net_ledger WHERE entity=? AND ref=?").get(ownerEntityId, receiptId).n, 0);

  // Self-review guard on team-room owner moderation when owner's net_entity_id === contribution.contributor.
  const ownerSelfId = crypto.randomUUID();
  db.sqlite.prepare("INSERT INTO public_contributions(id,site,kind,title,summary,audience,criteria,byline,contributor,bucket,day,fingerprint) VALUES(?,'wao-platform','challenge','Owner own submission','Owner submitted with own linked identity.','WAO','Criteria here.','Owner',?,'b2','2026-12-10','fp-self')").run(ownerSelfId, ownerEntityId);
  const selfMod = await teamCall('/api/team/contributions/' + ownerSelfId, { method: 'POST', cookie: ownerCookie, body: { status: 'promoted' } });
  assert.equal(selfMod.status, 403);
  assert.equal((await selfMod.json()).error.code, 'reviewer_is_contributor');
});
