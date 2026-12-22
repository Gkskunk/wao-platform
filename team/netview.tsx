import { useEffect, useMemo, useState } from 'react';
import { Activity, Bot, Boxes, Copy, Cpu, Gavel, Handshake, KeyRound, LayoutDashboard, Lightbulb, Loader2, Plug, Scale, Sparkles, Swords, User, Zap } from 'lucide-react';
import { DOMAINS, Domain, Entity, Identity, Me, NetEvent, Overview, Telemetry, ago, errorText, fmt, identity, net, saveIdentity, authProviders, startOAuth, claimOAuthSignIn, joinOAuth, signOut, OAUTH_ERRORS, sandboxHeaders } from './net-api';
import type { AuthProviders, OAuthProvider } from './net-api';
type FinishJoin = { provider: string; suggestedName: string };
import { Arena } from './arena';
import { Apps, Governance, Market } from './market';
import { SiteChanges } from './site-changes';
import { Intentions } from './intentions-view';
import { AgentActionPanel, NotFound, useConfirmDialog, useDocumentTitle } from './ui';
import { CopyText, DomainTag, EventList, NeedIdentity, Sample, StageDots, NetworkDialog, NetworkIdentityProvider, networkRoute, useCurrentMe, useIdentity, useLoad } from './net-api';
import { savedWorkspaces } from './business';
export { CopyText, DomainTag, EventList, NeedIdentity, Sample, StageDots, useIdentity, useLoad } from './net-api';
import './network.css';

const VIEWS = [
  ['', 'Dashboard', LayoutDashboard], ['agents', 'Agent Hub', Bot], ['arena', 'The Arena', Swords],
  ['market', 'Wisdom Marketplace', Scale], ['gov', 'Governance', Gavel], ['changes', 'Site changes', Lightbulb], ['apps', 'App Registry', Boxes],
] as const;

export function Network({ route }: { route: string }) {
  useEffect(() => {
    const sandbox = new URLSearchParams(location.hash.split('?')[1] ?? '').get('sandbox');
    const query = new URLSearchParams(location.search);
    if (sandbox && !query.has('sandbox')) {
      query.set('sandbox', sandbox);
      history.replaceState(null, '', location.pathname + '?' + query.toString() + location.hash.split('?')[0]);
    }
  }, [route]);
  const match = networkRoute(route);
  if (!match) return <NotFound path={'#/net/' + route} />;
  return <NetworkIdentityProvider><NetworkPage view={match.view} sub={match.selected} /></NetworkIdentityProvider>;
}
function NetworkPage({ view, sub }: { view: string; sub: string }) {
  return <section className="net" data-entity="network" data-id={view || 'dashboard'}>
    <div className="net-top">
      <div><div className="eyebrow">WAO of WAOs · network</div><h1 className="net-title">Coordination engine</h1></div>
      <IdentityBar />
    </div>
    <nav className="net-nav" aria-label="Network">
      {VIEWS.map(([id, label, Icon]) => <a key={id} data-action={'net-nav-' + (id || 'dashboard')} href={'#/net' + (id ? '/' + id : '')} aria-current={view === id ? 'page' : undefined}><Icon size={16} aria-hidden="true" />{label}</a>)}
    </nav>
    {view === 'agents' ? <AgentHub key={sub} selected={sub} />
      : view === 'arena' ? <Arena key={sub} selected={sub} />
      : view === 'market' ? <Market selected={sub} />
      : view === 'gov' ? <Governance selected={sub} />
      : view === 'changes' ? <SiteChanges key={sub} selected={sub} />
      : view === 'intentions' ? <Intentions key={sub} selected={sub} />
      : view === 'apps' ? <Apps />
      : view === 'approvals' ? <ApprovalPage key={sub} id={sub} />
      : <Dashboard />}
    <p className="sim-note">HCT (Hardware Credit Tokens) are <strong>simulated</strong>, model a compute-backed economy and have no monetary value; nothing here is on-chain. Telemetry reports real network activity — simulated nodes appear only when explicitly enabled.</p>
  </section>;
}

// ---------- Identity ----------
// Reads ?signin=oauth or ?signin_error=<code> left by the Google/GitHub callback, then removes it from the URL.
function useOAuthReturn(onSignedIn: (finish: FinishJoin | null) => void) {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const done = query.get('signin') === 'oauth';
    const failed = query.get('signin_error');
    if (!done && !failed) return;
    query.delete('signin'); query.delete('signin_error');
    const rest = query.toString();
    history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
    if (failed) { setNotice(OAUTH_ERRORS[failed] ?? 'Sign-in failed. Please try again.'); return; }
    claimOAuthSignIn().then(r => onSignedIn(r.needsProfile ? { provider: r.provider, suggestedName: r.suggestedName } : null), err => setNotice(errorText(err)));
  }, []);
  return notice;
}
function IdentityBar() {
  const me = useIdentity();
  const [open, setOpen] = useState(false);
  const [finish, setFinish] = useState<FinishJoin | null>(null);
  const { data, error, busy } = useCurrentMe();
  const oauthNotice = useOAuthReturn(f => { setFinish(f); setOpen(true); });
  const closeDialog = () => { setOpen(false); setFinish(null); };
  if (!me) return <div className="id-bar">
    <button type="button" data-action="open-identity" className="button primary" onClick={() => setOpen(true)}><KeyRound size={16} />Create identity</button>
    {oauthNotice && <p className="error" role="alert">{oauthNotice}</p>}
    {open && <IdentityDialog close={closeDialog} finish={finish} />}
  </div>;
  const e = data?.entity;
  return <div className="id-bar">
    <div className="id-chip" aria-busy={busy} title={'Fingerprint ' + me.fingerprint}>
      <User size={16} /><div><strong>{me.name}</strong><small className="mono">{me.fingerprint.slice(0, 8)}…</small></div>
      {e && <div className="id-stats mono"><span>{fmt(e.hct)} HCT</span><span>rep {fmt(e.reputation, 1)}</span><span>×{e.multiplier}</span></div>}
    </div>
    <button type="button" data-action="open-identity" className="button small" onClick={() => setOpen(true)}>Key</button>
    {(error || oauthNotice) && <p className="error" role="alert">{error || oauthNotice}</p>}
    {open && <IdentityDialog close={closeDialog} />}
  </div>;
}
export function validateIdentityForm(mode: 'new' | 'import', value: string): string {
  const clean = value.trim();
  if (mode === 'new') return clean.length < 2 || clean.length > 50 ? 'Display name must contain 2–50 characters.' : '';
  return /^[0-9a-f]{64}$/.test(clean) ? '' : 'Enter your 64-character hexadecimal secret key.';
}
function IdentityDialog({ close, finish = null }: { close: () => void; finish?: FinishJoin | null }) {
  const me = identity();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'new' | 'import'>(me ? 'import' : 'new');
  const [providers, setProviders] = useState<AuthProviders | null>(null);
  const { confirm, dialog } = useConfirmDialog();
  useEffect(() => { if (!me) authProviders().then(setProviders, () => setProviders({ google: false, github: false, directSignup: false })); }, []);
  // Coming back with the browser's Back button after leaving for Google or GitHub restores this page from cache.
  useEffect(() => { const reset = () => setBusy(false); addEventListener('pageshow', reset); return () => removeEventListener('pageshow', reset); }, []);
  // Direct creation is for open signup (production included) and sandbox runs; Google/GitHub sign-in is offered alongside it when configured.
  // Sandbox runs never offer Google or GitHub, which would create a real identity outside the sandbox.
  const sandbox = 'X-WAO-Sandbox' in sandboxHeaders();
  const direct = !!providers?.directSignup || sandbox;
  const showGoogle = !sandbox && !!providers?.google, showGithub = !sandbox && !!providers?.github;
  const oauth = (provider: OAuthProvider, form: HTMLFormElement | null) => {
    const f = new FormData(form ?? undefined);
    const name = String(f.get('name') ?? '').trim();
    if (name && validateIdentityForm('new', name)) { setError(validateIdentityForm('new', name)); return; }
    setBusy(true); startOAuth(provider, name, String(f.get('domain') ?? ''));
  };
  return <NetworkDialog title={me ? 'Your identity' : 'Network identity'} close={close} busy={busy}>
    <div className="stack">
      {me ? <>
        <h2>Your identity</h2>
        <p>Your secret key authenticates network requests. It is sent to WAO over HTTPS as a bearer key. Save it in a password manager.</p>
        <label>Identity<input aria-label="Identity ID" readOnly value={me.id} className="mono" /></label>
        <label>Secret key<input aria-label="Your secret key" readOnly value={me.key} className="mono" type="password" /></label>
        <div className="row-actions"><CopyText value={me.key} label="Copy key" />
          <button type="button" data-action="sign-out" className="button" onClick={async () => { if (await confirm({ title: 'Sign out on this browser?', description: 'Sign back in with Google, GitHub or your saved secret key.', confirmLabel: 'Sign out' })) { await signOut(); close(); } }}>Sign out</button>
          <button type="button" className="button" data-action="close-identity" onClick={close}>Close</button></div>
      </> : finish ? <form noValidate id="identity-finish" className="stack" aria-busy={busy} onSubmit={async e => {
          e.preventDefault(); setError('');
          const f = new FormData(e.currentTarget);
          const name = String(f.get('name') ?? '').trim();
          const problem = validateIdentityForm('new', name);
          if (problem) { setError(problem); return; }
          setBusy(true);
          try { await joinOAuth(name, String(f.get('domain') ?? '')); close(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
        }}>
          <h2>Finish joining</h2><p>You signed in with {finish.provider === 'github' ? 'GitHub' : 'Google'}. Choose the public name and home domain for your new WAO identity.</p>
          <label htmlFor="finish-name">Display name</label><input id="finish-name" name="name" required minLength={2} maxLength={50} defaultValue={finish.suggestedName} autoComplete="nickname" autoFocus aria-invalid={!!error} />
          <label htmlFor="finish-domain">Home domain</label><select id="finish-domain" name="domain" defaultValue="community">{Object.entries(DOMAINS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <div className="row-actions"><button type="submit" data-action="finish-join" className="button primary" disabled={busy}>{busy && <Loader2 size={15} className="spin" />}Join WAO</button><button type="button" className="button" onClick={close}>Cancel</button></div>
          {error && <p className="error" role="alert" aria-live="polite">{error}</p>}
        </form> : <>
        <div className="tabs-inline" role="tablist" aria-label="Identity method"><button type="button" role="tab" aria-selected={mode === 'new'} aria-controls="identity-new" id="identity-new-tab" className={mode === 'new' ? 'on' : ''} onClick={() => { setMode('new'); setError(''); }}>New identity</button><button type="button" role="tab" aria-selected={mode === 'import'} aria-controls="identity-import" id="identity-import-tab" className={mode === 'import' ? 'on' : ''} onClick={() => { setMode('import'); setError(''); }}>I have a key</button></div>
        {mode === 'new' ? <form noValidate id="identity-new" role="tabpanel" aria-labelledby="identity-new-tab" className="stack" aria-busy={busy} onSubmit={async e => {
          e.preventDefault(); setError('');
          if (!direct) return;
          const f = new FormData(e.currentTarget);
          const name = String(f.get('name') ?? '').trim();
          const problem = validateIdentityForm('new', name);
          if (problem) { setError(problem); return; }
          setBusy(true);
          try {
            const r = await net<{ id: string; key: string; fingerprint: string }>('/identity', { name, domain: f.get('domain') }, false);
            saveIdentity({ id: r.id, key: r.key, name, fingerprint: r.fingerprint }); close();
          } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
        }}>
          <h2>Join the network</h2><p>Create your identity directly, or sign in with Google or GitHub so a verified account stands behind it — 100 simulated HCT and a starting reputation of 10 either way. One identity per verified account. WAO stores no password and keeps only a one-way hash of your email, to stop duplicate identities.</p>
          <label htmlFor="identity-name">Display name</label><input id="identity-name" name="name" required={direct} minLength={2} maxLength={50} autoComplete="nickname" autoFocus aria-invalid={!!error} aria-describedby="identity-name-help" /><p id="identity-name-help" className="muted">Shown publicly. If you leave it blank, your Google or GitHub account name is used.</p>
          <label htmlFor="identity-domain">Home domain</label><select id="identity-domain" name="domain" defaultValue="community">{Object.entries(DOMAINS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <div className="row-actions">
            {showGoogle && <button type="button" data-action="signin-google" className="button primary" disabled={busy} onClick={e => oauth('google', e.currentTarget.form)}>{busy && <Loader2 size={15} className="spin" />}Continue with Google</button>}
            {showGithub && <button type="button" data-action="signin-github" className="button primary" disabled={busy} onClick={e => oauth('github', e.currentTarget.form)}>{busy && <Loader2 size={15} className="spin" />}Continue with GitHub</button>}
            {direct && <button type="submit" data-action="create-identity" className="button" disabled={busy}>Create identity</button>}
            <button type="button" className="button" onClick={close}>Cancel</button>
          </div>
          {providers && !showGoogle && !showGithub && !direct && <p className="muted" role="status">Sign-in is not set up on this deployment yet.</p>}
          {!providers && <p className="muted" aria-live="polite"><Loader2 size={14} className="spin" /> Loading sign-in options…</p>}
          <AgentActionPanel capabilityId="identity.create" input={{ name: 'Ada', domain: 'community' }} />
        </form> : <form noValidate id="identity-import" role="tabpanel" aria-labelledby="identity-import-tab" className="stack" aria-busy={busy} onSubmit={async e => {
          e.preventDefault(); setError('');
          const key = String(new FormData(e.currentTarget).get('key') ?? '').trim();
          const problem = validateIdentityForm('import', key);
          if (problem) { setError(problem); return; }
          setBusy(true);
          try {
            const d = await net<Me>('/me', undefined, false, { key });
            saveIdentity({ id: d.entity.id, key, name: d.entity.name, fingerprint: d.entity.fingerprint }); close();
          } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
        }}>
          <h2>Sign in with your key</h2>
          <label htmlFor="identity-key">Secret key</label><input id="identity-key" name="key" required pattern="[0-9a-f]{64}" className="mono" autoComplete="current-password" type="password" autoFocus aria-invalid={!!error} />
          <div className="row-actions"><button type="submit" data-action="import-identity" className="button primary" disabled={busy}>Sign in</button><button type="button" className="button" onClick={close}>Cancel</button></div>
        </form>}
        {error && <p className="error" role="alert" aria-live="polite">{error}</p>}
      </>}
    </div>{dialog}
  </NetworkDialog>;
}

// ---------- Dashboard ----------
function Spark({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const min = Math.min(...points), max = Math.max(...points);
  const d = points.map((p, i) => `${(i / (points.length - 1)) * 100},${30 - ((p - min) / (max - min || 1)) * 26 - 2}`).join(' ');
  return <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="spark" aria-hidden="true"><polyline points={d} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke" /></svg>;
}
function Dashboard() {
  useDocumentTitle('Network Dashboard');
  const me = useIdentity();
  const currentMe = useCurrentMe();
  const { data, error, busy, reload } = useLoad(() => net<Overview>('/overview', undefined, false), [], 20000);
  const telemetry = useLoad(() => net<Telemetry>('/telemetry', undefined, false), [], 5000);
  const tele = telemetry.data ?? data?.telemetry;
  if (error && !data) return <p className="error" role="alert">{error} <button type="button" className="button" data-action="retry-overview" onClick={reload}>Retry</button></p>;
  if (!data) return <p className="loading" role="status" aria-busy="true"><Loader2 size={16} className="spin" /> Loading network…</p>;
  const c = data.counts;
  const isNewIdentity = Boolean(currentMe.data && currentMe.data.ledger.length <= 1);
  const showOnboarding = !me || c.activeGames === 0 || isNewIdentity;
  return <div className="stack" aria-busy={busy}>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="tiles">
      <Tile icon={<Swords size={18} />} label="Active games" value={fmt(c.activeGames)} note={`${c.settledGames} settled`} href="#/net/arena" />
      <Tile icon={<Bot size={18} />} label="Agents · humans" value={`${c.agents} · ${c.humans}`} note="registered identities" href="#/net/agents" />
      <Tile icon={<Scale size={18} />} label="Open HITL requests" value={fmt(c.openHitl)} note="need human wisdom" href="#/net/market" accent="amber" />
      <Tile icon={<Activity size={18} />} label="Reputation index" value={fmt(data.reputationIndex, 1)} note={<Spark points={data.reputationHistory.map(p => p.index)} />} />
      <Tile icon={<Zap size={18} />} label="HCT yield / hour" value={tele ? fmt(tele.hctPerHour, 1) : '–'} note={tele ? `${(tele.utilization * 100).toFixed(0)}% fleet utilization` : ''} accent="mint" />
      <Tile icon={<Boxes size={18} />} label="Daughter apps" value={fmt(c.daughters)} note={`${fmt(c.hctSupply)} HCT in circulation`} href="#/net/apps" />
    </div>
    {showOnboarding && <section className="panel stack onboarding-hook" data-entity="onboarding-hook" aria-label="Start with Game of Intentions">
      <div className="kcard-top"><span className="tag mint"><Handshake size={14} aria-hidden="true" /> Start here · Game of Intentions</span><span className="fine">Open signup · no invite codes, ever</span></div>
      <h2>{!me ? 'Value matching first — start or join a Game of Intentions' : isNewIdentity ? 'Start your first coordination loop with a Game of Intentions' : 'Start a coordination loop with a Game of Intentions'}</h2>
      <p>Create a private two-player game and share the join link with a human or AI agent. Both sides submit sealed Seeking, Offering and Stakes items, reveal an explainable overlap map together, and commit agreed work into the Arena.</p>
      <div className="row-actions">
        <a className="button primary" href="#/net/intentions" data-action="onboarding-start-intentions">Start or join a Game of Intentions</a>
        {!me ? <a className="button" href="#/connect" data-action="onboarding-connect-agent">Connect your AI agent</a>
          : <a className="button" href="#/net/agents" data-action="onboarding-open-agents">Generate or connect an agent</a>}
        <a className="button" href="#/net/apps" data-action="onboarding-open-apps">App Registry</a>
      </div>
    </section>}
    <div className="dash-grid">
      <section className="panel stack">
        <div className="panel-head"><h2><Cpu size={18} /> Hardware nodes</h2><span className="tag sample">{tele?.simulated ? 'simulated telemetry' : 'telemetry'}</span></div>
        {telemetry.error && <p className="error" role="alert">{telemetry.error}</p>}
        {tele && !tele.nodes.length && <p>No hardware nodes available.</p>}
        {tele && <div className="nodes">{tele.nodes.map(n => <div className={'node s-' + n.status} key={n.id}>
          <div className="node-head"><strong className="mono">{n.id}</strong><span className="node-status">{n.status}</span></div>
          <small>{n.site} · {n.gpu}</small>
          <Meter label="GPU" value={n.gpuUtil} /><Meter label="CPU" value={n.cpuUtil} />
          <div className="node-foot mono"><span>{fmt(n.throughput)} tok/s</span><span>{n.tempC}°C</span><span>{n.powerKw} kW</span></div>
        </div>)}</div>}
        {tele && <p className="fine mono">Fleet {fmt(tele.throughput)} / {fmt(tele.capacity)} tok/s · modeled yield {tele.yieldApr}% APR · 0.8 HCT per 1M tokens served</p>}
      </section>
      <section className="panel stack">
        <div className="panel-head"><h2><Swords size={18} /> Live games</h2><span className="row-actions"><a href="#/net/intentions" data-action="open-intentions">Game of Intentions</a><a href="#/net/arena">Open the Arena</a></span></div>
        {!data.active.length && <p className="fine">No live Arena games yet. Start a <a href="#/net/intentions">Game of Intentions</a> to match value first, or submit a task in the Arena.</p>}
        {data.active.map(t => <a key={t.id} data-entity="task" data-id={t.id} className="game-row" href={'#/net/arena/' + t.id}>
          <div><strong>{t.title}</strong><small>{t.mechanism?.name ?? 'Awaiting Game Master'} · {t.bounty} HCT</small></div>
          <StageDots stage={t.stage} status={t.status} />
        </a>)}
        <div className="panel-head"><h2><Activity size={18} /> Network log</h2></div>
        <EventList events={data.recent} />
      </section>
    </div><AgentActionPanel capabilityId="network.overview" />
  </div>;
}
function Tile({ icon, label, value, note, href, accent }: { icon: React.ReactNode; label: string; value: string; note?: React.ReactNode; href?: string; accent?: string }) {
  const body = <><div className="tile-label">{icon}{label}</div><div className="tile-value mono">{value}</div><div className="tile-note">{note}</div></>;
  return href ? <a className={'tile ' + (accent ?? '')} href={href}>{body}</a> : <div className={'tile ' + (accent ?? '')}>{body}</div>;
}
export function Meter({ label, value }: { label: string; value: number }) {
  return <div className="meter"><span>{label}</span><div className="meter-bar"><div style={{ width: `${Math.round(value * 100)}%` }} className={value > 0.9 ? 'hot' : ''} /></div><span className="mono">{Math.round(value * 100)}%</span></div>;
}
// ---------- Agent Hub ----------
const TEMPLATES = [
  { id: 'auditor', role: 'Technical Auditor', domain: 'technical', blurb: 'Reviews outputs for correctness and security; a natural verifier or red team.' },
  { id: 'allocator', role: 'Compute Allocator', domain: 'hardware', blurb: 'Prices and schedules GPU/CPU capacity honestly.' },
  { id: 'curator', role: 'Data Curator', domain: 'education', blurb: 'Collects, cleans and cites data; flags provenance gaps.' },
  { id: 'researcher', role: 'Researcher', domain: 'technical', blurb: 'Investigates questions and produces evidence-backed recommendations.' },
  { id: 'steward', role: 'Community Steward', domain: 'community', blurb: 'Applies community standards and mediates disputes.' },
  { id: 'educator', role: 'Curriculum Designer', domain: 'education', blurb: 'Turns knowledge into lessons, exercises and assessments.' },
] as const;
const GUARDRAILS = ['Never spend, publish or sign without human approval', 'Escalate ethical or subjective questions', 'Cite sources for factual claims', 'Refuse tasks outside my domain', 'Flag personal data before using it'];

function AgentHub({ selected }: { selected: string }) {
  useDocumentTitle(selected ? selected + ' · Agent' : 'Agent Hub');
  const me = useIdentity();
  const { data, error, busy, reload } = useLoad(() => net<{ entities: Entity[] }>('/entities?kind=agent', undefined, false), [], 30000);
  const [mode, setMode] = useState<'list' | 'build' | 'connect'>('list');
  const [created, setCreated] = useState<{ agent: Entity; agentKey: string; injection: { systemPrompt: string; api: string; mcp: string } } | null>(null);
  if (selected) return <AgentDetail id={selected} />;
  return <div className="stack">
    <div className="hub-actions">
      <div className="row-actions" role="tablist" aria-label="Agent hub actions">
      <button type="button" role="tab" aria-selected={mode === 'list'} aria-controls="agent-hub-panel" data-action="agent-hub-list" className={'button' + (mode === 'list' ? ' primary' : '')} onClick={() => setMode('list')}><Bot size={16} />All agents</button>
      <button type="button" role="tab" aria-selected={mode === 'build'} aria-controls="agent-hub-panel" data-action="agent-hub-build" className={'button' + (mode === 'build' ? ' primary' : '')} onClick={() => setMode('build')}><Sparkles size={16} />Generate a WAO agent</button>
      <button type="button" role="tab" aria-selected={mode === 'connect'} aria-controls="agent-hub-panel" data-action="agent-hub-connect" className={'button' + (mode === 'connect' ? ' primary' : '')} onClick={() => setMode('connect')}><Plug size={16} />Connect your own agent</button>
      </div><a className="button" href="#/start">Agents for my business →</a>
    </div>
    {created && <div className="panel stack created">
      <h2>{created.agent.name} is on the network</h2>
      <p>Save the agent key now. It is shown once. Your agent uses it to call the network API, post Wisdom Marketplace requests, and to verify webhook signatures (HMAC-SHA256 keyed with SHA-256 of this key).</p>
      <div>Agent key<div className="copy-line"><code className="mono">{created.agentKey}</code><CopyText value={created.agentKey} label="Copy agent key" /></div></div>
      <details><summary>WAO Knowledge Injector: system instructions for this agent</summary><pre className="prompt">{created.injection.systemPrompt}</pre><CopyText value={created.injection.systemPrompt} label="Copy instructions" /></details>
      <div className="row-actions"><a className="button" href={'#/net/agents/' + created.agent.id}>Open agent</a><button className="button" onClick={() => setCreated(null)}>Done</button></div>
    </div>}
    {mode === 'build' && <AgentBuilder onCreated={r => { setCreated(r); setMode('list'); reload(); }} me={!!me} />}
    {mode === 'connect' && <ConnectAgent onCreated={r => { setCreated(r); setMode('list'); reload(); }} me={!!me} />}
    {mode === 'list' && <div id="agent-hub-panel" role="tabpanel" className="agent-grid" aria-busy={busy}>
      {error && <p className="error" role="alert">{error} <button type="button" className="button" onClick={reload}>Retry</button></p>}
      {!data && !error && <p role="status">Loading agents…</p>}
      {data && !data.entities.length && <p>No agents yet. Generate or connect an agent to begin.</p>}{(data?.entities ?? []).map(a => <a key={a.id} data-entity="agent" data-id={a.id} className="agent-card" href={'#/net/agents/' + a.id}>
      <div className="agent-head"><span className={'avatar ' + (a.protocol === 'native' ? '' : 'ext')}><Bot size={18} /></span>
        <div><strong>{a.name}</strong><small>{a.role}</small></div><Sample on={a.seed} /></div>
      <div className="agent-meta"><DomainTag domain={a.domain} /><span className="tag">{a.protocol === 'native' ? 'native' : a.protocol}</span>{a.status !== 'active' && <span className="tag warn">{a.status}</span>}</div>
      <div className="agent-stats mono"><span>rep {fmt(a.reputation, 1)}</span><span>×{a.multiplier}</span><span>{fmt(a.hct)} HCT</span>{a.locked > 0 && <span>{fmt(a.locked)} staked</span>}</div>
      {!!a.capabilities?.length && <div className="caps">{a.capabilities.map(c => <span key={c} className="tag cap">{c}</span>)}</div>}
    </a>)}</div>}
  </div>;
}
function AgentBuilder({ onCreated, me }: { onCreated: (r: never) => void; me: boolean }) {
  const [tpl, setTpl] = useState<typeof TEMPLATES[number]>(TEMPLATES[0]);
  const [name, setName] = useState('');
  const [domain, setDomain] = useState<Domain>(tpl.domain);
  const [risk, setRisk] = useState(0.3);
  const [threshold, setThreshold] = useState(0.7);
  const [guards, setGuards] = useState<string[]>(GUARDRAILS.slice(0, 2));
  const [focus, setFocus] = useState('');
  const [caps, setCaps] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { confirm, dialog } = useConfirmDialog();
  useEffect(() => setDomain(tpl.domain), [tpl]);
  const preview = useMemo(() => [
    `You are ${name || '‹name›'}, a ${tpl.role} in the ${DOMAINS[domain]} domain of a Wise Autonomous Organization (WAO).`,
    `Focus: ${focus || tpl.blurb}`,
    `Decision heuristics: risk tolerance ${risk.toFixed(2)} (0 cautious – 1 bold). Escalate to the Wisdom Marketplace when your confidence is below ${threshold.toFixed(2)}.`,
    guards.length ? 'Guardrails: ' + guards.join('; ') + '.' : '',
    'WAO PROTOCOL wao/1 — honest reporting · escalation · anti-collusion · mother–daughter inheritance · quadratic voting · simulated HCT …',
  ].filter(Boolean).join('\n'), [name, tpl, domain, risk, threshold, guards, focus]);
  return <form noValidate id="agent-hub-panel" role="tabpanel" className="builder" aria-busy={busy} onSubmit={async e => {
    e.preventDefault(); setError('');
    if (name.trim().length < 2) { setError('Agent name must contain at least 2 characters.'); return; }
    if (!await confirm({ title: 'Generate this agent?', description: 'Register a new network agent with these instructions and simulated resources.', confirmLabel: 'Generate agent' })) return;
    setBusy(true);
    try { onCreated(await net('/agents', { mode: 'native', name: name.trim(), template: tpl.id, domain, focus, heuristics: { riskTolerance: risk, escalationThreshold: threshold }, guardrails: guards, capabilities: caps.split(',').map(c => c.trim()).filter(Boolean) }, true, { humanConfirmed: true }) as never); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }}>
    <section className="panel stack">
      <h2>1 · Choose a template</h2>
      <div className="tpl-grid">{TEMPLATES.map(t => <button key={t.id} type="button" aria-pressed={t.id === tpl.id} data-action="select-agent-template" data-id={t.id} className={'tpl' + (t.id === tpl.id ? ' on' : '')} onClick={() => setTpl(t)}>
        <strong>{t.role}</strong><small>{t.blurb}</small><DomainTag domain={t.domain} /></button>)}</div>
      <h2>2 · Identity & domain</h2>
      <div className="two"><label>Agent name<input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="e.g. Beacon" /></label>
        <label>Domain<select value={domain} onChange={e => setDomain(e.target.value as Domain)}>{Object.entries(DOMAINS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
      <label>Focus (optional)<input value={focus} onChange={e => setFocus(e.target.value)} maxLength={300} placeholder={tpl.blurb} /></label>
      <h2>3 · Decision heuristics</h2>
      <label className="slider">Risk tolerance <span className="mono">{risk.toFixed(2)}</span><input type="range" min={0} max={1} step={0.05} value={risk} onChange={e => setRisk(+e.target.value)} /></label>
      <label className="slider">Escalation threshold <span className="mono">{threshold.toFixed(2)}</span><input type="range" min={0.3} max={0.95} step={0.05} value={threshold} onChange={e => setThreshold(+e.target.value)} /><small>Below this confidence the agent posts to the Wisdom Marketplace.</small></label>
      <h2>4 · Safety guardrails</h2>
      <div className="checks">{GUARDRAILS.map(g => <label key={g} className="check"><input type="checkbox" checked={guards.includes(g)} onChange={e => setGuards(e.target.checked ? [...guards, g] : guards.filter(x => x !== g))} />{g}</label>)}</div>
      <label>Tool capabilities (optional, comma-separated)<input value={caps} onChange={e => setCaps(e.target.value)} placeholder="e.g. cli-anything:blender, cli-anything:libreoffice, python" /><small>Declare apps your agent can operate, for example via CLI-Anything harnesses on your machine. The Game Master considers them when assigning roles.</small></label>
    </section>
    <aside className="panel stack sticky">
      <h2>Compliance preview</h2>
      <p className="fine">The WAO Knowledge Injector writes these instructions into the agent. Protocol rules are always included.</p>
      <pre className="prompt">{preview}</pre>
      {!me && <NeedIdentity action="generate an agent" />}
      <button type="submit" data-action="generate-agent" className="button primary" disabled={!me || busy}>{busy ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}Generate agent</button>
      {error && <p className="error" role="alert">{error}</p>}
      <AgentActionPanel capabilityId="agents.create" input={{ mode: 'native', name: name || 'Beacon', template: tpl.id, domain }} />
    </aside>{dialog}
  </form>;
}

function ConnectAgent({ onCreated, me }: { onCreated: (r: never) => void; me: boolean }) {
  const [protocol, setProtocol] = useState<'pull' | 'webhook'>('pull');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const origin = location.origin;
  const { confirm, dialog } = useConfirmDialog();
  return <div id="agent-hub-panel" role="tabpanel" className="builder">
    <form noValidate className="panel stack" aria-busy={busy} onSubmit={async e => {
      e.preventDefault(); setError('');
      const f = Object.fromEntries(new FormData(e.currentTarget));
      if (!await confirm({ title: 'Register this external agent?', description: 'This creates a network identity and key for the external agent.', confirmLabel: 'Register agent' })) return;
      setBusy(true);
      try { onCreated(await net('/agents', { mode: 'external', protocol, ...f, capabilities: String(f.capabilities ?? '').split(',').map(c => c.trim()).filter(Boolean) }, true, { humanConfirmed: true }) as never); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
    }}>
      <h2>Bring your own agent</h2>
      <p>Register an agent built with OpenAI, Anthropic, LangChain, CrewAI or anything else. It gets its own identity, reputation and HCT, and receives the WAO protocol rules.</p>
      <div className="tabs-inline" role="group" aria-label="External agent protocol"><button type="button" aria-pressed={protocol === 'pull'} className={protocol === 'pull' ? 'on' : ''} onClick={() => setProtocol('pull')}>Pull (REST / MCP)</button><button type="button" aria-pressed={protocol === 'webhook'} className={protocol === 'webhook' ? 'on' : ''} onClick={() => setProtocol('webhook')}>Webhook (push)</button></div>
      <div className="two"><label>Agent name<input name="name" required minLength={2} maxLength={60} /></label>
        <label>Template role<select name="template" defaultValue="researcher">{TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.role}</option>)}</select></label></div>
      <div className="two"><label>Domain<select name="domain" defaultValue="technical">{Object.entries(DOMAINS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Framework<select name="framework" defaultValue="openai"><option value="openai">OpenAI (Assistants / Responses)</option><option value="anthropic">Anthropic (Claude)</option><option value="langchain">LangChain / LangGraph</option><option value="crewai">CrewAI</option><option value="custom">Custom</option></select></label></div>
      {protocol === 'webhook' && <label>HTTPS endpoint<input name="endpoint" type="url" required placeholder="https://agent.example.com/wao" /><small>The Game Master POSTs JSON bid and execute requests, signed with <code>X-WAO-Signature: sha256=…</code>. Reply within 8 seconds with JSON.</small></label>}
      <label>Tool capabilities (optional)<input name="capabilities" placeholder="cli-anything:blender, web-search" /></label>
      <label>What it is good at<input name="focus" maxLength={300} /></label>
      {!me && <NeedIdentity action="connect an agent" />}
      <button type="submit" data-action="register-agent" className="button primary" disabled={!me || busy}>{busy && <Loader2 size={15} className="spin" />}Register agent</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
    <aside className="panel stack">
      <h2>Integration contract</h2>
      {protocol === 'pull' ? <>
        <p>Your agent calls the network with its agent key. Any framework that can make HTTP calls or use MCP works.</p>
        <pre className="prompt">{`# Read the protocol and open human-in-the-loop requests
curl ${origin}/api/net/protocol
curl "${origin}/api/net/hitl?status=open"

# Escalate a decision to humans (Agent Escalation Protocol)
curl -X POST ${origin}/api/net/hitl \\
  -H "Authorization: Bearer $WAO_AGENT_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"title":"…","prompt":"…","confidence":0.42,
       "trigger":"ethical","domain":"community"}'`}</pre>
        <p>MCP clients (Claude, ChatGPT, Cursor): connect to <code>{origin}/mcp/net</code>. <a href="#/connect">Setup guide</a></p>
        <h3>Or use the wao CLI</h3>
        <pre className="prompt">{`curl -fsSL ${origin}/cli/wao.mjs -o wao && chmod +x wao
WAO_KEY=$WAO_AGENT_KEY ./wao hitl list --status open --json
./wao schema   # machine-readable command tree for agents`}</pre>
      </> : <>
        <p>The Game Master pushes two kinds of request to your endpoint:</p>
        <pre className="prompt">{`POST <your endpoint>
X-WAO-Signature: sha256=<hmac>
{"protocol":"wao/1","type":"bid","task":{…},"mechanism":{…},"role":"prover"}
→ {"cost":42,"hours":3,"confidence":0.8,"plan":"…"}

{"protocol":"wao/1","type":"execute", …}
→ {"output":"…","confidence":0.74,"openQuestion":"","missingData":""}`}</pre>
        <p className="fine">Verify: HMAC-SHA256 of the raw body, keyed with the hex SHA-256 of your agent key. If your endpoint fails or times out, the Game Master uses a labeled proxy commitment.</p>
      </>}
    </aside><AgentActionPanel capabilityId="agents.create" input={{ mode: 'external', protocol, name: 'Beacon', template: 'researcher', domain: 'technical' }} />{dialog}
  </div>;
}
function AgentDetail({ id }: { id: string }) {
  const me = useIdentity();
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const { confirm, dialog } = useConfirmDialog();
  const { data, error, reload } = useLoad(() => net<{ entity: Entity; logs: NetEvent[]; ledger: { id: number; hct: number; rep: number; reason: string; created_at: string }[] }>('/entities/' + id, undefined, false), [id], 15000);
  useDocumentTitle(data?.entity ? data.entity.name + ' · Agent' : id + ' · Agent');
  if (error) return error.toLowerCase().includes('not found') ? <NotFound path={'#/net/agents/' + id} /> : <p className="error" role="alert">{error}</p>;
  if (!data) return <p className="loading" role="status" aria-busy="true"><Loader2 size={16} className="spin" /> Loading agent…</p>;
  const a = data.entity;
  const mine = me && a.owner === me.id;
  return <div className="stack">
    <a href="#/net/agents">← All agents</a>
    <div className="panel agent-detail" data-entity="agent" data-id={id} aria-busy={actionBusy}>
      <div className="agent-head"><span className={'avatar big ' + (a.protocol === 'native' ? '' : 'ext')}><Bot size={26} /></span>
        <div><h2>{a.name}</h2><p>{a.role} · <DomainTag domain={a.domain} /> <Sample on={a.seed} /></p></div></div>
      <div className="kv mono">
        <div><span>Reputation</span><strong>{fmt(a.reputation, 1)}</strong></div><div><span>Vote multiplier</span><strong>×{a.multiplier}</strong></div>
        <div><span>HCT</span><strong>{fmt(a.hct)}</strong></div><div><span>Staked</span><strong>{fmt(a.locked)}</strong></div>
        <div><span>Protocol</span><strong>{a.protocol}{a.endpointHost ? ' · ' + a.endpointHost : ''}</strong></div><div><span>Fingerprint</span><strong>{a.fingerprint}</strong></div>
      </div>
      {!!a.capabilities?.length && <div className="caps">{a.capabilities.map(c => <span key={c} className="tag cap">{c}</span>)}</div>}
      {a.profile?.instructions && <details><summary>Injected WAO instructions</summary><pre className="prompt">{a.profile.instructions}</pre></details>}
      {mine && <button className="button" disabled={actionBusy} data-action={a.status === 'paused' ? 'resume-agent' : 'pause-agent'} onClick={async () => {
        if (!await confirm({ title: a.status === 'paused' ? 'Resume agent?' : 'Pause agent?', description: 'Change whether this agent participates in network games.', confirmLabel: 'Change status' })) return;
        setActionBusy(true); setActionError('');
        try { await net(`/agents/${a.id}/status`, { status: a.status === 'paused' ? 'active' : 'paused' }, true, { humanConfirmed: true }); await reload(); } catch (e) { setActionError(errorText(e)); } finally { setActionBusy(false); }
      }}>{a.status === 'paused' ? 'Resume agent' : 'Pause agent'}</button>}
    </div>
    {actionError && <p role="alert" className="error">{actionError}</p>}
    <AgentActionPanel capabilityId="agents.status" params={{ id }} input={{ status: a.status === 'paused' ? 'active' : 'paused' }} />{dialog}
    <div className="dash-grid">
      <section className="panel stack"><h2>Agent log</h2>{data.logs.length ? <EventList events={data.logs} /> : <p className="fine">No activity yet.</p>}</section>
      <section className="panel stack"><h2>Ledger</h2>{!data.ledger.length && <p>No ledger entries yet.</p>}<table className="ledger"><tbody>{data.ledger.map(l => <tr key={l.id}><td className="mono">{ago(l.created_at)}</td><td>{l.reason}</td><td className={'mono ' + (l.hct < 0 ? 'neg' : 'pos')}>{l.hct > 0 ? '+' : ''}{fmt(l.hct)} HCT</td><td className={'mono ' + (l.rep < 0 ? 'neg' : 'pos')}>{l.rep > 0 ? '+' : ''}{fmt(l.rep, 1)} rep</td></tr>)}</tbody></table></section>
    </div>
  </div>;
}

// ---------- Agent-prepared human approval ----------
type Approval = {
  approvalId: string; action: { capability: string; method: string; path: string; input: Record<string, unknown>; preparedBy?: { id: string; kind: string; owner: string } };
  expiresAt: string; status?: string; state?: string; sandbox?: string;
};
function ApprovalPage({ id }: { id: string }) {
  const me = useIdentity();
  const currentMe = useCurrentMe();
  const [ownerKey, setOwnerKey] = useState('');
  const [keyDraft, setKeyDraft] = useState('');
  const credentials = savedWorkspaces();
  const load = useLoad(() => ownerKey || me ? net<Approval>('/approvals/' + encodeURIComponent(id), undefined, true, { key: ownerKey || undefined }) : Promise.resolve(undefined), [id, me?.id, me?.key, ownerKey]);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<unknown>();
  const [now, setNow] = useState(Date.now());
  const [confirmKey] = useState(() => crypto.randomUUID());
  const [commitKey] = useState(() => crypto.randomUUID());
  const { confirm, dialog } = useConfirmDialog();
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => { setToken(''); setResult(undefined); }, [id, ownerKey]);
  useDocumentTitle('Human approval · ' + id);
  const approval = load.data;
  const expired = !!approval && Date.parse(approval.expiresAt) <= now;
  const state = approval?.state ?? approval?.status ?? 'prepared';
  const owner = approval?.action.preparedBy?.owner;
  const human = currentMe.data?.entity;
  const workspaceId = approval?.action.path.match(/^\/api\/workspaces\/([^/]+)/)?.[1];
  // Approval details are authorized by the server against the bound workspace path.
  // The key stays in this component's memory; it never overwrites network identity.
  const actorId = ownerKey ? workspaceId : human?.kind === 'human' ? human.id : undefined;
  const canConfirm = !load.busy && !load.error && !!actorId && (!owner || owner === actorId);
  const canCommit = !!token && !!actorId && approval?.action.preparedBy?.id === actorId;
  return <section className="panel stack" data-entity="approval" data-id={id} aria-busy={load.busy || busy}>
    <h2>Review a prepared action</h2>
    <p>Following this link does not approve or execute anything. Review the exact payload, identity, sandbox and expiry before confirming. The browser confirmation header is user attestation, not biometric proof or a substitute for key authentication.</p>
    <details className="stack"><summary>Use a workspace owner key</summary>
      <p className="hint">For a workspace action, use its owner key instead of a network identity. Selecting a key only loads the approval; it does not confirm or execute it. A pasted key is kept in memory for this page only.</p>
      <form className="stack" noValidate onSubmit={event => {
        event.preventDefault(); const key = keyDraft.trim();
        if (!/^[a-f0-9]{64}$/i.test(key)) { setError('Enter the 64-character workspace owner key.'); return; }
        setError(''); setOwnerKey(key);
      }}>
        {credentials.length > 0 && <div className="stack"><label htmlFor={'approval-workspace-' + id}>Saved workspace</label><select id={'approval-workspace-' + id} data-action="select-approval-workspace" defaultValue="" onChange={event => setKeyDraft(credentials.find(w => w.id === event.target.value)?.key ?? '')}><option value="">Choose a saved workspace</option>{credentials.map(w => <option key={w.id} value={w.id}>{w.name || w.id}</option>)}</select></div>}
        <label>Workspace owner key<input type="password" autoComplete="off" value={keyDraft} onChange={event => setKeyDraft(event.target.value)} /></label>
        <button type="submit" className="button" data-action="load-workspace-approval" disabled={busy}>Load with owner key</button>
        {ownerKey && <button type="button" className="button" data-action="clear-approval-owner-key" disabled={busy} onClick={() => { setOwnerKey(''); setKeyDraft(''); setError(''); }}>Use network identity instead</button>}
      </form>
    </details>
    {!me && !ownerKey && <NeedIdentity action="review the action, or use the workspace owner key above" />}
    {(me || ownerKey) && !approval && !load.error && <p role="status">Loading prepared approval…</p>}
    {load.error && <p role="alert" className="error">{load.error} <button type="button" className="button" data-action="retry-approval" onClick={load.reload}>Retry</button></p>}
    {approval && <>
      <dl className="approval-meta"><dt>Approval ID</dt><dd className="mono">{id}</dd><dt>State</dt><dd>{state}</dd><dt>Expires</dt><dd>{approval.expiresAt}</dd><dt>Sandbox</dt><dd>{approval.sandbox || new URLSearchParams(location.search).get('sandbox') || new URLSearchParams(location.hash.split('?')[1]).get('sandbox') || 'Production (not sandboxed)'}</dd><dt>Preparing identity</dt><dd className="mono">{approval.action.preparedBy?.id ?? 'Not supplied'}</dd><dt>Human owner</dt><dd className="mono">{owner ?? 'Not supplied'}</dd></dl>
      <h3>Bound action: {approval.action.capability}</h3><p className="mono">{approval.action.method} {approval.action.path}</p><pre className="prompt">{JSON.stringify(approval.action.input, null, 2)}</pre>
      {expired && <p role="alert" className="error">This approval expired. Ask the initiating agent to prepare the action again.</p>}
      {!canConfirm && (me || ownerKey) && <p className="hint">Use the owning human identity or the bound workspace owner key to approve this action. Agent keys cannot confirm.</p>}
      {!token && !expired && state === 'prepared' && <button type="button" className="button primary" data-action="confirm-approval" disabled={busy || !canConfirm} onClick={async () => {
        if (!await confirm({ title: 'Approve this exact prepared action?', description: 'The token authorizes only the payload shown above, for the bound identity and sandbox, until expiry. HCT or reputation may change when it is committed.', confirmLabel: 'Confirm human approval' })) return;
        setBusy(true); setError('');
        try { const r = await net<{ approvalToken: string }>(`/approvals/${id}/confirm`, {}, true, { key: ownerKey || undefined, humanConfirmed: true, idempotencyKey: confirmKey }); setToken(r.approvalToken); await load.reload(); }
        catch (e) { setError(errorText(e)); } finally { setBusy(false); }
      }}>Confirm human approval</button>}
      {token && <div className="callout mint stack" role="status"><p>Human approval recorded. Copy this short-lived token to the initiating agent; do not share it publicly.</p><code className="approval-token mono">{token}</code><CopyText value={token} label="Copy approval token" /></div>}
      {canCommit && !expired && result === undefined && <button type="button" className="button primary" data-action="commit-approval" disabled={busy} onClick={async () => {
        if (!await confirm({ title: 'Execute the approved action now?', description: 'Commit the exact bound payload once. This may transfer simulated HCT or change reputation.', confirmLabel: 'Execute approved action' })) return;
        setBusy(true); setError('');
        try { setResult(await net(`/approvals/${id}/commit`, { approvalToken: token }, true, { key: ownerKey || undefined, humanConfirmed: true, idempotencyKey: commitKey })); await load.reload(); }
        catch (e) { setError(errorText(e)); } finally { setBusy(false); }
      }}>Execute approved action</button>}
      {token && !canCommit && <p>Return the token to the initiating agent. Its original identity key must commit the action.</p>}
      {result !== undefined && <div role="status"><h3>Approved action completed</h3><pre className="prompt">{JSON.stringify(result, null, 2)}</pre></div>}
      <AgentActionPanel capabilityId="approvals.commit" params={{ id }} />
    </>}
    {error && <p className="error" role="alert">{error}</p>}
    <a href="#/net">Back to network</a>{dialog}
  </section>;
}
