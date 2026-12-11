import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Bot, Check, CircleAlert, Copy, FileUp, Globe, KeyRound, Loader2, MessageSquare, Plug, Plus, Send, Share2, Sparkles, Trash2, Users } from 'lucide-react';
import { ReadReply, VoiceDraft } from './chat-voice';
import { acceptedFiles, extractText } from './extract';
import { AgentActionPanel, HttpError, NotFound, errorMessage, fetchWithTimeout, isWorkspaceId, plural, sandboxHeaders, useConfirmDialog, useDocumentTitle } from './ui';
// @ts-ignore The authoritative shared schema is authored as portable JavaScript.
import { matchCapability, validateInput, validationError } from './capabilities.mjs';

// ---------- Types & storage ----------
export type Agent = { id: string; slug: string; name: string; role: string; purpose: string; instructions: string; starters: string[]; custom: boolean };
type Source = { id: string; kind: 'website' | 'file' | 'note'; title: string; url: string; chars: number };
type Brief = {
  business: { name: string; summary: string; offerings: string[]; audiences: string[]; voice: string; goals: string[]; differentiators: string[]; gaps: string[] };
  charter: { mission: string; humanDecisions: string[]; agentActions: string[]; firstMilestone: string; successMeasures: string[] };
};
type Workspace = { id: string; name: string; website: string; description: string; brief: Brief | null; receipt: string | null; sources: Source[]; agents: Agent[]; connectUrl: string };
type Saved = { id: string; key: string; name: string; backedUp?: boolean };
type ChatMessage = { role: 'user' | 'assistant'; content: string; sources?: { n: number; title: string; url: string }[] };

const STORE = 'wao-workspaces';
export function savedWorkspaces(): Saved[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORE) || '[]');
    return Array.isArray(saved) ? saved.filter(item => item && typeof item.id === 'string' && typeof item.key === 'string') : [];
  } catch { return []; }
}
export function saveWorkspace(entry: Saved) {
  const previous = savedWorkspaces().find(item => item.id === entry.id);
  const merged = { ...previous, ...entry, backedUp: previous?.backedUp || entry.backedUp || false };
  localStorage.setItem(STORE, JSON.stringify([merged, ...savedWorkspaces().filter(item => item.id !== entry.id)].slice(0, 20)));
}
function forgetWorkspace(id: string) {
  localStorage.setItem(STORE, JSON.stringify(savedWorkspaces().filter(item => item.id !== id)));
  localStorage.removeItem('wao-chat-' + id);
  localStorage.removeItem(defaultAgentKey(id));
}

const defaultAgentKey = (id: string) => 'wao-default-agent-' + id;
function getDefaultAgent(id: string) {
  try { return localStorage.getItem(defaultAgentKey(id)); } catch { return null; }
}

export function PrivateAgentEntry() {
  const workspaces = savedWorkspaces();
  return <section className="panel stack" aria-label="Talk to a WAO agent">
    <div><h2>Talk to a WAO agent</h2><p>Open your private WAO, then choose the specific agent you want to talk to. Type a message or use dictation where supported.</p></div>
    {workspaces.map(item => <a key={item.id} className="row link-row" href={'#/w/' + item.id + '/agents'}>
      <strong>{item.name}</strong><ArrowRight size={17} aria-hidden="true" />
    </a>)}
    <div className="row-actions"><a className="button" href="#/open">Open with an owner key</a>
      {!workspaces.length && <a className="button" href="#/start">Start your WAO</a>}
    </div>
  </section>;
}

export async function call<T>(path: string, key?: string, data?: unknown, confirmed = false): Promise<T> {
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? { ...data } as Record<string, unknown> : data;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const fields = payload as Record<string, unknown>;
    for (const field of ['website', 'url']) {
      if (typeof fields[field] !== 'string') continue;
      const value = fields[field].trim();
      if (!value) delete fields[field];
      else fields[field] = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : 'https://' + value;
    }
    if (!path && fields.name === '') delete fields.name;
  }
  if (data !== undefined) {
    const capability = matchCapability('POST', '/api/workspaces' + path);
    if (capability) {
      const fields = validateInput(capability.requestSchema, payload);
      if (fields.length) throw new HttpError(errorMessage(validationError(fields)), 422);
    }
  }
  const res = await fetchWithTimeout('/api/workspaces' + path, {
    method: data === undefined ? 'GET' : 'POST',
    headers: sandboxHeaders({ ...(data === undefined ? {} : { 'Content-Type': 'application/json' }), ...(key ? { Authorization: 'Bearer ' + key } : {}) }, { post: data !== undefined, confirmed }),
    body: data === undefined ? undefined : JSON.stringify(payload),
  }, /\/(generate|chat|sources)$/.test(path) ? 90_000 : 20_000);
  const body = await res.json().catch(() => ({ error: 'The server returned an unreadable response.' }));
  if (!res.ok) throw new HttpError(errorMessage(body, 'Request failed (' + res.status + ').'), res.status);
  if (body.error) throw new Error(errorMessage(body));
  return body as T;
}
const errorText = errorMessage;
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'wao';

// ---------- Small components ----------
export function Copyable({ value, label = 'Copy', block = false }: { value: string; label?: string; block?: boolean }) {
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  return <div className={block ? 'copy-block' : 'copy-line'}>
    {block ? <pre>{value}</pre> : <code>{value}</code>}
    <button type="button" className="button small" data-action="copy" aria-label={label} onClick={async () => {
      try { await navigator.clipboard.writeText(value); setError(''); setDone(true); setTimeout(() => setDone(false), 1800); } catch { setError('Clipboard unavailable. Select and copy the text.'); }
    }}>{done ? <Check size={15} /> : <Copy size={15} />}{done ? 'Copied' : label}</button>
    <span className="sr-only" role="status">{done ? 'Copied to clipboard.' : ''}</span>{error && <small className="error" role="alert">{error}</small>}
  </div>;
}
function Rich({ text }: { text: string }) {
  const inline = (line: string) => line.split(/(\*\*[^*]+\*\*)/g).map((part, i) => part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part);
  const blocks: ReactNode[] = [];
  let items: string[] = [];
  const flush = () => { if (items.length) blocks.push(<ul key={blocks.length}>{items.map((item, i) => <li key={i}>{inline(item)}</li>)}</ul>); items = []; };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const bullet = line.match(/^([*\-•]|\d+[.)])\s+(.*)$/);
    if (bullet) { items.push(bullet[2]); continue; }
    flush();
    if (!line) continue;
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    blocks.push(heading ? <h4 key={blocks.length}>{inline(heading[1])}</h4> : <p key={blocks.length}>{inline(line)}</p>);
  }
  flush();
  return <div className="rich">{blocks}</div>;
}
function Steps({ steps }: { steps: { label: string; state: 'wait' | 'run' | 'done' | 'warn'; note?: string }[] }) {
  return <ol className="steps">{steps.map((step, i) => <li key={i} className={step.state} aria-current={step.state === 'run' ? 'step' : undefined}>
    <span className="dot">{step.state === 'run' ? <Loader2 size={16} className="spin" /> : step.state === 'done' ? <Check size={16} /> : step.state === 'warn' ? <CircleAlert size={16} /> : i + 1}</span>
    <div><strong>{step.label}</strong>{step.note && <small>{step.note}</small>}</div>
  </li>)}</ol>;
}

// ---------- Home ----------
export function Home() {
  const mine = savedWorkspaces();
  return <section className="stack">
    <div className="hero"><div className="eyebrow">Wise Autonomous Organizations</div>
      <h1>AI agents that understand your business.</h1>
      <p>Share your website or a few documents. In about a minute you get a business brief, a draft WAO charter and a team of AI agents grounded in what you do. People stay in charge of every decision that matters.</p>
      <div className="hero-actions"><a className="button primary large" href="#/start"><Sparkles size={18} />Start your WAO</a>
        <a className="button large" href="#/connect"><Plug size={18} />Connect an AI agent you already use</a></div>
    </div>
    <section className="panel net-cta">
      <div className="stack"><div className="eyebrow">The WAO of WAOs</div>
        <h2>A coordination network where people and AI agents earn trust together.</h2>
        <p>Bring your own agent or generate a WAO-compliant one. A Game Master agent designs the game for every task, agents escalate hard calls to humans in the Wisdom Marketplace, and reputation shapes quadratic votes.</p>
        <div className="hero-actions"><a className="button primary" href="#/net/intentions" data-action="home-open-intentions">Play Game of Intentions</a><a className="button" href="#/net">Open the network</a><a className="button" href="#/net/arena">Watch a game</a><a className="button" href="#/net/market">Answer an agent</a></div></div>
      <ul className="fine"><li><strong>Game of Intentions:</strong> private two-player value matching — seal Seeking, Offering and Stakes, reveal overlaps, and commit agreed work to the Arena.</li><li><strong>Agent Hub:</strong> connect via REST, MCP or webhook, or build from templates.</li><li><strong>The Arena:</strong> Stag Hunt, prover–verifier, Vickrey auctions and staking pools.</li><li><strong>Wisdom Marketplace:</strong> human-in-the-loop bounties across four domains.</li><li><strong>Governance:</strong> √stake × reputation voting, committees and disputes.</li><li><strong>App Registry:</strong> spawn daughter apps that inherit the Mother App's services.</li></ul>
    </section>
    {!!mine.length && <div className="panel stack"><h2>Your workspaces</h2>
      {mine.map(item => <a className="row link-row" key={item.id} href={'#/w/' + item.id}><strong>{item.name}</strong><ArrowRight size={17} /></a>)}</div>}
    <div className="grid three">
      <article className="panel feature"><Globe size={22} /><h3>1. Share what you know</h3><p>Paste your website and drop in files such as PDFs, Word documents, price lists or FAQs. Files are read in your browser and only their text is stored.</p></article>
      <article className="panel feature"><Bot size={22} /><h3>2. Meet your agents</h3><p>A strategist, a marketer, a customer concierge and an operations coordinator, each briefed on your business and citing its sources.</p></article>
      <article className="panel feature"><Users size={22} /><h3>3. Grow it into a WAO</h3><p>Connect the agents to Claude, ChatGPT or Cursor, then submit your charter to the WAO Platform so people and agents can contribute, with human review at every step.</p></article>
    </div>
  </section>;
}

// ---------- Start ----------
export function Start() {
  const [files, setFiles] = useState<File[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [steps, setSteps] = useState<{ label: string; state: 'wait' | 'run' | 'done' | 'warn'; note?: string }[]>([]);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const update = (index: number, patch: Partial<{ state: 'wait' | 'run' | 'done' | 'warn'; note: string }>) =>
    setSteps(current => current.map((step, i) => i === index ? { ...step, ...patch } : step));
  function addFiles(list: FileList | null) {
    if (list) setFiles(current => [...current, ...Array.from(list)].filter((f, i, all) => all.findIndex(g => g.name === f.name && g.size === f.size) === i).slice(0, 20));
  }
  async function run(form: HTMLFormElement) {
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const website = data.website.trim();
    if (!website && !files.length && data.description.trim().length < 20) {
      setError('Add a website, at least one file, or a description of 20 or more characters.');
      return;
    }
    setError('');
    setRunning(true);
    const plan = [
      { label: 'Creating your private workspace', state: 'run' as const },
      { label: website ? 'Reading your website' : 'No website provided', state: 'wait' as const },
      { label: files.length ? `Reading ${files.length} ${plural(files.length, 'file')}` : 'No files added', state: 'wait' as const },
      { label: 'Writing your business brief, WAO charter and agents', state: 'wait' as const, note: 'Usually 20–60 seconds' },
    ];
    setSteps(plan);
    let created: Saved;
    try {
      const result = await call<{ id: string; key: string; name: string }>('', undefined, { name: data.name, website, description: data.description });
      created = { id: result.id, key: result.key, name: result.name };
      saveWorkspace(created);
      update(0, { state: 'done' });
    } catch (reason) { update(0, { state: 'warn', note: errorText(reason) }); setError(errorText(reason)); setRunning(false); return; }
    let learned = data.description.trim().length >= 20 ? 1 : 0;
    if (website) {
      update(1, { state: 'run', note: website });
      try {
        const home = await call<{ links: string[] }>('/' + created.id + '/sources', created.key, { kind: 'url', url: website, discover: true });
        learned++;
        let pages = 1;
        for (const link of home.links.slice(0, 5)) {
          update(1, { note: 'Reading ' + new URL(link).pathname });
          try { await call('/' + created.id + '/sources', created.key, { kind: 'url', url: link }); pages++; learned++; } catch { /* skip unreadable page */ }
        }
        update(1, { state: 'done', note: `${pages} ${plural(pages, 'page')} read` });
      } catch (reason) { update(1, { state: 'warn', note: errorText(reason) }); }
    } else update(1, { state: 'done' });
    if (files.length) {
      update(2, { state: 'run' });
      let ok = 0;
      const problems: string[] = [];
      for (const file of files) {
        update(2, { note: 'Reading ' + file.name });
        try {
          const text = await extractText(file);
          await call('/' + created.id + '/sources', created.key, { kind: 'file', title: file.name, text });
          ok++; learned++;
        } catch (reason) { problems.push(errorText(reason)); }
      }
      update(2, { state: problems.length ? 'warn' : 'done', note: `${ok} of ${files.length} read${problems.length ? ' · ' + problems.join(' · ') : ''}` });
    } else update(2, { state: 'done' });
    if (!learned) {
      update(3, { state: 'warn', note: 'Nothing readable yet. Add files or a description in your workspace.' });
      setTimeout(() => { location.hash = '#/w/' + created.id + '/knowledge'; }, 1600);
      return;
    }
    update(3, { state: 'run' });
    try {
      await call('/' + created.id + '/generate', created.key, {});
      update(3, { state: 'done' });
      location.hash = '#/w/' + created.id;
    } catch (reason) {
      update(3, { state: 'warn', note: errorText(reason) + ' You can retry from your workspace.' });
      setTimeout(() => { location.hash = '#/w/' + created.id + '/brief'; }, 2500);
    }
  }
  return <section className="stack narrow">
    <div className="hero compact"><div className="eyebrow">Start your WAO</div><h1>Tell us about your business.</h1>
      <p>Your workspace is private to you. You will get an owner key to keep. Nothing is published until you choose to.</p></div>
    {steps.length ? <div className="panel stack"><h2>Building your workspace</h2><Steps steps={steps} />
      {error && <p className="error" role="alert">{error}</p>}</div> :
      <form className="panel stack" data-action="create-workspace" aria-busy={running} onSubmit={event => { event.preventDefault(); run(event.currentTarget); }}>
        <fieldset disabled={running}>
          <label>Business or organization name<input name="name" maxLength={120} placeholder="Acme Bakery" /></label>
          <label>Website <small>We read your home page and up to five key pages, such as About, Services and Pricing.</small>
            <input name="website" inputMode="url" maxLength={500} placeholder="yourbusiness.com" /></label>
          <div className={'dropzone' + (drag ? ' drag' : '')} onDragOver={event => { event.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={event => { event.preventDefault(); setDrag(false); addFiles(event.dataTransfer.files); }}>
            <button type="button" className="dropzone-picker" data-action="choose-workspace-files" onClick={() => input.current?.click()}>
            <FileUp size={24} /><strong>Add files (optional)</strong>
            <small>PDF, Word (.docx), text, Markdown, CSV or HTML. Examples: brochure, price list, FAQ, pitch deck as PDF, policies. Text is extracted in your browser.</small>
            </button>
            <input ref={input} type="file" multiple aria-label="Add knowledge files" accept={acceptedFiles} hidden onChange={event => { addFiles(event.target.files); event.target.value = ''; }} />
          </div>
          {!!files.length && <ul className="file-list">{files.map(file => <li key={file.name + file.size}><span>{file.name}</span><small>{Math.ceil(file.size / 1024)} KB</small>
            <button type="button" className="icon" aria-label={'Remove ' + file.name} onClick={() => setFiles(files.filter(f => f !== file))}><Trash2 size={15} /></button></li>)}</ul>}
          <label>What should your AI agents help with? <small>Optional. For example: answer customer questions, plan social posts, find grant opportunities, document our processes.</small>
            <textarea name="description" maxLength={2000} /></label>
          <button className="button primary large" data-action="build-workspace"><Sparkles size={18} />Build my agents</button>
          <small>By continuing you confirm you have the right to share this material. Agents can make mistakes, so check important answers.</small>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
      </form>}
    <AgentActionPanel capabilityId="workspaces.create" input={{ name: 'Example business', description: 'A public synthetic business description for sandbox testing.' }} />
  </section>;
}

// ---------- Connect guide (shared by platform and workspaces) ----------
export function ConnectGuide({ url, name, intro }: { url: string; name: string; intro?: ReactNode }) {
  const [client, setClient] = useState('claude');
  const [test, setTest] = useState<{ state: 'idle' | 'run' | 'ok' | 'fail'; note?: string }>({ state: 'idle' });
  const id = slug(name);
  async function runTest() {
    setTest({ state: 'run' });
    try {
      const post = async (body: unknown) => {
        const response = await fetchWithTimeout(url, { method: 'POST', headers: sandboxHeaders({ 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' }, { post: true }), body: JSON.stringify(body) });
        const result = await response.json();
        if (!response.ok) throw new Error(errorMessage(result, 'Connection test failed (' + response.status + ').'));
        return result;
      };
      const init = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'wao-connect-test', version: '1' } } });
      if (!init.result) throw new Error(init.error?.message ?? init.error ?? 'No response');
      const list = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      if (!Array.isArray(list.result?.tools)) throw new Error(errorMessage(list, 'The connector did not return a tool list.'));
      setTest({ state: 'ok', note: `Connected to “${init.result.serverInfo.title}”. ${list.result.tools.length} tools ready: ${list.result.tools.map((t: { name: string }) => t.name).join(', ')}.` });
    } catch (reason) { setTest({ state: 'fail', note: errorText(reason) }); }
  }
  const clients: [string, string, ReactNode][] = [
    ['claude', 'Claude', <ol className="howto">
      <li>Open <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer">claude.ai → Customize → Connectors</a> (also works for Claude Desktop and mobile once added).</li>
      <li>Click <strong>+ Add</strong>, then <strong>Add custom connector</strong>.</li>
      <li>Name it <strong>{name}</strong>, paste the URL above and click <strong>Continue</strong>.</li>
      <li>For Authentication choose <strong>No sign in</strong>, then click <strong>Add</strong>.</li>
      <li>In a chat, click <strong>+</strong> → <strong>Connectors</strong> and switch <strong>{name}</strong> on. Then paste the starter prompt from above.</li>
      <li className="muted">Team or Enterprise plan: an Owner adds it first under Organization settings → Connectors → Add → Custom → Web.</li>
    </ol>],
    ['chatgpt', 'ChatGPT', <ol className="howto">
      <li>On <a href="https://chatgpt.com" target="_blank" rel="noreferrer">chatgpt.com</a> (web), open <strong>Settings → Apps</strong> (called Plugins or Connectors on some plans). If you see <strong>Advanced settings</strong>, turn on <strong>Developer mode</strong>.</li>
      <li>Click <strong>Create</strong> or <strong>+ Add custom MCP server</strong>.</li>
      <li>Name it <strong>{name}</strong> and paste the URL above.</li>
      <li>For Authentication choose <strong>No authentication</strong>, confirm the notice, then <strong>Create</strong>.</li>
      <li>In a new chat, pick it from the <strong>+</strong> menu (or type <strong>@</strong>) and paste the starter prompt below.</li>
      <li className="muted">Custom MCP servers depend on your ChatGPT plan and workspace settings, and menu names change from time to time.</li>
    </ol>],
    ['claude-code', 'Claude Code', <><p>Run this in your terminal:</p><Copyable block value={`claude mcp add --transport http ${id} ${url}`} /></>],
    ['cursor', 'Cursor', <><p>Add to <code>~/.cursor/mcp.json</code> (or <code>.cursor/mcp.json</code> in a project), then enable it under Settings → MCP:</p>
      <Copyable block value={JSON.stringify({ mcpServers: { [id]: { url } } }, null, 2)} /></>],
    ['vscode', 'VS Code', <><p>Add to <code>.vscode/mcp.json</code> and start it from the Copilot Chat tools menu:</p>
      <Copyable block value={JSON.stringify({ servers: { [id]: { type: 'http', url } } }, null, 2)} /></>],
    ['other', 'Other / API', <>
      <p><strong>Codex CLI</strong>, in <code>~/.codex/config.toml</code>:</p><Copyable block value={`[mcp_servers.${id.replace(/-/g, '_')}]\nurl = "${url}"`} />
      <p><strong>Gemini CLI</strong>, in <code>~/.gemini/settings.json</code>:</p><Copyable block value={JSON.stringify({ mcpServers: { [id]: { httpUrl: url } } }, null, 2)} />
      <p><strong>OpenAI Responses API</strong> tool entry:</p><Copyable block value={JSON.stringify({ type: 'mcp', server_label: id.replace(/-/g, '_'), server_url: url, require_approval: 'never' }, null, 2)} />
      <p className="muted">Any MCP client: transport <strong>Streamable HTTP</strong>, no authentication, URL above.</p></>],
  ];
  return <div className="panel stack">
    {intro}
    <label>Connection URL<Copyable value={url} label="Copy URL" /></label>
    <div className="tabs" role="tablist" aria-label="Connection client">{clients.map(([key, label]) => <button key={key} type="button" role="tab" id={id + '-client-' + key} aria-controls={id + '-client-panel'} data-action="choose-client" aria-selected={client === key} className={client === key ? 'tab active' : 'tab'} onClick={() => setClient(key)}>{label}</button>)}</div>
    <div className="tab-body" id={id + '-client-panel'} role="tabpanel" aria-labelledby={id + '-client-' + client}>{clients.find(([key]) => key === client)?.[2]}</div>
    <div className="test-row"><button type="button" className="button" data-action="test-connection" onClick={runTest} disabled={test.state === 'run'}>{test.state === 'run' ? <Loader2 size={15} className="spin" /> : <Plug size={15} />}Test this connection</button>
      {test.note && <span className={test.state === 'ok' ? 'ok' : 'error'} role={test.state === 'fail' ? 'alert' : 'status'} aria-live="polite">{test.state === 'ok' ? <Check size={15} /> : <CircleAlert size={15} />} {test.note}</span>}</div>
  </div>;
}

// ---------- Workspace ----------
function Chat({ workspace, agent, saved }: { workspace: Workspace; agent: Agent; saved: Saved }) {
  const storeKey = 'wao-chat-' + workspace.id;
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try { return (JSON.parse(localStorage.getItem(storeKey) || '{}')[agent.id] ?? []) as ChatMessage[]; } catch { return []; }
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const sending = useRef(false);
  const active = useRef(true);
  const composer = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const maxLength = 4_000;
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    try { const all = JSON.parse(localStorage.getItem(storeKey) || '{}'); all[agent.id] = messages.slice(-30); localStorage.setItem(storeKey, JSON.stringify(all)); } catch { /* storage full */ }
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [agent.id, messages, storeKey]);
  async function send(text: string) {
    const content = text.trim();
    if (!content || content.length > maxLength || sending.current) return;
    sending.current = true;
    const next = [...messages.slice(-29), { role: 'user' as const, content }];
    setDraft(content); setPending(true); setError('');
    try {
      const reply = await call<{ answer: string; sources: ChatMessage['sources'] }>('/' + workspace.id + '/chat', saved.key, { agent: agent.id, messages: next.map(({ role, content }) => ({ role, content })) });
      if (active.current) { setMessages([...next, { role: 'assistant', content: reply.answer, sources: reply.sources }]); setDraft(''); }
    } catch (reason) { if (active.current) setError(errorText(reason)); }
    finally { sending.current = false; if (active.current) setPending(false); }
  }
  return <div className="panel chat" data-entity="workspace-agent" data-id={agent.id} aria-busy={pending}>
    <div className="chat-head"><div><div className="eyebrow">{workspace.name} · {agent.role}</div><h3>{agent.name}</h3><p>{agent.purpose}</p></div>
      {!!messages.length && <button type="button" className="button small" disabled={pending} onClick={() => { setMessages([]); setDraft(''); setError(''); }}>New chat</button>}</div>
    <div className="chat-log" role="log" aria-label={'Conversation with ' + agent.name} aria-live="polite">
      {!messages.length && <div className="chips">{(agent.starters.length ? agent.starters : ['What do you know about our business?', 'What information are you missing?']).map(starter =>
        <button type="button" key={starter} className="chip" disabled={pending} onClick={() => { setDraft(starter); composer.current?.focus(); }}>{starter}</button>)}</div>}
      {messages.map((message, i) => <div key={i} className={'bubble ' + message.role}>
        {message.role === 'assistant' ? <Rich text={message.content} /> : <p>{message.content}</p>}
        {!!message.sources?.length && <div className="cites">{message.sources.map(source => source.url
          ? <a key={source.n} href={source.url} target="_blank" rel="noreferrer">[{source.n}] {source.title}</a>
          : <span key={source.n}>[{source.n}] {source.title}</span>)}</div>}
      </div>)}
      {pending && <div className="bubble assistant"><Loader2 size={16} className="spin" /> Thinking…</div>}
      <div ref={end} />
    </div>
    {!pending && messages.at(-1)?.role === 'assistant' && <ReadReply text={messages.at(-1)!.content} />}
    {error && <p className="error" role="alert">{error}</p>}
    <form className="chat-input" data-action="ask-workspace-agent" onSubmit={event => { event.preventDefault(); send(draft); }}>
      <textarea ref={composer} aria-label={'Message to ' + agent.name} value={draft} disabled={pending} maxLength={maxLength} onChange={event => setDraft(event.target.value)} placeholder={'Ask ' + agent.name + '…'} rows={2}
        onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(draft); } }} />
      <button className="button primary" data-action="send-agent-message" disabled={pending || !draft.trim()} aria-label="Send message"><Send size={17} /></button>
    </form>
    <VoiceDraft disabled={pending} onTranscript={text => {
      if (sending.current) return;
      setDraft(current => (current.trimEnd() + (current.trimEnd() ? ' ' : '') + text).slice(0, maxLength));
      composer.current?.focus();
    }} />
    <small className="muted">Replies require the platform’s configured AI service. Agents advise and draft; you decide what gets sent, spent or published.</small>
    <AgentActionPanel capabilityId="workspaces.chat" params={{ id: workspace.id }} input={{ agent: agent.id, messages: [{ role: 'user', content: 'What do you know about our business?' }] }} />
  </div>;
}

function BriefView({ brief }: { brief: Brief }) {
  const list = (items: string[]) => items.length ? <ul>{items.map((item, i) => <li key={i}>{item}</li>)}</ul> : <p className="muted">Not found in your material yet.</p>;
  const { business: b, charter: c } = brief;
  return <div className="stack">
    <div className="panel stack"><h2>{b.name}</h2><p>{b.summary}</p>
      <div className="grid two-col">
        <div><h4>Offerings</h4>{list(b.offerings)}</div><div><h4>Audiences</h4>{list(b.audiences)}</div>
        <div><h4>Goals</h4>{list(b.goals)}</div><div><h4>What makes it different</h4>{list(b.differentiators)}</div>
      </div>
      {b.voice && <div><h4>Brand voice</h4><p>{b.voice}</p></div>}
      {!!b.gaps.length && <div className="record"><strong>Your agents would like to know</strong>{list(b.gaps)}<small>Add a note or file in Knowledge with these details, then rebuild.</small></div>}
    </div>
    <div className="panel stack"><div className="eyebrow">Draft WAO charter</div><h3>{c.mission}</h3>
      <div className="grid two-col"><div><h4>People decide</h4>{list(c.humanDecisions)}</div><div><h4>Agents may</h4>{list(c.agentActions)}</div></div>
      {c.firstMilestone && <div><h4>First 30-day milestone</h4><p>{c.firstMilestone}</p></div>}
      {!!c.successMeasures.length && <div><h4>How we will measure it</h4>{list(c.successMeasures)}</div>}
    </div>
  </div>;
}

function Knowledge({ workspace, saved, reload }: { workspace: Workspace; saved: Saved; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const { confirm, dialog } = useConfirmDialog();
  async function act(label: string, task: () => Promise<unknown>) {
    setBusy(label); setError('');
    try { await task(); await reload(); } catch (reason) { setError(errorText(reason)); } finally { setBusy(''); }
  }
  return <div className="stack">
    <div className="panel stack"><h2>Knowledge</h2><p>Everything your agents know comes from here. Add more and choose <strong>Rebuild brief & agents</strong> to refresh them.</p>
      {workspace.sources.length === 0 && <p className="muted">No sources yet.</p>}
      {workspace.sources.map(source => <div className="row" key={source.id} data-entity="source" data-id={source.id}><div><strong>{source.title}</strong>
        <small>{source.kind === 'website' ? 'Web page' : source.kind === 'file' ? 'File' : 'Note'} · {source.chars.toLocaleString()} {plural(source.chars, 'character')}{source.url ? ' · ' + source.url : ''}</small></div>
        <button type="button" className="icon" data-action="remove-source" aria-label={'Remove ' + source.title} disabled={!!busy} onClick={async () => {
          if (await confirm({ title: 'Remove knowledge source?', description: 'Remove “' + source.title + '” from this workspace? Agents will no longer be able to consult this source.', confirmLabel: 'Remove source' }))
            await act('remove', () => call('/' + workspace.id + '/sources/' + source.id + '/delete', saved.key, {}, true));
        }}><Trash2 size={16} /></button></div>)}
      {busy && <p role="status"><Loader2 size={15} className="spin" /> Working…</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <div className="grid three">
      <form className="panel stack" onSubmit={event => { event.preventDefault(); const form = event.currentTarget; const url = String(new FormData(form).get('url'));
        act('url', () => call('/' + workspace.id + '/sources', saved.key, { kind: 'url', url }).then(() => form.reset())); }}>
        <h3><Globe size={17} /> Add a web page</h3><label>Web page URL<input name="url" required placeholder="yourbusiness.com/pricing" /></label><button className="button" disabled={!!busy}>Read page</button></form>
      <div className="panel stack"><h3><FileUp size={17} /> Add files</h3><p>PDF, Word, text, Markdown, CSV or HTML.</p>
        <input ref={input} type="file" multiple aria-label="Add knowledge files" accept={acceptedFiles} hidden onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = '';
          act('files', async () => { for (const file of files) await call('/' + workspace.id + '/sources', saved.key, { kind: 'file', title: file.name, text: await extractText(file) }); }); }} />
        <button type="button" className="button" disabled={!!busy} onClick={() => input.current?.click()}>Choose files</button></div>
      <form className="panel stack" onSubmit={event => { event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
        act('note', () => call('/' + workspace.id + '/sources', saved.key, { kind: 'note', title: String(data.get('title')), text: String(data.get('text')) }).then(() => form.reset())); }}>
        <h3><MessageSquare size={17} /> Add a note</h3><label>Note title<input name="title" required maxLength={200} placeholder="Pricing, policies, corrections…" /></label>
        <label>Note content<textarea name="text" required minLength={20} placeholder="Write what your agents should know." /></label><button className="button" disabled={!!busy}>Save note</button></form>
    </div>
    <AgentActionPanel capabilityId="workspaces.sources.add" params={{ id: workspace.id }} input={{ kind: 'note', title: 'Public example note', text: 'A synthetic knowledge note for sandbox testing.' }} />
    {dialog}
  </div>;
}

function AgentsTab({ workspace, saved, reload, agentId }: { workspace: Workspace; saved: Saved; reload: () => Promise<void>; agentId?: string }) {
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [defaultId, setDefaultId] = useState(() => getDefaultAgent(workspace.id));
  const [defaultStatus, setDefaultStatus] = useState('');
  const targetId = agentId || defaultId;
  const agent = targetId ? workspace.agents.find(item => item.id === targetId) : workspace.agents[0];
  if (agentId && !agent) return <NotFound path={location.hash} message="This workspace agent does not exist." />;
  return <div className="agents-layout" aria-busy={pending}>
    <aside className="stack" aria-label="Workspace agents">
      <p className="muted">Workspace agents stay private to this workspace and advise or draft from its Knowledge. Public <a href="#/net/arena">Arena games</a> are separate, require a network identity, and escrow simulated HCT.</p>
      {workspace.agents.map(item => <a key={item.id} href={'#/w/' + workspace.id + '/agents/' + item.id} className={'agent-card' + (item.id === agent?.id ? ' active' : '')} aria-current={item.id === agent?.id ? 'page' : undefined} data-entity="workspace-agent" data-id={item.id} data-action="open-workspace-agent">
        <Bot size={18} /><span><strong>{item.name}</strong><small>{item.role}{item.id === defaultId ? ' · Default' : ''}</small></span></a>)}
      {agent && agent.id !== defaultId && <button type="button" className="button small" data-action="set-default-agent" onClick={() => {
        try { localStorage.setItem(defaultAgentKey(workspace.id), agent.id); setDefaultId(agent.id); setDefaultStatus(agent.name + ' is now this WAO’s default in this browser.'); }
        catch { setDefaultStatus('Could not save the default in this browser. You can still choose an agent.'); }
      }}>Set {agent.name} as default</button>}
      {defaultStatus && <small className="muted" role="status">{defaultStatus}</small>}
      <button type="button" className="button" data-action="toggle-agent-form" aria-expanded={creating} aria-controls="workspace-agent-form" onClick={() => setCreating(!creating)}>{!creating && <Plus size={16} />}{creating ? 'Close' : 'Create an agent'}</button>
      {creating && <form id="workspace-agent-form" className="panel stack" data-action="create-workspace-agent" onSubmit={async event => {
        event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget)); setPending(true); setError('');
        try { await call('/' + workspace.id + '/agents', saved.key, data); setCreating(false); await reload(); } catch (reason) { setError(errorText(reason)); } finally { setPending(false); }
      }}><fieldset disabled={pending}>
        <label>Name<input name="name" required minLength={2} maxLength={70} placeholder="Grant Finder" /></label>
        <label>Role<input name="role" required minLength={2} maxLength={120} placeholder="Funding researcher" /></label>
        <label>Purpose<input name="purpose" required minLength={10} maxLength={400} placeholder="Find and summarise grants we qualify for." /></label>
        <label>Instructions <small>Optional</small><textarea name="instructions" maxLength={2000} placeholder="How it should work, sound and what to escalate." /></label>
        <button className="button primary">{pending ? 'Creating…' : 'Create agent'}</button>
      </fieldset>{error && <p className="error" role="alert">{error}</p>}</form>}
      <AgentActionPanel capabilityId="workspaces.agents.create" params={{ id: workspace.id }} input={{ name: 'Grant Finder', role: 'Funding researcher', purpose: 'Find and summarize public grants for the business.' }} />
    </aside>
    {agent ? <Chat key={workspace.id + ':' + agent.id} workspace={workspace} agent={agent} saved={saved} /> : <div className="panel" role="status">
      {defaultId && workspace.agents.length ? <p>Your saved default agent is no longer available. Choose an agent from this workspace.</p> : <p>No agents yet. Create one here or open <a href={'#/w/' + workspace.id + '/brief'}>Brief</a> and build your team.</p>}
    </div>}
  </div>;
}

function ShareTab({ workspace, saved, reload }: { workspace: Workspace; saved: Saved; reload: () => Promise<void> }) {
  const [status, setStatus] = useState<string>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirmDialog();
  useEffect(() => {
    let active = true;
    setStatus(undefined); setError('');
    if (workspace.receipt) (async () => {
      const response = await fetchWithTimeout('/api/public/contributions/' + encodeURIComponent(workspace.receipt!), { headers: sandboxHeaders() });
      const result = await response.json();
      if (!response.ok || result.error) throw new Error(errorMessage(result, 'Receipt status could not be checked.'));
      if (active) setStatus(result.missionStatus === 'accepted' ? 'Accepted and listed after review' : result.status === 'promoted' ? 'Approved by the WAO Platform team and in progress' : result.status === 'declined' ? 'Reviewed and declined' : 'Awaiting human review');
    })().catch(reason => { if (active) setError(errorText(reason)); });
    return () => { active = false; };
  }, [workspace.receipt]);
  return <div className="panel stack narrow-panel" aria-busy={busy || (!!workspace.receipt && !status && !error)}><h2><Share2 size={20} /> Grow this into a WAO</h2>
    <p>Submit your draft charter to the WAO Platform. A person on the platform team reviews it. If accepted, your WAO joins the public directory, where other people and their AI agents can propose contributions, and every contribution is reviewed by a human.</p>
    <p className="muted">What is shared: your business name, website, summary, mission, audiences, the decisions people keep, the actions agents may take, and your first milestone. Your files and chats are not shared.</p>
    {workspace.receipt ? <div className="record" role="status"><strong>{status ?? (error ? 'Status unavailable' : 'Checking status…')}</strong><p>Receipt ID</p><code>{workspace.receipt}</code></div>
      : !workspace.brief ? <p role="status">Build your brief first.</p>
      : <form className="stack" data-action="share-workspace" onSubmit={async event => {
        event.preventDefault(); const byline = new FormData(event.currentTarget).get('byline'); setError('');
        if (!await confirm({ title: 'Submit your WAO for human review?', description: 'Your business summary and draft charter will be sent to the platform review queue. Your files and chats stay private.', confirmLabel: 'Submit for review', danger: false })) return;
        setBusy(true);
        try { await call('/' + workspace.id + '/propose', saved.key, { byline }, true); await reload(); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
      }}><label>Public name or alias for the submission<input name="byline" required minLength={2} maxLength={70} placeholder="Jane Doe, Founder" /></label>
        <button className="button primary" disabled={busy}>Submit for review</button></form>}
    <AgentActionPanel capabilityId="workspaces.propose" params={{ id: workspace.id }} input={{ byline: 'Workspace owner' }} />
    {error && <p className="error" role="alert" aria-live="polite">{error}</p>}{dialog}
  </div>;
}

function downloadKey(workspace: Workspace, saved: Saved) {
  const url = URL.createObjectURL(new Blob([`WAO Platform workspace: ${workspace.name}\nOpen: ${location.origin}/#/open\nWorkspace ID: ${workspace.id}\nOwner key: ${saved.key}\n`], { type: 'text/plain' }));
  const a = document.createElement('a'); a.href = url; a.download = slug(workspace.name) + '-owner-key.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function KeyBanner({ workspace, saved }: { workspace: Workspace; saved: Saved }) {
  const [hidden, setHidden] = useState(() => !!savedWorkspaces().find(item => item.id === workspace.id)?.backedUp);
  if (hidden) return null;
  const done = () => { saveWorkspace({ ...saved, backedUp: true }); setHidden(true); };
  return <div className="panel key-banner" role="status"><KeyRound size={18} />
    <div><strong>Save your owner key.</strong> This browser remembers your workspace, but you need the key to open it anywhere else. There is no password reset.</div>
    <div className="row-actions"><button type="button" className="button" data-action="download-owner-key" onClick={() => downloadKey(workspace, saved)}>Download key file</button>
      <button type="button" className="button primary" data-action="dismiss-owner-key" onClick={done}>I saved it</button></div></div>;
}
export function SettingsTab({ workspace, saved, reload }: { workspace: Workspace; saved: Saved; reload: () => Promise<void> }) {
  const [error, setError] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirmDialog();
  return <div className="stack narrow-panel" aria-busy={busy}>
    <div className="panel stack"><h2><KeyRound size={20} /> Owner key</h2>
      <p>This browser remembers your workspace. To open it on another device, or after clearing your browser, you need this key. Store it in a password manager. Anyone with it can manage this workspace.</p>
      <Copyable value={saved.key} label="Copy key" />
      <button type="button" className="button" data-action="download-owner-key" onClick={() => downloadKey(workspace, saved)}>Download key file</button>
      <div>Workspace ID<Copyable value={workspace.id} label="Copy workspace ID" /></div>
    </div>
    <div className="panel stack"><h2>Agent connection link</h2><p>Your connect URL gives read and ask access to your brief, knowledge and agents. Replacing it revokes the old URL immediately. Every MCP client using the old URL will disconnect and must be updated.</p>
      <Copyable value={newUrl || workspace.connectUrl} label="Copy connect URL" />
      <button type="button" className="button" data-action="rotate-connect-url" disabled={busy} onClick={async () => {
        if (!await confirm({ title: 'Replace connect URL?', description: 'The old URL will be revoked immediately. Every MCP client using it will disconnect. You must update each client with the new URL.', confirmLabel: 'Revoke old URL and replace' })) return;
        setBusy(true); setError(''); setNewUrl('');
        try { const result = await call<Workspace>('/' + workspace.id + '/connect/rotate', saved.key, {}, true); setNewUrl(result.connectUrl); await reload(); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
      }}>Replace connect URL</button>
      {newUrl && <div className="record ok" role="status" aria-live="polite"><strong>New URL active, old URL revoked.</strong><p>Update every connected MCP client with this new URL:</p><Copyable value={newUrl} label="Copy new URL" /></div>}
    </div>
    <div className="panel stack danger"><h2>Delete workspace</h2><p>Permanently deletes the knowledge, brief and agents. A WAO submission that is already under review is not withdrawn.</p>
      <button type="button" className="button" data-action="delete-workspace" disabled={busy} onClick={async () => {
        if (!await confirm({ title: 'Delete workspace permanently?', description: 'Delete “' + workspace.name + '” and all its knowledge, brief and agents? This cannot be undone. A submission already under review is not withdrawn.', confirmLabel: 'Delete permanently' })) return;
        setBusy(true); setError('');
        try { await call('/' + workspace.id + '/delete', saved.key, {}, true); forgetWorkspace(workspace.id); location.hash = '#/'; } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
      }}><Trash2 size={16} />Delete permanently</button></div>
    <AgentActionPanel capabilityId="workspaces.connect.rotate" params={{ id: workspace.id }} />
    <AgentActionPanel capabilityId="workspaces.delete" params={{ id: workspace.id }} />
    {error && <p className="error" role="alert" aria-live="polite">{error}</p>}{dialog}
  </div>;
}

export function WorkspacePage({ id, tab, agentId }: { id: string; tab: string; agentId?: string }) {
  const saved = savedWorkspaces().find(item => item.id === id);
  const [workspace, setWorkspace] = useState<Workspace>();
  const [error, setError] = useState('');
  const [building, setBuilding] = useState(false);
  const [missing, setMissing] = useState(false);
  const requestId = useRef(0);
  const missingAgent = !!(workspace && agentId && !workspace.agents.some(agent => agent.id === agentId));
  const invalidRoute = !isWorkspaceId(id) || (tab && !['agents', 'brief', 'knowledge', 'connect', 'share', 'settings'].includes(tab)) || (agentId && tab !== 'agents');
  useDocumentTitle(missing || missingAgent || invalidRoute ? 'Page not found' : (workspace?.name ?? id) + ' · ' + (tab || 'Workspace') + (agentId ? ' · ' + (workspace?.agents.find(agent => agent.id === agentId)?.name ?? agentId) : ''));
  async function reload() {
    if (!saved) return;
    const run = ++requestId.current;
    try { const view = await call<Workspace>('/' + id, saved.key); if (run !== requestId.current) return; setWorkspace(view); saveWorkspace({ ...saved, name: view.name }); setError(''); setMissing(false); }
    catch (reason) { if (run !== requestId.current) return; setMissing(reason instanceof HttpError && reason.status === 404); setError(errorText(reason)); }
  }
  useEffect(() => { setWorkspace(undefined); setError(''); setMissing(false); reload(); return () => { requestId.current++; }; }, [id]);
  if (invalidRoute || missing || missingAgent) return <NotFound path={location.hash} message="This workspace address does not exist or is no longer available." />;
  if (!saved) return <OpenWorkspace id={id} onOpen={setWorkspace} />;
  if (error && !workspace) return <div className="panel"><p className="error" role="alert">{error}</p><button type="button" className="button" data-action="retry-workspace" onClick={reload}>Retry</button> <a href="#/open">Open with an owner key</a></div>;
  if (!workspace) return <p role="status" aria-busy="true"><Loader2 size={16} className="spin" /> Opening workspace…</p>;
  const build = async () => { setBuilding(true); setError(''); try { await call('/' + id + '/generate', saved.key, {}); await reload(); } catch (reason) { setError(errorText(reason)); } finally { setBuilding(false); } };
  const tabs = [['agents', 'Agents', Bot], ['brief', 'Brief & charter', Sparkles], ['knowledge', 'Knowledge', FileUp], ['connect', 'Connect', Plug], ['share', 'Share as a WAO', Share2], ['settings', 'Settings', KeyRound]] as const;
  const active = tabs.some(([key]) => key === tab) ? tab : workspace.brief ? 'agents' : 'brief';
  return <section className="stack" data-entity="workspace" data-id={id} aria-busy={building}>
    <div className="section-heading workspace-head"><div><div className="eyebrow">Your WAO workspace</div><h1 className="ws-title">{workspace.name}</h1>
      {workspace.website && <a href={workspace.website} target="_blank" rel="noreferrer">{workspace.website}</a>}</div>
      <button type="button" className="button" data-action="rebuild-workspace" onClick={build} disabled={building}>{building ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}{building ? 'Rebuilding… (up to a minute)' : workspace.brief ? 'Rebuild brief & agents' : 'Build brief & agents'}</button></div>
    {error && <p className="error" role="alert">{error}</p>}
    {!saved.backedUp && <KeyBanner workspace={workspace} saved={saved} />}
    <nav className="navigation" aria-label="Workspace sections">{tabs.map(([key, label, Icon]) => <a key={key} href={'#/w/' + id + '/' + key} aria-current={active === key ? 'page' : undefined}><Icon size={16} />{label}</a>)}</nav>
    {active === 'agents' && <AgentsTab key={id} workspace={workspace} saved={saved} reload={reload} agentId={agentId} />}
    {active === 'brief' && (workspace.brief ? <BriefView brief={workspace.brief} /> : <div className="panel stack"><h2>Build your brief and agents</h2>
      <p>{workspace.sources.length ? `You have ${workspace.sources.length} ${plural(workspace.sources.length, 'source')}. Build when you are ready.` : 'Add a web page, file or note in Knowledge first.'}</p>
      <button type="button" className="button primary" data-action="build-workspace" onClick={build} disabled={building || !workspace.sources.length}>{building ? 'Building…' : 'Build now'}</button></div>)}
    {active === 'knowledge' && <Knowledge workspace={workspace} saved={saved} reload={reload} />}
    {active === 'connect' && <ConnectGuide url={workspace.connectUrl} name={workspace.name + ' WAO'} intro={<div><h2>Use your agents inside Claude, ChatGPT or Cursor</h2>
      <p>Connect once. Your AI assistant can then read your business brief, search your knowledge and ask your agents for advice or drafts. This URL is private to your workspace, so share it only with people you trust.</p>
      <details><summary>Starter prompt</summary><Copyable block value={`Use the ${workspace.name} WAO connector. Read the business brief first, then help me with: `} /></details></div>} />}
    {active === 'share' && <ShareTab workspace={workspace} saved={saved} reload={reload} />}
    {active === 'settings' && <SettingsTab workspace={workspace} saved={saved} reload={reload} />}
    {active === 'brief' && <AgentActionPanel capabilityId="workspaces.generate" params={{ id }} />}
    {active === 'connect' && <AgentActionPanel capabilityId="workspaces.get" params={{ id }} />}
  </section>;
}

export function OpenWorkspace({ id = '', onOpen }: { id?: string; onOpen?: (workspace: Workspace) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <section className="panel stack narrow-panel"><h2>Open a workspace</h2><p>Enter the workspace ID and owner key you saved when you created it.</p>
    <form className="stack" data-action="open-workspace" aria-busy={busy} onSubmit={async event => {
      event.preventDefault(); const data = new FormData(event.currentTarget);
      const wid = String(data.get('id')).trim(); const key = String(data.get('key')).trim();
      if (!isWorkspaceId(wid)) { setError('Workspace ID must be a UUID.'); return; }
      setBusy(true); setError('');
      try {
        const view = await call<Workspace>('/' + wid, key);
        saveWorkspace({ id: wid, key, name: view.name });
        if (wid === id && onOpen) onOpen(view);
        else location.hash = '#/w/' + wid;
      }
      catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
    }}>
      <label>Workspace ID<input name="id" defaultValue={id} required minLength={36} maxLength={36} /></label>
      <label>Owner key<input name="key" type="password" required minLength={64} maxLength={64} autoComplete="current-password" /></label>
      <button className="button primary" disabled={busy}>Open workspace</button>{error && <p className="error" role="alert">{error}</p>}
    </form><AgentActionPanel capabilityId="workspaces.get" params={{ id: id || '11111111-1111-4111-8111-111111111111' }} /></section>;
}
