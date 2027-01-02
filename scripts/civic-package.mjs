import {createHash} from 'node:crypto';
import {readFileSync,lstatSync,readdirSync} from 'node:fs';
import {join} from 'node:path';

export const revision='2fd030809c329750b88c1f17f5f17d5d8d66bef3';
export const tree='ab27aeeefbbd81b23f4c65f4512b3cd2281c337f';
export const manifestHash='19939eb434ca92cb33de476579a64c1fa1c0037bdba3ea2b76a6cb67a1d3036e';
export const packageHash='37140e37922a31e6aece8bd1f6ba6e3d486c5052151e911e28fc60913037f272';
export const digest=data=>createHash('sha256').update(data).digest('hex');
const pilots=[
  ['la','us:place:0644000','la-231594','housing.lacity.gov','Treat the two clocks as equivalent','Preserve both labels and hold the cutoff'],
  ['glendale','us:place:0630000','glendale-3874','www.glendaleca.gov','Verify the walk and license in the packet','Assume the index establishes eligibility'],
  ['burbank','us:place:0608954','bor-permit-01','www.burbankca.gov','Treat five days as a permit','Separate the timing threshold from approval'],
  ['hollywood','us:ca:chamber:hollywood-chamber-of-commerce-ca','hollywood-policy','business.hollywoodchamber.net','Request a dated position statement','Report a vote from the event listing']
];
const retained=['snapshot.js','editions.css',...pilots.map(([key])=>key+'.html')];
function requirePin(ok){if(!ok)throw Error('Civic evidence unavailable: pin or input mismatch');}
function read(path){
  const stat=lstatSync(path);
  requirePin(stat.isFile() && stat.size<=512*1024);
  return readFileSync(path,'utf8');
}
function entries(manifest){
  // Never walk filenames supplied by an unverified manifest.
  requirePin(typeof manifest==='string' && digest(manifest)===manifestHash);
  const lines=manifest.trimEnd().split('\n');
  requirePin(lines.length===22);
  return new Map(lines.map(line=>{
    const m=/^([a-f0-9]{64})  ([a-z]+\.(?:html|css|js|json))$/.exec(line);
    requirePin(m);
    return [m[2],m[1]];
  }));
}
export function assemble(folder){
  requirePin(lstatSync(folder).isDirectory());
  const manifest=read(join(folder,'SHA256SUMS'));
  const pins=entries(manifest);
  requirePin(readdirSync(folder).length===pins.size+1);
  const files={};
  for(const [file,hash] of pins){
    const bytes=read(join(folder,file));
    requirePin(digest(bytes)===hash);
    if(retained.includes(file)) files[file]=bytes;
  }
  const packet=JSON.stringify({revision,tree,manifest,files})+'\n';
  validate(packet);
  return packet;
}
export function validate(packet){
  requirePin(digest(packet)===packageHash);
  const {revision:source,tree:root,manifest,files}=JSON.parse(packet);
  requirePin(source===revision && root===tree && packet===JSON.stringify({revision,tree,manifest,files})+'\n');
  const pins=entries(manifest);
  requirePin(Object.keys(files).length===retained.length);
  for(const name of retained) requirePin(typeof files[name]==='string' && digest(files[name])===pins.get(name));
  // Treat snapshot.js as inert JSON. No eval, imports, peer scripts or external requests.
  const snapshot=JSON.parse(files['snapshot.js'].slice('const snapshot = '.length,-2));
  requirePin(snapshot.catalog.length===4);
  const pages=new Map([['editions.css',files['editions.css']]]);
  for(const pilot of pilots){
    const [key,id,story,host]=pilot;
    const org=snapshot.catalog.find(item=>item.key===key);
    const matches=[...snapshot.records,snapshot.permit].filter(r=>r.place===key && r.id===story);
    requirePin(org?.id===id && org.held===false && matches.length===1);
    const record=matches[0], url=new URL(record.source);
    requirePin(url.origin==='https://'+host && !url.username && !url.password && record.checked==='2027-01-01');
    pages.set(key+'.html',edition(files[key+'.html'],pilot,record));
  }
  return pages;
}

// Transform only byte-pinned #71 editions, not arbitrary HTML. Preserve the
// cover, dates, source notes, limitations and actual contribution task.
function edition(html,[key,id,story,host,first,second],record){
  const cut=html.indexOf('<section><small>03 / Local records');
  requirePin(cut>0 && html.includes('href="'+record.source+'"') && html.includes(record.task));
  const back='<a href="/#/practice/civic">Return to onboarding demo</a>';
  const page=html.slice(0,cut)
    .replace('href="index.html#discover">WAO / Civic','href="/#/">WAO / Home')
    .replace(/<a href="explore\.html[^"]+">.*?<\/a>\n<a href="index\.html[^"]+">.*?<\/a>/,'<a href="#task">Try the evidence task</a>')
    .replace(/<a href="index\.html[^"]+#help">.*?<\/a>/,back)
    .replace(/<a href="https:[^"]+"[^>]*>.*?<\/a>/,'<p>Source reference (offline) · <code>'+record.source+'</code></p>')
    .replace('External source','Pinned snapshot, not a live check')
    .replace('<section><small>02 / Think tank','<section id="task"><small>02 / Contribution · '+record.checked)
    .replace(/<a class="primary" href="index\.html[^"]+">.*?<\/a>/,'<a href="#review">Review a finding</a>');
  const choices=[first,second].map((label,i)=>{
    const sound=i===(key==='la'||key==='burbank'?1:0);
    return '<details name="finding"><summary>'+label+'</summary><p>'+
      (sound?'Supported next step. '+record.task:'Hold. The source does not establish this. '+record.unknown)+'</p></details>';
  });
  const out=page+'<section id="review"><small>03 / Local exercise · no submission</small><h2>Which finding can you defend?</h2>'+
    choices.join('')+'<p>Open a finding to check it against the snapshot. No answer is stored.</p>'+back+
    '</section></main><footer>Independent, unclaimed pilot · '+id+' · '+story+' · Source revision '+revision+
    ' · Four examples only. No affiliation or current verification.</footer></body></html>';
  const allowed=new Set(['editions.css','#story','#evidence','#task','#review','/#/','/#/practice/civic',...pilots.map(([k])=>k+'.html')]);
  for(const [,link] of out.matchAll(/href="([^"]*)"/g)) requirePin(allowed.has(link));
  requirePin(!/<(?:script|iframe|form|object|embed|base)\b|\ssrc=/i.test(out));
  return out;
}

export function loadCivic(path){
  try { return validate(read(path)); } catch { return null; }
}
export function civicAsset(raw,pages){
  const match=/^\/__civic\/([a-z]+\.(?:html|css))$/.exec(raw);
  if(!match || !retained.includes(match[1]))return new Response('Unknown pilot',{status:404});
  if(!pages)return new Response('<!doctype html><html lang="en"><title>Civic preview unavailable</title><h1>Civic evidence unavailable</h1><a href="/#/practice/civic">Return to onboarding demo</a></html>',
    {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
  return new Response(pages.get(match[1]),{headers:{'Content-Type':match[1].endsWith('.css')?'text/css':'text/html; charset=utf-8',
    'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'none'; style-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"}});
}
