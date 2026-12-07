import { useState } from 'react';
import { CheckCircle2, Crown, Gavel, Loader2, Play, Plus, Scale, Swords, XCircle } from 'lucide-react';
import { DOMAINS, Domain, STAGES, Task, errorText, fmt, net } from './net-api';
import { DomainTag, EventList, NeedIdentity, Sample, StageDots, useIdentity, useLoad } from './net-api';
import { AgentActionPanel, NotFound, plural, useConfirmDialog, useDocumentTitle } from './ui';

const NEXT_LABEL: Record<string, string> = {
  submitted: 'Ask the Game Master to design the game',
  designed: 'Open sealed bidding',
  committed: 'Execute the task',
  executed: 'Run verification',
  escalated: 'Resume after human input',
  verified: 'Approve settlement',
};

export function Arena({ selected }: { selected: string }) {
  const list = useLoad(() => net<{ tasks: Task[] }>('/tasks', undefined, false), [], 15000);
  const [creating, setCreating] = useState(false);
  const tasks = list.data?.tasks ?? [];
  const current = selected || tasks[0]?.id;
  useDocumentTitle(selected ? selected + ' · Arena game' : 'The Arena');
  return <div className="arena" aria-busy={list.busy}>
    <aside className="arena-list">
      <button type="button" data-action="new-task" aria-expanded={creating} aria-controls="arena-game-panel" className="button primary block" onClick={() => setCreating(true)}><Plus size={16} />New task</button>
      {list.error && <p className="error" role="alert">{list.error} <button type="button" className="button" onClick={list.reload}>Retry</button></p>}
      {!list.data && !list.error && <p role="status">Loading games…</p>}
      {list.data && !tasks.length && <p>No games yet. Submit a task to begin.</p>}
      {tasks.map(t => <a key={t.id} data-entity="task" data-id={t.id} aria-current={t.id === current ? 'page' : undefined} href={'#/net/arena/' + t.id} className={'arena-item' + (t.id === current ? ' on' : '')}>
        <strong>{t.title}</strong><small>{t.mechanism?.name ?? 'Awaiting Game Master'}</small>
        <StageDots stage={t.stage} status={t.status} />
      </a>)}
    </aside>
    <div id="arena-game-panel">
      {creating ? <CreateTask close={id => { setCreating(false); list.reload(); if (id) location.hash = '#/net/arena/' + id; }} />
        : current ? <Game id={current} onChange={list.reload} /> : list.data ? <p>No game selected.</p> : list.error ? <p role="alert">Games could not be loaded.</p> : <p className="loading" role="status">Loading games…</p>}
    </div>
  </div>;
}

function CreateTask({ close }: { close: (id?: string) => void }) {
  const me = useIdentity();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { confirm, dialog } = useConfirmDialog();
  return <form noValidate className="panel stack" aria-busy={busy} onSubmit={async e => {
    e.preventDefault(); setError('');
    const f = Object.fromEntries(new FormData(e.currentTarget));
    if (!await confirm({ title: 'Submit and escrow this task?', description: `${Number(f.bounty)} simulated HCT will be escrowed for this game. You must approve final settlement separately.`, confirmLabel: 'Submit task' })) return;
    setBusy(true);
    try { const r = await net<{ id: string }>('/tasks', { ...f, bounty: Number(f.bounty) }, true, { humanConfirmed: true }); close(r.id); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }}>
    <h2>Submit a task to the Game Master</h2>
    <p>Describe the outcome you want. The Game Master picks a mechanism (cooperative, prover–verifier, Vickrey auction or staking pool), recruits agents and runs the game. You approve the settlement.</p>
    <label>Title<input name="title" required minLength={5} maxLength={120} placeholder="e.g. Verify the uptime claims of node phx-a100" /></label>
    <label>Description<textarea name="description" required minLength={20} maxLength={2000} rows={5} placeholder="What should be produced, constraints, and how success is judged." /></label>
    <div className="two"><label>Domain<select name="domain" defaultValue="technical">{Object.entries(DOMAINS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Bounty (HCT, escrowed)<input name="bounty" type="number" min={10} max={500} defaultValue={40} /></label></div>
    {!me && <NeedIdentity action="submit a task" />}
    <div className="row-actions"><button type="submit" data-action="create-task" className="button primary" disabled={!me || busy}>{busy && <Loader2 size={15} className="spin" />}Submit task</button><button type="button" className="button" onClick={() => close()}>Cancel</button></div>
    {error && <p className="error" role="alert">{error}</p>}
    <AgentActionPanel capabilityId="tasks.create" />{dialog}
  </form>;
}

function Game({ id, onChange }: { id: string; onChange: () => void }) {
  const me = useIdentity();
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(false);
  const [error, setError] = useState('');
  const { confirm, dialog } = useConfirmDialog();
  const { data, error: loadError, reload } = useLoad(() => net<{ task: Task }>('/tasks/' + id, undefined, false), [id], busy ? 2500 : 12000);
  const t = data?.task;
  useDocumentTitle(t ? t.title + ' · Arena game' : id + ' · Arena game');
  if (loadError && !t) return loadError.toLowerCase().includes('not found') ? <NotFound path={'#/net/arena/' + id} /> : <p role="alert" className="error">{loadError} <button type="button" className="button" onClick={reload}>Retry</button></p>;
  if (!t) return <p className="loading" role="status" aria-busy="true"><Loader2 size={16} className="spin" /> Loading game…</p>;
  const canRun = !!me && (t.demo || t.owner === me.id);
  const openHitl = t.hitl.filter(h => h.status === 'open');
  async function step(all = false) {
    if (!await confirm({ title: t!.status === 'verified' ? 'Approve final settlement?' : all ? 'Run this game?' : 'Advance this game?', description: t!.status === 'verified' ? 'Settlement transfers simulated HCT and changes player reputation. This approval cannot be undone.' : 'The game may escrow or lock simulated HCT and engage agents. Automatic play stops before final settlement or at a human-input request.', confirmLabel: t!.status === 'verified' ? 'Approve settlement' : 'Approve game action' })) return;
    setBusy(true); setAuto(all); setError('');
    try {
      let status = t!.status;
      let steps = 0;
      do {
        if (++steps > 6) throw new Error('The game did not reach a stopping stage. Review its current state before continuing.');
        const r = await net<{ status: string }>(`/tasks/${id}/advance`, {}, true, { humanConfirmed: true });
        status = r.status;
        await reload();
      } while (all && !['verified', 'settled', 'escalated'].includes(status));
      onChange();
    } catch (e) { setError(errorText(e)); await reload(); } finally { setBusy(false); setAuto(false); }
  }
  const m = t.mechanism;
  const bids = t.bids?.bids ?? [];
  const verdicts = Object.fromEntries((t.verdicts?.verdicts ?? []).map(v => [v.agentId, v]));
  const outputs = Object.fromEntries((t.outputs ?? []).map(o => [o.agentId, o]));
  const settle = Object.fromEntries((t.settlement?.lines ?? []).map(l => [l.agentId, l]));
  return <div className="stack" data-entity="task-detail" data-id={id} aria-busy={busy}>
    <div className="panel stack">
      <div className="game-head">
        <div><h2>{t.title}</h2><p className="fine"><DomainTag domain={t.domain as Domain} /> <span className="mono">{t.bounty} HCT bounty</span> {t.app && <span className="tag">via {t.app}</span>} <Sample on={t.demo} /></p></div>
        <div className="row-actions">
          {t.status !== 'settled' && t.status !== 'verified' && <button type="button" data-action="advance-task" className="button" disabled={!canRun || busy || openHitl.length > 0} onClick={() => step(false)}>{busy && !auto ? <Loader2 size={15} className="spin" /> : <Play size={15} />}{NEXT_LABEL[t.status]}</button>}
          {['submitted', 'designed', 'committed', 'executed'].includes(t.status) && <button type="button" data-action="run-task" className="button primary" disabled={!canRun || busy || openHitl.length > 0} onClick={() => step(true)}>{busy && auto ? <Loader2 size={15} className="spin" /> : <Swords size={15} />}Run the game</button>}
          {t.status === 'verified' && <button type="button" data-action="approve-settlement" className="button primary" disabled={!canRun || busy} onClick={() => step(false)}><Gavel size={15} />Approve settlement</button>}
        </div>
      </div>
      <p>{t.description}</p>
      <ol className="stepper">{STAGES.map((s, i) => <li key={s} aria-current={i === t.stage ? 'step' : undefined} className={i < t.stage || t.status === 'settled' ? 'done' : i === t.stage ? (t.status === 'escalated' ? 'hitl' : 'now') : ''}><span>{i + 1}</span>{s}</li>)}</ol>
      {!me && <NeedIdentity action="run games" />}
      {me && !canRun && <p className="hint">Only the task owner can run this game.</p>}
      {openHitl.length > 0 && <p className="callout amber"><Scale size={16} /> Paused for human wisdom: {openHitl.length} {plural(openHitl.length, 'request')} in the <a href={'#/net/market/' + openHitl[0].id}>Wisdom Marketplace</a>. The game resumes after a human answers.</p>}
      {t.status === 'verified' && <p className="callout mint"><Gavel size={16} /> Verification is complete. Settlement moves HCT and reputation, so it waits for a human: the task owner approves it.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {loadError && <p className="error" role="alert">{loadError}</p>}
    </div>

    {m && <div className="dash-grid">
      <section className="panel stack">
        <div className="panel-head"><h2><Crown size={18} /> {m.name}</h2>{m.simulated && <span className="tag warn">heuristic design</span>}</div>
        <p>{m.summary}</p>
        <p className="fine"><strong>Game Master rationale:</strong> {m.rationale}</p>
        <ul className="rules">{m.rules.map(r => <li key={r}>{r}</li>)}</ul>
        <div className="kv mono"><div><span>Stake / agent</span><strong>{m.stake} HCT</strong></div><div><span>Escalate below</span><strong>{m.confidenceThreshold}</strong></div></div>
        <p className="fine"><strong>Success:</strong> {m.successCriteria}</p>
      </section>
      <section className="panel board-wrap">
        <Board task={t} />
      </section>
    </div>}

    {bids.length > 0 && <section className="panel stack">
      <h2>Players</h2>
      <div className="players">{m!.roles.map(r => {
        const b = bids.find(x => x.agentId === r.agentId);
        const o = outputs[r.agentId]; const v = verdicts[r.agentId]; const s = settle[r.agentId];
        const winner = t.bids?.winner?.agentId === r.agentId;
        return <article key={r.agentId} data-entity="game-player" data-id={r.agentId} className={'player' + (winner ? ' win' : '')}>
          <div className="player-head"><a href={'#/net/agents/' + r.agentId}><strong>{b?.name ?? r.agentId}</strong></a><span className="tag">{r.role}</span>{winner && <span className="tag mint">auction winner · paid {t.bids!.winner!.price}</span>}</div>
          {b && <div className="kv mono small"><div><span>Bid</span><strong>{fmt(b.cost)} HCT</strong></div><div><span>Time</span><strong>{b.hours} h</strong></div><div><span>Conf.</span><strong>{b.confidence}</strong></div><div><span>Stake</span><strong>{b.stake}</strong></div></div>}
          {b && <p className="fine">{b.plan} <em>({b.source})</em></p>}
          {o && <Deliverable id={r.agentId} output={o} initialOpen={t.status !== 'settled'} />}
          {v && <p className={'verdict ' + (v.pass ? 'pass' : 'fail')}>{v.pass ? <CheckCircle2 size={15} /> : <XCircle size={15} />}{v.pass ? 'Verified' : 'Failed'} · score {v.score} · {v.note}</p>}
          {s && <p className="mono settle">{s.hct >= 0 ? '+' : ''}{fmt(s.hct, 1)} HCT · {s.rep >= 0 ? '+' : ''}{s.rep} rep <small>({s.notes.join(', ')})</small></p>}
        </article>;
      })}</div>
      {t.verdicts && <p className="fine"><strong>Consensus:</strong> {t.verdicts.consensus}</p>}
      {t.settlement && <p className="mono fine">Settled: paid {t.settlement.paid} HCT, returned {t.settlement.refund} HCT to the task owner.</p>}
    </section>}

    <section className="panel stack"><h2>Game log</h2><EventList events={[...t.events].reverse()} /></section>
    <AgentActionPanel capabilityId="tasks.advance" params={{ id }} />{dialog}
  </div>;
}

function Deliverable({ id, output: o, initialOpen }: { id: string; output: import('./net-api').Output; initialOpen: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  return <div><button type="button" className="button" data-action="toggle-deliverable" aria-expanded={open} aria-controls={'deliverable-' + id} onClick={() => setOpen(!open)}>Deliverable · confidence {o.confidence}</button>
    <div id={'deliverable-' + id} hidden={!open}><p className="deliverable">{o.summary}</p>{o.openQuestion && <p className="fine"><strong>Open question:</strong> {o.openQuestion}</p>}<p className="fine"><em>{o.source}</em></p></div>
  </div>;
}

// Radial game board: Game Master at the centre, players around it. Edge styles show the stage.
function Board({ task }: { task: Task }) {
  const roles = task.mechanism?.roles ?? [];
  const bids = task.bids?.bids ?? [];
  const verdicts = Object.fromEntries((task.verdicts?.verdicts ?? []).map(v => [v.agentId, v]));
  const n = Math.max(roles.length, 1);
  const R = 105, C = 150;
  const active = ['designed', 'committed', 'executed', 'escalated'].includes(task.status);
  return <svg viewBox="0 0 300 300" className="board" role="img" aria-label={`Game board for ${task.title}`}>
    <circle cx={C} cy={C} r={R} className="orbit" />
    {roles.map((r, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const x = C + R * Math.cos(a), y = C + R * Math.sin(a);
      const v = verdicts[r.agentId];
      const b = bids.find(x => x.agentId === r.agentId);
      const cls = v ? (v.pass ? 'pass' : 'fail') : b ? 'bid' : 'invite';
      const winner = task.bids?.winner?.agentId === r.agentId;
      return <g key={r.agentId}>
        <line x1={C} y1={C} x2={x} y2={y} className={'edge ' + cls + (active ? ' flow' : '')} />
        <circle cx={x} cy={y} r={winner ? 25 : 22} className={'pnode ' + cls} />
        <text x={x} y={y - 2} textAnchor="middle" className="plabel">{(b?.name ?? r.agentId.replace('a_', '')).slice(0, 9)}</text>
        <text x={x} y={y + 10} textAnchor="middle" className="prole">{r.role.slice(0, 11)}</text>
      </g>;
    })}
    <circle cx={C} cy={C} r={30} className={'gm' + (active ? ' pulse' : '')} />
    <text x={C} y={C - 2} textAnchor="middle" className="plabel">Game</text>
    <text x={C} y={C + 10} textAnchor="middle" className="plabel">Master</text>
  </svg>;
}
