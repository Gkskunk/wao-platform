import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { networkApi } from '../team/network.mjs';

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
  const [mother] = data.apps;
  assert.equal(mother.id, 'mother');
  assert.equal(mother.parent, null);
  assert.equal(mother.kind, 'mother');
  assert.equal(mother.builtIn, true);
  assert.equal(mother.demo, false, 'the built-in root is not seeded demo data');
  assert.equal(mother.owner, null);
  assert.equal(mother.tasks, 0);
  assert.deepEqual(mother.services, data.services);
  assert.equal(data.apps.filter(a => a.id === 'mother').length, 1);
  const roots = tree(data.apps);
  assert.deepEqual(roots.map(r => r.id), ['mother']);
  assert.deepEqual(shown(roots).sort(), ['app_real_one', 'app_real_two', 'mother']);
  assert.deepEqual(rows(), before, 'listing the registry writes nothing');
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM net_apps WHERE id='mother'").get().n, 0);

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
  assert.deepEqual(data.apps.map(a => a.id), stored, 'exactly the stored rows, in the stored order');
  assert.equal(data.apps.length, 8, '7 seeded apps and 1 real app, as in production');
  const [mother] = data.apps;
  assert.equal(mother.id, 'mother');
  assert.equal(mother.demo, true, 'the stored row is still the seeded demo row');
  assert.equal(mother.builtIn, undefined);
  assert.equal(typeof mother.created, 'string');
  assert.deepEqual(shown(tree(data.apps)).sort(), [...stored].sort(), 'every app is in the tree');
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
    // The spawn form's parent menu is built from this list with defaultValue="mother". Without a
    // 'mother' entry the browser selects the first real app instead, as staging did before this fix.
    const menu = (await call('/api/net/apps')).data.apps;
    assert.equal(menu[0].id, 'mother', `the parent menu starts with the Mother App (demoSeed ${demoSeed})`);
    assert.equal(menu.filter(a => a.id === 'mother').length, 1);
    assert.deepEqual(shown(tree(menu)).sort(), menu.map(a => a.id).sort(), 'every app is in the tree');
  }
});
