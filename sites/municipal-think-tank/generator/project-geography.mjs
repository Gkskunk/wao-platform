// Optional migration of locally authorized snapshots. Never download or commit the originals.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseCsv, toCsv } from './csv.mjs';

const file = name => new URL('../sources/' + name, import.meta.url);
const read = (name, hash) => {
  const bytes = readFileSync(file(name));
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('Unreviewed snapshot: ' + name);
  return parseCsv(bytes.toString());
};
const counties = read('us_counties_websites.csv', '7ce3c7a316555f239ea2d53904f0c1e650ab9b3aa859b318c5f18e9666df9796');
const places = read('us_incorporated_places_websites.csv', 'f09480460de752ed094b0451ba3240c336a6e1786bd36fb32b77e07d0bce9346');
const domains = new Set(parseCsv(readFileSync(file('dotgov_domains.csv'), 'utf8')).map(d => d.domain));
const categories = ['abolished', 'no county government', 'unorganized borough', 'administered by', 'borough of new york city', 'independent city', 'federal district', 'consolidated or nonfunctioning'];
for (const row of [...counties, ...places]) {
  const domain = row.website && new URL(row.website).hostname.replace(/^www\./, '');
  row.website = !/^GSA/i.test(row.source) && domains.has(domain) && /^[a-z0-9.-]+\.gov$/.test(domain) ? 'https://' + domain : '';
  row.confidence = row.website && row.confidence === 'high' ? 'high' : '';
  row.governance_note = categories.find(k => row.governance_note?.toLowerCase().includes(k)) || '';
}
// Keep matching keys, not the directory's mislabeled counts.
const keys = new Map();
for (const r of [...counties, ...places]) {
  if (!keys.has(r.population_2020)) keys.set(r.population_2020, String(keys.size + 1));
  r.match_key = r.population_2020 === '0' ? '0' : keys.get(r.population_2020);
}
for (const [name, rows, fields] of [
  ['counties', counties, 'state fips county fips_class territory governance_note'],
  ['places', places, 'state geoid place short_name fips_class counties']
]) {
  const id = name === 'places' ? 'geoid' : 'fips';
  rows.sort((a,b) => a[id].localeCompare(b[id]));
  writeFileSync(file(name + '.csv'), toCsv((fields + ' match_key website confidence').split(' '), rows));
}
