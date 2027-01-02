(() => {
  const C=Continuity;
  const {services,communities,scenarios,capacities,choices,stages,roles}=C;
  const $=id=>document.getElementById(id);
  const host=$('controls');
  const steps=['Rehearse','Lesson','Check','Revise','Human gate','Replay'];
  const headings=['Choose two priorities','What did the plan miss?','Check the lesson independently',
    'Change one priority','Review the revised plan','Replay the same exercise','Compare the two runs'];
  const buttons=['Run the rehearsal','Record lesson','Check the calculation','Save revision','Allow one mock replay','Run revised plan','Download synthetic receipt'];
  let game=C.session();
  function el(tag,text,cls) {
    const n=document.createElement(tag);
    if(text!==undefined) n.textContent=text;
    if(cls) n.className=cls;
    return n;
  }
  const p=text=>el('p',text);
  const signed=n=>n>0?'+'+n:String(n);
  const names=plan=>plan.map(i=>services[i]).join(' + ');
  function select(id,title,list) {
    const label=el('label',title),input=el('select');
    input.id=id;
    for(const [key,value] of list) input.add(new Option(value,key));
    label.append(input);
    host.append(label);
    return input;
  }
  function option(parent,id,title,detail='',radio=false) {
    const label=el('label',undefined,'option'),input=el('input'),body=el('span',title);
    input.type=radio?'radio':'checkbox';
    input.id=id;
    if(radio) input.name='focus';
    if(detail) body.append(el('span',detail));
    label.append(input,body);
    parent.append(label);
    return input;
  }
  function plan(defaults,focus) {
    const group=el('fieldset');
    group.id='plan';
    group.append(el('legend','Two service priorities'));
    services.forEach((title,i)=>{
      const input=option(group,'service'+i,title,choices[i]);
      input.checked=defaults.includes(i);
      input.disabled=i===focus;
    });
    host.append(group);
  }
  const selection=()=>services.flatMap((_,i)=>$('service'+i).checked?[i]:[]);
  function setup() {
    const scenario=select('case','Fictional disruption',Object.entries(scenarios).map(([k,v])=>[k,v.name]));
    const capacity=select('capacity','Assumed capacity per priority',[['standard','Standard · 8 points'],['limited','Limited · 5 points']]);
    host.append(p('Spend the same two choices in every community. Each service starts with a different score out of 25.'));
    plan(scenarios[scenario.value].initial);
    scenario.onchange=()=>{
      services.forEach((_,i)=>$('service'+i).checked=scenarios[scenario.value].initial.includes(i));
      evidence(game.read());
    };
    capacity.onchange=()=>evidence(game.read());
  }
  function evidence(s) {
    const fixture=scenarios[s.scenario||$('case').value];
    const boost=capacities[s.capacity||$('capacity').value];
    $('scenario').textContent=fixture.name;
    $('question').textContent=fixture.question;
    $('rule').textContent='Each community has four service scores out of 25. Add '+boost+
      ' to each chosen score, capped at 25. Each community can reach 100 points; the combined maximum is 300. Points are not people.';
    $('cards').replaceChildren();
    $('summary').replaceChildren();
    $('chart').replaceChildren();
    fixture.base.forEach((row,i)=>{
      const card=el('article'),list=el('dl');
      card.append(el('h3',communities[i]),el('small','Starting scores / 25'));
      row.forEach((n,j)=>list.append(el('dt',services[j]),el('dd',n)));
      card.append(list);
      $('cards').append(card);
    });
    if(!s.first) return;
    const a=s.first,b=s.replay;
    $('summary').append(el('strong',b?s.outcome:'First run · '+a.total+' / 300'),
      p(b?a.total+' → '+b.total+' / 300 · '+signed(s.delta.total)+' points':'Chosen: '+names(a.plan)));
    if(b) $('summary').append(p('A gain in one service can hide a loss in another. These results apply only to these assumptions.'));
    function bar(title,value,after,max) {
      const box=el('div');
      box.append(el('strong',title));
      for(const [i,n] of [value,after].entries()) {
        if(n===undefined) continue;
        const caption=(i?'Replay':'First run')+' · '+n+' / '+max;
        const meter=el('progress',undefined,i?'after':'');
        meter.max=max;
        meter.value=n;
        meter.setAttribute('aria-label',title+' · '+caption);
        box.append(p(caption+(i?' ('+signed(n-value)+')':'')),meter);
      }
      $('chart').append(box);
    }
    $('chart').append(el('h3','Community outcomes'));
    communities.forEach((name,i)=>bar(name,a.communities[i],b?.communities[i],100));
    $('chart').append(el('h3','Service outcomes across communities'));
    services.forEach((name,i)=>bar(name,a.services[i],b?.services[i],75));
  }
  function proof(s) {
    const receipt=game.export();
    if(!C.verify(receipt)) throw Error('Receipt mismatch. Export held.');
    $('proof').hidden=false;
    const list=el('ol');
    [receipt.scenario+' · '+s.first.total+' points · '+names(s.first.plan),
      services[s.focus]+' had '+s.gap+' unfilled points. '+choices[s.focus]+'.',
      'Mock checker confirmed the calculation under the same assumptions.',
      'Revised priorities: '+names(s.revised)+'.',
      receipt.gate,s.outcome+' · '+signed(s.delta.total)+' points.'].forEach((v,i)=>list.append(el('li',steps[i]+': '+v)));
    const losses=receipt.tradeoffs.map(x=>x.service+' '+signed(x.change));
    $('reading').replaceChildren(p(receipt.warning),list,
      p('Service losses: '+(losses.join('; ')||'none in this run')+'.'),
      p(receipt.communityChanges.map(x=>x.community+' '+signed(x.change)).join(' · ')),
      p('Next question: which tradeoff would another community challenge? A different exercise can produce a different result.'));
    $('raw').textContent=JSON.stringify(receipt,null,2);
  }
  function render(move=true) {
    const s=game.read(),i=s.stage==='complete'?6:stages.indexOf(s.stage);
    $('steps').replaceChildren(...steps.map((text,k)=>{
      const item=el('li',(k<i?'Done · ':String(k+1)+' · ')+text,k<i?'done':'');
      if(k===i) item.setAttribute('aria-current','step');
      return item;
    }));
    $('role').textContent=['Mock planner','Mock planner','Separate mock checker','Mock planner','Simulated human','Mock facilitator','Synthetic result'][i];
    $('heading').textContent=headings[i];
    $('next').textContent=buttons[i];
    $('restart').open=false;
    $('error').textContent='';
    $('proof').hidden=true;
    host.replaceChildren();
    if(i===0) setup();
    if(i>0) host.append(p(scenarios[s.scenario].name+' · '+capacities[s.capacity]+' points per priority. Inputs locked.'));
    if(i===1) {
      host.append(p('Each service has 75 possible points across three communities. Pick the larger shortfall among the two priorities not selected. Ties are allowed.'));
      const group=el('fieldset');
      group.append(el('legend','Choose a lesson'));
      services.forEach((title,j)=>{
        if(!s.first.plan.includes(j)) option(group,'focus'+j,title,s.first.services[j]+' / 75 · '+choices[j],true);
      });
      host.append(group);
    }
    if(i===2) {
      host.append(p('Switch roles. This is a simulated second review, not proof of an independent person.'));
      host.append(el('h3',services[s.focus]),p(choices[s.focus]+'. Recalculate the combined shortfall from the first run.'));
      const list=el('ul');
      communities.forEach((name,j)=>list.append(el('li',name+': '+s.first.matrix[j][s.focus]+' of 25')));
      const label=el('label','Unfilled points across all three (75 minus the sum)');
      const input=el('input');
      input.id='gap'; input.type='number'; input.min='0';input.max='75';input.step='1';
      label.append(input);
      host.append(list,label);
      option(host,'checked','I checked the chosen gap and the fixed assumptions as the mock checker.');
    }
    if(i===3) {
      host.append(p('Reviewed gap: '+s.gap+' points. Keep '+services[s.focus]+' and choose one original priority: '+names(s.first.plan)+'.'));
      plan([s.focus],s.focus);
    }
    if(i===4||i===5) {
      host.append(p('First run: '+names(s.first.plan)),p('Revision: '+names(s.revised)),
        p('Reviewed lesson: '+choices[s.focus]+'. No extra capacity is added.'));
      if(i===4) option(host,'accept','As the simulated human, I allow this one replay only. No actual approval or contact.');
      else host.append(p('Recalculate all three communities using the same inputs. An improvement is not guaranteed.'));
    }
    if(i===6) {
      proof(s);
      host.append(el('h3',s.outcome+' · '+signed(s.delta.total)+' points'),
        p(names(s.first.plan)+' → '+names(s.revised)));
      const list=el('ul');
      services.forEach((name,j)=>list.append(el('li',name+': '+signed(s.delta.services[j]))));
      host.append(list,p('Local JSON only. No real reviewer, activation or service change.'));
      const a=el('a','Read the learning receipt');
      a.href='#proof';
      host.append(a);
    }
    evidence(s);
    if(move) $('heading').focus();
  }
  function download() {
    const receipt=game.export();
    if(!C.verify(receipt)) throw Error('Receipt mismatch. Export held.');
    const link=el('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'}));
    link.download='synthetic-continuity-'+receipt.events[0].data.scenario+'.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  $('next').onclick=()=>{
    try {
      const stage=game.read().stage;
      if(stage==='complete') return download();
      const payload={
        rehearse:()=>({scenario:$('case').value,capacity:$('capacity').value,plan:selection()}),
        lesson:()=>({focus:services.findIndex((_,j)=>$('focus'+j)?.checked)}),
        check:()=>({gap:$('gap').valueAsNumber,checked:$('checked').checked}),
        revise:()=>({plan:selection()}),gate:()=>({accept:$('accept').checked}),replay:()=>({})
      };
      game.act(stage,roles[stages.indexOf(stage)],payload[stage]());
      render();
    } catch(error) { $('error').textContent=error.message; }
  };
  $('reset').onclick=()=>{
    game.discard();
    game=C.session();
    $('reading').replaceChildren();
    $('raw').textContent='';
    render();
  };
  render(false);
})();
