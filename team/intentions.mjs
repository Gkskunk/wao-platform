import { ensure, hash } from './http.mjs';
import { clip } from './workspaces.mjs';

// Game of Intentions PR 2: sealed declarations, verifiable SHA-256 commitment receipts,
// and deterministic explainable matching (v1, no LLM dependency).
// Offering x Seeking is weighted highest (1.0); shared Seeking is common interest (0.6).

export const INTENTION_MATCH_WEIGHTS = Object.freeze({
  host_offers_guest_seeks: 1.0,
  guest_offers_host_seeks: 1.0,
  shared_seeking: 0.6,
  tags: 0.6,
  keywords: 0.4,
  baseScale: 95,
  mutualStakeBonus: 5,
  singleStakeBonus: 2,
});

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by',
  'can', 'could', 'did', 'do', 'does', 'for', 'from', 'had', 'has', 'have',
  'how', 'if', 'in', 'into', 'is', 'it', 'its', 'just', 'may', 'me', 'might',
  'more', 'most', 'must', 'my', 'no', 'not', 'of', 'on', 'onto', 'or', 'our',
  'out', 'over', 'should', 'so', 'some', 'than', 'that', 'the', 'their', 'them',
  'then', 'there', 'these', 'they', 'this', 'those', 'to', 'under', 'up', 'us',
  'very', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'who', 'why',
  'will', 'with', 'would', 'you', 'your', 'about', 'all', 'any', 'also',
]);

const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

// Canonical tag form for exact tag comparison (e.g. "Cloudflare D1" and "cloudflare_d1" -> "cloudflare-d1").
export function normalizeTag(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .trim()
    .replace(/[\s_/.]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
}

// Conservative English plural folding for keyword matching so "agents" -> "agent" and
// "schemas" -> "schema" without mangling words ending in ss/us/is.
function foldToken(word) {
  if (word.length >= 5 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length >= 4 && word.endsWith('s') && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

export function extractKeywords(text, tags = []) {
  const source = [String(text ?? ''), ...(Array.isArray(tags) ? tags : [])].join(' ');
  const tokens = source.toLowerCase().split(/[^a-z0-9]+/);
  const out = new Set();
  for (const raw of tokens) {
    if (raw.length < 2 || STOPWORDS.has(raw)) continue;
    const folded = foldToken(raw);
    if (folded.length < 2 || STOPWORDS.has(folded)) continue;
    out.add(folded);
  }
  return out;
}

function normalizeItems(rawItems, prefix) {
  const list = Array.isArray(rawItems) ? rawItems : [];
  const label = prefix === 's' ? 'seeking' : 'offering';
  ensure(list.length <= 8, 400, `Declare at most 8 ${label} items.`);
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i] ?? {};
    const text = clip(item.text, 300);
    ensure(text.length >= 3, 400, `Each ${label} item needs at least 3 characters of text.`);
    const seenTags = new Set();
    const tags = [];
    for (const rawTag of Array.isArray(item.tags) ? item.tags : []) {
      const normalized = normalizeTag(rawTag);
      if (normalized && !seenTags.has(normalized)) {
        seenTags.add(normalized);
        tags.push(normalized);
      }
      if (tags.length >= 8) break;
    }
    const stake = clip(item.stake, 200) || null;
    out.push({ id: `${prefix}${i + 1}`, text, tags, stake });
  }
  return out;
}

export function normalizeDeclaration(input) {
  const seeking = normalizeItems(input?.seeking, 's');
  const offering = normalizeItems(input?.offering, 'o');
  const stakes = clip(input?.stakes, 500) || null;
  ensure(seeking.length + offering.length >= 1, 400, 'Declare at least one seeking or offering item.');
  return { seeking, offering, stakes };
}

// Canonical v1 JSON preimage bound to game id and player identity.
// Either player can recompute SHA-256 of this exact string after reveal to verify a commitment receipt.
export function canonicalDeclarationJson(gameId, identityId, declaration) {
  const mapItems = items => (Array.isArray(items) ? items : []).map(({ id, text, tags, stake }) => ({
    id,
    text,
    tags: Array.isArray(tags) ? tags : [],
    stake: stake ?? null,
  }));
  return JSON.stringify({
    v: 1,
    game: gameId,
    identity: identityId,
    seeking: mapItems(declaration?.seeking),
    offering: mapItems(declaration?.offering),
    stakes: declaration?.stakes ?? null,
  });
}

export async function computeCommitmentHash(gameId, identityId, declaration) {
  return await hash(canonicalDeclarationJson(gameId, identityId, declaration));
}

export async function verifyCommitment(gameId, identityId, declaration, commitmentHash) {
  if (typeof commitmentHash !== 'string' || !/^[0-9a-f]{64}$/.test(commitmentHash)) return false;
  return (await computeCommitmentHash(gameId, identityId, declaration)) === commitmentHash;
}

function diceSimilarity(setA, setB) {
  if (!setA.size || !setB.size) return { score: 0, matched: [] };
  const matched = [];
  for (const token of setA) if (setB.has(token)) matched.push(token);
  matched.sort();
  return { score: (2 * matched.length) / (setA.size + setB.size), matched };
}

function explainMatch(matchType, hostName, guestName, matchedTags, matchedKeywords, stakeState) {
  const relation = matchType === 'host_offers_guest_seeks'
    ? `${hostName} offers what ${guestName} seeks`
    : matchType === 'guest_offers_host_seeks'
      ? `${guestName} offers what ${hostName} seeks`
      : `${hostName} and ${guestName} share a seeking interest`;
  const evidence = [];
  if (matchedTags.length) evidence.push(`tags [${matchedTags.join(', ')}]`);
  if (matchedKeywords.length) evidence.push(`keywords [${matchedKeywords.join(', ')}]`);
  const stakeNote = stakeState === 'both'
    ? 'both sides stated stakes'
    : stakeState === 'one'
      ? 'one side stated a stake'
      : 'no stakes stated yet';
  const weightLabel = matchType === 'shared_seeking' ? 'shared-seeking weight 0.6' : 'offering×seeking weight 1.0';
  return `${relation} on ${evidence.join(' and ')} (${weightLabel}; ${stakeNote}).`;
}

function scorePair({ matchType, hostItem, hostBucket, guestItem, guestBucket, hostDecl, guestDecl, hostName, guestName }) {
  const hostTags = new Set((hostItem.tags ?? []).map(normalizeTag).filter(Boolean));
  const guestTags = new Set((guestItem.tags ?? []).map(normalizeTag).filter(Boolean));
  const hostKw = extractKeywords(hostItem.text, hostItem.tags);
  const guestKw = extractKeywords(guestItem.text, guestItem.tags);

  const tagResult = diceSimilarity(hostTags, guestTags);
  const kwResult = diceSimilarity(hostKw, guestKw);
  if (!tagResult.matched.length && !kwResult.matched.length) return null;

  const bothTagged = hostTags.size > 0 && guestTags.size > 0;
  const tagWeight = bothTagged ? INTENTION_MATCH_WEIGHTS.tags : 0;
  const keywordWeight = bothTagged ? INTENTION_MATCH_WEIGHTS.keywords : 1.0;
  const combinedSimilarity = tagWeight * tagResult.score + keywordWeight * kwResult.score;
  const typeWeight = INTENTION_MATCH_WEIGHTS[matchType];

  const hostHasStake = Boolean(hostItem.stake || hostDecl?.stakes);
  const guestHasStake = Boolean(guestItem.stake || guestDecl?.stakes);
  const stakeState = hostHasStake && guestHasStake ? 'both' : (hostHasStake || guestHasStake) ? 'one' : 'none';
  const stakeBonusRaw = stakeState === 'both'
    ? INTENTION_MATCH_WEIGHTS.mutualStakeBonus
    : stakeState === 'one'
      ? INTENTION_MATCH_WEIGHTS.singleStakeBonus
      : 0;
  const stakeBonus = round(typeWeight * stakeBonusRaw, 2);
  const score = round(INTENTION_MATCH_WEIGHTS.baseScale * typeWeight * combinedSimilarity + stakeBonus, 2);

  const pairId = matchType === 'guest_offers_host_seeks'
    ? `guest:${guestItem.id}<->host:${hostItem.id}`
    : `host:${hostItem.id}<->guest:${guestItem.id}`;

  return {
    pairId,
    matchType,
    score,
    hostItem: { id: hostItem.id, bucket: hostBucket, text: hostItem.text, tags: hostItem.tags ?? [], stake: hostItem.stake ?? null },
    guestItem: { id: guestItem.id, bucket: guestBucket, text: guestItem.text, tags: guestItem.tags ?? [], stake: guestItem.stake ?? null },
    breakdown: {
      matchType,
      typeWeight,
      tagWeight,
      keywordWeight,
      tagScore: round(tagResult.score, 4),
      keywordScore: round(kwResult.score, 4),
      combinedSimilarity: round(combinedSimilarity, 4),
      stakeState,
      stakeBonus,
      matchedTags: tagResult.matched,
      matchedKeywords: kwResult.matched,
    },
    explanation: explainMatch(matchType, hostName, guestName, tagResult.matched, kwResult.matched, stakeState),
  };
}

export function matchDeclarations(hostDecl, guestDecl, { hostName = 'Host', guestName = 'Guest' } = {}) {
  const hostSeeking = Array.isArray(hostDecl?.seeking) ? hostDecl.seeking : [];
  const hostOffering = Array.isArray(hostDecl?.offering) ? hostDecl.offering : [];
  const guestSeeking = Array.isArray(guestDecl?.seeking) ? guestDecl.seeking : [];
  const guestOffering = Array.isArray(guestDecl?.offering) ? guestDecl.offering : [];

  const matches = [];
  for (const h of hostOffering) {
    for (const g of guestSeeking) {
      const m = scorePair({ matchType: 'host_offers_guest_seeks', hostItem: h, hostBucket: 'offering', guestItem: g, guestBucket: 'seeking', hostDecl, guestDecl, hostName, guestName });
      if (m) matches.push(m);
    }
  }
  for (const g of guestOffering) {
    for (const h of hostSeeking) {
      const m = scorePair({ matchType: 'guest_offers_host_seeks', hostItem: h, hostBucket: 'seeking', guestItem: g, guestBucket: 'offering', hostDecl, guestDecl, hostName, guestName });
      if (m) matches.push(m);
    }
  }
  for (const h of hostSeeking) {
    for (const g of guestSeeking) {
      const m = scorePair({ matchType: 'shared_seeking', hostItem: h, hostBucket: 'seeking', guestItem: g, guestBucket: 'seeking', hostDecl, guestDecl, hostName, guestName });
      if (m) matches.push(m);
    }
  }

  matches.sort((a, b) =>
    b.score - a.score
    || b.breakdown.typeWeight - a.breakdown.typeWeight
    || b.breakdown.matchedTags.length - a.breakdown.matchedTags.length
    || b.breakdown.matchedKeywords.length - a.breakdown.matchedKeywords.length
    || (a.pairId < b.pairId ? -1 : a.pairId > b.pairId ? 1 : 0)
  );

  const opportunities = matches.map((m, i) => ({ rank: i + 1, ...m }));
  const hostOffersGuestSeeksCount = opportunities.filter(o => o.matchType === 'host_offers_guest_seeks').length;
  const guestOffersHostSeeksCount = opportunities.filter(o => o.matchType === 'guest_offers_host_seeks').length;
  const sharedSeekingCount = opportunities.filter(o => o.matchType === 'shared_seeking').length;

  return {
    algorithm: 'deterministic-v1',
    weights: {
      host_offers_guest_seeks: INTENTION_MATCH_WEIGHTS.host_offers_guest_seeks,
      guest_offers_host_seeks: INTENTION_MATCH_WEIGHTS.guest_offers_host_seeks,
      shared_seeking: INTENTION_MATCH_WEIGHTS.shared_seeking,
      tags: INTENTION_MATCH_WEIGHTS.tags,
      keywords: INTENTION_MATCH_WEIGHTS.keywords,
      mutualStakeBonus: INTENTION_MATCH_WEIGHTS.mutualStakeBonus,
      singleStakeBonus: INTENTION_MATCH_WEIGHTS.singleStakeBonus,
    },
    summary: {
      totalOpportunities: opportunities.length,
      offeringSeekingCount: hostOffersGuestSeeksCount + guestOffersHostSeeksCount,
      hostOffersGuestSeeksCount,
      guestOffersHostSeeksCount,
      sharedSeekingCount,
      bidirectionalValue: hostOffersGuestSeeksCount > 0 && guestOffersHostSeeksCount > 0,
      topScore: opportunities[0]?.score ?? 0,
    },
    opportunities,
  };
}
