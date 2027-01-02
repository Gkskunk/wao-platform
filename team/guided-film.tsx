import React,{useEffect,useState} from 'react';
import {walkthrough} from './film-practice';
import {Practice,CivicEntry} from './living-world';
import {useDocumentTitle} from './ui';
import './guided-film.css';

type Run=ReturnType<typeof walkthrough>;

function Slip({run,marker,restart}:{run:Run;marker:string;restart:()=>void}) {
  const r=run.receipt(marker);
  const [checked,setChecked]=useState(false);
  useEffect(()=>{document.getElementById('gf-result')?.focus();},[]);
  if(!run.matches(r)) return <p role="alert">Receipt mismatch. No credit.</p>;
  return <section className="gf-slip" aria-label="Contribution receipt">
    <div className="lw-label">Private contribution receipt · {r.decision}</div>
    <h3 id="gf-result" tabIndex={-1}>{r.decision==='held'?'On hold':'Walkthrough complete'}</h3>
    <code>{r.id}</code>
    <p>{r.contributor} → {r.reviewer}</p>
    <p>First answer: {r.submitted} · {r.corrected?'Corrected and rechecked':'Checked'}: {r.verified} {r.unit}</p>
    <p><strong>Mock reputation: +{r.mockReputation}</strong> · Real change: 0</p>
    <p>Next: {r.next}</p>
    <details><summary>Receipt evidence and status</summary>
      <p>A · {r.sourceA}<br/>B · {r.sourceB}</p><code>{r.marker}</code>
      <p>Local comparison only. Not signed, transferable or redeemable.</p>
      <button onClick={()=>setChecked(run.matches(r))}>Compare with this run</button>
      <p role="status">{checked?'Exact match to this practice run.':''}</p>
    </details>
    <button className="lw-join" onClick={restart}>Start fresh</button>
  </section>;
}

export default function Guided({mission,children}:{mission:string;children:React.ReactNode}) {
  const [run,setRun]=useState(()=>walkthrough(mission));
  const [sources,setSources]=useState<Record<string,string>>({});
  const [shift,setShift]=useState<ReturnType<Run['submit']>>();
  useDocumentTitle(run.title+' · Private WAO practice');
  useEffect(()=>{
    document.getElementById(shift?'lw-turn':'gf-title')?.focus({preventScroll:!shift});
    if(!shift) window.scrollTo(0,0);
  },[run,shift]);
  const restart=()=>{setSources({});setShift(undefined);setRun(walkthrough(mission));};
  const ready=!!sources.A && !!sources.B;
  const {p}=run;
  return <section className="gf" aria-label="Private film night walkthrough">
    <div className="gf-scene">{children}
      <div>
        <div className="lw-label">Film night / {mission} / simulated</div>
        <h1 id="gf-title" tabIndex={-1}>{run.title}</h1>
        <p>{run.question}</p>
      </div>
    </div>
    <div className="lw-body">
      <div className="lw-pick">
        <strong>Private practice · No account or saved progress</strong>
        {['civic','community','individual'].map(m=><a key={m} href={'#/practice/'+m} aria-current={m===mission?'page':undefined}>{m[0].toUpperCase()+m.slice(1)}</a>)}
        <a href="#/">Back to the world</a>
      </div>
      {!shift && mission==='civic' && <CivicEntry/>}
      {!shift?<section className="gf-task">
        <div>
          <div className="lw-label">01 / Evidence · {p.id}</div>
          <h2>What’s the gap?</h2>
          <p>Open both fictional records. Compare the plan with its limit, then send your answer to a separate simulated checker.</p>
          <p>Nothing leaves this page. Only a mock decision can finish the exercise.</p>
        </div>
        <div>
          {['A','B'].map(id=><button key={id} className="gf-source" disabled={!!sources[id]} onClick={()=>{
            const line=run.read(id);
            setSources({...sources,[id]:line});
            requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('.gf-task button:enabled')?.focus());
          }}>{sources[id]?'Source '+id+' · '+sources[id]:<>Inspect source {id}<span aria-hidden="true">+</span></>}</button>)}
          <p role="status">{Object.values(sources).at(-1)} {ready?'Both sources inspected. Choose your finding.':Object.keys(sources).length+' of 2 inspected'}</p>
          {ready && <div className="lw-controls">
            <button className="lw-join" onClick={()=>setShift(run.submit(0))}>No gap</button>
            <button className="lw-join" onClick={()=>setShift(run.submit(p.need-p.limit))}>{p.need-p.limit} {p.unit} over</button>
          </div>}
        </div>
      </section>:<Practice shift={shift} leave={()=>{window.location.hash='#/';}}
        completion={marker=><Slip run={run} marker={marker} restart={restart}/>}/>}
    </div>
  </section>;
}
