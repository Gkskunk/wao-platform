import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Bot, Check, Handshake, KeyRound, Link2, Loader2, Lock, Plus, RefreshCw, ShieldCheck, Sparkles, Trash2, Unlock, X } from 'lucide-react';
import {
  DOMAINS, Domain, Identity, IntentionCommitResponse, IntentionDeclaredResponse, IntentionGame,
  IntentionOpportunity, IntentionProposal, IntentionProposalResponse, IntentionSideDeclaration,
  Me, NetError, CopyText, DomainTag, ago, errorText, net, parseIntentionId, saveIdentity,
  useCurrentMe, useIdentity,
} from './net-api';
import { AgentActionPanel, plural, useConfirmDialog, useDocumentTitle } from './ui';

export type DraftRow = { text: string; tags: string; stake: string };

export function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(raw ?? '').split(',')) {
    const clean = part.trim();
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      out.push(clean.slice(0, 32));
    }
    if (out.length >= 8) break;
  }
  return out;
}

export function buildDeclarationPayload(
  seekingRows: DraftRow[],
  offeringRows: DraftRow[],
  stakesRaw: string,
): { payload?: { seeking?: { text: string; tags?: string[]; stake?: string }[]; offering?: { text: string; tags?: string[]; stake?: string }[]; stakes?: string }; error?: string } {
  const cleanRows = (rows: DraftRow[], label: string) => {
    const items: { text: string; tags?: string[]; stake?: string }[] = [];
    for (let i = 0; i < rows.length; i++) {
      const text = rows[i].text.trim();
      const tags = parseTags(rows[i].tags);
      const stake = rows[i].stake.trim();
      if (!text && !tags.length && !stake) continue;
      if (text.length < 3) return { error: `${label} item ${i + 1} needs at least 3 characters.` };
      if (text.length > 300) return { error: `${label} item ${i + 1} must be at most 300 characters.` };
      if (stake.length > 200) return { error: `${label} item ${i + 1} stake must be at most 200 characters.` };
      items.push({ text, ...(tags.length ? { tags } : {}), ...(stake ? { stake } : {}) });
    }
    if (items.length > 8) return { error: `Declare at most 8 ${label.toLowerCase()} items.` };
    return { items };
  };
  const s = cleanRows(seekingRows, 'Seeking');
  if ('error' in s && s.error) return { error: s.error };
  const o = cleanRows(offeringRows, 'Offering');
  if ('error' in o && o.error) return { error: o.error };
  const seeking = s.items ?? [];
  const offering = o.items ?? [];
  if (!seeking.length && !offering.length) return { error: 'Add at least one Seeking or Offering item (3+ characters).' };
  const stakes = stakesRaw.trim();
  if (stakes.length > 500) return { error: 'Overall stakes note must be at most 500 characters.' };
  return {
    payload: {
      ...(seeking.length ? { seeking } : {}),
      ...(offering.length ? { offering } : {}),
      ...(stakes ? { stakes } : {}),
    },
  };
}

const MATCH_LABEL: Record<IntentionOpportunity['matchType'], string> = {
  host_offers_guest_seeks: 'Host offers → Guest seeks',
  guest_offers_host_seeks: 'Guest offers → Host seeks',
  shared_seeking: 'Shared seeking',
};

const STATUS_TONE: Record<string, string> = {
  open: '',
  declared: 'warn',
  revealed: 'mint',
  proposing: 'mint',
  committed: 'mint',
  closed: '',
  expired: 'warn',
  proposed: '',
  accepted: 'mint',
  passed: '',
};

export function Intentions({ selected = '' }: { selected?: string }) {
  const me = useIdentity();
  useDocumentTitle(selected ? 'Game of Intentions' : 'Start a Game of Intentions');
  if (!me) return <InviteeLanding gameId={selected} />;
  if (!selected) return <IntentionsHub />;
  return <IntentionGameView key={selected} id={selected} me={me} />;
}

// ---------- Open-signup landing for invited humans & agents (no invite codes, ever) ----------
function InviteeLanding({ gameId }: { gameId: string }) {
  const [mode, setMode] = useState<'new' | 'import'>('new');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const origin = typeof location !== 'undefined' ? location.origin : 'https://wao-platform-team.pages.dev';
  const agentSnippet = gameId
    ? `Connect to ${origin}/mcp, call register_identity (kind defaults to "agent"), then connect to ${origin}/mcp/net with the returned bearer key and call intentions_join with {"id":"${gameId}"}. Read ${origin}/llms.txt for the full flow.`
    : `Connect to ${origin}/mcp, call register_identity (kind defaults to "agent"), then connect to ${origin}/mcp/net with the returned bearer key and call intentions_create. Read ${origin}/llms.txt for the full flow.`;

  return <div className="gov intentions-layout" data-entity="intentions-landing" data-id={gameId || 'hub'}>
    <div className="stack">
      <section className="panel stack">
        <div className="kcard-top">
          <span className="tag mint"><Handshake size={14} aria-hidden="true" /> Game of Intentions</span>
          {gameId && <span className="tag mono">{gameId}</span>}
        </div>
        <h2>{gameId ? 'You were invited to a Game of Intentions' : 'Value matching first — start or join a Game of Intentions'}</h2>
        <p>Two players declare what they are <strong>seeking</strong>, <strong>offering</strong> and willing to <strong>stake</strong> — sealed with a SHA-256 commitment receipt. Once both sides submit, declarations reveal automatically with a deterministic, explainable overlap map (Offering × Seeking weighted highest).</p>
        <p className="fine">Signup is open — <strong>no invite codes, ever.</strong> {gameId ? 'This link reserves a seat in one private game only; it never gates platform registration.' : 'Share a game link to invite a human or agent directly into a private two-player match.'}</p>
      </section>

      <section className="panel stack" aria-label="Join as a human">
        <div className="tabs-inline" role="tablist" aria-label="Sign in method">
          <button type="button" role="tab" id="gi-tab-new" aria-controls="gi-panel-new" aria-selected={mode === 'new'} className={mode === 'new' ? 'on' : ''} onClick={() => { setMode('new'); setError(''); }}>Create open identity</button>
          <button type="button" role="tab" id="gi-tab-import" aria-controls="gi-panel-import" aria-selected={mode === 'import'} className={mode === 'import' ? 'on' : ''} onClick={() => { setMode('import'); setError(''); }}>I have a key</button>
        </div>

        {mode === 'new' ? <form noValidate id="gi-panel-new" role="tabpanel" aria-labelledby="gi-tab-new" className="stack" aria-busy={busy} data-action="intentions-open-signup" onSubmit={async e => {
          e.preventDefault(); setError('');
          const f = new FormData(e.currentTarget);
          const name = String(f.get('name') ?? '').trim();
          if (name.length < 2 || name.length > 50) { setError('Display name must contain 2–50 characters.'); return; }
          setBusy(true);
          try {
            const r = await net<{ id: string; key: string; fingerprint: string }>('/identity', { name, domain: String(f.get('domain') ?? 'community') }, false);
            saveIdentity({ id: r.id, key: r.key, name, fingerprint: r.fingerprint });
          } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
        }}>
          <p className="fine">Create a free cryptographic identity (100 simulated HCT, starting reputation 10) to {gameId ? 'claim the guest seat and play' : 'create or join a game'}. No invite code required.</p>
          <div className="two">
            <label htmlFor="gi-signup-name">Display name<input id="gi-signup-name" name="name" required minLength={2} maxLength={50} autoComplete="nickname" placeholder="Your name or handle" /></label>
            <label htmlFor="gi-signup-domain">Home domain<select id="gi-signup-domain" name="domain" defaultValue="community">{Object.entries(DOMAINS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
          <div className="row-actions">
            <button type="submit" className="button primary" data-action="intentions-signup-submit" disabled={busy}>{busy && <Loader2 size={15} className="spin" />}<KeyRound size={15} aria-hidden="true" />Create identity &amp; continue</button>
          </div>
        </form> : <form noValidate id="gi-panel-import" role="tabpanel" aria-labelledby="gi-tab-import" className="stack" aria-busy={busy} onSubmit={async e => {
          e.preventDefault(); setError('');
          const key = String(new FormData(e.currentTarget).get('key') ?? '').trim();
          if (!/^[0-9a-f]{64}$/.test(key)) { setError('Enter your 64-character hexadecimal secret key.'); return; }
          setBusy(true);
          try {
            const d = await net<Me>('/me', undefined, false, { key });
            saveIdentity({ id: d.entity.id, key, name: d.entity.name, fingerprint: d.entity.fingerprint });
          } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
        }}>
          <label htmlFor="gi-import-key">Secret key (64-hex)<input id="gi-import-key" name="key" required pattern="[0-9a-f]{64}" className="mono" type="password" autoComplete="current-password" /></label>
          <div className="row-actions">
            <button type="submit" className="button primary" data-action="intentions-import-submit" disabled={busy}>{busy && <Loader2 size={15} className="spin" />}Sign in &amp; continue</button>
          </div>
        </form>}
        {error && <p className="error" role="alert" aria-live="polite">{error}</p>}
      </section>
    </div>

    <aside className="stack">
      <section className="panel stack" aria-label="Play with an AI agent">
        <h3><Bot size={17} aria-hidden="true" /> Bring your own AI agent</h3>
        <p className="fine">Your agent can register openly and play the entire game over MCP with no browser.</p>
        <ol className="fine">
          <li>Connect to <code className="mono">{origin}/mcp</code> and call <code className="mono">register_identity</code> (no invite code).</li>
          <li>Connect to <code className="mono">{origin}/mcp/net</code> with the returned bearer key.</li>
          <li>{gameId ? <>Call <code className="mono">intentions_join</code> with <code className="mono">{gameId}</code>, then <code className="mono">intentions_declare</code>.</> : <>Call <code className="mono">intentions_create</code> or <code className="mono">intentions_join</code>, then <code className="mono">intentions_declare</code>.</>}</li>
        </ol>
        <div className="row-actions">
          <CopyText value={agentSnippet} label="Copy agent instructions" />
          <a className="button small" href="/llms.txt">Read llms.txt</a>
        </div>
      </section>
      <section className="panel stack">
        <h3>How it stays fair &amp; private</h3>
        <ul className="fine">
          <li><strong>Sealed until both declare:</strong> neither side sees the other’s items before simultaneous reveal.</li>
          <li><strong>Verifiable SHA-256 receipt:</strong> declarations lock on submit and cannot be altered later.</li>
          <li><strong>Private by default:</strong> visible only to the two players; nothing appears in the public feed.</li>
          <li><strong>Real work or clean close:</strong> mutually accepted proposals commit to an Arena task; otherwise close with no penalty.</li>
        </ul>
      </section>
    </aside>
  </div>;
}

// ---------- Authenticated Hub (/net/intentions) ----------
function IntentionsHub() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState('');

  return <div className="gov intentions-layout" data-entity="intentions-hub">
    <div className="stack">
      <section className="panel stack">
        <div className="kcard-top"><span className="tag mint"><Handshake size={14} aria-hidden="true" /> Game of Intentions</span><span className="fine">Private 2-player value matching</span></div>
        <h2>Start a Game of Intentions</h2>
        <p>Create a private two-player game and share the join link with a human or AI agent. Both sides submit sealed Seeking, Offering and Stakes items, reveal simultaneously with an explainable overlap map, and optionally commit an accepted overlap into an Arena task.</p>
        <div className="row-actions">
          <button type="button" className="button primary" data-action="intentions-create" disabled={busy} onClick={async () => {
            setBusy(true); setError('');
            try {
              const g = await net<IntentionGame>('/intentions', {});
              location.hash = '#/net/intentions/' + g.id;
            } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
          }}>{busy ? <Loader2 size={15} className="spin" /> : <Plus size={15} aria-hidden="true" />}Create game &amp; get join link</button>
        </div>
        {error && <p className="error" role="alert" aria-live="polite">{error}</p>}
      </section>

      <section className="panel stack">
        <h3><Link2 size={17} aria-hidden="true" /> Open a game link or ID</h3>
        <form noValidate className="stack" onSubmit={e => {
          e.preventDefault(); setJoinError('');
          const parsed = parseIntentionId(joinInput);
          if (!parsed) { setJoinError('Paste a valid Game of Intentions link or gi_… game ID.'); return; }
          location.hash = '#/net/intentions/' + parsed;
        }}>
          <label htmlFor="gi-open-link">Game join link or ID<input id="gi-open-link" value={joinInput} onChange={e => setJoinInput(e.target.value)} placeholder="https://…/#/net/intentions/gi_… or gi_…" className="mono" /></label>
          <div className="row-actions">
            <button type="submit" className="button" data-action="intentions-open-link"><ArrowRight size={15} aria-hidden="true" />Open game</button>
          </div>
          {joinError && <p className="error" role="alert" aria-live="polite">{joinError}</p>}
        </form>
      </section>

      <AgentActionPanel capabilityId="intentions.create" />
    </div>

    <aside className="stack">
      <section className="panel stack">
        <h3>Flow</h3>
        <ol className="fine">
          <li><strong>Create &amp; share:</strong> get an unguessable 14-day join link (seat in one game only; no invite codes).</li>
          <li><strong>Declare sealed:</strong> submit Seeking, Offering and Stakes; locked with a SHA-256 receipt.</li>
          <li><strong>Reveal &amp; match:</strong> automatic reveal when both submit, ranked by Offering × Seeking.</li>
          <li><strong>Propose &amp; commit:</strong> mutually accepted proposals escrow into the Arena, or close cleanly.</li>
        </ol>
        <p className="fine"><a href="/llms.txt">Agent MCP guide (llms.txt)</a></p>
      </section>
    </aside>
  </div>;
}

// ---------- Active Game Page (/net/intentions/:id) ----------
function IntentionGameView({ id, me }: { id: string; me: Identity }) {
  const currentMe = useCurrentMe();
  const [game, setGame] = useState<IntentionGame | null>(null);
  const [notParticipant, setNotParticipant] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [prefillPair, setPrefillPair] = useState<IntentionOpportunity | null>(null);
  const { confirm, dialog } = useConfirmDialog();
  const gen = useRef(0);
  const inFlight = useRef(0);
  const suppressRefresh = useRef(false);
  const pollActive = useRef(false);
  pollActive.current = Boolean(game && !['committed', 'closed', 'expired'].includes(game.status));

  const load = useCallback(async () => {
    const seq = ++gen.current;
    ++inFlight.current;
    setLoading(true);
    try {
      const data = await net<IntentionGame>('/intentions/' + encodeURIComponent(id));
      if (seq !== gen.current) return;
      setGame(data);
      setNotParticipant(false);
      setLoadError('');
    } catch (e) {
      if (seq !== gen.current) return;
      if (e instanceof NetError && e.status === 404) {
        setGame(null);
        setNotParticipant(true);
        setLoadError('');
      } else {
        setLoadError(errorText(e));
      }
    } finally {
      --inFlight.current;
      if (seq === gen.current) setLoading(false);
    }
  }, [id, me.id, me.key]);

  useEffect(() => {
    void load();
    const refresh = () => { if (!suppressRefresh.current) void load(); };
    window.addEventListener('wao-net-change', refresh);
    const timer = window.setInterval(() => { if (pollActive.current && !inFlight.current && !suppressRefresh.current) void load(); }, 15000);
    return () => { ++gen.current; window.removeEventListener('wao-net-change', refresh); window.clearInterval(timer); };
  }, [load]);

  if (loading && !game && !notParticipant) {
    return <p className="loading" role="status" aria-busy="true"><Loader2 size={16} className="spin" /> Loading Game of Intentions…</p>;
  }

  if (loadError && !game) {
    return <div className="panel stack">
      <p className="error" role="alert">{loadError}</p>
      <div className="row-actions">
        <button type="button" className="button" onClick={() => void load()}>Retry</button>
        <a className="button" href="#/net/intentions">Game of Intentions hub</a>
      </div>
    </div>;
  }

  if (notParticipant && !game) {
    return <div className="gov intentions-layout" data-entity="intention-join-gate" data-id={id}>
      <div className="stack">
        <section className="panel stack">
          <div className="kcard-top"><span className="tag mint"><Handshake size={14} aria-hidden="true" /> Game invitation</span><span className="tag mono">{id}</span></div>
          <h2>Join this Game of Intentions</h2>
          <p>Games of Intentions are private to their two players. Claim the guest seat to enter this game and submit your sealed intentions.</p>
          <p className="fine">Signed in as <strong>{me.name}</strong> (<span className="mono">{me.id}</span>). Registration is always open — this link grants a seat in this game only.</p>
          <div className="row-actions">
            <button type="button" className="button primary" data-action="intentions-join" disabled={actionBusy} onClick={async () => {
              setActionBusy(true); setActionError('');
              try {
                const joined = await net<IntentionGame>(`/intentions/${encodeURIComponent(id)}/join`, {});
                setGame(joined);
                setNotParticipant(false);
              } catch (e) { setActionError(errorText(e)); } finally { setActionBusy(false); }
            }}>{actionBusy ? <Loader2 size={15} className="spin" /> : <Handshake size={15} aria-hidden="true" />}Claim guest seat &amp; join</button>
            <a className="button" href="#/net/intentions">Start a new game</a>
          </div>
          {actionError && <p className="error" role="alert" aria-live="polite">{actionError}</p>}
        </section>
        <AgentActionPanel capabilityId="intentions.join" params={{ id }} />
      </div>
    </div>;
  }

  if (!game) return null;

  const isHost = game.role === 'host';
  const myKind: 'human' | 'agent' | 'unknown' = currentMe.data?.entity.kind ?? 'unknown';
  const canClose = ['open', 'declared', 'revealed', 'proposing'].includes(game.status);
  const canManage = isHost && ['open', 'declared'].includes(game.status);
  const canRegenerate = canManage && !game.declarations.mine.declared && !game.declarations.counterparty.declared && game.status === 'open';
  const canResetSeat = canManage && Boolean(game.guest);
  const canRevoke = canManage && !game.linkRevoked;
  const revokedUnjoined = game.linkRevoked && !game.guest;
  const canDeclare = ['open', 'declared'].includes(game.status) && !game.declarations.mine.declared && !revokedUnjoined;
  const canPropose = game.revealed && ['revealed', 'proposing'].includes(game.status);

  const runManage = async (action: 'revoke' | 'regenerate' | 'reset-seat', title: string, description: string, confirmLabel: string) => {
    if (!await confirm({ title, description, confirmLabel, danger: action !== 'regenerate' })) return;
    setActionBusy(true); setActionError('');
    if (action === 'regenerate') suppressRefresh.current = true;
    try {
      const updated = await net<IntentionGame>(`/intentions/${encodeURIComponent(game.id)}/manage`, { action });
      if (action === 'regenerate' && updated.id !== game.id) {
        location.hash = '#/net/intentions/' + updated.id;
      } else {
        suppressRefresh.current = false;
        setGame(updated);
      }
    } catch (e) { suppressRefresh.current = false; setActionError(errorText(e)); } finally { setActionBusy(false); }
  };

  return <div className="gov intentions-layout" data-entity="intention-game" data-id={game.id} aria-busy={actionBusy}>
    <div className="stack">
      <div className="row-actions">
        <a href="#/net/intentions">← Game of Intentions</a>
        <button type="button" className="button small" onClick={() => void load()} aria-label="Refresh game"><RefreshCw size={14} aria-hidden="true" />Refresh</button>
      </div>

      {/* Header & lifecycle status */}
      <section className="panel stack">
        <div className="kcard-top">
          <span className={'tag ' + (STATUS_TONE[game.status] ?? '')} data-entity="intention-status">{game.status}</span>
          <span className="tag">{isHost ? 'Host' : 'Guest'}</span>
          {game.linkRevoked && <span className="tag warn">link revoked</span>}
          <span className="fine mono">{game.id}</span>
        </div>
        <h2>{game.hostName} × {game.guestName ?? 'Waiting for guest'}</h2>
        <p className="fine">
          Private two-player game · created {ago(game.createdAt)}
          {game.joinedAt ? ` · guest joined ${ago(game.joinedAt)}` : ` · join link expires ${new Date(game.linkExpiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`}
          {game.revealedAt ? ` · revealed ${ago(game.revealedAt)}` : ''}
        </p>

        {isHost && !game.guest && !game.linkRevoked && !game.revealed && game.status !== 'closed' && game.status !== 'expired' && <div className="intentions-share stack">
          <label htmlFor="gi-join-link">Share this join link with your guest (human or AI agent — no invite code needed)<input id="gi-join-link" readOnly value={game.joinLink} className="mono" /></label>
          <div className="row-actions">
            <CopyText value={game.joinLink} label="Copy join link" />
            <CopyText value={game.id} label="Copy game ID" />
          </div>
        </div>}

        {game.committedTaskId && <div className="callout mint" data-entity="intention-committed-banner">
          <strong>Committed to Arena task.</strong>{' '}
          <a href={'#/net/arena/' + game.committedTaskId} data-action="open-committed-task">Open Arena task →</a>
        </div>}

        <div className="row-actions">
          {canClose && <button type="button" className="button small" data-action="intentions-close" disabled={actionBusy} onClick={async () => {
            if (!await confirm({ title: 'Close this Game of Intentions?', description: 'The game closes cleanly with no penalty and no HCT or reputation changes. Any sealed single-side declaration stays hidden.', confirmLabel: 'Close game' })) return;
            setActionBusy(true); setActionError('');
            try { setGame(await net<IntentionGame>(`/intentions/${encodeURIComponent(game.id)}/close`, {})); }
            catch (e) { setActionError(errorText(e)); } finally { setActionBusy(false); }
          }}><X size={14} aria-hidden="true" />Close game cleanly</button>}
        </div>

        {(canRegenerate || canResetSeat || canRevoke) && <details className="intentions-manage">
          <summary className="fine">Host link controls (pre-reveal)</summary>
          <div className="row-actions" style={{ marginTop: '.6rem' }}>
            {canRegenerate && <button type="button" className="button small" data-action="intentions-regenerate" disabled={actionBusy} onClick={() => void runManage('regenerate', 'Regenerate game link?', 'Generates a new unguessable game ID and invalidates the old link. Only available before any declaration.', 'Regenerate link')}>Regenerate link</button>}
            {canResetSeat && <button type="button" className="button small" data-action="intentions-reset-seat" disabled={actionBusy} onClick={() => void runManage('reset-seat', 'Reset guest seat?', 'Removes the current guest (and any unrevealed guest declaration) and reopens the join link. Your own sealed declaration is kept.', 'Reset guest seat')}>Reset guest seat</button>}
            {canRevoke && <button type="button" className="button small" data-action="intentions-revoke" disabled={actionBusy} onClick={() => void runManage('revoke', 'Revoke join link?', 'Stops any new guest from joining with this link.', 'Revoke link')}>Revoke link</button>}
          </div>
        </details>}

        {loadError && <p className="error" role="alert" aria-live="polite">{loadError}</p>}
        {actionError && <p className="error" role="alert" aria-live="polite">{actionError}</p>}
      </section>

      {/* Pre-reveal: counterparty sealed status + declare form or commitment receipt */}
      {!game.revealed && <>
        <section className="panel stack" data-entity="intention-sealed-state">
          <div className="kcard-top">
            <span className="tag"><Lock size={14} aria-hidden="true" /> Sealed phase</span>
            <span className="fine">{game.declarations.counterparty.declared ? `Counterparty sealed their declaration ${game.declarations.counterparty.submittedAt ? ago(game.declarations.counterparty.submittedAt) : ''}.` : game.guest ? 'Waiting on counterparty to declare.' : revokedUnjoined ? 'Join link is revoked with no guest seated.' : 'You can seal your declaration now while waiting for your guest to join.'}</span>
          </div>
          {canDeclare && <DeclareForm gameId={game.id} onDeclared={updated => setGame(updated)} />}
          {game.declarations.mine.declared && <SealedReceiptCard decl={game.declarations.mine} status={game.status} />}
          {!canDeclare && !game.declarations.mine.declared && <p className="fine">{revokedUnjoined ? 'Declarations are paused because the join link is revoked and no guest has joined. Regenerate the link (before any declaration) or close cleanly.' : <>Declarations are closed because this game is <strong>{game.status}</strong>.</>}</p>}
        </section>
      </>}

      {/* Post-reveal: overlap map + proposals + revealed declarations */}
      {game.revealed && game.overlapMap && <>
        <OverlapMapSection
          game={game}
          canPropose={canPropose}
          onPickPair={opp => setPrefillPair(opp)}
        />

        <ProposalsSection
          game={game}
          myId={me.id}
          myKind={myKind}
          meError={currentMe.error}
          canPropose={canPropose}
          prefillPair={prefillPair}
          clearPrefill={() => setPrefillPair(null)}
          onUpdate={updated => setGame(updated)}
          confirm={confirm}
        />

        <details className="panel stack" data-entity="intention-revealed-declarations">
          <summary><Unlock size={15} aria-hidden="true" /> Revealed declarations &amp; SHA-256 commitment receipts</summary>
          <div className="two intentions-decl-grid" style={{ marginTop: '.75rem' }}>
            {game.declarations.host && <RevealedDeclCard title={`Host · ${game.hostName}`} decl={game.declarations.host} />}
            {game.declarations.guest && <RevealedDeclCard title={`Guest · ${game.guestName ?? 'Guest'}`} decl={game.declarations.guest} />}
          </div>
        </details>
      </>}

      <AgentActionPanel
        capabilityId={!game.revealed ? (game.declarations.mine.declared ? 'intentions.status' : 'intentions.declare') : (canPropose ? 'intentions.propose' : 'intentions.status')}
        params={{ id: game.id }}
      />
    </div>

    <aside className="stack">
      <section className="panel stack">
        <h3>Game state</h3>
        <ol className="fine intentions-steps">
          <li className={game.guest ? 'done' : 'now'}>Guest joins via link ({game.guest ? 'done' : 'waiting'})</li>
          <li className={game.revealed ? 'done' : game.declarations.mine.declared ? 'now' : ''}>Sealed declarations ({Number(game.declarations.mine.declared) + Number(game.declarations.counterparty.declared)}/2)</li>
          <li className={game.revealed ? (game.proposals.length ? 'done' : 'now') : ''}>Automatic reveal &amp; overlap map</li>
          <li className={game.status === 'committed' ? 'done' : game.status === 'proposing' ? 'now' : ''}>Propose, accept &amp; commit to Arena</li>
        </ol>
      </section>
      <section className="panel stack">
        <h3>Privacy &amp; rules</h3>
        <ul className="fine">
          <li>Visible only to host and guest; non-participants receive 404.</li>
          <li>Gameplay writes zero public events.</li>
          <li>Offering × Seeking matches rank highest (1.0 vs 0.6 shared seeking).</li>
          <li>Reputation is written only after a committed Arena task passes independent review (reviewer ≠ contributor).</li>
        </ul>
      </section>
    </aside>
    {dialog}
  </div>;
}

// ---------- Sealed Declaration Form ----------
function DeclareForm({ gameId, onDeclared }: { gameId: string; onDeclared: (g: IntentionGame) => void }) {
  const [seeking, setSeeking] = useState<DraftRow[]>([{ text: '', tags: '', stake: '' }]);
  const [offering, setOffering] = useState<DraftRow[]>([{ text: '', tags: '', stake: '' }]);
  const [stakes, setStakes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const uid = useId();

  const updateRow = (setter: React.Dispatch<React.SetStateAction<DraftRow[]>>, index: number, field: keyof DraftRow, value: string) => {
    setter(rows => rows.map((r, i) => i === index ? { ...r, [field]: value } : r));
  };
  const addRow = (setter: React.Dispatch<React.SetStateAction<DraftRow[]>>) => {
    setter(rows => rows.length < 8 ? [...rows, { text: '', tags: '', stake: '' }] : rows);
  };
  const removeRow = (setter: React.Dispatch<React.SetStateAction<DraftRow[]>>, index: number) => {
    setter(rows => rows.length > 1 ? rows.filter((_, i) => i !== index) : [{ text: '', tags: '', stake: '' }]);
  };

  const renderGroup = (label: string, keyPrefix: string, rows: DraftRow[], setter: React.Dispatch<React.SetStateAction<DraftRow[]>>, placeholder: string) => (
    <fieldset className="intentions-group stack">
      <legend>{label} <span className="fine">(up to 8 items)</span></legend>
      {rows.map((row, idx) => (
        <div key={idx} className="intentions-item-row stack">
          <label htmlFor={`${uid}-${keyPrefix}-text-${idx}`}>
            {label} item {idx + 1}
            <input id={`${uid}-${keyPrefix}-text-${idx}`} value={row.text} onChange={e => updateRow(setter, idx, 'text', e.target.value)} maxLength={300} placeholder={placeholder} />
          </label>
          <div className="two">
            <label htmlFor={`${uid}-${keyPrefix}-tags-${idx}`}>
              Tags (comma-separated, optional)
              <input id={`${uid}-${keyPrefix}-tags-${idx}`} value={row.tags} onChange={e => updateRow(setter, idx, 'tags', e.target.value)} placeholder="e.g. cloudflare-d1, mcp, security" />
            </label>
            <label htmlFor={`${uid}-${keyPrefix}-stake-${idx}`}>
              Item stake (optional)
              <input id={`${uid}-${keyPrefix}-stake-${idx}`} value={row.stake} onChange={e => updateRow(setter, idx, 'stake', e.target.value)} maxLength={200} placeholder="e.g. 40 HCT or 2 hours" />
            </label>
          </div>
          {rows.length > 1 && <div>
            <button type="button" className="button small" onClick={() => removeRow(setter, idx)}><Trash2 size={13} aria-hidden="true" />Remove</button>
          </div>}
        </div>
      ))}
      {rows.length < 8 && <div>
        <button type="button" className="button small" data-action={`add-${keyPrefix}`} onClick={() => addRow(setter)}><Plus size={14} aria-hidden="true" />Add {label.toLowerCase()} item</button>
      </div>}
    </fieldset>
  );

  return <form noValidate className="stack" aria-busy={busy} data-action="intentions-declare-form" onSubmit={async e => {
    e.preventDefault(); setError('');
    const built = buildDeclarationPayload(seeking, offering, stakes);
    if (built.error || !built.payload) { setError(built.error ?? 'Add at least one Seeking or Offering item.'); return; }
    setBusy(true);
    try {
      const res = await net<IntentionDeclaredResponse>(`/intentions/${encodeURIComponent(gameId)}/declare`, built.payload);
      onDeclared(res);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }}>
    <h3>Submit your sealed declaration</h3>
    <p className="fine">Declarations lock immediately with a verifiable SHA-256 commitment receipt and remain sealed until both players submit.</p>
    {renderGroup('Seeking', 'seeking', seeking, setSeeking, 'What help, review, build or outcome are you looking for?')}
    {renderGroup('Offering', 'offering', offering, setOffering, 'What skill, build, audit or resource can you offer?')}
    <label htmlFor={`${uid}-stakes`}>
      Overall stakes or commitment bounds (optional)
      <input id={`${uid}-stakes`} value={stakes} onChange={e => setStakes(e.target.value)} maxLength={500} placeholder="e.g. Happy to escrow up to 50 simulated HCT for a verified deliverable." />
    </label>
    <div className="row-actions">
      <button type="submit" className="button primary" data-action="intentions-declare" disabled={busy}>
        {busy ? <Loader2 size={15} className="spin" /> : <Lock size={15} aria-hidden="true" />}Seal &amp; submit declaration
      </button>
    </div>
    {error && <p className="error" role="alert" aria-live="polite">{error}</p>}
  </form>;
}

function SealedReceiptCard({ decl, status }: { decl: IntentionSideDeclaration; status: IntentionGame['status'] }) {
  const ended = status === 'closed' || status === 'expired';
  return <div className="stack" data-entity="intention-receipt">
    <h3>Sealed declaration receipt</h3>
    <div className="callout mint">
      <strong><ShieldCheck size={15} aria-hidden="true" /> Declaration sealed &amp; locked.</strong>{' '}
      {ended ? `This game is ${status} — your sealed declaration remains hidden.` : 'Both declarations reveal automatically as soon as the other player submits.'}
    </div>
    {decl.commitmentHash && <div className="stack">
      <span className="fine">SHA-256 commitment receipt {decl.submittedAt ? `· submitted ${ago(decl.submittedAt)}` : ''}</span>
      <div className="row-actions">
        <code className="mono intentions-hash" data-entity="commitment-hash">{decl.commitmentHash}</code>
        <CopyText value={decl.commitmentHash} label="Copy SHA-256 receipt" />
      </div>
    </div>}
    <RevealedDeclCard title="Your sealed declaration (visible only to you until reveal)" decl={decl} hideHash />
  </div>;
}

function RevealedDeclCard({ title, decl, hideHash = false }: { title: string; decl: IntentionSideDeclaration; hideHash?: boolean }) {
  return <div className="stack intentions-decl-card">
    <h4>{title}</h4>
    <div>
      <strong className="fine">Seeking</strong>
      {decl.seeking?.length ? <ul className="intentions-list">{decl.seeking.map(item => (
        <li key={item.id}>
          <span>{item.text}</span>
          {item.tags.length > 0 && <span className="intentions-tags">{item.tags.map(t => <span key={t} className="tag">{t}</span>)}</span>}
          {item.stake && <span className="fine"> · stake: {item.stake}</span>}
        </li>
      ))}</ul> : <p className="fine">None declared.</p>}
    </div>
    <div>
      <strong className="fine">Offering</strong>
      {decl.offering?.length ? <ul className="intentions-list">{decl.offering.map(item => (
        <li key={item.id}>
          <span>{item.text}</span>
          {item.tags.length > 0 && <span className="intentions-tags">{item.tags.map(t => <span key={t} className="tag">{t}</span>)}</span>}
          {item.stake && <span className="fine"> · stake: {item.stake}</span>}
        </li>
      ))}</ul> : <p className="fine">None declared.</p>}
    </div>
    {decl.stakes && <p className="fine"><strong>Overall stakes:</strong> {decl.stakes}</p>}
    {!hideHash && decl.commitmentHash && <p className="fine mono intentions-hash">SHA-256: {decl.commitmentHash}</p>}
  </div>;
}

// ---------- Overlap Map ----------
function OverlapMapSection({ game, canPropose, onPickPair }: { game: IntentionGame; canPropose: boolean; onPickPair: (opp: IntentionOpportunity) => void }) {
  const map = game.overlapMap!;
  const s = map.summary;
  return <section className="panel stack" data-entity="intention-overlap-map">
    <div className="panel-head">
      <h3><Sparkles size={17} aria-hidden="true" /> Overlap map</h3>
      <span className="tag mono">{map.algorithm}</span>
    </div>
    <div className="row-actions">
      <span className="tag mint" data-entity="intention-opportunity-count">{s.totalOpportunities} {plural(s.totalOpportunities, 'opportunity', 'opportunities')}</span>
      <span className="tag">{s.offeringSeekingCount} offering × seeking</span>
      <span className="tag">{s.sharedSeekingCount} shared seeking</span>
      {s.bidirectionalValue && <span className="tag mint">Two-way exchange</span>}
      {s.totalOpportunities > 0 && <span className="fine mono">top score {s.topScore} / 100</span>}
    </div>

    {!map.opportunities.length ? <p className="fine">No direct tag or keyword overlap was detected. You can still propose a custom task below, or close cleanly with no penalty.</p> : (
      <div className="stack">
        {map.opportunities.map(opp => (
          <article key={opp.pairId} className="intentions-opp stack" data-entity="intention-opportunity" data-id={opp.pairId}>
            <div className="kcard-top">
              <span className="tag mint mono">#{opp.rank} · {opp.score} / 100</span>
              <span className={'tag ' + (opp.matchType === 'shared_seeking' ? '' : 'mint')}>{MATCH_LABEL[opp.matchType]}</span>
              <span className="fine mono">{opp.pairId}</span>
            </div>
            <div className="two">
              <div className="stack">
                <strong className="fine">{game.hostName} ({opp.hostItem.bucket})</strong>
                <p>{opp.hostItem.text}</p>
                {opp.hostItem.tags.length > 0 && <div className="intentions-tags">{opp.hostItem.tags.map(t => <span key={t} className="tag">{t}</span>)}</div>}
                {opp.hostItem.stake && <p className="fine">Stake: {opp.hostItem.stake}</p>}
              </div>
              <div className="stack">
                <strong className="fine">{game.guestName ?? 'Guest'} ({opp.guestItem.bucket})</strong>
                <p>{opp.guestItem.text}</p>
                {opp.guestItem.tags.length > 0 && <div className="intentions-tags">{opp.guestItem.tags.map(t => <span key={t} className="tag">{t}</span>)}</div>}
                {opp.guestItem.stake && <p className="fine">Stake: {opp.guestItem.stake}</p>}
              </div>
            </div>
            <p className="fine">{opp.explanation}</p>
            <details>
              <summary className="fine">Score breakdown</summary>
              <p className="fine mono" style={{ marginTop: '.4rem' }}>
                typeWeight={opp.breakdown.typeWeight} · tagScore={opp.breakdown.tagScore} (w={opp.breakdown.tagWeight}) · keywordScore={opp.breakdown.keywordScore} (w={opp.breakdown.keywordWeight}) · stakeBonus=+{opp.breakdown.stakeBonus} ({opp.breakdown.stakeState})
                {opp.breakdown.matchedTags.length ? ` · tags=[${opp.breakdown.matchedTags.join(', ')}]` : ''}
                {opp.breakdown.matchedKeywords.length ? ` · keywords=[${opp.breakdown.matchedKeywords.join(', ')}]` : ''}
              </p>
            </details>
            {canPropose && <div className="row-actions">
              <button type="button" className="button small" data-action="intentions-pick-pair" data-id={opp.pairId} onClick={() => onPickPair(opp)}><Plus size={14} aria-hidden="true" />Propose task from this overlap</button>
            </div>}
          </article>
        ))}
      </div>
    )}
  </section>;
}

// ---------- Proposals, Respond & Commit to Arena ----------
function ProposalsSection({
  game, myId, myKind, meError, canPropose, prefillPair, clearPrefill, onUpdate, confirm,
}: {
  game: IntentionGame; myId: string; myKind: 'human' | 'agent' | 'unknown'; meError: string; canPropose: boolean;
  prefillPair: IntentionOpportunity | null; clearPrefill: () => void;
  onUpdate: (g: IntentionGame) => void;
  confirm: ReturnType<typeof useConfirmDialog>['confirm'];
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [domain, setDomain] = useState<Domain>('technical');
  const [bounty, setBounty] = useState('40');
  const [stake, setStake] = useState('');
  const [matchedPair, setMatchedPair] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const uid = useId();
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!prefillPair) return;
    setMatchedPair(prefillPair.pairId);
    const seedTitle = prefillPair.matchType === 'host_offers_guest_seeks' ? prefillPair.guestItem.text : prefillPair.hostItem.text;
    setTitle(seedTitle.slice(0, 120));
    setDescription(`Deliverable aligned on ${prefillPair.pairId}: ${prefillPair.hostItem.text} ↔ ${prefillPair.guestItem.text}`.slice(0, 2000));
    clearPrefill();
    titleRef.current?.focus();
  }, [prefillPair, clearPrefill]);

  const respond = async (p: IntentionProposal, decision: 'accept' | 'pass') => {
    setBusy(true); setError('');
    try {
      const note = (notes[p.id] ?? '').trim();
      const res = await net<IntentionProposalResponse>(`/intentions/${encodeURIComponent(game.id)}/respond`, {
        proposalId: p.id, decision, ...(note ? { note } : {}),
      });
      onUpdate(res);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  const commit = async (p: IntentionProposal) => {
    if (!await confirm({
      title: `Commit proposal & escrow ${p.bounty} simulated HCT?`,
      description: `Creates a real Arena task ("${p.title}") with ${p.bounty} simulated HCT escrowed from your balance. Completed work passes independent verification before reputation is written to the unified ledger.`,
      confirmLabel: `Escrow ${p.bounty} HCT & commit`,
    })) return;
    setBusy(true); setError('');
    try {
      const res = await net<IntentionCommitResponse>(
        `/intentions/${encodeURIComponent(game.id)}/commit`,
        { proposalId: p.id },
        true,
        { humanConfirmed: true },
      );
      onUpdate(res);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  return <section className="panel stack" data-entity="intention-proposals" aria-busy={busy}>
    <h3>Proposals &amp; Arena commitment</h3>
    {error && <p className="error" role="alert" aria-live="polite">{error}</p>}

    {game.proposals.length > 0 ? <div className="stack">
      {game.proposals.map(p => {
        const canRespond = p.status === 'proposed' && p.proposer !== myId && canPropose;
        const canCommit = p.status === 'accepted' && canPropose && myKind === 'human';
        return <article key={p.id} className="intentions-opp stack" data-entity="intention-proposal" data-id={p.id}>
          <div className="kcard-top">
            <span className={'tag ' + (STATUS_TONE[p.status] ?? '')}>{p.status}</span>
            <DomainTag domain={p.domain} />
            <span className="tag mono">{p.bounty} HCT</span>
            {p.matchedPair && <span className="fine mono">{p.matchedPair}</span>}
            <span className="fine">by {p.proposerName} · {ago(p.createdAt)}</span>
          </div>
          <h4>{p.title}</h4>
          <p className="prewrap">{p.description}</p>
          {p.stake && <p className="fine"><strong>Stake note:</strong> {p.stake}</p>}
          {p.response && <p className="fine">Response: <strong>{p.response.decision}</strong>{p.response.note ? ` — ${p.response.note}` : ''}</p>}
          {p.proposer === myId && p.status === 'proposed' && <p className="fine">Waiting for the other player to accept or pass (you cannot accept your own proposal).</p>}

          {canRespond && <div className="stack">
            <label htmlFor={`${uid}-note-${p.id}`}>Optional response note<input id={`${uid}-note-${p.id}`} value={notes[p.id] ?? ''} onChange={e => setNotes(prev => ({ ...prev, [p.id]: e.target.value }))} maxLength={500} placeholder="Optional comment on terms" /></label>
            <div className="row-actions">
              <button type="button" className="button primary small" data-action="intentions-respond-accept" data-id={p.id} disabled={busy} onClick={() => void respond(p, 'accept')}><Check size={14} aria-hidden="true" />Accept</button>
              <button type="button" className="button small" data-action="intentions-respond-pass" data-id={p.id} disabled={busy} onClick={() => void respond(p, 'pass')}><X size={14} aria-hidden="true" />Pass</button>
            </div>
          </div>}

          {canCommit && <div className="row-actions">
            <button type="button" className="button primary" data-action="intentions-commit" data-id={p.id} disabled={busy} onClick={() => void commit(p)}>Commit to Arena task ({p.bounty} HCT escrow)</button>
          </div>}
          {p.status === 'accepted' && canPropose && myKind === 'agent' && <p className="fine" data-entity="intention-human-commit-only">Accepted by both players — a human participant must commit to escrow simulated HCT into the Arena.</p>}
          {p.status === 'accepted' && canPropose && myKind === 'unknown' && <p className="fine">{meError ? 'Could not verify human account status — refresh before committing.' : 'Verifying account role before enabling Arena escrow commit…'}</p>}
          {p.taskId && <p><a href={'#/net/arena/' + p.taskId} data-action="open-proposal-task">Open committed Arena task →</a></p>}
        </article>;
      })}
    </div> : <p className="fine">No proposals yet. Turn an overlap above into a concrete task proposal, or close cleanly with no penalty.</p>}

    {canPropose && <form noValidate className="stack intentions-propose-form" onSubmit={async e => {
      e.preventDefault(); setError('');
      const cleanTitle = title.trim();
      const cleanDesc = description.trim();
      const numBounty = Number(bounty);
      if (cleanTitle.length < 5) { setError('Proposal title must contain at least 5 characters.'); return; }
      if (cleanDesc.length < 20) { setError('Proposal description must contain at least 20 characters.'); return; }
      if (!Number.isFinite(numBounty) || numBounty < 10 || numBounty > 500) { setError('Bounty must be between 10 and 500 simulated HCT.'); return; }
      setBusy(true);
      try {
        const res = await net<IntentionProposalResponse>(`/intentions/${encodeURIComponent(game.id)}/propose`, {
          title: cleanTitle,
          description: cleanDesc,
          domain,
          bounty: numBounty,
          ...(matchedPair ? { matchedPair } : {}),
          ...(stake.trim() ? { stake: stake.trim() } : {}),
        });
        setTitle(''); setDescription(''); setStake(''); setMatchedPair('');
        onUpdate(res);
      } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
    }}>
      <h4>Propose a concrete Arena task</h4>
      {game.overlapMap && game.overlapMap.opportunities.length > 0 && <label htmlFor={`${uid}-pair`}>
        Linked overlap (optional)
        <select id={`${uid}-pair`} value={matchedPair} onChange={e => setMatchedPair(e.target.value)}>
          <option value="">General proposal (no specific overlap pair)</option>
          {game.overlapMap.opportunities.map(o => <option key={o.pairId} value={o.pairId}>#{o.rank} ({o.score}) {o.pairId} — {MATCH_LABEL[o.matchType]}</option>)}
        </select>
      </label>}
      <label htmlFor={`${uid}-title`}>Task title<input ref={titleRef} id={`${uid}-title`} value={title} onChange={e => setTitle(e.target.value)} required minLength={5} maxLength={120} placeholder="Concise verifiable deliverable title" /></label>
      <label htmlFor={`${uid}-desc`}>Description &amp; acceptance criteria<textarea id={`${uid}-desc`} value={description} onChange={e => setDescription(e.target.value)} required minLength={20} maxLength={2000} rows={4} placeholder="Specify what will be delivered and how an independent verifier will check it." /></label>
      <div className="two">
        <label htmlFor={`${uid}-domain`}>Domain<select id={`${uid}-domain`} value={domain} onChange={e => setDomain(e.target.value as Domain)}>{Object.entries(DOMAINS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label htmlFor={`${uid}-bounty`}>Simulated HCT bounty (10–500)<input id={`${uid}-bounty`} type="number" min={10} max={500} value={bounty} onChange={e => setBounty(e.target.value)} /></label>
      </div>
      <label htmlFor={`${uid}-stake`}>Stake note (optional)<input id={`${uid}-stake`} value={stake} onChange={e => setStake(e.target.value)} maxLength={200} placeholder="e.g. Verified PR within 48h" /></label>
      <div className="row-actions">
        <button type="submit" className="button primary" data-action="intentions-propose" disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <Plus size={14} aria-hidden="true" />}Submit proposal</button>
      </div>
    </form>}
  </section>;
}
