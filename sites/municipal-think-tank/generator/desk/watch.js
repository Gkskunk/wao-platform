(async () => {
  const get=id=>document.getElementById(id);
  function add(parent,tag,value) {
    const node=document.createElement(tag);
    node.textContent=value;
    parent.append(node);
    return node;
  }
  const stop=()=>{
    get('desk').remove();
    get('state').textContent='HOLD · Evidence unavailable or not verified. No export.';
  };
  try {
    const read=()=>WatchPolicy.decode(Uint8Array.from(atob(get('pack').content.textContent),c=>c.charCodeAt(0)));
    const rows=await read();
    for (const r of rows) {
      const item=add(get('rail'),'li','');
      add(item,'strong',r.date);
      add(item,'div',r.territory+' · '+r.stage);
    }
    const panels=['Prepare','Compare with'].map((name,i)=>{
      const card=add(get('pair'),'article','');
      const select=add(add(card,'label',name),'select','');
      rows.forEach(r=>add(select,'option',r.territory));
      select.selectedIndex=i;
      const detail=add(card,'div','');
      detail.setAttribute('aria-live','polite');
      return {select,detail};
    });
    const row=i=>rows[panels[i].select.selectedIndex];
    function facts(r) {
      const {reported,current,holds}=WatchPolicy.assess(r,Date.now());
      return {
        Issuer:r.issuer+' · '+r.territory+', CA',
        Record:r.type+' · '+(r.id || 'No official ID verified'),
        Stage:r.stage+' · '+r.date,
        'Source readings':r.times.map(([label,time,zone])=>label+': '+(time||'time unknown')+' '+(zone||'zone unknown')).join(' / '),
        'Issuer label at check':reported+' · '+r.checked,
        'Current status':current+' · HOLD',
        'Requirements / limits':r.requirements,
        'Unresolved':holds.join('; '),
        'Official source':r.url
      };
    }
    function refresh() {
      panels.forEach(({detail},i)=>{
        const r=row(i), entries=facts(r);
        detail.replaceChildren();
        add(detail,'h3',r.title);
        const dl=add(detail,'dl','');
        for(const [key,value] of Object.entries(entries)) {
          add(dl,'dt',key);
          add(dl,'dd',value);
        }
      });
    }
    const tasks=r=>[r.task,r.verify,'List evidence gaps for independent review.'];
    const checker=r=>'Separate checker · PENDING: independently match '+(r.id||r.title)+
      ' to the latest official record. Verify stage, status, time zone, conflicting dates, eligibility and all amendments. Keep HOLD on any gap.';
    function prepare() {
      const r=row(0), box=get('tasks');
      box.replaceChildren();
      add(box,'legend',r.title);
      for(const task of tasks(r)) {
        const label=add(box,'label','');
        add(label,'input','').type='checkbox';
        label.append(' '+task);
      }
      get('checker').textContent=checker(r);
    }
    panels.forEach(({select},i)=>select.onchange=()=>{
      if(row(0)===row(1)) panels[1-i].select.selectedIndex=(select.selectedIndex+1)%rows.length;
      refresh();
      if(get('tasks').firstChild.textContent!==row(0).title) prepare();
    });
    get('save').onclick=async()=>{
      try {
        const verified=await read();
        const r=verified[panels[0].select.selectedIndex];
        refresh();
        const lines=['Anonymous practice only · HOLD · no submission or award',r.title,
          ...Object.entries(facts(r)).map(([k,v])=>k+': '+v),
          ...tasks(r).map((task,i)=>(get('tasks').querySelectorAll('input')[i].checked?'[x] ':'[ ] ')+task),
          checker(r)];
        const link=document.createElement('a');
        link.download='preparation.txt';
        link.href=URL.createObjectURL(new Blob([lines.join('\n')+'\n'],{type:'text/plain'}));
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),1000);
      } catch { stop(); }
    };
    refresh();
    prepare();
    get('state').textContent='HOLD · Current status unknown. Evidence expires at the end of its check date (UTC). Historical practice only after expiry.';
    get('desk').hidden=false;
    let today=new Date().toISOString().slice(0,10);
    setInterval(()=>{
      const date=new Date().toISOString().slice(0,10);
      if(date!==today && get('desk')) { today=date; refresh(); }
    },1000);
  } catch { stop(); }
})();
