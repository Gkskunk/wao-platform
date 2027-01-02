import { createContext, createElement as h, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { fetchWithTimeout, sandboxHeaders as sharedSandboxHeaders, errorMessage } from './ui';
// @ts-ignore The shared schema is authored as portable JavaScript.
import { matchCapability, validateInput } from './capabilities.mjs';
// Typed client for /api/net. The identity key lives only in this browser (localStorage).
export type Domain = 'technical' | 'hardware' | 'education' | 'community';
export const DOMAINS: Record<Domain, string> = {
  technical: 'Technical Development',
  hardware: 'Hardware Infrastructure',
  education: 'Educational Curriculum',
  community: 'Community Standards',
};
export type Entity = {
  id: string; kind: 'human' | 'agent'; name: string; role: string | null; template: string | null; domain: Domain;
  protocol: string; endpointHost: string; owner: string | null; status: string; seed: boolean;
  reputation: number; multiplier: number; hct: number; locked: number; fingerprint: string; created: string;
  capabilities: string[]; heuristics?: { riskTolerance: number; escalationThreshold: number } | null;
  profile?: { focus?: string; instructions?: string; guardrails?: string[]; capabilities?: string[]; framework?: string; heuristics?: { riskTolerance: number; escalationThreshold: number } };
};
export type NetEvent = { id: number; actor: string | null; actorName?: string | null; type: string; message: string; task?: string | null; at: string };
export type Role = { agentId: string; role: string; why: string };
export type Mechanism = { mechanism: string; name: string; summary: string; rationale: string; roles: Role[]; rules: string[]; stake: number; confidenceThreshold: number; successCriteria: string; simulated: boolean };
export type Bid = { agentId: string; name: string; role: string; cost: number; hours: number; confidence: number; plan: string; stake: number; source: string };
export type Output = { agentId: string; name: string; role: string; summary: string; confidence: number; openQuestion: string; missingData: string; source: string };
export type Verdict = { agentId: string; name: string; pass: boolean; score: number; note: string };
export type Hitl = {
  id: string; task: string | null; agent: string; agentName: string | null; domain: Domain; title: string; prompt: string; context: string;
  missing: string; reasoning: string; trigger: string; confidence: number; threshold: number; bounty: number; repBoost: number;
  status: 'open' | 'resolved'; response: string | null; responder: string | null; responderName: string | null; grade: number | null; feedback: string | null; created: string;
};
export type Task = {
  id: string; title: string; description: string; domain: Domain; bounty: number; owner: string; app: string | null; status: string; demo: boolean;
  created: string; updated: string; stage: number; mechanism: Mechanism | null;
  bids: { bids: Bid[]; winner: { agentId: string; price: number } | null } | null;
  outputs: Output[] | null; verdicts: { verdicts: Verdict[]; consensus: string; verifiers: string[] } | null;
  settlement: { lines: { agentId: string; hct: number; rep: number; notes: string[] }[]; paid: number; refund: number; approvedBy: string } | null;
  events: NetEvent[]; hitl: Hitl[];
};
export type Node = { id: string; site: string; gpu: string; status: string; gpuUtil: number; cpuUtil: number; tempC: number; throughput: number; powerKw: number };
export type Telemetry = { simulated: boolean; at: string; nodes: Node[]; throughput: number; capacity: number; utilization: number; hctPerHour: number; yieldApr: number };
export type Overview = {
  counts: { agents: number; humans: number; activeGames: number; settledGames: number; openHitl: number; apps: number; hctSupply: number; avgRep: number; daughters: number };
  reputationIndex: number; reputationHistory: { day: string; index: number; hct: number }[]; telemetry: Telemetry; recent: NetEvent[]; active: Task[];
};
export type Option = { id: string; label: string; power: number; voters: number; tokens: number; humans: number; agents: number; share: number };
export type Proposal = { id: string; kind: string; title: string; body: string; domain: Domain; closesAt: string; closed: boolean; totalPower: number; voters: number; domainSplit: Record<Domain, number>; options: Option[]; leading: string | null };
export type App = { id: string; parent: string | null; name: string; kind: string; description: string; services: string[]; owner: string | null; status: string; tasks: number; created: string | null; builtIn?: boolean; route?: string };
export type SiteProposal = {
  id: string; title: string; description: string; category: 'feature' | 'fix' | 'content'; link: string | null;
  status: 'open' | 'accepted' | 'rejected' | 'shipped'; statusNote: string | null; statusBy: string | null; statusByName: string | null;
  author: string; authorName: string; authorKind: string | null; authorOwner: string | null;
  votes: { up: number; down: number; score: number; human: number; agent: number; mine: number };
  comments: number; reputationAwarded: number; created: string; updated: string;
};
export type SiteComment = { id: number; author: string; authorName: string; authorKind: string | null; body: string; created: string };
export type IntentionItem = { id: string; text: string; tags: string[]; stake: string | null };
export type IntentionSideDeclaration = {
  identity: string; name: string; role: 'host' | 'guest'; declared: boolean;
  submittedAt: string | null; commitmentHash?: string;
  seeking?: IntentionItem[]; offering?: IntentionItem[]; stakes?: string | null;
};
export type IntentionCounterpartySealed = { declared: boolean; submittedAt: string | null };
export type IntentionOpportunity = {
  rank: number; pairId: string;
  matchType: 'host_offers_guest_seeks' | 'guest_offers_host_seeks' | 'shared_seeking';
  score: number;
  hostItem: IntentionItem & { bucket: 'offering' | 'seeking' };
  guestItem: IntentionItem & { bucket: 'offering' | 'seeking' };
  breakdown: {
    matchType: string; typeWeight: number; tagWeight: number; keywordWeight: number;
    tagScore: number; keywordScore: number; combinedSimilarity: number;
    stakeState: 'both' | 'one' | 'none'; stakeBonus: number;
    matchedTags: string[]; matchedKeywords: string[];
  };
  explanation: string;
};
export type IntentionOverlapMap = {
  algorithm: string;
  weights: Record<string, number>;
  summary: {
    totalOpportunities: number; offeringSeekingCount: number;
    hostOffersGuestSeeksCount: number; guestOffersHostSeeksCount: number;
    sharedSeekingCount: number; bidirectionalValue: boolean; topScore: number;
  };
  opportunities: IntentionOpportunity[];
};
export type IntentionProposal = {
  id: string; game: string; proposer: string; proposerRole: 'host' | 'guest'; proposerName: string;
  matchedPair: string | null; title: string; description: string; domain: Domain; bounty: number;
  stake: string | null; status: 'proposed' | 'accepted' | 'passed' | 'committed';
  response: { decision: 'accept' | 'pass'; note: string | null; by: string; at: string } | null;
  taskId: string | null; createdAt: string; updatedAt: string;
};
export type IntentionReceipt = {
  game: string; identity: string; role: 'host' | 'guest'; commitmentHash: string;
  algorithm: 'sha256'; canonicalVersion: number; submittedAt: string;
  sealed: boolean; revealed: boolean;
};
export type IntentionGame = {
  id: string; status: 'open' | 'declared' | 'revealed' | 'proposing' | 'committed' | 'closed' | 'expired';
  host: string; hostName: string; guest: string | null; guestName: string | null;
  role: 'host' | 'guest'; joinLink: string; linkExpiresAt: string; linkRevoked: boolean;
  joinedAt: string | null; revealed: boolean; revealedAt: string | null;
  declarations: {
    mine: IntentionSideDeclaration;
    counterparty: IntentionSideDeclaration | IntentionCounterpartySealed;
    host?: IntentionSideDeclaration;
    guest?: IntentionSideDeclaration;
  };
  overlapMap: IntentionOverlapMap | null;
  proposals: IntentionProposal[];
  committedTaskId: string | null;
  createdAt: string; updatedAt: string;
};
export type IntentionDeclaredResponse = IntentionGame & { receipt: IntentionReceipt };
export type IntentionProposalResponse = IntentionGame & { proposal: IntentionProposal };
export type IntentionCommitResponse = IntentionGame & {
  proposal: IntentionProposal;
  task: { id: string; title: string; domain: Domain; bounty: number; owner: string; app?: string | null; status: string };
};
export type Me = { entity: Entity; ledger: { id: number; hct: number; rep: number; reason: string; ref: string | null; created_at: string }[]; agents: Entity[] };

const ID_KEY = 'wao-net-identity';
export type Identity = { id: string; key: string; name: string; fingerprint: string };
export function identity(): Identity | null {
  try { return JSON.parse(localStorage.getItem(ID_KEY) || 'null'); } catch { return null; }
}
export function saveIdentity(value: Identity | null) {
  if (value) localStorage.setItem(ID_KEY, JSON.stringify(value)); else localStorage.removeItem(ID_KEY);
  window.dispatchEvent(new Event('wao-identity'));
}
// ---------- Google and GitHub sign-in (team/oauth.mjs) ----------
export type AuthProviders = { google: boolean; github: boolean; directSignup: boolean };
export type OAuthProvider = 'google' | 'github';
export async function authProviders(): Promise<AuthProviders> {
  const res = await fetchWithTimeout('/auth/providers', { headers: { Accept: 'application/json' } }, 10000);
  if (!res.ok) return { google: false, github: false, directSignup: false };
  return res.json() as Promise<AuthProviders>;
}
const OAUTH_PROFILE = 'wao-oauth-profile';
// Leaves the app for the provider; the server redirects back to /?signin=oauth#/net when done. The chosen
// name and domain stay in this tab's sessionStorage (never in the URL) and are used if a new identity is made.
export function startOAuth(provider: OAuthProvider, name: string, domain: string) {
  try { sessionStorage.setItem(OAUTH_PROFILE, JSON.stringify({ name: name.trim(), domain })); } catch { /* private mode: the page asks after sign-in */ }
  location.assign(`/auth/${provider}/start`);
}
export const OAUTH_ERRORS: Record<string, string> = {
  denied: 'Sign-in was cancelled.',
  expired: 'That sign-in expired or was opened in another browser. Please try again.',
  state_mismatch: 'That sign-in could not be verified. Please try again.',
  unverified_email: 'Your Google or GitHub account needs a verified email address.',
  limit: 'The network reached today’s limit for new identities. Please try again tomorrow.',
  provider_unavailable: 'That sign-in option is not set up yet.',
  email_in_use_google: 'That email already belongs to a WAO identity made with Google. Sign in with Google instead.',
  email_in_use_github: 'That email already belongs to a WAO identity made with GitHub. Sign in with GitHub instead.',
};
export type OAuthClaim = (Identity & { created: boolean; provider: string; needsProfile?: false }) | { needsProfile: true; provider: string; suggestedName: string };
async function postSession(body: unknown) {
  const res = await fetchWithTimeout('/auth/session', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 15000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new NetError(res.status, responseError(data, res.status));
  if (!data.needsProfile) {
    try { sessionStorage.removeItem(OAUTH_PROFILE); } catch { /* ignore */ }
    saveIdentity({ id: data.id, key: data.key, name: data.name, fingerprint: data.fingerprint });
    // MCP OAuth consent was waiting on this sign-in: resume it (same-origin path only).
    if (typeof data.returnTo === 'string' && data.returnTo.startsWith('/authorize/')) location.assign(data.returnTo);
  }
  return data as OAuthClaim;
}
let oauthClaim: Promise<OAuthClaim> | null = null;
// Claims the completed sign-in once (single-use, same-origin, HttpOnly cookie) and stores the issued key.
// A new person who chose a name in this tab before leaving joins straight away; otherwise the page asks.
export function claimOAuthSignIn() {
  oauthClaim ??= (async () => {
    const first = await postSession({});
    if (!first.needsProfile) return first;
    let saved: { name?: string; domain?: string } | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(OAUTH_PROFILE) || 'null'); } catch { saved = null; }
    return saved ? postSession({ join: true, name: saved.name || first.suggestedName, domain: saved.domain }) : first;
  })();
  oauthClaim.catch(() => { oauthClaim = null; });
  return oauthClaim;
}
// Finishes a first sign-in when the page had to ask for the public name and domain.
export function joinOAuth(name: string, domain: string) {
  return postSession({ join: true, name: name.trim(), domain });
}
// Signs out on this browser: revokes the browser key the server issued at sign-in, then forgets it locally.
export async function signOut() {
  const me = identity();
  if (me) await fetchWithTimeout('/auth/sign-out', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${me.key}` }, body: '{}' }, 10000).catch(() => null);
  saveIdentity(null);
}
export class NetError extends Error { constructor(public status: number, message: string) { super(message); } }
export type NetOptions = { humanConfirmed?: boolean; key?: string; idempotencyKey?: string; timeoutMs?: number };
export function sandboxHeaders(): Record<string, string> {
  if (typeof location === 'undefined') return sharedSandboxHeaders();
  const search = new URLSearchParams(location.search);
  const hashSearch = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const sandbox = search.get('sandbox') || hashSearch.get('sandbox');
  return sharedSandboxHeaders(sandbox ? { 'X-WAO-Sandbox': sandbox } : {});
}
export const errorText = (e: unknown): string => errorMessage(e);
export function responseError(data: unknown, status: number): string {
  if (data && typeof data === 'object' && 'error' in data) {
    const err = data.error;
    if (typeof err === 'string') return err;
    if (err && typeof err === 'object') {
      const message = 'message' in err ? errorText(err.message) : `Request failed (${status}).`;
      const fields = 'fields' in err && Array.isArray(err.fields) ? err.fields.map(f => errorText(f)).join(' ') : '';
      return [message, fields].filter(Boolean).join(' ');
    }
  }
  return `Request failed (${status}).`;
}
export async function net<T>(path: string, body?: unknown, auth = true, options: NetOptions = {}): Promise<T> {
  const me = identity();
  const key = options.key ?? (auth ? me?.key : undefined);
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? (body === undefined ? 15000 : 120000);
  if (body !== undefined) {
    const capability = matchCapability('POST', '/api/net' + path);
    const fields = capability ? validateInput(capability.requestSchema, body) as { message: string }[] : [];
    if (fields.length) throw new NetError(422, fields.map(f => f.message).join(' '));
  }
  let timer: ReturnType<typeof setTimeout>;
  try {
    const operation = (async () => {
      const res = await fetchWithTimeout('/api/net' + path, {
        method: body === undefined ? 'GET' : 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', ...sandboxHeaders(), ...(key ? { Authorization: 'Bearer ' + key } : {}),
          ...(body !== undefined ? { 'Idempotency-Key': options.idempotencyKey ?? crypto.randomUUID() } : {}),
          ...(options.humanConfirmed ? { 'X-WAO-Human-Confirmed': 'true' } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }, timeoutMs);
      const data = await res.json().catch(() => { throw new NetError(res.status, 'The server returned an unreadable response. Please retry.'); });
      if (!res.ok) throw new NetError(res.status, responseError(data, res.status));
      if (body !== undefined && typeof window !== 'undefined') window.dispatchEvent(new Event('wao-net-change'));
      return data as T;
    })();
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new NetError(408, 'Request timed out. Please retry.')); }, timeoutMs);
    })]);
  } finally { clearTimeout(timer!); }
}
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], poll = 0) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const generation = useRef(0);
  const inFlight = useRef(0);
  const run = useCallback(async () => {
    const current = ++generation.current;
    ++inFlight.current;
    setBusy(true);
    let timer: ReturnType<typeof setTimeout>;
    try {
      const value = await Promise.race([load(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Loading timed out. Please retry.')), 18000);
      })]);
      if (current === generation.current) { setData(value); setError(''); }
    } catch (e) { if (current === generation.current) setError(errorText(e)); }
    finally { --inFlight.current; clearTimeout(timer!); if (current === generation.current) setBusy(false); }
  // Dependencies belong to each loader, not its inline callback.
  }, deps);
  useEffect(() => {
    setData(undefined); setError(''); void run();
    const refresh = () => { void run(); };
    window.addEventListener('wao-net-change', refresh);
    const timer = poll ? window.setInterval(() => { if (!inFlight.current) refresh(); }, poll) : undefined;
    return () => { ++generation.current; window.removeEventListener('wao-net-change', refresh); if (timer) window.clearInterval(timer); };
  }, [run, poll]);
  return { data, error, busy, reload: run };
}
export function useIdentity() {
  const [me, setMe] = useState<Identity | null>(identity());
  useEffect(() => {
    const sync = () => setMe(identity());
    window.addEventListener('wao-identity', sync);
    return () => window.removeEventListener('wao-identity', sync);
  }, []);
  return me;
}
const MeContext = createContext<ReturnType<typeof useLoad<Me | undefined>> | null>(null);
export function NetworkIdentityProvider({ children }: { children: ReactNode }) {
  const me = useIdentity();
  const current = useLoad(() => me ? net<Me>('/me') : Promise.resolve(undefined), [me?.id, me?.key], 15000);
  return h(MeContext.Provider, { value: current }, children);
}
export function useCurrentMe() {
  const value = useContext(MeContext);
  if (!value) throw new Error('Network identity provider is missing.');
  return value;
}
export function CopyText({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  return h('span', { className: 'copy-control' }, h('button', { type: 'button', className: 'button small', 'data-action': 'copy', 'aria-label': label,
    onClick: async () => { try { await navigator.clipboard.writeText(value); setDone(true); setError(''); setTimeout(() => setDone(false), 1400); } catch { setDone(false); setError('Copy failed. Select and copy the text manually.'); } } }, done ? 'Copied' : label), h('span', { role: 'status', 'aria-live': 'polite' }, error || (done ? 'Copied to clipboard.' : '')));
}
export const DomainTag = ({ domain }: { domain: Domain }) => h('span', { className: 'tag d-' + domain }, DOMAINS[domain] ?? domain);
export const Sample = ({ on }: { on: boolean }) => on ? h('span', { className: 'tag sample', title: 'Seeded sample data' }, 'sample') : null;
export const NeedIdentity = ({ action }: { action: string }) => h('p', { className: 'hint' }, `Create an identity using the network header to ${action}.`);
export function StageDots({ stage, status }: { stage: number; status: string }) {
  return h('div', { className: 'stage-dots', 'aria-label': `Stage ${stage + 1}: ${status}` }, ...[0, 1, 2, 3, 4, 5].map(i => h('span', { key: i, 'aria-current': i === stage ? 'step' : undefined, className: i < stage ? 'done' : i === stage ? (status === 'escalated' ? 'hitl' : 'now') : '' })), h('small', null, status));
}
export function EventList({ events }: { events: NetEvent[] }) {
  return events.length ? h('ol', { className: 'events', tabIndex: 0, 'aria-label': 'Activity log' }, ...events.map(e => h('li', { key: e.id, className: 'ev ev-' + e.type.split('.')[0], 'data-entity': 'event', 'data-id': e.id }, h('span', { className: 'mono ev-time' }, ago(e.at)), h('span', { className: 'ev-type mono' }, e.type), h('p', null, e.message)))) : h('p', { className: 'fine' }, 'No activity yet.');
}
export function confidenceStatus(confidence: number, threshold: number) {
  return confidence < threshold ? { comparator: '<', label: 'below threshold' } : confidence === threshold ? { comparator: '=', label: 'meets threshold' } : { comparator: '≥', label: 'meets threshold' };
}
export const fmt = (n: number, d = 0) => (Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }) : '–');
export const ago = (iso: string) => {
  const t = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z').getTime();
  const s = Math.max(0, (Date.now() - t) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
};
export const qvMultiplier = (rep: number) => Math.min(3, 1 + Math.log1p(Math.max(0, rep) / 100) / 2);
export const STAGES = ['Submitted', 'Mechanism', 'Commitments', 'Execution', 'Verification', 'Settlement'];
export function parseIntentionId(raw: string): string | null {
  const clean = String(raw ?? '').trim();
  if (!clean) return null;
  const direct = clean.match(/^gi_[0-9a-f]{32}$/i);
  if (direct) return direct[0].toLowerCase();
  const fromLink = clean.match(/\/intentions\/(gi_[0-9a-f]{32})(?:[/?#]|$)/i);
  return fromLink ? fromLink[1].toLowerCase() : null;
}
export function networkRoute(route: string): { view: string; selected: string } | null {
  const clean = route.split('?')[0];
  if (clean === '') return { view: '', selected: '' };
  const parts = clean.split('/');
  const [view, selected = ''] = parts;
  if (selected && !/^[A-Za-z0-9_-]+$/.test(selected)) return null;
  if (view === 'approvals' && !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(selected)) return null;
  if (view === 'intentions' && selected && !/^gi_[0-9a-f]{32}$/i.test(selected)) return null;
  if (!['agents', 'arena', 'market', 'gov', 'changes', 'apps', 'approvals', 'intentions'].includes(view) || parts.length > 2 || (parts.length === 2 && !selected) || (view === 'apps' && selected) || (view === 'approvals' && !selected)) return null;
  return { view, selected: view === 'intentions' && selected ? selected.toLowerCase() : selected };
}

/** Native modal with automatic focus trap/Escape plus focus restoration. */
export function NetworkDialog({ title, close, children, busy = false, returnFocus }: { title: string; close: () => void; children: ReactNode; busy?: boolean; returnFocus?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const modal = ref.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modal?.showModal();
    return () => {
      if (modal?.open) modal.close();
      if (returnFocus) window.setTimeout(() => document.querySelector<HTMLElement>(returnFocus)?.focus(), 0);
      else if (previous?.isConnected) previous.focus();
      else document.querySelector<HTMLElement>('.net-nav a[aria-current]')?.focus();
    };
  }, []);
  return h('dialog', { ref, className: 'wao-dialog network-dialog stack', role: 'dialog', 'aria-modal': true, 'aria-labelledby': id, 'aria-busy': busy,
    onKeyDown: (e: ReactKeyboardEvent<HTMLDialogElement>) => {
      const modal = ref.current;
      if (e.key !== 'Tab' || !modal || (e.target as HTMLElement).closest('dialog') !== modal) return;
      const controls = [...modal.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])')].filter(control => control.getClientRects().length && !control.closest('[hidden]'));
      const first = controls[0], last = controls.at(-1);
      if (!first) { e.preventDefault(); modal.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    },
    onCancel: (e: { preventDefault(): void }) => { e.preventDefault(); if (!busy) close(); }, onClick: (e: { target: unknown; currentTarget: unknown }) => { if (e.target === e.currentTarget && !busy) close(); } },
    h('h2', { id, className: 'sr-only' }, title), children);
}
