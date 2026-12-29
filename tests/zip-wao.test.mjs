import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { normalizeZip, shardKey, slugify, buildDraftWao, planFor, SCHEMA } from '../sites/municipal-think-tank/public/wao-zip.js';

const dir = new URL('../sites/municipal-think-tank/public/data/zip/', import.meta.url);
const shard = (k) => JSON.parse(readFileSync(new URL(`${k}.json`, dir), 'utf8'));

test('normalizeZip accepts 5 digit and ZIP+4, rejects the rest', () => {
  assert.equal(normalizeZip(' 90012 '), '90012');
  assert.equal(normalizeZip('90012-1234'), '90012');
  for (const bad of ['9001', '900123', 'abcde', '', null, undefined, '90012-12']) assert.equal(normalizeZip(bad), null);
});

test('shardKey and slugify', () => {
  assert.equal(shardKey('90012'), '90');
  assert.equal(slugify('Cañon City, CO'), 'canon-city-co');
  assert.equal(slugify('St. Mary\'s & Co'), 'st-mary-s-and-co');
});

test('LA ZIP builds City of LA, LA County and the LA Area Chamber', () => {
  const r = buildDraftWao('90012', shard('90'), '2026-12-29');
  assert.equal(r.ok, true);
  const d = r.draft;
  assert.equal(d.schema, SCHEMA);
  assert.equal(d.area.state, 'CA');
  assert.deepEqual(d.organizations.map(o => o.kind), ['city', 'county', 'chamber']);
  assert.equal(d.organizations[0].name, 'City of Los Angeles');
  assert.equal(d.organizations[1].census_code, '06037');
  for (const o of d.organizations) {
    assert.ok(o.seats.length >= 3);
    assert.equal(o.first_tasks.length, 5);
    assert.ok(o.seats.every(s => s.team.checker === 'Muse' && s.status === 'draft'));
  }
  assert.match(d.status, /not registered/);
});

test('safety seats stay aggregate only', () => {
  const d = buildDraftWao('90012', shard('90')).draft;
  const safety = d.organizations.flatMap(o => o.seats).filter(s => /safety|sheriff/.test(s.seat_id));
  assert.ok(safety.length > 0);
  assert.ok(safety.every(s => /aggregate only/.test(s.watches)));
});

test('unknown and malformed ZIP codes fail with a message', () => {
  assert.equal(buildDraftWao('12', shard('90')).ok, false);
  assert.equal(buildDraftWao('90000', { z: {}, p: {}, c: {} }).ok, false);
});

test('every shard is well formed and every reference resolves', () => {
  let zips = 0;
  for (const f of readdirSync(dir).filter(n => n.endsWith('.json'))) {
    const s = shard(f.slice(0, 2));
    for (const [zip, row] of Object.entries(s.z)) {
      zips++;
      assert.equal(zip.slice(0, 2), f.slice(0, 2));
      assert.equal(row.length, 6);
      for (const g of row[3]) assert.ok(s.p[g], `place ${g} for ${zip}`);
      for (const c of row[4]) assert.ok(s.c[c], `county ${c} for ${zip}`);
    }
  }
  assert.ok(zips > 33000);
});

test('consolidated and county-free areas get no duplicate county WAO', () => {
  const nyc = buildDraftWao('10001', shard('10')).draft;
  assert.deepEqual(nyc.organizations.map(o => o.name), ['City of New York']);
  const ric = buildDraftWao('23219', shard('23')).draft;
  assert.equal(ric.organizations.filter(o => o.name === 'City of Richmond').length, 1);
  const bos = buildDraftWao('02108', shard('02')).draft;
  assert.ok(!bos.organizations.some(o => o.kind === 'county'));
});

test('Puerto Rico municipios and unincorporated ZIP codes', () => {
  const sj = buildDraftWao('00901', shard('00')).draft;
  assert.equal(sj.organizations[0].kind, 'municipality');
  assert.equal(sj.area.unincorporated, false);
  assert.ok(!sj.organizations[0].seats.some(s => /sheriff/.test(s.seat_id)));
  const el = buildDraftWao('90022', shard('90')).draft;
  assert.equal(el.area.unincorporated, true);
});

test('international plan falls back to a default', () => {
  assert.equal(planFor('gb').name, 'United Kingdom');
  assert.equal(planFor('ZZ').name, 'Other countries');
});
