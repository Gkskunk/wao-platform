import {esc,link} from '../template.mjs';

export const permit={
  id:'bor-permit-01', place:'burbank', kind:'Policy', title:'Film Burbank · Step 2 timing exercise',
  day:'2027-01-01', checked:'2027-01-01', time:null, zone:'unconfirmed', eligibility:'unknown',
  source:'https://www.burbankca.gov/web/police-department/permit-process-guidelines',
  fact:'Step 2 calls for five business days for extraordinary circumstances and three for other requests. Count Monday through Thursday, not Friday office hours.',
  qualification:'Synthetic commercial shoot. The date is the guide review date, not a filing or shoot date.',
  constraint:'The City controls permits through Film Burbank. A timing check is not approval.',
  unknown:'Holiday treatment, City interpretation, forms, insurance and endorsement, location agreement and fees.',
  question:'Should a producer move the shoot or request clarification before planning around a short lead time?',
  task:'Recheck Step 2 against the FAQ. Verify holidays, forms, coverage, location agreement and fees separately.'
};
const leads={
  la:['la-231594','One bid. Two clocks.','RAMP 231594','17:00','GMT+00:00  /  Pacific','Which deadline should a housing contractor rely on when two parts of the notice disagree?'],
  glendale:['glendale-3874','What will it take to bid on Field 3?','Sports complex','3874','Specification  /  Artificial turf','The index names the work. A contractor still needs the packet to check the license, site walk and bond.'],
  burbank:[permit.id,'Is four business days enough?','Film permit rehearsal','4 / 5','Qualifying business days','A fictional commercial shoot involves extraordinary circumstances. Compare two schedules before anyone files.'],
  hollywood:['hollywood-policy','A meeting is not a mandate.','Legislative Action Committee','23 Apr','2026  /  Committee listing','What would show that a discussion became a Chamber position? A separate public record would be needed to show City action.']
};
function regionalNotes(p,rows,key) {
  const [,second]=rows;
  const challenges={
    oxnard:['Does the pavilion rule apply to every picnic table?','No. The exception names pavilions. A table listing alone cannot identify a reservable space.'],
    duluth:['Does the winter update establish an uninterrupted paved route?','No. It names a temporary reopening and gravel patches on a specific stretch.'],
    'santa-fe':['Does the ceramics calendar verify beginner wheel access for youth?','No. The issue is historical, for a different audience, and does not establish a teaching method.']
  };
  const [question,answer]=challenges[key];
  return `<div class="crosscheck"><small>Second source / compare before relying</small>
<h3>${esc(second.title)}</h3><p>${esc(second.fact)} ${esc(second.qualification)}</p>
<p>Unknown: ${esc(second.unknown)}</p>
${link(second.source,'Read the second source ↗')} · Checked ${second.checked}
<p><strong>HOLD</strong> · ${esc(p.hold)}</p>
<details class="challenge"><summary>${esc(question)}</summary><p>${esc(answer)}</p>
<p>Independent check required: ${esc(p.check)}</p></details>
<a href="explore.html?place=${key}#compare">Compare the records →</a></div>
<ol class="chronology">
${[...rows.map(r=>[r.day,r.dateKind,r.title]),['2027-01-01','Film evidence date','Original brief · not a current service report']]
  .sort((a,b)=>a[0].localeCompare(b[0])).map(([day,kind,label])=>`<li><time>${day}</time><br>${esc(kind)}<br>${esc(label)}</li>`).join('')}
</ol>`;
}
export function editions(data,table,sourceRoot,regional,regionalRoot) {
  if (!Array.isArray(table) || table.length!==2 || table.some(({days,missing},i)=>
    days!==4+i || missing!==1-i)) throw Error('Hold: invalid timing projection');
  const timings=table.map(({days,missing})=>`<details${days===4?' open':''}><summary>${days} qualifying days</summary>
    <p>${missing?'HOLD · '+missing+' qualifying day short.':'Timing threshold only · Not approval. All other checks remain open.'}</p></details>`).join('');
  const out={};
  const more={oxnard:'Oxnard',duluth:'Duluth','santa-fe':'Santa Fe'};
  if(!regional) for(const [key,name] of Object.entries(more)){
    out[key+'.html']=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${name} | Evidence unavailable</title><link rel="stylesheet" href="editions.css"></head><body><main><section><small>${name} / Unofficial</small><h1>Evidence unavailable</h1><p>HOLD · 2027-01-02 evidence pack missing. This build has no regional evidence. Film review and proposals are unavailable. No live lookup was attempted.</p><a href="index.html">Return to the civic desk</a></section></main></body></html>`;
  }
  const all={...leads,...Object.fromEntries(Object.entries(regional?.places||{}).map(([k,p])=>[k,p.lead]))};
  for (const [key,[id,title,kicker,mark,caption,intro]] of Object.entries(all)) {
    const region=regional?.places[key];
    const {records,places}=region?regional:data;
    const rows=records.filter(r=>r.place===key), city=esc(places[key].name);
    const b=key==='burbank', r=b?permit:rows.find(v=>v.id===id);
    const desk='index.html?place='+key;
    const nav=Object.keys(all).map(k=>`<a href="${k}.html"${k===key?' aria-current="page"':''}>${esc(data.places[k]?.name||more[k])}</a>`).join('');
    const draft=region?desk+'&amp;evidence='+id+'&amp;against='+rows[1].id+'#studio':desk+'&amp;story='+id+'#studio';
    out[key+'.html']=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; script-src 'self'; media-src blob:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>${city} | WAO civic think tank</title><link rel="stylesheet" href="editions.css">
<link rel="stylesheet" href="film-review.css">
<script defer src="snapshot.js"></script><script defer src="film-contract.js"></script><script defer src="film-review.js"></script></head>
<body class="${key}"><a class="skip" href="#story">Skip to story</a>
<header><a class="brand" href="index.html#discover">WAO / Civic</a><nav aria-label="Editions">${nav}</nav></header>
<main id="story"><div class="cover"><div>
<small>${city}${region?', '+region.state:''} · Independent draft</small>
<h1>${title}</h1><p>${intro}</p>
<div class="actions"><a class="primary" href="#evidence">${b?'Compare schedules':'Read the evidence'}</a>
<a href="explore.html?place=${key}">Explore policy data</a>
<a href="#film">Local film review</a>
<a href="${draft}">Draft a response →</a></div></div>
<figure><small>${kicker}</small><strong>${mark}</strong><figcaption>${caption}</figcaption>
<p>${esc(b?'HOLD · The City alone issues permits through Film Burbank.':r.conflict||r.constraint)}</p>
<small>${b?'Synthetic case · Text only':region?'Dated evidence · Local film optional':'Text storyboard · No footage'} / ${r.checked}</small></figure></div>
<div class="strip"><span>Unofficial · No City or Chamber endorsement</span><a href="${desk}#help">Pathways demo · Not live help</a></div>
<section id="evidence"><small>01 / Source notes</small><h2>${esc(r.title)}</h2>
<div class="pair"><div><h3>Known</h3><p>${esc(r.fact)}</p><p>${esc(r.qualification)}</p>
${link(r.source,new URL(r.source).hostname+' ↗')}<p>Checked ${r.checked} · External source</p></div>
<div><h3>Still unknown</h3><p>${esc(r.unknown)}</p><p>${esc(r.constraint)}</p>
${b?timings:`<p>${esc(r.dateKind||'Record date')}: ${r.day}</p>`}</div></div>
${region?regionalNotes(region,rows,key):''}</section>
<section id="film" data-place="${key}" data-record="${id}" data-root="${region?regionalRoot:sourceRoot}">
<small>Private screening / ${city} · HOLD</small><h2>Film Review Desk</h2>
${region?`<p>Local film optional · 30 s full cut or 10 s teaser. These text cues summarize the January 1 brief. Read the January 2 source comparison above before drawing conclusions.</p>
<details id="cut-text"><summary>Read the five beats without a film</summary><ol>${region.beats.map((cue,i)=>`<li>${6*i}–${6*i+6} s${i<2?' · Teaser '+5*i+'–'+(5*i+5)+' s':''}: ${esc(cue)}</li>`).join('')}</ol></details>`:''}
<p>Illustrative geography · Unofficial · Fictional scenario. Images cannot establish a location, authorization or a civic fact.</p>
<p>${b?'Text-only City-facing edition. Any selected cut is private review material, never a City promotion. ':'No film is bundled. '}Read the <a href="#evidence">source notes</a> instead, or inspect a local cut and its matching review JSON.</p>
<noscript>Local verification needs JavaScript. The complete text edition remains available.</noscript>
<div id="review-tools" hidden>
<details><summary>First time? Prepare a local cut and review JSON</summary>
<ol>
<li>Use only footage you are authorized to edit and screen privately. Keep the originals and rights evidence outside the repository. No footage or rights are supplied here.</li>
<li>Choose a <strong>10-second preview</strong> with two 5-second shots (question, dated evidence), or a <strong>30-second hero</strong> with five 6-second shots (question, evidence, limit, practical check, invitation). Use at least two authorized source IDs. Label illustrative geography and unofficial, fictional scenarios throughout.</li>
<li>Export silent H.264 MP4, 1920 × 1080, 24 fps, YUV420p, no audio track. Match the shot boundaries in <code>cut.vtt</code> and <code>cut.edl.csv</code> alongside <code>cut.mp4</code>.</li>
<li>In a fresh private folder, run the separate #57 technical verifier for preview or hero. Give its successful HOLD receipt to <code>scripts/civic-film-sidecar.mjs</code> with edition key <code>${key}</code>. Use the documented-rights flag only with actual local viewing permission. See <code>FILM-REVIEW-012.md</code> in the municipal project for commands and examples.</li>
<li>Select the MP4 and generated <code>review.json</code> below, not the VTT, edit list or technical receipt. Verify, inspect the cues against the source and report any mismatch. Release stays HOLD. Nothing is published.</li>
</ol>
<p>Review freshness lasts seven UTC days from the source check, not a live status. The declared rights and captions still need human checks. No upload, account or saved session. Export only if you want a local file.</p></details>
<div class="pair files"><label>01 / Local film · MP4 up to 128 MiB<input type="file" id="cut" accept=".mp4,video/mp4"></label>
<label>02 / Matching review manifest · JSON up to 16 KiB<input type="file" id="side" accept=".json,application/json"></label></div>
<div class="actions"><button id="verify-cut" disabled>Verify selected files</button><button id="clear-cut">Clear files</button></div>
<p id="cut-status" role="status">HOLD · Choose both files. Nothing plays automatically.</p>
<div id="screen"></div>
<div id="decision-cut" hidden>
<label><input type="checkbox" id="attest-cut"> I inspected this exact cut, captions, source limits and local viewing rights. This is not publication approval.</label>
<div class="actions"><button id="record-cut" disabled>Record local review</button><button id="export-cut" disabled>Export untrusted JSON</button></div></div>
</div>
<p><strong>Next check:</strong> ${esc(r.task)} <a href="${draft}">Open the private exercise →</a></p>
</section>
<section><small>02 / Think tank</small><h2>${esc(key==='la'?'How should the team plan while the two deadline labels conflict?':r.question)}</h2>
<div class="pair"><div><h3>Person or agent · Draft only</h3><p>${esc(r.task)}</p>
${region?`<p>Simulation A · ${esc(region.options[0])}</p><p>Simulation B · ${esc(region.options[2])}</p>`:''}
<a class="primary" href="${draft}">Start a private draft →</a></div>
<div><h3>Independent checker</h3><p>${region?esc(region.check):'Compare the source and date with the proposed answer. Flag unsupported claims for a human decision.'} No agent runs, submits or approves here.</p></div></div></section>
<section><small>03 / Local records</small><h2>${city} desk</h2>
${rows.map(v=>`<details><summary>${v.day} · ${esc(v.title)}${v.cancelled?' · Cancelled':v.forecast?' · Forecast':''}</summary>
<p>${esc(v.fact)} ${esc(v.constraint)}${v.conflict?' '+esc(v.conflict):''}</p><p>Unknown: ${esc(v.unknown)}</p>
<a href="${desk}#${v.id}">Inspect record and review task →</a></details>`).join('')}
<p><a href="${desk}#place">Filter records</a> · <a href="index.html#discover">Find another profile</a></p></section></main>
<footer>Independent WAO study · Unclaimed · No filing, referral or registration. Source links leave this offline copy.</footer></body></html>\n`;
  }
  return out;
}
