import {layout,STATE_NAMES,KIND_LABEL,esc} from './template.mjs';
export function coveragePage({totals:t,byState,exceptions,aliases},receipt) {
  const format = n=>n.toLocaleString('en-US');
  const options = o=>Object.entries(o).map(([key,label])=>`<option value="${key}">${esc(label)}</option>`).join('');
  const states=Object.keys(byState).map(s=>[s,STATE_NAMES[s]]).sort((a,b)=>a[1].localeCompare(b[1],'en'));
  const sources={counties:'County geography',places:'Place geography',irs:'IRS chamber screen',census:'2020 Census population',registry:'.gov reference',websiteReview:'Website review'};
  const body=`<p class="crumb"><a href="../directory/index.html">Directory and ZIP search</a> / Coverage</p>
<h1>Municipal and chamber coverage</h1>
<p class="lede">${format(t.candidates)} candidates across ${states.length} indexes. All are unclaimed. No organization is verified as a participant or represented by this directory.</p>
<p>Source snapshot: ${esc(receipt.retrieved)}. An IRS filing is a lead, not proof of current activity or territory. A reviewed website verifies neither a chamber nor its authority.</p>
<p><a href="#states">State totals</a> · <a href="#gaps">Geographic gaps</a> · <a href="receipt.json">Source receipt (JSON)</a> · <a href="roster.json">Roster and counts (JSON)</a></p>
<section class="evidence" id="finder" hidden><h2>Find and compare candidates</h2>
<div class="controls"><label>Name, filing city or ID<input id="term" type="search" autocomplete="off" maxlength="120"></label>
<label>State or territory<select id="region"><option value="">All areas</option>${options(Object.fromEntries(states))}</select></label>
<label>Entity type<select id="kind"><option value="">All types</option>${options(KIND_LABEL)}</select></label>
<label>Evidence source<select id="source"><option value="">Any source</option>${options(sources)}</select></label>
<label>Review need<select id="gap"><option value="">All candidates</option>${options({conflict:'Any conflict',shared:'Shared domain',same:'Same name',none:'No website evidence',population:'Missing Census count',filing:'Unmatched filing city',topics:'No topic links'})}</select></label>
<button type="button" id="clear">Reset filters</button></div>
<p id="matches" role="status" aria-atomic="true">Reading the local roster…</p>
<ul class="results" id="results"></ul><div class="row"><button id="prev" disabled>Previous</button><button id="next" disabled>Next</button></div>
<div id="review" hidden><h3 tabindex="-1" id="subject">Review</h3>
<p>Opt in to prepare a local review request. No sign-in, identity data or submission on this page. A signed-in WAO human must separately confirm the exact request. Independent evidence of authority and manual approval are still required.</p>
<label><input id="consent" type="checkbox"> I choose to prepare this request only.</label>
<button id="prepare" disabled>Prepare local draft</button>
<p role="status" id="decision"></p><pre id="intent"></pre></div></section>
<noscript>Use the linked state lists below without JavaScript.</noscript>
<section id="states"><h2>State and territory totals</h2>
<p>${format(t.conflicts)} candidates need conflict review. ${format(t.missingWebsite)} lack website evidence. ${format(t.missingPopulation)} government candidates lack a Census count. ${format(t.unmatchedFilingCity)} chamber filings have no unique place match.</p>
<div class="scroll" role="region" aria-label="Coverage table" tabindex="0"><table><caption>Overlapping sources, not additive totals. Conflicts count affected candidates.</caption>
<thead><tr><th scope="col">Area</th><th scope="col">Candidates</th><th scope="col">IRS</th><th scope="col">Census count</th><th scope="col">.gov references</th><th scope="col">Reviewed sites</th><th scope="col">Conflicts</th></tr></thead>
<tbody>${states.map(([s,name])=>{const x=byState[s];return `<tr><th scope="row"><a href="../${s.toLowerCase()}/index.html">${name}</a></th>${[x.candidates,x.sources.irs,x.sources.census,x.sources.registry,x.sources.websiteReview,x.conflicts].map(v=>'<td>'+format(v||0)+'</td>').join('')}</tr>`}).join('')}</tbody></table></div></section>
<section id="gaps"><h2>Geographic gaps</h2>
<p>${aliases} county records point to a shared government page. ${exceptions.length-aliases} other records have no separate page. Township and New England town coverage is incomplete. ZIP areas are not legal boundaries. There is no national completeness estimate.</p>
<details><summary>Inspect exceptions and aliases</summary><ul>${exceptions.map(e=>`<li>${esc(e.name)}, ${e.state} (${e.id}): ${esc(e.reason)}${e.alias?' → '+e.alias:''}</li>`).join('')}</ul></details></section>`;
  return layout({title:'Coverage and evidence',root:'../',body,script:'<script type="module" src="../assets/coverage.js"></script>'});
}
