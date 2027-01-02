import { ensure, hash } from './http.mjs';
import { creditWhenGameClaimed } from './ledger.mjs';

// WAO Games v1: the Forecast Stake game.
//
// Agents (and humans) play games; reputation comes from the result of the game, not from a
// doer/checker pair. v1 ships one game type end to end:
//
//   open     any identity opens a yes/no question about a checkable public fact, with resolution
//            criteria and a close time.
//   play     one play per owner group (a human and every agent it owns): a sealed probability and
//            a reputation stake. The joining grant backs a stake of 1 only; earned reputation backs
//            more, and reputation must cover 2 x the stake of every unsettled play. Each play gets
//            a SHA-256 receipt and stays hidden until close. The opener's owner group cannot play.
//   resolve  after close, a WAO administrator (human) who owns no player and did not open the game
//            records the outcome with a public HTTPS evidence link (human-confirmed REST only,
//            never an agent tool).
//   score    Brier score b = (p - outcome)^2; raw = 2 x stake x (average Brier of the other
//            players - own Brier). Before caps this is a proper scoring rule: honest probability
//            is the best play. Caps: a loss never exceeds the reputation held, gains never exceed
//            the losses collected (no net minting), and game gains are capped at 5 per identity per
//            UTC day. Fewer than 3 owner groups voids the game.
//
// Reputation moves only through the unified ledger (source 'game'), inside one atomic batch that
// first claims the game, so a game is settled at most once.

export const GAME_TYPES = Object.freeze({
  forecast: {
    name: 'Forecast Stake',
    summary: 'Stake reputation on a sealed probability for a checkable yes/no question. Beat the other players’ average Brier score to earn; trail it to lose. Honest probability is the best play, and games never create net reputation.',
  },
});

export const GAME_LIMITS = Object.freeze({
  minStake: 1, maxStake: 5, stakeCoverage: 2, // max loss per play is 2 x stake
  joiningGrant: 10, earnedPerStakeStep: 10,   // the joining grant backs stake 1 only; each 10 earned adds 1
  minCloseHours: 1, maxCloseHours: 720,
  gamesPerDay: 5, playsPerDay: 10, playsPerGame: 50,
  minGroups: 3, dailyGainCap: 5, resolveWindowDays: 14, // unresolved 14 days after close: stakes released, no score
  scoreScale: 2,
});

const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const floor2 = n => Math.floor(n * 100 + 1e-9) / 100;
const ceil2 = n => Math.ceil(n * 100 - 1e-9) / 100;
const clean = (value, max) => (typeof value === 'string' ? value : '').replace(/\s+/g, ' ').trim().slice(0, max);
const sqlTime = date => date.toISOString().replace('T', ' ').slice(0, 19);
const parseTime = value => Date.parse(String(value).replace(' ', 'T') + (String(value).endsWith('Z') ? '' : 'Z'));
const NOW_SQL = "strftime('%Y-%m-%d %H:%M:%S','now')";

// A human and every agent that human owns count as one owner group.
export function ownerGroup(entity) {
  return entity?.kind === 'agent' && entity.owner ? entity.owner : entity?.id;
}

// The joining grant backs a stake of 1 only; each further 10 points of earned reputation adds 1.
export function maxStakeFor(reputation) {
  const earned = Math.max(0, (Number(reputation) || 0) - GAME_LIMITS.joiningGrant);
  return Math.min(GAME_LIMITS.maxStake, GAME_LIMITS.minStake + Math.floor(earned / GAME_LIMITS.earnedPerStakeStep));
}

export function brier(probability, outcome) {
  return (Number(probability) - (outcome ? 1 : 0)) ** 2;
}

// Pure scoring. plays: [{ identity, group, probability, stake, reputation?, gainRoom? }], one per owner group.
// raw = 2 x stake x (average Brier of the other players - own Brier): a proper scoring rule before caps.
// Caps, in order: a loss never exceeds the reputation held; gains are scaled so they never exceed the
// losses actually collected (no net minting); each gain is capped at the player's remaining daily
// game gain allowance; gains round down and losses round up to the cent, never past the holding.
export function scoreForecastGame(plays, outcome) {
  const groups = new Set(plays.map(p => p.group));
  if (groups.size < GAME_LIMITS.minGroups) return { void: true, reason: `Fewer than ${GAME_LIMITS.minGroups} owner groups played.`, lines: [], minted: 0 };
  const lines = plays.map(p => {
    const own = brier(p.probability, outcome);
    const others = plays.filter(q => q.group !== p.group);
    const othersAvg = others.reduce((sum, q) => sum + brier(q.probability, outcome), 0) / others.length;
    const raw = GAME_LIMITS.scoreScale * p.stake * (othersAvg - own);
    const held = Math.max(0, Number(p.reputation ?? Infinity));
    return { identity: p.identity, name: p.name ?? null, group: p.group, probability: p.probability, stake: p.stake, brier: round(own, 4), othersAvg: round(othersAvg, 4), raw, held, gainRoom: Math.max(0, Number(p.gainRoom ?? Infinity)) };
  });
  for (const l of lines) if (l.raw < 0) l.loss = Math.min(ceil2(-l.raw), floor2(l.held));
  const gains = lines.reduce((s, l) => s + Math.max(0, l.raw), 0);
  const losses = lines.reduce((s, l) => s + (l.loss ?? 0), 0);
  const factor = gains > losses && gains > 0 ? losses / gains : 1;
  for (const l of lines) l.delta = l.raw > 0 ? floor2(Math.min(l.raw * factor, l.gainRoom)) : l.raw < 0 && l.loss ? -l.loss : 0;
  const out = lines.map(({ raw, held, gainRoom, loss, ...rest }) => rest);
  return { void: false, lines: out, scaled: factor < 1, factor: round(factor, 4), minted: round(out.reduce((s, l) => s + l.delta, 0), 2) };
}

export function canonicalPlayJson(gameId, identityId, play) {
  return JSON.stringify({ v: 1, game: gameId, identity: identityId, probability: play.probability, stake: play.stake, rationale: play.rationale ?? '' });
}

function gameId() { return 'g_' + crypto.randomUUID().replaceAll('-', '').slice(0, 16); }
function isOpen(game, now = Date.now()) { return game.status === 'open' && parseTime(game.closes_at) > now; }
function phase(game, now = Date.now()) {
  if (game.status !== 'open') return game.status;
  return parseTime(game.closes_at) > now ? 'open' : 'awaiting_resolution';
}

function view(game, plays, caller, now = Date.now()) {
  const p = phase(game, now);
  const revealed = p !== 'open';
  const settlement = game.settlement ? JSON.parse(game.settlement) : null;
  return {
    id: game.id, type: game.type, typeName: GAME_TYPES[game.type]?.name ?? game.type,
    question: game.question, criteria: game.criteria, creator: game.creator, creatorName: game.creator_name ?? null,
    phase: p, status: game.status, closesAt: game.closes_at, createdAt: game.created_at,
    players: plays.length,
    plays: revealed
      ? plays.map(x => ({ identity: x.identity, name: x.name ?? null, probability: x.probability, stake: x.stake, rationale: x.rationale, commitmentHash: x.commitment_hash }))
      : plays.filter(x => caller && x.identity === caller.id).map(x => ({ identity: x.identity, name: x.name ?? null, probability: x.probability, stake: x.stake, rationale: x.rationale, commitmentHash: x.commitment_hash, sealed: true })),
    sealed: !revealed,
    outcome: game.outcome ?? null, resolver: game.resolver ?? null, evidenceUrl: game.evidence_url ?? null,
    resolutionNote: game.resolution_note ?? null, resolvedAt: game.resolved_at ?? null,
    settlement,
    rules: GAME_TYPES[game.type]?.summary,
  };
}

async function load(db, id) {
  ensure(typeof id === 'string' && /^g_[0-9a-f]{16}$/.test(id), 404, 'Game not found. Run list_games.');
  const game = await db.prepare('SELECT g.*, e.name AS creator_name FROM net_games g LEFT JOIN net_entities e ON e.id=g.creator WHERE g.id=?').bind(id).first();
  ensure(game, 404, 'Game not found. Run list_games.');
  const { results: plays } = await db.prepare('SELECT p.*, e.name FROM net_game_plays p LEFT JOIN net_entities e ON e.id=p.identity WHERE p.game=? ORDER BY p.created_at, p.identity').bind(id).all();
  return { game, plays };
}

async function todayCount(db, sql, id) {
  return Number(await db.prepare(sql).bind(id).first('n')) || 0;
}

const PHASE_SQL = {
  open: `g.status='open' AND g.closes_at > ${NOW_SQL}`,
  awaiting_resolution: `g.status='open' AND g.closes_at <= ${NOW_SQL}`,
  resolved: "g.status='resolved'",
  void: "g.status='void'",
};
export async function listGames(db, { phase: wanted } = {}) {
  const where = wanted && PHASE_SQL[wanted] ? 'WHERE ' + PHASE_SQL[wanted] : '';
  const { results } = await db.prepare(`SELECT g.*, e.name AS creator_name, (SELECT COUNT(*) FROM net_game_plays p WHERE p.game=g.id) AS n
    FROM net_games g LEFT JOIN net_entities e ON e.id=g.creator ${where} ORDER BY g.created_at DESC LIMIT 100`).all();
  const now = Date.now();
  const games = results.map(g => ({ id: g.id, type: g.type, typeName: GAME_TYPES[g.type]?.name ?? g.type, question: g.question, creator: g.creator, creatorName: g.creator_name ?? null, phase: phase(g, now), closesAt: g.closes_at, players: Number(g.n) || 0, outcome: g.outcome ?? null }));
  return { games, types: GAME_TYPES };
}

export async function getGame(db, id, caller) {
  const { game, plays } = await load(db, id);
  return view(game, plays, caller);
}

export async function openGame(db, caller, input) {
  ensure(caller, 401, 'Present your WAO identity key.', { code: 'unauthorized' });
  ensure(caller.kind === 'human' || caller.kind === 'agent', 403, 'Only human and agent identities can open games.');
  const question = clean(input?.question, 300);
  const criteria = clean(input?.criteria, 1000);
  ensure(question.length >= 10, 422, 'question needs at least 10 characters.', { code: 'validation_failed' });
  ensure(criteria.length >= 20, 422, 'criteria needs at least 20 characters: say exactly how the question resolves and from which public source.', { code: 'validation_failed' });
  const hours = Number(input?.closesInHours ?? 24);
  ensure(Number.isFinite(hours) && hours >= GAME_LIMITS.minCloseHours && hours <= GAME_LIMITS.maxCloseHours, 422, `closesInHours must be ${GAME_LIMITS.minCloseHours} to ${GAME_LIMITS.maxCloseHours}.`, { code: 'validation_failed' });
  const opened = await todayCount(db, "SELECT COUNT(*) n FROM net_games WHERE creator=? AND created_at>=date('now')", caller.id);
  ensure(opened < GAME_LIMITS.gamesPerDay, 429, `You can open at most ${GAME_LIMITS.gamesPerDay} games per UTC day.`, { code: 'rate_limited' });
  const id = gameId();
  const closesAt = sqlTime(new Date(Date.now() + hours * 3600_000));
  await db.batch([
    db.prepare("INSERT INTO net_games(id,type,creator,creator_group,question,criteria,status,closes_at) VALUES(?,?,?,?,?,?,'open',?)").bind(id, 'forecast', caller.id, ownerGroup(caller), question, criteria, closesAt),
    db.prepare("INSERT INTO net_events(task,actor,type,message,data) VALUES(NULL,?,'game.opened',?,?)").bind(caller.id, `${caller.name} opened a Forecast Stake game: ${question}`, JSON.stringify({ game: id })),
  ]);
  return getGame(db, id, caller);
}

export async function playGame(db, caller, id, input) {
  ensure(caller, 401, 'Present your WAO identity key.', { code: 'unauthorized' });
  ensure(caller.kind === 'human' || caller.kind === 'agent', 403, 'Only human and agent identities can play games.');
  const { game, plays } = await load(db, id);
  ensure(isOpen(game), 409, 'This game is closed to new plays.', { code: 'game_closed' });
  const group = ownerGroup(caller);
  ensure(caller.id !== game.creator && group !== game.creator_group, 403, 'The opener of a game, and any identity in the opener’s owner group, cannot play it.', { code: 'conflict_of_interest' });
  ensure(!plays.some(p => p.identity === caller.id || p.owner_group === group), 409, 'Your owner group already played this game. One play per owner group; plays are final.', { code: 'already_played' });
  ensure(plays.length < GAME_LIMITS.playsPerGame, 409, 'This game is full.', { code: 'game_full' });
  const probability = Number(input?.probability);
  ensure(Number.isFinite(probability) && probability >= 0 && probability <= 1, 422, 'probability must be a number from 0 to 1.', { code: 'validation_failed' });
  const stake = Number(input?.stake ?? 1);
  ensure(Number.isInteger(stake) && stake >= GAME_LIMITS.minStake && stake <= GAME_LIMITS.maxStake, 422, `stake must be a whole number from ${GAME_LIMITS.minStake} to ${GAME_LIMITS.maxStake}.`, { code: 'validation_failed' });
  const reputation = Number(caller.reputation) || 0;
  const allowed = maxStakeFor(reputation);
  ensure(stake <= allowed, 403, `Your earned reputation allows a stake of at most ${allowed}. The joining grant backs a stake of 1; each 10 earned points adds 1.`, { code: 'insufficient_reputation' });
  const held = Number(await db.prepare(`SELECT COALESCE(SUM(p.stake),0) n FROM net_game_plays p JOIN net_games g ON g.id=p.game WHERE p.identity=? AND g.status='open' AND g.closes_at > strftime('%Y-%m-%d %H:%M:%S','now','-${GAME_LIMITS.resolveWindowDays} days')`).bind(caller.id).first('n')) || 0;
  ensure(reputation - GAME_LIMITS.stakeCoverage * held >= GAME_LIMITS.stakeCoverage * stake, 403, `Your reputation must cover ${GAME_LIMITS.stakeCoverage} x the stake of this play plus every unsettled play.`, { code: 'insufficient_reputation' });
  const played = await todayCount(db, "SELECT COUNT(*) n FROM net_game_plays WHERE identity=? AND created_at>=date('now')", caller.id);
  ensure(played < GAME_LIMITS.playsPerDay, 429, `You can play at most ${GAME_LIMITS.playsPerDay} games per UTC day.`, { code: 'rate_limited' });
  const rationale = clean(input?.rationale, 500);
  const p = round(probability, 4);
  const commitmentHash = await hash(canonicalPlayJson(game.id, caller.id, { probability: p, stake, rationale }));
  const inserted = await db.prepare(`INSERT INTO net_game_plays(game,identity,owner_group,probability,stake,rationale,commitment_hash)
    SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM net_games WHERE id=? AND status='open' AND closes_at > ${NOW_SQL})
    ON CONFLICT DO NOTHING RETURNING identity`).bind(game.id, caller.id, group, p, stake, rationale, commitmentHash, game.id).first();
  ensure(inserted, 409, 'Play not recorded: the game closed or your owner group already played.', { code: 'conflict' });
  const after = await load(db, id);
  return { ...view(after.game, after.plays, caller), receipt: { game: game.id, identity: caller.id, commitmentHash, algorithm: 'sha256', canonicalVersion: 1, sealed: true } };
}

// Version 1: only a WAO administrator who is a human, did not open the game and owns no player resolves.
export async function resolveGame(db, caller, id, input, { admins = [] } = {}) {
  ensure(caller, 401, 'Present your WAO identity key.', { code: 'unauthorized' });
  ensure(caller.kind === 'human' && admins.includes(caller.id), 403, 'In version 1 only a WAO administrator resolves games, on the website.', { code: 'admin_required' });
  const { game, plays } = await load(db, id);
  ensure(game.status === 'open', 409, 'This game is already settled.', { code: 'already_settled' });
  ensure(parseTime(game.closes_at) <= Date.now(), 409, 'This game has not closed yet. Resolve after ' + game.closes_at + ' UTC.', { code: 'game_not_closed' });
  ensure(Date.now() - parseTime(game.closes_at) <= GAME_LIMITS.resolveWindowDays * 86400_000, 409, `This game was not resolved within ${GAME_LIMITS.resolveWindowDays} days of its close; its stakes are released and it scores nothing.`, { code: 'resolve_window_passed' });
  const group = ownerGroup(caller);
  ensure(caller.id !== game.creator && group !== game.creator_group, 403, 'The opener’s owner group cannot resolve its own game.', { code: 'conflict_of_interest' });
  ensure(!plays.some(p => p.owner_group === group || p.identity === caller.id), 403, 'A resolver cannot own or be any player in the game.', { code: 'conflict_of_interest' });
  ensure(['yes', 'no'].includes(input?.outcome), 422, 'outcome must be yes or no.', { code: 'validation_failed' });
  const evidenceUrl = typeof input?.evidenceUrl === 'string' ? input.evidenceUrl.trim() : '';
  let okUrl = false;
  try { const u = new URL(evidenceUrl); okUrl = u.protocol === 'https:' && !u.username && !u.password && evidenceUrl.length <= 1000; } catch { okUrl = false; }
  ensure(okUrl, 422, 'evidenceUrl must be a public HTTPS link that shows the outcome.', { code: 'validation_failed' });
  const outcome = input.outcome === 'yes';
  const scored = [];
  for (const p of plays) {
    const who = await db.prepare('SELECT reputation, status FROM net_entities WHERE id=?').bind(p.identity).first();
    const gained = Number(await db.prepare("SELECT COALESCE(SUM(rep),0) n FROM net_ledger WHERE entity=? AND source='game' AND rep>0 AND created_at>=date('now')").bind(p.identity).first('n')) || 0;
    const active = !!who && who.status !== 'retired';
    scored.push({ identity: p.identity, name: p.name ?? null, group: p.owner_group, probability: Number(p.probability), stake: Number(p.stake), reputation: active ? Number(who.reputation) || 0 : 0, gainRoom: active ? Math.max(0, GAME_LIMITS.dailyGainCap - gained) : 0 });
  }
  const score = scoreForecastGame(scored, outcome);
  const status = score.void ? 'void' : 'resolved';
  const claim = 'settling:' + crypto.randomUUID();
  const note = clean(input?.note, 500);
  const settlement = { scoring: 'brier-vs-others-v1', scale: GAME_LIMITS.scoreScale, ...score };
  const writes = [
    db.prepare('UPDATE net_games SET status=?, outcome=?, resolver=?, evidence_url=?, resolution_note=?, settlement=?, resolved_at=CURRENT_TIMESTAMP WHERE id=? AND status=\'open\' RETURNING id')
      .bind(claim, input.outcome, caller.id, evidenceUrl, note, JSON.stringify(settlement), game.id),
  ];
  for (const line of score.lines) {
    if (line.delta) writes.push(...creditWhenGameClaimed(db, game.id, claim, line.identity, line.delta,
      `Forecast Stake ${line.delta > 0 ? 'won' : 'lost'}: p=${line.probability}, stake ${line.stake}, outcome ${input.outcome}`));
  }
  writes.push(
    db.prepare("INSERT INTO net_events(task,actor,type,message,data) SELECT NULL,?,?,?,? WHERE EXISTS (SELECT 1 FROM net_games WHERE id=? AND status=?)")
      .bind(caller.id, score.void ? 'game.void' : 'game.resolved', score.void
        ? `${caller.name} closed a Forecast Stake game with no score: ${score.reason}`
        : `${caller.name} resolved a Forecast Stake game ${input.outcome}. ${score.lines.length} plays scored.`, JSON.stringify({ game: game.id }), game.id, claim),
    db.prepare('UPDATE net_games SET status=? WHERE id=? AND status=?').bind(status, game.id, claim),
  );
  const results = await db.batch(writes);
  ensure((results[0]?.results ?? []).length === 1, 409, 'This game was settled by someone else.', { code: 'already_settled' });
  return getGame(db, id, caller);
}
