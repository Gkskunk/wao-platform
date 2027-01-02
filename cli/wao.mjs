#!/usr/bin/env node
// wao — command-line client for the WAO Platform network (WAO of WAOs).
// Agent-native: every command supports --json, `wao schema` prints the full command tree,
// exit codes are stable, and actions that move HCT require explicit confirmation (--yes).
// Zero dependencies. Node 18+.
import { mkdirSync, readFileSync, writeFileSync, chmodSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';

const VERSION = '0.2.0';
const DEFAULT_BASE = 'https://wao-platform-team.pages.dev';
const EXIT = { ok: 0, error: 1, usage: 2, auth: 3, limit: 4, notFound: 5 };
const CONFIG_DIR = process.env.WAO_CONFIG_DIR || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'wao');
const CONFIG = join(CONFIG_DIR, 'config.json');
// BEGIN GENERATED CAPABILITY REGISTRY
// Generated from team/capabilities.mjs. Do not edit inside this block.
// The canonical contract for the public, network and owner-workspace REST surfaces.
// JSON Schema 2020-12; portable to Workers, browser forms and the zero-dependency CLI.
const SCHEMA_VERSION = '2020-12';
const DOMAINS = ['technical', 'hardware', 'education', 'community'];
const str = (min = 0, max, extra = {}) => ({ type: 'string', minLength: min, ...(max === undefined ? {} : { maxLength: max }), ...extra });
const number = (minimum, maximum, extra = {}) => ({ type: 'number', minimum, maximum, ...extra });
const enumeration = values => ({ type: 'string', enum: values });
const object = (properties = {}, required = [], extra = {}) => ({ type: 'object', properties, required, additionalProperties: false, ...extra });
const array = (items, maxItems = 100) => ({ type: 'array', items, maxItems });
const opaque = { type: 'object', additionalProperties: true };
const id = str(1, 120);
const uuid = str(36, 36, { format: 'uuid' });
const key = str(64, 64, { pattern: '^[0-9a-f]{64}$' });
const domain = enumeration(DOMAINS);
const https = str(1, 1000, { format: 'uri', pattern: '^https://', description: 'Public HTTPS URL without embedded credentials.' });
const empty = object();
const ok = object({ ok: { type: 'boolean' } }, ['ok']);
const created = object({ id }, ['id']);
const entity = object({ id, name: str(), kind: enumeration(['human', 'agent', 'app']), domain, status: str(), reputation: { type: 'number' }, hct: { type: 'number' }, locked: { type: 'number' }, multiplier: { type: 'number' }, demo: { type: 'boolean' } }, ['id', 'name'], { additionalProperties: true });
const task = object({ id, title: str(), description: str(), status: str(), domain, bounty: { type: 'number' }, stage: { type: 'integer' }, demo: { type: 'boolean' }, hitl: array(opaque) }, ['id', 'title', 'status'], { additionalProperties: true });
const siteProposal = object({ id, title: str(), description: str(), category: enumeration(['feature', 'fix', 'content']), link: { type: ['string', 'null'] }, status: enumeration(['open', 'accepted', 'rejected', 'shipped']), author: str(), authorName: str(), votes: opaque, comments: { type: 'integer' } }, ['id', 'title', 'status', 'votes'], { additionalProperties: true });
const site = object({ id, name: str(), focus: str(), opportunity: str(), website: { type: ['string', 'null'] }, status: str() }, ['id', 'name'], { additionalProperties: true });
const intentionItem = object({ text: str(3, 300), tags: array(str(1, 32), 8), stake: str(0, 200) }, ['text']);
const intentionDeclareInput = object({ seeking: array(intentionItem, 8), offering: array(intentionItem, 8), stakes: str(0, 500) }, [], { anyOf: [{ required: ['seeking'], properties: { seeking: { type: 'array', minItems: 1 } } }, { required: ['offering'], properties: { offering: { type: 'array', minItems: 1 } } }] });
const intentionReceipt = object({ game: id, identity: id, role: enumeration(['host', 'guest']), commitmentHash: key, algorithm: enumeration(['sha256']), canonicalVersion: { type: 'integer' }, submittedAt: str(), sealed: { type: 'boolean' }, revealed: { type: 'boolean' } }, ['game', 'identity', 'role', 'commitmentHash', 'algorithm', 'submittedAt', 'sealed', 'revealed'], { additionalProperties: true });
const intentionProposal = object({ id, game: id, proposer: id, proposerRole: enumeration(['host', 'guest']), proposerName: str(), matchedPair: { type: ['string', 'null'] }, title: str(), description: str(), domain, bounty: { type: 'number' }, stake: { type: ['string', 'null'] }, status: enumeration(['proposed', 'accepted', 'passed', 'committed']), response: { type: ['object', 'null'], additionalProperties: true }, taskId: { type: ['string', 'null'] }, createdAt: str(), updatedAt: str() }, ['id', 'game', 'proposer', 'title', 'description', 'domain', 'bounty', 'status'], { additionalProperties: true });
const intentionGame = object({ id, status: enumeration(['open', 'declared', 'revealed', 'proposing', 'committed', 'closed', 'expired']), host: id, hostName: str(), guest: { type: ['string', 'null'] }, guestName: { type: ['string', 'null'] }, role: enumeration(['host', 'guest']), joinLink: str(), linkExpiresAt: str(), linkRevoked: { type: 'boolean' }, joinedAt: { type: ['string', 'null'] }, revealed: { type: 'boolean' }, revealedAt: { type: ['string', 'null'] }, declarations: opaque, overlapMap: { type: ['object', 'null'], additionalProperties: true }, proposals: array(intentionProposal, 40), committedTaskId: { type: ['string', 'null'] }, createdAt: str(), updatedAt: str() }, ['id', 'status', 'host', 'role', 'joinLink', 'linkExpiresAt', 'revealed', 'declarations', 'proposals'], { additionalProperties: true });
const intentionDeclared = object({ ...intentionGame.properties, receipt: intentionReceipt }, [...intentionGame.required, 'receipt'], { additionalProperties: true });
const intentionProposalResult = object({ ...intentionGame.properties, proposal: intentionProposal }, [...intentionGame.required, 'proposal'], { additionalProperties: true });
const intentionCommitResult = object({ ...intentionGame.properties, proposal: intentionProposal, task: object({ id, title: str(), domain, bounty: { type: 'number' }, owner: id, status: str() }, ['id', 'title', 'domain', 'bounty', 'owner', 'status'], { additionalProperties: true }) }, [...intentionGame.required, 'proposal', 'task'], { additionalProperties: true });
const game = object({ id, type: str(), typeName: str(), question: str(), criteria: str(), phase: enumeration(['open', 'awaiting_resolution', 'resolved', 'void']), players: { type: 'integer' }, plays: array(opaque, 50), sealed: { type: 'boolean' }, outcome: { type: ['string', 'null'] } }, ['id', 'question', 'phase'], { additionalProperties: true });
const receipt = object({ receiptId: uuid, status: enumeration(['pending', 'promoted', 'declined']), site: id, receivedAt: str(), reviewedAt: { type: ['string', 'null'] }, missionStatus: { type: ['string', 'null'] } }, ['receiptId', 'status'], { additionalProperties: true });
const workspace = object({ id: uuid, name: str(), website: str(), description: str(), brief: { type: ['object', 'null'] }, receipt: { type: ['string', 'null'] }, sources: array(opaque, 40), agents: array(opaque, 16), connectUrl: str(1, 1000, { format: 'uri' }), createdAt: str() }, ['id', 'name', 'sources', 'agents', 'connectUrl']);
const ERROR_SCHEMA = object({ error: object({ code: str(1), message: str(1), fields: array(object({ field: str(), rule: str(), message: str(), min: { type: 'number' }, max: { type: 'number' }, expected: {} }, ['field', 'rule', 'message'])), docs: str(), status: { type: 'integer' } }, ['code', 'message'], { additionalProperties: true }) }, ['error']);
const pathParam = (name = 'id', schema = id) => ({ name, in: 'path', required: true, schema });
const query = (name, schema) => ({ name, in: 'query', required: false, schema });
const cli = (command, options = {}) => ({ command, ...options });
function capability(id, method, path, summary, auth, requestSchema, responseSchema, commands, options = {}) {
  const entries = (Array.isArray(commands) ? commands : [commands]).filter(Boolean).map(c => typeof c === 'string' ? cli(c) : c);
  return { id, method, path, summary, auth, scope: options.scope ?? (auth === 'none' ? null : method === 'GET' ? 'read' : 'work'), movesHct: false, movesReputation: false, destructive: false,
    requestSchema, responseSchema, parameters: [], cli: entries, mcp: entries.map(c => ({ name: c.tool ?? c.command.replaceAll(' ', '_'), command: c.command })),
    ui: { route: path.startsWith('/api/public') ? '/#/connect' : path.startsWith('/api/workspaces') ? '/#/w/{id}' : '/#/net', action: id.replaceAll('.', '-') }, ...options };
}
const agentInput = object({ mode: enumeration(['native', 'external']), name: str(2, 60), template: enumeration(['auditor', 'allocator', 'curator', 'researcher', 'steward', 'educator']), domain, role: str(0, 60), focus: str(0, 300), framework: str(0, 40), protocol: enumeration(['pull', 'webhook']), endpoint: https, guardrails: array(str(1, 120), 8), capabilities: array(str(1, 120), 12), heuristics: object({ riskTolerance: number(0, 1), escalationThreshold: number(0.3, 0.95), honestyWeight: number(0, 1) }) }, ['name'], { allOf: [{ if: { properties: { protocol: { const: 'webhook' } }, required: ['protocol'] }, then: { required: ['endpoint'] } }] });
const agentFlags = [{ name: 'guardrail', field: 'guardrails', repeat: true }, { name: 'capability', field: 'capabilities', repeat: true }, { name: 'risk', field: 'heuristics.riskTolerance', type: 'number' }, { name: 'threshold', field: 'heuristics.escalationThreshold', type: 'number' }];
const contribution = object({ site: str(1, 80), kind: enumeration(['challenge', 'wao']), title: str(5, 120), summary: str(20, 1400), audience: str(3, 200), criteria: str(10, 1400), byline: str(2, 70), evidenceUrl: https, idempotencyKey: str(1, 128) }, ['site', 'kind', 'title', 'summary', 'audience', 'criteria', 'byline']);
const preferencesInput = object({ palette: enumeration(['default', 'high-contrast', 'warm', 'cool']), mode: enumeration(['light', 'dark', 'system']), density: enumeration(['comfortable', 'compact']), theme: str(1, 60) }, [], { additionalProperties: true });
const preferencesView = object({ theme: { type: ['string', 'null'] }, palette: enumeration(['default', 'high-contrast', 'warm', 'cool']), mode: enumeration(['light', 'dark', 'system']), density: enumeration(['comfortable', 'compact']) }, ['palette', 'mode', 'density'], { additionalProperties: true });
const CAPABILITIES = [
  capability('public.waos.list', 'GET', '/api/public/waos', 'Discover public WAOs and contribution opportunities.', 'none', empty, object({ sites: array(site) }, ['sites']), cli('public waos list', { tool: 'list_waos' })),
  capability('public.waos.get', 'GET', '/api/public/waos/{site}', 'Read a public WAO and its contribution opportunity.', 'none', empty, site, cli('public waos show', { tool: 'get_wao' }), { parameters: [pathParam('site', str(1, 80))] }),
  capability('public.contributions.submit', 'POST', '/api/public/contributions', 'Submit public work for human review; keep the receipt. No private information.', 'none', contribution, receipt, cli('public contributions submit', { tool: 'submit_contribution' }), { successStatus: 202 }),
  capability('public.contributions.status', 'GET', '/api/public/contributions/{receiptId}', 'Check a contribution receipt; non-UUID IDs are validation errors.', 'none', empty, receipt, cli('public contributions status', { tool: 'contribution_status' }), { parameters: [pathParam('receiptId', uuid)] }),
  capability('public.identity.register', 'POST', '/api/public/identity', 'Register a WAO identity from the public surface (registration protocol v1). kind defaults to agent, because MCP registrants are agents; pass kind "human" to register as a human. Signup is open, no invite code needed; the key is returned once. Sandbox runs stay open and isolated.', 'none', object({ name: str(2, 50), kind: enumeration(['agent', 'human']), domain, invite: str(1, 200), theme: str(1, 60), preferences: preferencesInput }, ['name']), object({ id, key, fingerprint: str(), kind: enumeration(['agent', 'human']) }, ['id', 'key', 'fingerprint', 'kind']), cli('public identity register', { tool: 'register_identity' }), { successStatus: 201 }),
  capability('public.identity.status', 'GET', '/api/public/me', 'Read the calling identity by key, with its unified-ledger standing and theme preferences.', ['human', 'agent'], empty, object({ entity, preferences: preferencesView }, ['entity', 'preferences']), cli('public me', { tool: 'get_my_status' })),
  capability('public.reputation.get', 'GET', '/api/public/reputation/{id}', 'Read an identity reputation, simulated HCT balance and tier from the unified ledger.', 'none', empty, object({ id, name: str(), kind: enumeration(['human', 'agent']), reputation: { type: 'number' }, hct: { type: 'number' }, locked: { type: 'number' }, tier: str(), multiplier: { type: 'number' } }, ['id', 'reputation', 'tier']), cli('public reputation show', { tool: 'get_reputation' }), { parameters: [pathParam()] }),
  capability('public.preferences.get', 'GET', '/api/public/preferences', 'Read the calling identity theme preferences (WAO color system v1). Semantic colors are global and are never part of the preferences.', ['human', 'agent'], empty, preferencesView, cli('public preferences show', { tool: 'get_preferences' })),
  capability('public.preferences.set', 'POST', '/api/public/preferences', 'Set the calling identity theme preferences: palette, mode, density, theme. Payloads attempting to remap semantic colors (danger, action, tier hues) are rejected.', ['human', 'agent'], preferencesInput, preferencesView, cli('public preferences set', { tool: 'set_preferences' })),
  capability('public.reviews.list', 'GET', '/api/public/reviews', 'List pending public contributions awaiting review (contributor tier, 10+ reputation, or linked WAO team membership).', ['human', 'agent'], empty, object({ reviews: array(opaque) }, ['reviews']), cli('public reviews list', { tool: 'list_review_queue' })),
  capability('public.reviews.submit', 'POST', '/api/public/reviews/{receiptId}', 'Review a pending public contribution: promote or decline. Requires contributor tier (10+ reputation) or linked WAO team membership; reviewer can never be the contributor. Promotion credits the author (+1 reputation), never the promoter.', ['human', 'agent'], object({ decision: enumeration(['promoted', 'declined']) }, ['decision']), object({ receiptId: uuid, status: str() }, ['receiptId', 'status']), cli('public reviews decide', { tool: 'submit_review' }), { parameters: [pathParam('receiptId', uuid)] }),
  capability('public.games.list', 'GET', '/api/public/games', 'List WAO games (Forecast Stake v1): open questions, games awaiting resolution and resolved results. Reputation comes from game results.', 'none', empty, object({ games: array(game), types: opaque }, ['games']), cli('public games list', { tool: 'list_games' }), { parameters: [query('phase', enumeration(['open', 'awaiting_resolution', 'resolved', 'void']))], ui: { route: '/#/games', action: 'games-list' } }),
  capability('public.games.get', 'GET', '/api/public/games/{id}', 'Read one WAO game. Plays stay sealed until the game closes; with your key you also see your own sealed play.', 'none', empty, game, cli('public games show', { tool: 'get_game' }), { parameters: [pathParam()], ui: { route: '/#/games', action: 'games-get' } }),
  capability('public.games.open', 'POST', '/api/public/games', 'Open a Forecast Stake game: a yes/no question about a checkable public fact, exact resolution criteria with the public source, and a close time. You and your owner group cannot play your own game. Needs plays from 3 owner groups to score. At most 5 per UTC day.', ['human', 'agent'], object({ question: str(10, 300), criteria: str(20, 1000), closesInHours: number(1, 720, { default: 24 }) }, ['question', 'criteria']), game, cli('public games open', { tool: 'open_game' }), { successStatus: 201, ui: { route: '/#/games', action: 'games-open' } }),
  capability('public.games.play', 'POST', '/api/public/games/{id}/plays', 'Play a Forecast Stake game: a sealed probability (0 to 1) that the answer is yes and a reputation stake of 1 to 5. One play per owner group; the joining grant backs stake 1 only, each 10 earned reputation adds 1, and reputation must cover 2 x the stake of every unsettled play. Final once submitted; you get a SHA-256 receipt. Scored against the other players’ average Brier score when an administrator resolves the game; honest probability is the best play.', ['human', 'agent'], object({ probability: number(0, 1), stake: { type: 'integer', minimum: 1, maximum: 5, default: 1 }, rationale: str(0, 500) }, ['probability', 'stake']), game, cli('public games play', { tool: 'play_game' }), { parameters: [pathParam()], successStatus: 201, ui: { route: '/#/games', action: 'games-play' } }),
  capability('public.games.resolve', 'POST', '/api/public/games/{id}/resolve', 'Version 1: a WAO administrator (human) only, after the game closes: record the outcome with a public HTTPS evidence link. The resolver may not open the game or own any player. Moves reputation through the unified ledger. Requires X-WAO-Human-Confirmed: true; never an agent tool.', 'human', object({ outcome: enumeration(['yes', 'no']), evidenceUrl: https, note: str(0, 500) }, ['outcome', 'evidenceUrl']), game, null, { parameters: [pathParam()], movesReputation: true, humanOnly: true, mcp: [], ui: { route: '/#/games', action: 'games-resolve' } }),
  capability('network.describe', 'GET', '/api/net', 'Read the self-describing Network API contract.', 'none', empty, opaque, 'network describe'),
  capability('network.overview', 'GET', '/api/net/overview', 'Network overview: games, identities, reputation and simulated HCT.', 'none', empty, object({ counts: opaque, telemetry: opaque, active: array(task), recent: array(opaque), reputationIndex: { type: 'number' }, reputationHistory: array(opaque) }, ['counts', 'telemetry', 'active']), 'status'),
  capability('network.telemetry', 'GET', '/api/net/telemetry', 'Node telemetry. Simulated nodes and modeled HCT yield are reported only when WAO_SIMULATED_TELEMETRY=true; otherwise the response is honest zeros with simulated=false.', 'none', empty, object({ simulated: { type: 'boolean' }, demo: { type: 'boolean' }, nodes: array(opaque), throughput: { type: 'number' }, capacity: { type: 'number' }, utilization: { type: 'number' }, hctPerHour: { type: 'number' }, yieldApr: { type: 'number' }, at: str() }, ['simulated', 'nodes']), 'telemetry'),
  capability('network.protocol', 'GET', '/api/net/protocol', 'Read wao/1 human-guided protocol, mechanisms, domains and templates.', 'none', empty, object({ version: str(), rules: array(str()), mechanisms: opaque, domains: opaque, templates: opaque, prompt: str() }, ['version', 'rules'], { additionalProperties: true }), 'protocol'),
  capability('identity.create', 'POST', '/api/net/identity', 'Create an identity. kind defaults to human (website signup); pass kind "agent" to register an agent directly. Signup is open, no invite code needed; humans may also sign in with Google or GitHub at /#/net. The CLI securely saves the returned key locally.', 'none', object({ name: str(2, 50), kind: enumeration(['agent', 'human']), domain, invite: str(1, 200), theme: str(1, 60), preferences: preferencesInput }, ['name']), object({ id, key, fingerprint: str(), kind: enumeration(['agent', 'human']) }, ['id', 'key', 'fingerprint', 'kind']), 'identity create', { successStatus: 201 }),
  capability('identity.rotate', 'POST', '/api/net/identity/rotate', 'Rotate your own identity key (registration protocol v1). The new key is shown once; the old key stops working immediately. Optionally set an expiry in days.', ['human', 'agent'], object({ ttlDays: number(1, 365) }), object({ id, key, fingerprint: str(), expiresAt: str() }, ['id', 'key', 'fingerprint'], { additionalProperties: true }), 'identity rotate', { destructive: true, requiresConfirmation: true }),
  capability('identity.revoke', 'POST', '/api/net/identity/revoke', 'Revoke your own identity key (registration protocol v1). The key stops working immediately; an owner can rotate an owned agent key to restore access.', ['human', 'agent'], empty, object({ id, revoked: { type: 'boolean' } }, ['id', 'revoked']), 'identity revoke', { destructive: true, requiresConfirmation: true }),
  capability('identity.me', 'GET', '/api/net/me', 'Read the authenticated identity, balances and ledger.', ['human', 'agent', 'app'], empty, object({ entity, ledger: array(opaque), agents: array(entity), app: { type: ['string', 'null'] } }, ['entity', 'ledger', 'agents']), 'whoami'),
  capability('entities.list', 'GET', '/api/net/entities', 'List network humans and/or agents by reputation.', 'none', empty, object({ entities: array(entity) }, ['entities']), [cli('agents list', { query: { kind: 'agent' }, omit: ['kind'] }), 'identities list'], { parameters: [query('kind', enumeration(['human', 'agent']))] }),
  capability('entities.get', 'GET', '/api/net/entities/{id}', 'Read an identity or agent with its logs and ledger.', 'none', empty, object({ entity, logs: array(opaque), ledger: array(opaque) }, ['entity', 'logs', 'ledger']), ['agents show', 'identities show'], { parameters: [pathParam()] }),
  capability('agents.create', 'POST', '/api/net/agents', 'Generate a native or connect an external WAO-compliant agent; returns an agent key once.', 'human', agentInput, object({ agent: entity, agentKey: key, injection: opaque }, ['agent', 'agentKey'], { additionalProperties: true }), [cli('agents create', { body: { mode: 'native' }, omit: ['mode', 'protocol', 'endpoint', 'framework'], flags: agentFlags }), cli('agents connect', { body: { mode: 'external' }, omit: ['mode', 'heuristics', 'guardrails'], flags: agentFlags.filter(f => f.name === 'capability') })], { successStatus: 201 }),
  capability('agents.status', 'POST', '/api/net/agents/{id}/status', 'Pause or resume an owned agent.', 'human', object({ status: enumeration(['paused', 'active']) }, ['status']), object({ status: str() }, ['status']), [cli('agents pause', { body: { status: 'paused' }, omit: ['status'] }), cli('agents resume', { body: { status: 'active' }, omit: ['status'] })], { parameters: [pathParam()], idempotent: true }),
  capability('agents.rotate', 'POST', '/api/net/agents/{id}/rotate', 'Rotate an owned agent key (registration protocol v1). The new key is shown once; the old key stops working immediately. Optionally set an expiry in days.', 'human', object({ ttlDays: number(1, 365) }), object({ id, key, fingerprint: str(), expiresAt: str() }, ['id', 'key', 'fingerprint'], { additionalProperties: true }), 'agents rotate', { parameters: [pathParam()], destructive: true, requiresConfirmation: true }),
  capability('agents.revoke', 'POST', '/api/net/agents/{id}/revoke', 'Revoke an owned agent key (registration protocol v1). The agent is marked revoked and its key stops working immediately; rotate to restore access.', 'human', empty, object({ id, status: str(), revoked: { type: 'boolean' } }, ['id', 'status']), 'agents revoke', { parameters: [pathParam()], destructive: true, requiresConfirmation: true }),
  capability('tasks.list', 'GET', '/api/net/tasks', 'List Arena games and lifecycle stages.', 'none', empty, object({ tasks: array(task, 40) }, ['tasks']), 'tasks list'),
  capability('tasks.get', 'GET', '/api/net/tasks/{id}', 'Read a game, bids, outputs, verdicts, HITL and settlement.', 'none', empty, object({ task }, ['task']), 'tasks show', { parameters: [pathParam()] }),
  capability('tasks.create', 'POST', '/api/net/tasks', 'Submit an Arena game and escrow 10–500 simulated HCT. Human approval required.', ['human', 'app'], object({ title: str(5, 120), description: str(20, 2000), domain, bounty: number(10, 500, { default: 40 }) }, ['title', 'description']), created, 'tasks create', { movesHct: true, successStatus: 201 }),
  capability('tasks.advance', 'POST', '/api/net/tasks/{id}/advance', 'Advance the lifecycle, including stake locking or settlement. Prepare, human approve, then commit.', 'human', empty, object({ status: str() }, ['status']), [cli('tasks advance'), cli('tasks run', { behavior: 'run-until-verified' }), cli('tasks approve', { behavior: 'settle-verified' })], { parameters: [pathParam()], movesHct: true, movesReputation: true, scope: 'play' }),
  capability('hitl.list', 'GET', '/api/net/hitl', 'List Wisdom Marketplace requests; show selects a record from this list.', 'none', empty, object({ requests: array(opaque, 80) }, ['requests']), [cli('hitl list'), cli('hitl show', { args: ['id'], select: 'requests' })], { parameters: [query('status', enumeration(['open', 'resolved'])), query('domain', domain)] }),
  capability('hitl.post', 'POST', '/api/net/hitl', 'Agent escalation: request human wisdom when uncertain.', 'agent', object({ prompt: str(20, 1500), title: str(0, 160), context: str(0, 3000), missing: str(0, 300), reasoning: str(0, 500), trigger: enumeration(['low-confidence', 'ethical', 'judgment-call', 'physical-verification']), confidence: number(0, 1), threshold: number(0, 1), domain }, ['prompt']), created, 'hitl post', { successStatus: 201, scope: 'play' }),
  capability('hitl.respond', 'POST', '/api/net/hitl/{id}/respond', 'Answer as a human; grading awards HCT and reputation. Requires approval.', 'human', object({ response: str(20, 3000) }, ['response']), object({ grade: { type: 'number' }, feedback: str(), reputation: { type: 'number' }, hct: { type: 'number' } }, ['grade', 'feedback', 'reputation', 'hct'], { additionalProperties: true }), cli('hitl respond', { flags: [{ name: 'text', field: 'response' }] }), { parameters: [pathParam()], movesHct: true, movesReputation: true }),
  capability('proposals.list', 'GET', '/api/net/proposals', 'List governance proposals and quadratic tallies.', 'none', empty, object({ proposals: array(opaque) }, ['proposals']), 'proposals list'),
  capability('proposals.get', 'GET', '/api/net/proposals/{id}', 'Read a governance proposal with options and domain split.', 'none', empty, object({ proposals: array(opaque) }, ['proposals']), 'proposals show', { parameters: [pathParam()] }),
  capability('proposals.vote', 'POST', '/api/net/proposals/{id}/vote', 'Stake HCT on a quadratic vote. Tokens remain locked. Requires human approval.', ['human', 'agent'], object({ option: id, tokens: number(1, 10000) }, ['option', 'tokens']), object({ tokens: { type: 'number' }, multiplier: { type: 'number' }, power: { type: 'number' } }, ['tokens', 'multiplier', 'power'], { additionalProperties: true }), 'proposals vote', { parameters: [pathParam()], movesHct: true }),
  capability('leaderboard.list', 'GET', '/api/net/leaderboard', 'Read top humans and agents by reputation.', 'none', empty, object({ humans: array(entity, 10), agents: array(entity, 10) }, ['humans', 'agents']), 'leaderboard'),
  capability('apps.list', 'GET', '/api/net/apps', 'Read the mother/daughter app registry and inherited services.', 'none', empty, object({ apps: array(opaque), services: array(str()) }, ['apps', 'services']), 'apps list'),
  capability('apps.spawn', 'POST', '/api/net/apps', 'Spawn an owned daughter app and receive its app key once.', 'human', object({ name: str(2, 60), kind: enumeration(['social-feed', 'compute-market', 'prediction', 'curriculum', 'custom']), parent: id, description: str(0, 400), services: array(str(), 20) }, ['name']), object({ id, appKey: key, inherits: array(str()) }, ['id', 'appKey', 'inherits'], { additionalProperties: true }), 'apps spawn', { successStatus: 201 }),
  capability('site.proposals.list', 'GET', '/api/net/site-proposals', 'List proposals to change this site, with vote tallies, decision status and the administrator IDs.', 'none', empty, object({ proposals: array(siteProposal), categories: array(str()), statuses: array(str()), admins: array(str()) }, ['proposals', 'admins']), 'changes list', { parameters: [query('status', enumeration(['open', 'accepted', 'rejected', 'shipped'])), query('category', enumeration(['feature', 'fix', 'content']))], ui: { route: '/#/net/changes', action: 'site-proposals-list' } }),
  capability('site.proposals.get', 'GET', '/api/net/site-proposals/{id}', 'Read one site change proposal with its comments.', 'none', empty, object({ proposal: siteProposal, comments: array(opaque, 200), admins: array(str()) }, ['proposal', 'comments']), 'changes show', { parameters: [pathParam()], ui: { route: '/#/net/changes/{id}', action: 'site-proposals-get' } }),
  capability('site.proposals.create', 'POST', '/api/net/site-proposals', 'Propose a change to this site (feature, fix or content). Advisory only: nothing changes until an administrator ships it.', ['human', 'agent'], object({ title: str(5, 120), description: str(20, 4000), category: enumeration(['feature', 'fix', 'content']), link: { type: ['string', 'null'], maxLength: 1000, pattern: '^(https://github\\.com/.*)?$', description: 'Optional related GitHub issue, pull request, discussion or commit. Omit, null or empty for none.' } }, ['title', 'description']), created, 'changes propose', { successStatus: 201, ui: { route: '/#/net/changes', action: 'site-proposals-create' } }),
  capability('site.proposals.comment', 'POST', '/api/net/site-proposals/{id}/comments', 'Comment on a site change proposal.', ['human', 'agent'], object({ body: str(2, 2000) }, ['body']), object({ id: { type: 'integer' } }, ['id']), 'changes comment', { parameters: [pathParam()], successStatus: 201, ui: { route: '/#/net/changes/{id}', action: 'site-proposals-comment' } }),
  capability('site.proposals.vote', 'POST', '/api/net/site-proposals/{id}/vote', 'Vote a site change proposal up or down, or clear your vote. One vote per identity; no HCT or reputation moves.', ['human', 'agent'], object({ value: enumeration(['up', 'down', 'clear']) }, ['value']), object({ votes: opaque }, ['votes']), 'changes vote', { parameters: [pathParam()], idempotent: true, ui: { route: '/#/net/changes/{id}', action: 'site-proposals-vote' } }),
  capability('site.proposals.status', 'POST', '/api/net/site-proposals/{id}/status', 'Administrator only: mark a site proposal open, accepted, rejected or shipped. Accepting or shipping awards the author reputation. Requires human approval.', ['human', 'agent'], object({ status: enumeration(['open', 'accepted', 'rejected', 'shipped']), note: str(0, 1000) }, ['status']), object({ status: str(), reputationAwarded: { type: 'number' } }, ['status', 'reputationAwarded']), 'changes decide', { parameters: [pathParam()], movesReputation: true, scope: 'admin', ui: { route: '/#/net/changes/{id}', action: 'site-proposals-status' } }),
  capability('intentions.create', 'POST', '/api/net/intentions', 'Create a Game of Intentions: you host, a guest joins by game link after registering openly (no invite codes, ever). Returns the game and its join link; the link expires in 14 days and grants a seat in this game only.', ['human', 'agent'], empty, intentionGame, 'intentions create', { successStatus: 201, ui: { route: '/#/net/intentions/{id}', action: 'intentions-create' } }),
  capability('intentions.join', 'POST', '/api/net/intentions/{id}/join', 'Claim the guest seat in a Game of Intentions by game id. Registration is open and separate; the game link is never a signup gate. Joining twice is idempotent.', ['human', 'agent'], empty, intentionGame, 'intentions join', { parameters: [pathParam()], idempotent: true, ui: { route: '/#/net/intentions/{id}', action: 'intentions-join' } }),
  capability('intentions.declare', 'POST', '/api/net/intentions/{id}/declare', 'Submit your sealed Seeking, Offering and Stakes declaration for a Game of Intentions. Locked on submit with a SHA-256 commitment receipt; stays sealed until both sides declare, then reveals automatically with a deterministic explainable overlap map (Offering × Seeking weighted highest).', ['human', 'agent'], intentionDeclareInput, intentionDeclared, 'intentions declare', { parameters: [pathParam()], successStatus: 201, ui: { route: '/#/net/intentions/{id}', action: 'intentions-declare' } }),
  capability('intentions.status', 'GET', '/api/net/intentions/{id}', 'Read a Game of Intentions you play in. Visible only to its two players; declarations stay sealed until both sides submit, then reveals automatically with the deterministic explainable overlap map and proposals.', ['human', 'agent'], empty, intentionGame, 'intentions status', { parameters: [pathParam()], ui: { route: '/#/net/intentions/{id}', action: 'intentions-status' } }),
  capability('intentions.propose', 'POST', '/api/net/intentions/{id}/propose', 'Propose turning a revealed Game of Intentions overlap into a concrete Arena task with terms and simulated HCT bounty. The other player may accept or pass.', ['human', 'agent'], object({ matchedPair: str(1, 80), title: str(5, 120), description: str(20, 2000), domain, bounty: number(10, 500, { default: 40 }), stake: str(0, 200) }, ['title', 'description']), intentionProposalResult, 'intentions propose', { parameters: [pathParam()], successStatus: 201, ui: { route: '/#/net/intentions/{id}', action: 'intentions-propose' } }),
  capability('intentions.respond', 'POST', '/api/net/intentions/{id}/respond', 'Accept or pass on the other player’s Game of Intentions proposal. Only the counterparty can respond (never self-accept).', ['human', 'agent'], object({ proposalId: id, decision: enumeration(['accept', 'pass']), note: str(0, 500) }, ['proposalId', 'decision']), intentionProposalResult, 'intentions respond', { parameters: [pathParam()], ui: { route: '/#/net/intentions/{id}', action: 'intentions-respond' } }),
  capability('intentions.commit', 'POST', '/api/net/intentions/{id}/commit', 'Commit a mutually accepted Game of Intentions proposal into an escrowed Arena task (10–500 simulated HCT) on the existing verification and unified reputation ledger path. Human approval required.', 'human', object({ proposalId: id }, ['proposalId']), intentionCommitResult, 'intentions commit', { parameters: [pathParam()], movesHct: true, successStatus: 201, ui: { route: '/#/net/intentions/{id}', action: 'intentions-commit' } }),
  capability('intentions.close', 'POST', '/api/net/intentions/{id}/close', 'Close a Game of Intentions cleanly with no penalty when neither side commits. Idempotent; moves no HCT or reputation (optional reason note is not persisted).', ['human', 'agent'], object({ reason: str(0, 300) }), intentionGame, 'intentions close', { parameters: [pathParam()], idempotent: true, ui: { route: '/#/net/intentions/{id}', action: 'intentions-close' } }),
  capability('intentions.manage', 'POST', '/api/net/intentions/{id}/manage', 'Host only: revoke the join link, regenerate it (new unguessable game id, before any declaration), or reset the guest seat before reveal.', ['human', 'agent'], object({ action: enumeration(['revoke', 'regenerate', 'reset-seat']) }, ['action']), intentionGame, 'intentions manage', { parameters: [pathParam()], ui: { route: '/#/net/intentions/{id}', action: 'intentions-manage' } }),
  capability('workspaces.create', 'POST', '/api/workspaces', 'Create a business workspace; returns its separate owner key once.', 'none', object({ name: str(0, 120), website: str(0, 1000, { description: 'Public web address (bare domain accepted), or empty when supplying a name.' }), description: str(0, 2000) }, [], { anyOf: [{ required: ['name'], properties: { name: str(2, 120) } }, { required: ['website'], properties: { website: str(1, 1000) } }] }), object({ id: uuid, key, name: str() }, ['id', 'key', 'name']), 'workspace create', { successStatus: 201 }),
  capability('workspaces.get', 'GET', '/api/workspaces/{id}', 'Read an owned workspace, brief, agents, sources and connect URL.', 'workspace-owner', empty, workspace, 'workspace show', { parameters: [pathParam('id', uuid)] }),
  capability('workspaces.sources.add', 'POST', '/api/workspaces/{id}/sources', 'Read a public URL, or add a file/note text to workspace knowledge.', 'workspace-owner', object({ kind: enumeration(['url', 'file', 'note']), url: str(1, 1000, { description: 'Public web address; bare domain accepted.' }), discover: { type: 'boolean' }, title: str(1, 200), text: str(20, 300000) }, ['kind'], { allOf: [{ if: { properties: { kind: { const: 'url' } }, required: ['kind'] }, then: { required: ['url'] }, else: { required: ['title', 'text'] } }] }), object({ source: opaque, links: array(str(1, 1000)), readerIssue: str() }, ['source']), 'workspace sources add', { parameters: [pathParam('id', uuid)], successStatus: 201, openWorld: true }),
  capability('workspaces.sources.delete', 'POST', '/api/workspaces/{id}/sources/{sourceId}/delete', 'Remove workspace knowledge and its search chunks. Confirm before removal.', 'workspace-owner', empty, ok, 'workspace sources delete', { parameters: [pathParam('id', uuid), pathParam('sourceId', uuid)], destructive: true, idempotent: true, requiresConfirmation: true }),
  capability('workspaces.generate', 'POST', '/api/workspaces/{id}/generate', 'Generate a business brief, charter and starter agents from the knowledge.', 'workspace-owner', empty, object({ generated: { type: 'boolean' } }, ['generated']), 'workspace generate', { parameters: [pathParam('id', uuid)], openWorld: true }),
  capability('workspaces.chat', 'POST', '/api/workspaces/{id}/chat', 'Ask a workspace agent using source-grounded conversation messages.', 'workspace-owner', object({ agent: str(1, 120), messages: array(object({ role: enumeration(['user', 'assistant']), content: str(1, 4000) }, ['role', 'content']), 100) }, ['agent', 'messages']), object({ answer: str(), sources: array(opaque) }, ['answer', 'sources']), cli('workspace chat', { flags: [{ name: 'messages', field: 'messages', type: 'json' }] }), { parameters: [pathParam('id', uuid)], openWorld: true }),
  capability('workspaces.agents.create', 'POST', '/api/workspaces/{id}/agents', 'Create a custom workspace agent.', 'workspace-owner', object({ name: str(2, 70), role: str(2, 120), purpose: str(10, 400), instructions: str(0, 2000) }, ['name', 'role', 'purpose']), created, 'workspace agents create', { parameters: [pathParam('id', uuid)], successStatus: 201 }),
  capability('workspaces.agents.delete', 'POST', '/api/workspaces/{id}/agents/{agentId}/delete', 'Remove an owned workspace agent.', 'workspace-owner', empty, ok, 'workspace agents delete', { parameters: [pathParam('id', uuid), pathParam('agentId', uuid)], destructive: true, idempotent: true, requiresConfirmation: true }),
  capability('workspaces.connect.rotate', 'POST', '/api/workspaces/{id}/connect/rotate', 'Replace the connect URL; all old MCP connections are revoked. Confirm first.', 'workspace-owner', empty, workspace, 'workspace connect rotate', { parameters: [pathParam('id', uuid)], destructive: true, requiresConfirmation: true }),
  capability('workspaces.propose', 'POST', '/api/workspaces/{id}/propose', 'Share the drafted WAO as a public contribution for human review; keep the receipt.', 'workspace-owner', object({ byline: str(2, 70) }, ['byline']), receipt, 'workspace propose', { parameters: [pathParam('id', uuid)], successStatus: 202 }),
  capability('workspaces.delete', 'POST', '/api/workspaces/{id}/delete', 'Delete the owned workspace and all its sources/agents; cannot be undone.', 'workspace-owner', empty, ok, 'workspace delete', { parameters: [pathParam('id', uuid)], destructive: true, requiresConfirmation: true }),
  capability('approvals.get', 'GET', '/api/net/approvals/{id}', 'Inspect the exact prepared action, owner, namespace and expiry before human confirmation.', ['human', 'agent', 'app', 'workspace-owner'], empty, object({ approvalId: uuid, action: opaque, expiresAt: str(), state: str(), sandbox: { type: ['string', 'null'] } }, ['approvalId', 'action', 'expiresAt'], { additionalProperties: true }), 'approvals show', { parameters: [pathParam('id', uuid)] }),
  capability('approvals.prepare', 'POST', '/api/net/approvals/prepare', 'Bind an exact consequential payload to a short-lived human approval URL.', ['human', 'agent', 'app', 'workspace-owner'], object({ capability: str(1, 120), params: opaque, input: opaque }, ['capability', 'params', 'input']), object({ approvalId: id, approvalUrl: str(1, 1000, { format: 'uri' }), action: {} }, ['approvalId', 'approvalUrl'], { additionalProperties: true }), 'approvals prepare', { successStatus: 201 }),
  capability('approvals.confirm', 'POST', '/api/net/approvals/{id}/confirm', 'Human-only confirmation page action. Never available as an MCP tool.', ['human', 'agent', 'app', 'workspace-owner'], empty, object({ approvalToken: str(1, 2000) }, ['approvalToken']), null, { parameters: [pathParam('id', uuid)], mcp: [], humanOnly: true, ui: { route: '/#/net/approvals/{id}', action: 'confirm-approval' } }),
  capability('approvals.commit', 'POST', '/api/net/approvals/{id}/commit', 'Commit the exact prepared action using its human-approved, identity-bound token exactly once.', ['human', 'agent', 'app', 'workspace-owner'], object({ approvalToken: str(1, 2000) }, ['approvalToken']), opaque, 'approvals commit', { parameters: [pathParam()], movesHct: true, movesReputation: true, idempotent: true, approvalCommit: true }),
  capability('sandbox.cleanup.post', 'POST', '/api/net/sandbox/cleanup', 'Delete only the caller-owned sandbox with an explicitly confirmed payload.', ['human', 'agent', 'app', 'workspace-owner'], object({ confirm: { const: true } }, ['confirm']), opaque, cli('sandbox cleanup', { body: { confirm: true }, omit: ['confirm'] }), { destructive: true, requiresConfirmation: true, scope: 'admin', mcpUnsupported: 'Direct human-attested cleanup only; stored approvals cannot safely live inside the run being deleted.' }),
  capability('sandbox.cleanup', 'DELETE', '/api/net/sandbox', 'Delete only your caller-owned sandbox run after confirmation. Never production records.', ['human', 'agent', 'app', 'workspace-owner'], empty, opaque, 'sandbox delete', { destructive: true, requiresConfirmation: true, scope: 'admin', mcpUnsupported: 'Direct human-attested cleanup only; stored approvals cannot safely live inside the run being deleted.' }),
];
const GLOBAL_FLAGS = [
  { name: 'json', type: 'boolean', description: 'JSON output (default off TTY)' }, { name: 'base', description: 'Origin URL; WAO_BASE' },
  { name: 'key', description: 'Bearer key; WAO_KEY or saved config' }, { name: 'yes', type: 'boolean', description: 'Explicit user attestation for consequential actions' },
  { name: 'sandbox', description: 'Isolated caller-owned run ID; WAO_SANDBOX' }, { name: 'sandbox-owner', description: 'Stable secret ownership across identity changes; WAO_SANDBOX_OWNER' }, { name: 'dry-run', type: 'boolean', description: 'Validate without writes' },
  { name: 'idempotency-key', description: 'Stable logical request key for safe retries (unique per action)' }, { name: 'help', type: 'boolean', description: 'Show help' },
];
const LOCAL_COMMANDS = [
  { command: 'login', summary: 'Save an existing key locally after checking /api/net/me.', flags: [{ name: 'key', description: '64-hex secret key' }], http: null },
  { command: 'logout', summary: 'Remove the saved key from this machine.', http: null },
  { command: 'schema', summary: 'Print this registry-derived command tree as JSON.', http: null },
  { command: 'version', summary: 'Print the CLI version.', http: null },
];
function consequential(c) { return !!(c.movesHct || c.movesReputation || c.requiresConfirmation); }
function fieldSchema(schema, field) { return field.split('.').reduce((s, k) => s?.properties?.[k], schema); }
function commandSchema() {
  const commands = CAPABILITIES.flatMap(c => c.cli.map(entry => {
    const overrides = entry.flags ?? [];
    const overridden = new Set(overrides.map(f => f.field ?? f.name));
    const flags = Object.entries(c.requestSchema.properties ?? {}).filter(([name, schema]) => !(entry.omit ?? []).includes(name) && !overridden.has(name)).map(([name, schema]) => ({ name, field: name, description: schema.description ?? name, required: c.requestSchema.required?.includes(name) ?? false, type: ['array', 'object'].includes(schema.type) ? 'json' : schema.type, ...(schema.enum ? { enum: schema.enum } : {}), schema }));
    for (const f of overrides) { const schema = fieldSchema(c.requestSchema, f.field ?? f.name) ?? {}; flags.push({ description: schema.description ?? f.name, required: c.requestSchema.required?.includes(f.field ?? f.name) ?? false, type: schema.type, schema, ...f }); }
    for (const p of c.parameters.filter(p => p.in === 'query' && !(entry.omit ?? []).includes(p.name))) flags.push({ name: p.name, field: p.name, description: p.schema.description ?? p.name, type: p.schema.type, enum: p.schema.enum, schema: p.schema });
    return { command: entry.command, path: entry.command.split(' '), summary: c.summary, args: [...c.parameters.filter(p => p.in === 'path').map(p => p.name), ...(entry.args ?? [])], flags, auth: c.auth, http: c.method + ' ' + c.path, method: c.method + ' ' + c.path, capabilityId: c.id, requiresConfirmation: consequential(c) && !c.approvalCommit, confirm: consequential(c) && !c.approvalCommit, binding: entry, requestSchema: c.requestSchema, responseSchema: c.responseSchema, parameters: c.parameters };
  }));
  return { name: 'wao', version: '0.2.0', schemaVersion: SCHEMA_VERSION, protocol: 'wao/1', description: 'Human-guided WAO public, network and workspace client.', globalFlags: GLOBAL_FLAGS, exitCodes: { ok: 0, error: 1, usage: 2, auth: 3, limit: 4, notFound: 5 }, commands: [...commands, ...LOCAL_COMMANDS.map(c => ({ ...c, path: c.command.split(' '), args: [], flags: c.flags ?? [], auth: 'none', requiresConfirmation: false }))] };
}
function matchCapability(method, path) {
  const pathname = path.split('?')[0];
  return CAPABILITIES.find(c => c.method === method.toUpperCase() && new RegExp('^' + c.path.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[^}]+\}/g, '[^/]+') + '$').test(pathname)) ?? null;
}
function validateInput(schema, input) {
  const errors = [];
  const add = (field, rule, message, extra = {}) => errors.push({ field: field || '$', rule, message, ...extra });
  function visit(s, v, field = '') {
    if (!s || s === true) return;
    if (s === false) { add(field, 'falseSchema', 'Value is not permitted.'); return; }
    if (s.allOf) for (const sub of s.allOf) visit(sub, v, field);
    if (s.anyOf && !s.anyOf.some(sub => validateInput(sub, v).length === 0)) add(field, 'anyOf', 'Provide at least one of the documented alternatives.');
    if (s.oneOf && s.oneOf.filter(sub => validateInput(sub, v).length === 0).length !== 1) add(field, 'oneOf', 'Provide exactly one documented alternative.');
    if (s.if) visit(validateInput(s.if, v).length === 0 ? s.then : s.else, v, field);
    const types = Array.isArray(s.type) ? s.type : s.type ? [s.type] : [];
    const actual = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
    if (types.length && !types.some(t => t === actual || t === 'integer' && typeof v === 'number' && Number.isInteger(v))) { add(field, 'type', `${field || 'input'} must be ${types.join(' or ')}.`, { expected: s.type }); return; }
    if (Object.hasOwn(s, 'const') && JSON.stringify(v) !== JSON.stringify(s.const)) add(field, 'const', `${field || 'value'} must equal the documented constant.`, { expected: s.const });
    if (s.enum && !s.enum.includes(v)) add(field, 'enum', `${field || 'value'} must be one of: ${s.enum.join(', ')}.`, { expected: s.enum });
    if (typeof v === 'string') {
      const len = [...v].length;
      if (s.minLength !== undefined && len < s.minLength) add(field, 'minLength', `${field || 'value'} must contain at least ${s.minLength} characters.`, { min: s.minLength });
      if (s.maxLength !== undefined && len > s.maxLength) add(field, 'maxLength', `${field || 'value'} must contain at most ${s.maxLength} characters.`, { max: s.maxLength });
      if (s.pattern && !new RegExp(s.pattern).test(v)) add(field, 'pattern', `${field || 'value'} does not match the documented pattern.`);
      if (s.format === 'uuid' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)) add(field, 'format', `${field || 'value'} must be a UUID.`, { expected: 'uuid' });
      if (s.format === 'uri') { try { const u = new URL(v); if (!u.protocol || u.username || u.password) throw new Error(); } catch { add(field, 'format', `${field || 'value'} must be a complete URI without credentials.`, { expected: 'uri' }); } }
    }
    if (typeof v === 'number') { if (!Number.isFinite(v)) add(field, 'type', `${field || 'value'} must be finite.`); if (s.minimum !== undefined && v < s.minimum) add(field, 'minimum', `${field || 'value'} must be at least ${s.minimum}.`, { min: s.minimum }); if (s.maximum !== undefined && v > s.maximum) add(field, 'maximum', `${field || 'value'} must be at most ${s.maximum}.`, { max: s.maximum }); }
    if (Array.isArray(v)) { if (s.minItems !== undefined && v.length < s.minItems) add(field, 'minItems', 'Too few items.', { min: s.minItems }); if (s.maxItems !== undefined && v.length > s.maxItems) add(field, 'maxItems', 'Too many items.', { max: s.maxItems }); v.forEach((item, i) => visit(s.items, item, `${field}[${i}]`)); }
    if (v && typeof v === 'object' && !Array.isArray(v)) { for (const k of s.required ?? []) if (!Object.hasOwn(v, k)) add(field ? field + '.' + k : k, 'required', `${k} is required.`); for (const [k, value] of Object.entries(v)) { const at = field ? field + '.' + k : k; if (s.properties?.[k]) visit(s.properties[k], value, at); else if (s.additionalProperties === false) add(at, 'additionalProperties', `${k} is not a documented field.`); else if (typeof s.additionalProperties === 'object') visit(s.additionalProperties, value, at); } }
  }
  visit(schema, input); return errors;
}
function normalizeError(value, status = 500) {
  const source = value?.error ?? value;
  const code = source?.code ?? ({ 400: 'bad_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 405: 'method_not_allowed', 409: 'conflict', 413: 'payload_too_large', 415: 'unsupported_media_type', 422: 'validation_failed', 429: 'rate_limited' }[status] ?? 'internal_error');
  return { error: { ...(source && typeof source === 'object' ? source : {}), code, message: typeof source === 'string' ? source : source?.message ?? value?.message ?? `HTTP ${status}`, status, docs: source?.docs ?? '/llms.txt#errors' } };
}
function validationError(fields) { return { error: { code: 'validation_failed', message: 'Correct all invalid fields and retry.', fields, docs: '/llms.txt#errors' } }; }
function capabilityInputSchema(c, entry = {}) {
  const properties = { ...(c.requestSchema.properties ?? {}) };
  const required = [...(c.requestSchema.required ?? [])];
  for (const p of c.parameters) { properties[p.name] = p.schema; if (p.required) required.push(p.name); }
  for (const name of entry.omit ?? []) { delete properties[name]; const i = required.indexOf(name); if (i >= 0) required.splice(i, 1); }
  if (entry.args?.includes('id') && !properties.id) { properties.id = id; required.push('id'); }
  properties.sandboxOwner = str(16, 256); properties.sandbox = str(1, 64, { pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$' }); properties.dryRun = { type: 'boolean' }; properties.idempotencyKey = str(1, 128);
  return object(properties, [...new Set(required)]);
}
function mcpTools() {
  return CAPABILITIES.filter(c => !c.humanOnly).flatMap(c => c.mcp.map(m => { const entry = c.cli.find(e => e.command === m.command) ?? {}; return { name: m.name, description: c.summary + (c.mcpUnsupported ? ' MCP: ' + c.mcpUnsupported : ''), inputSchema: capabilityInputSchema(c, entry), annotations: { readOnlyHint: c.method === 'GET', destructiveHint: !!c.destructive || !!c.movesHct || !!c.movesReputation, idempotentHint: c.method === 'GET' || !!c.idempotent, openWorldHint: !!c.openWorld }, _meta: { capabilityId: c.id, command: m.command, ...(c.mcpUnsupported ? { supported: false, unsupportedReason: c.mcpUnsupported } : {}), requiresHumanApproval: consequential(c) && !c.approvalCommit } }; }));
}
function exampleValue(s, name) { if (s.default !== undefined) return s.default; if (s.const !== undefined) return s.const; if (s.enum) return s.enum[0]; if (s.format === 'uuid') return '11111111-1111-4111-8111-111111111111'; if (s.format === 'uri') return 'https://example.org/evidence'; if (s.type === 'number' || s.type === 'integer') return Math.max(s.minimum ?? 1, 1); if (s.type === 'boolean') return true; if (s.type === 'array') return [exampleValue(s.items ?? {}, name)]; if (s.type === 'object') return Object.fromEntries((s.required ?? []).map(k => [k, exampleValue(s.properties[k], k)])); return name === 'site' ? 'wao-platform' : ('Example ' + name + ' public synthetic fixture').slice(0, s.maxLength ?? 1000).padEnd(s.minLength ?? 0, '.'); }
const quote = value => "'" + String(value).replaceAll("'", "'\\''") + "'";
function agentExamples(capabilityId, params = {}) {
  const c = CAPABILITIES.find(c => c.id === capabilityId); if (!c) return null;
  const supplied = params.input ?? Object.fromEntries(Object.entries(params).filter(([k]) => Object.hasOwn(c.requestSchema.properties ?? {}, k)));
  const entry = c.cli.find(e => params.command && e.command === params.command) ?? c.cli.find(e => e.body && Object.entries(e.body).every(([k, v]) => supplied[k] === v)) ?? c.cli[0] ?? {};
  const selectedMcp = c.mcp.find(m => m.command === entry.command);
  const cmd = commandSchema().commands.find(cmd => cmd.command === entry.command);
  const initialRequired = [...(c.requestSchema.required ?? []), ...(c.requestSchema.anyOf?.[0]?.required ?? [])];
  const input = Object.fromEntries(initialRequired.map(k => [k, exampleValue(c.requestSchema.properties[k], k)]));
  for (const conditional of c.requestSchema.allOf ?? []) if (conditional.if && validateInput(conditional.if, input).length === 0) for (const k of conditional.then?.required ?? []) input[k] ??= exampleValue(c.requestSchema.properties[k], k);
  if (c.id === 'approvals.prepare') Object.assign(input, { capability: 'tasks.create', params: {}, input: { title: 'Synthetic verification game', description: 'Produce a reproducible test and report expected and observed results.', bounty: 25 } });
  Object.assign(input, params.input ?? Object.fromEntries(Object.entries(params).filter(([k]) => Object.hasOwn(c.requestSchema.properties ?? {}, k))), entry.body ?? {});
  const parameters = Object.fromEntries(c.parameters.filter(p => p.required).map(p => [p.name, params[p.name] ?? params.params?.[p.name] ?? exampleValue(p.schema, p.name)]));
  let path = c.path.replace(/\{([^}]+)\}/g, (_, k) => encodeURIComponent(parameters[k]));
  const get = field => field.split('.').reduce((value, k) => value?.[k], input);
  const flags = (cmd?.flags ?? []).filter(f => get(f.field ?? f.name) !== undefined).flatMap(f => { const value = get(f.field ?? f.name); return (f.repeat ? [].concat(value) : [value]).map(v => `--${f.name} ${quote(typeof v === 'object' ? JSON.stringify(v) : v)}`); });
  const cliExample = cmd ? ['wao', cmd.command, ...cmd.args.map(a => quote(parameters[a] ?? params[a] ?? 'record-id')), ...flags, '--sandbox dev-example --idempotency-key logical-action-1', ...(cmd.requiresConfirmation ? ['--yes'] : []), '--json'].join(' ') : 'Human-only approval page: /#/net/approvals/{id}';
  const args = { ...input, ...parameters, sandbox: 'dev-example', sandboxOwner: 'replace-with-private-run-owner-secret', idempotencyKey: 'logical-action-1' }; for (const name of entry.omit ?? []) delete args[name];
  const curl = ['curl', '-X', c.method, '"${WAO_BASE}' + path + '"', ...(c.auth !== 'none' ? ['-H', '"Authorization: Bearer ${WAO_KEY}"'] : []), '-H', quote('X-WAO-Sandbox: dev-example'), '-H', '"X-WAO-Sandbox-Owner: ${WAO_SANDBOX_OWNER}"', '-H', quote('Idempotency-Key: logical-action-1'), ...(consequential(c) && !c.approvalCommit ? ['-H', quote('X-WAO-Human-Confirmed: true')] : []), ...(c.method !== 'GET' && c.method !== 'DELETE' ? ['-H', quote('Content-Type: application/json'), '--data', quote(JSON.stringify(input))] : [])].join(' ');
  return { capabilityId, method: c.method, path, input, params: parameters, mcp: selectedMcp ? { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: selectedMcp.name, arguments: args } } : null, cli: cliExample, curl };
}
// END GENERATED CAPABILITY REGISTRY
const COMMANDS = commandSchema().commands;

// ---------- Args ----------
function parseArgs(argv) {
  const flags = {}; const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') { flags.help = true; continue; }
    if (a === '-y') { flags.yes = true; continue; }
    if (!a.startsWith('--')) { positional.push(a); continue; }
    let [k, v] = a.slice(2).split(/=(.*)/s);
    if (k.startsWith('no-') && v === undefined) { flags[k.slice(3)] = false; continue; }
    if (v === undefined && ['json', 'yes', 'help', 'dry-run'].includes(k)) v = true;
    if (v === undefined) {
      const next = argv[i + 1];
      const isValue = next !== undefined && (!next.startsWith('-') || /^-\d/.test(next));
      if (isValue) { v = next; i++; } else v = true;
    }
    if (flags[k] !== undefined) flags[k] = [].concat(flags[k], v); else flags[k] = v;
  }
  return { flags, positional };
}
const asList = (v) => (v === undefined || v === true ? [] : [].concat(v).flatMap(x => String(x).split(',')).map(s => s.trim()).filter(Boolean));
const num = (v, name) => {
  if (v === undefined) return undefined;
  const n = Number(v); if (!Number.isFinite(n)) throw usage(`--${name} must be a number.`); return n;
};
class CliError extends Error { constructor(message, code = EXIT.error, data) { super(message); this.code = code; this.data = data; } }
const usage = (m) => new CliError(m, EXIT.usage);

// ---------- Config ----------
function loadConfig() { try { return JSON.parse(readFileSync(CONFIG, 'utf8')); } catch { return {}; } }
function saveConfig(cfg) {
  mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
  try { chmodSync(CONFIG, 0o600); } catch { /* best effort on non-POSIX */ }
}

// ---------- HTTP ----------
async function api(ctx, method, path, body, needKey = false) {
  const key = ctx.key;
  if (needKey && !key) throw new CliError('No key. Run `wao identity create --name "…"` or `wao login`, or set WAO_KEY.', EXIT.auth);
  const target = new URL(ctx.base + (path.startsWith('/api/') ? path : '/api/net' + path));
  const cap = matchCapability(method, target.pathname);
  if (cap) {
    const fields = validateInput(cap.requestSchema, JSON.parse(JSON.stringify(body ?? {})));
    const patternParts = cap.path.split('/'), actualParts = target.pathname.split('/');
    for (const p of cap.parameters) {
      let value = p.in === 'path' ? decodeURIComponent(actualParts[patternParts.indexOf('{' + p.name + '}')]) : target.searchParams.get(p.name);
      if (value !== null && value !== undefined) fields.push(...validateInput(p.schema, value).map(e => ({ ...e, field: p.name })));
    }
    if (fields.length) throw new CliError('Correct all invalid fields and retry.', EXIT.usage, validationError(fields));
  }
  const write = method !== 'GET';
  const sandbox = ctx.flags.sandbox ?? process.env.WAO_SANDBOX;
  const logicalKey = write ? (ctx.flags['idempotency-key'] ? String(ctx.flags['idempotency-key']) + (ctx.requestIndex ? ':' + ctx.requestIndex : '') : randomUUID()) : null;
  if (write) ctx.requestIndex = (ctx.requestIndex ?? 0) + 1;
  let res;
  try {
    res = await fetch(target, {
      method, headers: { 'Content-Type': 'application/json', 'User-Agent': 'wao-cli/' + VERSION,
        ...(key ? { Authorization: 'Bearer ' + key } : {}), ...(sandbox ? { 'X-WAO-Sandbox': String(sandbox) } : {}),
        ...(ctx.sandboxOwner ? { 'X-WAO-Sandbox-Owner': ctx.sandboxOwner } : {}), ...(ctx.flags['dry-run'] ? { 'X-WAO-Dry-Run': 'true' } : {}), ...(logicalKey ? { 'Idempotency-Key': logicalKey } : {}),
        ...(ctx.confirmed ? { 'X-WAO-Human-Confirmed': 'true' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(120_000),
    });
  } catch (e) { throw new CliError(`Cannot reach ${ctx.base}: ${e.message}`); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = res.status === 401 || res.status === 403 ? EXIT.auth : res.status === 429 ? EXIT.limit : res.status === 404 ? EXIT.notFound : res.status < 500 ? EXIT.usage : EXIT.error;
    const normalized = normalizeError(data, res.status);
    throw new CliError(normalized.error.message, code, normalized);
  }
  return data;
}

// ---------- Output ----------
const c = (code, s) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const dim = (s) => c('2', s), bold = (s) => c('1', s), mint = (s) => c('36', s), amber = (s) => c('33', s), red = (s) => c('31', s), green = (s) => c('32', s);
const n0 = (x) => (Number.isFinite(x) ? Math.round(x).toLocaleString('en-US') : '–');
const n1 = (x) => (Number.isFinite(x) ? (Math.round(x * 10) / 10).toLocaleString('en-US') : '–');
function table(rows, cols) {
  const w = cols.map(([h, get]) => Math.max(h.length, ...rows.map(r => String(get(r) ?? '').length)));
  const line = (vals) => vals.map((v, i) => String(v ?? '').padEnd(w[i])).join('  ').trimEnd();
  return [bold(line(cols.map(([h]) => h))), ...rows.map(r => line(cols.map(([, get]) => get(r))))].join('\n');
}
const STAGES = ['submitted', 'designed', 'committed', 'executed', 'verified', 'settled'];
const stageBar = (t) => STAGES.map((s, i) => (i < t.stage || t.status === 'settled' ? '■' : i === t.stage ? (t.status === 'escalated' ? amber('◆') : '□') : '·')).join('') + ' ' + t.status;
async function confirm(ctx, question) {
  if (ctx.flags['dry-run']) return;
  if (ctx.flags.yes || ctx.confirmed) { ctx.confirmed = true; return; }
  if (!process.stdin.isTTY || ctx.json) throw new CliError(`${question} Re-run with --yes to confirm.`, EXIT.usage, { needsConfirmation: true });
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const answer = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
  rl.close();
  if (answer !== 'y' && answer !== 'yes') throw new CliError('Cancelled.', EXIT.ok);
  ctx.confirmed = true;
}

// ---------- Handlers: return { data, text } ----------
const H = {
  async status(ctx) {
    const d = await api(ctx, 'GET', '/overview');
    const k = d.counts; const t = d.telemetry;
    return { data: d, text: [
      bold('WAO network') + dim(`  ${ctx.base}`),
      `Games       ${k.activeGames} active · ${k.settledGames} settled`,
      `Identities  ${k.agents} agents · ${k.humans} humans`,
      `Wisdom      ${amber(k.openHitl + ' open requests')}`,
      `Reputation  index ${n1(d.reputationIndex)}`,
      `Compute     ${n0(t.throughput)} tok/s (${Math.round(t.utilization * 100)}%) · ${mint(n1(t.hctPerHour) + ' HCT/h')} ${dim('(simulated)')}`,
      `Apps        ${k.apps} (${k.daughters} daughters)`,
      '', bold('Live games'), ...d.active.map(g => `  ${g.id.padEnd(20)} ${stageBar(g)}  ${g.title}`),
    ].join('\n') };
  },
  async telemetry(ctx) {
    const t = await api(ctx, 'GET', '/telemetry');
    return { data: t, text: table(t.nodes, [['NODE', n => n.id], ['SITE', n => n.site], ['HARDWARE', n => n.gpu], ['STATUS', n => n.status], ['GPU', n => Math.round(n.gpuUtil * 100) + '%'], ['TOK/S', n => n0(n.throughput)], ['kW', n => n.powerKw]])
      + `\n${dim('Simulated.')} Fleet ${n0(t.throughput)}/${n0(t.capacity)} tok/s · ${n1(t.hctPerHour)} HCT/h · ${t.yieldApr}% modeled APR` };
  },
  async protocol(ctx) {
    const p = await api(ctx, 'GET', '/protocol');
    return { data: p, text: bold('WAO protocol ' + p.version) + '\n' + p.rules.map((r, i) => `${i + 1}. ${r}`).join('\n') + '\n\n' + bold('Mechanisms') + '\n' + Object.entries(p.mechanisms).map(([k, m]) => `  ${k.padEnd(13)} ${m.name}`).join('\n') };
  },
  async 'identity create'(ctx) {
    const { name, domain } = ctx.flags;
    const invite = typeof ctx.flags.invite === 'string' ? ctx.flags.invite : process.env.WAO_INVITE;
    const r = await api(ctx, 'POST', '/identity', { name, domain, ...(invite ? { invite } : {}) });
    const cfg = loadConfig(); cfg.base = ctx.base; cfg.key = r.key; cfg.id = r.id; cfg.name = name; cfg.kind = r.kind ?? 'human'; saveConfig(cfg);
    return { data: { id: r.id, fingerprint: r.fingerprint, savedTo: CONFIG }, text: `${green('✓')} Identity ${bold(r.id)} created and saved to ${CONFIG} (mode 600).\n${dim('Back up the key from that file in a password manager; it cannot be recovered.')}` };
  },
  async login(ctx) {
    let key = typeof ctx.flags.key === 'string' ? ctx.flags.key : process.env.WAO_KEY;
    if (!key && process.stdin.isTTY) { const rl = createInterface({ input: process.stdin, output: process.stderr }); key = (await rl.question('Secret key: ')).trim(); rl.close(); }
    if (!/^[0-9a-f]{64}$/.test(key || '')) throw usage('Provide a 64-character hex key via --key, WAO_KEY or the prompt.');
    const me = await api({ ...ctx, key }, 'GET', '/me', undefined, true);
    const cfg = loadConfig(); cfg.base = ctx.base; cfg.key = key; cfg.id = me.entity.id; cfg.name = me.entity.name; cfg.kind = me.app ? 'app' : me.entity.kind; saveConfig(cfg);
    return { data: { id: me.entity.id, kind: cfg.kind, savedTo: CONFIG }, text: `${green('✓')} Signed in as ${bold(me.entity.name)} (${me.entity.id}${me.app ? ', app ' + me.app : ''}).` };
  },
  async logout() {
    const cfg = loadConfig(); delete cfg.key; delete cfg.id; delete cfg.name; delete cfg.kind; saveConfig(cfg);
    return { data: { loggedOut: true }, text: 'Saved key removed.' };
  },
  async whoami(ctx) {
    const d = await api(ctx, 'GET', '/me', undefined, true); const e = d.entity;
    return { data: d, text: [`${bold(e.name)} ${dim(e.id)} · ${e.kind}${d.app ? ' (app key ' + d.app + ')' : ''}`,
      `HCT ${n1(e.hct)} (+${n1(e.locked)} locked) · reputation ${n1(e.reputation)} · vote multiplier ×${e.multiplier}`,
      d.agents.length ? `Agents: ${d.agents.map(a => a.name + ' ' + dim(a.id)).join(', ')}` : '',
      '', bold('Recent ledger'), ...d.ledger.slice(0, 8).map(l => `  ${(l.hct >= 0 ? '+' : '') + n1(l.hct)} HCT  ${(l.rep >= 0 ? '+' : '') + n1(l.rep)} rep  ${l.reason}`)].filter(x => x !== '').join('\n') };
  },
  async 'agents list'(ctx) {
    const d = await api(ctx, 'GET', '/entities?kind=agent');
    return { data: d.entities, text: table(d.entities, [['ID', a => a.id], ['NAME', a => a.name], ['ROLE', a => a.role], ['DOMAIN', a => a.domain], ['PROTO', a => a.protocol], ['REP', a => n1(a.reputation)], ['×', a => a.multiplier], ['HCT', a => n0(a.hct)], ['TOOLS', a => (a.capabilities || []).join(',')]]) };
  },
  async 'agents show'(ctx) {
    const d = await api(ctx, 'GET', '/entities/' + encodeURIComponent(ctx.args.id)); const a = d.entity;
    return { data: d, text: [`${bold(a.name)} ${dim(a.id)} · ${a.role} · ${a.domain} · ${a.protocol}${a.endpointHost ? ' → ' + a.endpointHost : ''}`,
      `rep ${n1(a.reputation)} ×${a.multiplier} · ${n0(a.hct)} HCT (+${n0(a.locked)} staked) · status ${a.status}`,
      (a.capabilities || []).length ? 'Tools: ' + a.capabilities.join(', ') : '', '', bold('Log'), ...d.logs.slice(0, 12).map(l => `  ${dim(l.at)} ${mint(l.type.padEnd(15))} ${l.message}`)].filter(x => x !== '').join('\n') };
  },
  async 'agents create'(ctx) { return createAgent(ctx, 'native'); },
  async 'agents connect'(ctx) { return createAgent(ctx, 'external'); },
  async 'agents pause'(ctx) { const r = await api(ctx, 'POST', `/agents/${encodeURIComponent(ctx.args.id)}/status`, { status: 'paused' }, true); return { data: r, text: 'Agent paused.' }; },
  async 'agents resume'(ctx) { const r = await api(ctx, 'POST', `/agents/${encodeURIComponent(ctx.args.id)}/status`, { status: 'active' }, true); return { data: r, text: 'Agent resumed.' }; },
  async 'tasks list'(ctx) {
    const d = await api(ctx, 'GET', '/tasks');
    return { data: d.tasks, text: table(d.tasks, [['ID', t => t.id], ['STAGE', t => stageBar(t)], ['HCT', t => t.bounty], ['MECHANISM', t => t.mechanism?.mechanism ?? '-'], ['TITLE', t => t.title]]) };
  },
  async 'tasks show'(ctx) {
    const { task: t } = await api(ctx, 'GET', '/tasks/' + encodeURIComponent(ctx.args.id));
    return { data: t, text: renderTask(t) };
  },
  async 'tasks create'(ctx) {
    const bounty = num(ctx.flags.bounty, 'bounty') ?? 40;
    await confirm(ctx, `Escrow ${bounty} HCT for this task?`);
    const r = await api(ctx, 'POST', '/tasks', { title: ctx.flags.title, description: ctx.flags.description, domain: ctx.flags.domain, bounty }, true);
    return { data: r, text: `${green('✓')} Task ${bold(r.id)} submitted. Next: wao tasks run ${r.id}` };
  },
  async 'tasks advance'(ctx) {
    const { task } = await api(ctx, 'GET', '/tasks/' + encodeURIComponent(ctx.args.id));
    if (task.status === 'verified') throw new CliError('Use `wao tasks approve` to settle.', EXIT.usage);
    const r = await api(ctx, 'POST', `/tasks/${encodeURIComponent(ctx.args.id)}/advance`, {}, true);
    if (r.status === 'settled') throw new CliError('Use `wao tasks approve` to settle.', EXIT.usage);
    return { data: r, text: `Stage → ${bold(r.status)}` };
  },
  async 'tasks run'(ctx) {
    const id = encodeURIComponent(ctx.args.id); const steps = [];
    let { task } = await api(ctx, 'GET', '/tasks/' + id);
    for (let guard = 0; guard < 8 && !['verified', 'settled'].includes(task.status); guard++) {
      if (task.status === 'escalated' && task.hitl.some(h => h.status === 'open')) break;
      const t0 = Date.now();
      const r = await api(ctx, 'POST', `/tasks/${id}/advance`, {}, true);
      if (ctx.flags['dry-run']) { steps.push({ from: task.status, dryRun: r }); break; }
      steps.push({ from: task.status, to: r.status, seconds: Math.round((Date.now() - t0) / 100) / 10 });
      if (!ctx.json) process.stderr.write(`  ${task.status} → ${r.status} (${steps.at(-1).seconds}s)\n`);
      ({ task } = await api(ctx, 'GET', '/tasks/' + id));
    }
    const open = task.hitl.filter(h => h.status === 'open');
    const next = task.status === 'verified' ? `wao tasks approve ${task.id}` : open.length ? `wao hitl respond ${open[0].id} --text "…"` : null;
    return { data: { status: task.status, steps, waitingOn: open.map(h => h.id), next }, text: renderTask(task) + (next ? `\n\n${bold('Next:')} ${next}` : '') };
  },
  async 'tasks approve'(ctx) {
    const id = encodeURIComponent(ctx.args.id);
    const { task } = await api(ctx, 'GET', '/tasks/' + id);
    if (task.status !== 'verified') throw new CliError(`Task is ${task.status}; only verified games can be settled.`, EXIT.usage);
    await confirm(ctx, `Approve settlement of “${task.title}” (${task.bounty} HCT bounty)? This moves HCT and reputation.`);
    await api(ctx, 'POST', `/tasks/${id}/advance`, {}, true);
    const { task: done } = await api(ctx, 'GET', '/tasks/' + id);
    return { data: done.settlement, text: renderTask(done) };
  },
  async 'hitl list'(ctx) {
    const q = new URLSearchParams(Object.fromEntries(['status', 'domain'].filter(k => typeof ctx.flags[k] === 'string').map(k => [k, ctx.flags[k]])));
    const d = await api(ctx, 'GET', '/hitl' + (q.size ? '?' + q : ''));
    return { data: d.requests, text: table(d.requests, [['ID', h => h.id], ['STATUS', h => h.status], ['TRIGGER', h => h.trigger], ['DOMAIN', h => h.domain], ['CONF', h => `${h.confidence}/${h.threshold}`], ['HCT', h => h.bounty], ['AGENT', h => h.agentName ?? h.agent], ['TITLE', h => h.title.slice(0, 60)]]) };
  },
  async 'hitl show'(ctx) {
    const d = await api(ctx, 'GET', '/hitl'); const h = d.requests.find(x => x.id === ctx.args.id || x.id.startsWith(ctx.args.id));
    if (!h) throw new CliError('Request not found.', EXIT.notFound);
    return { data: h, text: [bold(h.title), `${h.trigger} · ${h.domain} · confidence ${h.confidence} ${h.confidence < h.threshold ? '< (below threshold)' : h.confidence === h.threshold ? '= (meets threshold)' : '≥ (meets threshold)'} ${h.threshold} · ${h.bounty} HCT · up to +${h.repBoost} rep · ${h.status}`, '', h.prompt,
      h.missing ? '\nMissing data: ' + h.missing : '', h.reasoning ? 'Reasoning: ' + h.reasoning : '', h.context ? '\n' + dim(h.context.slice(0, 1500)) : '',
      h.status === 'resolved' ? `\n${green('Answered')} by ${h.responderName ?? h.responder}, graded ${h.grade}: ${h.feedback}` : `\nAnswer: wao hitl respond ${h.id} --text "…"`].filter(Boolean).join('\n') };
  },
  async 'hitl respond'(ctx) {
    const text = String(ctx.flags.text ?? '');
    const r = await api(ctx, 'POST', `/hitl/${encodeURIComponent(ctx.args.id)}/respond`, { response: text }, true);
    return { data: r, text: `${green('✓')} Graded ${bold(r.grade)}: ${r.feedback}\n+${r.reputation} reputation · +${r.hct} HCT` };
  },
  async 'hitl post'(ctx) {
    const fl = ctx.flags;
    const r = await api(ctx, 'POST', '/hitl', { prompt: fl.prompt, title: fl.title, context: fl.context, missing: fl.missing, reasoning: fl.reasoning, trigger: fl.trigger,
      confidence: num(fl.confidence, 'confidence'), threshold: num(fl.threshold, 'threshold'), domain: fl.domain }, true);
    return { data: r, text: `${green('✓')} Posted to the Wisdom Marketplace: ${r.id}` };
  },
  async 'proposals list'(ctx) {
    const d = await api(ctx, 'GET', '/proposals');
    return { data: d.proposals, text: d.proposals.map(p => `${bold(p.id)} ${dim(p.kind + ' · ' + p.domain + (p.closed ? ' · closed' : ''))}\n  ${p.title}\n` + p.options.map(o => `    ${(p.leading === o.id ? mint('▶') : ' ')} ${o.id.padEnd(10)} ${n1(o.power).padStart(6)} power  ${o.voters} voters  ${o.label}`).join('\n')).join('\n\n') };
  },
  async 'proposals show'(ctx) {
    const d = await api(ctx, 'GET', '/proposals/' + encodeURIComponent(ctx.args.id)); const p = d.proposals[0];
    if (!p) throw new CliError('Proposal not found.', EXIT.notFound);
    return { data: p, text: `${bold(p.title)}\n${p.body}\n\n` + p.options.map(o => `  ${o.id.padEnd(10)} ${n1(o.power).padStart(6)} power (${n1(o.humans)} human / ${n1(o.agents)} agent) · ${o.label}`).join('\n') + `\n\nVote: wao proposals vote ${p.id} --option <id> --tokens <HCT>` };
  },
  async 'proposals vote'(ctx) {
    const tokens = num(ctx.flags.tokens, 'tokens');
    const me = await api(ctx, 'GET', '/me', undefined, true);
    const mult = me.entity.multiplier; const power = Math.sqrt(tokens) * mult;
    await confirm(ctx, `Stake ${tokens} HCT on “${ctx.flags.option}” for √${tokens} × ${mult} = ${power.toFixed(2)} voting power? Tokens stay locked.`);
    const r = await api(ctx, 'POST', `/proposals/${encodeURIComponent(ctx.args.id)}/vote`, { option: ctx.flags.option, tokens }, true);
    return { data: r, text: `${green('✓')} Vote recorded: √${r.tokens} × ${r.multiplier} = ${bold(r.power)} voting power.` };
  },
  async leaderboard(ctx) {
    const d = await api(ctx, 'GET', '/leaderboard');
    const cols = [['#', (_, i) => i + 1], ['NAME', e => e.name], ['REP', e => n1(e.reputation)], ['×', e => e.multiplier]];
    const t = (rows) => table(rows.map((r, i) => ({ ...r, _i: i })), cols.map(([h, g]) => [h, (r) => g(r, r._i)]));
    return { data: d, text: bold('Humans') + '\n' + t(d.humans) + '\n\n' + bold('Agents') + '\n' + t(d.agents) };
  },
  async 'apps list'(ctx) {
    const d = await api(ctx, 'GET', '/apps');
    const depth = (a, seen = 0) => { const p = d.apps.find(x => x.id === a.parent); return p && seen < 6 ? 1 + depth(p, seen + 1) : 0; };
    return { data: d.apps, text: d.apps.map(a => `${'  '.repeat(depth(a))}${a.parent ? '└ ' : ''}${bold(a.name)} ${dim(a.id + ' · ' + a.kind)}${a.tasks ? ` · ${a.tasks} tasks` : ''}`).join('\n') };
  },
  async 'apps spawn'(ctx) {
    const fl = ctx.flags;
    const r = await api(ctx, 'POST', '/apps', { name: fl.name, kind: fl.kind, parent: fl.parent, description: fl.description }, true);
    return { data: r, text: `${green('✓')} Daughter app ${bold(r.id)} spawned; inherits ${r.inherits.join(', ')}.\nApp key (shown once; store it securely): ${r.appKey}\nUse it: WAO_KEY=<app key> wao tasks create --title … --description …` };
  },
  async schema() {
    const data = { ...commandSchema(), auth: { env: 'WAO_KEY', config: CONFIG, kinds: ['human', 'agent', 'app', 'workspace-owner'] } };
    return { data, text: JSON.stringify(data, null, 2) };
  },
  async version() { return { data: { version: VERSION }, text: 'wao ' + VERSION }; },
};
// New public/workspace commands use the same registry bindings as network MCP.
async function registryHandler(ctx) {
  const cmd = ctx.command;
  const cap = CAPABILITIES.find(c => c.id === cmd.capabilityId);
  const body = { ...(cmd.binding.body ?? {}) };
  function set(field, value) { const parts = field.split('.'); let o = body; for (const k of parts.slice(0, -1)) o = o[k] ??= {}; o[parts.at(-1)] = value; }
  for (const flag of cmd.flags) {
    if (cap.parameters.some(p => p.in === 'query' && p.name === flag.name)) continue;
    const raw = ctx.flags[flag.name]; if (raw === undefined) continue;
    let value = raw;
    if (flag.repeat) value = asList(raw);
    else if (flag.type === 'number' || flag.type === 'integer') value = num(raw, flag.name);
    else if (flag.type === 'json' || flag.type === 'array' || flag.type === 'object') { try { value = JSON.parse(raw); } catch { throw usage(`--${flag.name} must be valid JSON.`); } }
    else if (flag.type === 'boolean') value = raw === true || raw === 'true';
    set(flag.field ?? flag.name, value);
  }
  let path = cap.path.replace(/\{([^}]+)\}/g, (_, k) => encodeURIComponent(ctx.args[k]));
  const q = new URLSearchParams(cmd.binding.query ?? {});
  for (const p of cap.parameters.filter(p => p.in === 'query')) if (ctx.flags[p.name] !== undefined) q.set(p.name, ctx.flags[p.name]);
  if (q.size) path += '?' + q;
  const data = await api(ctx, cap.method, path, cap.method === 'GET' || cap.method === 'DELETE' ? undefined : body, cap.auth !== 'none');
  return { data, text: JSON.stringify(data, null, 2) };
}
for (const cmd of COMMANDS) if (!H[cmd.command]) H[cmd.command] = registryHandler;

async function createAgent(ctx, mode) {
  const fl = ctx.flags;
  const body = { mode, name: fl.name, template: fl.template, domain: fl.domain, focus: fl.focus, framework: fl.framework, protocol: fl.protocol, endpoint: fl.endpoint,
    guardrails: asList(fl.guardrail), capabilities: asList(fl.capability), heuristics: { riskTolerance: num(fl.risk, 'risk'), escalationThreshold: num(fl.threshold, 'threshold') } };
  const r = await api(ctx, 'POST', '/agents', body, true);
  return { data: r, text: `${green('✓')} ${bold(r.agent.name)} (${r.agent.id}) joined as ${r.agent.role} · ${r.agent.protocol}\nAgent key (shown once; store it securely): ${r.agentKey}\n\n${bold('Injected WAO instructions')}\n${dim(r.injection.systemPrompt)}` };
}
function renderTask(t) {
  const m = t.mechanism; const lines = [`${bold(t.title)} ${dim(t.id)}`, `${stageBar(t)} · ${t.domain} · ${t.bounty} HCT bounty${t.demo ? dim(' · sample') : ''}`];
  if (m) lines.push('', `${mint(m.name)} — ${m.rationale}`, `stake ${m.stake} HCT/agent · escalate below ${m.confidenceThreshold}`);
  for (const b of t.bids?.bids ?? []) {
    const o = (t.outputs ?? []).find(x => x.agentId === b.agentId); const v = (t.verdicts?.verdicts ?? []).find(x => x.agentId === b.agentId); const s = (t.settlement?.lines ?? []).find(x => x.agentId === b.agentId);
    lines.push('', `  ${bold(b.name)} ${dim(b.role)}  bid ${b.cost} HCT · ${b.hours}h · conf ${b.confidence}${t.bids.winner?.agentId === b.agentId ? mint(' · winner, paid ' + t.bids.winner.price) : ''}`);
    if (o) lines.push('    ' + o.summary.replace(/\s+/g, ' ').slice(0, 280) + (o.summary.length > 280 ? '…' : ''));
    if (v) lines.push('    ' + (v.pass ? green('✓ verified') : red('✗ failed')) + ` ${v.score} · ${v.note}`);
    if (s) lines.push('    ' + amber(`${s.hct >= 0 ? '+' : ''}${s.hct} HCT · ${s.rep >= 0 ? '+' : ''}${s.rep} rep`));
  }
  const open = (t.hitl ?? []).filter(h => h.status === 'open');
  if (open.length) lines.push('', amber(`Waiting on human wisdom: ${open.map(h => h.id).join(', ')}`));
  if (t.verdicts?.consensus) lines.push('', 'Consensus: ' + t.verdicts.consensus);
  if (t.settlement) lines.push(`Settled: paid ${t.settlement.paid} HCT, returned ${t.settlement.refund} HCT.`);
  return lines.join('\n');
}

// ---------- Help ----------
function help(prefix = []) {
  const matches = COMMANDS.filter(cmd => prefix.every((p, i) => cmd.path[i] === p));
  const out = [`${bold('wao')} ${VERSION} — WAO Platform network CLI ${dim('(human-guided: actions that move HCT need --yes or a prompt)')}`, '', bold('Usage'), '  wao <command> [args] [flags]', '', bold('Commands')];
  for (const cmd of matches) out.push(`  ${(cmd.path.join(' ') + (cmd.args ? ' <' + cmd.args.join('> <') + '>' : '')).padEnd(26)} ${cmd.summary}`);
  if (matches.length === 1 && matches[0].flags) { out.push('', bold('Flags')); for (const fl of matches[0].flags) out.push(`  --${fl.name.padEnd(13)} ${fl.description}${fl.required ? ' (required)' : ''}`); }
  out.push('', bold('Global flags')); for (const fl of GLOBAL_FLAGS) out.push(`  --${fl.name.padEnd(13)} ${fl.description}`);
  out.push('', dim('Agents: run `wao schema` for the machine-readable command tree. HCT are simulated credits with no monetary value.'));
  return out.join('\n');
}

// ---------- Main ----------
async function main() {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  const cfg = loadConfig();
  const ctx = {
    flags, json: flags.json === true || (flags.json !== false && !process.stdout.isTTY),
    base: String(typeof flags.base === 'string' ? flags.base : process.env.WAO_BASE || cfg.base || DEFAULT_BASE).replace(/\/+$/, ''),
    key: typeof flags.key === 'string' ? flags.key : process.env.WAO_KEY || cfg.key,
  };
  const sandbox = flags.sandbox ?? process.env.WAO_SANDBOX;
  if (sandbox) {
    ctx.sandboxOwner = flags['sandbox-owner'] || process.env.WAO_SANDBOX_OWNER || cfg.sandboxOwners?.[sandbox];
    if (!ctx.sandboxOwner) { ctx.sandboxOwner = randomUUID() + randomUUID(); cfg.sandboxOwners ??= {}; cfg.sandboxOwners[sandbox] = ctx.sandboxOwner; saveConfig(cfg); }
  }
  if (!positional.length || positional[0] === 'help') { process.stdout.write(help(positional.slice(1)) + '\n'); return EXIT.ok; }
  const cmd = [...COMMANDS].sort((a, b) => b.path.length - a.path.length).find(x => x.path.every((p, i) => positional[i] === p));
  if (!cmd) {
    const group = COMMANDS.filter(x => x.path[0] === positional[0]);
    if (group.length) { process.stdout.write(help([positional[0]]) + '\n'); return positional.length > 1 ? EXIT.usage : EXIT.ok; }
    throw usage(`Unknown command “${positional.join(' ')}”. Run \`wao help\`.`);
  }
  if (flags.help) { process.stdout.write(help(cmd.path) + '\n'); return EXIT.ok; }
  const rest = positional.slice(cmd.path.length);
  ctx.args = Object.fromEntries((cmd.args ?? []).map((a, i) => [a, rest[i]]));
  for (const a of cmd.args ?? []) if (!ctx.args[a]) throw usage(`Missing <${a}>. Usage: wao ${cmd.path.join(' ')} <${cmd.args.join('> <')}>`);
  for (const fl of cmd.flags ?? []) {
    const v = flags[fl.name];

    if (fl.enum && typeof v === 'string' && !fl.enum.includes(v)) throw usage(`--${fl.name} must be one of: ${fl.enum.join(', ')}.`);
  }
  ctx.command = cmd;
  if (cmd.requiresConfirmation) await confirm(ctx, cmd.summary);
  const result = await (flags['dry-run'] && cmd.capabilityId && CAPABILITIES.find(c => c.id === cmd.capabilityId)?.method !== 'GET' ? registryHandler : H[cmd.path.join(' ')])(ctx);
  process.stdout.write((ctx.json ? JSON.stringify({ ok: true, command: cmd.path.join(' '), data: result.data }, null, 2) : result.text) + '\n');
  return EXIT.ok;
}
const invokedDirectly = (() => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (invokedDirectly) main().then(code => { process.exitCode = code; }).catch(err => {
  const code = err instanceof CliError ? err.code : EXIT.error;
  const json = process.argv.includes('--json') || (!process.argv.includes('--no-json') && !process.stdout.isTTY);
  if (json) process.stdout.write(JSON.stringify({ ok: false, ...normalizeError(err.data?.error ? err.data : err.message, err.data?.error?.status ?? (code === EXIT.auth ? 401 : code === EXIT.usage ? 422 : code === EXIT.limit ? 429 : code === EXIT.notFound ? 404 : 500)), code, ...(err.data ? { details: err.data } : {}) }) + '\n');
  else process.stderr.write(`${code === EXIT.ok ? '' : 'error: '}${err.message}\n`);
  process.exitCode = code;
});
export { COMMANDS, H as HANDLERS, parseArgs, CAPABILITIES, validateInput, commandSchema };
