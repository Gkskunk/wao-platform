// ZIP code to WAO: builds a draft WAO (Wise Autonomous Organization) for a US ZIP code
// from public Census 2020 ZIP areas and the municipal-wao website directories.
// Pure functions are exported for tests; loadShard fetches one data file by ZIP prefix.
// Draft only: nothing here registers, submits or contacts anyone.

export const SCHEMA = 'wao.area_draft.v0';

export const ROLES = {
  scout: 'Dot: finds new agendas, budgets, bids and notices on each seat\'s sources',
  builder: 'Claude Duet: drafts digests, data notes and accountability items',
  checker: 'Muse: checks every claim against its source before a human sees it',
  steward: 'A named human approves every output before release'
};

export const GUARDRAILS = [
  'Public information only; no personal data and no sign in to any account.',
  'Nonpartisan: no endorsement of candidates, parties, ballot measures or positions.',
  'Agents draft; humans send. No agent contacts officials, staff, members or the public.',
  'Every claim carries its source link and the date it was read.',
  'Public safety is aggregate only (budgets, clearance rates); never individual cases, victims or suspects.',
  'Nothing is registered on the WAO platform without the program lead\'s separate yes.'
];

const SEATS = {
  city: [
    ['council', 'City council or governing board', 'agendas, minutes and votes'],
    ['executive', 'Mayor or city manager', 'announcements, executive orders and reports'],
    ['budget', 'Budget and finance', 'adopted budget, mid year reports and audits'],
    ['procurement', 'Purchasing and bids', 'open solicitations and awarded contracts'],
    ['planning', 'Planning and permits', 'land use hearings, permits and housing reports'],
    ['safety-budget', 'Public safety budget', 'police and fire budgets and published clearance rates, aggregate only'],
    ['clerk', 'City clerk and elections', 'meeting calendar, public comment and election notices']
  ],
  county: [
    ['board', 'County board or commission', 'agendas, minutes and votes'],
    ['executive', 'County executive or administrator', 'reports and announcements'],
    ['budget', 'Budget and finance', 'adopted budget, audits and fund balance reports'],
    ['procurement', 'Purchasing and bids', 'open solicitations and awarded contracts'],
    ['health-human', 'Health and human services', 'program reports and published outcome data'],
    ['sheriff-budget', 'Sheriff budget', 'sheriff budget and published clearance rates, aggregate only'],
    ['elections', 'Elections and records', 'election notices, assessor and treasurer reports']
  ],
  municipality: [
    ['mayor', 'Mayor (alcalde or alcaldesa)', 'executive orders, announcements and reports'],
    ['legislature', 'Municipal legislature', 'agendas, ordinances and resolutions'],
    ['budget', 'Budget and finance', 'adopted budget and audits'],
    ['procurement', 'Purchasing and bids', 'open solicitations and awarded contracts'],
    ['planning', 'Planning and permits', 'land use and permit reports'],
    ['safety-budget', 'Municipal police budget', 'municipal police budget and published clearance rates, aggregate only']
  ],
  chamber: [
    ['policy', 'Policy positions', 'published positions, quoted as the chamber\'s own words'],
    ['small-business', 'Small business programs', 'grants, training and events'],
    ['events', 'Events and advocacy trips', 'event calendar and advocacy agendas']
  ]
};

const TASKS = [
  ['T1', 'Steward approves the profile', 'Every profile field read back against its source; the steward marks approved or lists fixes'],
  ['T2', 'Weekly meeting digest', 'Each new agenda of the governing body summarized in plain language within 7 days; each item linked'],
  ['T3', 'Bid and grant radar', 'Open solicitations with title, due date and link, refreshed weekly'],
  ['T4', 'Budget explainer', 'One page on the adopted budget: total, top spending areas, tax changes; every figure cited'],
  ['T5', 'Fill gaps and refresh', 'Missing pages found or confirmed as not online; links rechecked every 2 weeks']
];

// Known chambers by county FIPS, from checked profiles. Others are found by the Scout seat.
export const CHAMBERS = {
  '06037': { name: 'Los Angeles Area Chamber of Commerce', website: 'https://lachamber.com', confidence: 'high', scope: 'regional' }
};

// County governance notes from the directory that mean no separate county government acts here.
const NO_COUNTY = /independent city|borough of new york city|unorganized borough|no county government|abolished|federal district|administered by/i;
const CONSOLIDATED = /consolidated or nonfunctioning/i;

const CLASS_KIND = { C1: 'city', C2: 'city', C4: 'city', C5: 'city', C6: 'city', C7: 'city', C8: 'city' };

export function normalizeZip(input) {
  const m = String(input ?? '').trim().match(/^(\d{5})(?:-\d{4})?$/);
  return m ? m[1] : null;
}

export function shardKey(zip) {
  return zip.slice(0, 2);
}

export function slugify(text) {
  return String(text).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function seatList(kind, orgSlug) {
  return (SEATS[kind] || SEATS.city).map(([id, name, watches]) => ({
    seat_id: `${orgSlug}-${id}`, name, watches,
    team: { scout: 'Dot', builder: 'Claude Duet', checker: 'Muse' },
    steward_role: 'Named human steward', status: 'draft'
  }));
}

export function org(kind, name, website, confidence, state, code) {
  const slug = slugify(`${name} ${state}`);
  return {
    kind, name, state, census_code: code || '', slug,
    website: website || '', website_confidence: website ? confidence : 'none',
    seats: seatList(kind, slug),
    first_tasks: TASKS.map(([id, title, acceptance]) => ({ task_id: `${slug}:${id}`, title, acceptance, status: 'draft' }))
  };
}

// shard: { z: { zip: [state, locality, population, [placeGeoids], [countyFips], unincorporatedFlag] },
//          p: { geoid: [name, website, confidence, fipsClass] }, c: { fips: [name, website, confidence, governanceNote] } }
export function buildDraftWao(zipInput, shard, today = new Date().toISOString().slice(0, 10)) {
  const zip = normalizeZip(zipInput);
  if (!zip) return { ok: false, error: 'Enter a 5 digit US ZIP code.' };
  const row = shard?.z?.[zip];
  if (!row) return { ok: false, error: 'That ZIP code is not in the Census 2020 ZIP areas. Try a nearby ZIP code.' };
  const [state, locality, population, placeIds, countyIds, uninc] = row;
  const orgs = [], notes = [];
  for (const g of placeIds) {
    const p = shard.p[g];
    if (p) orgs.push(org(CLASS_KIND[p[3]] || 'city', p[0], p[1], p[2], state, g));
  }
  const hasCity = orgs.length > 0;
  for (const f of countyIds) {
    const c = shard.c[f];
    if (!c) continue;
    const note = c[3] || '';
    if (state === 'PR') { orgs.push(org('municipality', c[0], c[1], c[2], state, f)); continue; }
    if (NO_COUNTY.test(note) || (CONSOLIDATED.test(note) && hasCity)) {
      notes.push(`${c[0]}: ${note}. No separate county WAO.`);
      continue;
    }
    const o = org(CONSOLIDATED.test(note) ? 'city' : 'county', c[0], c[1], c[2], state, f);
    if (note) { o.governance_note = note; notes.push(`${c[0]}: ${note}.`); }
    orgs.push(o);
  }
  const ch = CHAMBERS[countyIds[0]];
  if (ch) { const o = org('chamber', ch.name, ch.website, ch.confidence, state, ''); o.scope = ch.scope; orgs.push(o); }
  const unincorporated = state !== 'PR' && Boolean(uninc ?? (placeIds.length === 0));
  return {
    ok: true,
    draft: {
      schema: SCHEMA,
      created: today,
      status: 'draft, not registered or submitted',
      area: { zip, locality, state, population_2020: population, unincorporated },
      roles: ROLES,
      guardrails: GUARDRAILS,
      organizations: orgs,
      open_items: [
        ...(ch ? ['The chamber listed is a regional chamber; the Scout seat finds the local one.'] : ['Local chamber of commerce: not in the directory yet; the Scout seat finds it.']),
        ...(unincorporated ? ['Most of this ZIP is outside any incorporated city; the county government serves that part.'] : []),
        ...notes,
        ...orgs.filter(o => o.website_confidence !== 'high').map(o => `${o.name}: confirm the official website.`)
      ],
      sources: [
        'US Census Bureau 2020 ZIP Code Tabulation Areas and relationship files, via the us_geo open dataset',
        'CISA .gov registry and GSA local government URL lists, via the municipal-wao directories'
      ]
    }
  };
}

// International postal codes: planned, not live. Each entry names the public data to use.
export const INTERNATIONAL = {
  CA: { name: 'Canada', units: 'census subdivisions (municipalities)', data: 'Statistics Canada census subdivisions; public forward sortation area (first 3 characters) boundaries. The full postal code conversion file is licensed.' },
  GB: { name: 'United Kingdom', units: 'local authorities and parishes', data: 'ONS Postcode Directory (Open Government Licence) maps each postcode to its local authority. Northern Ireland (BT) postcodes need a separate Land and Property Services licence for commercial use.' },
  AU: { name: 'Australia', units: 'local government areas', data: 'ABS ASGS Edition 3 mesh block allocation files, which link mesh blocks to postal areas and to local government areas (CC BY 4.0).' },
  MX: { name: 'Mexico', units: 'municipios', data: 'INEGI municipal catalog and the SEPOMEX postal code catalog.' },
  IN: { name: 'India', units: 'urban and rural local bodies', data: 'Local Government Directory, its villages with PIN codes table, and the India Post PIN code directory on data.gov.in.' },
  EU: { name: 'European Union', units: 'local administrative units (LAU)', data: 'Eurostat LAU lists and GISCO postal code points (CC BY-SA 4.0, linked to NUTS regions); matching postal codes to LAU is our own step.' },
  BR: { name: 'Brazil', units: 'municipios', data: 'IBGE municipality codes. The Correios postal code database (e-DNE) is a paid licence, so start from city names.' },
  XX: { name: 'Other countries', units: 'first and second level areas', data: 'GeoNames postal code data (CC BY) as a starting point, then each country\'s official municipal list.' }
};

export function planFor(countryCode) {
  const key = String(countryCode || '').toUpperCase();
  return INTERNATIONAL[key] || INTERNATIONAL.XX;
}

export async function loadShard(zip, base = 'data/zip/') {
  const res = await fetch(`${base}${shardKey(zip)}.json`);
  if (!res.ok) throw new Error('ZIP data not found');
  return res.json();
}


// Chamber mode: a chamber of commerce enters its ZIP code and gets a draft chamber WAO,
// modeled on the LA Area Chamber pilot WAO (seat per policy area, watching the city and
// county WAOs that serve the ZIP), plus a member business join link. Draft only.

export const CHAMBER_SEATS = [
  ['gov-fiscal', 'Government and fiscal affairs watch', 'city and county budgets, taxes and fees that affect members'],
  ['land-use-housing', 'Land use, construction and housing watch', 'permits, zoning hearings and housing reports'],
  ['transportation', 'Transportation and goods movement watch', 'transit, roads, ports and parking items'],
  ['workforce', 'Education and workforce watch', 'school, college and job training items'],
  ['small-business', 'Small business programs watch', 'bid and grant radar for small businesses'],
  ['events', 'Events and calendar watch', 'the chamber\'s own events and advocacy trips'],
  ['membership', 'Membership watch', 'member benefits and new member welcome notes'],
  ['news', 'News and positions watch', 'the chamber\'s published positions, quoted as its own words']
];

export const CHAMBER_TASKS = [
  ['T1', 'Chamber steward approves the profile', 'Every profile field read back against its source; the chamber names a staff steward'],
  ['T2', 'Weekly business impact digest', 'City and county items that affect members, in plain language, each linked to the government source'],
  ['T3', 'Bid and grant radar for members', 'Open city and county solicitations and small business grants, refreshed weekly'],
  ['T4', 'Monthly data note', 'One published local figure that matters to members, with its source'],
  ['T5', 'Member join pilot', 'Join link shared with 10 member businesses by the chamber; their questions logged for the steward']
];

export const CHAMBER_GUARDRAILS = [
  'The WAO reports the chamber\'s positions only as the chamber\'s own published words, never adopts them, and keeps political action committee content out of every output.',
  'Member business details are collected only by the chamber, with consent, and never shared outside it.'
];

export const MEMBER_INTERESTS = [
  ['digest', 'Weekly digest of city and county decisions that affect my business'],
  ['bids', 'Bids and grants I could apply for'],
  ['permits', 'Permit, zoning and licensing changes'],
  ['workforce', 'Hiring, training and wage rule changes']
];

export function joinHash(zip, chamberName) {
  const z = normalizeZip(zip);
  if (!z) return null;
  const slug = slugify(chamberName || '').slice(0, 60);
  return `join-${z}${slug ? '-' + slug : ''}`;
}

export function parseJoinHash(hash) {
  const m = String(hash || '').replace(/^#/, '').match(/^join-(\d{5})(?:-([a-z0-9-]+))?$/);
  if (!m) return null;
  const small = new Set(['of', 'and', 'the', 'for', 'in', 'at']);
  const upper = new Set(['wao', 'la', 'us']);
  const name = m[2] ? m[2].split('-').map((w, i) => upper.has(w) ? w.toUpperCase() : w && !(i > 0 && small.has(w)) ? w[0].toUpperCase() + w.slice(1) : w).join(' ') : '';
  return { zip: m[1], chamberName: name };
}

export function buildChamberWao(zipInput, shard, chamberName = '', today = new Date().toISOString().slice(0, 10)) {
  const base = buildDraftWao(zipInput, shard, today);
  if (!base.ok) return base;
  const area = base.draft.area;
  const govs = base.draft.organizations.filter(o => o.kind !== 'chamber');
  const known = base.draft.organizations.find(o => o.kind === 'chamber');
  const typed = String(chamberName || '').trim().slice(0, 100);
  const name = typed || (known && known.name) || `Chamber of Commerce serving ${area.locality}, ${area.state}`;
  const slug = slugify(`${name} ${area.state}`);
  const watched = govs.map(g => ({ name: g.name, kind: g.kind, website: g.website, seats: g.seats.length }));
  const seats = CHAMBER_SEATS.map(([id, seatName, watches]) => ({
    seat_id: `${slug}-${id}`, name: seatName, watches,
    pulls_from: watched.map(w => w.name),
    team: { scout: 'Dot', builder: 'Claude Duet', checker: 'Muse' },
    steward_role: 'Chamber staff member or a member volunteer the chamber names', status: 'draft'
  }));
  return {
    ok: true,
    draft: {
      schema: 'wao.chamber_draft.v0',
      created: today,
      status: 'draft, not registered or submitted; the chamber has not joined',
      template: 'Modeled on our independent draft WAO for the LA Area Chamber (not affiliated)',
      chamber: {
        name, slug, typed_by_user: Boolean(typed),
        known_website: known && !typed ? known.website : '',
        scope: known && !typed ? known.scope || '' : ''
      },
      area,
      watches_governments: watched,
      roles: ROLES,
      guardrails: [...GUARDRAILS, ...CHAMBER_GUARDRAILS],
      seats,
      first_tasks: CHAMBER_TASKS.map(([id, title, acceptance]) => ({ task_id: `${slug}:${id}`, title, acceptance, status: 'draft' })),
      join: { hash: joinHash(area.zip, typed || (known ? known.name : '')), interests: MEMBER_INTERESTS.map(([id, label]) => ({ id, label })) },
      open_items: [
        ...(typed || known ? [] : ['Chamber name: enter it, or the Scout seat finds the local chamber.']),
        ...(known && !typed ? ['This is a regional chamber; a local chamber can use the same template.'] : []),
        ...base.draft.open_items.filter(x => !/chamber/i.test(x))
      ]
    }
  };
}

// International chamber networks to start from (planned, not live).
export const CHAMBER_NETWORKS = {
  GB: 'British Chambers of Commerce accredited network',
  AU: 'State and territory chambers in the Australian Chamber of Commerce and Industry network',
  CA: 'Canadian Chamber of Commerce network of local chambers and boards of trade',
  MX: 'CONCANACO SERVYTUR network of local CANACO chambers'
};
