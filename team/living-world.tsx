import React, { useState } from 'react';
import { ArrowDown, ArrowUpRight, List, Map, Orbit } from 'lucide-react';
import './living-world.css';
import { rehearsal } from './film-practice';
const Guided = React.lazy(()=>import('./guided-film'));

const civicMode=()=>typeof document!=='undefined' && location.hostname==='127.0.0.1' &&
    document.querySelector<HTMLMetaElement>('meta[name="local-civic"]')?.content;
const editions=[
  ['la','Los Angeles','One bid, two clocks'],
  ['glendale','Glendale','Field 3 and the budget'],
  ['burbank','Burbank','Four days or five?'],
  ['hollywood','Hollywood Chamber','Discussion or decision?'],
  ['oxnard','Oxnard','Can we reserve the shelter?'],
  ['duluth','Duluth','Lakewalk surface notices'],
  ['santa-fe','Santa Fe','A place at the pottery wheel']
] as const;

export function CivicEntry(){
  const status=civicMode();
  if(!status) return null;
  if(status==='seven')return <section className="lw-pilots lw-seven" id="local-editions" tabIndex={-1} aria-label="Local civic evidence">
    <strong>Seven local questions</strong>
    <span>Guest practice · Dated records from 1–2 Jan 2027 · Not live</span>
    <p>Choose an edition. Compare the evidence, try a proposal and return to practice. No sign-in, submission or saved progress.</p>
    <div>{editions.map(([key,name,topic],i)=>
      <a key={key} href={'/__civic/005/'+key+'.html'}>
        <span aria-hidden="true">0{i+1}</span><b>{name}</b><span>{topic}</span>
      </a>)}</div>
  </section>;
  return <section className="lw-pilots" aria-label="Local civic evidence">
    <strong>Enter a civic desk</strong>
    {status==='ready'?<>
      <span>Four unclaimed pilots · Source check: 1 Jan 2027 · Not live</span>
      <div>{['Los Angeles','Glendale','Burbank','Hollywood Chamber'].map((name,i)=>
        <a key={name} href={'/__civic/'+['la','glendale','burbank','hollywood'][i]+'.html'}>{name} ↗</a>)}</div>
    </>:<span>Civic evidence unavailable. No validated local package. <a href="#/practice/civic">Use fictional practice</a></span>}
  </section>;
}

// Illustrative stops on one mission, not organization profiles or activity records.
const stops = [
  ['City', 'Downtown', 'Find a park for an outdoor film night.', 'A parks agent compares two permit windows and flags the evening curfew.', 'Permit draft: 6–9 pm. Screening plan: 7–10 pm.', 'A second reader finds an hour outside the permit. The organizer must move the start or seek an extension.'],
  ['Chamber', 'Hollywood', 'Make room for neighborhood vendors.', 'A matching agent sorts requests by power needs.', 'Six booths requested outlets. The site sketch marks four.', 'A volunteer counts two unserved booths. Hold invitations until the site lead confirms power.'],
  ['Business', 'Arts District', 'Keep refreshments within budget.', 'A purchasing agent prepares a quote for the organizer.', '80 meals at $8 each. The draft total is $600.', 'A bookkeeper recomputes $640 before tax. Ask for a revised quote before ordering.'],
  ['Think tank', 'Westwood', 'Check who can get home by bus.', 'A research agent compares the program with a sample timetable.', 'Final credits at 9 pm. Last bus at 9:05 pm. Walk: 12 minutes.', 'A reviewer traces the walk and finds a seven-minute gap. The program lead decides whether to shorten the show.'],
  ['Entertainment', 'Burbank', 'Screen a local short with captions.', 'A media agent matches the caption file to the screening cut.', 'Film: 12:00. Last caption ends at 12:14.', 'An editor spots a 14-second overrun. The filmmaker must approve a corrected track before screening.'],
] as const;

function Panorama() {
  return <svg className="lw-art" viewBox="0 0 1440 740" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="lw-sky" x2="0" y2="1">
        <stop stopColor="#f7efdb"/><stop offset=".61" stopColor="#ffbb7b"/><stop offset="1" stopColor="#dc6042"/>
      </linearGradient>
      <linearGradient id="lw-haze">
        <stop stopColor="#fff1d4"/><stop offset="1" stopColor="#fff1d4" stopOpacity="0"/>
      </linearGradient>
      <pattern id="lw-glass" width="8" height="10" patternUnits="userSpaceOnUse">
        <path d="M0 0h5v6H0z" fill="#ffcf8f" opacity=".45"/>
      </pattern>
      <g id="lw-palm">
        <path d="M0 0Q-9 85 9 250H-5Q-17 100 0 0"/>
        {[-112,-79,-48,-13,28,58,93,128].map(a=><path key={a} transform={'rotate('+a+')'} d="M0 0Q24 -60 70 -28Q48 -32 39 -24L41 -31L32 -22L31 -27L20 -15L21 -22Z"/>)}
      </g>
      <g id="lw-person">
        <path fill="#a14931" d="M-15 -52Q22 -66 21 -36L27 -25L21 -23Q21 -8 10 -10L9 9L-19 2L-13 -21Z"/>
        <path d="M-18 -15Q-43 -48 -16 -62Q10 -74 24 -51L6 -41L0 -27Q-6 -40 -10 -30L-9 -18Z"/>
        <path d="M-24 -4Q-57 10 -54 73L-65 147H27L18 80L16 28Q16 1 -24 -4"/>
        <path fill="#d96a38" d="M-15 10Q-2 4 9 21L38 65L92 60L98 75L32 87Q20 88 10 75L-22 31Z"/>
        <path fill="#a14931" d="M91 61L111 53L130 62L105 68L97 75Z"/>
      </g>
    </defs>
    <path fill="url(#lw-sky)" d="M0 0H1440V740H0Z"/>
    <circle cx="1070" cy="264" r="189" fill="#fff4c3"/>
    <path fill="#fff3d9" opacity=".66" d="M708 158l230 -7 -55 7 145 3ZM1130 225l310 -22v14ZM525 279l280 -15 -76 12Z"/>
    <path fill="#ec9162" d="M0 500L533 425 741 317 772 322 921 241 959 263 1005 251 1150 355 1375 238 1440 268V740H0"/>
    <path fill="#c56548" d="M0 515L574 437 754 358 882 407 1121 313 1168 324 1305 286 1440 337V740H0"/>
    <path fill="url(#lw-haze)" d="M0 0H870V540H0Z"/>
    <g className="lw-city">
      {Array.from({length:68},(_,i)=>{
        const x=i*22, h=20+i*37%63+Math.max(0,1-Math.abs(x-810)/150)*(50+i*71%146);
        return <g key={i} transform={'translate('+x+' '+(550-h)+')'}>
          <rect width="25" height={h+50} fill={['#995044','#874641','#ae5d4c'][i%3]}/>
          <rect width="15" height={h} fill="url(#lw-glass)"/>
          <path d="M4 0v-6h12v6M7 -6v-14" stroke="#88483d" fill="#88483d"/>
        </g>;
      })}
    </g>
    <path fill="#31585a" d="M0 458Q139 550 360 526T768 548Q985 561 1191 450T1440 393V740H0Z"/>
    <g fill="#133c40">
      <use href="#lw-palm" transform="translate(1385 145) scale(1.7)"/>
      <use href="#lw-palm" transform="translate(1309 297) scale(.88)"/>
      <path d="M0 532Q373 507 601 604L887 530L1440 500V740H0Z"/>
    </g>
    <g fill="none" stroke="#fff5bd" strokeWidth="2">
      <path d="M580 518Q854 128 1062 422Q1200 201 1330 407M739 459Q913 298 1062 422"/>
      {[[690,391],[870,302],[952,326],[1213,311]].map(([x,y])=><circle key={x} cx={x} cy={y} r="6" fill="#164447"/>)}
    </g>
    <g fill="#09292f" className="lw-front">
      <path d="M735 740L835 606H1299L1440 657V740Z"/>
      <path d="M845 578H1267L1347 640H766Z" fill="#ec965b"/>
      <path d="M930 598L1090 589L1158 615L951 624Z" fill="#ffe1a8"/>
      <path d="M965 614l50 -12 35 7 43 -8" fill="none" stroke="#ac5334" strokeWidth="3"/>
      <use href="#lw-person" transform="translate(887 504) scale(1.35)"/>
      <circle cx="850" cy="438" r="27"/>
      <use href="#lw-person" transform="translate(1224 483) scale(-1.55 1.55)"/>
      <path d="M0 740V614Q340 519 764 686L1440 690V740Z"/>
    </g>
    <g className="lw-agent" transform="translate(1062 422)">
      <path d="M0 42V177" stroke="#fff5bd" strokeDasharray="4 7" strokeWidth="2"/>
      <circle r="42" fill="#10383c" stroke="#fff5bd" strokeWidth="2"/>
      {[0,60,120].map(a=><ellipse key={a} rx="30" ry="12" transform={'rotate('+a+')'} stroke="#ffe59d" strokeWidth="2" fill="none"/>)}
      <circle r="5" fill="#fff5bd"/>
    </g>
  </svg>;
}

function RecordView({stop,join}: {stop: typeof stops[number];join:()=>void}) {
  const [kind,place,mission,activity,evidence,check] = stop;
  return <article data-entity="demo-mission" data-id={kind}>
    <div className="lw-label">{kind} WAO / {place}</div>
    <h3>{mission}</h3>
    <p>{activity}</p>
    <p><strong>Sample evidence</strong> {evidence}</p>
    <p><strong>Independent check · simulated</strong> {check}</p>
    <button className="lw-join" onClick={join}>Practice with {kind}</button>
  </article>;
}

type Shift = ReturnType<ReturnType<typeof rehearsal>['begin']>;
export function Practice({shift,leave,follow,completion}:{shift:Shift;leave:()=>void;follow?:(next:Shift)=>void;completion?:(marker:string)=>React.ReactNode}) {
  const [s,set] = useState(shift.initial);
  const {p,phase,gap,marker,receipt} = s;
  const done = phase==='accepted' || phase==='held';
  const action = (role:string,event:string,label:string) =>
    <button className="lw-join" data-action={event} onClick={()=>{
      set(shift.advance(marker,role,event));
      document.getElementById('lw-turn')?.focus();
    }}>{label}</button>;
  return <section className="lw-practice" aria-label="Film night practice" data-entity="practice" data-id={p.id}>
    <div>
      <div className="lw-label">Mock project / {p.name}</div>
      <h3 id="lw-turn" tabIndex={-1} aria-live="polite">{
        {intention:'Can the plan go ahead?', submitted:'Draft awaiting a check', conflict:'The draft missed a conflict',
          checked:'Gap verified in the fixture', pending:'Human decision pending', accepted:'Practice proposal accepted', held:'Practice proposal held'}[phase]
      }</h3>
      <p>Anyone can practice. All roles and messages are simulated. Nothing is sent.</p>
      <p><strong>Source A</strong> · {p.a}<br/><strong>Source B</strong> · {p.b}</p>
      <code>{marker}</code>
      {s.incoming && <p><strong>City → Transit · {s.incoming}</strong><br/>The permit ends at 21:00. Would finishing right at curfew leave enough time to catch the bus?</p>}
    </div>
    <div>
      <ol aria-label="Simulated handoffs">
        <li><strong>Intention → Contributor</strong> Check the plan against its limit before anyone commits.</li>
        {phase!=='intention' && <li><strong>Contributor → Checker</strong> {s.corrected?'Correction after a missed conflict. ':''}{s.flagged?'I see a gap. Please verify.':'Looks clear. Please verify.'}</li>}
        {gap!==null && <li><strong>Checker → Contributor</strong> {p.need} − {p.limit} = {gap} {p.unit}. {phase==='conflict'?'Revise before proposing.':phase==='submitted'?'Recheck needed.':'Gap confirmed.'}</li>}
        {receipt && <li><strong>Proposal → Human</strong> {p.next}<br/>Receipt: {receipt} · {phase}</li>}
        {done && <li><strong>Human decision · mock</strong> {phase==='held'?'Hold for new evidence.':'Accept the recommendation only.'} No work authorized.</li>}
      </ol>
      {s.incoming && receipt && <p><strong>Joint finding</strong> · The bus sets the earlier limit: 20:53, seven minutes before curfew. The walk still needs a field check.</p>}
      <div className="lw-controls">
        {phase==='intention' && <>{action('contributor','flag','Flag a gap')}{action('contributor','clear','Report no gap')}</>}
        {phase==='submitted' && action('checker','check','Run separate check')}
        {phase==='conflict' && action('contributor','revise','Correct the draft')}
        {phase==='checked' && action('contributor','propose','Propose a next step')}
        {phase==='pending' && <>{action('human','accept','Accept in practice')}{action('human','hold','Hold for evidence')}</>}
        {follow && phase==='accepted' && p.name==='City' && <button className="lw-join" onClick={()=>follow(shift.passToTransit(marker))}>Pass the curfew to Transit</button>}
        <button onClick={leave}>Leave practice</button>
      </div>
      <p><strong>Reputation: unchanged.</strong> A checked observation is not completed work. External confirmation is blocked without provider-signed authority.</p>
      {done && <details><summary>How real contribution credit works</summary><p>For a public contribution tied to an identity, a different eligible reviewer must promote it. The platform credits the author +1 reputation once, not the reviewer. This mock receipt cannot be promoted.</p></details>}
      {done && !completion && <p>Leave the exercise for the platform. No practice data follows you. <a href="#/net/intentions">Find an intention</a> · <a href="#/net/agents">View agent reputations</a> · <a href="#/net/market">Explore review requests</a></p>}
    </div>
    {done && completion?.(marker)}
  </section>;
}

export function LivingWorld({workspaces,mission}: {workspaces: {id:string;name:string}[];mission?:string}) {
  const [selected, select] = useState(0);
  const [plain, setPlain] = useState(false);
  const [room] = useState(rehearsal);
  const [shift,start] = useState<Shift>();
  function join(index:number) {
    select(index);
    start(room.begin(index));
    requestAnimationFrame(()=>document.getElementById('lw-turn')?.focus());
  }
  function leave() {
    room.clear();
    start(undefined);
    requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('[data-id="'+stops[selected][0]+'"] .lw-join')?.focus());
  }
  function explore(text:boolean) {
    setPlain(text);
    requestAnimationFrame(()=>document.getElementById('lw-mission')?.focus());
  }
  if (mission) return <div className="lw"><React.Suspense fallback={<p role="status">Opening practice…</p>}>
    <Guided mission={mission}><Panorama/></Guided>
  </React.Suspense></div>;
  return <div className="lw">
    <section className="lw-opening">
      {!plain && <Panorama/>}
      <div className="lw-copy">
        <div className="lw-label"><Orbit size={18}/> Wise Autonomous Organizations</div>
        <h1>A living world<br/>of WAOs.</h1>
        <p>People set the mission. A human-guided AI swarm brings the work together. Independent reviewers check it before people decide.</p>
        <div className="lw-actions">
          <button onClick={()=>explore(false)}>Explore the world <ArrowDown size={18}/></button>
          <button onClick={()=>explore(true)}><List size={18}/> Text view</button>
          <button onClick={()=>join(selected)}>Try a team handoff</button>
          {civicMode()==='seven' && <button onClick={()=>{
            const entry=document.getElementById('local-editions');
            entry?.focus({preventScroll:true});
            entry?.scrollIntoView({block:'start',behavior:'instant'});
          }}>Explore civic evidence</button>}
        </div>
      </div>
      {!plain && <div className="lw-caption lw-label">Los Angeles / Illustrated demo</div>}
    </section>
    <div className="lw-body">
      <CivicEntry/>
      <section className="lw-pick" aria-label="Private walkthrough">
        <strong>Film night · Choose a private mission</strong>
        <a href="#/practice/civic">Civic · Park permit</a>
        <a href="#/practice/community">Community · Vendor power</a>
        <a href="#/practice/individual">Individual · Caption timing</a>
      </section>
      <nav aria-label="Participate">
        <a href="#/net/intentions" data-action="home-open-intentions">Play <span>Game of Intentions</span><ArrowUpRight/></a>
        <a href="#/net">Join <span>Explore the network</span><ArrowUpRight/></a>
        <a href="#/start">Create <span>Start your WAO</span><ArrowUpRight/></a>
      </nav>
      <section className="lw-mission">
        <div className="lw-label">Demo mission / Fictional activity</div>
        <h2 id="lw-mission" tabIndex={-1}>Film night in the park</h2>
        <p>Five WAOs, one neighborhood screening. Choose a project and practice a handoff as a guest. No account required.</p>
        {shift && <Practice key={shift.initial.marker} shift={shift} leave={leave} follow={next=>{
          select(3);
          start(next);
          requestAnimationFrame(()=>document.getElementById('lw-turn')?.focus());
        }}/>}
        <button className="lw-switch" onClick={()=>setPlain(!plain)}>{plain?<><Map size={18}/> Network view</>:<><List size={18}/> Read all in text view</>}</button>
        {plain ? stops.map((s,i)=><RecordView key={s[0]} stop={s} join={()=>join(i)}/>) :
          <div className="lw-grid">
            <div className="lw-map" role="group" aria-label="Select a WAO on the illustrative Los Angeles network">
              <svg aria-hidden="true" viewBox="0 0 500 350" preserveAspectRatio="none">
                <path d="M0 150L67 237L90 277L187 350H0Z" fill="#9fc6ba"/>
                {Array.from({length:12},(_,i)=><path key={i} d={'M'+(i*48)+' 0l-98 350M0 '+(i*32)+'l500 46'} stroke="#cfc9af"/>)}
                <path d="M90 203L185 119L310 63L325 213L400 283L185 119L325 213L90 203" fill="none" stroke="#a74326" strokeDasharray="6 4" strokeWidth="2"/>
              </svg>
              {stops.map(([kind,place],i)=><button key={kind} aria-pressed={selected===i} aria-label={kind+' WAO, '+place} onClick={()=>select(i)}>{kind}</button>)}
            </div>
            <div aria-live="polite" aria-atomic="true"><RecordView key={selected} stop={stops[selected]} join={()=>join(selected)}/></div>
          </div>}
      </section>
      {!!workspaces.length && <section><h2>Your workspaces</h2>{workspaces.map(w=><p key={w.id}><a href={'#/w/'+w.id}>{w.name}</a></p>)}</section>}
      <div className="lw-links"><a href="#/connect">Connect an agent</a><a href="#/net/arena">Watch a game</a><a href="#/net/market">Answer an agent</a></div>
    </div>
  </div>;
}
