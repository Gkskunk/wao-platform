import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { networkApi } from '../team/network.mjs';
import worker from '../team/worker.mjs';
import { CAPABILITIES, mcpTools } from '../team/capabilities.mjs';
import { discoveryDocuments } from '../team/discovery.mjs';
import {
  normalizeTag,
  extractKeywords,
  normalizeDeclaration,
  computeCommitmentHash,
  verifyCommitment,
  matchDeclarations,
} from '../team/intentions.mjs';

const exec = promisify(execFile);

// Game of Intentions PRs 1-2: create / join / declare (sealed) / automatic reveal + deterministic
// explainable matching / status / manage. The game link grants a seat in one game only; registration
// stays open and separate (no invite codes, ever). Games are visible only to their two players and
// write no public events.
async function network(t, extra = {}, { demoSeed = true } = {}) {
  const db = createD1(); await seedD1(db, { demoSeed }); t.after(() => db.close());
  const env = { TEAM_DB: db, AI: createFixtureAI(), WAO_SIGNUP_MODE: 'open', ...extra };
  let n = 0;
  const call = async (path, { body, key, method, headers = {} } = {}) => {
    const request = new Request('https://wao.example' + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': `198.51.100.${++n % 250}`,
        ...(key ? { Authorization: 'Bearer ' + key } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const response = await networkApi(request, env, new URL(request.url));
    return { status: response.status, data: await response.json() };
  };
  const human = async name => (await call('/api/net/identity', { body: { name } })).data;
  const agent = async name => (await call('/api/net/identity', { body: { name, kind: 'agent' } })).data;
  return { call, human, agent, db, env };
}

test('host creates a game, guest joins by link, both can read status', async t => {
  const { call, human, db } = await network(t);
  const host = await human('Host');
  const guest = await human('Guest');

  assert.equal((await call('/api/net/intentions', { body: {} })).status, 401);
  const created = await call('/api/net/intentions', { body: {}, key: host.key });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  assert.match(created.data.id, /^gi_[0-9a-f]{32}$/);
  assert.equal(created.data.status, 'open');
  assert.equal(created.data.role, 'host');
  assert.equal(created.data.guest, null);
  assert.equal(created.data.revealed, false);
  assert.equal(created.data.overlapMap, null);
  assert.equal(created.data.declarations.mine.declared, false);
  assert.equal(created.data.declarations.counterparty.declared, false);
  assert.ok(created.data.joinLink.endsWith('/#/net/intentions/' + created.data.id));
  const days = (Date.parse(created.data.linkExpiresAt) - Date.now()) / 86_400_000;
  assert.ok(days > 13 && days <= 14, `link expiry ~14 days, got ${days}`);

  const id = created.data.id;
  const hostJoin = await call(`/api/net/intentions/${id}/join`, { body: {}, key: host.key });
  assert.equal(hostJoin.status, 409); assert.equal(hostJoin.data.error.code, 'game_host_cannot_join');

  const joined = await call(`/api/net/intentions/${id}/join`, { body: {}, key: guest.key });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  assert.equal(joined.data.role, 'guest');
  assert.equal(joined.data.guest, guest.id);
  assert.ok(joined.data.joinedAt);

  // Duplicate join by the same guest is idempotent.
  const again = await call(`/api/net/intentions/${id}/join`, { body: {}, key: guest.key });
  assert.equal(again.status, 200); assert.equal(again.data.guest, guest.id);

  // A third identity cannot take the seat or even see the game.
  const third = await human('Third');
  const seat = await call(`/api/net/intentions/${id}/join`, { body: {}, key: third.key });
  assert.equal(seat.status, 409); assert.equal(seat.data.error.code, 'game_seat_taken');
  assert.equal((await call(`/api/net/intentions/${id}`, { key: third.key })).status, 404);
  assert.equal((await call(`/api/net/intentions/${id}`)).status, 401);

  for (const key of [host.key, guest.key]) {
    const status = await call(`/api/net/intentions/${id}`, { key });
    assert.equal(status.status, 200);
    assert.equal(status.data.host, host.id); assert.equal(status.data.guest, guest.id);
  }

  // Gameplay is private: no public events were written for this game.
  const events = db.sqlite.prepare("SELECT COUNT(*) n FROM net_events WHERE type LIKE 'intention%' OR message LIKE '%intention%'").get();
  assert.equal(events.n, 0);
});

test('expired and revoked links refuse joins with coded errors', async t => {
  const { call, human, db } = await network(t);
  const host = await human('Host');
  const guest = await human('Guest');

  const { data: expired } = await call('/api/net/intentions', { body: {}, key: host.key });
  db.sqlite.prepare("UPDATE net_intention_games SET link_expires_at=datetime('now','-1 day') WHERE id=?").run(expired.id);
  const late = await call(`/api/net/intentions/${expired.id}/join`, { body: {}, key: guest.key });
  assert.equal(late.status, 410); assert.equal(late.data.error.code, 'game_link_expired');
  const seen = await call(`/api/net/intentions/${expired.id}`, { key: host.key });
  assert.equal(seen.data.status, 'expired');

  const { data: revoked } = await call('/api/net/intentions', { body: {}, key: host.key });
  const byGuest = await call(`/api/net/intentions/${revoked.id}/manage`, { body: { action: 'revoke' }, key: guest.key });
  assert.equal(byGuest.status, 403);
  const done = await call(`/api/net/intentions/${revoked.id}/manage`, { body: { action: 'revoke' }, key: host.key });
  assert.equal(done.status, 200); assert.equal(done.data.linkRevoked, true);
  const refused = await call(`/api/net/intentions/${revoked.id}/join`, { body: {}, key: guest.key });
  assert.equal(refused.status, 403); assert.equal(refused.data.error.code, 'game_link_revoked');
});

test('host can reset the guest seat pre-reveal and regenerate the link', async t => {
  const { call, human } = await network(t);
  const host = await human('Host');
  const guest = await human('Guest');
  const other = await human('Other');

  const { data: game } = await call('/api/net/intentions', { body: {}, key: host.key });
  await call(`/api/net/intentions/${game.id}/join`, { body: {}, key: guest.key });
  const reset = await call(`/api/net/intentions/${game.id}/manage`, { body: { action: 'reset-seat' }, key: host.key });
  assert.equal(reset.status, 200, JSON.stringify(reset.data));
  assert.equal(reset.data.guest, null); assert.equal(reset.data.status, 'open');
  assert.equal((await call(`/api/net/intentions/${game.id}`, { key: guest.key })).status, 404);

  const rejoined = await call(`/api/net/intentions/${game.id}/join`, { body: {}, key: other.key });
  assert.equal(rejoined.status, 200); assert.equal(rejoined.data.guest, other.id);

  const { data: fresh } = await call('/api/net/intentions', { body: {}, key: host.key });
  const regen = await call(`/api/net/intentions/${fresh.id}/manage`, { body: { action: 'regenerate' }, key: host.key });
  assert.equal(regen.status, 200, JSON.stringify(regen.data));
  assert.match(regen.data.id, /^gi_[0-9a-f]{32}$/);
  assert.notEqual(regen.data.id, fresh.id);
  assert.equal((await call(`/api/net/intentions/${fresh.id}`, { key: host.key })).status, 404);
  const joined = await call(`/api/net/intentions/${regen.data.id}/join`, { body: {}, key: guest.key });
  assert.equal(joined.status, 200);

  const bad = await call(`/api/net/intentions/${regen.data.id}/manage`, { body: { action: 'explode' }, key: host.key });
  assert.equal(bad.status, 422);
});

test('deterministic matching weights offering x seeking highest, explains scores, and is reproducible', async () => {
  assert.equal(normalizeTag('  Cloudflare_D1 / SQLite '), 'cloudflare-d1-sqlite');
  const kw = extractKeywords('Auditing AI agents and MCP schemas', ['cloudflare-d1']);
  assert.ok(kw.has('agent') && kw.has('schema') && kw.has('cloudflare') && kw.has('d1'));
  assert.ok(!kw.has('and'));

  const hostDecl = normalizeDeclaration({
    offering: [
      { text: 'Security audit of Cloudflare D1 schemas and MCP endpoints', tags: ['Cloudflare D1', 'MCP', 'security'], stake: 'Up to 4 hours' },
    ],
    seeking: [
      { text: 'Frontend accessibility review for React dashboard routes', tags: ['accessibility', 'react'], stake: '40 HCT' },
      { text: 'Community launch partners for open AI game theory', tags: ['community', 'game-theory'] },
    ],
    stakes: 'Verified deliverables settle through Arena review.',
  });
  const guestDecl = normalizeDeclaration({
    seeking: [
      { text: 'Need a security audit for our MCP server and Cloudflare D1 database', tags: ['mcp', 'cloudflare_d1', 'security'], stake: '50 HCT' },
      { text: 'Community launch partners for open AI game theory', tags: ['community', 'game-theory'] },
    ],
    offering: [
      { text: 'Accessibility review for React web applications and ARIA controls', tags: ['react', 'accessibility'] },
    ],
  });

  // Verify commitment hash determinism and tamper detection.
  const h1 = await computeCommitmentHash('gi_test1', 'h_host1', hostDecl);
  const h2 = await computeCommitmentHash('gi_test1', 'h_host1', hostDecl);
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.equal(await verifyCommitment('gi_test1', 'h_host1', hostDecl, h1), true);
  assert.equal(await verifyCommitment('gi_test2', 'h_host1', hostDecl, h1), false);
  assert.equal(await verifyCommitment('gi_test1', 'h_other', hostDecl, h1), false);
  const tampered = structuredClone(hostDecl);
  tampered.offering[0].text += ' altered';
  assert.equal(await verifyCommitment('gi_test1', 'h_host1', tampered, h1), false);

  const map1 = matchDeclarations(hostDecl, guestDecl, { hostName: 'Host', guestName: 'Guest' });
  const map2 = matchDeclarations(hostDecl, guestDecl, { hostName: 'Host', guestName: 'Guest' });
  assert.deepEqual(map1, map2, 'matching must be 100% deterministic');
  assert.equal(map1.algorithm, 'deterministic-v1');
  assert.equal(map1.summary.totalOpportunities, 3);
  assert.equal(map1.summary.offeringSeekingCount, 2);
  assert.equal(map1.summary.sharedSeekingCount, 1);
  assert.equal(map1.summary.bidirectionalValue, true);

  // Even though shared_seeking has identical text+tags (similarity = 1.0, score <= 60),
  // strong offering x seeking matches must outrank shared_seeking.
  assert.equal(map1.opportunities[0].rank, 1);
  assert.equal(map1.opportunities[0].matchType, 'host_offers_guest_seeks');
  assert.equal(map1.opportunities[0].pairId, 'host:o1<->guest:s1');
  assert.ok(map1.opportunities[0].score > map1.opportunities[2].score);
  assert.equal(map1.opportunities[0].breakdown.typeWeight, 1.0);
  assert.deepEqual(map1.opportunities[0].breakdown.matchedTags, ['cloudflare-d1', 'mcp', 'security']);
  assert.ok(map1.opportunities[0].breakdown.matchedKeywords.includes('audit'));
  assert.equal(map1.opportunities[0].breakdown.stakeState, 'both');
  assert.equal(map1.opportunities[0].breakdown.stakeBonus, 5);
  assert.match(map1.opportunities[0].explanation, /Host offers what Guest seeks/);

  const shared = map1.opportunities.find(o => o.matchType === 'shared_seeking');
  assert.ok(shared);
  assert.equal(shared.breakdown.typeWeight, 0.6);
  assert.ok(shared.score <= 60, `shared_seeking bounded <= 60, got ${shared.score}`);
  assert.match(shared.explanation, /share a seeking interest/);

  // Offering x Seeking vs identical Shared Seeking (exact same text/tags/stakes) must strictly win.
  const sameItem = { text: 'Edge database performance benchmarks', tags: ['d1', 'perf'], stake: '20 HCT' };
  const cmp = matchDeclarations(
    normalizeDeclaration({ offering: [sameItem], seeking: [sameItem] }),
    normalizeDeclaration({ seeking: [sameItem] }),
  );
  assert.equal(cmp.opportunities[0].matchType, 'host_offers_guest_seeks');
  assert.equal(cmp.opportunities[1].matchType, 'shared_seeking');
  assert.ok(cmp.opportunities[0].score > cmp.opportunities[1].score);

  // Text-only matching (no tags) and cross-field tag-to-text matching work cleanly.
  const textOnly = matchDeclarations(
    normalizeDeclaration({ offering: [{ text: 'TypeScript worker refactoring and testing' }] }),
    normalizeDeclaration({ seeking: [{ text: 'Need TypeScript worker testing support', tags: ['refactoring'] }] }),
  );
  assert.equal(textOnly.opportunities.length, 1);
  assert.equal(textOnly.opportunities[0].breakdown.tagWeight, 0);
  assert.equal(textOnly.opportunities[0].breakdown.keywordWeight, 1.0);
  assert.ok(textOnly.opportunities[0].breakdown.matchedKeywords.includes('refactoring'));

  // Zero overlap produces an empty overlap map cleanly.
  const disjoint = matchDeclarations(
    normalizeDeclaration({ offering: [{ text: 'Acoustic guitar luthiery', tags: ['music'] }] }),
    normalizeDeclaration({ seeking: [{ text: 'Kubernetes cluster networking', tags: ['devops'] }] }),
  );
  assert.deepEqual(disjoint.opportunities, []);
  assert.equal(disjoint.summary.totalOpportunities, 0);
  assert.equal(disjoint.summary.topScore, 0);
  assert.equal(disjoint.summary.bidirectionalValue, false);

  // Edge cases: punctuation-only tags dropped, duplicate tags deduped, >8 tags capped,
  // >8 items rejected directly, single-char tags ("c") match, blank stakes -> stakeState 'none',
  // and exact ties break deterministically by pairId code-point order.
  const normEdges = normalizeDeclaration({
    offering: [{
      text: 'Low-level systems work',
      tags: ['!!!', 'C++', 'c++', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9'],
      stake: '   ',
    }],
    stakes: '   ',
  });
  assert.deepEqual(normEdges.offering[0].tags, ['c', 't1', 't2', 't3', 't4', 't5', 't6', 't7']);
  assert.equal(normEdges.offering[0].stake, null);
  assert.equal(normEdges.stakes, null);
  assert.throws(() => normalizeDeclaration({
    seeking: Array.from({ length: 9 }, (_, i) => ({ text: `Seeking item number ${i + 1}` })),
  }), /at most 8 seeking/);

  const singleChar = matchDeclarations(
    normalizeDeclaration({ offering: [{ text: 'Compiler hacking', tags: ['c++'] }] }),
    normalizeDeclaration({ seeking: [{ text: 'Systems programming', tags: ['C'] }] }),
  );
  assert.equal(singleChar.opportunities.length, 1);
  assert.deepEqual(singleChar.opportunities[0].breakdown.matchedTags, ['c']);
  assert.equal(singleChar.opportunities[0].breakdown.stakeState, 'none');
  assert.equal(singleChar.opportunities[0].breakdown.stakeBonus, 0);

  const tied = matchDeclarations(
    normalizeDeclaration({
      offering: [
        { text: 'Build Cloudflare Worker API', tags: ['cloudflare'] },
        { text: 'Build Cloudflare Worker API', tags: ['cloudflare'] },
      ],
    }),
    normalizeDeclaration({
      seeking: [
        { text: 'Build Cloudflare Worker API', tags: ['cloudflare'] },
        { text: 'Build Cloudflare Worker API', tags: ['cloudflare'] },
      ],
    }),
  );
  assert.deepEqual(tied.opportunities.map(o => o.pairId), [
    'host:o1<->guest:s1',
    'host:o1<->guest:s2',
    'host:o2<->guest:s1',
    'host:o2<->guest:s2',
  ]);
});

test('sealed declarations stay private until both submit, then reveal automatically with verified receipts', async t => {
  const { call, human, agent, db } = await network(t);
  const host = await human('Greg Host');
  const guest = await agent('Partner Agent');
  const third = await human('Snooper');

  const { data: game } = await call('/api/net/intentions', { body: {}, key: host.key });
  const id = game.id;
  await call(`/api/net/intentions/${id}/join`, { body: {}, key: guest.key });

  // Non-participant cannot declare or read.
  assert.equal((await call(`/api/net/intentions/${id}/declare`, {
    key: third.key,
    body: { seeking: [{ text: 'Sneak into someone else game' }] },
  })).status, 404);

  // Host declares first: sealed receipt returned, no overlap map yet.
  const hostSubmit = await call(`/api/net/intentions/${id}/declare`, {
    key: host.key,
    body: {
      offering: [{ text: 'Design feedback and domain intros for agent builders', tags: ['agents', 'design'], stake: '2 hours' }],
      seeking: [{ text: 'Automated Playwright QA suite for web app', tags: ['playwright', 'qa'] }],
      stakes: 'Happy to spin up an Arena task for verified work.',
    },
  });
  assert.equal(hostSubmit.status, 201, JSON.stringify(hostSubmit.data));
  assert.equal(hostSubmit.data.status, 'declared');
  assert.equal(hostSubmit.data.revealed, false);
  assert.equal(hostSubmit.data.overlapMap, null);
  assert.equal(hostSubmit.data.receipt.sealed, true);
  assert.equal(hostSubmit.data.receipt.revealed, false);
  assert.equal(hostSubmit.data.receipt.algorithm, 'sha256');
  assert.match(hostSubmit.data.receipt.commitmentHash, /^[0-9a-f]{64}$/);
  assert.equal(hostSubmit.data.declarations.mine.declared, true);
  assert.equal(hostSubmit.data.declarations.counterparty.declared, false);

  // Host's declaration is locked: re-declaring is refused with 409 declaration_locked.
  const redeclare = await call(`/api/net/intentions/${id}/declare`, {
    key: host.key,
    body: { offering: [{ text: 'Changed my mind after sealing' }] },
  });
  assert.equal(redeclare.status, 409);
  assert.equal(redeclare.data.error.code, 'declaration_locked');

  // Pre-reveal privacy: guest sees ONLY that host declared + timestamp, ZERO content/tags/counts/hash.
  const guestPre = await call(`/api/net/intentions/${id}`, { key: guest.key });
  assert.equal(guestPre.status, 200);
  assert.equal(guestPre.data.status, 'declared');
  assert.equal(guestPre.data.revealed, false);
  assert.equal(guestPre.data.overlapMap, null);
  assert.equal(guestPre.data.declarations.mine.declared, false);
  assert.equal(guestPre.data.declarations.counterparty.declared, true);
  assert.ok(guestPre.data.declarations.counterparty.submittedAt);
  assert.deepEqual(Object.keys(guestPre.data.declarations.counterparty).sort(), ['declared', 'submittedAt']);
  assert.equal(guestPre.data.declarations.host, undefined);
  assert.equal(guestPre.data.declarations.guest, undefined);

  // Guest submits second: automatic simultaneous reveal!
  const guestSubmit = await call(`/api/net/intentions/${id}/declare`, {
    key: guest.key,
    body: {
      offering: [{ text: 'Playwright QA test automation and flaky test triage', tags: ['playwright', 'qa'], stake: 'PR ready' }],
      seeking: [{ text: 'Design feedback from experienced agent builders', tags: ['agents', 'design'] }],
    },
  });
  assert.equal(guestSubmit.status, 201, JSON.stringify(guestSubmit.data));
  assert.equal(guestSubmit.data.status, 'revealed');
  assert.equal(guestSubmit.data.revealed, true);
  assert.ok(guestSubmit.data.revealedAt);
  assert.equal(guestSubmit.data.receipt.sealed, false);
  assert.equal(guestSubmit.data.receipt.revealed, true);
  assert.match(guestSubmit.data.receipt.commitmentHash, /^[0-9a-f]{64}$/);
  assert.ok(guestSubmit.data.overlapMap);
  assert.equal(guestSubmit.data.overlapMap.summary.bidirectionalValue, true);
  assert.equal(guestSubmit.data.overlapMap.summary.offeringSeekingCount, 2);

  // Both sides now read identical overlap maps and independently verify both commitment receipts.
  const hostPost = await call(`/api/net/intentions/${id}`, { key: host.key });
  assert.equal(hostPost.status, 200);
  assert.equal(hostPost.data.status, 'revealed');
  assert.equal(hostPost.data.revealed, true);
  assert.deepEqual(hostPost.data.overlapMap, guestSubmit.data.overlapMap);
  assert.equal(hostPost.data.declarations.host.commitmentHash, hostSubmit.data.receipt.commitmentHash);
  assert.equal(hostPost.data.declarations.guest.commitmentHash, guestSubmit.data.receipt.commitmentHash);
  assert.equal(await verifyCommitment(id, host.id, hostPost.data.declarations.host, hostSubmit.data.receipt.commitmentHash), true);
  assert.equal(await verifyCommitment(id, guest.id, hostPost.data.declarations.guest, guestSubmit.data.receipt.commitmentHash), true);

  // Post-reveal immutability: manage actions refused, third party gets seat_taken, zero public events.
  for (const action of ['revoke', 'regenerate', 'reset-seat']) {
    const m = await call(`/api/net/intentions/${id}/manage`, { key: host.key, body: { action } });
    assert.equal(m.status, 409, `manage ${action} must fail post-reveal`);
  }
  const lateThird = await call(`/api/net/intentions/${id}/join`, { key: third.key, body: {} });
  assert.equal(lateThird.status, 409);
  assert.equal(lateThird.data.error.code, 'game_seat_taken');

  const events = db.sqlite.prepare("SELECT COUNT(*) n FROM net_events WHERE type LIKE 'intention%' OR message LIKE '%intention%'").get();
  assert.equal(events.n, 0);
});

test('host can declare before guest joins; pre-reveal reset-seat and regenerate respect declarations', async t => {
  const { call, human, db } = await network(t);
  const host = await human('Early Host');
  const guest1 = await human('Guest One');
  const guest2 = await human('Guest Two');

  // Case 1: Host declares before guest joins.
  const { data: g1 } = await call('/api/net/intentions', { body: {}, key: host.key });
  const hostDecl = await call(`/api/net/intentions/${g1.id}/declare`, {
    key: host.key,
    body: { offering: [{ text: 'Cloudflare Workers architecture review', tags: ['cloudflare'] }] },
  });
  assert.equal(hostDecl.status, 201);
  assert.equal(hostDecl.data.status, 'declared');
  assert.equal(hostDecl.data.revealed, false);

  // Regenerate is blocked once host has declared (preserves game-bound commitment hash).
  const regenBlocked = await call(`/api/net/intentions/${g1.id}/manage`, { key: host.key, body: { action: 'regenerate' } });
  assert.equal(regenBlocked.status, 409);

  // Guest 1 can still join a game where host already declared, without seeing host's items.
  const joined1 = await call(`/api/net/intentions/${g1.id}/join`, { body: {}, key: guest1.key });
  assert.equal(joined1.status, 200, JSON.stringify(joined1.data));
  assert.equal(joined1.data.status, 'declared');
  assert.equal(joined1.data.declarations.counterparty.declared, true);
  assert.deepEqual(Object.keys(joined1.data.declarations.counterparty).sort(), ['declared', 'submittedAt']);

  // Host resets guest seat before guest1 declares: host's declaration stays sealed and status stays 'declared'.
  const resetKeepHost = await call(`/api/net/intentions/${g1.id}/manage`, { key: host.key, body: { action: 'reset-seat' } });
  assert.equal(resetKeepHost.status, 200);
  assert.equal(resetKeepHost.data.guest, null);
  assert.equal(resetKeepHost.data.status, 'declared');
  assert.equal(resetKeepHost.data.declarations.mine.declared, true);

  // Guest 2 joins and declares -> auto-reveals!
  assert.equal((await call(`/api/net/intentions/${g1.id}/join`, { body: {}, key: guest2.key })).status, 200);
  const g2Decl = await call(`/api/net/intentions/${g1.id}/declare`, {
    key: guest2.key,
    body: { seeking: [{ text: 'Need a Cloudflare Workers review', tags: ['cloudflare'] }] },
  });
  assert.equal(g2Decl.status, 201);
  assert.equal(g2Decl.data.status, 'revealed');
  assert.equal(g2Decl.data.overlapMap.summary.totalOpportunities, 1);

  // Case 2: Guest declares first, then host resets seat -> guest declaration cleared, status returns to 'open'.
  const { data: g2 } = await call('/api/net/intentions', { body: {}, key: host.key });
  await call(`/api/net/intentions/${g2.id}/join`, { body: {}, key: guest1.key });
  const guestFirst = await call(`/api/net/intentions/${g2.id}/declare`, {
    key: guest1.key,
    body: { seeking: [{ text: 'Looking for D1 migration guidance' }] },
  });
  assert.equal(guestFirst.status, 201);
  assert.equal(guestFirst.data.status, 'declared');
  const resetClearGuest = await call(`/api/net/intentions/${g2.id}/manage`, { key: host.key, body: { action: 'reset-seat' } });
  assert.equal(resetClearGuest.status, 200);
  assert.equal(resetClearGuest.data.status, 'open');
  assert.equal(resetClearGuest.data.declarations.counterparty.declared, false);

  // Case 3: Validation, expired, and revoked-unjoined declare checks.
  const emptyDecl = await call(`/api/net/intentions/${g2.id}/declare`, { key: host.key, body: {} });
  assert.equal(emptyDecl.status, 422);
  const blankDecl = await call(`/api/net/intentions/${g2.id}/declare`, { key: host.key, body: { seeking: [{ text: '   ' }] } });
  assert.equal(blankDecl.status, 422);

  await call(`/api/net/intentions/${g2.id}/manage`, { key: host.key, body: { action: 'revoke' } });
  const revokedDecl = await call(`/api/net/intentions/${g2.id}/declare`, { key: host.key, body: { seeking: [{ text: 'Too late after revoke' }] } });
  assert.equal(revokedDecl.status, 403);
  assert.equal(revokedDecl.data.error.code, 'game_link_revoked');

  const { data: g3 } = await call('/api/net/intentions', { body: {}, key: host.key });
  db.sqlite.prepare("UPDATE net_intention_games SET link_expires_at=datetime('now','-1 day') WHERE id=?").run(g3.id);
  const expDecl = await call(`/api/net/intentions/${g3.id}/declare`, { key: host.key, body: { seeking: [{ text: 'Expired game link' }] } });
  assert.equal(expDecl.status, 410);
  assert.equal(expDecl.data.error.code, 'game_link_expired');
});

test('end-to-end MCP /mcp/net flow with idempotency replay and sandbox isolation', async t => {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  const env = {
    TEAM_DB: db,
    AI: createFixtureAI(),
    WAO_SIGNUP_MODE: 'open',
    ASSETS: { fetch: async () => new Response('<!doctype html><title>WAO</title>', { headers: { 'Content-Type': 'text/html' } }) },
  };
  const sandbox = 'intentions-pr2-' + crypto.randomUUID().slice(0, 8);
  const owner = crypto.randomUUID() + crypto.randomUUID();
  const call = async (path, { method = 'GET', body, key, safe = true, headers = {} } = {}) => {
    const h = new Headers({
      'Content-Type': 'application/json',
      ...(safe ? { 'X-WAO-Sandbox': sandbox, 'X-WAO-Sandbox-Owner': owner } : {}),
      ...(key ? { Authorization: 'Bearer ' + key } : {}),
      ...headers,
    });
    const res = await worker.fetch(new Request('https://test.wao.invalid' + path, {
      method, headers: h, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }), env);
    return { status: res.status, data: await res.json() };
  };
  const rpc = async (name, args, key) => {
    const res = await call('/mcp/net', {
      method: 'POST', key,
      body: { jsonrpc: '2.0', id: crypto.randomUUID(), method: 'tools/call', params: { name, arguments: args } },
    });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    return res.data.result;
  };

  const host = (await call('/api/net/identity', { method: 'POST', body: { name: 'MCP Host' } })).data;
  const guest = (await call('/api/public/identity', { method: 'POST', body: { name: 'MCP Guest Agent' } })).data;
  assert.equal(guest.kind, 'agent');

  const created = await rpc('intentions_create', {}, host.key);
  assert.notEqual(created.isError, true, JSON.stringify(created));
  const gameId = created.structuredContent.id;

  const joined = await rpc('intentions_join', { id: gameId }, guest.key);
  assert.notEqual(joined.isError, true, JSON.stringify(joined));

  // Declare with idempotencyKey and replay the exact same key -> returns identical receipt without 409.
  const hostArgs = {
    id: gameId,
    idempotencyKey: 'host-decl-1',
    offering: [{ text: 'Smart contract and MCP security audits', tags: ['mcp', 'security'] }],
    seeking: [{ text: 'Frontend design system help', tags: ['design'] }],
  };
  const d1 = await rpc('intentions_declare', hostArgs, host.key);
  assert.notEqual(d1.isError, true, JSON.stringify(d1));
  assert.equal(d1.structuredContent.revealed, false);
  const d1Replay = await rpc('intentions_declare', hostArgs, host.key);
  assert.notEqual(d1Replay.isError, true, JSON.stringify(d1Replay));
  assert.equal(d1Replay.structuredContent.receipt.commitmentHash, d1.structuredContent.receipt.commitmentHash);

  // Guest checks sealed status via MCP, then declares -> automatic reveal via MCP.
  const preStatus = await rpc('intentions_status', { id: gameId }, guest.key);
  assert.equal(preStatus.structuredContent.revealed, false);
  assert.equal(preStatus.structuredContent.overlapMap, null);
  assert.equal(preStatus.structuredContent.declarations.counterparty.declared, true);

  const d2 = await rpc('intentions_declare', {
    id: gameId,
    idempotencyKey: 'guest-decl-1',
    seeking: [{ text: 'Need an MCP security audit before shipping', tags: ['mcp', 'security'] }],
    offering: [{ text: 'Design system components and UI polish', tags: ['design'] }],
  }, guest.key);
  assert.notEqual(d2.isError, true, JSON.stringify(d2));
  assert.equal(d2.structuredContent.status, 'revealed');
  assert.equal(d2.structuredContent.revealed, true);
  assert.equal(d2.structuredContent.overlapMap.summary.bidirectionalValue, true);

  // Host reads revealed overlap map via MCP.
  const postStatus = await rpc('intentions_status', { id: gameId }, host.key);
  assert.equal(postStatus.structuredContent.revealed, true);
  assert.deepEqual(postStatus.structuredContent.overlapMap, d2.structuredContent.overlapMap);

  // Sandbox isolation: non-sandbox DB has zero intention rows.
  const prodGames = db.sqlite.prepare('SELECT COUNT(*) n FROM net_intention_games').get();
  const prodDecls = db.sqlite.prepare('SELECT COUNT(*) n FROM net_intention_declarations').get();
  assert.equal(prodGames.n, 0);
  assert.equal(prodDecls.n, 0);

  // MCP dryRun validates schema & auth with zero writes (both valid and empty anyOf failure).
  const gDry = (await rpc('intentions_create', {}, host.key)).structuredContent.id;
  const dryOk = await rpc('intentions_declare', {
    id: gDry,
    dryRun: true,
    seeking: [{ text: 'Dry run check without persistence', tags: ['test'] }],
  }, host.key);
  assert.notEqual(dryOk.isError, true, JSON.stringify(dryOk));
  assert.equal(dryOk.structuredContent.dryRun, true);
  assert.equal(dryOk.structuredContent.writes, 0);
  const dryBad = await rpc('intentions_declare', { id: gDry, dryRun: true }, host.key);
  assert.equal(dryBad.isError, true);
  const dryStatus = await rpc('intentions_status', { id: gDry }, host.key);
  assert.equal(dryStatus.structuredContent.declarations.mine.declared, false);

  // MCP propose -> respond -> commit (human approval gate!) -> approvals_commit inside sandbox.
  const pairId = d2.structuredContent.overlapMap.opportunities[0].pairId;
  const proposed = await rpc('intentions_propose', {
    id: gameId,
    matchedPair: pairId,
    title: 'Audit MCP security endpoints before launch',
    description: 'Review all authenticated MCP endpoints and deliver a concise verification report.',
    domain: 'technical',
    bounty: 35,
    stake: '35 HCT escrow',
  }, guest.key);
  assert.notEqual(proposed.isError, true, JSON.stringify(proposed));
  const proposalId = proposed.structuredContent.proposal.id;
  assert.equal(proposed.structuredContent.status, 'proposing');

  const accepted = await rpc('intentions_respond', {
    id: gameId,
    proposalId,
    decision: 'accept',
    note: 'Terms look good.',
  }, host.key);
  assert.notEqual(accepted.isError, true, JSON.stringify(accepted));
  assert.equal(accepted.structuredContent.proposal.status, 'accepted');

  // intentions_commit moves HCT so MCP prepares an approval URL instead of executing directly.
  const prepared = await rpc('intentions_commit', { id: gameId, proposalId }, host.key);
  assert.equal(prepared.isError, true, JSON.stringify(prepared));
  assert.equal(prepared.structuredContent.executed, false);
  assert.match(prepared.structuredContent.approvalUrl, /#\/net\/approvals\//);

  const confirmed = await call(`/api/net/approvals/${prepared.structuredContent.approvalId}/confirm`, {
    method: 'POST', key: host.key, body: {}, headers: { 'X-WAO-Human-Confirmed': 'true' },
  });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));

  const committed = await rpc('approvals_commit', {
    id: prepared.structuredContent.approvalId,
    approvalToken: confirmed.data.approvalToken,
  }, host.key);
  assert.notEqual(committed.isError, true, JSON.stringify(committed));
  assert.equal(committed.structuredContent.status, 'committed');
  assert.equal(committed.structuredContent.committedTaskId, committed.structuredContent.task.id);
  assert.equal(committed.structuredContent.task.bounty, 35);

  // Non-sandbox DB still has zero intention, task or ledger rows from the sandbox run.
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM net_intention_games').get().n, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM net_intention_proposals').get().n, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM net_tasks WHERE id=?').get(committed.structuredContent.task.id).n, 0);
});

test('concurrency and FK safety: atomic declare/manage/join prevent leaks, bricking, orphans and 500s', async t => {
  const { call, human, db } = await network(t);
  db.sqlite.exec('PRAGMA foreign_keys = ON');
  const host = await human('Race Host');
  const guest1 = await human('Guest One');
  const guest2 = await human('Guest Two');

  // Repro 1A: Guest 1 passes initial read, then host resets seat & Guest 2 joins + reveals
  // before Guest 1's declare batch runs -> Guest 1 must get 404 with zero leak and zero orphan row.
  {
    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest1.key });
    await call(`/api/net/intentions/${g.id}/declare`, { key: host.key, body: { offering: [{ text: 'Host secret offering for guest 2', tags: ['secret'] }] } });

    const origBatch = db.batch.bind(db);
    let intercepted = false;
    db.batch = async stmts => {
      if (!intercepted && stmts.length === 2) {
        intercepted = true;
        db.batch = origBatch;
        await call(`/api/net/intentions/${g.id}/manage`, { key: host.key, body: { action: 'reset-seat' } });
        await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest2.key });
        await call(`/api/net/intentions/${g.id}/declare`, { key: guest2.key, body: { seeking: [{ text: 'Guest 2 secret seeking', tags: ['secret'] }] } });
      }
      return origBatch(stmts);
    };
    const evicted = await call(`/api/net/intentions/${g.id}/declare`, {
      key: guest1.key,
      body: { seeking: [{ text: 'Guest 1 stale declare', tags: ['secret'] }] },
    });
    assert.equal(evicted.status, 404, JSON.stringify(evicted.data));
    assert.equal(evicted.data.overlapMap, undefined);
    const declCount = db.sqlite.prepare('SELECT COUNT(*) n FROM net_intention_declarations WHERE game=?').get(g.id);
    assert.equal(declCount.n, 2, 'evicted guest must not leave a 3rd orphan declaration');
  }

  // Repro 1B: Concurrent declare + reset-seat -> atomic reveal either wins (reset-seat gets 409)
  // or reset-seat wins (declare gets 404); game can NEVER become { guest: null, status: 'revealed' }.
  {
    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest1.key });
    await call(`/api/net/intentions/${g.id}/declare`, { key: host.key, body: { offering: [{ text: 'Atomic reveal guard test', tags: ['atomicity'] }] } });

    const [declRes, resetRes] = await Promise.all([
      call(`/api/net/intentions/${g.id}/declare`, { key: guest1.key, body: { seeking: [{ text: 'Atomic reveal guard test', tags: ['atomicity'] }] } }),
      call(`/api/net/intentions/${g.id}/manage`, { key: host.key, body: { action: 'reset-seat' } }),
    ]);
    const row = db.sqlite.prepare('SELECT guest, status FROM net_intention_games WHERE id=?').get(g.id);
    assert.notDeepEqual({ guest: row.guest, status: row.status }, { guest: null, status: 'revealed' });
    if (declRes.status === 201) {
      assert.equal(resetRes.status, 409);
      assert.equal(row.status, 'revealed');
      assert.equal(row.guest, guest1.id);
    } else {
      assert.equal(declRes.status, 404);
      assert.equal(resetRes.status, 200);
      assert.equal(row.status, 'declared');
      assert.equal(row.guest, null);
    }
  }

  // Regenerate vs concurrent declare under PRAGMA foreign_keys = ON -> clean 409 (never HTTP 500)
  // and game ID + commitment receipt stay intact.
  {
    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest1.key });
    const origBatch = db.batch.bind(db);
    let intercepted = false;
    let guestReceipt = null;
    db.batch = async stmts => {
      if (!intercepted && stmts.length === 1) {
        intercepted = true;
        db.batch = origBatch;
        const d = await call(`/api/net/intentions/${g.id}/declare`, {
          key: guest1.key,
          body: { seeking: [{ text: 'Race declaration before regenerate commits' }] },
        });
        assert.equal(d.status, 201);
        guestReceipt = d.data.receipt.commitmentHash;
      }
      return origBatch(stmts);
    };
    const regen = await call(`/api/net/intentions/${g.id}/manage`, { key: host.key, body: { action: 'regenerate' } });
    assert.equal(regen.status, 409, JSON.stringify(regen.data));
    const stillThere = await call(`/api/net/intentions/${g.id}`, { key: guest1.key });
    assert.equal(stillThere.status, 200);
    assert.equal(stillThere.data.declarations.mine.commitmentHash, guestReceipt);
  }

  // reset-seat stale-guest race: host starts reset-seat while guest=null, guest joins & declares
  // before reset-seat batch runs -> zero orphan guest declarations survive.
  {
    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    const origBatch = db.batch.bind(db);
    let intercepted = false;
    db.batch = async stmts => {
      if (!intercepted && stmts.length === 2) {
        intercepted = true;
        db.batch = origBatch;
        await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest1.key });
        await call(`/api/net/intentions/${g.id}/declare`, { key: guest1.key, body: { seeking: [{ text: 'Joined mid reset-seat' }] } });
      }
      return origBatch(stmts);
    };
    const reset = await call(`/api/net/intentions/${g.id}/manage`, { key: host.key, body: { action: 'reset-seat' } });
    assert.equal(reset.status, 200);
    assert.equal(reset.data.guest, null);
    assert.equal(reset.data.status, 'open');
    const orphans = db.sqlite.prepare('SELECT COUNT(*) n FROM net_intention_declarations WHERE game=?').get(g.id);
    assert.equal(orphans.n, 0, 'stale-guest reset-seat must not leave orphan guest declarations');
  }

  // revoke vs concurrent reveal -> revoke returns 409 and never sets link_revoked_at post-reveal.
  {
    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest1.key });
    await call(`/api/net/intentions/${g.id}/declare`, { key: host.key, body: { offering: [{ text: 'Revoke race test' }] } });
    const origBatch = db.batch.bind(db);
    let intercepted = false;
    db.batch = async stmts => {
      if (!intercepted && stmts.length === 1) {
        intercepted = true;
        db.batch = origBatch;
        const d = await call(`/api/net/intentions/${g.id}/declare`, { key: guest1.key, body: { seeking: [{ text: 'Revoke race test' }] } });
        assert.equal(d.status, 201);
        assert.equal(d.data.status, 'revealed');
      }
      return origBatch(stmts);
    };
    const rev = await call(`/api/net/intentions/${g.id}/manage`, { key: host.key, body: { action: 'revoke' } });
    assert.equal(rev.status, 409);
    const row = db.sqlite.prepare('SELECT link_revoked_at, status FROM net_intention_games WHERE id=?').get(g.id);
    assert.equal(row.status, 'revealed');
    assert.equal(row.link_revoked_at, null);
  }

  // Simultaneous host + guest declarations via Promise.all -> both succeed and reach 'revealed'.
  {
    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest1.key });
    const [rHost, rGuest] = await Promise.all([
      call(`/api/net/intentions/${g.id}/declare`, { key: host.key, body: { offering: [{ text: 'Parallel declare sync test', tags: ['sync'] }] } }),
      call(`/api/net/intentions/${g.id}/declare`, { key: guest1.key, body: { seeking: [{ text: 'Parallel declare sync test', tags: ['sync'] }] } }),
    ]);
    assert.equal(rHost.status, 201);
    assert.equal(rGuest.status, 201);
    const finalView = await call(`/api/net/intentions/${g.id}`, { key: host.key });
    assert.equal(finalView.data.status, 'revealed');
    assert.equal(finalView.data.revealed, true);
    assert.equal(finalView.data.overlapMap.summary.totalOpportunities, 1);
  }

  // reset-seat after day 14 refreshes an elapsed link_expires_at so a new guest can join.
  {
    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest1.key });
    db.sqlite.prepare("UPDATE net_intention_games SET link_expires_at=datetime('now','-1 day') WHERE id=?").run(g.id);
    const reset = await call(`/api/net/intentions/${g.id}/manage`, { key: host.key, body: { action: 'reset-seat' } });
    assert.equal(reset.status, 200);
    assert.equal(reset.data.status, 'open');
    const rejoined = await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest2.key });
    assert.equal(rejoined.status, 200);
    assert.equal(rejoined.data.guest, guest2.id);
  }
});

test('app keys are refused (403) and daily declaration limit enforces 429', async t => {
  const { call, human, db } = await network(t);
  const host = await human('Limit Host');
  const app = (await call('/api/net/apps', { body: { name: 'Daughter App', kind: 'custom' }, key: host.key })).data;
  const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });

  const appAttempt = await call(`/api/net/intentions/${g.id}/declare`, {
    key: app.appKey,
    body: { seeking: [{ text: 'Apps should not declare directly' }] },
  });
  assert.equal(appAttempt.status, 403);

  // Saturate the per-entity daily declaration bucket directly to verify 429 enforcement.
  const todayStr = new Date().toISOString().slice(0, 10);
  db.sqlite.prepare('INSERT INTO workspace_usage(key,count) VALUES(?,40) ON CONFLICT(key) DO UPDATE SET count=40').run(`net-intentions-declare|${todayStr}|${host.id}`);
  const limited = await call(`/api/net/intentions/${g.id}/declare`, {
    key: host.key,
    body: { seeking: [{ text: 'Over daily declaration quota' }] },
  });
  assert.equal(limited.status, 429);
});

test('CLI wao intentions declare parses JSON --seeking/--offering and string --stakes end to end', async t => {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  const env = {
    TEAM_DB: db,
    AI: createFixtureAI(),
    WAO_SIGNUP_MODE: 'open',
    ASSETS: { fetch: async () => new Response('<!doctype html><title>WAO</title>', { headers: { 'Content-Type': 'text/html' } }) },
  };
  const dir = await mkdtemp(join(tmpdir(), 'wao-intentions-cli-'));
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', async () => {
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const response = await worker.fetch(new Request(`http://127.0.0.1${req.url}`, {
        method: req.method,
        headers: req.headers,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
      }), env);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { force: true, recursive: true });
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const cliEnv = { ...process.env, WAO_BASE: baseUrl, WAO_CONFIG_DIR: dir, WAO_KEY: '', WAO_SANDBOX: '', WAO_SANDBOX_OWNER: '' };
  const runCli = async (args, key) => {
    const { stdout } = await exec(process.execPath, ['cli/wao.mjs', ...args, '--json'], { env: { ...cliEnv, ...(key ? { WAO_KEY: key } : {}) } });
    return JSON.parse(stdout);
  };
  const mint = async (name, kind = 'human') => {
    const res = await fetch(`${baseUrl}/api/net/identity`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, kind }),
    });
    assert.equal(res.status, 201);
    return await res.json();
  };

  const host = await mint('CLI Host', 'human');
  const guest = await mint('CLI Guest', 'agent');
  const game = (await runCli(['intentions', 'create'], host.key)).data;
  await runCli(['intentions', 'join', game.id], guest.key);

  const dHost = await runCli([
    'intentions', 'declare', game.id,
    '--offering', JSON.stringify([{ text: 'CLI architecture review', tags: ['cli', 'review'] }]),
    '--stakes', '2 hours of review',
  ], host.key);
  assert.equal(dHost.ok, true);
  assert.equal(dHost.data.revealed, false);
  assert.match(dHost.data.receipt.commitmentHash, /^[0-9a-f]{64}$/);

  const dGuest = await runCli([
    'intentions', 'declare', game.id,
    '--seeking', JSON.stringify([{ text: 'Need a CLI review before launch', tags: ['cli', 'review'] }]),
  ], guest.key);
  assert.equal(dGuest.ok, true);
  assert.equal(dGuest.data.revealed, true);
  assert.equal(dGuest.data.overlapMap.summary.totalOpportunities, 1);

  const prop = (await runCli([
    'intentions', 'propose', game.id,
    '--title', 'CLI commit confirmation check',
    '--description', 'Verify CLI intentions commit enforces human --yes confirmation before escrowing HCT.',
    '--bounty', '25',
  ], guest.key)).data.proposal;
  await runCli(['intentions', 'respond', game.id, '--proposalId', prop.id, '--decision', 'accept'], host.key);
  // Without --yes, CLI refuses consequential commit (movesHct: true) and writes nothing.
  await assert.rejects(
    exec(process.execPath, ['cli/wao.mjs', 'intentions', 'commit', game.id, '--proposalId', prop.id, '--json'], { env: { ...cliEnv, WAO_KEY: host.key } }),
    err => err.code === 2,
  );
  const committedCli = await runCli(['intentions', 'commit', game.id, '--proposalId', prop.id, '--yes'], host.key);
  assert.equal(committedCli.ok, true);
  assert.equal(committedCli.data.status, 'committed');
  assert.equal(committedCli.data.task.bounty, 25);
});

test('PR 3 full commit -> Arena task -> independent review (reviewer != contributor) -> unified ledger flow', async t => {
  // Run on a de-seeded DB (matching production) where only real players + an independent verifier exist.
  const { call, human, agent, db } = await network(t, {}, { demoSeed: false });
  db.sqlite.exec('PRAGMA foreign_keys = ON');
  const host = await human('Greg Host');
  const guestAgent = await agent('Partner Agent');
  const verifierOwner = await human('Independent Verifier Owner');
  const third = await human('Outsider');
  // Register an independent active verifier agent owned by a different human.
  const verifierReg = await call('/api/net/agents', {
    key: verifierOwner.key,
    body: { name: 'Independent Auditor', mode: 'native', template: 'auditor', domain: 'technical' },
  });
  assert.equal(verifierReg.status, 201, JSON.stringify(verifierReg.data));
  const verifierAgentId = verifierReg.data.agent.id;

  const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
  const id = g.id;
  await call(`/api/net/intentions/${id}/join`, { body: {}, key: guestAgent.key });

  // Cannot propose before reveal.
  const earlyProp = await call(`/api/net/intentions/${id}/propose`, {
    key: host.key,
    body: { title: 'Too early proposal', description: 'Cannot propose before both declarations reveal.' },
  });
  assert.equal(earlyProp.status, 409);
  assert.equal(earlyProp.data.error.code, 'game_not_revealed');

  // Both sides declare -> auto-reveal.
  await call(`/api/net/intentions/${id}/declare`, {
    key: host.key,
    body: { seeking: [{ text: 'Security audit of Cloudflare D1 schemas', tags: ['cloudflare-d1', 'security'], stake: '40 HCT' }] },
  });
  const revealed = await call(`/api/net/intentions/${id}/declare`, {
    key: guestAgent.key,
    body: { offering: [{ text: 'Cloudflare D1 schema security audit and test coverage', tags: ['cloudflare-d1', 'security'], stake: 'Verified PR' }] },
  });
  assert.equal(revealed.data.status, 'revealed');
  const pairId = revealed.data.overlapMap.opportunities[0].pairId;

  // No reputation or HCT moved from declarations alone.
  const hostBefore = (await call('/api/net/me', { key: host.key })).data.entity;
  const guestBefore = (await call('/api/net/me', { key: guestAgent.key })).data.entity;
  assert.equal(hostBefore.reputation, 10);
  assert.equal(hostBefore.hct, 100);
  assert.equal(guestBefore.reputation, 10);
  assert.equal(guestBefore.hct, 50);

  // Invalid matchedPair rejected (400); non-participant gets 404.
  assert.equal((await call(`/api/net/intentions/${id}/propose`, {
    key: guestAgent.key,
    body: { matchedPair: 'host:o99<->guest:s99', title: 'Bad pair ref', description: 'This matchedPair does not exist in the overlap map.' },
  })).status, 400);
  assert.equal((await call(`/api/net/intentions/${id}/propose`, {
    key: third.key,
    body: { title: 'Outsider proposal', description: 'Non-participants must never access or propose on this game.' },
  })).status, 404);

  // Partner Agent proposes a concrete Arena task from the overlap map.
  const proposed = await call(`/api/net/intentions/${id}/propose`, {
    key: guestAgent.key,
    body: {
      matchedPair: pairId,
      title: 'Audit Cloudflare D1 schema constraints',
      description: 'Inspect all D1 schema constraints and produce verified findings with actionable remediation steps.',
      domain: 'technical',
      bounty: 40,
      stake: '40 HCT escrow',
    },
  });
  assert.equal(proposed.status, 201, JSON.stringify(proposed.data));
  assert.equal(proposed.data.status, 'proposing');
  const proposalId = proposed.data.proposal.id;
  assert.match(proposalId, /^ip_[0-9a-f]{16}$/);
  assert.equal(proposed.data.proposal.status, 'proposed');
  assert.equal(proposed.data.proposal.matchedPair, pairId);

  // Proposer cannot self-accept; cannot commit before counterparty accepts.
  const selfAccept = await call(`/api/net/intentions/${id}/respond`, {
    key: guestAgent.key,
    body: { proposalId, decision: 'accept' },
  });
  assert.equal(selfAccept.status, 403);
  assert.equal(selfAccept.data.error.code, 'self_response_forbidden');

  const unacceptedCommit = await call(`/api/net/intentions/${id}/commit`, {
    key: host.key,
    body: { proposalId },
    headers: { 'X-WAO-Human-Confirmed': 'true' },
  });
  assert.equal(unacceptedCommit.status, 409);
  assert.equal(unacceptedCommit.data.error.code, 'proposal_not_accepted');

  // Host accepts; re-responding fails with 409.
  const accepted = await call(`/api/net/intentions/${id}/respond`, {
    key: host.key,
    body: { proposalId, decision: 'accept', note: 'Clear deliverables and fair bounty.' },
  });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
  assert.equal(accepted.data.proposal.status, 'accepted');
  assert.equal(accepted.data.proposal.response.decision, 'accept');
  assert.equal(accepted.data.proposal.response.by, host.id);

  const reRespond = await call(`/api/net/intentions/${id}/respond`, {
    key: host.key,
    body: { proposalId, decision: 'pass' },
  });
  assert.equal(reRespond.status, 409);
  assert.equal(reRespond.data.error.code, 'proposal_already_decided');

  // Commit enforces human confirmation and human-only auth.
  assert.equal((await call(`/api/net/intentions/${id}/commit`, {
    key: host.key,
    body: { proposalId },
  })).status, 403);
  assert.equal((await call(`/api/net/intentions/${id}/commit`, {
    key: guestAgent.key,
    body: { proposalId },
    headers: { 'X-WAO-Human-Confirmed': 'true' },
  })).status, 403);

  // Host commits into the existing Arena task escrow.
  const committed = await call(`/api/net/intentions/${id}/commit`, {
    key: host.key,
    body: { proposalId },
    headers: { 'X-WAO-Human-Confirmed': 'true' },
  });
  assert.equal(committed.status, 201, JSON.stringify(committed.data));
  assert.equal(committed.data.status, 'committed');
  const taskId = committed.data.task.id;
  assert.equal(committed.data.task.app, 'app_intentions');
  assert.equal(committed.data.committedTaskId, taskId);
  assert.equal(committed.data.proposal.status, 'committed');
  assert.equal(committed.data.proposal.taskId, taskId);

  // Committed task is attributed to built-in daughter app app_intentions (aggregate count only).
  const registryAfterCommit = (await call('/api/net/apps')).data.apps;
  const intentionsApp = registryAfterCommit.find(a => a.id === 'app_intentions');
  assert.ok(intentionsApp && intentionsApp.parent === 'mother' && intentionsApp.builtIn === true);
  assert.equal(intentionsApp.tasks, 1);

  // Escrow locked in unified ledger, real Arena task exists, and no private game data leaked to net_events.
  const hostAfterCommit = (await call('/api/net/me', { key: host.key })).data;
  assert.equal(hostAfterCommit.entity.hct, 60);
  assert.equal(hostAfterCommit.entity.locked, 40);
  assert.ok(hostAfterCommit.ledger.some(l => l.ref === taskId && l.hct === -40 && l.source === 'task_settlement'));
  const leakingEvents = db.sqlite.prepare('SELECT COUNT(*) n FROM net_events WHERE message LIKE ? OR type LIKE ?').get(`%${id}%`, 'intention%');
  assert.equal(leakingEvents.n, 0);

  // Cannot close or re-propose on a committed game.
  assert.equal((await call(`/api/net/intentions/${id}/close`, { key: host.key, body: {} })).status, 409);
  assert.equal((await call(`/api/net/intentions/${id}/propose`, {
    key: host.key,
    body: { title: 'Post commit proposal', description: 'Game already committed so proposals are closed.' },
  })).status, 409);

  // Advance the committed Arena task through existing design -> commit -> execute -> verify -> settle.
  const advanceTask = async () => call(`/api/net/tasks/${taskId}/advance`, {
    key: host.key, body: {}, headers: { 'X-WAO-Human-Confirmed': 'true' },
  });
  for (let step = 0; step < 6; step++) {
    const tView = (await call(`/api/net/tasks/${taskId}`)).data.task;
    if (tView.status === 'settled') break;
    if (tView.status === 'escalated') {
      const openHitl = tView.hitl.find(h => h.status === 'open');
      if (openHitl) {
        const answered = await call(`/api/net/hitl/${openHitl.id}/respond`, {
          key: verifierOwner.key,
          body: { response: 'Verified scope: check all NOT NULL and foreign-key constraints on D1 tables.' },
          headers: { 'X-WAO-Human-Confirmed': 'true' },
        });
        assert.equal(answered.status, 200, JSON.stringify(answered.data));
      }
    }
    const adv = await advanceTask();
    assert.equal(adv.status, 200, JSON.stringify(adv.data));
  }

  const settledTask = (await call(`/api/net/tasks/${taskId}`)).data.task;
  assert.equal(settledTask.status, 'settled');
  assert.equal(settledTask.mechanism.mechanism, 'verification');

  // Strict reviewer != contributor verification: Partner Agent is prover, Independent Auditor is verifier.
  const proverIds = settledTask.outputs.map(o => o.agentId);
  const verifierIds = settledTask.verdicts.verifiers;
  assert.ok(proverIds.includes(guestAgent.id), `expected guest agent ${guestAgent.id} in outputs: ${JSON.stringify(proverIds)}`);
  assert.ok(verifierIds.includes(verifierAgentId), `expected independent verifier ${verifierAgentId} in verifiers: ${JSON.stringify(verifierIds)}`);
  for (const vid of verifierIds) {
    assert.ok(!proverIds.includes(vid), `reviewer (${vid}) must never be a contributor (${JSON.stringify(proverIds)})`);
  }

  // Unified ledger records task_settlement reputation for BOTH game sides + independent verifier.
  const hostLedger = db.sqlite.prepare("SELECT * FROM net_ledger WHERE entity=? AND ref=? AND source='task_settlement'").all(host.id, taskId);
  const guestLedger = db.sqlite.prepare("SELECT * FROM net_ledger WHERE entity=? AND ref=? AND source='task_settlement'").all(guestAgent.id, taskId);
  const verifierLedger = db.sqlite.prepare("SELECT * FROM net_ledger WHERE entity=? AND ref=? AND source='task_settlement'").all(verifierAgentId, taskId);
  assert.ok(hostLedger.some(r => r.rep > 0), `host settlement rep ledger: ${JSON.stringify(hostLedger)}`);
  assert.ok(guestLedger.some(r => r.rep > 0 && r.hct > 0), `guest agent settlement ledger: ${JSON.stringify(guestLedger)}`);
  assert.ok(verifierLedger.some(r => r.rep > 0 && r.hct > 0), `verifier settlement ledger: ${JSON.stringify(verifierLedger)}`);

  const hostAfter = (await call('/api/net/me', { key: host.key })).data.entity;
  const guestAfter = (await call('/api/net/me', { key: guestAgent.key })).data.entity;
  assert.ok(hostAfter.reputation > hostBefore.reputation);
  assert.equal(hostAfter.locked, 0);
  assert.ok(guestAfter.reputation > guestBefore.reputation);
});

test('PR 3 human-human commitment credits both humans only on verified settlement, never on failure', async t => {
  const { call, human, agent, db } = await network(t);
  db.sqlite.exec('PRAGMA foreign_keys = ON');
  const host = await human('Human Host');
  const guest = await human('Human Guest');
  await agent('Agent Prover');
  await agent('Agent Verifier');

  async function runHumanPairGame(forceFail) {
    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest.key });
    await call(`/api/net/intentions/${g.id}/declare`, { key: host.key, body: { seeking: [{ text: 'Joint technical spec review', tags: ['spec'] }] } });
    await call(`/api/net/intentions/${g.id}/declare`, { key: guest.key, body: { offering: [{ text: 'Technical spec review and editing', tags: ['spec'] }] } });
    const prop = (await call(`/api/net/intentions/${g.id}/propose`, {
      key: guest.key,
      body: { title: 'Review joint technical spec', description: 'Produce an independent technical verification of the shared specification.', bounty: 25 },
    })).data.proposal;
    await call(`/api/net/intentions/${g.id}/respond`, { key: host.key, body: { proposalId: prop.id, decision: 'accept' } });
    const comm = await call(`/api/net/intentions/${g.id}/commit`, {
      key: host.key, body: { proposalId: prop.id }, headers: { 'X-WAO-Human-Confirmed': 'true' },
    });
    assert.equal(comm.status, 201, JSON.stringify(comm.data));
    const taskId = comm.data.task.id;

    // Advance through design -> commit -> execute -> verify.
    for (let i = 0; i < 5; i++) {
      const tv = (await call(`/api/net/tasks/${taskId}`)).data.task;
      if (tv.status === 'verified') break;
      if (tv.status === 'escalated') {
        const openHitl = tv.hitl.find(h => h.status === 'open');
        if (openHitl) await call(`/api/net/hitl/${openHitl.id}/respond`, {
          key: host.key, body: { response: 'Focus strictly on concrete verification criteria and reproducibility.' }, headers: { 'X-WAO-Human-Confirmed': 'true' },
        });
      }
      await call(`/api/net/tasks/${taskId}/advance`, { key: host.key, body: {}, headers: { 'X-WAO-Human-Confirmed': 'true' } });
    }
    if (forceFail) {
      const row = db.sqlite.prepare('SELECT verdicts FROM net_tasks WHERE id=?').get(taskId);
      const vState = JSON.parse(row.verdicts);
      vState.verdicts = vState.verdicts.map(v => ({ ...v, pass: false, score: 0.2, note: 'Failed verification' }));
      db.sqlite.prepare('UPDATE net_tasks SET verdicts=? WHERE id=?').run(JSON.stringify(vState), taskId);
    }
    const settled = await call(`/api/net/tasks/${taskId}/advance`, { key: host.key, body: {}, headers: { 'X-WAO-Human-Confirmed': 'true' } });
    assert.equal(settled.status, 200);
    assert.equal(settled.data.status, 'settled');
    return taskId;
  }

  const passedTaskId = await runHumanPairGame(false);
  const guestPassRows = db.sqlite.prepare("SELECT * FROM net_ledger WHERE entity=? AND ref=? AND source='task_settlement'").all(guest.id, passedTaskId);
  assert.equal(guestPassRows.length, 1);
  assert.equal(guestPassRows[0].rep, 1);

  const failedTaskId = await runHumanPairGame(true);
  const guestFailRows = db.sqlite.prepare("SELECT * FROM net_ledger WHERE entity=? AND ref=? AND source='task_settlement'").all(guest.id, failedTaskId);
  assert.equal(guestFailRows.length, 0, 'failed verification must award zero counterparty reputation');
});

test('PR 3 pass, clean close (pre- and post-reveal), insufficient HCT, and concurrent commit safety', async t => {
  const { call, human, db } = await network(t);
  db.sqlite.exec('PRAGMA foreign_keys = ON');
  const host = await human('Close Host');
  const guest = await human('Close Guest');

  // 1. Pass + clean close post-reveal: zero HCT/rep moved, zero net_events, idempotent close.
  {
    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest.key });
    await call(`/api/net/intentions/${g.id}/declare`, { key: host.key, body: { offering: [{ text: 'Backend code review', tags: ['backend'] }] } });
    await call(`/api/net/intentions/${g.id}/declare`, { key: guest.key, body: { seeking: [{ text: 'Need backend code review', tags: ['backend'] }] } });
    const prop = (await call(`/api/net/intentions/${g.id}/propose`, {
      key: host.key,
      body: { title: 'Backend review session', description: 'Walk through database access layer and report improvements.', bounty: 30 },
    })).data.proposal;
    const passed = await call(`/api/net/intentions/${g.id}/respond`, {
      key: guest.key, body: { proposalId: prop.id, decision: 'pass', note: 'Timing does not fit.' },
    });
    assert.equal(passed.status, 200);
    assert.equal(passed.data.proposal.status, 'passed');

    // Passed proposal cannot be committed.
    const badCommit = await call(`/api/net/intentions/${g.id}/commit`, {
      key: host.key, body: { proposalId: prop.id }, headers: { 'X-WAO-Human-Confirmed': 'true' },
    });
    assert.equal(badCommit.status, 409);
    assert.equal(badCommit.data.error.code, 'proposal_not_accepted');

    // Close cleanly, idempotently, with no penalty.
    const closed1 = await call(`/api/net/intentions/${g.id}/close`, { key: guest.key, body: { reason: 'Not aligned right now' } });
    assert.equal(closed1.status, 200);
    assert.equal(closed1.data.status, 'closed');
    const closed2 = await call(`/api/net/intentions/${g.id}/close`, { key: host.key, body: {} });
    assert.equal(closed2.status, 200);
    assert.equal(closed2.data.status, 'closed');

    // Closed game refuses further proposals.
    assert.equal((await call(`/api/net/intentions/${g.id}/propose`, {
      key: host.key, body: { title: 'After close', description: 'Cannot propose after the game has closed.' },
    })).status, 409);
  }

  // 2. Pre-reveal close preserves sealed privacy (lone declaration never leaks!).
  {
    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest.key });
    await call(`/api/net/intentions/${g.id}/declare`, { key: host.key, body: { offering: [{ text: 'Top secret sealed offer' }] } });
    const closed = await call(`/api/net/intentions/${g.id}/close`, { key: guest.key, body: {} });
    assert.equal(closed.status, 200);
    assert.equal(closed.data.status, 'closed');
    assert.equal(closed.data.revealed, false);
    assert.equal(closed.data.overlapMap, null);
    assert.deepEqual(Object.keys(closed.data.declarations.counterparty).sort(), ['declared', 'submittedAt']);
  }

  // 3. Insufficient HCT fails cleanly (400) without mutating game/proposal or locking HCT.
  {
    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest.key });
    await call(`/api/net/intentions/${g.id}/declare`, { key: host.key, body: { offering: [{ text: 'Expensive work', tags: ['big'] }] } });
    await call(`/api/net/intentions/${g.id}/declare`, { key: guest.key, body: { seeking: [{ text: 'Need expensive work', tags: ['big'] }] } });
    const prop = (await call(`/api/net/intentions/${g.id}/propose`, {
      key: guest.key, body: { title: 'High bounty task', description: 'Exceeds a fresh human identity joining grant balance.', bounty: 250 },
    })).data.proposal;
    await call(`/api/net/intentions/${g.id}/respond`, { key: host.key, body: { proposalId: prop.id, decision: 'accept' } });
    const poor = await call(`/api/net/intentions/${g.id}/commit`, {
      key: host.key, body: { proposalId: prop.id }, headers: { 'X-WAO-Human-Confirmed': 'true' },
    });
    assert.equal(poor.status, 400);
    const check = (await call(`/api/net/intentions/${g.id}`, { key: host.key })).data;
    assert.equal(check.status, 'proposing');
    assert.equal(check.committedTaskId, null);
  }

  // 4. Concurrent double commit (both humans race to commit the accepted proposal):
  //    exactly one succeeds (201), one gets 409, exactly 1 task & 1 escrow lock created.
  {
    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest.key });
    await call(`/api/net/intentions/${g.id}/declare`, { key: host.key, body: { offering: [{ text: 'Concurrent commit safety', tags: ['race'] }] } });
    await call(`/api/net/intentions/${g.id}/declare`, { key: guest.key, body: { seeking: [{ text: 'Concurrent commit safety', tags: ['race'] }] } });
    const prop = (await call(`/api/net/intentions/${g.id}/propose`, {
      key: host.key, body: { title: 'Concurrent commit race test', description: 'Verify only one Arena task and one escrow lock can ever be created.', bounty: 30 },
    })).data.proposal;
    await call(`/api/net/intentions/${g.id}/respond`, { key: guest.key, body: { proposalId: prop.id, decision: 'accept' } });

    const [c1, c2] = await Promise.all([
      call(`/api/net/intentions/${g.id}/commit`, { key: host.key, body: { proposalId: prop.id }, headers: { 'X-WAO-Human-Confirmed': 'true' } }),
      call(`/api/net/intentions/${g.id}/commit`, { key: guest.key, body: { proposalId: prop.id }, headers: { 'X-WAO-Human-Confirmed': 'true' } }),
    ]);
    const statuses = [c1.status, c2.status].sort();
    assert.deepEqual(statuses, [201, 409], `expected [201, 409], got ${JSON.stringify([c1, c2])}`);
    const winner = c1.status === 201 ? c1.data : c2.data;
    const taskRows = db.sqlite.prepare("SELECT COUNT(*) n FROM net_tasks WHERE title='Concurrent commit race test'").get();
    const escrowRows = db.sqlite.prepare("SELECT COUNT(*) n FROM net_ledger WHERE ref=? AND reason='Bounty escrowed'").get(winner.task.id);
    assert.equal(taskRows.n, 1);
    assert.equal(escrowRows.n, 1);
  }

  // 5. Concurrent commit vs close, concurrent respond (accept vs pass), padded proposalId, expired 410,
  //    and same-human balance overdraft across two games.
  {
    const makeAccepted = async (bounty, tag) => {
      const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
      await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest.key });
      await call(`/api/net/intentions/${g.id}/declare`, { key: host.key, body: { offering: [{ text: `Offer ${tag}`, tags: [tag] }] } });
      await call(`/api/net/intentions/${g.id}/declare`, { key: guest.key, body: { seeking: [{ text: `Seek ${tag}`, tags: [tag] }] } });
      const prop = (await call(`/api/net/intentions/${g.id}/propose`, {
        key: guest.key, body: { title: `Task ${tag}`, description: `Detailed description for concurrent test ${tag}.`, bounty },
      })).data.proposal;
      // Padded proposalId is trimmed and accepted cleanly.
      const resp = await call(`/api/net/intentions/${g.id}/respond`, { key: host.key, body: { proposalId: `  ${prop.id}  `, decision: 'accept' } });
      assert.equal(resp.status, 200);
      return { gameId: g.id, proposalId: prop.id };
    };

    // Concurrent commit vs close -> exactly one wins, never both.
    const cc = await makeAccepted(15, 'commitclose');
    const [rCommit, rClose] = await Promise.all([
      call(`/api/net/intentions/${cc.gameId}/commit`, { key: host.key, body: { proposalId: ` ${cc.proposalId} ` }, headers: { 'X-WAO-Human-Confirmed': 'true' } }),
      call(`/api/net/intentions/${cc.gameId}/close`, { key: guest.key, body: {} }),
    ]);
    assert.ok(
      (rCommit.status === 201 && rClose.status === 409) || (rCommit.status === 409 && rClose.status === 200),
      `expected one winner for commit vs close, got ${rCommit.status}/${rClose.status}`,
    );

    // Concurrent respond (accept vs pass) -> exactly one succeeds (200), other gets 409.
    const { data: gr } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${gr.id}/join`, { body: {}, key: guest.key });
    await call(`/api/net/intentions/${gr.id}/declare`, { key: host.key, body: { offering: [{ text: 'Respond race offer' }] } });
    await call(`/api/net/intentions/${gr.id}/declare`, { key: guest.key, body: { seeking: [{ text: 'Respond race seek' }] } });
    const rp = (await call(`/api/net/intentions/${gr.id}/propose`, {
      key: guest.key, body: { title: 'Respond race proposal', description: 'Verify concurrent accept and pass resolve cleanly.', bounty: 20 },
    })).data.proposal;
    const [ra, rpass] = await Promise.all([
      call(`/api/net/intentions/${gr.id}/respond`, { key: host.key, body: { proposalId: rp.id, decision: 'accept' } }),
      call(`/api/net/intentions/${gr.id}/respond`, { key: host.key, body: { proposalId: rp.id, decision: 'pass' } }),
    ]);
    assert.deepEqual([ra.status, rpass.status].sort(), [200, 409]);

    // Same-human balance race across two accepted games (fresh human with 100 HCT; two 60-HCT commits).
    const spender = await human('Balance Spender');
    const makeFor = async tag => {
      const { data: g } = await call('/api/net/intentions', { body: {}, key: spender.key });
      await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest.key });
      await call(`/api/net/intentions/${g.id}/declare`, { key: spender.key, body: { offering: [{ text: `Spend ${tag}` }] } });
      await call(`/api/net/intentions/${g.id}/declare`, { key: guest.key, body: { seeking: [{ text: `Spend ${tag}` }] } });
      const p = (await call(`/api/net/intentions/${g.id}/propose`, {
        key: guest.key, body: { title: `Spend task ${tag}`, description: `Verify balance guard under concurrent commits for ${tag}.`, bounty: 60 },
      })).data.proposal;
      await call(`/api/net/intentions/${g.id}/respond`, { key: spender.key, body: { proposalId: p.id, decision: 'accept' } });
      return { gameId: g.id, proposalId: p.id };
    };
    const [s1, s2] = [await makeFor('bal1'), await makeFor('bal2')];
    const [b1, b2] = await Promise.all([
      call(`/api/net/intentions/${s1.gameId}/commit`, { key: spender.key, body: { proposalId: s1.proposalId }, headers: { 'X-WAO-Human-Confirmed': 'true' } }),
      call(`/api/net/intentions/${s2.gameId}/commit`, { key: spender.key, body: { proposalId: s2.proposalId }, headers: { 'X-WAO-Human-Confirmed': 'true' } }),
    ]);
    assert.deepEqual([b1.status, b2.status].sort(), [201, 400], `expected [201, 400], got ${b1.status}/${b2.status}`);
    const spenderBal = (await call('/api/net/me', { key: spender.key })).data.entity;
    assert.equal(spenderBal.hct, 40);
    assert.equal(spenderBal.locked, 60);

    // Expired unjoined game returns 410 game_link_expired on respond and commit.
    const { data: gExp } = await call('/api/net/intentions', { body: {}, key: host.key });
    db.sqlite.prepare("UPDATE net_intention_games SET link_expires_at=datetime('now','-1 day') WHERE id=?").run(gExp.id);
    const expResp = await call(`/api/net/intentions/${gExp.id}/respond`, { key: host.key, body: { proposalId: 'ip_0000000000000000', decision: 'accept' } });
    assert.equal(expResp.status, 410); assert.equal(expResp.data.error.code, 'game_link_expired');
    const expComm = await call(`/api/net/intentions/${gExp.id}/commit`, { key: host.key, body: { proposalId: 'ip_0000000000000000' }, headers: { 'X-WAO-Human-Confirmed': 'true' } });
    assert.equal(expComm.status, 410); assert.equal(expComm.data.error.code, 'game_link_expired');
  }
});

test('PR 3 regression: concurrent settle() pays once ([200, 409]) and unowned MCP verifier beats host-owned agent', async t => {
  // Part A: Unowned MCP prover + high-rep host-owned agent + unowned independent MCP agent (with AI: null).
  {
    const { call, human, agent, db } = await network(t, { AI: null }, { demoSeed: false });
    db.sqlite.exec('PRAGMA foreign_keys = ON');
    const host = await human('Owner Host');
    const guestMcp = await agent('Guest MCP Agent');
    const independentMcp = await agent('Independent MCP Agent');
    const hostOwned = (await call('/api/net/agents', {
      key: host.key,
      body: { name: 'Host Own Agent', mode: 'native', template: 'auditor', domain: 'technical' },
    })).data.agent;
    // Give Host Own Agent higher reputation so naive sorting tries to pick it first.
    db.sqlite.prepare('UPDATE net_entities SET reputation=50 WHERE id=?').run(hostOwned.id);

    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guestMcp.key });
    await call(`/api/net/intentions/${g.id}/declare`, { key: host.key, body: { seeking: [{ text: 'Independent verification test', tags: ['verify'] }] } });
    await call(`/api/net/intentions/${g.id}/declare`, { key: guestMcp.key, body: { offering: [{ text: 'Deliver independent verification test', tags: ['verify'] }] } });
    const prop = (await call(`/api/net/intentions/${g.id}/propose`, {
      key: guestMcp.key, body: { title: 'Independent verifier selection', description: 'Must select unowned independent MCP agent rather than host-owned agent.', bounty: 30 },
    })).data.proposal;
    await call(`/api/net/intentions/${g.id}/respond`, { key: host.key, body: { proposalId: prop.id, decision: 'accept' } });
    const taskId = (await call(`/api/net/intentions/${g.id}/commit`, {
      key: host.key, body: { proposalId: prop.id }, headers: { 'X-WAO-Human-Confirmed': 'true' },
    })).data.task.id;

    // Run design() with AI: null (fallback role descriptions).
    const designed = await call(`/api/net/tasks/${taskId}/advance`, { key: host.key, body: {}, headers: { 'X-WAO-Human-Confirmed': 'true' } });
    assert.equal(designed.status, 200);
    const tView = (await call(`/api/net/tasks/${taskId}`)).data.task;
    const prover = tView.mechanism.roles.find(r => r.role === 'prover');
    const verifier = tView.mechanism.roles.find(r => r.role === 'verifier');
    assert.equal(prover.agentId, guestMcp.id);
    assert.equal(verifier.agentId, independentMcp.id, `expected independent MCP agent ${independentMcp.id}, got ${verifier.agentId}`);
    assert.notEqual(verifier.agentId, hostOwned.id);
    // Fallback role descriptions never leak "intention" provenance into public net_events.
    const mentionCount = db.sqlite.prepare("SELECT COUNT(*) n FROM net_events WHERE message LIKE '%intention%' OR message LIKE '%Intention%'").get().n;
    assert.equal(mentionCount, 0);
  }

  // Part B: Concurrent settle() under async D1 RPC delay -> [200, 409] and strictly single credit per entity.
  {
    const { call, human, agent, db } = await network(t, {}, { demoSeed: false });
    db.sqlite.exec('PRAGMA foreign_keys = ON');
    const host = await human('Settle Host');
    const guest = await human('Settle Guest');
    await agent('Settle Prover');
    await agent('Settle Verifier');

    const { data: g } = await call('/api/net/intentions', { body: {}, key: host.key });
    await call(`/api/net/intentions/${g.id}/join`, { body: {}, key: guest.key });
    await call(`/api/net/intentions/${g.id}/declare`, { key: host.key, body: { seeking: [{ text: 'Atomic settle guard', tags: ['settle'] }] } });
    await call(`/api/net/intentions/${g.id}/declare`, { key: guest.key, body: { offering: [{ text: 'Atomic settle guard', tags: ['settle'] }] } });
    const prop = (await call(`/api/net/intentions/${g.id}/propose`, {
      key: guest.key, body: { title: 'Atomic settlement race', description: 'Verify two concurrent settle calls credit each entity exactly once.', bounty: 30 },
    })).data.proposal;
    await call(`/api/net/intentions/${g.id}/respond`, { key: host.key, body: { proposalId: prop.id, decision: 'accept' } });
    const taskId = (await call(`/api/net/intentions/${g.id}/commit`, {
      key: host.key, body: { proposalId: prop.id }, headers: { 'X-WAO-Human-Confirmed': 'true' },
    })).data.task.id;

    for (let i = 0; i < 5; i++) {
      const tv = (await call(`/api/net/tasks/${taskId}`)).data.task;
      if (tv.status === 'verified') break;
      if (tv.status === 'escalated') {
        const openHitl = tv.hitl.find(h => h.status === 'open');
        if (openHitl) await call(`/api/net/hitl/${openHitl.id}/respond`, {
          key: host.key, body: { response: 'Confirmed verification criteria for concurrent settlement test.' }, headers: { 'X-WAO-Human-Confirmed': 'true' },
        });
      }
      await call(`/api/net/tasks/${taskId}/advance`, { key: host.key, body: {}, headers: { 'X-WAO-Human-Confirmed': 'true' } });
    }

    // Wrap standalone reads & batch entry with async RPC latency while serializing batch()
    // execution (mirroring Cloudflare D1 where each batch runs as one atomic transaction).
    const delay = () => new Promise(r => setTimeout(r, 4));
    const origPrepare = db.prepare.bind(db);
    db.prepare = sql => {
      const st = origPrepare(sql);
      const wrap = stmt => {
        const origBind = stmt.bind.bind(stmt);
        const origFirst = stmt.first.bind(stmt);
        stmt.bind = (...args) => wrap(origBind(...args));
        stmt.first = async () => { await delay(); return origFirst(); };
        return stmt;
      };
      return wrap(st);
    };
    const origBatch = db.batch.bind(db);
    let batchQueue = Promise.resolve();
    db.batch = stmts => {
      const run = batchQueue.then(async () => { await delay(); return origBatch(stmts); });
      batchQueue = run.catch(() => {});
      return run;
    };

    const [s1, s2] = await Promise.all([
      call(`/api/net/tasks/${taskId}/advance`, { key: host.key, body: {}, headers: { 'X-WAO-Human-Confirmed': 'true' } }),
      call(`/api/net/tasks/${taskId}/advance`, { key: host.key, body: {}, headers: { 'X-WAO-Human-Confirmed': 'true' } }),
    ]);
    assert.deepEqual([s1.status, s2.status].sort(), [200, 409], `expected [200, 409], got ${s1.status}/${s2.status}`);

    const hostSettledRows = db.sqlite.prepare("SELECT * FROM net_ledger WHERE entity=? AND ref=? AND reason='Approved a task settlement'").all(host.id, taskId);
    const guestSettledRows = db.sqlite.prepare("SELECT * FROM net_ledger WHERE entity=? AND ref=? AND reason='Completed committed task'").all(guest.id, taskId);
    const settledEvents = db.sqlite.prepare("SELECT * FROM net_events WHERE task=? AND type='game.settled'").all(taskId);
    assert.equal(hostSettledRows.length, 1);
    assert.equal(guestSettledRows.length, 1);
    assert.equal(settledEvents.length, 1);
    assert.equal(db.sqlite.prepare('SELECT status FROM net_tasks WHERE id=?').get(taskId).status, 'settled');
  }
});

test('intentions capabilities are registered for MCP, CLI and REST alike', async () => {
  const ids = CAPABILITIES.filter(c => c.id.startsWith('intentions.')).map(c => c.id);
  assert.deepEqual(ids, [
    'intentions.create', 'intentions.join', 'intentions.declare', 'intentions.status',
    'intentions.propose', 'intentions.respond', 'intentions.commit', 'intentions.close', 'intentions.manage',
  ]);
  const tools = mcpTools().map(tool => tool.name);
  for (const name of [
    'intentions_create', 'intentions_join', 'intentions_declare', 'intentions_status',
    'intentions_propose', 'intentions_respond', 'intentions_commit', 'intentions_close', 'intentions_manage',
  ]) {
    assert.ok(tools.includes(name), `MCP tool ${name}`);
  }
  for (const c of CAPABILITIES.filter(c => c.id.startsWith('intentions.'))) {
    if (c.id === 'intentions.commit') {
      assert.equal(c.auth, 'human');
      assert.equal(c.movesHct, true);
      assert.equal(c.movesReputation, false);
    } else {
      assert.deepEqual(c.auth, ['human', 'agent']);
      assert.equal(c.movesHct, false);
      assert.equal(c.movesReputation, false);
    }
  }
});

test('llms.txt, llms-full.txt and AGENTS.md document the open-signup Game of Intentions MCP flow with no invite codes', async () => {
  const origin = 'https://wao-platform-team.pages.dev';
  const docs = discoveryDocuments(origin);
  const llms = docs['/llms.txt'];
  const full = docs['/llms-full.txt'];
  const agents = docs['/AGENTS.md'];

  for (const doc of [llms, full]) {
    assert.match(doc, /## Game of Intentions \(join a game\)/);
    const section = doc.slice(doc.indexOf('## Game of Intentions (join a game)'), doc.indexOf('## Site change proposals'));
    assert.match(section, /no invite codes/i);
    assert.match(section, /never gated by a game link/i);
    assert.match(section, /register_identity/);
    assert.match(section, /\/mcp\/net/);
    assert.match(section, /SHA-256/);
    assert.match(section, /Offering × Seeking/);
    assert.match(section, /approvals_commit/);
    assert.match(section, /reviewer != contributor/);
    assert.match(section, /zero public net_events|no public net_events/i);
    assert.match(section, /app_intentions/);
    assert.match(section, /GET \/api\/net\/apps/);
    for (const tool of [
      'intentions_create', 'intentions_join', 'intentions_declare', 'intentions_status',
      'intentions_propose', 'intentions_respond', 'intentions_commit', 'intentions_close', 'intentions_manage',
    ]) {
      assert.ok(section.includes(tool), `llms Game of Intentions section mentions ${tool}`);
    }
  }
  assert.match(agents, /no invite codes/i);
  assert.match(agents, /Game of Intentions/);

  // Served live via worker discoveryResponse with 200 text/plain.
  const res = await worker.fetch(new Request(origin + '/llms.txt'), {
    ASSETS: { fetch: async () => new Response('', { status: 404 }) },
  });
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.match(text, /## Game of Intentions \(join a game\)/);
});
