// ZIP code to page links. Pure functions, tested in tests/municipal-sites.test.mjs.
export const FIPS_STATE = Object.fromEntries('01AL02AK04AZ05AR06CA08CO09CT10DE11DC12FL13GA15HI16ID17IL18IN19IA20KS21KY22LA23ME24MD25MA26MI27MN28MS29MO30MT31NE32NV33NH34NJ35NM36NY37NC38ND39OH40OK41OR42PA44RI45SC46SD47TN48TX49UT50VT51VA53WA54WV55WI56WY60AS66GU69MP72PR78VI'.match(/.{4}/g).map(s => [s.slice(0, 2), s.slice(2)]));

export function statesFor(zip, shard) {
  const row = shard?.z?.[zip];
  return row ? [...new Set([...row[3], ...row[4]].map(code => FIPS_STATE[code.slice(0, 2)]))] : [];
}

// indexes: { CA: { orgs: [[slug, name, kind, code, filingPlace, zips]], aliases: { fips: code }, none: { fips: reason } } }
export function resolveZip(zip, shard, indexes) {
  const row = shard?.z?.[zip];
  if (!row) return { ok: false, error: 'That ZIP code is not in the Census 2020 ZIP areas. Try a nearby one.' };
  const governments = [], chambers = [], notes = [], seen = new Set();
  const page = (state, o) => ({ state, slug: o[0], name: o[1], kind: o[2], href: `../${state.toLowerCase()}/${o[0]}/index.html` });
  for (const raw of [...row[3], ...row[4]]) {
    const state = FIPS_STATE[raw.slice(0, 2)], index = indexes[state];
    if (!index) continue;
    const code = index.aliases[raw] || raw;
    if (seen.has(code)) continue;
    seen.add(code);
    const o = index.orgs.find(x => x[3] === code);
    if (o) governments.push(page(state, o));
    else if (index.none[raw]) notes.push(index.none[raw]);
  }
  for (const [state, index] of Object.entries(indexes)) for (const o of index.orgs)
    if (o[2] === 'chamber' && (o[5]?.includes(zip) || (o[4] && row[3].includes(o[4])))) chambers.push({ ...page(state, o), confirmed: Boolean(o[5]?.includes(zip)) });
  chambers.sort((a, b) => b.confirmed - a.confirmed);
  return { ok: true, zip, governments, chambers, notes };
}
