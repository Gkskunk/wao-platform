const el=id=>document.getElementById(id);
const plain=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().trim();
const fields=['term','region','kind','source','gap'].map(el);
let rows=[],hits=[],offset=0,selected=null,snapshot,returnTo;
const size=20;
const filters={conflict:r=>r.holds.length,shared:r=>r.holds.includes('shared-domain'),same:r=>r.holds.includes('same-name'),
  none:r=>r.website==='none',population:r=>r.kind!=='chamber'&&!r.sources.includes('census'),
  filing:r=>r.kind==='chamber'&&!r.filingPlace,topics:r=>!r.topics};
function cancel(){
  selected=null;
  el('review').hidden=true;
  el('consent').checked=false;
  el('prepare').disabled=true;
  el('decision').textContent=el('intent').textContent='';
}
function list(){
  cancel();
  el('results').replaceChildren();
  el('matches').textContent=hits.length ? `${hits.length.toLocaleString('en-US')} candidates. Showing ${offset+1} to ${Math.min(offset+size,hits.length)}. ${hits.filter(r=>r.holds.length).length} with conflicts.` : 'No matching candidates. Change a filter or reset.';
  el('prev').disabled=!offset;
  el('next').disabled=offset+size>=hits.length;
  for(const r of hits.slice(offset,offset+size)){
    const li=document.createElement('li'), a=document.createElement('a'), p=document.createElement('p');
    a.href=`../${r.state.toLowerCase()}/${r.slug}/index.html`;
    a.textContent=r.name+', '+r.state;
    p.textContent=[r.kind,r.id,r.filingCity && 'Filing city: '+r.filingCity,'Website: '+r.website,
      Object.entries(r.records).map(([source,n])=>source+' #'+n).join(', '),
      r.holds.length && 'On hold: '+r.holds.join(', ')].filter(Boolean).join(' · ');
    li.append(a,p);
    if(!r.holds.length){
      const b=document.createElement('button');
      b.textContent='Review claim requirements';
      b.setAttribute('aria-label',b.textContent+' for '+r.name+', '+r.state);
      b.onclick=()=>{
        cancel(); selected=r; returnTo=b;
        el('subject').textContent=r.name+', '+r.state+' · '+r.id+' · Unclaimed';
        el('review').hidden=false; el('subject').focus();
      };
      li.append(b);
    }
    el('results').append(li);
  }
}
function filter(){
  const [query,state,kind,source,gap]=fields.map(f=>f.value);
  const terms=plain(query).split(/\s+/);
  hits=rows.filter(r=>(!state||state===r.state)&&(!kind||kind===r.kind)&&(!source||r.sources.includes(source))&&
    (!gap||filters[gap](r))&&terms.every(t=>r.search.includes(t)));
  const phrase=plain(query);
  if(phrase) {
    const rank=r=>r.id===phrase || r.title===phrase ? 0 : r.title.startsWith(phrase) ? 1 :
      r.title.includes(phrase) ? 2 : terms.every(t=>r.title.includes(t)) ? 3 : 4;
    hits.sort((a,b)=>rank(a)-rank(b));
  }
  offset=0; list();
}
el('consent').onchange=()=>{
  el('prepare').disabled=!el('consent').checked;
  el('intent').textContent=el('decision').textContent='';
};
el('prepare').onclick=()=>{
  if (!selected || selected.holds.length || !el('consent').checked) return;
  el('intent').textContent=JSON.stringify({candidate:selected.id,snapshot,consent:true},null,2);
  el('decision').textContent='Local draft only. Authentication and manual review required. Nothing sent or claimed.';
};
el('review').addEventListener('keydown',e=>{if(e.key==='Escape'){cancel();returnTo?.focus();}});
el('finder').hidden=false;
try{
  const response=await fetch('roster.json',{credentials:'omit',signal:AbortSignal.timeout(12000)});
  if(!response.ok) throw Error();
  const data=await response.json();
  snapshot=data.snapshot;
  rows=data.rows.map(r=>{
    if(!/^[A-Z]{2}$/.test(r.state)||!/^[a-z0-9-]+$/.test(r.slug)||r.claimStatus!=='unclaimed'||r.entityStatus!=='candidate') throw Error();
    return {...r,title:plain(r.name),search:plain([r.name,r.filingCity,r.id,r.state].join(' '))};
  }).sort((a,b)=>a.name.localeCompare(b.name,'en'));
  if(location.hash.startsWith('#us:')) el('term').value=location.hash.slice(1);
  for(const f of fields) f.oninput=filter;
  el('clear').onclick=()=>{for(const f of fields) f.value=''; filter();el('term').focus();};
  for(const [id,step] of [['prev',-1],['next',1]]) el(id).onclick=()=>{
    offset+=step*size;list();el('results').querySelector('a')?.focus();
  };
  filter();
}catch{
  el('matches').textContent='Local search unavailable. Browse the state totals below.';
  for(const f of [...fields,el('clear')]) f.disabled=true;
}
