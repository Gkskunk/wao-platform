import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { networkApi, INTENTIONS_APP_ID } from '../team/network.mjs';
import worker from '../team/worker.mjs';

// The de-seed purge deletes the seeded 'mother' app row, while real apps still name 'mother' as their
// parent. The Mother App stays the App Registry root in code: no row is written or changed.
async function network(t, { demoSeed }) {
  const db = createD1(); await seedD1(db, { demoSeed }); t.after(() => db.close());
  const env = { TEAM_DB: db, AI: createFixtureAI(), WAO_SIGNUP_MODE: 'open' };
  let n = 0;
  const call = async (path, { body, key } = {}) => {
    const request = new Request('https://wao.example' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `198.51.100.${++n % 250}`, ...(key ? { Authorization: 'Bearer ' + key } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const response = await networkApi(request, env, new URL(request.url));
    return { status: response.status, data: await response.json() };
  };
  const human = async name => (await call('/api/net/identity', { body: { name } })).data;
  const rows = () => db.sqlite.prepare('SELECT * FROM net_apps ORDER BY id').all().map(r => ({ ...r }));
  return { db, call, human, rows };
}

// The App Registry page (team/market.tsx) draws its tree from the apps whose parent is null.
const tree = apps => {
  const kids = (id, seen) => apps.filter(a => a.parent === id && !seen.includes(a.id)).map(a => ({ id: a.id, children: kids(a.id, [...seen, a.id]) }));
  return kids(null, []);
};
const shown = nodes => nodes.flatMap(n => [n.id, ...shown(n.children)]);

test('App Registry: with no mother row (staging today, production after the purge), real apps sit under a built-in Mother App', async t => {
  const { db, call, rows } = await network(t, { demoSeed: false });
  // As on staging after the purge: real apps that still name the deleted seeded parent.
  db.sqlite.exec(`INSERT INTO net_apps(id,parent,name,kind,description,services,owner) VALUES
    ('app_real_one','mother','Runner Test App','custom','test','["identity"]','h_real'),
    ('app_real_two','mother','CLI Test App','custom','','["identity","ledger"]','h_real')`);
  const before = rows();
  const { status, data } = await call('/api/net/apps');
  assert.equal(status, 200);
  const [mother, intentionsApp] = data.apps;
  assert.equal(mother.id, 'mother');
  assert.equal(mother.parent, null);
  assert.equal(mother.kind, 'mother');
  assert.equal(mother.builtIn, true);
  assert.equal(mother.demo, false, 'the built-in root is not seeded demo data');
  assert.equal(mother.owner, null);
  assert.equal(mother.tasks, 0);
  assert.deepEqual(mother.services, data.services);
  assert.equal(data.apps.filter(a => a.id === 'mother').length, 1);
  assert.equal(intentionsApp.id, INTENTIONS_APP_ID);
  assert.equal(intentionsApp.parent, 'mother');
  assert.equal(intentionsApp.name, 'Game of Intentions');
  assert.equal(intentionsApp.builtIn, true);
  assert.equal(intentionsApp.demo, false);
  assert.equal(intentionsApp.route, '#/net/intentions');
  assert.equal(intentionsApp.tasks, 0);
  assert.deepEqual(intentionsApp.services, data.services);
  const roots = tree(data.apps);
  assert.deepEqual(roots.map(r => r.id), ['mother']);
  assert.deepEqual(shown(roots).sort(), ['app_intentions', 'app_real_one', 'app_real_two', 'mother']);
  assert.deepEqual(rows(), before, 'listing the registry writes nothing');
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM net_apps WHERE id IN ('mother','app_intentions')").get().n, 0);

  // The built-in root looks the same as the seeded row it stands in for.
  const seeded = await network(t, { demoSeed: true });
  const [row] = (await seeded.call('/api/net/apps')).data.apps;
  for (const field of ['id', 'parent', 'name', 'kind', 'description', 'services', 'status']) assert.deepEqual(mother[field], row[field], field);
});

test('App Registry: with the seeded mother row present (production today), the list is the stored rows, unchanged', async t => {
  const { db, call, human, rows } = await network(t, { demoSeed: true });
  const owner = await human('Registry owner');
  assert.equal((await call('/api/net/apps', { body: { name: 'Runner Test App', kind: 'custom' }, key: owner.key })).status, 201);
  const before = rows();
  const { data } = await call('/api/net/apps');
  const stored = db.sqlite.prepare('SELECT id FROM net_apps ORDER BY parent IS NOT NULL, created_at').all().map(r => r.id);
  const expected = [stored[0], INTENTIONS_APP_ID, ...stored.slice(1)];
  assert.deepEqual(data.apps.map(a => a.id), expected, 'stored rows plus built-in Game of Intentions under Mother App');
  assert.equal(data.apps.length, 9, '7 seeded apps, 1 real app, and built-in Game of Intentions');
  const [mother, intentionsApp] = data.apps;
  assert.equal(mother.id, 'mother');
  assert.equal(mother.demo, true, 'the stored row is still the seeded demo row');
  assert.equal(mother.builtIn, undefined);
  assert.equal(typeof mother.created, 'string');
  assert.equal(intentionsApp.id, INTENTIONS_APP_ID);
  assert.equal(intentionsApp.builtIn, true);
  assert.deepEqual(shown(tree(data.apps)).sort(), [...expected].sort(), 'every app is in the tree');
  assert.deepEqual(rows(), before, 'listing the registry writes nothing');
});

test('spawning defaults the parent to the Mother App, with or without a mother row, and the parent menu offers it first', async t => {
  for (const demoSeed of [false, true]) {
    const { db, call, human } = await network(t, { demoSeed });
    const owner = await human('Spawner ' + demoSeed);
    const parentOf = async body => {
      const response = await call('/api/net/apps', { body: { kind: 'custom', ...body }, key: owner.key });
      assert.equal(response.status, 201, JSON.stringify(response.data));
      return db.sqlite.prepare('SELECT parent FROM net_apps WHERE id=?').get(response.data.id).parent;
    };
    assert.equal(await parentOf({ name: 'No parent given' }), 'mother');
    assert.equal(await parentOf({ name: 'Mother named', parent: 'mother' }), 'mother');
    assert.equal(await parentOf({ name: 'Unknown parent', parent: 'app_missing' }), 'mother');
    const { data } = await call('/api/net/apps');
    const real = data.apps.find(a => a.name === 'No parent given');
    assert.equal(await parentOf({ name: 'Granddaughter', parent: real.id }), real.id, 'a real parent is kept');
    assert.equal(await parentOf({ name: 'Intentions Child', parent: INTENTIONS_APP_ID }), INTENTIONS_APP_ID, 'built-in Game of Intentions can parent granddaughter apps');
    // The spawn form's parent menu is built from this list with defaultValue="mother". Without a
    // 'mother' entry the browser selects the first real app instead, as staging did before this fix.
    const menu = (await call('/api/net/apps')).data.apps;
    assert.equal(menu[0].id, 'mother', `the parent menu starts with the Mother App (demoSeed ${demoSeed})`);
    assert.equal(menu[1].id, INTENTIONS_APP_ID, `Game of Intentions sits right under Mother App (demoSeed ${demoSeed})`);
    assert.equal(menu.filter(a => a.id === 'mother').length, 1);
    assert.equal(menu.filter(a => a.id === INTENTIONS_APP_ID).length, 1);
    assert.deepEqual(shown(tree(menu)).sort(), menu.map(a => a.id).sort(), 'every app is in the tree');
  }
});

test('PR 5: prepared Runner Test App retirement hides placeholder, revokes key, preserves row and keeps real apps + Game of Intentions active', async t => {
  const { db, call, human } = await network(t, { demoSeed: false });
  const owner = await human('Registry Steward');
  const runner = (await call('/api/net/apps', { body: { name: 'Runner Test App', kind: 'custom', description: 'test' }, key: owner.key })).data;
  const keep = (await call('/api/net/apps', { body: { name: 'Real Daughter App', kind: 'custom', description: 'A real production daughter app' }, key: owner.key })).data;

  // Before retirement: runner key authenticates, both stored apps + built-in Game of Intentions appear.
  assert.equal((await call('/api/net/me', { key: runner.appKey })).status, 200);
  const beforeOverview = (await call('/api/net/overview')).data;
  assert.equal(beforeOverview.counts.apps, 3);
  assert.equal(beforeOverview.counts.daughters, 3);

  // Apply prepared retirement SQL (non-destructive UPDATE, idempotent).
  const sql = readFileSync(new URL('../migrations/0004-retire-runner-test-app.sql', import.meta.url), 'utf8');
  await db.exec(sql);
  await db.exec(sql); // idempotent second run

  // Preservation rule: row still exists in net_apps, status='retired', key_hash=NULL.
  const retiredRow = db.sqlite.prepare('SELECT id, status, key_hash FROM net_apps WHERE id=?').get(runner.id);
  assert.equal(retiredRow.status, 'retired');
  assert.equal(retiredRow.key_hash, null);

  // Retired app is hidden from GET /apps, excluded from overview counts, refused at auth (both networkApi and safety/worker), and refused as spawn parent.
  const afterApps = (await call('/api/net/apps')).data.apps;
  assert.ok(!afterApps.some(a => a.id === runner.id), 'retired Runner Test App is hidden from App Registry');
  assert.ok(afterApps.some(a => a.id === INTENTIONS_APP_ID), 'Game of Intentions stays active under Mother App');
  assert.ok(afterApps.some(a => a.id === keep.id), 'real daughter app stays untouched');

  const afterOverview = (await call('/api/net/overview')).data;
  assert.equal(afterOverview.counts.apps, 2);
  assert.equal(afterOverview.counts.daughters, 2);

  assert.equal((await call('/api/net/me', { key: runner.appKey })).status, 401);
  const workerRes = await worker.fetch(new Request('https://wao.example/api/net/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + runner.appKey, 'X-WAO-Human-Confirmed': 'true', 'Idempotency-Key': 'retire-check-1' },
    body: JSON.stringify({ title: 'Should be rejected', description: 'Retired app keys must fail authentication through worker safety too.', bounty: 20 }),
  }), { TEAM_DB: db, AI: createFixtureAI(), WAO_SIGNUP_MODE: 'open', ASSETS: { fetch: async () => new Response('', { status: 404 }) } });
  assert.equal(workerRes.status, 401);

  // Spawning with retired parent falls back to 'mother'.
  const child = (await call('/api/net/apps', { body: { name: 'Child After Retire', kind: 'custom', parent: runner.id }, key: owner.key })).data;
  assert.equal(db.sqlite.prepare('SELECT parent FROM net_apps WHERE id=?').get(child.id).parent, 'mother');

  // Defense-in-depth auth check: even if status='retired' while key_hash is still intact,
  // BOTH networkApi (who) and worker/safety (authenticate) must reject with 401.
  const statusOnly = (await call('/api/net/apps', { body: { name: 'Status Only Retired App', kind: 'custom', description: 'Retired without clearing key_hash' }, key: owner.key })).data;
  assert.equal((await call('/api/net/me', { key: statusOnly.appKey })).status, 200);
  db.sqlite.prepare("UPDATE net_apps SET status='retired' WHERE id=?").run(statusOnly.id);
  assert.ok(db.sqlite.prepare('SELECT key_hash FROM net_apps WHERE id=?').get(statusOnly.id).key_hash, 'key_hash intentionally still set');
  assert.equal((await call('/api/net/me', { key: statusOnly.appKey })).status, 401, 'networkApi rejects retired app even with intact key_hash');
  const safetyRes = await worker.fetch(new Request('https://wao.example/api/net/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + statusOnly.appKey, 'X-WAO-Dry-Run': 'true', 'X-WAO-Human-Confirmed': 'true', 'Idempotency-Key': 'retire-status-only-1' },
    body: JSON.stringify({ title: 'Should be rejected by safety', description: 'Retired app with intact key_hash must fail worker safety auth too.', bounty: 20 }),
  }), { TEAM_DB: db, AI: createFixtureAI(), WAO_SIGNUP_MODE: 'open', ASSETS: { fetch: async () => new Response('', { status: 404 }) } });
  assert.equal(safetyRes.status, 401, 'safety.mjs rejects retired app even with intact key_hash');
});

test('PR 5 edge cases: stored app_intentions row, demo tasks exclusion, seeded overview counts and retired app_intentions fallback', async t => {
  // 1. Seeded DB overview counts: 1 non-demo app (app_intentions) and 7 daughters (6 seeded + app_intentions).
  {
    const { call } = await network(t, { demoSeed: true });
    const ov = (await call('/api/net/overview')).data;
    assert.equal(ov.counts.apps, 1);
    assert.equal(ov.counts.daughters, 7);
  }

  // 2. Demo tasks attributed to app_intentions are excluded from built-in task count; real tasks count.
  {
    const { db, call } = await network(t, { demoSeed: false });
    db.sqlite.prepare("INSERT INTO net_tasks(id,title,description,domain,bounty,owner,app,demo) VALUES('t_demo_gi','Demo GI','A demo task attributed to app_intentions','technical',20,'h_x','app_intentions',1)").run();
    db.sqlite.prepare("INSERT INTO net_tasks(id,title,description,domain,bounty,owner,app,demo) VALUES('t_real_gi','Real GI','A real task attributed to app_intentions','technical',20,'h_x','app_intentions',0)").run();
    const apps = (await call('/api/net/apps')).data.apps;
    const gi = apps.find(a => a.id === INTENTIONS_APP_ID);
    assert.equal(gi.tasks, 1, 'demo=1 task excluded from built-in app_intentions task count');
  }

  // 3. A stored active app_intentions row is neither duplicated nor double-counted; if retired, built-in fallback stays consistent.
  {
    const { db, call } = await network(t, { demoSeed: false });
    db.sqlite.prepare("INSERT INTO net_apps(id,parent,name,kind,description,services,owner,status) VALUES('app_intentions','mother','Game of Intentions','custom','Stored row','[\"identity\"]','h_x','active')").run();
    const activeApps = (await call('/api/net/apps')).data.apps;
    assert.equal(activeApps.filter(a => a.id === INTENTIONS_APP_ID).length, 1);
    const activeOv = (await call('/api/net/overview')).data;
    assert.equal(activeOv.counts.apps, 1);
    assert.equal(activeOv.counts.daughters, 1);

    db.sqlite.prepare("UPDATE net_apps SET status='retired' WHERE id='app_intentions'").run();
    const fallbackApps = (await call('/api/net/apps')).data.apps;
    assert.equal(fallbackApps.filter(a => a.id === INTENTIONS_APP_ID).length, 1);
    assert.equal(fallbackApps.find(a => a.id === INTENTIONS_APP_ID).builtIn, true);
    const fallbackOv = (await call('/api/net/overview')).data;
    assert.equal(fallbackOv.counts.apps, 1);
    assert.equal(fallbackOv.counts.daughters, 1);
  }
});
