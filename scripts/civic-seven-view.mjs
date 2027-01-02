import {routes,revision} from './civic-seven.mjs';

const prefix='/__civic/005/';
const back='<a href="/#/practice/civic">Return to onboarding demo</a>';
const home='<a href="/#/">Back to the world</a>';
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const style=`
.folio small{display:block}
.folio .cases{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr));gap:1rem}
.folio article,.folio fieldset{min-width:0;padding:clamp(1rem,3vw,2rem);border:1px solid #ffffff66;margin:0}
.folio article{background:var(--tone)}
.folio h3,.folio legend{color:var(--light);font-weight:700}
.folio label{display:flex;gap:.75rem;align-items:flex-start;cursor:pointer;padding:.9rem .5rem;min-height:44px}
.folio input{accent-color:var(--light);width:1.25rem;height:1.25rem;flex-shrink:0}
.folio label:has(:checked){background:var(--tone);outline:2px solid var(--light)}
.folio .proposal{display:none;margin-top:1rem}
.folio fieldset:has(#a:checked)~.a,.folio fieldset:has(#b:checked)~.b{display:block}
.folio summary{min-height:44px}
.folio strong{color:var(--light)}
.folio section{padding-block:clamp(2rem,4vw,4rem)}
.folio time,.folio code{font-size:.93rem}
.folio .jump{display:flex;flex-wrap:wrap;gap:.5rem 1.5rem}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;
function source(r,label){
  return `<article><small>${label} / ${escape(r.id)}</small><h3>${escape(r.title)}</h3>
    <p>${escape(r.fact)}</p><p><strong>Limit:</strong> ${escape(r.constraint)}</p>
    <p><strong>Still unknown:</strong> ${escape(r.unknown)}</p>
    <code>${escape(r.host)}</code> · Checked <time>${r.checked}</time></article>`;
}
function edition(card,cards){
  const {name,key,id,headline,intro,frame,a,b,contrast,question,hold,options,check}=card;
  const nav=cards.map(c=>`<a href="${c.key}.html"${c.key===key?' aria-current="page"':''}>${escape(c.name)}</a>`).join('');
  const choices=['a','b'].map((letter,i)=>`<label><input type="radio" id="${letter}" name="plan" autocomplete="off">
    <span><strong>Option ${i+1}</strong> · ${escape(options[i*2])}<br>${escape(options[i*2+1])}</span></label>`).join('');
  const proposals=['a','b'].map((letter,i)=>`<article class="proposal ${letter}">
    <h3>Private proposal · ${escape(name)}</h3><p>${escape(options[i*2])}</p>
    <p><strong>Tradeoff:</strong> ${escape(options[i*2+1])}</p>
    <p><strong>Evidence:</strong> ${a.id}${b?' + '+b.id:''} · ${a.checked}</p>
    <p><strong>Independent check pending:</strong> ${escape(check)}</p>
    <p>HOLD · Human decision pending. Nothing submitted.</p></article>`).join('');
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow">
  <title>${escape(name)} | Wise Autonomous Organization (WAO) civic practice</title><link rel="stylesheet" href="editions.css"></head>
  <body class="folio ${key}"><a class="skip" href="#story">Skip to story</a>
  <header>${home}<nav aria-label="Editions">${nav}</nav></header>
  <main id="story"><div class="cover"><div><small>${escape(name)} / Guest edition</small>
  <h1>${escape(headline)}</h1><p>${escape(intro)}</p>
  <div class="actions"><a class="primary" href="#evidence">Read the evidence</a><a href="#proposal">Draft a proposal</a></div></div>
  <figure><small>${escape(frame[0])}</small><strong>${escape(frame[1])}</strong>
  <figcaption>${escape(frame[2])}</figcaption><p>${escape(hold)}</p>
  <small>Text storyboard · ${a.checked} · Not live</small></figure></div>
  <div class="strip"><span>Independent study · No affiliation, claim or endorsement</span>${back}</div>
  <section id="evidence" tabindex="-1"><small>01 / Dated evidence</small><h2>What does the record establish?</h2>
  <div class="cases">${source(a,'A')}${b?source(b,'B'):`<article><small>Second reading / Same record</small>
  <h3>${key==='la'?'Two clock labels':'Four days versus five'}</h3><p>${escape(contrast)}</p>
  <p>${escape(hold)}</p><p>Not an independent source.</p></article>`}</div>
  <a href="#compare">Compare the evidence</a></section>
  <section id="compare" tabindex="-1"><small>02 / Compare</small><h2>${escape(question)}</h2>
  <details><summary>Check what is still on hold</summary><p>${escape(hold)}</p><p>${escape(a.task)}</p>
  ${b?'<p>'+escape(b.task)+'</p>':''}</details><a href="#proposal">Choose a proposal</a></section>
  <section id="proposal" tabindex="-1"><small>03 / Private rehearsal</small><h2>What would you propose?</h2>
  <p>Compare the costs of each approach. This is a local exercise, not a vote, agent instruction or application.</p>
  <fieldset><legend>Choose one approach</legend>${choices}
  <label><input type="radio" name="plan" id="clear" autocomplete="off" checked>Leave undecided</label></fieldset>
  ${proposals}<p><strong>Reviewer’s question:</strong> ${escape(check)}</p>
  <div class="jump">${back}${home}</div></section></main>
  <footer>Unclaimed · ${id} · ${a.id} · Source revision ${revision} · No activity or reputation recorded.</footer></body></html>`;
  const allowed=new Set([...routes,'#story','#evidence','#compare','#proposal','/#/','/#/practice/civic']);
  if(/<(?:script|form|iframe|embed|object|base|video|audio|img)\b|\ssrc=|https?:/i.test(html) ||
    [...html.matchAll(/href="([^"]*)"/g)].some(([,link])=>!allowed.has(link)))throw Error('Unexpected civic output');
  return html;
}
export function sevenAsset(raw,packet){
  const file=raw.slice(prefix.length);
  if(!raw.startsWith(prefix)||!routes.includes(file))return new Response('Unknown edition',{status:404});
  const css=file==='editions.css';
  const headers={'Content-Type':css?'text/css; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'none'; style-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"};
  if(!packet)return new Response(css?'':'<!doctype html><html lang="en"><title>Unavailable</title><main><h1>Civic evidence unavailable</h1>'+back+'</main></html>',{status:503,headers});
  const body=css?packet.style+style:edition(packet.cards.find(c=>c.key+'.html'===file),packet.cards);
  return new Response(body,{headers});
}
