(() => {
  const params=new URLSearchParams(location.search),place=params.get('place');
  const regional=params.get('collection')==='regional'||['oxnard','duluth','santa-fe'].includes(place);
  if(regional&&!snapshot.regional){
    const main=document.querySelector('main');
    main.id='sources';main.tabIndex=-1;
    main.replaceChildren(el('h1','Regional evidence unavailable'),el('p','HOLD · 2027-01-02 evidence pack missing. No live lookup or draft started.'),
      link('Explore the original four','explore.html'));
    return;
  }
  const {catalog,permit}=snapshot;
  const {places,records}=regional?snapshot.regional:snapshot;
  const all=regional?records:[...records,permit];
  const $=id=>document.getElementById(id);
  const get=id=>all.find(r=>r.id===id);
  const name=r=>places[r.place].name;
  const {comparison,overlaps,clock}=CivicEvidence;
  const groups=regional?Object.entries(places).map(([key,p])=>({...p,key})):overlaps(catalog);
  const byDate=(a,b)=>a.day.localeCompare(b.day)||a.id.localeCompare(b.id);
  const pairs={la:['la-231594','la-budget'],glendale:['glendale-3874','glendale-budget'],
    burbank:['burbank-winter','burbank-housing'],hollywood:['hollywood-policy','hollywood-workshop']};
  if(regional) for(const c of groups) pairs[c.key]=records.filter(r=>r.place===c.key).map(r=>r.id);
  function el(tag,text,cls) {
    const n=document.createElement(tag);
    if(text) n.textContent=text;
    if(cls) n.className=cls;
    return n;
  }
  function link(text,href) {
    const a=el('a',text);
    a.href=href;
    a.rel='noreferrer';
    return a;
  }
  function field(title,text) {
    const p=el('p');
    p.append(el('strong',title+' · '),text);
    return p;
  }
  function draft(r,b) {
    const q=new URLSearchParams({place:r.place,evidence:r.id});
    if(b) q.set('against',b.id);
    return 'index.html?'+q+'#studio';
  }
  function jump(id) {
    const target=$(id);
    target.tabIndex=-1;
    target.focus({preventScroll:true});
    target.scrollIntoView();
  }
  const map=$('nodes');
  const svgNS='http://www.w3.org/2000/svg';
  const lines=document.createElementNS(svgNS,'svg');
  lines.setAttribute('aria-hidden','true');
  map.append(lines);
  if(regional){
    map.className='geo-list';
    $('place').options[0].text='All three resource cities';
    document.querySelector('.locator h2').textContent='Municipal reference points';
    const [intro,credit]=document.querySelectorAll('.locator .fine');
    intro.textContent='2020 Census internal points. Not facilities, routes, boundaries or film locations. North is up.';
    credit.replaceChildren(link('US Census TIGERweb · place layer 26 ↗',snapshot.regional.geoSource),' · Checked '+snapshot.regional.checked);
    lines.setAttribute('viewBox','0 0 360 190');
    lines.id='geo';
    map.before(lines);
    const draw=(tag,attrs,text='')=>{
      const item=document.createElementNS(svgNS,tag);
      for(const [k,v] of Object.entries(attrs)) item.setAttribute(k,v);
      item.textContent=text;
      lines.append(item);
    };
    // Plate carrée: geographic bounds 124°W–88°W and 31°N–50°N.
    for(const x of [40,140,240,340])draw('line',{x1:x,x2:x,y1:0,y2:190,stroke:'#517479'});
    for(const y of [50,100,150])draw('line',{x1:0,x2:360,y1:y,y2:y,stroke:'#517479'});
    groups.forEach(({point:[lat,lon],name})=>{
      const cx=(lon+124)*10,cy=(50-lat)*10;
      draw('circle',{cx,cy,r:5,fill:'#b3f3da'});
      draw('text',{x:cx,y:cy-11,fill:'white','text-anchor':'middle','font-size':15},name);
    });
  }
  function connect() {
    if(regional) return;
    lines.replaceChildren();
    if(!map.classList.contains('schematic')) return;
    const bounds=map.getBoundingClientRect();
    for(const c of groups) for(const match of c.shared) {
      if(c.key>=match.key) continue;
      const line=document.createElementNS(svgNS,'line');
      [c.key,match.key].forEach((key,i)=>{
        const rect=$('pin-'+key).getBoundingClientRect();
        line.setAttribute('x'+(i+1),rect.left-bounds.left+rect.width/2);
        line.setAttribute('y'+(i+1),rect.top-bounds.top+rect.height/2);
      });
      line.setAttribute('stroke','#b3f3da');
      line.setAttribute('stroke-width','2');
      lines.append(line);
    }
  }
  for(const c of groups) {
    const btn=el('button',c.name,c.key);
    btn.id='pin-'+c.key;
    const count=all.filter(r=>r.place===c.key).length;
    btn.append(el('span',places[c.key].authority+' · '+count+' records'));
    btn.append(el('span',regional?c.state+' · '+c.point[0]+'°, '+c.point[1]+'°':c.held?'Identity on hold':c.shared.map(s=>s.zip+' with '+places[s.key].name).join(' / ')||'No shared ZIP in pilot'));
    btn.onclick=()=>{
      reset(c.key);
      jump('sources');
    };
    map.append(btn);
    $('place').add(new Option(c.name,c.key));
  }
  new ResizeObserver(connect).observe(map);
  for(const mode of ['map','list']) $(mode).onclick=()=>{
    if(regional) lines.toggleAttribute('hidden',mode==='list');
    else map.classList.toggle('schematic',mode==='map');
    for(const id of ['map','list']) $(id).setAttribute('aria-pressed',String(id===mode));
    connect();
  };
  for(const flag of new Set(all.flatMap(r=>CivicRules.holds(r)))) $('hold').add(new Option(flag,flag));
  for(const r of all) for(const id of ['first','second'])
    $(id).add(new Option(name(r)+' / '+r.title,r.id));

  function source(r) {
    const box=el('article');
    box.append(el('small',name(r)+' / '+r.kind),el('h3',r.title),
      field(r.dateKind?'Source date':r===permit?'Guide review':'Listed date',r.day+' · '+clock(r)),
      el('p',CivicRules.holds(r).join(' / '),'hold'),
      field('Known',r.fact),field('Limit',r.constraint),field('Missing',r.unknown),
      link(new URL(r.source).hostname+' ↗',r.source),
      el('p','Checked '+r.checked+' · '+r.id,'fine'));
    return box;
  }
  function compare() {
    const a=get($('first').value),b=get($('second').value),result=comparison(a,b);
    $('paired').hidden=!result;
    $('split').replaceChildren();
    if(!result) {
      $('decision').textContent='Select a different second record. A source cannot verify itself.';
      $('paired').removeAttribute('href');
      return;
    }
    const ul=el('ul');
    for(const reason of result.reasons) ul.append(el('li',reason));
    $('decision').replaceChildren('HOLD · Independent verification required',ul);
    $('split').append(source(a),source(b));
    $('paired').href=draft(a,b);
  }
  function choose(id,other) {
    $('first').value=id;
    $('second').value=other;
    compare();
  }
  $('first').onchange=$('second').onchange=compare;
  function card(r) {
    const box=source(r);
    box.id='record-'+r.id;
    box.tabIndex=-1;
    const story=el('details'), frames=el('ol');
    story.append(el('summary','Text storyboard · '+r.question),frames);
    for(const [cue,caption] of [['Establish',name(r)+' · '+r.day+' · '+r.fact],
      ['Question',r.question+' '+(r.conflict||r.constraint)],['Verify',r.task]])
      frames.append(el('li',cue+': '+caption));
    const actions=el('div',null,'actions'),pick=el('button','Compare');
    pick.setAttribute('aria-label','Compare '+r.title);
    pick.onclick=()=>{
      const [a,b]=pairs[r.place];
      choose(r.id,r.id===a?b:a);
      jump('compare');
    };
    actions.append(pick,link('Start a synthetic draft',draft(r)),link('Open edition',r.place+'.html'));
    box.append(story,actions);
    return box;
  }
  function event(r) {
    const item=el('li'),date=el('div'),description=el('div');
    const type=r.dateKind?'Evidence date':r===permit?'Source check':r.cancelled?'Cancelled':r.forecast?'Forecast':
      r.kind==='Solicitation'?'Listed deadline':r.kind==='Calendar'?'Calendar':'Policy record';
    date.append(el('time',r.day),el('span',type));
    description.append(link(name(r)+' · '+r.title,'#record-'+r.id),el('span',clock(r)));
    item.append(date,description,el('span','Unresolved: '+r.unknown));
    return item;
  }
  function signal(r) {
    const tr=el('tr'),th=el('th');
    th.scope='row';
    th.append(link(name(r)+' · '+r.title,'#record-'+r.id),el('span',r.day));
    const time=r.dateKind?['Not an event','']:r===permit?['No shoot date','uncertain']:r.conflict?['Conflict','stop']:
      !r.time?['Missing','uncertain']:r.zone==='unconfirmed'?[r.time+' · no zone','uncertain']:[r.time+' PT',''];
    const state=r===permit?['Guide only','']:r.cancelled?['Cancelled','stop']:
      r.forecast?['Forecast','uncertain']:r.kind==='Solicitation'?['Notice only','uncertain']:
      r.place==='hollywood'?['Chamber listing','']:['Record only',''];
    tr.append(th,el('td',...time),el('td',...state));
    return tr;
  }
  function procurement(rows) {
    const bids=rows.filter(r=>r.kind==='Solicitation');
    $('bids').replaceChildren();
    if(!bids.length) $('bids').append(el('p','No solicitation in this selection. This does not establish that no bids exist.'));
    for(const r of bids) {
      const chain=el('div',null,'steps');
      for(const [stage,text] of [['01 / Notice',r.day+' · '+clock(r)+' '+r.constraint],
        ['02 / Qualification',r.qualification+' Missing: '+r.unknown],
        ['03 / Hold',r.task+' No submission or award established.']]) {
        const step=el('div',null,'step');
        step.append(el('small',stage),el('p',text));
        chain.append(step);
      }
      const h=el('h3');
      h.append(link(name(r)+' · '+r.title,'#record-'+r.id));
      $('bids').append(h,chain);
    }
  }
  function render() {
    const place=$('place').value;
    const rows=CivicRules.filter({places,records:all},{place,query:$('search').value,
      kind:$('kind').value,reason:$('hold').value}).sort(byDate);
    const lead=rows.find(r=>r.id===pairs[place||groups[0].key][0])||rows[0];
    for(const c of groups) $('pin-'+c.key).setAttribute('aria-pressed',String(c.key===place));
    $('lead').textContent=lead?name(lead)+' · '+(lead.conflict||lead.question):'No records match. Reset the filters to begin again.';
    $('start').hidden=!lead;
    if(lead) $('start').href=draft(lead,regional?get(pairs[lead.place].find(id=>id!==lead.id)):null);
    $('count').textContent=rows.length+' of '+all.length+' records · '+rows.filter(r=>r.kind==='Solicitation').length+' solicitations · '+rows.filter(r=>r.conflict).length+' clock conflicts';
    $('cards').replaceChildren(...rows.map(card));
    $('signals').replaceChildren(...rows.map(signal));
    $('matrix').hidden=!rows.length;
    $('events').replaceChildren(...rows.map(event));
    if(!rows.length) {
      $('cards').append(el('p','No matches. Try a broader term or reset.'));
      $('events').append(el('li','No matching dates.'));
    }
    procurement(rows);
  }
  function reset(place='') {
    $('place').value=place;
    for(const id of ['kind','hold','search']) $(id).value='';
    render();
  }
  $('clear').onclick=()=>reset();
  for(const id of ['place','kind','hold','search']) $(id).oninput=render;
  const initial=Object.hasOwn(places,place)?place:'';
  reset(initial);
  choose(...pairs[initial||groups[0].key]);
})();
