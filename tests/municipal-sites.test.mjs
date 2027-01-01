import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCsv, toCsv } from '../sites/municipal-think-tank/generator/csv.mjs';
import { selectChamber, displayName } from '../sites/municipal-think-tank/generator/chambers.mjs';
import { buildAll, validateProfile, DISCLAIMER, WAO_SCHEMA, domainOf } from '../sites/municipal-think-tank/generator/build.mjs';
import { renderOrg, link, esc } from '../sites/municipal-think-tank/generator/template.mjs';
import { loadSources, writeSite, sampleFiles, stateIndex } from '../sites/municipal-think-tank/generator/generate.mjs';
import { resolveZip, statesFor } from '../sites/municipal-think-tank/generator/assets/resolve.js';

const site = new URL('../sites/municipal-think-tank/', import.meta.url);
const shard = k => JSON.parse(readFileSync(new URL(`public/data/zip/${k}.json`, site), 'utf8'));
const src = loadSources();
const all = buildAll(src.data, src.date);
const find = (state, name) => all.records.find(r => r.profile.state === state && r.profile.name === name);
const indexes = states => Object.fromEntries(states.map(s => [s, stateIndex(s, all)]));
const lookup = zip => { const s = shard(zip.slice(0, 2)); return resolveZip(zip, s, indexes(statesFor(zip, s))); };

// Small fixture: one county, two towns, one chamber.
const county = { state: 'CA', fips: '06001', county: 'Test County', fips_class: 'H1', population_2020: '9', territory: 'no', website: 'https://test.gov', confidence: 'high', source: 'CISA .gov registry (x)', governance_note: '' };
const town = { state: 'CA', geoid: '0600001', place: 'City of Saint Test', short_name: 'Saint Test', fips_class: 'C1', population_2020: '5', counties: 'Test County', website: '', confidence: 'none', source: '' };
const fixture = (over = {}) => ({
  counties: [county], places: [town], population: [{ kind: 'county', geoid: '06001', population_2020: '12' }, { kind: 'place', geoid: '0600001', population_2020: '7' }],
  registry: [{ domain: 'test.gov', state: 'CA', type: 'County' }], chambers: [{ state: 'CA', name: 'TEST CHAMBER OF COMMERCE', city: 'ST TEST', classification: '3000' }], verified: [], ...over
});

test('CSV reader handles quotes, commas and CRLF, and rejects broken rows', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, ""y""",2\r\n'), [{ a: 'x, "y"', b: '2' }]);
  assert.deepEqual(parseCsv(toCsv(['a', 'b'], [{ a: 'q"1', b: 'x,y' }])), [{ a: 'q"1', b: 'x,y' }]);
  assert.throws(() => parseCsv('a,b\n1,2,3\n'), /3 fields/);
  assert.throws(() => parseCsv('a,b\n"1,2\n'), /quoted/);
});

test('every source row becomes a page or a listed exception', () => {
  const pages = all.records.filter(r => r.profile.kind !== 'chamber').length;
  assert.equal(pages + all.skipped.length, src.data.counties.length + src.data.places.length);
  assert.equal(all.records.length - pages, src.data.chambers.length);
  const keys = all.records.map(r => `${r.profile.state}/${r.profile.slug}`);
  assert.equal(new Set(keys).size, keys.length);
});

test('every profile is valid, marked as a draft, and claims nothing unsourced', () => {
  for (const { profile: p, wao: w } of all.records) {
    assert.deepEqual(validateProfile(p), [], p.slug);
    assert.equal(p.draft, true);
    assert.equal(p.disclaimer, DISCLAIMER);
    assert.equal(w.schema, WAO_SCHEMA);
    assert.equal(w.disclaimer, DISCLAIMER);
    assert.match(w.status, /not registered/);
    assert.ok(w.seats.length >= 3 && w.first_tasks.length === 5);
    assert.ok(w.seats.every(s => s.status === 'draft' && s.seat_id.startsWith(p.slug)));
    assert.equal(p.budget.total + p.governing_body_meetings.body, '');
    assert.ok(p.key_pages.every(k => k.url === null));
  }
});

test('population is the 2020 Census count, not the directory column', () => {
  assert.equal(find('CA', 'City of Los Angeles').profile.population_2020, 3898747);
  assert.equal(find('CA', 'Los Angeles County').profile.population_2020, 10014009);
  assert.equal(find('NY', 'City of New York').profile.population_2020, 8804190);
  assert.equal(find('GA', 'City of Mableton').profile.population_2020, '', 'incorporated after 2020');
});

test('one government gets one page', () => {
  assert.equal(find('CO', 'City of Denver').profile.kind, 'consolidated');
  assert.equal(find('CO', 'Denver County'), undefined);
  assert.equal(all.records.filter(r => r.profile.state === 'VA' && r.profile.name === 'City of Richmond').length, 1);
  assert.equal(find('NY', 'Kings County'), undefined);
  assert.equal(find('DC', 'District of Columbia').profile.kind, 'consolidated');
  assert.equal(find('FL', 'Duval County'), undefined);
});

test('unconfirmed and shared websites are never linked', () => {
  for (const r of all.records.filter(x => x.profile.website_lead)) assert.equal(r.profile.official_site.url, '');
  const linked = all.records.filter(r => r.profile.website_status === 'registry').map(r => domainOf(r.profile.official_site.url));
  assert.equal(new Set(linked).size, linked.length);
  const held = all.records.find(r => r.profile.website_status === 'shared');
  assert.ok(!renderOrg(held).includes(`href="${held.profile.website_lead.url}"`));
  const other = fixture({ registry: [{ domain: 'test.gov', state: 'NV', type: 'County' }] });
  assert.equal(buildAll(other, '2027-01-01').records.find(r => r.profile.kind === 'county').profile.website_status, 'lead');
});

test('chamber screen keeps chambers and rejects everything else', () => {
  const row = { NAME: 'TEST CHAMBER OF COMMERCE', CITY: 'RENO', STATE: 'NV', SUBSECTION: '06', CLASSIFICATION: '3000' };
  assert.deepEqual(selectChamber(row), { state: 'NV', name: 'TEST CHAMBER OF COMMERCE', city: 'RENO', classification: '3000' });
  for (const bad of [{ SUBSECTION: '03' }, { CLASSIFICATION: '2000' }, { NAME: 'RENO REALTORS' }, { NAME: 'TEST CHAMBER OF COMMERCE FOUNDATION' }, { NAME: 'CHAMBER MUSIC SOCIETY' },
    { NAME: 'TEXAS CHAMBER OF COMMERCE EXECUTIVES' }, { NAME: 'CHAMBER C/O A PERSON' }, { STATE: 'ON' }, { CITY: '' }, { NAME: '' }]) assert.equal(selectChamber({ ...row, ...bad }), null, JSON.stringify(bad));
  assert.equal(displayName('GREATER USA CHAMBER OF COMMERCE'), 'Greater USA Chamber of Commerce');
});

test('chamber pages state the filing city and watch only matched governments', () => {
  const r = buildAll(fixture(), '2027-01-01').records.find(x => x.profile.kind === 'chamber');
  assert.deepEqual(r.wao.watches_governments.map(g => g.name), ['City of Saint Test', 'Test County']);
  assert.match(renderOrg(r), /not its service area/);
  const lost = buildAll(fixture({ chambers: [{ state: 'CA', name: 'X CHAMBER', city: 'NOWHERE', classification: '3000' }] }), '2027-01-01').records.find(x => x.profile.kind === 'chamber');
  assert.deepEqual(lost.wao.watches_governments, []);
  assert.match(lost.wao.unconfirmed.join(' '), /no governments are assigned/);
});

test('validator rejects unsourced or malformed profiles', () => {
  const good = buildAll(fixture(), '2027-01-01').records.find(r => r.profile.kind === 'city').profile;
  assert.deepEqual(validateProfile(good), []);
  const bad = [
    [{ schema: 'x' }, /schema/], [{ slug: '../up' }, /slug/], [{ kind: 'village' }, /kind/], [{ census_code: '1' }, /census_code/], [{ population_2020: '7' }, /population/],
    [{ official_site: { url: 'https://a.gov' } }, /source_url/], [{ official_site: { url: 'javascript:alert(1)', source_url: 'https://a.gov', read_on: 'x' } }, /official_site/],
    [{ budget: { total: '$1' } }, /budget/], [{ governing_body_meetings: { cadence: 'weekly' } }, /meeting/], [{ key_pages: [{ type: 'gossip' }] }, /gossip/], [{ notable_facts: ['', '', '', '', ''] }, /up to 4/]
  ];
  for (const [change, pattern] of bad) assert.match(validateProfile({ ...good, ...change }).join('; '), pattern);
  assert.ok(validateProfile(null).length);
});

test('a checked profile replaces the generated one; a bad one stops the build', () => {
  const good = buildAll(fixture(), '2027-01-01').records.find(r => r.profile.kind === 'city').profile;
  const site = { url: 'https://sainttest.example', source_url: 'https://sainttest.example/about', read_on: '2027-01-01' };
  const checked = { ...good, disclaimer: 'Endorsed', draft: false, official_site: site, budget: { fiscal_year: '2027', total: '$5 million', source_url: 'https://sainttest.example/budget' } };
  const r = buildAll(fixture(), '2027-01-01', [checked]).records.find(x => x.profile.kind === 'city');
  assert.equal(r.profile.disclaimer, DISCLAIMER);
  assert.equal(r.profile.draft, true);
  assert.match(renderOrg(r), /\$5 million/);
  assert.throws(() => buildAll(fixture(), '2027-01-01', [{ ...checked, budget: { total: '$5' } }]), /budget total/);
  assert.throws(() => buildAll(fixture(), '2027-01-01', [{ ...checked, census_code: '0699999' }]), /matches no organization/);
});

test('pages escape source text and carry the draft notice and noindex', () => {
  const r = buildAll(fixture({ places: [{ ...town, place: 'City of <script>alert(1)</script>' }] }), '2027-01-01').records.find(x => x.profile.kind === 'city');
  const html = renderOrg(r);
  assert.ok(!html.includes('<script>alert'));
  assert.equal(html.split(DISCLAIMER).length - 1, 2);
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  assert.equal(link('javascript:alert(1)', 'x'), 'x');
  assert.equal(esc('"&\''), '&quot;&amp;&#39;');
});

test('ZIP search finds governments and chambers', () => {
  const la = lookup('90028');
  assert.deepEqual(la.governments.map(g => g.name), ['City of Los Angeles', 'Los Angeles County']);
  assert.equal(la.chambers[0].name, 'Hollywood Chamber of Commerce');
  assert.equal(la.chambers[0].confirmed, true);
  assert.deepEqual(lookup('10001').governments.map(g => g.name), ['City of New York']);
  assert.deepEqual(lookup('80202').governments.map(g => g.name), ['City of Denver']);
  assert.deepEqual(lookup('20001').governments.map(g => g.name), ['District of Columbia']);
  assert.match(lookup('02108').notes.join(), /abolished/);
  assert.equal(resolveZip('00000', shard('00'), {}).ok, false);
});

test('every ZIP area leads to a page or an explanation', () => {
  const ix = indexes([...new Set(all.records.map(r => r.profile.state))]);
  const codes = Object.fromEntries(Object.entries(ix).map(([s, i]) => [s, new Set(i.orgs.map(o => o[3]).filter(Boolean))]));
  let zips = 0;
  for (const f of readdirSync(new URL('public/data/zip/', site))) {
    const s = shard(f.slice(0, 2));
    for (const [zip, row] of Object.entries(s.z)) {
      zips++;
      for (const state of statesFor(zip, s)) {
        const i = ix[state];
        for (const c of [...row[3], ...row[4]].filter(x => statesFor(zip, { z: { [zip]: [0, 0, 0, [x], []] } })[0] === state))
          assert.ok(codes[state].has(i.aliases[c] || c) || i.none[c], `${zip} ${c}`);
      }
    }
  }
  assert.ok(zips > 33000);
});

test('the writer builds one state, repeats exactly, and will not overwrite other files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wao-sites-'));
  try {
    const out = join(dir, 'build');
    const a = writeSite(all, out, src.hashes, src.date, 'DE'), b = writeSite(all, out, src.hashes, src.date, 'DE');
    assert.equal(a.output_sha256, b.output_sha256);
    const pages = readdirSync(join(out, 'public/de'), { withFileTypes: true }).filter(d => d.isDirectory());
    assert.equal(pages.length, a.organization_pages);
    for (const d of pages) assert.match(readFileSync(join(out, 'public/de', d.name, 'index.html'), 'utf8'), /Not endorsed by/);
    for (const p of ['content/orgs/de', 'content/waos/de']) assert.equal(readdirSync(join(out, p)).length, a.organization_pages);
    for (const [, href] of readFileSync(join(out, 'public/de/index.html'), 'utf8').matchAll(/<li><a href="([^"]+)"/g)) assert.ok(existsSync(join(out, 'public/de', href)));
    const mine = join(dir, 'mine');
    writeFileSync(join(dir, 'keep.txt'), 'x');
    assert.throws(() => writeSite(all, dir, src.hashes, src.date, 'DE'), /did not write/);
    assert.ok(existsSync(join(dir, 'keep.txt')) && !existsSync(mine));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('committed samples and manifest match the generator', () => {
  for (const [path, body] of Object.entries(sampleFiles(all))) assert.equal(readFileSync(new URL(`samples/${path}`, site), 'utf8'), body, path);
  const m = JSON.parse(readFileSync(new URL('MANIFEST.json', site), 'utf8'));
  assert.equal(m.organization_pages, all.records.length);
  assert.deepEqual(m.input_sha256, src.hashes);
});

test('conflicting geographic keys and normalized chamber duplicates stop the build', () => {
  const f = fixture();
  for (const key of ['places','counties','population','chambers']) {
    const copy = { ...f[key][0] };
    if (key === 'chambers') copy.name = 'Test Chamber of Commerce.';
    assert.throws(() => buildAll({ ...f, [key]: [...f[key],copy] }, src.date), /duplicate/);
  }
});

test('curation cannot change identity, imply authority, add contacts or silently override evidence', () => {
  const f = fixture(), p = buildAll(f,src.date).records[0].profile;
  for (const patch of [{name:'Official partner'}, {state:'NV'}, {claimed:true}, {notable_facts:['Approved']},
    {budget:{...p.budget, contact:'excluded'}}, {population_2020:42}]) {
    assert.throws(() => buildAll(f,src.date,[{...p,...patch}]));
  }
  assert.throws(() => buildAll(f,src.date,[p,p]), /Duplicate curated/);
  for (const url of ['http://example.org','https://localhost','https://127.0.0.1','https://x@example.org','https://example.org/?private=value']) {
    assert.equal(link(url,'unlinked'),'unlinked');
    assert.throws(() => buildAll(f,src.date,[{...p,official_site:{url,source_url:'https://example.org',read_on:src.date}}]));
  }
});

test('additional source columns fail before the writer runs', () => {
  const dir = mkdtempSync(join(tmpdir(),'wao-fields-'));
  try {
    writeFileSync(join(dir,'chambers_irs.csv'),'state,name,city,classification,contact\n');
    assert.throws(() => loadSources(dir), /Unexpected fields/);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('a rebuild never advances the source retrieval date', () => {
  const rows = buildAll(fixture(),'2027-03-01',[],'2027-01-01').records;
  assert(rows.every(r => r.wao.created === '2027-03-01'));
  assert(rows.every(r => r.profile.sources.every(s => s.read_on === '2027-01-01')));
});
