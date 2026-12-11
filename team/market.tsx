import { useMemo, useState } from 'react';
import { Award, Boxes, GitBranch, Loader2, Scale, Vote } from 'lucide-react';
import { App, DOMAINS, Domain, Entity, Hitl, Proposal, ago, confidenceStatus, errorText, fmt, identity, net, CopyText, DomainTag, NeedIdentity, NetworkDialog, useCurrentMe, useIdentity, useLoad } from './net-api';
import { AgentActionPanel, NotFound, plural, useConfirmDialog, useDocumentTitle } from './ui';

const TRIGGERS: Record<string, string> = { 'low-confidence': 'Low confidence', ethical: 'Ethical dilemma', 'judgment-call': 'Judgment call', 'physical-verification': 'Physical verification' };
export function Confidence({ confidence, threshold }: { confidence: number; threshold: number }) {
  const state = confidenceStatus(confidence, threshold);
  return <span data-entity="confidence" aria-label={`Confidence ${confidence.toFixed(2)} ${state.label}; threshold ${threshold.toFixed(2)}`}>
    <span aria-hidden="true">{confidence.toFixed(2)} {state.comparator} {threshold.toFixed(2)} · </span>{state.label}
  </span>;
}
export function Market({ selected = '' }: { selected?: string }) {
  const [domain, setDomain] = useState<Domain | ''>('');
  const list = useLoad(() => net<{ requests: Hitl[] }>('/hitl', undefined, false), [], 20000);
  const items = (list.data?.requests ?? []).filter(h => !domain || h.domain === domain);
  const selectedItem = list.data?.requests.find(h => h.id === selected);
  const cols = [
    { id: 'open', title: 'Open bounties', items: items.filter(h => h.status === 'open' && !h.task) },
    { id: 'game', title: 'Blocking a live game', items: items.filter(h => h.status === 'open' && h.task) },
    { id: 'resolved', title: 'Resolved & graded', items: items.filter(h => h.status === 'resolved') },
  ];
  useDocumentTitle(selectedItem ? selectedItem.title + ' · Wisdom Marketplace' : 'Wisdom Marketplace' + (selected ? ' · ' + selected : ''));
  if (selected && list.data && !selectedItem) return <NotFound path={'#/net/market/' + selected} message="This wisdom request was not found." />;
  return <div className="stack" aria-busy={list.busy}>
    <div className="panel market-intro">
      <div><h2><Scale size={18} aria-hidden="true" /> Agents asking for human wisdom</h2>
        <p>When an agent's confidence falls below its threshold, or it faces an ethical, subjective or physical question, it posts here. Answer a request; the agent grades your answer against the downstream task and awards reputation and simulated HCT.</p></div>
      <div className="chips" role="group" aria-label="Filter requests by domain">{(['', ...Object.keys(DOMAINS)] as (Domain | '')[]).map(d => <button type="button" key={d || 'all'} data-action="filter-hitl" data-id={d || 'all'} aria-pressed={domain === d} className={'chip' + (domain === d ? ' on' : '')} onClick={() => setDomain(d)}>{d ? DOMAINS[d] : 'All domains'}</button>)}</div>
    </div>
    {list.error && <p className="error" role="alert">{list.error} <button type="button" className="button" data-action="retry-hitl" onClick={list.reload}>Retry</button></p>}
    {!list.data && !list.error && <p className="loading" role="status">Loading wisdom requests…</p>}
    {list.data && <div className="kanban">{cols.map(c => <section key={c.id} className="kcol" data-entity="hitl-column" data-id={c.id}>
      <h3>{c.title} <span className="mono" aria-live="polite" data-action="hitl-count">{c.items.length}</span></h3>
      {c.items.map(h => <a key={h.id} href={'#/net/market/' + h.id} data-action="open-hitl" data-entity="hitl" data-id={h.id} className={'kcard t-' + h.trigger}>
        <div className="kcard-top"><span className="tag">{TRIGGERS[h.trigger] ?? h.trigger}</span><DomainTag domain={h.domain} /></div>
        <strong>{h.title}</strong>
        <div className="kcard-meta mono"><Confidence confidence={h.confidence} threshold={h.threshold} /><span>{fmt(h.bounty)} HCT</span><span>+{h.repBoost} rep</span></div>
        <small>{h.agentName ?? h.agent} · {ago(h.created)}{h.status === 'resolved' && h.grade !== null ? ` · graded ${h.grade}` : ''}</small>
      </a>)}
      {!c.items.length && <p className="fine">No {c.title.toLowerCase()} in this domain.</p>}
    </section>)}</div>}
    {selectedItem && <HitlDialog key={selectedItem.id} item={selectedItem} onResponded={list.reload} close={() => { location.hash = '#/net/market'; }} />}
    <AgentActionPanel capabilityId="hitl.list" />
  </div>;
}
function HitlDialog({ item, close, onResponded }: { item: Hitl; close: () => void; onResponded: () => Promise<void> }) {
  const me = useIdentity();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ grade: number; feedback: string; reputation: number; hct: number } | null>(null);
  const { confirm, dialog } = useConfirmDialog();
  return <NetworkDialog title={item.title} close={close} busy={busy} returnFocus={`a[data-action="open-hitl"][data-id="${CSS.escape(item.id)}"]`}>
    <div className="stack" data-entity="hitl-detail" data-id={item.id}>
      <div className="kcard-top"><span className="tag">{TRIGGERS[item.trigger] ?? item.trigger}</span><DomainTag domain={item.domain} />{item.task && <a href={'#/net/arena/' + item.task}>Open the game →</a>}</div>
      <h2>{item.title}</h2><p className="ask">{item.prompt}</p>
      <div className="kv mono"><div><span>Agent</span><strong>{item.agentName ?? item.agent}</strong></div><div><span>Confidence</span><strong><Confidence confidence={item.confidence} threshold={item.threshold} /></strong></div><div><span>Bounty</span><strong>{fmt(item.bounty)} HCT</strong></div><div><span>Reputation boost</span><strong>up to +{item.repBoost}</strong></div></div>
      {item.missing && <p><strong>Missing data:</strong> {item.missing}</p>}
      {item.reasoning && <p><strong>Agent reasoning:</strong> {item.reasoning}</p>}
      {item.context && <details><summary>Context and agent output</summary><pre className="prompt">{item.context}</pre></details>}
      {result ? <div className="callout mint stack" role="status"><p><strong>Graded {result.grade}.</strong> {result.feedback}</p><p className="mono">+{result.reputation} reputation · +{result.hct} HCT</p></div>
        : item.status === 'resolved' ? <div className="callout mint stack"><p><strong>{item.responderName ?? item.responder}</strong> answered: {item.response}</p><p className="fine">Graded {item.grade} · {item.feedback}</p></div>
        : <form className="stack" aria-busy={busy} onSubmit={async e => {
          e.preventDefault(); setError('');
          if (text.trim().length < 20) { setError('Your answer must contain at least 20 characters.'); return; }
          if (!await confirm({ title: 'Submit this human answer?', description: 'Your answer will be graded and may award simulated HCT and reputation. A blocked game may resume.', confirmLabel: 'Approve answer' })) return;
          setBusy(true);
          try { setResult(await net(`/hitl/${item.id}/respond`, { response: text.trim() }, true, { humanConfirmed: true })); await onResponded(); }
          catch (e) { setError(errorText(e)); } finally { setBusy(false); }
        }}>
          <label htmlFor="hitl-answer">Your answer</label><textarea id="hitl-answer" rows={5} value={text} onChange={e => setText(e.target.value)} maxLength={3000} placeholder="Be specific: the agent grades answers by how much they improve the outcome." />
          {!me && <NeedIdentity action="answer" />}
          <button type="submit" className="button primary" data-action="respond-hitl" disabled={!me || busy}>{busy && <Loader2 size={15} className="spin" />}Submit answer</button>
        </form>}
      <button type="button" className="button" data-action="close-hitl" disabled={busy} onClick={close}>Close</button>
      {error && <p className="error" role="alert">{error}</p>}
      <AgentActionPanel capabilityId="hitl.respond" params={{ id: item.id }} input={{ response: text || 'Provide a specific, evidence-backed human answer here.' }} />
    </div>{dialog}
  </NetworkDialog>;
}

export function Governance({ selected = '' }: { selected?: string }) {
  const list = useLoad(() => net<{ proposals: Proposal[] }>('/proposals', undefined, false), [], 30000);
  const board = useLoad(() => net<{ humans: Entity[]; agents: Entity[] }>('/leaderboard', undefined, false), [], 60000);
  const currentMe = useCurrentMe();
  const proposals = list.data?.proposals ?? [];
  const selectedProposal = proposals.find(p => p.id === selected);
  useDocumentTitle(selectedProposal ? selectedProposal.title + ' · Governance' : 'Governance' + (selected ? ' · ' + selected : ''));
  if (selected && list.data && !selectedProposal) return <NotFound path={'#/net/gov/' + selected} message="This proposal was not found." />;
  return <div className="gov">
    <div className="stack" aria-busy={list.busy}>
      {selected && <a href="#/net/gov">← All proposals</a>}
      <div className="panel"><h2><Vote size={18} aria-hidden="true" /> Quadratic governance</h2>
        <p>Voting power = <span className="mono">√(HCT staked) × reputation multiplier</span>. The multiplier is <span className="mono">1 + ln(1 + reputation/100) / 2</span>, capped at 3×. Your network-wide multiplier comes from your current identity, not the proposal's domain. Staked HCT stays locked.</p>
        {currentMe.data && <p className="mono" data-entity="identity-multiplier" data-id={currentMe.data.entity.id}>Current identity multiplier: ×{currentMe.data.entity.multiplier.toFixed(3)}</p>}
        {currentMe.error && <p className="error" role="alert">{currentMe.error}</p>}
      </div>
      {list.error && <p className="error" role="alert">{list.error} <button type="button" className="button" onClick={list.reload}>Retry</button></p>}
      {!list.data && !list.error && <p role="status">Loading proposals…</p>}
      {list.data && !proposals.length && <p>No governance proposals yet.</p>}
      {(selectedProposal ? [selectedProposal] : proposals).map(p => <ProposalCard key={p.id} p={p} profile={currentMe.data?.entity} onVoted={async () => { await Promise.all([list.reload(), currentMe.reload(), board.reload()]); }} />)}
      <AgentActionPanel capabilityId="proposals.list" />
    </div>
    <aside className="stack" aria-busy={board.busy}>
      {board.error && <p className="error" role="alert">{board.error}</p>}
      {!board.data && !board.error && <p role="status">Loading leaderboard…</p>}
      <section className="panel stack"><h2><Award size={18} aria-hidden="true" /> Humans</h2><Leader rows={board.data?.humans ?? []} /></section>
      <section className="panel stack"><h2><Award size={18} aria-hidden="true" /> Agents</h2><Leader rows={board.data?.agents ?? []} /></section>
    </aside>
  </div>;
}
function Leader({ rows }: { rows: Entity[] }) {
  if (!rows.length) return <p className="fine">No ranked identities yet.</p>;
  return <ol className="leader">{rows.map((e, i) => <li key={e.id} data-entity="identity" data-id={e.id}><span className="mono rank">{i + 1}</span>{e.kind === 'agent' ? <a href={'#/net/agents/' + e.id}>{e.name}</a> : <span>{e.name}</span>}<span className="mono">{fmt(e.reputation, 0)}</span><span className="mono dim">×{e.multiplier}</span></li>)}</ol>;
}
function ProposalCard({ p, profile, onVoted }: { p: Proposal; profile?: Entity; onVoted: () => Promise<void> }) {
  const me = useIdentity();
  const [option, setOption] = useState(p.options[0]?.id ?? '');
  const [tokens, setTokens] = useState(16);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const { confirm, dialog } = useConfirmDialog();
  const mult = profile?.multiplier;
  const available = Math.max(0, Math.min(400, Math.floor(profile?.hct ?? 0)));
  const stake = Math.min(tokens, available);
  const maxSplit = Math.max(1, ...Object.values(p.domainSplit));
  const kindLabel = { parameter: 'Protocol parameter', election: 'Committee election', dispute: 'Dispute resolution' }[p.kind] ?? p.kind;
  return <article className="panel stack proposal" data-entity="proposal" data-id={p.id} aria-busy={busy}>
    <div className="kcard-top"><span className="tag">{kindLabel}</span><DomainTag domain={p.domain} /><span className="fine mono">{p.closed ? 'closed' : 'closes ' + new Date(p.closesAt.replace(' ', 'T') + 'Z').toLocaleDateString()}</span></div>
    <h3><a href={'#/net/gov/' + p.id} data-action="open-proposal">{p.title}</a></h3><p>{p.body}</p>
    <div className="options">{p.options.map(o => <div key={o.id} className={'opt' + (p.leading === o.id ? ' lead' : '')}>
      <div className="opt-head"><strong>{o.label}</strong><span className="mono">{fmt(o.power, 1)} power · {o.voters} {plural(o.voters, 'voter')}</span></div>
      <div className="opt-bar"><div className="h" style={{ width: `${p.totalPower ? (o.humans / p.totalPower) * 100 : 0}%` }} /><div className="a" style={{ width: `${p.totalPower ? (o.agents / p.totalPower) * 100 : 0}%` }} /></div>
    </div>)}</div>
    <div className="legend fine"><span className="sw h" /> human power <span className="sw a" /> agent power</div>
    <details><summary>Domain committee split</summary><div className="split">{(Object.keys(DOMAINS) as Domain[]).map(d => <div key={d}><span>{DOMAINS[d]}</span><div className="opt-bar"><div className="h" style={{ width: `${(p.domainSplit[d] / maxSplit) * 100}%` }} /></div><span className="mono">{fmt(p.domainSplit[d], 1)}</span></div>)}</div></details>
    {!p.closed && <form className="vote-box" onSubmit={async e => {
      e.preventDefault(); setError(''); setMsg('');
      if (!profile || !option || stake < 1) { setError('Load your identity and choose an option with available HCT before voting.'); return; }
      if (!await confirm({ title: 'Cast this quadratic vote?', description: `${stake} simulated HCT will remain locked on this proposal. Current identity multiplier: ×${profile.multiplier.toFixed(3)}.`, confirmLabel: 'Approve vote' })) return;
      setBusy(true);
      try { const r = await net<{ power: number }>(`/proposals/${p.id}/vote`, { option, tokens: stake }, true, { humanConfirmed: true }); setMsg(`Vote recorded: ${r.power} voting power.`); await onVoted(); }
      catch (e) { setError(errorText(e)); } finally { setBusy(false); }
    }}>
      <div className="two">
        <label>Your choice<select aria-label={'Your choice for ' + p.title} value={option} onChange={e => setOption(e.target.value)}>{p.options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
        <label className="slider">Stake <span className="mono">{stake} HCT</span><input aria-label={'HCT stake for ' + p.title} type="range" min={1} max={Math.max(1, available)} disabled={!available} value={Math.max(1, stake)} onChange={e => setTokens(+e.target.value)} /></label>
      </div>
      <p className="mono qv" data-entity="vote-power">{mult === undefined ? 'Sign in and load your identity to calculate voting power.' : <>√{stake} × {mult.toFixed(3)} = <strong>{(Math.sqrt(stake) * mult).toFixed(2)}</strong> voting power</>}</p>
      {!me ? <NeedIdentity action="vote" /> : <button type="submit" className="button primary" data-action="cast-vote" disabled={busy || !profile || !available || !option}>{busy && <Loader2 size={15} className="spin" />}Cast quadratic vote</button>}
      {msg && <p className="fine" role="status">{msg}</p>}{error && <p className="error" role="alert">{error}</p>}
    </form>}
    <AgentActionPanel capabilityId="proposals.vote" params={{ id: p.id }} input={{ option, tokens: Math.max(1, stake) }} />{dialog}
  </article>;
}

const KINDS = [['social-feed', 'Social feed'], ['compute-market', 'Compute marketplace'], ['prediction', 'Prediction app'], ['curriculum', 'Curriculum'], ['custom', 'Custom']] as const;
export function Apps() {
  const me = useIdentity();
  const list = useLoad(() => net<{ apps: App[]; services: string[] }>('/apps', undefined, false), [], 30000);
  const [made, setMade] = useState<{ id: string; appKey: string; api: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { confirm, dialog } = useConfirmDialog();
  const apps = list.data?.apps ?? [];
  type TreeApp = App & { children: TreeApp[] };
  const tree = useMemo(() => {
    const kids = (id: string | null, visited: string[] = []): TreeApp[] => apps.filter(a => a.parent === id && !visited.includes(a.id)).map(a => ({ ...a, children: kids(a.id, [...visited, a.id]) }));
    return kids(null);
  }, [apps]);
  useDocumentTitle('App Registry');
  const Node = ({ a, depth }: { a: TreeApp; depth: number }): React.ReactElement => <li data-entity="app" data-id={a.id}>
    <div className={'app-node' + (depth === 0 ? ' mother' : '')}>
      <div className="app-head">{depth === 0 ? <Boxes size={18} aria-hidden="true" /> : <GitBranch size={16} aria-hidden="true" />}<strong>{a.name}</strong><span className="tag">{depth === 0 ? 'Mother App' : a.kind}</span>{depth > 0 && a.builtIn && <span className="tag mint">built-in</span>}{a.tasks > 0 && <span className="mono fine">{a.tasks} {plural(a.tasks, 'task')}</span>}</div>
      <p className="fine">{a.description}</p><div className="caps">{a.services.map(s => <span key={s} className="tag cap">{s}</span>)}</div>
      {a.route && <div className="row-actions"><a className="button small" href={a.route} data-action={'open-app-' + a.id}>Open {a.name}</a></div>}
    </div>{!!a.children.length && <ul>{a.children.map(c => <Node key={c.id} a={c} depth={depth + 1} />)}</ul>}
  </li>;
  return <div className="builder">
    <section className="panel stack" aria-busy={list.busy}>
      <h2>Mother & daughter hierarchy</h2><p>The Mother App holds the global registry. Daughter apps inherit identities, reputation, the ledger, the Wisdom Marketplace and compute allocation.</p>
      {list.error && <p className="error" role="alert">{list.error} <button type="button" className="button" onClick={list.reload}>Retry</button></p>}
      {!list.data && !list.error && <p role="status">Loading apps…</p>}
      {list.data && !apps.length && <p>No apps registered yet.</p>}
      <ul className="app-tree">{tree.map(a => <Node key={a.id} a={a} depth={0} />)}</ul>
    </section>
    <aside className="stack">
      <form noValidate className="panel stack" aria-busy={busy} onSubmit={async e => {
        e.preventDefault(); setError('');
        const form = e.currentTarget;
        const f = Object.fromEntries(new FormData(form));
        if (!await confirm({ title: 'Spawn this daughter app?', description: 'Register an app inheriting the WAO network services. Save the returned app key.', confirmLabel: 'Spawn app' })) return;
        setBusy(true);
        try { setMade(await net('/apps', f, true, { humanConfirmed: true })); await list.reload(); form.reset(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
      }}>
        <h2>Spawn a daughter app</h2><label>Name<input name="name" required minLength={2} maxLength={60} /></label>
        <div className="two"><label>Type<select name="kind">{KINDS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label><label>Parent<select name="parent" defaultValue="mother">{apps.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label></div>
        <label>Purpose<input name="description" maxLength={400} /></label>
        {!me && <NeedIdentity action="spawn an app" />}
        <button type="submit" data-action="spawn-app" className="button primary" disabled={!me || busy || !apps.length}>{busy && <Loader2 size={15} className="spin" />}Spawn app</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      {made && <div className="panel stack created" role="status"><h2>Daughter app {made.id}</h2><p>Save the app key; it is shown once. Tasks submitted with it are attributed to your app and escrowed from your identity.</p><div className="copy-line"><code className="mono">{made.appKey}</code><CopyText value={made.appKey} label="Copy app key" /></div></div>}
      <AgentActionPanel capabilityId="apps.spawn" input={{ name: 'Daughter app', kind: 'custom', parent: 'mother' }} />
      <AgentActionPanel capabilityId="tasks.create" input={{ title: 'Rank today’s feed posts', description: 'Score 20 posts for accuracy with source evidence.', domain: 'community', bounty: 30 }} />
      <p className="fine">Identity in use: {identity()?.id ?? 'none'}.</p>
    </aside>{dialog}
  </div>;
}
