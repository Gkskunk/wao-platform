// Static page template. Every value from a profile is escaped; only http(s) links are rendered.
import { DISCLAIMER, publicUrl } from './build.mjs';

export const STATE_NAMES = Object.fromEntries('AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming|AS American Samoa|GU Guam|MP Northern Mariana Islands|PR Puerto Rico|VI U.S. Virgin Islands'.split('|').map(s => [s.slice(0, 2), s.slice(3)]));

export const KIND_LABEL = { city: 'City, town or village', county: 'County', consolidated: 'Combined city and county', municipality: 'Municipio', chamber: 'Chamber of commerce' };
const PAGE_LABEL = { agendas_minutes: 'Agendas and minutes', meeting_calendar: 'Meeting calendar', budget: 'Budget', procurement_bids: 'Bids and purchasing', open_data: 'Open data', permits: 'Permits', elections: 'Elections', news: 'News', departments: 'Departments', public_comment: 'Public comment' };

export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function link(url, text) {
  const ok = publicUrl(url);
  return ok ? `<a href="${esc(url)}" rel="noopener noreferrer nofollow">${esc(text || url)}</a>` : esc(text || url);
}

export function layout({ title, root, body, script = '' }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'">
<title>${esc(title)} (draft proposal)</title>
<link rel="stylesheet" href="${root}assets/site.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<aside class="draft" aria-label="Draft notice">${esc(DISCLAIMER)}</aside>
<header><div class="wrap"><a class="brand" href="${root}directory/index.html">Municipal WAO Directory</a><nav aria-label="Main"><a href="${root}directory/index.html">Find by ZIP or state</a></nav></div></header>
<main id="main" class="wrap">
${body}
</main>
<footer><div class="wrap"><p>${esc(DISCLAIMER)}</p><p>A WAO (Wise Autonomous Organization) is a human-guided AI swarm. Agents draft from public pages; people approve every output. This is not an official government or chamber website.</p></div></footer>
${script}</body>
</html>
`;
}

const list = items => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
const pageLink = (o, root) => `<a href="${root}${o.state.toLowerCase()}/${o.slug}/index.html">${esc(o.name)}</a>`;
function linkList(heading, items, root, note = '') {
  if (!items.length) return '';
  const html = list(items.map(o => pageLink(o, root)));
  return `<h3>${esc(heading)}</h3>${note ? `<p class="note">${esc(note)}</p>` : ''}${items.length > 12 ? `<details><summary>Show all ${items.length}</summary>${html}</details>` : html}`;
}

export function renderOrg({ profile: p, wao, related }, desk = null, binding = null) {
  const root = '../../', state = STATE_NAMES[p.state] || p.state;
  const site = p.official_site.url
    ? `${link(p.official_site.url)}<br><span class="note">${p.website_status === 'registry' ? 'Listed in the .gov registry, checked' : 'Read'} ${esc(p.official_site.read_on)}</span>`
    : p.website_lead
      ? `Not confirmed. Possible address, not linked until checked: <span class="lead">${esc(p.website_lead.url)}</span>`
      : 'Not confirmed yet';
  const facts = [['Type', esc(KIND_LABEL[p.kind])], ['State', `<a href="../index.html">${esc(state)}</a>`]];
  if (p.kind !== 'chamber') facts.push(['2020 population', p.population_2020 === '' ? 'Not found' : esc(p.population_2020.toLocaleString('en-US'))], ['Census code', esc(p.census_code)]);
  else facts.push(['Name as filed', esc(p.name_as_filed)], ['Filing city', `${esc(p.filing_city)}<br><span class="note">Where it files with the IRS, not its service area</span>`]);
  facts.push(['Website evidence', site]);
  if (p.governance) facts.push(['Directory category', esc(p.governance)]);
  if (p.budget.total) facts.push([`Budget, ${esc(p.budget.fiscal_year)}`, `${esc(p.budget.total)} (${link(p.budget.source_url, 'budget source')})`]);
  if (p.governing_body_meetings.cadence) facts.push(['Meetings', `${esc(p.governing_body_meetings.body)}: ${esc(p.governing_body_meetings.cadence)} (${link(p.governing_body_meetings.source_url, 'meeting source')})`]);
  const pages = p.key_pages.filter(k => k.url);
  const seats = wao.seats.map(s => `<li><b>${esc(s.name)}</b><span>${esc(s.watches)}</span></li>`).join('');
  const body = `<p class="crumb"><a href="${root}directory/index.html">Directory</a> / <a href="../index.html">${esc(state)}</a></p>
<h1>${esc(p.name)}</h1>
${binding ? `<p>Candidate · Unclaimed · <a href="../../coverage/index.html#${esc(binding.candidateId)}">Review evidence for ${esc(binding.candidateId)}</a></p>\n` : ''}<p class="lede">Independent WAO candidate. No participation, authority or endorsement is implied.</p>
${desk===null ? '' : '<p>Unclaimed · activation disabled.</p>'}${desk ? `<p><a href="../../desk/${esc(desk)}.html">Explore the local think tank</a></p><p><a href="../../desk/index.html?place=${esc(desk)}">Open civic desk: procurement, calendar and policy</a></p>` : ''}<section class="evidence"><h2>Evidence coverage</h2>
<p>${p.kind === 'chamber' ? 'IRS filing record only. Current activity and service area are unconfirmed.' : 'Geography from the December 2026 directory. A Census code does not establish an active government.'}</p>
<p><strong>${pages.length} of 10</strong> public topics linked. ${({registry:'Domain matched by state only. Ownership and page content need review.',verified:'Website reviewed separately. This does not verify the entire profile.',shared:'Shared domain withheld pending review.',lead:'Unconfirmed address withheld from links.',none:'No website evidence in this snapshot.'})[p.website_status]}</p>
<a href="#sources">Review sources and dates</a></section>
<dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
${pages.length ? `<h2>Public pages</h2>${list(pages.map(k => `${link(k.url, PAGE_LABEL[k.type])}${k.note ? `: ${esc(k.note)}` : ''} <span class="note">read ${esc(k.read_on)}</span>`))}` : ''}
<section><h2>Proposed seats</h2>
<p>${wao.seat_count} seats would each follow one public topic. No seat is staffed or active.</p>
<ul class="seats">${seats}</ul></section>
<section><h2>First tasks</h2><ol>${wao.first_tasks.map(t => `<li><b>${esc(t.title)}.</b> ${esc(t.acceptance)}.</li>`).join('')}</ol></section>
<section><h2>Ground rules</h2>${list(wao.guardrails.map(esc))}</section>
${related.counties.length || related.places.length || related.chambers.length || related.governments.length ? `<section><h2>Related pages</h2>
${linkList('Governments this draft would watch', related.governments, root)}${linkList('Counties', related.counties, root)}${linkList('Cities, towns and villages', related.places, root)}${linkList('Chambers filing from here', related.chambers, root, 'Matched by IRS filing city. Service areas are not confirmed.')}</section>` : ''}
<section><h2>Not confirmed</h2><p>${esc(p.confidence_notes)}</p>${p.gaps.length ? `<p>Pages still to find: ${esc(p.gaps.map(g => PAGE_LABEL[g] || g).join(', ').toLowerCase())}.</p>` : ''}</section>
<section id="sources"><h2>Sources</h2>${p.sources.length ? list(p.sources.map(s => `${link(s.url, s.name)}: ${esc(s.supports)}. <span class="note">Retrieved ${esc(s.read_on)}</span>`)) : '<p>The name and Census code come from the Census-based place directory. No other source is confirmed.</p>'}</section>`;
  return layout({ title: `${p.name}, ${p.state}`, root, body });
}

const ORDER = [['consolidated', 'Combined city and county governments'], ['county', 'Counties'], ['municipality', 'Municipios'], ['city', 'Cities, towns and villages'], ['chamber', 'Chambers of commerce']];

export function renderState(state, records, skipped) {
  const name = STATE_NAMES[state] || state;
  const groups = ORDER.map(([kind, title]) => [title, records.filter(r => r.profile.kind === kind)]).filter(g => g[1].length);
  const body = `<p class="crumb"><a href="../directory/index.html">Directory</a></p>
<h1>${esc(name)}</h1>
<p class="lede">${records.length.toLocaleString('en-US')} candidates. This is not a complete roster. Filing city does not establish service area.</p>
<label class="filter" hidden>Filter by name <input type="search" id="filter" autocomplete="off"></label><p id="count" class="note" role="status"></p>
${groups.map(([title, g]) => `<section class="group"><h2>${esc(title)} <span class="note">${g.length.toLocaleString('en-US')}</span></h2><ul class="cols">${g.map(({ profile: p }) => `<li><a href="${p.slug}/index.html">${esc(p.name)}</a>${p.filing_city ? ` <span class="note">${esc(p.filing_city)}</span>` : ''}</li>`).join('')}</ul></section>`).join('\n')}
${skipped.length ? `<section><h2>Areas without their own page</h2>${list(skipped.map(s => `${esc(s.name)}: ${esc(s.reason)}.`))}</section>` : ''}`;
  return layout({ title: name, root: '../', body, script: '<script type="module" src="../assets/filter.js"></script>\n' });
}

export function renderDirectory(states, totals, hasDesk=false) {
  const n = k => (totals[k] || 0).toLocaleString('en-US');
  const body = `<h1>Find a draft WAO</h1>
<p><a href="../coverage/index.html">Explore coverage, conflicts and missing evidence</a></p>
${hasDesk ? '<p><a href="../desk/index.html#discover">Offline pilot: unclaimed profiles and private think tanks</a></p>' : ''}
<p class="lede">${Object.values(totals).reduce((a,b)=>a+b,0).toLocaleString('en-US')} candidates across ${states.length} state and territory indexes. These are proposals, not registered WAOs.</p>
<form id="zip-form" role="search" hidden><label for="zip">Organization name, filing city or ZIP code</label><div class="row"><input id="zip" name="zip" type="search" autocomplete="off" maxlength="100" aria-describedby="hint" required><button type="submit">Find</button></div>
<p id="hint" class="note">Try Hollywood or 90028. Census ZIP areas can cross boundaries and do not establish service areas. Search stays on this site.</p></form>
<div id="zip-result" role="status"></div>
<noscript><p>Search needs JavaScript. Every page can be reached by state below.</p></noscript>
<section><h2>Browse by state</h2><ul class="cols">${states.map(s => `<li><a href="../${s.state.toLowerCase()}/index.html">${esc(STATE_NAMES[s.state] || s.state)}</a> <span class="note">${s.count.toLocaleString('en-US')}</span></li>`).join('')}</ul></section>
<section><h2>What is covered</h2><p>${n('city')} cities, towns and villages, ${n('county')} counties, ${n('consolidated')} combined city and county governments, ${n('municipality')} Puerto Rico municipios and ${n('chamber')} chambers.</p>
<p>Missing or incomplete: townships, New England towns outside the incorporated-place file, ZIPs without 2020 Census areas and chambers outside the IRS screen. Some filings may be inactive or represent trade groups.</p>
<p>Population uses 2020 Census counts, not current estimates. Website matches are leads for review, not proof of authority.</p></section>`;
  return layout({ title: 'Municipal WAO Directory', root: '../', body, script: '<script type="module" src="../assets/directory.js"></script>\n' });
}
