// Shared by the static generator, local sidecar adapter and browser. No I/O.
globalThis.FilmContract=(()=>{
  const bindings={
    la:['la-231594','lahd-calendar','https://housing.lacity.gov/event-type-7/january'],
    glendale:['glendale-3874','glendale-purchasing','https://www.glendaleca.gov/government/departments/finance/purchasing/rfp-rfq-bid-page'],
    burbank:['bor-permit-01','burbank-guide','https://www.burbankca.gov/web/police-department/permit-process-guidelines'],
    hollywood:['hollywood-policy','chamber-calendar','https://business.hollywoodchamber.net/events/details/legislative-action-committee-meeting-7679']
  };
  const regionalBindings={
    oxnard:['oxnard-park','oxnard-amenities','https://www.oxnard.gov/locations/parks/beach-park'],
    duluth:['duluth-lakewalk','duluth-route','https://duluthmn.gov/parks/parks-trails/parks-listing/lakewalk/'],
    'santa-fe':['santa-fe-programs','santa-fe-recreation','https://santafenm.gov/community-services/recreation/recreation-programs-and-leagues']
  };
  const profiles={preview:[2,5],hero:[5,6]};
  const labels=['Illustrative geography','Unofficial','Fictional scenario'];
  const limit=128*1024*1024,sideLimit=16384;
  function check(ok,reason){if(!ok) throw Error(reason);}
  function hex(x){return typeof x==='string' && /^[a-f0-9]{64}$/.test(x);}
  async function hash(bytes) {
    const data=typeof bytes==='string'?new TextEncoder().encode(bytes):bytes;
    const digest=await crypto.subtle.digest('SHA-256',data);
    return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  }
  function sourceBytes({places,records,permit,regional},key) {
    if(Object.hasOwn(regionalBindings,key)){
      check(regional?.version==='wao.civic-regions.v1','Regional evidence unavailable');
      return JSON.stringify({regional,regionalBindings});
    }
    return JSON.stringify({places,records,permit,bindings});
  }
  function select(data,key) {
    const region=Object.hasOwn(regionalBindings,key);
    const registry=region?regionalBindings:bindings;
    check(typeof key==='string' && Object.hasOwn(registry,key),'Unknown edition');
    const [id,source,url]=registry[key];
    const matches=(region?data.regional?.records||[]:[...data.records,data.permit]).filter(r=>r.id===id);
    const [record]=matches;
    check(matches.length===1 && record.place===key && record.source===url,'Unknown source binding');
    return {record,source};
  }
  function fresh(day,now=Date.now()) {
    const start=Date.parse(day+'T00:00:00Z');
    return Number.isFinite(start) && new Date(start).toISOString().slice(0,10)===day &&
      Number.isSafeInteger(now) && now>=start && now<start+7*86400000;
  }
  function encode(value){return JSON.stringify(value,null,2)+'\n';}
  async function manifest(data,key,profile,sha256,rights) {
    check(hex(sha256) && typeof profile==='string' && Object.hasOwn(profiles,profile),'Invalid profile or digest');
    check(['unknown','documented-local-review'].includes(rights),'Unsupported rights');
    const {record:r,source}=select(data,key);
    const [count,span]=profiles[profile];
    const cues=[['Question',key==='la'?'Which clock controls RAMP 231594?':r.question],
      ['Evidence',r.checked+' · '+r.fact],['Limit',r.conflict||r.constraint],
      ['Check',r.task],['Contribute','Draft a private note for an unofficial proposed Wise Autonomous Organization.']];
    const body={schema:'wao.film-review.v1',place:key,record:r.id,source,checked:r.checked,
      sourceSnapshot:await hash(sourceBytes(data,key)),profile,sha256,rights,labels:[...labels],release:'HOLD',
      timeline:cues.slice(0,count).map(([beat,caption],i)=>({start:i*span,end:(i+1)*span,beat,
        caption:data.regional?.places[key]?.beats[i]||caption,source}))};
    return {...body,binding:await hash(encode(body))};
  }
  async function verify(data,key,root,bytes,sideBytes) {
    check(bytes instanceof ArrayBuffer && bytes.byteLength>0 && bytes.byteLength<=limit,'Film size outside limit');
    check(sideBytes instanceof ArrayBuffer && sideBytes.byteLength>0 && sideBytes.byteLength<=sideLimit,'Sidecar size outside limit');
    const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(sideBytes);
    const m=JSON.parse(raw);
    check(m && m.place===key && m.sourceSnapshot===root && hex(root),'Wrong edition or stale source snapshot');
    const expected=await manifest(data,key,m.profile,m.sha256,m.rights);
    // Exact canonical bytes reject duplicate keys, alternate encodings, extra fields and edited cues.
    check(raw===encode(expected),'Sidecar changed or source outdated');
    check(await hash(bytes)===expected.sha256,'Film bytes do not match');
    return Object.freeze({...expected,sidecarSha256:await hash(sideBytes)});
  }
  function playable(m,now=Date.now()){
    return m.rights==='documented-local-review' && fresh(m.checked,now);
  }
  function receipt(m,reviewed,now=Date.now()){
    check(reviewed===true && playable(m,now),'No current local review');
    return {schema:'wao.local-film-note.v1',untrusted:true,official:false,externalAction:false,
      review:'Self-reported local inspection only. Independent human review still required.',
      release:'HOLD',place:m.place,record:m.record,source:m.source,checked:m.checked,
      sourceSnapshot:m.sourceSnapshot,mediaSha256:m.sha256,sidecarSha256:m.sidecarSha256,
      binding:m.binding,profile:m.profile,rightsDeclaration:m.rights,labels:[...labels]};
  }
  return Object.freeze({hash,sourceBytes,select,manifest,verify,playable,fresh,receipt,encode,limit,sideLimit});
})();
