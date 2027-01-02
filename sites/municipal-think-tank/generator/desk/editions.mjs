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
export function editions({places,records},table) {
  if (!Array.isArray(table) || table.length!==2 || table.some(({days,missing},i)=>
    days!==4+i || missing!==1-i)) throw Error('Hold: invalid timing projection');
  const timings=table.map(({days,missing})=>`<details${days===4?' open':''}><summary>${days} qualifying days</summary>
    <p>${missing?'HOLD · '+missing+' qualifying day short.':'Timing threshold only · Not approval. All other checks remain open.'}</p></details>`).join('');
  const out={};
  for (const [key,[id,title,kicker,mark,caption,intro]] of Object.entries(leads)) {
    const rows=records.filter(r=>r.place===key), city=esc(places[key].name);
    const b=key==='burbank', r=b?permit:rows.find(v=>v.id===id);
    const desk='index.html?place='+key;
    const nav=Object.keys(leads).map(k=>`<a href="${k}.html"${k===key?' aria-current="page"':''}>${esc(places[k].name)}</a>`).join('');
    out[key+'.html']=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>${city} | WAO civic think tank</title><link rel="stylesheet" href="editions.css"></head>
<body class="${key}"><a class="skip" href="#story">Skip to story</a>
<header><a class="brand" href="index.html#discover">WAO / Civic</a><nav aria-label="Editions">${nav}</nav></header>
<main id="story"><div class="cover"><div>
<small>${city} · Independent draft</small>
<h1>${title}</h1><p>${intro}</p>
<div class="actions"><a class="primary" href="#evidence">${b?'Compare schedules':'Read the evidence'}</a>
<a href="explore.html?place=${key}">Explore policy data</a>
<a href="${desk}&amp;story=${id}#studio">Draft a response →</a></div></div>
<figure><small>${kicker}</small><strong>${mark}</strong><figcaption>${caption}</figcaption>
<p>${esc(b?'HOLD · The City alone issues permits through Film Burbank.':r.conflict||r.constraint)}</p>
<small>${b?'Synthetic case · Text only':'Text storyboard · No footage'} / ${r.checked}</small></figure></div>
<div class="strip"><span>Unofficial · No City or Chamber endorsement</span><a href="${desk}#help">Pathways demo · Not live help</a></div>
<section id="evidence"><small>01 / Source notes</small><h2>${esc(r.title)}</h2>
<div class="pair"><div><h3>Known</h3><p>${esc(r.fact)}</p><p>${esc(r.qualification)}</p>
${link(r.source,new URL(r.source).hostname+' ↗')}<p>Checked ${r.checked} · External source</p></div>
<div><h3>Still unknown</h3><p>${esc(r.unknown)}</p><p>${esc(r.constraint)}</p>
${b?timings:`<p>Record date: ${r.day}</p>`}</div></div></section>
<section><small>02 / Think tank</small><h2>${esc(key==='la'?'How should the team plan while the two deadline labels conflict?':r.question)}</h2>
<div class="pair"><div><h3>Person or agent · Draft only</h3><p>${esc(r.task)}</p>
<a class="primary" href="${desk}&amp;story=${id}#studio">Start a private draft →</a></div>
<div><h3>Independent checker</h3><p>Compare the source and date with the proposed answer. Flag unsupported claims for a human decision. No agent runs, submits or approves here.</p></div></div></section>
<section><small>03 / Local records</small><h2>${city} desk</h2>
${rows.map(v=>`<details><summary>${v.day} · ${esc(v.title)}${v.cancelled?' · Cancelled':v.forecast?' · Forecast':''}</summary>
<p>${esc(v.fact)} ${esc(v.constraint)}${v.conflict?' '+esc(v.conflict):''}</p><p>Unknown: ${esc(v.unknown)}</p>
<a href="${desk}#${v.id}">Inspect record and review task →</a></details>`).join('')}
<p><a href="${desk}#place">Filter records</a> · <a href="index.html#discover">Find another profile</a></p></section></main>
<footer>Independent WAO study · Unclaimed · No filing, referral or registration. Source links leave this offline copy.</footer></body></html>\n`;
  }
  return out;
}
