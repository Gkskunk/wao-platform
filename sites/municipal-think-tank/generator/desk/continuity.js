// Deterministic paper exercise. No civic records, clock, location or identification data.
globalThis.Continuity = (() => {
  const services=['Accessible communications','Resource availability','Service coordination','Aggregate welfare checks'];
  const choices=['Offer plain-language and alternative formats','Reserve flexible service capacity',
    'Use a shared service summary','Review aggregate check-in coverage'];
  const communities=['Fable Terrace','Mosaic Commons','Paper Orchard'];
  // Rows are communities, columns are service dimensions. All points are invented.
  const scenarios={
    heat:{name:'Heat-related service demand',question:'How could a fictional service desk handle more requests without losing accessible information?',
      base:[[22,8,16,20],[20,11,18,19],[23,10,13,17]],initial:[0,3]},
    power:{name:'Ordinary power outage',question:'Which public services could stay available during an ordinary interruption?',
      base:[[20,14,9,21],[18,16,12,20],[19,18,11,22]],initial:[0,3]},
    messages:{name:'Communications interruption',question:'How could people still understand service information when usual updates are interrupted?',
      base:[[8,21,18,15],[12,22,16,14],[10,20,19,18]],initial:[1,2]}
  };
  const capacities={standard:8,limited:5};
  const roles=['mock:planner','mock:planner','mock:checker','mock:planner','mock:human','mock:facilitator'];
  const stages=['rehearse','lesson','check','revise','gate','replay'];
  const fields=[['scenario','capacity','plan'],['focus'],['gap','checked'],['plan'],['accept'],[]];
  function require(ok,message='Invalid exercise data') { if(!ok) throw Error(message); }
  function exact(x,keys) {
    require(x && Object.getPrototypeOf(x)===Object.prototype &&
      Reflect.ownKeys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k)));
  }
  function plan(p) {
    require(Array.isArray(p) && p.length===2 && Reflect.ownKeys(p).length===3 &&
      Number.isInteger(p[0]) && Number.isInteger(p[1]) && p[0]>=0 && p[0]<p[1] && p[1]<4,
      'Choose exactly two different priorities.');
  }
  function sum(values) { return values.reduce((a,b)=>a+b,0); }
  function measure(scenario,capacity,p) {
    require(typeof scenario==='string' && Object.hasOwn(scenarios,scenario) &&
      typeof capacity==='string' && Object.hasOwn(capacities,capacity));
    plan(p);
    const matrix=scenarios[scenario].base.map(row=>row.map((x,i)=>Math.min(25,x+(p.includes(i)?capacities[capacity]:0))));
    const totals=matrix.map(sum);
    return {plan:[...p],matrix,communities:totals,services:services.map((_,i)=>sum(matrix.map(row=>row[i]))),total:sum(totals)};
  }
  const subtract=(a,b)=>a.map((x,i)=>x-b[i]);
  function lessonOptions(run) {
    const gaps=run.services.map((n,i)=>run.plan.includes(i)?-1:75-n);
    return gaps.flatMap((gap,i)=>gap===Math.max(...gaps)?[i]:[]);
  }
  // Cross-check by summing individual deficits directly from the fixture, not the planner's total.
  function reviewGap(s) {
    const rows=scenarios[s.scenario].base;
    const deficits=services.map((_,j)=>rows.reduce((n,row)=>n+25-row[j],0));
    const remaining=deficits.filter((_,j)=>!s.first.plan.includes(j));
    return deficits[s.focus]===Math.max(...remaining) && deficits[s.focus]===s.gap;
  }
  function derive(log) {
    require(Array.isArray(log) && log.length<=stages.length);
    const s={stage:stages[log.length]||'complete'};
    log.forEach((event,i)=>{
      exact(event,['action','role','data']);
      const {action,role,data}=event;
      require(action===stages[i] && role===roles[i],'Wrong role or stage');
      exact(data,fields[i]);
      switch(action) {
        case 'rehearse':
          s.first=measure(data.scenario,data.capacity,data.plan);
          s.scenario=data.scenario;
          s.capacity=data.capacity;
          break;
        case 'lesson':
          require(lessonOptions(s.first).includes(data.focus),'Choose the largest remaining gap among unselected priorities.');
          s.focus=data.focus;
          s.gap=75-s.first.services[s.focus];
          break;
        case 'check':
          require(data.checked===true && data.gap===s.gap && reviewGap(s),'Review held. Recalculate the gap and confirm the assumptions.');
          s.checked=true;
          break;
        case 'revise':
          plan(data.plan);
          require(data.plan.includes(s.focus),'Include the reviewed priority and retain one earlier priority.');
          require(data.plan.some(n=>s.first.plan.includes(n)),'Retain one earlier priority.');
          s.revised=[...data.plan];
          break;
        case 'gate':
          require(data.accept===true && s.checked,'Simulation confirmation required.');
          s.gated=true;
          break;
        case 'replay': {
          require(s.gated && s.checked);
          const b=s.replay=measure(s.scenario,s.capacity,s.revised), a=s.first;
          const delta=s.delta={total:b.total-a.total,communities:subtract(b.communities,a.communities),
            services:subtract(b.services,a.services)};
          s.outcome=delta.total<0?'Lower total':delta.total===0?'No net change':
            delta.communities.some(x=>x<0)?'Higher total with community tradeoffs':'Higher modeled total';
          break;
        }
      }
    });
    return s;
  }
  function receipt(log) {
    const s=derive(log);
    require(s.stage==='complete','Finish the replay before export.');
    const fixture=scenarios[s.scenario];
    return structuredClone({
      schema:'wao.synthetic-continuity.v1',synthetic:true,official:false,externalAction:false,
      warning:'Fictional exercise only. Mock roles, no real review or authorization. Not a forecast or preparedness guarantee.',
      scenario:fixture.name,question:fixture.question,
      assumptions:{communities,services,base:fixture.base,boost:capacities[s.capacity],priorities:2,capPerService:25,
        rule:'Add the boost to each chosen service in each community, capped at 25. Compare the same assumptions twice. Points are not people.'},
      lesson:{priority:services[s.focus],unfilledPoints:s.gap,change:choices[s.focus]},
      tradeoffs:services.map((service,i)=>({service,change:s.delta.services[i]})).filter(x=>x.change<0),
      communityChanges:communities.map((community,i)=>({community,change:s.delta.communities[i]})),
      baseline:s.first,review:'Separate simulated checker; not independent human verification',
      gate:'Mock human allowed one synthetic replay only',rerun:s.replay,delta:s.delta,outcome:s.outcome,
      events:log
    });
  }
  // Validate exact JSON shape and recompute every factual field; no trust in supplied scores.
  function same(a,b) {
    if(typeof b!=='object'||b===null) return a===b;
    if(Array.isArray(b)) return Array.isArray(a) && a.length===b.length &&
      Reflect.ownKeys(a).length===b.length+1 && b.every((x,i)=>Object.hasOwn(a,i)&&same(a[i],x));
    exact(a,Object.keys(b));
    return Object.keys(b).every(k=>same(a[k],b[k]));
  }
  function verify(value) {
    try { return same(value,receipt(value.events)); } catch { return false; }
  }
  function session() {
    let log=[],closed=false;
    function read(){ require(!closed,'Exercise discarded'); return derive(log); }
    function act(action,role,data) {
      require(!closed && log.length<stages.length,'Exercise closed');
      const event={action,role,data};
      const next=derive([...log,event]);
      log.push(structuredClone(event));
      return next;
    }
    return Object.freeze({read,act,discard(){closed=true; log=[];},
      export(){ require(!closed); return receipt(log); }});
  }
  function freeze(o) {
    if(o && typeof o==='object') { Object.values(o).forEach(freeze); Object.freeze(o); }
    return o;
  }
  return freeze({services,choices,communities,scenarios,capacities,roles,stages,session,measure,verify});
})();
