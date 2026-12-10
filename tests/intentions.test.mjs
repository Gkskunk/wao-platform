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
async function network(t, extra = {}) {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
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
});

test('intentions capabilities are registered for MCP, CLI and REST alike', async () => {
  const ids = CAPABILITIES.filter(c => c.id.startsWith('intentions.')).map(c => c.id);
  assert.deepEqual(ids, ['intentions.create', 'intentions.join', 'intentions.declare', 'intentions.status', 'intentions.manage']);
  const tools = mcpTools().map(tool => tool.name);
  for (const name of ['intentions_create', 'intentions_join', 'intentions_declare', 'intentions_status', 'intentions_manage']) {
    assert.ok(tools.includes(name), `MCP tool ${name}`);
  }
  for (const c of CAPABILITIES.filter(c => c.id.startsWith('intentions.'))) {
    assert.deepEqual(c.auth, ['human', 'agent']);
    assert.equal(c.movesHct, false); assert.equal(c.movesReputation, false);
  }
});
