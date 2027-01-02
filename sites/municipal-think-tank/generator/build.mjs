// Pure builders: source rows in, profiles and draft WAO definitions out. No file or network access.
import { slugify, org, ROLES, GUARDRAILS, CHAMBER_GUARDRAILS, CHAMBER_SEATS, CHAMBER_TASKS } from '../public/wao-zip.js';
import { displayName } from './chambers.mjs';

export const PROFILE_SCHEMA = 'wao.municipal_profile.v0';
export const WAO_SCHEMA = 'wao.organization_definition.v0';
export const DISCLAIMER = 'Draft proposal by Evervolve AI. Not endorsed by, affiliated with or approved by any government or chamber of commerce.';
export const WAO_STATUS = 'draft, not registered or submitted; needs the program lead\'s separate yes';
export const KINDS = ['city', 'county', 'consolidated', 'municipality', 'chamber'];
export const PAGE_TYPES = ['agendas_minutes', 'meeting_calendar', 'budget', 'procurement_bids', 'open_data', 'permits', 'elections', 'news', 'departments', 'public_comment'];

const SRC = {
  registry: { name: 'CISA .gov registry', url: 'https://github.com/cisagov/dotgov-data' },
  irs: { name: 'IRS Exempt Organizations Business Master File Extract', url: 'https://www.irs.gov/charities-non-profits/exempt-organizations-business-master-file-extract-eo-bmf' }
};
const census = (layer, geoid) => ({
  name: 'US Census Bureau, 2020 Census count (TIGERweb)',
  url: `https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Census2020/MapServer/${layer}/query?where=GEOID%3D%27${geoid}%27&outFields=GEOID,NAME,POP100&returnGeometry=false&f=json`
});

// County equivalents where the directory says no county government operates.
const NO_COUNTY = /borough of new york city|unorganized borough|no county government|abolished|administered by/i;
const CONSOLIDATED = /consolidated or nonfunctioning|independent city|federal district/i;

export const domainOf = url => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const cleanPlace = name => name.replace(/ \(balance\)$/, '').replace(/^City of (?=Town of )/, '').trim();
const words = s => slugify(s).replace(/^(st|saint)-/, 'saint-');

function website(row, registry) {
  if (!row.website) return { status: 'none', url: '', source: null };
  const source = SRC.registry;
  const listed = registry.get(domainOf(row.website));
  return { status: row.confidence === 'high' && listed && listed.state === row.state ? 'registry' : 'lead', url: row.website, source };
}

function disambiguate(orgs) {
  const groups = new Map();
  for (const o of orgs) groups.set(`${o.state}/${o.slug}`, [...(groups.get(`${o.state}/${o.slug}`) || []), o]);
  for (const g of groups.values()) if (g.length > 1) for (const o of g) o.slug += `-${o.code || slugify(o.city)}`;
  const seen = new Set();
  for (const o of orgs) {
    const key = `${o.state}/${o.slug}`;
    if (seen.has(key)) throw new Error(`Two organizations share the address ${key}`);
    seen.add(key);
  }
}

/** Joins the source files into one organization list, plus the rows that get no page and why. */
export function joinSources({ counties, places, population, registry, chambers, verified = [] }) {
  const unique = (rows, key, label) => {
    const ids = new Set();
    for (const row of rows) {
      const id = key(row);
      if (!id || ids.has(id)) throw Error('Missing or duplicate ' + label);
      ids.add(id);
    }
  };
  unique(counties, r => r.fips, 'county FIPS');
  unique(places, r => r.geoid, 'place GEOID');
  unique(population, r => r.kind + ':' + r.geoid, 'Census count');
  unique(registry, r => r.domain?.trim().toLowerCase(), 'registry domain');
  unique(verified, r => r.state + ':' + r.irs_name, 'chamber evidence');
  unique(chambers, r => [r.state, words(r.name), words(r.city)].join(':'), 'chamber identity');
  const match = r => r.match_key ?? r.population_2020;
  const pop = new Map(population.map(r => [`${r.kind}:${r.geoid}`, Number(r.population_2020)]));
  const reg = new Map(registry.map(r => [r.domain, r]));
  const orgs = [], skipped = [], aliases = {}, heldDomains = [];

  const placeOrgs = places.map(r => {
    const name = cleanPlace(r.place);
    return { kind: r.fips_class === 'C7' || r.fips_class === 'C8' ? 'consolidated' : 'city', name, state: r.state, code: r.geoid, layer: 26,
      short: r.short_name, counties: r.counties.split(';').map(s => s.trim()).filter(Boolean), note: '',
      population: pop.get(`place:${r.geoid}`) ?? '', web: website(r, reg), row: r, slug: slugify(`${name} ${r.state}`) };
  });
  const byState = Map.groupBy(placeOrgs, o => o.state);

  for (const r of counties) {
    const note = r.governance_note;
    if (NO_COUNTY.test(note)) { skipped.push({ code: r.fips, name: r.county, state: r.state, reason: note === 'administered by' ? 'Separately administered area' : note }); continue; }
    if (r.fips_class === 'H4' && match(r) === '0') { skipped.push({ code: r.fips, name: r.county, state: r.state, reason: 'Zero population in the directory' }); continue; }
    if (CONSOLIDATED.test(note)) {
      // One government, two Census records: the city page carries it.
      const same = (byState.get(r.state) || []).filter(o => o.counties.includes(r.county) && (
        (o.name === r.county && r.fips_class === 'C7') || (match(r) && match(o.row) === match(r)) ||
        (r.website && o.row.website && domainOf(o.row.website) === domainOf(r.website))));
      if (same.length === 1) {
        const o = same[0];
        o.kind = 'consolidated'; o.note = note; o.alsoCode = r.fips; aliases[r.fips] = o.code;
        if (o.web.status !== 'registry') { const w = website(r, reg); if (w.status === 'registry') o.web = w; }
        skipped.push({ code: r.fips, name: r.county, state: r.state, reason: `Same government as ${o.name}; one page`, merged_into: o.code });
        continue;
      }
      if (same.length > 1) throw new Error(`${r.county}, ${r.state} matches ${same.length} places`);
    }
    orgs.push({ kind: r.state === 'PR' ? 'municipality' : CONSOLIDATED.test(note) ? 'consolidated' : 'county', name: r.county, state: r.state, code: r.fips, layer: 82,
      counties: [], note, population: pop.get(`county:${r.fips}`) ?? '', web: website(r, reg), slug: slugify(`${r.county} ${r.state}`), territory: r.territory === 'yes' });
  }
  orgs.push(...placeOrgs);

  // One .gov domain matched to several governments means the directory matched by name. Hold the link.
  const domains = Map.groupBy(orgs.filter(o => o.web.status === 'registry'), o => domainOf(o.web.url));
  for (const [domain, g] of domains) if (g.length > 1) {
    heldDomains.push({ domain, organizations: g.map(o => `${o.name}, ${o.state} (${o.code})`) });
    for (const o of g) o.web = { ...o.web, status: 'shared' };
  }

  const placeByName = Map.groupBy(placeOrgs, o => `${o.state}:${words(o.short)}`);
  const verifiedBy = new Map(verified.map(v => [`${v.state}:${v.irs_name}`, v]));
  const used = new Set();
  for (const c of chambers) {
    const key = `${c.state}:${c.name}`, v = verifiedBy.get(key);
    if (v) {
      if (used.has(key) || words(v.city) !== words(c.city)) throw Error('Ambiguous chamber website evidence');
      used.add(key);
    }
    const hit = placeByName.get(`${c.state}:${words(c.city)}`) || [];
    const name = v ? v.name : displayName(c.name);
    orgs.push({ kind: 'chamber', name, filed: c.name, state: c.state, code: '', city: displayName(c.city), population: '', note: '', counties: [],
      place: hit.length === 1 ? hit[0].code : '', zips: v ? v.zip_codes : [],
      web: v ? { status: 'verified', url: v.website, source: { name: 'Chamber website', url: v.source_url }, read_on: v.read_on } : { status: 'none', url: '', source: null },
      slug: slugify(`${name} ${c.state}`) });
  }
  for (const k of verifiedBy.keys()) if (!used.has(k)) throw new Error(`Verified chamber ${k} is not in the IRS file`);

  disambiguate(orgs);
  orgs.sort((a, b) => a.state < b.state ? -1 : a.state > b.state ? 1 : a.slug < b.slug ? -1 : 1);
  return { orgs, skipped, aliases, heldDomains };
}

const WEB_NOTE = {
  registry: 'The website is listed in the .gov registry for this state. The page itself was not opened.',
  verified: 'The chamber website was read on the date shown.',
  lead: 'A possible website was found but not confirmed, so it is not linked.',
  shared: 'The directory gives the same .gov address to more than one government, so it is not linked until someone checks which one owns it.',
  none: 'No official website confirmed yet.'
};

export function buildProfile(o, date) {
  const chamber = o.kind === 'chamber', confirmed = ['registry', 'verified'].includes(o.web.status);
  const sources = [];
  if (chamber) sources.push({ ...SRC.irs, supports: 'name as filed, filing city, chamber classification', read_on: date });
  else if (o.population !== '') sources.push({ ...census(o.layer, o.code), supports: '2020 population', read_on: date });
  if (o.web.source) sources.push({ ...o.web.source, supports: chamber ? 'website reviewed, not membership' : 'domain registration only, not ownership by this candidate', read_on: o.web.read_on || date });
  const facts = [];
  if (o.population !== '') facts.push(`2020 Census population: ${o.population.toLocaleString('en-US')} (US Census Bureau).`);
  if (chamber) facts.push(`Files with the IRS from ${o.city}, ${o.state} as a chamber of commerce (IRS Exempt Organizations file). The filing city is not proof of its service area.`);
  return {
    schema: PROFILE_SCHEMA, draft: true, disclaimer: DISCLAIMER,
    slug: o.slug, name: o.name, kind: o.kind, state: o.state, census_code: o.code, population_2020: o.population,
    governance: o.note,
    official_site: { url: confirmed ? o.web.url : '', source_url: confirmed ? o.web.source.url : '', read_on: confirmed ? o.web.read_on || date : '' },
    website_status: o.web.status,
    website_lead: ['lead', 'shared'].includes(o.web.status) ? { url: o.web.url, source_url: o.web.source.url } : null,
    key_pages: PAGE_TYPES.map(type => ({ type, url: null, note: '', source_url: '', read_on: '' })),
    budget: { fiscal_year: '', total: '', source_url: '' },
    governing_body_meetings: { body: '', cadence: '', source_url: '' },
    notable_facts: facts,
    gaps: [...PAGE_TYPES],
    confidence_notes: [WEB_NOTE[o.web.status], chamber ? 'Service area, leadership and current activity not confirmed.' : 'Governing body, officials, budget and meeting schedule not confirmed.',
      ...(o.kind !== 'chamber' && o.population === '' ? ['No 2020 Census count found under this code.'] : []),
      ...(o.territory && o.kind === 'county' ? ['Territory county equivalent: whether a separate local government operates here was not confirmed.'] : [])].join(' '),
    ...(chamber ? { name_as_filed: o.filed, filing_city: o.city } : {}),
    sources
  };
}

export function buildWao(profile, watches, date) {
  const chamber = profile.kind === 'chamber';
  const base = org(profile.kind, profile.name, profile.official_site.url, 'high', profile.state, profile.census_code);
  const team = { scout: 'Dot', builder: 'Claude Duet', checker: 'Muse' };
  const seats = chamber
    ? CHAMBER_SEATS.map(([id, name, w]) => ({ seat_id: `${profile.slug}-${id}`, name, watches: w, pulls_from: watches.map(x => x.name), team, steward_role: 'Chamber staff member or a member volunteer the chamber names', status: 'draft' }))
    : base.seats.map(s => ({ ...s, seat_id: s.seat_id.replace(base.slug, profile.slug) }));
  const tasks = chamber
    ? CHAMBER_TASKS.map(([id, title, acceptance]) => ({ task_id: `${profile.slug}:${id}`, title, acceptance, status: 'draft' }))
    : base.first_tasks.map(t => ({ ...t, task_id: t.task_id.replace(base.slug, profile.slug) }));
  return {
    schema: WAO_SCHEMA, slug: `wao-${profile.slug}`, created: date, status: WAO_STATUS, disclaimer: DISCLAIMER,
    definition: 'A WAO (Wise Autonomous Organization) is a human-guided AI swarm assigned to one organization. Agent seats read the organization\'s public pages on a set cadence and draft short, sourced outputs. A named human steward approves every output before it is released. Agents never act for the organization.',
    organization: { name: profile.name, kind: profile.kind, state: profile.state, census_code: profile.census_code, profile_file: `content/orgs/${profile.state.toLowerCase()}/${profile.slug}.json`, official_site: profile.official_site.url },
    ...(chamber ? { watches_governments: watches } : {}),
    roles: ROLES, guardrails: chamber ? [...GUARDRAILS, ...CHAMBER_GUARDRAILS] : GUARDRAILS,
    seat_count: seats.length, seats, first_tasks: tasks,
    unconfirmed: [profile.confidence_notes, ...(chamber && !watches.length ? ['The filing city did not match one incorporated place, so no governments are assigned yet.'] : [])]
  };
}

export const publicUrl = u => {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      /^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) && !/\.(local|internal|localhost)$/.test(url.hostname) &&
      !url.hash && (!url.search || url.hostname === 'tigerweb.geo.census.gov' &&
        [...url.searchParams.keys()].every(k => ['where','outFields','returnGeometry','f'].includes(k)));
  } catch { return false; }
};
const http = publicUrl;

/** Returns a list of problems; an empty list means the profile follows PROFILE_SPEC.md. */
export function validateProfile(p) {
  const e = [], need = (ok, msg) => { if (!ok) e.push(msg); };
  if (!p || typeof p !== 'object' || Array.isArray(p)) return ['profile must be an object'];
  need(p.schema === PROFILE_SCHEMA, `schema must be ${PROFILE_SCHEMA}`);
  need(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug || ''), 'slug must be lowercase words joined by hyphens');
  need(typeof p.name === 'string' && p.name.trim(), 'name is required');
  need(KINDS.includes(p.kind), `kind must be one of ${KINDS.join(', ')}`);
  need(/^[A-Z]{2}$/.test(p.state || ''), 'state must be a 2 letter code');
  need(p.kind === 'chamber' ? !p.census_code : /^(\d{5}|\d{7})$/.test(p.census_code || ''), 'census_code must be a county FIPS or place GEOID, and blank for a chamber');
  need(p.population_2020 === '' || (Number.isInteger(p.population_2020) && p.population_2020 >= 0), 'population_2020 must be a whole number or blank');
  const site = p.official_site || {};
  need(!p.website_lead || (http(p.website_lead.url) && http(p.website_lead.source_url)), 'invalid website lead');
  need(Array.isArray(p.sources) && p.sources.every(s => http(s.url) && /^\d{4}-\d\d-\d\d$/.test(s.read_on)), 'invalid source or date');
  need(!site.url || (http(site.url) && http(site.source_url) && site.read_on), 'official_site needs a web address, a source_url and read_on');
  need(Array.isArray(p.key_pages), 'key_pages must be a list');
  for (const k of Array.isArray(p.key_pages) ? p.key_pages : []) {
    need(PAGE_TYPES.includes(k.type), `unknown key page type ${k.type}`);
    need(!k.url || (http(k.url) && http(k.source_url) && k.read_on), `key page ${k.type} needs a web address, a source_url and read_on`);
  }
  need(!p.budget?.total || (http(p.budget.source_url) && p.budget.fiscal_year), 'a budget total needs a fiscal_year and a source_url');
  need(!p.governing_body_meetings?.cadence || http(p.governing_body_meetings.source_url), 'a meeting cadence needs a source_url');
  need(Array.isArray(p.notable_facts) && p.notable_facts.length <= 4, 'notable_facts must be a list of up to 4');
  need(Array.isArray(p.gaps), 'gaps must be a list');
  return e;
}

/** Builds everything in memory. `curated` holds checked profiles that replace generated ones. */
export function buildAll(sources, date, curated = [], retrieved = date) {
  const joined = joinSources(sources);
  const byCode = new Map(joined.orgs.filter(o => o.code).map(o => [o.code, o]));
  const counties = new Map(joined.orgs.filter(o => o.layer === 82).map(o => [`${o.state}:${o.name}`, o]));
  const bySlug = new Map(joined.orgs.map(o => [`${o.state}/${o.slug}`, o]));
  const replace = new Map();
  for (const p of curated) {
    const problems = validateProfile(p);
    if (problems.length) throw new Error(`Curated profile ${p?.slug || '(no slug)'}: ${problems.join('; ')}`);
    const o = p.census_code ? byCode.get(joined.aliases[p.census_code] || p.census_code) : bySlug.get(`${p.state}/${p.slug}`);
    if (!o) throw new Error(`Curated profile ${p.slug} matches no organization`);
    if (replace.has(o)) throw Error('Duplicate curated profile');
    const fresh = buildProfile(o, retrieved);
    for (const field of Object.keys(p)) {
      if (['draft','disclaimer','official_site','key_pages','budget','governing_body_meetings'].includes(field)) continue;
      if (!(field in fresh) || JSON.stringify(p[field]) !== JSON.stringify(fresh[field])) throw Error('Protected profile field: ' + field);
    }
    replace.set(o, p);
  }
  const link = o => ({ name: o.name, kind: o.kind, state: o.state, slug: o.slug });
  const inside = new Map(), local = new Map();
  for (const o of joined.orgs) {
    for (const c of o.counties) { const k = counties.get(`${o.state}:${c}`); if (k) inside.set(k, [...(inside.get(k) || []), link(o)]); }
    if (o.place) local.set(o.place, [...(local.get(o.place) || []), link(o)]);
  }
  const records = joined.orgs.map(o => {
    const fresh = buildProfile(o, retrieved), over = replace.get(o);
    const profile = over ? structuredClone(fresh) : fresh;
    if (over) {
      for (const field of ['budget','governing_body_meetings','key_pages','official_site']) {
        const model = field === 'key_pages' ? fresh.key_pages[0] : fresh[field];
        for (const value of [over[field]].flat()) {
          if (!value || Object.keys(value).some(k => !Object.hasOwn(model, k) || (value[k] !== null && typeof value[k] !== 'string'))) throw Error('Unexpected curated field in ' + field);
          if (Object.values(value).some(v => /@|\b(?:ATTN|C\/O|P\.?O\.? BOX)\b|\d{3}[-. ]\d{3}[-. ]\d{4}|[<>]/i.test(v))) throw Error('Contact data in ' + field);
          if (value.source_url && !publicUrl(value.source_url)) throw Error('Invalid evidence URL');
          if (value.read_on && !/^\d{4}-\d\d-\d\d$/.test(value.read_on)) throw Error('Invalid evidence date');
        }
        profile[field] = over[field];
      }
      if (fresh.official_site.url && !over.official_site.url) throw Error('Missing existing website evidence');
      if (over.official_site.url && JSON.stringify(over.official_site) !== JSON.stringify(fresh.official_site)) {
        profile.website_status = 'verified';
        profile.website_lead = null;
        profile.sources.push({ name: 'Website review', url: over.official_site.source_url, read_on: over.official_site.read_on, supports: 'website only' });
        profile.confidence_notes = 'Website reviewed separately. No endorsement or affiliation is implied.';
      }
      if (new Set(profile.key_pages.map(k => k.type)).size !== profile.key_pages.length) throw Error('Duplicate topic');
      for (const k of profile.key_pages) if (k.url) profile.sources.push({name:'Topic review',url:k.source_url,read_on:k.read_on,supports:k.type});
      profile.gaps = PAGE_TYPES.filter(t => !profile.key_pages.some(k => k.type === t && k.url));
    }
    const parents = o.counties.map(c => counties.get(`${o.state}:${c}`)).filter(Boolean).map(link);
    const place = o.place && byCode.get(o.place);
    const watches = place ? [link(place), ...place.counties.map(c => counties.get(`${o.state}:${c}`)).filter(Boolean).map(link)] : [];
    const problems = validateProfile(profile);
    if (problems.length) throw new Error(`${o.slug}: ${problems.join('; ')}`);
    return { org: o, profile, wao: buildWao(profile, watches, date), related: { counties: parents, places: inside.get(o) || [], chambers: local.get(o.code) || [], governments: watches } };
  });
  return { records, skipped: joined.skipped, aliases: joined.aliases, heldDomains: joined.heldDomains };
}
