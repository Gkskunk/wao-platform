// Node-only preview adapter. Never execute or serve peer markup, scripts or arbitrary paths.
import {lstatSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {digest} from './civic-package.mjs';

export const revision='774e7d22c1e4b956c3a8b9eade88f4b769e68561';
export const tree='df63573395bd77598e3014c8c3a575d23127ed13';
export const manifestHash='0490b95b2e713a86f51cabacee74ab27663bbd3699677bc1756e62909f7ed29f';
export const packageHash='ec3f581ef5909142244ffa1f1d22460e4347ecbf9d4ba95848f78e484c0c46c7';
const regionalPin='ead759fb94f5b3af5398d3520f6ec26996480553a6aaa3909f446e6f28c5d09d';
const editionPins=[
  ['la','Los Angeles','us:place:0644000','la-231594',null],
  ['glendale','Glendale','us:place:0630000','glendale-3874','glendale-budget'],
  ['burbank','Burbank','us:place:0608954','bor-permit-01',null],
  ['hollywood','Hollywood Chamber','us:ca:chamber:hollywood-chamber-of-commerce-ca','hollywood-policy','hollywood-workshop'],
  ['oxnard','Oxnard','us:place:0654652','oxnard-park','oxnard-reservations'],
  ['duluth','Duluth','us:place:2717000','duluth-lakewalk','duluth-project'],
  ['santa-fe','Santa Fe','us:place:3570500','santa-fe-programs','santa-fe-archive']
];
const options={
  la:['Hold scheduling for a verified cutoff','Avoids a wrong deadline, but reduces preparation time.',
    'Prepare both clock scenarios','Keeps work moving without treating either clock as authoritative.'],
  glendale:['Check site walk and license first','Quick screen, but bonding still needs a review.',
    'Reconcile the complete packet with the budget','More context, but no funding match without a project code.'],
  burbank:['Move the fictional shoot to five qualifying days','Meets the timing example only. Other requirements remain.',
    'Hold the four-day plan for clarification','One day short. Assume no filing or permit.'],
  hollywood:['Draft a dated position memo','Fast to review but may omit minority views.',
    'Compare opposing submissions','Broader participation but a slower review. Neither is a public vote.']
};
const limits={
  la:'Use both clock labels. Only the controlling packet and addenda can resolve the cutoff.',
  glendale:'A budget hearing is not a funding match for Field 3. Require a common project code.',
  burbank:'Four qualifying days fall short. Five meets the timing threshold only, not permit approval.',
  hollywood:'A committee meeting and a workshop do not establish an adopted position or a City vote.'
};
function ensure(ok){if(!ok)throw Error('Seven-edition evidence unavailable: pin or shape mismatch');}
function read(path){
  const s=lstatSync(path);
  ensure(s.isFile() && s.size>0 && s.size<=512*1024);
  const b=readFileSync(path);
  const text=b.toString('utf8');
  ensure(Buffer.from(text).equals(b));
  return text;
}
function record(r){
  const url=new URL(r.source);
  ensure(url.protocol==='https:'&&!url.username&&!url.password);
  const {id,title,checked,fact,constraint,unknown,question,task}=r;
  return {id,title,checked,fact,constraint,unknown,question,task,host:url.hostname};
}
export function projectSeven(folder){
  ensure(lstatSync(folder).isDirectory());
  const manifest=read(join(folder,'SHA256SUMS'));
  ensure(digest(manifest)===manifestHash);
  const files=new Map();
  for(const line of manifest.trimEnd().split('\n')){
    const match=/^([a-f0-9]{64})  ([a-z][a-z-]*\.(?:html|css|js|json))$/.exec(line);
    ensure(match&&!files.has(match[2]));
    const body=read(join(folder,match[2]));
    ensure(digest(body)===match[1]);
    files.set(match[2],body);
  }
  ensure(files.size===30 && readdirSync(folder).length===31);
  const snapshot=JSON.parse(files.get('snapshot.js').slice('const snapshot = '.length,-2));
  const regional=JSON.parse(files.get('regional-manifest.json'));
  ensure(regional.status==='present' && regional.release==='HOLD' && !regional.mediaIncluded &&
    regional.sha256===regionalPin && digest(files.get('regional.json'))===regionalPin &&
    JSON.stringify(JSON.parse(files.get('regional.json')))===JSON.stringify(snapshot.regional));
  const rows=[...snapshot.records,snapshot.permit,...snapshot.regional.records];
  const cards=editionPins.map(([key,name,id,lead,other])=>{
    const area=snapshot.regional.places[key];
    if(area) ensure(area.name===name && id==='us:place:'+area.code && regional.profiles.includes(key));
    else {
      const org=snapshot.catalog.filter(x=>x.key===key);
      ensure(org.length===1 && org[0].id===id && org[0].name===name && !org[0].held && org[0].status==='unclaimed');
    }
    const get=ref=>{
      const hits=rows.filter(r=>r.id===ref);
      ensure(hits.length===1 && hits[0].place===key && hits[0].checked===(area?'2027-01-02':'2027-01-01'));
      return hits[0];
    };
    const a=get(lead),b=other?get(other):null,html=files.get(key+'.html');
    ensure(html.includes('data-place="'+key+'" data-record="'+lead+'"') && html.includes(a.source));
    const title=html.match(/<h1>([^<]+)<\/h1><p>([^<]+)<\/p>/);
    const frame=html.match(/<figure><small>([^<]+)<\/small><strong>([^<]+)<\/strong><figcaption>([^<]+)<\/figcaption>/);
    ensure(title && frame);
    return {key,name,id,headline:title[1],intro:title[2],frame:frame.slice(1),
      a:record(a),b:b?record(b):null,contrast:a.conflict||a.qualification,
      question:key==='la'?'How should the team plan while the two deadline labels conflict?':a.question,
      hold:area?.hold||limits[key],options:area?.options||options[key],check:area?.check||a.task};
  });
  const packet=JSON.stringify({format:'wao.civic-seven.v1',revision,tree,manifestHash,cards,style:files.get('editions.css')})+'\n';
  ensure(!/https?:|@import|url\s*\(|<script|<iframe|<video/i.test(packet));
  return packet;
}
export function validateSeven(packet){
  ensure(typeof packet==='string' && digest(packet)===packageHash);
  const data=JSON.parse(packet);
  ensure(data.format==='wao.civic-seven.v1' && data.revision===revision && data.tree===tree &&
    data.manifestHash===manifestHash && data.cards.length===editionPins.length);
  data.cards.forEach((c,i)=>{
    const [key,name,id,a,b]=editionPins[i];
    ensure(c.key===key && c.name===name && c.id===id && c.a.id===a && (c.b?.id??null)===b &&
      c.options.length===4 && c.check && c.hold);
  });
  return data;
}
export function loadSeven(path){
  try{
    ensure(lstatSync(join(path,'..')).isDirectory());
    return validateSeven(read(path));
  }catch{return null;}
}
export const routes=Object.freeze([...editionPins.map(([key])=>key+'.html'),'editions.css']);
