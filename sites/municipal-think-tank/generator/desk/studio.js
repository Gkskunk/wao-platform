(() => {
  if(regionalMissing) return;
  const {catalog}=snapshot;
  const lookup=$('lookup'), matches=$('matches');
  function discover() {
    const q=lookup.value.trim().toLowerCase().replace(/^(\d{5})-\d{4}$/,'$1');
    matches.replaceChildren();
    for (const c of catalog) {
      if (!c.name.toLowerCase().includes(q) && !c.zips.includes(q)) continue;
      const a=node(c.held?'span':'a',c.name+' · unclaimed');
      if (!c.held) a.href='../ca/'+c.slug+'/index.html';
      a.append(node('br'),c.id,node('br'),c.held?'Ambiguous or missing evidence · hold':
        c.filing?'Filing city: '+c.filing+'. ZIP seed only, service area not established.':'Census place · ZIP overlap only');
      matches.append(a);
    }
    for(const [key,p] of Object.entries(regions?.places||{})){
      if(!p.name.toLowerCase().includes(q)) continue;
      const a=node('a',p.name+', '+p.state+' · public resource edition');
      a.href=key+'.html';
      matches.append(a);
    }
    if (!matches.childElementCount) matches.append('No pilot match. Nothing created.');
  }
  lookup.oninput=discover;
  discover();

  let current;
  function gate(key) {
    if (current===key) return;
    current=key;
    const box=$('gate'), c=catalog.find(v=>v.key===key);
    box.replaceChildren();
    if(Object.hasOwn(regions?.places||{},key)){
      box.append('Research only. No claim exercise for this edition. Compare both sources before drafting.');
      return;
    }
    if (!c || c.held) {
      box.append('Open a unique candidate through its civic desk or choose a place in the filters.');
      return;
    }
    const review=CivicReview(catalog,records);
    const label=node('label',c.name+' · unclaimed · '+c.id);
    const select=node('select'), output=node('p'), code=node('code'), button=node('button');
    output.setAttribute('role','status');
    for (const r of records.filter(r=>r.place===key)) select.add(new Option(r.title,r.id));
    label.append(select);
    box.append(label,output,code,button);
    let ticket;
    function reset() {
      ticket=null;
      const r=records.find(r=>r.id===select.value);
      output.textContent=r.fact+' '+r.unknown+' · '+r.source;
      code.textContent='';
      button.textContent='Start simulated review';
      button.disabled=false;
    }
    select.onchange=reset;
    reset();
    button.onclick=async()=>{
      button.disabled=select.disabled=true;
      try {
        const actor=ticket?.actors.length===1?'demo:checker':'demo:human-owner';
        ticket=ticket?review.advance(ticket,actor):await review.start(c.id,select.value,'demo:author');
        code.textContent='SHA-256 '+ticket.digest+' · '+ticket.actors.join(' → ')+
          ' · expires '+new Date(ticket.expires).toISOString();
        button.textContent=['','Simulate independent check','Simulate human owner approval','Reviewed · still unclaimed'][ticket.actors.length];
        button.disabled=ticket.actors.length===3;
      } catch {
        reset();
        code.textContent='Held. Restart with unchanged evidence.';
      } finally { select.disabled=false; }
    };
  }
  gate($('place').value);
  document.addEventListener('desk-place',e=>gate(e.detail));

  // The public record is an anchor, not evidence that a hypothetical option works.
  const cases=[
    ['Burbank · Winter shelter',3,'burbank-winter','Should overnight staffing follow a weather trigger or a fixed winter schedule?',
      'Activate on forecast thresholds','Fewer staffed nights; missed cold snaps may leave gaps',
      'Staff a fixed seasonal window','Predictable shifts; costs continue on mild nights'],
    ['Los Angeles · Housing procurement',3,'la-231594','Should the review cover one service category or both?',
      'Audit one category first','Deeper qualification review; narrower scope',
      'Compare both categories','Wider coverage; requires two cost allocations'],
    ['Fictional neighborhood · Resilience',1,'burbank-winter','How should fictional Juniper Court rehearse cold-weather readiness?',
      'Run a tabletop drill','Low cost; access barriers may go unseen',
      'Walk a mock accessible route','Tests obstacles; requires volunteer time'],
    ['Individual · Public notice proposal',0,'glendale-budget','Would a plain-language change log improve my budget review?',
      'Annotate changed lines','Precise but time intensive','Summarize by project','Faster but may hide transfers'],
    ['Hollywood · Chamber advocacy',2,'hollywood-policy','How should a proposed position be documented?',
      'Prepare a dated evidence memo','Faster; limited dissent captured','Compare opposing submissions','More perspectives; slower synthesis'],
    ['Glendale · Project review',3,'glendale-3874','Which bid requirements need a second check?',
      'Review licensing first','Early screening; bond gaps remain','Review the full packet','Broader check; more review time'],
    ['Burbank · Film permit rehearsal',3,snapshot.permit.id,snapshot.permit.question,
      'Move to five qualifying days','Timing only; paperwork and City review remain',
      'Hold at four and seek clarification','One qualifying day short; no filing assumed'],
    ['Los Angeles · Conflicting clocks',3,'la-231594','How should the team plan while the two deadline labels conflict?',
      'Pause scheduling until the controlling packet is checked','Avoids relying on the wrong clock but leaves less preparation time',
      'Prepare both scenarios without choosing a cutoff','Keeps preparation moving but duplicates planning work']
  ];
  $('list').after($('studio'));
  const example=$('example'), basis=$('basis'), form=$('wizard');
  const evidence=[...records,snapshot.permit];
  for(const [key,p] of Object.entries(regions?.places||{})){
    const lead=evidence.find(r=>r.id===p.lead[0]);
    cases.push([p.name+' · Resource proposal',3,lead.id,lead.question,...p.options]);
  }
  // Only snapshot IDs can enter the draft. Never accept prose, URLs or claims from a query.
  const params=new URLSearchParams(location.search);
  const primary=evidence.find(r=>r.place===current && r.id===params.get('evidence'));
  const other=evidence.find(r=>r.id===params.get('against') && r!==primary);
  const invalidPair=params.has('against') && (!primary || !other);
  const imported=primary && !invalidPair ? cases.length : -1;
  if(imported>=0) cases.push([
    places[current].name+' · '+(other?'Source comparison':primary.title),
    places[current].authority==='chamber'?2:3,primary.id,
    other?'Can these records support the same claim? '+primary.question:primary.question,
    ...(places[current].options||['Hold the proposal until the missing evidence is located','Avoids unsupported claims but delays the decision',
    'Prepare a conditional scenario with all gaps named','Allows discussion but cannot authorize action'])
  ]);
  cases.forEach(([name],i)=>example.add(new Option(name,i)));
  for (const r of evidence) basis.add(new Option(places[r.place].name+' / '+r.title,r.id));
  const record=()=>evidence.find(r=>r.id===basis.value);
  const pairing=()=>example.selectedIndex===imported && record()===primary ?
    CivicEvidence.comparison(primary,other) : null;
  function cite() {
    const r=record();
    $('citation').replaceChildren(line('Record',r.fact),line('Limits',r.constraint+' '+(r.conflict||'')+' '+r.unknown),
      line('Checked '+r.checked,r.source));
    const pair=pairing();
    if(pair) $('citation').append(line('Comparison',places[other.place].name+' · '+other.title+' · '+other.fact),
      line('Checked '+other.checked,other.source),line('Missing',other.unknown),line('HOLD',pair.reasons.join(' ')));
  }
  const fields=['question','a','ta','b','tb'];
  const steps=[...form.querySelectorAll('fieldset')];
  let step, draft;
  function show(i,focus=true) {
    step=i;
    steps.forEach((s,n)=>s.hidden=n!==i);
    $('back').disabled=!i;
    $('forward').hidden=i===2;
    $('feedback').textContent='';
    $('confirm').checked=false;
    $('download').disabled=true;
    if (focus) {
      const legend=steps[i].querySelector('legend');
      legend.tabIndex=-1;
      legend.focus();
    }
  }
  function load() {
    const [,level,ref,...values]=cases[example.selectedIndex];
    $('level').selectedIndex=level;
    basis.value=ref;
    basis.disabled=example.selectedIndex===imported;
    fields.forEach((id,i)=>$(id).value=values[i]);
    $('ceiling').value=$('cost').value=$('note').value='';
    $('role').selectedIndex=0;
    if(example.selectedIndex===imported) $('note').value=[primary.task,other?.task].filter(Boolean).join(' ');
    cite();
    show(0,false);
  }
  const story=new URLSearchParams(location.search).get('story');
  const local=c=>c[1]>=2 && evidence.some(r=>r.id===c[2] && r.place===current);
  const match=cases.findLastIndex(c=>local(c) && c[2]===story);
  example.selectedIndex=imported>=0?imported:match<0?Math.max(0,cases.findIndex(local)):match;
  example.onchange=load;
  basis.onchange=()=>{
    // Never silently carry a verification task across sources.
    $('note').value='';
    cite();
  };
  load();
  if(imported<0 && match>=0) $('note').value=record().task;
  if(invalidPair || (params.has('evidence') && !primary))
    $('feedback').textContent='Requested evidence did not match. No sources imported. Showing a separate example.';
  function table(headers,rows) {
    const t=node('table');
    for (const [i,row] of [headers,...rows].entries()) {
      const tr=t.insertRow();
      row.forEach((value,j)=>{
        const cell=node(i && j?'td':'th',String(value));
        if (!i || !j) cell.scope=i?'row':'col';
        tr.append(cell);
      });
    }
    return t;
  }
  function brief() {
    const r=record(), view=$('brief');
    const value=id=>$(id).value.trim();
    const options=[[value('a'),value('ta')],[value('b'),value('tb')]];
    const pair=pairing();
    const related=!pair && r.id==='burbank-winter'?records.find(v=>v.id==='burbank-housing'):null;
    const sources=pair?[r,other]:related?[r,related]:[r];
    const timeline=[[r.checked,'Source checked'],...sources.map(v=>[v.day,v.title+' · '+(v.dateKind||(v.forecast?'forecast only':'record date'))])]
      .sort((a,b)=>a[0].localeCompare(b[0]));
    const cost=value('cost')===''?null:Number(value('cost'));
    const ceiling=value('ceiling')===''?null:Number(value('ceiling'));
    const variance=cost!==null && ceiling!==null ? cost-ceiling : null;
    const frames=[
      ['01 / Establish','Show the dated record: '+r.fact+' Ask: '+value('question')],
      ['02 / Compare','Split screen: '+options.map(o=>o.join(' · ')).join(' versus ')],
      ['03 / Check','Highlight the gap: '+r.unknown+' '+r.task+' Review note: '+value('note')+
        (pair?' HOLD: '+pair.reasons.join(' '):'')]
    ];
    draft={schema:'wao.private-policy.v1',synthetic:true,official:false,externalAction:false,
      scope:value('level'),question:value('question'),options,contribution:value('note'),
      contributor:value('role'),independentCheck:'pending',humanDecision:'pending',
      proposalUSD:cost,hypotheticalCeilingUSD:ceiling,overCeilingUSD:variance,
      adoptedUSD:null,sources,timeline,frames,limits:[...new Set(sources.flatMap(v=>rules.holds(v)))],
      ...(places[r.place].check?{independentTask:places[r.place].check,exerciseOnly:true}:{}),
      ...(pair?{comparison:pair}:{})};
    view.replaceChildren(line(draft.scope,draft.question),node('h3','Decision timeline'));
    const dates=node('ol');
    for (const row of timeline) dates.append(node('li',row.join(' · ')));
    view.append(dates,node('h3','Option matrix'),table(['Scenario','Tradeoff'],options),
      node('h3','Budget vs proposal'),table(['Basis','USD'],[
        ['Adopted amount','Not verified'],['Hypothetical ceiling',ceiling===null?'Not entered':ceiling.toLocaleString('en-US')],
        ['Your scenario',cost===null?'Not entered':cost.toLocaleString('en-US')],
        ['Scenario minus ceiling',variance===null?'Needs both inputs':variance.toLocaleString('en-US')],
        ...(sources.some(v=>v.id==='burbank-housing')?[['Prevention and rehousing only','463,500 proposed · not shelter funding']]:[])
      ]),node('p','No verified public baseline. This exercise cannot establish savings or a funding gap.'));
    if (variance!==null) {
      for (const [name,amount] of [['Hypothetical ceiling',ceiling],['Proposal',cost]]) {
        const bar=node('meter');
        bar.max=Math.max(cost,ceiling);
        bar.value=amount;
        bar.setAttribute('aria-label',name+' in USD');
        view.append(name,bar);
      }
    }
    view.append(node('h3','Evidence trail'),node('p','Public record → question → competing proposals. Options are hypothetical, not findings.'));
    if(pair) view.append(line('HOLD',pair.reasons.join(' ')));
    if(draft.independentTask) view.append(line('Independent task · pending',draft.independentTask));
    for (const v of sources) {
      const branch=node('div',null,'frames');
      branch.append(node('div',v.source+' · '+v.checked),node('div','→ '+v.id+' · '+v.fact),
        node('div',v===r||pair?'→ '+v.question+' Hold: '+v.unknown:'Separate policy item · excluded from the scenario budget'));
      view.append(branch,node('p',rules.holds(v).join(' · ')));
    }
    const film=node('div',null,'frames');
    for (const [title,body] of frames) {
      const frame=node('div');
      frame.append(node('strong',title),node('p',body));
      film.append(frame);
    }
    view.append(node('h3','Documentary storyboard'),film,line(draft.contributor,draft.contribution),
      line('Pending','Independent source check and human decision. No submission.'));
  }
  form.onsubmit=e=>e.preventDefault();
  $('back').onclick=()=>show(step-1);
  $('forward').onclick=()=>{
    for (const el of steps[step].querySelectorAll('input,textarea,select')) {
      if (!el.reportValidity() || (el.required && !el.value.trim())) {
        $('feedback').textContent='Complete the highlighted field.';
        el.focus();
        return;
      }
    }
    if (step===1) {
      if ($('a').value.trim().toLowerCase()===$('b').value.trim().toLowerCase()) {
        $('feedback').textContent='Choose distinct scenarios.';
        return;
      }
      brief();
    }
    show(step+1);
  };
  $('confirm').onchange=()=>$('download').disabled=!$('confirm').checked;
  $('download').onclick=()=>{
    if (step!==2 || !$('confirm').checked) return;
    const blob=new Blob([JSON.stringify({...draft,review:'local self-review only'},null,2)],{type:'application/json'});
    const link=node('a');
    link.href=URL.createObjectURL(blob);
    link.download='private-policy-draft.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    $('feedback').textContent='Local export requested. Nothing submitted.';
  };
})();
