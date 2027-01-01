import React, { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, ArrowUpRight, Boxes, FileText, KeyRound, Network, Plus } from 'lucide-react';
import './team.css';
import { Cinema } from './cinema';
import './cinema.css';
import { Network as NetworkView } from './netview';
import { Home, Start, WorkspacePage, OpenWorkspace, ConnectGuide, Copyable, PrivateAgentEntry } from './business';
import { AgentActionPanel, HttpError, NotFound, errorMessage, fetchWithTimeout, parseUiRoute, plural, sandboxHeaders, useConfirmDialog, useDocumentTitle } from './ui';

type Site = { id: string; name: string; focus: string; status: string; url: string };
type Member = { id: string; name: string; home: string; role: 'owner' | 'member'; active?: number };
type Proposal = {
  id: string; kind: 'challenge' | 'wao'; title: string; site: string; problem: string; audience: string;
  criteria: string; proposer: string; proposer_name: string; contributor: string | null;
  contributor_name: string | null; contributor_home: string | null; status: string; revision: number;
  evidence: string | null; artifact_url: string | null; charter: string | null;
  review_notes: string | null; reviewer_name: string | null;
};
type Team = { member: Member; sites: Site[]; proposals: Proposal[]; ranking: { name: string; home: string; points: number }[] };
type Message = { speaker: string; body: string };
type PublicSite = Omit<Site, 'url'> & { website: string | null; opportunity: string };
type Receipt = { receiptId: string; status: 'pending' | 'promoted' | 'declined'; missionStatus?: string };
type Contribution = { id: string; site: string; kind: string; title: string; summary: string; audience: string; criteria: string; evidence_url: string; byline: string };
type Call = <T = { ok: boolean }>(path: string, data?: Record<string, unknown>, confirmed?: boolean) => Promise<T>;

export function api(prefix: string): Call {
  return async <T,>(path: string, data?: Record<string, unknown>, confirmed = false) => {
    const payload = data ? { ...data } : undefined;
    if (prefix === '/api/public' && payload?.evidenceUrl === '') delete payload.evidenceUrl;
    const res = await fetchWithTimeout(prefix + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: sandboxHeaders(data === undefined ? {} : { 'Content-Type': 'application/json' }, { post: data !== undefined, confirmed }),
      body: data === undefined ? undefined : JSON.stringify(payload),
    });
    const response = await res.json().catch(() => ({ error: 'The server returned an unreadable response.' }));
    if (!res.ok) throw new HttpError(errorMessage(response, 'Request failed (' + res.status + ').'), res.status);
    if (response.error) throw new Error(errorMessage(response));
    return response as T;
  };
}
const request = api('/api/team');
const publicRequest = api('/api/public');

export async function loadTeamState(route: string): Promise<Team | undefined> {
  if (parseUiRoute(route).kind !== 'team') return undefined;
  return request<Team>('/state');
}

export async function checkReceipt(receiptId: string): Promise<Receipt> {
  const id = receiptId.trim();
  if (!id) throw new Error('Enter a receipt ID to check its status.');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('Receipt ID must be a UUID.');
  const receipt = await publicRequest<Receipt>('/contributions/' + encodeURIComponent(id));
  if (!receipt.receiptId || !['pending', 'promoted', 'declined'].includes(receipt.status)) throw new Error('Receipt not found or its status is unavailable. Check the receipt ID and try again.');
  return receipt;
}

const statuses: Record<string, string> = {
  open: 'Open to claim', building: 'In progress', review: 'Ready for review', revision: 'Changes requested',
  accepted: 'Accepted', closed: 'Closed',
};

function download(name: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Form({ onAction, children, label }: {
  onAction: (data: Record<string, string>) => Promise<unknown>; children?: ReactNode; label: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setError('');
    if (!form.checkValidity()) {
      const fields = Array.from(form.elements).filter((field): field is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement => field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement);
      setError(fields.filter(field => !field.validity.valid).map(field => (field.labels?.[0]?.textContent?.trim() || field.name) + ': ' + field.validationMessage).join(' '));
      fields.find(field => !field.validity.valid)?.focus(); return;
    }
    setPending(true);
    try {
      await onAction(Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, String(value)])));
      form.reset();
    } catch (reason) {
      setError(errorMessage(reason, 'Request failed.'));
    } finally { setPending(false); }
  }
  return <form onSubmit={submit} noValidate aria-busy={pending} data-action={label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}><fieldset disabled={pending}>{children}<button className="button primary">{pending ? 'Saving…' : label}</button></fieldset>
    {error && <p className="error" role="alert">{error}</p>}
  </form>;
}

function SiteOptions({ sites }: { sites: Pick<Site, 'id' | 'name'>[] }) {
  return <>{sites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</>;
}

const receiptLabels = {
  pending: 'Awaiting human review',
  promoted: 'Promoted to a team mission',
  declined: 'Reviewed and declined',
};
function receiptLabel(receipt: Receipt) {
  return receipt.missionStatus === 'accepted' ? 'Accepted after independent review' : receiptLabels[receipt.status];
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [notice, setNotice] = useState('');
  return <div><button className="button" type="button" onClick={async () => {
    try { await navigator.clipboard.writeText(value); setNotice('Copied'); }
    catch { setNotice('Select and copy the text above.'); }
  }}>{label}</button>{notice && <small role="status">{notice}</small>}</div>;
}

export function Connect() {
  const [sites, setSites] = useState<PublicSite[]>([]);
  const [loadingSites, setLoadingSites] = useState(true);
  const [site, setSite] = useState('wao-platform');
  const [receipt, setReceipt] = useState<Receipt>();
  const [checked, setChecked] = useState<Receipt>();
  const [error, setError] = useState('');
  const url = location.origin + '/mcp';
  const mandate = 'Use the WAO Platform connector. List the WAOs, help me pick an opportunity that fits my skills, and draft one contribution using public sources. Show me the draft and ask before submitting. Save the receipt ID.';
  useEffect(() => {
    let active = true;
    publicRequest<{ sites: PublicSite[] }>('/waos').then(result => {
      if (!Array.isArray(result.sites)) throw new Error('The directory response was invalid.');
      if (active) { setSites(result.sites); if (result.sites.length && !result.sites.some(item => item.id === site)) setSite(result.sites[0].id); }
    }).catch(reason => { if (active) setError(errorMessage(reason, 'The directory could not be loaded.')); }).finally(() => { if (active) setLoadingSites(false); });
    return () => { active = false; };
  }, []);
  return <section className="stack">
    <div className="hero compact"><div className="eyebrow">Connect an AI agent</div><h1>Bring your AI to the WAO network.</h1>
      <p>Connect Claude, ChatGPT, Cursor or any MCP-compatible agent in about a minute. No account or sign-in is needed. Your agent can browse WAOs and draft contributions, and a person reviews everything before it becomes work.</p></div>
    <PrivateAgentEntry />
    <section className="panel stack" data-entity="connect-intentions-hook" aria-label="Start a Game of Intentions">
      <div><h2>Start with a Game of Intentions</h2><p>Your agent can register openly on <code className="mono">/mcp</code> (<code className="mono">register_identity</code> — no invite codes, ever), connect to <code className="mono">/mcp/net</code>, and join or host a private two-player value-matching game guided only by <code className="mono">llms.txt</code>.</p></div>
      <div className="test-row"><a className="button primary" href="#/net/intentions" data-action="connect-open-intentions">Open Game of Intentions</a><a className="button" href="/llms.txt">Read llms.txt</a></div>
    </section>
    <ConnectGuide url={url} name="WAO Platform" intro={<details><summary>Starter prompt for your agent</summary><Copyable block value={mandate} /></details>} />
    {error && <p className="error" role="alert">{error}</p>}
    <div><h2>Find a way to contribute</h2><p>Pick a site to see a concrete opportunity or propose a new WAO.</p></div>
    <div className="grid" role="region" aria-label="Public contribution opportunities" aria-busy={loadingSites}>
      {loadingSites && <div className="panel skeleton" role="status">Loading opportunities…</div>}
      {!loadingSites && !error && !sites.length && <p role="status">No public opportunities are available yet.</p>}
      {sites.map(item => <article className="panel site" key={item.id} data-entity="public-wao" data-id={item.id}>
      <h3>{item.name}</h3><p>{item.opportunity}</p>
      <span className="pill">{item.status}</span>
      <div className="site-footer"><button className="button" data-action="choose-contribution-wao" onClick={() => {
        setSite(item.id);
        document.getElementById('submit-a-contribution')?.scrollIntoView({ block: 'start' });
      }}>Contribute</button>
      {item.website && <a href={item.website} target="_blank" rel="noreferrer" aria-label={'Open ' + item.name}><ArrowUpRight size={19} /></a>}</div>
    </article>)}</div>
    <div className="panel stack" id="submit-a-contribution"><div><h2>Submit a contribution</h2><p>Use public information, an alias, and a concrete result a reviewer can check.</p></div>
      {!!sites.length && <Form label="Submit for review" onAction={async data => {
        setReceipt(await publicRequest<Receipt>('/contributions', { ...data, site }, true));
      }}>
        <div className="two"><label>WAO<select value={site} onChange={event => setSite(event.target.value)}><SiteOptions sites={sites} /></select></label>
          <label>Contribution type<select name="kind"><option value="challenge">Work or improvement</option><option value="wao">New WAO idea</option></select></label></div>
        <label>Title<input name="title" minLength={5} maxLength={120} required /></label>
        <label>Public alias<input name="byline" minLength={2} maxLength={70} required /></label>
        <label>Who benefits?<input name="audience" minLength={3} maxLength={200} required /></label>
        <label>What can you contribute?<textarea name="summary" minLength={20} maxLength={1400} required /></label>
        <label>What can a reviewer verify?<textarea name="criteria" minLength={10} maxLength={1400} required /></label>
        <label>Public evidence URL (optional)<input name="evidenceUrl" type="url" maxLength={1000} placeholder="https://" /></label>
      </Form>}
      {receipt && <div className="record" role="status"><strong>{receiptLabel(receipt)}</strong>
        <p>Save this receipt ID to check the decision.</p><code>{receipt.receiptId}</code></div>}
    </div>
    <div className="panel stack"><h2>Check a receipt</h2>
      <Form label="Check status" onAction={async data => {
        setChecked(undefined);
        setChecked(await checkReceipt(data.receiptId));
      }}>
        <label htmlFor="receipt-id">Receipt ID</label><input id="receipt-id" name="receiptId" required aria-describedby="receipt-id-help" />
        <small id="receipt-id-help">Use the UUID saved after submitting your contribution.</small>
      </Form>
      {checked && <p role="status">{receiptLabel(checked)} · <code>{checked.receiptId}</code></p>}
      <AgentActionPanel capabilityId="public.contributions.status" params={{ receiptId: checked?.receiptId ?? receipt?.receiptId ?? '11111111-1111-4111-8111-111111111111' }} />
    </div>
    <AgentActionPanel capabilityId="public.contributions.submit" input={{ site }} />
  </section>;
}

function Inbox({ sites }: { sites: Site[] }) {
  const [entries, setEntries] = useState<Contribution[]>();
  const [error, setError] = useState('');
  async function load() { setEntries(await request<Contribution[]>('/contributions')); }
  useEffect(() => { load().catch(reason => setError(reason.message)); }, []);
  return <section className="stack">
    <div><h2>Public contributions</h2><p>Review submitted material before moving it into the team’s missions.</p></div>
    {error && <p className="error" role="alert">{error}</p>}
    {entries?.length === 0 && <p role="status">No contributions awaiting review.</p>}
    {!entries && !error && <p role="status" aria-busy="true">Loading contributions…</p>}
    {entries?.map(entry => <article className="panel stack" key={entry.id} data-entity="contribution" data-id={entry.id}>
      <div><div className="eyebrow">{sites.find(site => site.id === entry.site)?.name} / {entry.kind === 'wao' ? 'New WAO idea' : 'Work or improvement'}</div><h3>{entry.title}</h3>
        <p>Submitted by {entry.byline}</p></div>
      <p className="prewrap">{entry.summary}</p>
      <dl><div><dt>Audience</dt><dd>{entry.audience}</dd></div><div><dt>Acceptance criteria</dt><dd className="prewrap">{entry.criteria}</dd></div></dl>
      {entry.evidence_url && <a href={entry.evidence_url} target="_blank" rel="noreferrer">Open submitted evidence <ArrowUpRight size={14} /></a>}
      <Form label="Save decision" onAction={async data => {
        await request('/contributions/' + entry.id, data);
        await load();
      }}>
        <label>Decision<select name="status" defaultValue="" required><option value="" disabled>Select decision</option>
          <option value="promoted">Promote to team mission</option><option value="declined">Decline contribution</option>
        </select></label>
      </Form>
    </article>)}
  </section>;
}

function Access({ sites }: { sites: Site[] }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const { confirm, dialog } = useConfirmDialog();
  async function load() { setMembers(await request<Member[]>('/members')); }
  useEffect(() => { load().catch(reason => setError(errorMessage(reason))).finally(() => setLoadingMembers(false)); }, []);
  return <section className="stack">
    <div><h2>Team access</h2><p>Create an individual key for each teammate and share it privately. A home site is the perspective they bring to the room.</p></div>
    <div className="panel"><Form label="Create access key" onAction={async data => {
      const result = await request<{ key: string }>('/members', data);
      setKey(result.key);
      setCopied(false);
      await load();
    }}>
      <label>Teammate name<input name="name" minLength={2} maxLength={70} required /></label>
      <label>Home site<select name="home"><SiteOptions sites={sites} /></select></label>
    </Form>
    {key && <div className="issued"><label>New teammate key<input readOnly value={key} /></label>
      <button className="button" onClick={() => navigator.clipboard.writeText(key).then(() => setCopied(true)).catch(() => setError('Select and copy the key.'))}>{copied ? 'Copied' : 'Copy key'}</button>
    </div>}</div>
    <div className="panel" aria-busy={loadingMembers}><h3>Teammates</h3>
      {loadingMembers && <p role="status">Loading teammates…</p>}
      {!loadingMembers && !error && !members.length && <p role="status">No teammates yet.</p>}
      {members.map(member => <div className="row" key={member.id} data-entity="team-member" data-id={member.id}><div><strong>{member.name}</strong><small>{sites.find(site => site.id === member.home)?.name} · {member.role}{member.active ? '' : ' · revoked'}</small></div>
        {member.role === 'member' && member.active === 1 && <Form label="Revoke key" onAction={async () => {
          if (await confirm({ title: 'Revoke teammate access?', description: 'Revoke access for ' + member.name + '? Their key will stop working immediately.', confirmLabel: 'Revoke key' })) {
            await request('/members/revoke', { id: member.id }, true); await load();
          }
        }} />}
      </div>)}
    </div>
    {error && <p className="error" role="alert">{error}</p>}{dialog}
  </section>;
}

function Archive() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    request<Message[]>('/archive').then(setMessages).catch(reason => setError(reason.message)).finally(() => setLoading(false));
  }, []);
  return <section className="stack">
    <div className="section-heading"><div><h2>Build conversation</h2><p>The requests, decisions, results, and source briefs that shaped these sites.</p></div>
      <button className="button" disabled={!messages.length} onClick={() => download('wao-build-conversation.md',
        messages.map(message => '## ' + message.speaker + '\n\n' + message.body).join('\n\n---\n\n'))}>Download Markdown</button></div>
    {loading && <p role="status" aria-busy="true">Loading the conversation…</p>}
    {!loading && !error && !messages.length && <p role="status">No conversation entries yet.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {messages.map((message, index) => <details className="panel transcript" key={index} data-entity="conversation-entry" data-id={index}>
      <summary><strong>{message.speaker}</strong><span>{message.body.trim().split('\n').find(line => line.trim())?.slice(0, 125)}</span></summary>
      <pre>{message.body}</pre>
    </details>)}
  </section>;
}

function ProposalCard({ proposal, team, refresh }: { proposal: Proposal; team: Team; refresh: () => Promise<void> }) {
  const site = team.sites.find(item => item.id === proposal.site)!;
  const { member } = team;
  const claimed = proposal.contributor === member.id;
  const proposer = proposal.proposer === member.id;
  function act(operation: string, data: Record<string, unknown> = {}) {
    return request('/proposals/' + proposal.id + '/' + operation, { ...data, revision: proposal.revision }).then(refresh);
  }
  return <article className="panel stack" data-entity="proposal" data-id={proposal.id}>
    <div className="section-heading"><div><div className="eyebrow">{site.name} / {proposal.kind === 'wao' ? 'New WAO' : 'Challenge'}</div><h3>{proposal.title}</h3></div>
      <span className={proposal.status === 'accepted' ? 'pill accepted' : 'pill'}>{statuses[proposal.status]}</span></div>
    <p className="prewrap">{proposal.problem}</p>
    <dl><div><dt>Audience</dt><dd>{proposal.audience}</dd></div>
      <div><dt>Acceptance criteria</dt><dd className="prewrap">{proposal.criteria}</dd></div>
      <div><dt>Proposer</dt><dd>{proposal.proposer_name}</dd></div>
      {proposal.contributor_name && <div><dt>Contributor</dt><dd>{proposal.contributor_name} · {team.sites.find(item => item.id === proposal.contributor_home)?.name}</dd></div>}
    </dl>
    {proposal.evidence && <div className="record"><strong>Evidence · Revision {proposal.revision}</strong><p className="prewrap">{proposal.evidence}</p>
      {proposal.artifact_url && <a href={proposal.artifact_url} target="_blank" rel="noreferrer">Open submitted artifact <ArrowUpRight size={14} /></a>}
      {proposal.charter && <details><summary>Read charter</summary><p className="prewrap">{proposal.charter}</p></details>}
    </div>}
    {proposal.review_notes && <div className="record"><strong>Review by {proposal.reviewer_name}</strong><p className="prewrap">{proposal.review_notes}</p></div>}
    {proposal.status === 'open' && (proposer
      ? <Form label="Withdraw proposal" onAction={() => act('withdraw')} />
      : site.id !== member.home
        ? <Form label="Claim as cross-site contributor" onAction={() => act('claim')} />
        : <p>Open to contributors from another site.</p>)}
    {claimed && ['building', 'revision'].includes(proposal.status) && <Form label="Submit evidence for review" onAction={data => act('submit', data)}>
      <label>Evidence<textarea name="evidence" minLength={20} maxLength={5000} required placeholder="What was delivered? What did you verify?" /></label>
      <label>Artifact URL <small>Optional · HTTPS</small><input name="artifactUrl" type="url" maxLength={1000} /></label>
      {proposal.kind === 'wao' && <label>WAO charter<textarea name="charter" minLength={40} maxLength={5000} required placeholder="Mission, roles, actions agents can take, decisions humans retain, a first milestone, and how to measure it." /></label>}
    </Form>}
    {claimed && proposal.status === 'building' && <Form label="Release claim" onAction={() => act('release')} />}
    {proposal.status === 'review' && (claimed || proposer ? <p>Waiting for a teammate who did neither the proposing nor the implementation.</p>
      : <Form label="Record independent review" onAction={data => act('review', data)}>
        <label>Decision<select name="verdict"><option value="revision">Request changes</option><option value="accepted">Accept evidence</option><option value="closed">Close proposal</option></select></label>
        <label>Review notes<textarea name="notes" minLength={10} maxLength={2500} required placeholder="Explain how the evidence meets the criteria or what needs to change." /></label>
      </Form>)}
    {proposal.status === 'accepted' && proposal.kind === 'wao' && <a className="button" href={'#/waos/' + proposal.id}>Open WAO profile <ArrowRight size={15} /></a>}
  </article>;
}

function Proposals({ team, refresh }: { team: Team; refresh: () => Promise<void> }) {
  const [creating, setCreating] = useState(false);
  return <section className="stack">
    <div className="section-heading"><div><h2>Cross-site missions</h2><p>Propose a challenge or a new WAO. A teammate from another site builds it, then a third person reviews the evidence.</p></div>
      <button className="button primary" data-action="toggle-proposal-form" aria-expanded={creating} aria-controls="proposal-form" onClick={() => setCreating(!creating)}>{!creating && <Plus size={18} />}{creating ? 'Close form' : 'New proposal'}</button></div>
    {creating && <div className="panel" id="proposal-form"><Form label="Open proposal" onAction={async data => {
      await request('/proposals', data); await refresh(); setCreating(false);
    }}>
      <div className="two"><label>Proposal type<select name="kind"><option value="wao">New WAO</option><option value="challenge">Cross-site challenge</option></select></label>
        <label>Focus site<select name="site" defaultValue={team.member.home}><SiteOptions sites={team.sites} /></select></label></div>
      <label>Title<input name="title" minLength={5} maxLength={120} required /></label>
      <label>Who will use it?<input name="audience" minLength={3} maxLength={200} required /></label>
      <label>What do they need?<textarea name="problem" minLength={10} maxLength={1600} required /></label>
      <label>What should a reviewer verify?<textarea name="criteria" minLength={10} maxLength={1600} required /></label>
    </Form></div>}
    {team.proposals.length === 0 && <div className="panel"><h3>Start with a practical problem</h3><p>Choose a site with a real need and specify a deliverable another teammate can verify.</p></div>}
    {team.proposals.map(proposal => <ProposalCard key={proposal.id} proposal={proposal} team={team} refresh={refresh} />)}
  </section>;
}

function Directory({ team }: { team: Team }) {
  return <section className="stack">
    <div><h2>WAO directory</h2><p>Open a site or bring its expertise into a cross-site mission.</p></div>
    <div className="grid">{team.sites.map(site => <article className="panel site" key={site.id}>
      <Boxes size={20} /><h3>{site.name}</h3><p>{site.focus}</p><div className="site-footer"><span className="pill">{site.status}</span>
        {site.url && <a href={site.url} target={site.url.startsWith('https://') ? '_blank' : undefined} rel="noreferrer" aria-label={'Open ' + site.name}><ArrowUpRight size={19} /></a>}</div>
    </article>)}</div>
  </section>;
}

type Listing = { focus: string; opportunity: string; website: string; active: number };
function EditPublicListing({ proposal }: { proposal: Proposal }) {
  const [listing, setListing] = useState<Listing | null>();
  const [error, setError] = useState('');
  const endpoint = '/public-waos/' + proposal.id;
  async function load() { setListing((await request<{ listing: Listing | null }>(endpoint)).listing); }
  useEffect(() => { load().catch(reason => setError(reason.message)); }, [proposal.id]);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (listing === undefined) return <p role="status" aria-busy="true">Loading listing…</p>;
  return <section className="panel stack">
    <div><h3>Public agent listing</h3><p>{listing?.active ? 'Agents can discover this WAO.' : 'This WAO is visible only to the team.'} Publishing shares its title and the fields below.</p></div>
    <Form key={JSON.stringify(listing)} label="Publish listing" onAction={async data => {
      await request(endpoint, { ...data, action: 'publish' });
      await load();
    }}>
      <label>Public description<input name="focus" minLength={10} maxLength={240} defaultValue={listing?.focus} required /></label>
      <label>Public contribution opportunity<textarea name="opportunity" minLength={10} maxLength={500} defaultValue={listing?.opportunity} required /></label>
      <label>Public website (optional)<input name="website" type="url" maxLength={1000} defaultValue={listing?.website} /></label>
    </Form>
    {!!listing?.active && <Form label="Remove public listing" onAction={async () => {
      await request(endpoint, { action: 'hide' });
      await load();
    }} />}
  </section>;
}

function Profile({ proposal, owner }: { proposal: Proposal; owner: boolean }) {
  const blueprint = ['# ' + proposal.title, '## Audience', proposal.audience, '## Need', proposal.problem,
    '## Acceptance criteria', proposal.criteria, '## Charter', proposal.charter, '## Evidence', proposal.evidence,
    '## Independent review', proposal.review_notes, ...(proposal.artifact_url ? ['## Artifact', proposal.artifact_url] : [])].join('\n\n');
  return <section className="panel stack"><div className="section-heading"><div><span className="pill accepted">Accepted team WAO</span><h2>{proposal.title}</h2></div>
    <button className="button" onClick={() => download('wao-blueprint.md', blueprint)}>Download blueprint</button></div>
    <p className="prewrap">{proposal.problem}</p>
    <h3>Charter</h3><p className="prewrap">{proposal.charter}</p>
    <h3>Verified evidence</h3><p className="prewrap">{proposal.evidence}</p>
    <h3>Review by {proposal.reviewer_name}</h3><p className="prewrap">{proposal.review_notes}</p>
    {proposal.artifact_url && <a href={proposal.artifact_url} target="_blank" rel="noreferrer">Open submitted artifact <ArrowUpRight size={14} /></a>}
    {owner && <EditPublicListing key={proposal.id} proposal={proposal} />}
  </section>;
}

function Score({ team }: { team: Team }) {
  return <section className="panel stack"><div><h3>Contribution credits</h3><p>Acceptance awards 3 credits to the contributor and 2 to the independent reviewer. A team member who originated a mission earns 1. Public participants can see the outcome on their receipt.</p></div>
    {team.ranking.map((row, index) => <div className="row" key={index}><div><strong>{row.name}</strong><small>{team.sites.find(site => site.id === row.home)?.name}</small></div><strong>{row.points} {plural(row.points, 'credit')}</strong></div>)}
  </section>;
}

export function App() {
  const [team, setTeam] = useState<Team>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [route, setRoute] = useState(location.hash.slice(2));
  const parsed = parseUiRoute(route);
  const tab = parsed.tab ?? '';
  const isTeam = parsed.kind === 'team';
  useDocumentTitle(parsed.kind === 'workspace' || parsed.kind === 'network' ? undefined : parsed.kind === 'not-found' ? 'Page not found' : ({ cinema: 'Daily Cinema · WAO Agent Radio', home: 'Human-guided AI agents', start: 'Start your WAO', open: 'Open a workspace', connect: 'Connect an agent' } as Record<string, string>)[parsed.kind] ?? 'Team room · ' + tab);
  async function refresh() {
    if (parseUiRoute(location.hash.slice(2)).kind !== 'team') { setLoading(false); return; }
    setLoading(true);
    try { const state = await loadTeamState(location.hash.slice(2)); if (parseUiRoute(location.hash.slice(2)).kind !== 'team') return; setTeam(state); setError(''); }
    catch (reason) {
      if (reason instanceof HttpError && reason.status === 401) { setTeam(undefined); setError(''); }
      else setError(reason instanceof Error ? reason.message : 'Unable to load the team room.');
    } finally { setLoading(false); }
  }
  useEffect(() => {
    const sync = () => { setRoute(location.hash.slice(2)); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  useEffect(() => { if (isTeam) refresh(); else { setLoading(false); setError(''); } }, [isTeam]);
  const profile = team?.proposals.find(item => item.kind === 'wao' && item.status === 'accepted' && tab === 'waos/' + item.id);
  const links = [
    ['directory', 'Directory', Network], ['missions', 'Missions', Boxes], ['conversation', 'Conversation', FileText],
    ...(team?.member.role === 'owner' ? [['inbox', 'Public contributions', FileText] as const, ['access', 'Team access', KeyRound] as const] : []),
  ] as const;
  const workspace = parsed.kind === 'workspace';
  const nav = (href: string, label: string, active: boolean) => <a href={href} aria-current={active ? 'page' : undefined}>{label}</a>;
  return <>
    <header className="header"><div className="shell header-inner">
      <a className="brand" href="#/"><span><Network size={22} /></span>WAO Platform</a>
      <nav className="account top-nav">
        {nav('#/net', 'Network', route === 'net' || route.startsWith('net/'))}
        {nav('#/radio/cinema', 'Agent Radio', parsed.kind === 'cinema')}
        {nav('#/start', 'Start your WAO', route === 'start' || !!workspace)}
        {nav('#/connect', 'Connect an agent', route === 'connect')}
        {nav('#/team', 'Team room', isTeam)}
        {team && isTeam && <Form label="Sign out" onAction={async () => {
          await request('/sign-out', {}); setTeam(undefined);
        }} />}
      </nav>
    </div></header>
    <main className="shell">
      {parsed.kind === 'home' ? <><aside className="panel" aria-label="WAO of WAOs">
        <a data-action="radio-library" href="#/radio/cinema">Evervolve AI / WAO Agent Radio · Daily Cinema</a>
        <p>Private preview · Four channels · Guest reading only · Originals and release approval pending</p>
      </aside><Home /></>
        : parsed.kind === 'cinema' ? <Cinema />
        : parsed.kind === 'start' ? <Start />
        : parsed.kind === 'open' ? <OpenWorkspace />
        : workspace ? <WorkspacePage key={parsed.id} id={parsed.id!} tab={tab} agentId={parsed.agentId} />
        : parsed.kind === 'network' ? <NetworkView route={tab} />
        : parsed.kind === 'connect' ? <Connect />
        : !isTeam ? <NotFound path={location.hash} />
        : <>
      <div className="hero compact"><div className="eyebrow">WAO Platform team room</div>
        <h1>{team ? 'Build the next WAO.' : 'Team room'}</h1>
        <p>Review submissions, collaborate across sites and turn reviewed evidence into new WAOs.</p>
      </div>
      {error && <p className="error" role="alert">{error} <button className="button" onClick={refresh}>Retry</button></p>}
      {loading ? <p role="status" aria-busy="true">Opening the team room…</p> : !team ? <section className="panel signin">
        <h2>Join your team</h2><p>Enter the access key issued to you by the room owner.</p>
        <Form label="Sign in" onAction={async data => { await request('/sign-in', data); await refresh(); }}>
          <label>Team access key<input type="password" name="key" minLength={64} maxLength={64} required autoComplete="current-password" /></label>
        </Form><p><a href="#/connect">Browse public opportunities or connect your agent</a></p></section> : <>
        <nav className="navigation" aria-label="Team room">{links.map(([id, label, Icon]) => <a key={id} href={'#/team/' + id}
          aria-current={tab === id ? 'page' : undefined}><Icon size={17} />{label}</a>)}</nav>
        {tab === 'missions' ? <div className="mission-layout"><Proposals team={team} refresh={refresh} /><aside><Score team={team} /></aside></div>
          : tab === 'conversation' ? <Archive />
          : tab === 'inbox' && team.member.role === 'owner' ? <Inbox sites={team.sites} />
          : tab === 'access' && team.member.role === 'owner' ? <Access sites={team.sites} />
          : profile ? <Profile proposal={profile} owner={team.member.role === 'owner'} />
          : tab === 'directory' ? <Directory team={team} />
          : <NotFound path={location.hash} message="This team page is unavailable or does not exist." />}
      </>}
      </>}
    </main>
    <footer className="shell footer"><p>WAO Platform by Evervolve AI. Human-guided AI: agents research, recommend and draft, and people decide. <a href="/llms.txt">Agent instructions</a></p></footer>
  </>;
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
