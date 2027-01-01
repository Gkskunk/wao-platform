// Rebuilds the derived files in ../sources from public data. Needs network; the generator does not.
//   node generator/fetch-sources.mjs            fetch everything
//   node generator/fetch-sources.mjs --cache D  reuse eo1-4.csv and current-full.csv in folder D
// Reads only. Free public endpoints, no key. Writes organization-level fields only:
// no EIN, street, contact email, or financial field is kept.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { parseCsv, toCsv } from './csv.mjs';
import { selectChamber } from './chambers.mjs';

const out = new URL('../sources/', import.meta.url);
const cacheAt = process.argv.indexOf('--cache');
const cache = cacheAt > 0 ? process.argv[cacheAt + 1] : null;
const today = new Date().toISOString().slice(0, 10);
const sha = b => createHash('sha256').update(b).digest('hex');
const info = { retrieved: today, files: {} };

async function get(url, name) {
  const file = cache && name && join(cache, name);
  let body;
  if (file && existsSync(file)) body = readFileSync(file);
  else {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    body = Buffer.from(await res.arrayBuffer());
  }
  if (name) info.files[name] = { url, sha256: sha(body), bytes: body.length };
  return body;
}

// 2020 Census counts (POP100) from the Census Bureau's TIGERweb service.
const base = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Census2020/MapServer';
const population = [];
for (const [layer, kind] of [[82, 'county'], [26, 'place']]) {
  const where = encodeURIComponent('1=1');
  const url = `${base}/${layer}/query?where=${where}&outFields=GEOID,POP100&returnGeometry=false&f=json`;
  const expected = JSON.parse(await get(`${base}/${layer}/query?where=${where}&returnCountOnly=true&f=json`)).count;
  const data = JSON.parse(await get(url));
  if (data.exceededTransferLimit || data.features.length !== expected) throw new Error(`${kind}: partial Census response`);
  for (const { attributes: a } of data.features)
    if (Number.isInteger(a.POP100)) population.push({ kind, geoid: a.GEOID, population_2020: a.POP100 });
  info.files[`census_${kind}`] = { url, records: expected };
}
population.sort((a, b) => a.kind.localeCompare(b.kind) || a.geoid.localeCompare(b.geoid));
writeFileSync(new URL('population_2020.csv', out), toCsv(['kind', 'geoid', 'population_2020'], population));

// Current .gov registry, domain and state only. Used to recheck the website directories.
const registry = parseCsv((await get('https://raw.githubusercontent.com/cisagov/dotgov-data/main/current-full.csv', 'current-full.csv')).toString('utf8'));
writeFileSync(new URL('dotgov_domains.csv', out), toCsv(['domain', 'state', 'type'],
  registry.map(r => ({ domain: r['Domain name'].toLowerCase(), state: r.State, type: r['Domain type'] })).sort((a, b) => a.domain < b.domain ? -1 : 1)));

// Chambers from the IRS Exempt Organizations Business Master File.
const chambers = new Map();
for (const n of [1, 2, 3, 4]) {
  for (const r of parseCsv((await get(`https://www.irs.gov/pub/irs-soi/eo${n}.csv`, `eo${n}.csv`)).toString('latin1'))) {
    const c = selectChamber(r);
    if (c) chambers.set(`${c.name}|${c.city}|${c.state}`, c);
  }
}
const rows = [...chambers.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1).map(e => e[1]);
writeFileSync(new URL('chambers_irs.csv', out), toCsv(['state', 'name', 'city', 'classification'], rows));
writeFileSync(new URL('retrieval.json', out), JSON.stringify(info, null, 2) + '\n');
console.log(`population ${population.length}, .gov domains ${registry.length}, chambers ${rows.length}`);
