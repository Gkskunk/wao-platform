import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const humanKey = 'a'.repeat(64);
let browser, server, base;
const entity = multiplier => ({ id: 'h_test', kind: 'human', name: 'Human Test', fingerprint: 'f'.repeat(64), domain: 'technical', hct: 100, locked: 0, reputation: multiplier === 1.048 ? 10 : 16.4, multiplier });
const hitl = () => ({ id: 'hitl-1', task: 'task-1', agent: 'agent-1', agentName: 'Verifier', domain: 'technical', title: 'Resolve an ethical question', prompt: 'Provide human judgment with adequate context.', confidence: .8, threshold: .75, bounty: 4, repBoost: 2, trigger: 'ethical', status: 'open', created: '2026-12-01T10:00:00Z', grade: null, context: '', missing: '', reasoning: '' });
const proposal = id => ({ id, title: 'Proposal ' + id, body: 'Should the network adopt this parameter?', domain: 'technical', kind: 'parameter', closed: false, closesAt: '2027-01-01 00:00:00', totalPower: 1, leading: 'yes', domainSplit: { technical: 1, hardware: 0, education: 0, community: 0 }, options: [{ id: 'yes', label: 'Yes', power: 1, voters: 1, humans: 1, agents: 0 }, { id: 'no', label: 'No', power: 0, voters: 0, humans: 0, agents: 0 }] });
before(async () => {
  const result = await build({ stdin: { contents: `import React, {useState,useEffect} from 'react'; import {createRoot} from 'react-dom/client'; import {Network} from './team/netview'; function Root(){const [hash,setHash]=useState(location.hash); useEffect(()=>{const sync=()=>setHash(location.hash);addEventListener('hashchange',sync);return()=>removeEventListener('hashchange',sync)},[]);return <Network route={hash.replace(/^#\\/net\\/?/,'')}/>};createRoot(document.getElementById('root')).render(<Root/>);`, resolveDir: root, loader: 'tsx' }, bundle: true, write: false, jsx: 'automatic', loader: { '.css': 'empty' } });
  const javascript = result.outputFiles[0].text;
  const css = readFileSync(join(root, 'team/team.css'), 'utf8') + readFileSync(join(root, 'team/network.css'), 'utf8');
  server = createServer((req, res) => {
    if (req.url === '/test.js') { res.setHeader('Content-Type', 'text/javascript'); return res.end(javascript); }
    res.setHeader('Content-Type', 'text/html'); res.end(`<!doctype html><html lang="en"><head><title>Network test</title><style>${css}</style></head><body><main style="max-width:1200px;margin:auto;padding:16px"><div id="root"></div></main><script src="/test.js"></script></body></html>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); base = 'http://127.0.0.1:' + server.address().port;
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); await new Promise(resolve => server?.close(resolve)); });
async function pageFor({ signedIn = true, width = 1280, failTasks = false, approval = false, expiresAt = new Date(Date.now() + 300_000).toISOString(), dashboard = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 } });
  const page = await context.newPage(); const calls = []; let mult = 1.048, request = hitl(), approvalState = 'prepared';
  if (signedIn) await page.addInitScript(({ humanKey }) => localStorage.setItem('wao-net-identity', JSON.stringify({ id: 'h_test', key: humanKey, name: 'Human Test', fingerprint: 'f'.repeat(64) })), { humanKey });
  await page.route('**/auth/providers', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ google: true, github: true, directSignup: true }) }));
  await page.route('**/api/net/**', async route => {
    const req = route.request(); const path = new URL(req.url()).pathname.replace('/api/net', '');
    const call = { path, method: req.method(), headers: req.headers(), body: req.postDataJSON() }; calls.push(call);
    let data, status = 200;
    if (path === '/me') data = { entity: entity(mult), ledger: [], agents: [] };
    else if (dashboard && (path === '/overview' || path === '/telemetry')) {
      const telemetry = {simulated:true,at:'2026-12-01T18:00:00Z',nodes:[{id:'maintenance-fixture',status:'maintenance',site:'Synthetic site',gpu:'Fixture GPU',gpuUtil:.1,cpuUtil:.1,tempC:40,throughput:0,powerKw:.2}],throughput:0,capacity:100,utilization:0,hctPerHour:0,yieldApr:0};
      data = path === '/telemetry' ? telemetry : {counts:{agents:0,humans:1,activeGames:0,settledGames:0,openHitl:0,apps:0,hctSupply:100,avgRep:0,daughters:0},reputationIndex:0,reputationHistory:[{day:'2026-12-01',index:0,hct:100}],telemetry,recent:[],active:[]};
    }
    else if (path === '/hitl') data = { requests: [request] };
    else if (path === '/hitl/hitl-1/respond') { request = { ...request, status: 'resolved', grade: .9, feedback: 'Useful answer', response: call.body.response, responderName: 'Human Test' }; data = { grade: .9, feedback: 'Useful answer', reputation: 2, hct: 4 }; }
    else if (path === '/proposals') data = { proposals: [proposal('p1'), proposal('p2')] };
    else if (/\/proposals\/p\d\/vote/.test(path)) { mult = 1.076; data = { power: 4.304 }; }
    else if (path === '/leaderboard') data = { humans: [], agents: [] };
    else if (path === '/entities') data = { entities: [] };
    else if (path === '/tasks') { if (failTasks) { status = 503; data = { error: { code: 'unavailable', message: 'Games temporarily unavailable.' } }; } else data = { tasks: [] }; }
    else if (path === '/apps') data = { apps: [], services: [] };
    else if (approval && path === '/approvals/11111111-1111-4111-8111-111111111111') data = { approvalId: '11111111-1111-4111-8111-111111111111', expiresAt, state: approvalState, sandbox: 'network-ui-run', action: { capability: 'proposals.vote', method: 'POST', path: '/api/net/proposals/p1/vote', input: { option: 'yes', tokens: 16 }, preparedBy: { id: 'h_test', owner: 'h_test', kind: 'human' } } };
    else if (approval && path.endsWith('/confirm')) { approvalState = 'confirmed'; data = { approvalToken: 'one-use-test-token' }; }
    else if (approval && path.endsWith('/commit')) { approvalState = 'done'; data = { power: 4.3 }; }
    else { status = 404; data = { error: { code: 'not_found', message: 'Record not found.' } }; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  return { page, calls, close: () => context.close() };
}
async function visible(locator) { await locator.waitFor({ state: 'visible' }); }

test('unknown route is NotFound before any network loader runs', async () => {
  const f = await pageFor(); try { await f.page.goto(base + '/?sandbox=network-ui-run#/net/does-not-exist'); await visible(f.page.locator('[data-entity="not-found"]')); assert.equal(f.calls.length, 0); assert.match(await f.page.title(), /Page not found/); for (const href of ['#/', '#/net', '#/connect', '/llms.txt']) assert.equal(await f.page.locator(`[href="${href}"]`).count(), 1); } finally { await f.close(); }
});
test('blank identity/key forms show visible alerts, native dialog traps focus and restores it', async () => {
  const f = await pageFor({ signedIn: false }); try {
    await f.page.goto(base + '/#/net/agents'); const opener = f.page.locator('[data-action="open-identity"]'); await opener.click();
    assert.equal(await f.page.locator('dialog[open]').count(), 1);
    for (let i = 0; i < 12; ++i) { await f.page.keyboard.press('Tab'); assert.equal(await f.page.evaluate(() => !!document.activeElement?.closest('dialog[open]')), true); }
    await f.page.locator('[data-action="create-identity"]').click(); await visible(f.page.getByRole('alert')); assert.match(await f.page.getByRole('alert').textContent(), /Display name/);
    await f.page.getByRole('tab', { name: 'I have a key' }).click(); await f.page.locator('[data-action="import-identity"]').click(); assert.match(await f.page.getByRole('alert').textContent(), /64-character/);
    assert.equal(f.calls.filter(c => c.method === 'POST').length, 0);
    await f.page.keyboard.press('Escape'); await f.page.waitForFunction(() => document.activeElement?.getAttribute('data-action') === 'open-identity');
  } finally { await f.close(); }
});
test('HITL route displays correct confidence and refreshes counters immediately after answering', async () => {
  const f = await pageFor(); try {
    await f.page.goto(base + '/?sandbox=network-ui-run#/net/market'); const card = f.page.locator('[data-action="open-hitl"]'); await card.click(); await visible(f.page.getByRole('dialog'));
    assert.match(await f.page.title(), /Resolve an ethical question/); assert.match(await f.page.getByRole('dialog').textContent(), /0.80 ≥ 0.75/); assert.match(await f.page.getByRole('dialog').textContent(), /meets threshold/);
    await f.page.getByLabel('Your answer', { exact: true }).fill('Check the source evidence and obtain explicit human consent.'); await f.page.locator('[data-action="respond-hitl"]').click();
    assert.equal(f.calls.filter(c => c.path.endsWith('/respond')).length, 0); await f.page.getByRole('alertdialog').locator('[data-action="confirm-action"]').click();
    await visible(f.page.getByText('Useful answer', { exact: false }));
    await f.page.waitForFunction(() => document.querySelector('[data-entity="hitl-column"][data-id="game"] [data-action="hitl-count"]')?.textContent === '0' && document.querySelector('[data-entity="hitl-column"][data-id="resolved"] [data-action="hitl-count"]')?.textContent === '1');
    const post = f.calls.find(c => c.path.endsWith('/respond')); assert.equal(post.headers['x-wao-human-confirmed'], 'true'); assert.equal(post.headers['x-wao-sandbox'], 'network-ui-run'); assert.ok(post.headers['idempotency-key']);
    await f.page.locator('[data-action="close-hitl"]').click(); await f.page.waitForFunction(() => document.activeElement?.getAttribute('data-action') === 'open-hitl');
  } finally { await f.close(); }
});
test('governance refetches one current identity multiplier for every proposal after a vote', async () => {
  const f = await pageFor(); try {
    await f.page.goto(base + '/?sandbox=network-ui-run#/net/gov'); await visible(f.page.locator('[data-entity="identity-multiplier"]')); await f.page.waitForFunction(() => [...document.querySelectorAll('[data-entity="vote-power"]')].every(e => e.textContent.includes('1.048')));
    assert.equal(f.calls.filter(c => c.path === '/me').length, 1, 'one current identity source for all proposal cards');
    assert.equal(await f.page.getByText('1.0 power · 1 voter', { exact: true }).count(), 2); assert.doesNotMatch(await f.page.locator('[data-entity="proposal"]').first().textContent(), /1 voters/);
    await f.page.locator('[data-action="cast-vote"]').first().click(); assert.equal(f.calls.filter(c => c.path.endsWith('/vote')).length, 0); await f.page.getByRole('alertdialog').locator('[data-action="confirm-action"]').click();
    await f.page.waitForFunction(() => [...document.querySelectorAll('[data-entity="vote-power"]')].every(e => e.textContent.includes('1.076'))); assert.equal(await f.page.locator('[data-entity="vote-power"]').count(), 2);
    await f.page.locator('[data-action="open-proposal"]').first().click();
    await f.page.waitForFunction(() => location.hash === '#/net/gov/p1' && document.querySelectorAll('[data-entity="proposal"]').length === 1 && document.title.includes('Proposal p1'));
    assert.equal(await f.page.locator('[data-entity="proposal"]').count(), 1); assert.match(await f.page.title(), /Proposal p1/);
  } finally { await f.close(); }
});
for (const width of [360, 600, 768, 1280]) test(`all network navigation destinations remain visible at ${width}px`, async () => {
  const f = await pageFor({ width }); try { await f.page.goto(base + '/#/net/agents'); await visible(f.page.getByRole('navigation', { name: 'Network' })); const boxes = await f.page.locator('.net-nav a').evaluateAll(links => links.map(a => { const r = a.getBoundingClientRect(); return { text: a.textContent, x: r.x, right: r.right, width: r.width, y: r.y }; })); assert.equal(boxes.length, 7); for (const box of boxes) { assert.ok(box.x >= 0 && box.right <= width, JSON.stringify(box)); assert.ok(box.width > 0); } if (width <= 768) assert.ok(new Set(boxes.map(b => b.y)).size > 1, 'visible wrap affordance'); assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); } finally { await f.close(); }
});
test('Arena shows empty and failed-list states rather than infinite loading', async () => {
  const empty = await pageFor(); try { await empty.page.goto(base + '/#/net/arena'); await visible(empty.page.getByText('No games yet. Submit a task to begin.')); assert.equal(await empty.page.getByText('Loading games…').count(), 0); } finally { await empty.close(); }
  const failed = await pageFor({ failTasks: true }); try { await failed.page.goto(base + '/#/net/arena'); await visible(failed.page.getByText('Games temporarily unavailable.', { exact: false })); assert.equal(await failed.page.getByText('Loading games…').count(), 0); } finally { await failed.close(); }
});
test('unknown market/gov/detail IDs recover with real NotFound titles', async () => {
  const f = await pageFor(); try { for (const route of ['market/missing', 'gov/missing', 'arena/missing', 'agents/missing']) { await f.page.goto(base + '/#/net/' + route); await visible(f.page.locator('[data-entity="not-found"]')); assert.match(await f.page.title(), /Page not found/); } } finally { await f.close(); }
});
test('expired approval offers neither confirmation nor commit and sends no POST', async () => {
  const f = await pageFor({ approval: true, expiresAt: new Date(Date.now() - 60_000).toISOString() });
  try {
    await f.page.goto(base + '/?sandbox=network-ui-run#/net/approvals/11111111-1111-4111-8111-111111111111');
    await visible(f.page.getByRole('alert').filter({ hasText: 'This approval expired' }));
    assert.equal(await f.page.locator('[data-action="confirm-approval"],[data-action="commit-approval"]').count(), 0);
    assert.equal(f.calls.filter(c => c.method === 'POST').length, 0);
  } finally { await f.close(); }
});

test('approval review never auto-confirms; explicit human confirmation precedes exactly one commit', async () => {
  const f = await pageFor({ approval: true }); try {
    await f.page.goto(base + '/?sandbox=network-ui-run#/net/approvals/11111111-1111-4111-8111-111111111111'); await visible(f.page.locator('[data-action="confirm-approval"]')); assert.equal(f.calls.filter(c => c.method === 'POST').length, 0);
    assert.match(await f.page.locator('[data-entity="approval"]').textContent(), /proposals.vote/); await f.page.locator('[data-action="confirm-approval"]').click(); assert.equal(f.calls.filter(c => c.method === 'POST').length, 0); await f.page.getByRole('alertdialog').locator('[data-action="confirm-action"]').click(); await visible(f.page.locator('[data-action="commit-approval"]'));
    await f.page.locator('[data-action="commit-approval"]').click(); await f.page.getByRole('alertdialog').locator('[data-action="confirm-action"]').click(); await visible(f.page.getByText('Approved action completed'));
    assert.equal(f.calls.filter(c => c.path.endsWith('/confirm')).length, 1); assert.equal(f.calls.filter(c => c.path.endsWith('/commit')).length, 1); for (const call of f.calls.filter(c => c.method === 'POST')) { assert.equal(call.headers['x-wao-human-confirmed'], 'true'); assert.equal(call.headers['x-wao-sandbox'], 'network-ui-run'); }
  } finally { await f.close(); }
});

test('hash-only approval sandbox is retained after navigation and on every fetch', async () => {
  const f = await pageFor(); try {
    await f.page.goto(base + '/#/net/agents?sandbox=network-ui-run'); await visible(f.page.locator('[data-action="net-nav-market"]')); await f.page.waitForFunction(() => new URLSearchParams(location.search).get('sandbox') === 'network-ui-run');
    await f.page.locator('[data-action="net-nav-market"]').click(); await visible(f.page.locator('[data-action="open-hitl"]'));
    for (const call of f.calls) { assert.equal(call.headers['x-wao-sandbox'], 'network-ui-run'); assert.ok(call.headers['x-wao-sandbox-owner']?.length >= 16); }
  } finally { await f.close(); }
});

test('Agent Hub tablist has only valid tab children and programmatic labels', async () => {
  const f = await pageFor(); try {
    await f.page.goto(base + '/#/net/agents'); await visible(f.page.getByRole('tablist', { name: 'Agent hub actions' }));
    await f.page.addScriptTag({ content: readFileSync(fileURLToPath(import.meta.resolve('axe-core')), 'utf8') });
    const violations = await f.page.evaluate(async () => (await axe.run(document, { runOnly: { type: 'rule', values: ['aria-required-children', 'aria-valid-attr-value', 'label'] } })).violations);
    assert.deepEqual(violations, []);
  } finally { await f.close(); }
});


test('workspace-owner approval UI uses an explicit in-memory key without replacing network identity or auto-approving', async () => {
  const f = await pageFor(); const wid = '22222222-2222-4222-8222-222222222222', ownerKey = 'b'.repeat(64), aid = '11111111-1111-4111-8111-111111111111'; let state = 'prepared';
  const workspaceExpiry = new Date(Date.now() + 300_000).toISOString();
  try {
    await f.page.addInitScript(({wid,ownerKey}) => localStorage.setItem('wao-workspaces', JSON.stringify([{id:wid,key:ownerKey,name:'Approval fixture workspace',backedUp:true}])), {wid,ownerKey});
    await f.page.route('**/api/net/approvals/**', async route => {
      const req = route.request(), path = new URL(req.url()).pathname.replace('/api/net',''); const call = {path,method:req.method(),headers:req.headers(),body:req.postDataJSON()};f.calls.push(call);
      if (call.headers.authorization !== 'Bearer '+ownerKey) return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({error:{code:'forbidden',message:'Only this workspace owner can review the approval.'}})});
      let data = {approvalId:aid,expiresAt:workspaceExpiry,state,sandbox:'network-ui-run',action:{capability:'workspaces.rotate',method:'POST',path:'/api/workspaces/'+wid+'/connect/rotate',input:{},preparedBy:{id:wid,owner:wid,kind:'human'}}};
      if(path.endsWith('/confirm')){state='confirmed';data={approvalToken:'c'.repeat(64)}}
      if(path.endsWith('/commit')){state='done';data={connectUrl:'https://fixture.invalid/mcp/workspaces/'+wid+'/new-token'}}
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
    });
    await f.page.goto(base+'/?sandbox=network-ui-run#/net/approvals/'+aid);await visible(f.page.getByRole('alert'));
    await f.page.getByText('Use a workspace owner key',{exact:true}).click();
    await f.page.getByLabel('Workspace owner key',{exact:true}).fill('invalid');await f.page.locator('[data-action="load-workspace-approval"]').click();assert.match(await f.page.locator('[data-entity="approval"]').textContent(),/64-character workspace owner key/);
    await f.page.getByLabel('Saved workspace',{exact:true}).selectOption(wid);await f.page.locator('[data-action="load-workspace-approval"]').click();
    await f.page.waitForFunction(()=>document.querySelector('[data-action="confirm-approval"]')?.disabled === false);
    assert.equal(f.calls.filter(c=>c.method==='POST').length,0);assert.match(await f.page.locator('[data-entity="approval"]').textContent(),/workspaces.rotate/);
    await f.page.addScriptTag({content:readFileSync(fileURLToPath(import.meta.resolve('axe-core')),'utf8')});
    const violations=await f.page.evaluate(async()=> (await axe.run(document)).violations.filter(v=>['serious','critical'].includes(v.impact)));assert.deepEqual(violations,[]);
    await f.page.locator('[data-action="confirm-approval"]').click();assert.equal(f.calls.filter(c=>c.method==='POST').length,0);await f.page.getByRole('alertdialog').locator('[data-action="confirm-action"]').click();await visible(f.page.locator('[data-action="commit-approval"]'));
    await f.page.locator('[data-action="commit-approval"]').click();await f.page.getByRole('alertdialog').locator('[data-action="confirm-action"]').click();await visible(f.page.getByText('Approved action completed'));
    for(const call of f.calls.filter(c=>c.path.startsWith('/approvals/')&&c.headers.authorization==='Bearer '+ownerKey)){assert.equal(call.headers['x-wao-sandbox'],'network-ui-run');if(call.method==='POST'){assert.equal(call.headers['x-wao-human-confirmed'],'true');assert.ok(call.headers['idempotency-key'])}}
    assert.equal(f.calls.filter(c=>c.path.endsWith('/confirm')).length,1);assert.equal(f.calls.filter(c=>c.path.endsWith('/commit')).length,1);
    assert.equal(await f.page.evaluate(()=>JSON.parse(localStorage.getItem('wao-net-identity')).key),humanKey);
  }finally{await f.close()}
});


for(const width of [360,1280])test(`maintenance node text remains readable with no serious/critical axe findings at ${width}px`,async()=>{
  const f=await pageFor({width,dashboard:true});try{
    await f.page.goto(base+'/?sandbox=network-ui-run#/net');await visible(f.page.getByRole('heading',{name:'Hardware nodes'}));assert.match(await f.page.getByRole('main').textContent(),/maintenance/);
    await f.page.addScriptTag({content:readFileSync(fileURLToPath(import.meta.resolve('axe-core')),'utf8')});
    const violations=await f.page.evaluate(async()=> (await axe.run(document)).violations.filter(v=>['serious','critical'].includes(v.impact)));assert.deepEqual(violations,[]);
  }finally{await f.close()}
});

test('Game of Intentions: open-signup landing (no invite codes) -> join -> sealed declare -> reveal overlap -> propose -> confirmed commit', async () => {
  const gameId = 'gi_0123456789abcdef0123456789abcdef';
  const commitHash = 'b'.repeat(64);
  const hostHash = 'c'.repeat(64);
  const pairId = 'host:o1<->guest:s1';
  const baseMeta = () => ({
    id: gameId, host: 'h_host', hostName: 'Ada Host', guest: null, guestName: null, role: 'guest',
    joinLink: base + '/#/net/intentions/' + gameId, linkExpiresAt: '2027-01-15T00:00:00Z', linkRevoked: false,
    joinedAt: null, revealed: false, revealedAt: null, overlapMap: null, proposals: [], committedTaskId: null,
    createdAt: '2026-12-10T10:00:00Z', updatedAt: '2026-12-10T10:00:00Z',
  });
  let joined = false;
  let stage = 'open'; // open -> declared -> revealed -> proposed -> accepted -> committed
  let myDecl = null;
  let proposals = [];
  let committedTaskId = null;

  const makeGame = () => {
    const g = { ...baseMeta(), guest: 'h_test', guestName: 'Invited Guest', joinedAt: '2026-12-10T10:05:00Z', status: stage === 'proposed' || stage === 'accepted' ? 'proposing' : stage, proposals, committedTaskId };
    if (stage === 'open') {
      g.declarations = {
        mine: { identity: 'h_test', name: 'Invited Guest', role: 'guest', declared: false, submittedAt: null },
        counterparty: { declared: true, submittedAt: '2026-12-10T10:02:00Z' },
      };
    } else if (stage === 'declared') {
      g.declarations = {
        mine: { identity: 'h_test', name: 'Invited Guest', role: 'guest', declared: true, submittedAt: '2026-12-10T10:06:00Z', commitmentHash: commitHash, ...myDecl },
        counterparty: { declared: false, submittedAt: null },
      };
    } else {
      g.revealed = true;
      g.revealedAt = '2026-12-10T10:07:00Z';
      const hostDecl = {
        identity: 'h_host', name: 'Ada Host', role: 'host', declared: true, submittedAt: '2026-12-10T10:02:00Z', commitmentHash: hostHash,
        seeking: [{ id: 's1', text: 'Playwright accessibility review', tags: ['playwright', 'a11y'], stake: null }],
        offering: [{ id: 'o1', text: 'Cloudflare D1 security audit', tags: ['cloudflare-d1', 'security'], stake: '40 HCT' }],
        stakes: 'Escrow via Arena.',
      };
      const guestDecl = { identity: 'h_test', name: 'Invited Guest', role: 'guest', declared: true, submittedAt: '2026-12-10T10:06:00Z', commitmentHash: commitHash, ...myDecl };
      g.declarations = { mine: guestDecl, counterparty: hostDecl, host: hostDecl, guest: guestDecl };
      g.overlapMap = {
        algorithm: 'deterministic-v1',
        weights: { offeringSeeking: 1, sharedSeeking: 0.6 },
        summary: { totalOpportunities: 1, offeringSeekingCount: 1, hostOffersGuestSeeksCount: 1, guestOffersHostSeeksCount: 0, sharedSeekingCount: 0, bidirectionalValue: false, topScore: 95 },
        opportunities: [{
          rank: 1, pairId, matchType: 'host_offers_guest_seeks', score: 95,
          hostItem: { id: 'o1', bucket: 'offering', text: 'Cloudflare D1 security audit', tags: ['cloudflare-d1', 'security'], stake: '40 HCT' },
          guestItem: { id: 's1', bucket: 'seeking', text: 'Need a Cloudflare D1 security audit', tags: ['cloudflare-d1', 'security'], stake: '40 HCT' },
          breakdown: { matchType: 'host_offers_guest_seeks', typeWeight: 1, tagWeight: 0.6, keywordWeight: 0.4, tagScore: 1, keywordScore: 0.72, combinedSimilarity: 0.89, stakeState: 'both', stakeBonus: 5, matchedTags: ['cloudflare-d1', 'security'], matchedKeywords: ['cloudflare', 'd1', 'security', 'audit'] },
          explanation: 'Ada Host offers what Invited Guest seeks (score 95/100; tags: cloudflare-d1, security; both sides noted stakes).',
        }],
      };
    }
    return g;
  };

  for (const width of [360, 1280]) {
    const f = await pageFor({ signedIn: false, width });
    try {
      await f.page.goto(base + '/#/net/intentions/' + gameId);
      await visible(f.page.locator('[data-entity="intentions-landing"]'));
      assert.equal(await f.page.locator('input[name="invite"]').count(), 0, 'Game of Intentions landing must never show an invite-code field');
      assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `no horizontal overflow at ${width}px`);
      await f.page.addScriptTag({ content: readFileSync(fileURLToPath(import.meta.resolve('axe-core')), 'utf8') });
      const landingViolations = await f.page.evaluate(async () => (await axe.run(document)).violations.filter(v => ['serious', 'critical'].includes(v.impact)));
      assert.deepEqual(landingViolations, []);
    } finally { await f.close(); }
  }

  const f = await pageFor({ signedIn: false, width: 1280 });
  try {
    await f.page.route('**/api/net/identity', async route => {
      const req = route.request(); const body = req.postDataJSON();
      f.calls.push({ path: '/identity', method: req.method(), headers: req.headers(), body });
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: 'h_test', key: humanKey, fingerprint: 'f'.repeat(64), kind: 'human' }) });
    });
    await f.page.route(`**/api/net/intentions/${gameId}**`, async route => {
      const req = route.request(); const path = new URL(req.url()).pathname.replace('/api/net', '');
      const call = { path, method: req.method(), headers: req.headers(), body: req.postDataJSON() }; f.calls.push(call);
      if (path === `/intentions/${gameId}` && req.method() === 'GET') {
        if (!joined) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'not_found', message: 'Game not found.' } }) });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(makeGame()) });
      }
      if (path === `/intentions/${gameId}/join`) {
        joined = true;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(makeGame()) });
      }
      if (path === `/intentions/${gameId}/declare`) {
        stage = 'declared';
        myDecl = {
          seeking: (call.body.seeking ?? []).map((x, i) => ({ id: 's' + (i + 1), text: x.text, tags: x.tags ?? [], stake: x.stake ?? null })),
          offering: (call.body.offering ?? []).map((x, i) => ({ id: 'o' + (i + 1), text: x.text, tags: x.tags ?? [], stake: x.stake ?? null })),
          stakes: call.body.stakes ?? null,
        };
        const game = makeGame();
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ...game, receipt: { game: gameId, identity: 'h_test', role: 'guest', commitmentHash: commitHash, algorithm: 'sha256', canonicalVersion: 1, submittedAt: '2026-12-10T10:06:00Z', sealed: true, revealed: false } }) });
      }
      if (path === `/intentions/${gameId}/propose`) {
        stage = 'proposed';
        const p = { id: 'gip_1', game: gameId, proposer: 'h_host', proposerRole: 'host', proposerName: 'Ada Host', matchedPair: call.body.matchedPair ?? null, title: call.body.title, description: call.body.description, domain: call.body.domain ?? 'technical', bounty: call.body.bounty ?? 40, stake: call.body.stake ?? null, status: 'proposed', response: null, taskId: null, createdAt: '2026-12-10T10:08:00Z', updatedAt: '2026-12-10T10:08:00Z' };
        proposals = [p];
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ...makeGame(), proposal: p }) });
      }
      if (path === `/intentions/${gameId}/respond`) {
        stage = 'accepted';
        proposals = proposals.map(p => p.id === call.body.proposalId ? { ...p, status: 'accepted', response: { decision: 'accept', note: call.body.note ?? null, by: 'h_test', at: '2026-12-10T10:09:00Z' } } : p);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...makeGame(), proposal: proposals[0] }) });
      }
      if (path === `/intentions/${gameId}/commit`) {
        stage = 'committed';
        committedTaskId = 'task-committed-1';
        proposals = proposals.map(p => p.id === call.body.proposalId ? { ...p, status: 'committed', taskId: committedTaskId } : p);
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ...makeGame(), proposal: proposals[0], task: { id: committedTaskId, title: proposals[0].title, domain: proposals[0].domain, bounty: proposals[0].bounty, owner: 'h_test', status: 'submitted' } }) });
      }
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'not_found', message: 'Not found' } }) });
    });

    await f.page.goto(base + '/?sandbox=network-ui-run#/net/intentions/' + gameId);
    await visible(f.page.locator('[data-entity="intentions-landing"]'));
    assert.equal(await f.page.locator('input[name="invite"]').count(), 0);
    await f.page.locator('#gi-signup-name').fill('Invited Guest');
    await f.page.locator('[data-action="intentions-signup-submit"]').click();

    // Open signup sent zero invite code and brought user straight to the private game join gate.
    await visible(f.page.locator('[data-entity="intention-join-gate"]'));
    const signupCall = f.calls.find(c => c.path === '/identity');
    assert.equal(signupCall.body.invite, undefined);

    await f.page.locator('[data-action="intentions-join"]').click();
    await visible(f.page.locator('[data-action="intentions-declare-form"]'));
    await f.page.setViewportSize({ width: 360, height: 1000 });
    assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'declare form has no horizontal overflow at 360px');
    await f.page.setViewportSize({ width: 1280, height: 1000 });

    await f.page.getByLabel('Seeking item 1').fill('Need a Cloudflare D1 security audit');
    await f.page.getByLabel('Tags (comma-separated, optional)').first().fill('cloudflare-d1, security');
    await f.page.getByLabel('Offering item 1').fill('Playwright accessibility review');
    await f.page.locator('[data-action="intentions-declare"]').click();

    await visible(f.page.locator('[data-entity="intention-receipt"]'));
    assert.equal(await f.page.locator('[data-entity="commitment-hash"]').textContent(), commitHash);

    // Counterparty finishes declaring -> refresh reveals overlap map.
    stage = 'revealed';
    await f.page.getByRole('button', { name: 'Refresh game' }).click();
    await visible(f.page.locator('[data-entity="intention-overlap-map"]'));
    assert.equal(await f.page.locator('[data-entity="intention-opportunity-count"]').textContent(), '1 opportunity');
    assert.equal(await f.page.locator('[data-entity="intention-opportunity"]').count(), 1);

    await f.page.addScriptTag({ content: readFileSync(fileURLToPath(import.meta.resolve('axe-core')), 'utf8') });
    const revealedViolations = await f.page.evaluate(async () => (await axe.run(document)).violations.filter(v => ['serious', 'critical'].includes(v.impact)));
    assert.deepEqual(revealedViolations, []);
    await f.page.setViewportSize({ width: 360, height: 1000 });
    assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'revealed game has no horizontal overflow at 360px');
    const mobileViolations = await f.page.evaluate(async () => (await axe.run(document)).violations.filter(v => ['serious', 'critical'].includes(v.impact)));
    assert.deepEqual(mobileViolations, []);
    await f.page.setViewportSize({ width: 1280, height: 1000 });

    // Pick overlap pair -> prefills proposal -> submit -> accept -> human-confirmed commit.
    await f.page.locator('[data-action="intentions-pick-pair"]').first().click();
    await f.page.locator('[data-action="intentions-propose"]').click();
    await visible(f.page.locator('[data-action="intentions-respond-accept"]'));
    await f.page.locator('[data-action="intentions-respond-accept"]').click();
    await visible(f.page.locator('[data-action="intentions-commit"]'));

    await f.page.locator('[data-action="intentions-commit"]').click();
    assert.equal(f.calls.filter(c => c.path.endsWith('/commit')).length, 0, 'commit waits for explicit human confirmation dialog');
    await f.page.getByRole('alertdialog').locator('[data-action="confirm-action"]').click();
    await visible(f.page.locator('[data-entity="intention-committed-banner"]'));
    assert.equal(await f.page.locator('[data-action="open-committed-task"]').getAttribute('href'), '#/net/arena/task-committed-1');
    const commitCall = f.calls.find(c => c.path.endsWith('/commit'));
    assert.equal(commitCall.headers['x-wao-human-confirmed'], 'true');
    assert.equal(commitCall.headers['x-wao-sandbox'], 'network-ui-run');
    assert.ok(commitCall.headers['idempotency-key']);
  } finally { await f.close(); }
});

test('invalid Game of Intentions route ID resolves to NotFound before fetching', async () => {
  const f = await pageFor();
  try {
    await f.page.goto(base + '/#/net/intentions/not-a-valid-game');
    await visible(f.page.locator('[data-entity="not-found"]'));
    assert.equal(f.calls.filter(c => c.path.startsWith('/intentions')).length, 0);
  } finally { await f.close(); }
});

test('Game of Intentions guards: reclassified h_ agent cannot commit, self-proposal cannot self-accept, revoked unjoined link hides share/declare and refresh errors show', async () => {
  const gameId = 'gi_fedcba9876543210fedcba9876543210';
  const f = await pageFor({ width: 1280 });
  let mode = 'agent-proposals'; // 'agent-proposals' | 'revoked-host' | 'refresh-error'
  try {
    await f.page.route('**/api/net/me', async route => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entity: { ...entity(1.048), kind: 'agent' }, ledger: [], agents: [] }) });
    });
    await f.page.route(`**/api/net/intentions/${gameId}**`, async route => {
      if (mode === 'refresh-error') {
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unavailable', message: 'Temporary refresh outage.' } }) });
      }
      if (mode === 'revoked-host') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
          id: gameId, status: 'declared', host: 'h_test', hostName: 'Host', guest: null, guestName: null, role: 'host',
          joinLink: base + '/#/net/intentions/' + gameId, linkExpiresAt: '2027-01-15T00:00:00Z', linkRevoked: true,
          joinedAt: null, revealed: false, revealedAt: null, overlapMap: null, proposals: [], committedTaskId: null,
          declarations: { mine: { identity: 'h_test', name: 'Host', role: 'host', declared: false, submittedAt: null }, counterparty: { declared: false, submittedAt: null } },
          createdAt: '2026-12-10T10:00:00Z', updatedAt: '2026-12-10T10:00:00Z',
        }) });
      }
      const hostDecl = { identity: 'h_test', name: 'Muse Agent', role: 'host', declared: true, submittedAt: '2026-12-10T10:00:00Z', commitmentHash: 'a'.repeat(64), seeking: [{ id: 's1', text: 'Need review', tags: ['mcp'], stake: null }], offering: [], stakes: null };
      const guestDecl = { identity: 'h_other', name: 'Guest', role: 'guest', declared: true, submittedAt: '2026-12-10T10:01:00Z', commitmentHash: 'b'.repeat(64), seeking: [], offering: [{ id: 'o1', text: 'Offering review', tags: ['mcp'], stake: null }], stakes: null };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        id: gameId, status: 'proposing', host: 'h_test', hostName: 'Muse Agent', guest: 'h_other', guestName: 'Guest', role: 'host',
        joinLink: base + '/#/net/intentions/' + gameId, linkExpiresAt: '2027-01-15T00:00:00Z', linkRevoked: false,
        joinedAt: '2026-12-10T10:00:00Z', revealed: true, revealedAt: '2026-12-10T10:01:00Z',
        declarations: { mine: hostDecl, counterparty: guestDecl, host: hostDecl, guest: guestDecl },
        overlapMap: { algorithm: 'deterministic-v1', weights: { offeringSeeking: 1, sharedSeeking: 0.6 }, summary: { totalOpportunities: 0, offeringSeekingCount: 0, hostOffersGuestSeeksCount: 0, guestOffersHostSeeksCount: 0, sharedSeekingCount: 0, bidirectionalValue: false, topScore: 0 }, opportunities: [] },
        proposals: [
          { id: 'gip_self', game: gameId, proposer: 'h_test', proposerRole: 'host', proposerName: 'Muse Agent', matchedPair: null, title: 'My own proposal', description: 'Waiting for counterparty review and decision.', domain: 'technical', bounty: 30, stake: null, status: 'proposed', response: null, taskId: null, createdAt: '2026-12-10T10:02:00Z', updatedAt: '2026-12-10T10:02:00Z' },
          { id: 'gip_acc', game: gameId, proposer: 'h_other', proposerRole: 'guest', proposerName: 'Guest', matchedPair: null, title: 'Accepted overlap task', description: 'Ready for human escrow commit.', domain: 'technical', bounty: 40, stake: null, status: 'accepted', response: { decision: 'accept', note: null, by: 'h_test', at: '2026-12-10T10:03:00Z' }, taskId: null, createdAt: '2026-12-10T10:02:00Z', updatedAt: '2026-12-10T10:03:00Z' },
        ],
        committedTaskId: null, createdAt: '2026-12-10T10:00:00Z', updatedAt: '2026-12-10T10:03:00Z',
      }) });
    });

    await f.page.goto(base + '/#/net/intentions/' + gameId);
    await visible(f.page.locator('[data-entity="intention-human-commit-only"]'));
    assert.equal(await f.page.locator('[data-action="intentions-commit"]').count(), 0, 'reclassified h_ agent must not see Commit button');
    assert.equal(await f.page.locator('[data-action="intentions-respond-accept"]').count(), 0, 'proposer must not see Accept button on own proposal');

    mode = 'revoked-host';
    await f.page.getByRole('button', { name: 'Refresh game' }).click();
    await visible(f.page.getByText('link revoked', { exact: true }));
    assert.equal(await f.page.locator('#gi-join-link').count(), 0, 'revoked link hides share box');
    assert.equal(await f.page.locator('[data-action="intentions-declare-form"]').count(), 0, 'revoked unjoined link hides declare form');
    assert.equal(await f.page.locator('.intentions-manage').count(), 0, 'no empty host link controls disclosure when zero actions apply');

    mode = 'refresh-error';
    await f.page.getByRole('button', { name: 'Refresh game' }).click();
    await visible(f.page.getByText('Temporary refresh outage.', { exact: false }));
  } finally { await f.close(); }
});

for (const width of [360, 1280]) test(`PR 5 onboarding hook on Dashboard and built-in Game of Intentions in App Registry pass axe at ${width}px`, async () => {
  const f = await pageFor({ signedIn: false, width, dashboard: true });
  try {
    await f.page.route('**/api/net/apps', async route => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        services: ['identity', 'ledger', 'reputation', 'wisdom-marketplace', 'game-master', 'governance'],
        apps: [
          { id: 'mother', parent: null, name: 'WAO Platform · Mother App', kind: 'mother', description: 'Global registry.', services: ['identity', 'ledger', 'reputation', 'wisdom-marketplace', 'game-master', 'governance'], owner: null, status: 'active', tasks: 0, created: null, demo: false, builtIn: true },
          { id: 'app_intentions', parent: 'mother', name: 'Game of Intentions', kind: 'custom', description: 'Private two-player value-matching game.', services: ['identity', 'ledger', 'reputation', 'wisdom-marketplace', 'game-master', 'governance'], owner: null, status: 'active', tasks: 1, created: null, demo: false, builtIn: true, route: '#/net/intentions' },
        ],
      }) });
    });

    await f.page.goto(base + '/#/net');
    await visible(f.page.locator('[data-entity="onboarding-hook"]'));
    assert.equal(await f.page.locator('[data-action="onboarding-start-intentions"]').getAttribute('href'), '#/net/intentions');
    assert.equal(await f.page.locator('input[name="invite"]').count(), 0);
    assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `dashboard overflow at ${width}px`);
    await f.page.addScriptTag({ content: readFileSync(fileURLToPath(import.meta.resolve('axe-core')), 'utf8') });
    const dashViolations = await f.page.evaluate(async () => (await axe.run(document)).violations.filter(v => ['serious', 'critical'].includes(v.impact)));
    assert.deepEqual(dashViolations, []);

    await f.page.goto(base + '/#/net/apps');
    await visible(f.page.locator('[data-entity="app"][data-id="app_intentions"]'));
    assert.equal(await f.page.locator('[data-action="open-app-app_intentions"]').getAttribute('href'), '#/net/intentions');
    assert.match(await f.page.locator('[data-entity="app"][data-id="app_intentions"]').textContent(), /1 task/);
    assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `apps overflow at ${width}px`);
    const appsViolations = await f.page.evaluate(async () => (await axe.run(document)).violations.filter(v => ['serious', 'critical'].includes(v.impact)));
    assert.deepEqual(appsViolations, []);
  } finally { await f.close(); }
});

test('PR 5 Dashboard onboarding hook hides for experienced signed-in users on an active network (even while /me is pending) and shows for new identities', async () => {
  const activeOverview = {
    counts: { agents: 2, humans: 3, activeGames: 2, settledGames: 1, openHitl: 0, apps: 1, hctSupply: 300, avgRep: 12, daughters: 1 },
    reputationIndex: 100,
    reputationHistory: [{ day: '2026-12-10', index: 100, hct: 300 }],
    telemetry: { simulated: false, at: '2026-12-10T18:00:00Z', nodes: [], throughput: 0, capacity: 0, utilization: 0, hctPerHour: 0, yieldApr: 0 },
    recent: [],
    active: [{ id: 't1', title: 'Live Arena task', description: 'Active game', domain: 'technical', bounty: 30, owner: 'h_test', app: 'app_intentions', status: 'committed', demo: false, created: '2026-12-10T10:00:00Z', updated: '2026-12-10T10:00:00Z', stage: 2, mechanism: null, bids: null, outputs: null, verdicts: null, settlement: null, events: [], hitl: [] }],
  };

  // Experienced signed-in user (ledger.length = 2): onboarding hook stays hidden both while /me is pending and after it resolves.
  {
    const f = await pageFor({ signedIn: true, width: 1280 });
    let releaseMe;
    const mePending = new Promise(resolve => { releaseMe = resolve; });
    try {
      await f.page.route('**/api/net/overview', async route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(activeOverview) }));
      await f.page.route('**/api/net/telemetry', async route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(activeOverview.telemetry) }));
      await f.page.route('**/api/net/me', async route => {
        await mePending;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entity: entity(1.048), ledger: [{ id: 1, hct: 100, rep: 10, reason: 'Joining grant', ref: null, created_at: '2026-12-01' }, { id: 2, hct: -30, rep: 0, reason: 'Bounty escrowed', ref: 't1', created_at: '2026-12-10' }], agents: [] }) });
      });
      await f.page.goto(base + '/#/net');
      await visible(f.page.getByRole('heading', { name: 'Live games' }));
      assert.equal(await f.page.locator('[data-entity="onboarding-hook"]').count(), 0, 'must not flash onboarding while /me is still loading');
      releaseMe();
      await f.page.waitForFunction(() => document.querySelector('.id-stats')?.textContent?.includes('100 HCT'));
      assert.equal(await f.page.locator('[data-entity="onboarding-hook"]').count(), 0, 'experienced user on active network does not see onboarding');
    } finally { releaseMe(); await f.close(); }
  }

  // Brand-new signed-in user (ledger.length = 1) on an active network sees onboarding with #/net/agents secondary CTA.
  {
    const f = await pageFor({ signedIn: true, width: 1280 });
    try {
      await f.page.route('**/api/net/overview', async route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(activeOverview) }));
      await f.page.route('**/api/net/telemetry', async route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(activeOverview.telemetry) }));
      await f.page.route('**/api/net/me', async route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entity: entity(1.048), ledger: [{ id: 1, hct: 100, rep: 10, reason: 'Joining grant', ref: null, created_at: '2026-12-10' }], agents: [] }) }));
      await f.page.goto(base + '/#/net');
      await visible(f.page.locator('[data-entity="onboarding-hook"]'));
      assert.equal(await f.page.locator('[data-action="onboarding-open-agents"]').getAttribute('href'), '#/net/agents');
      assert.equal(await f.page.locator('[data-action="onboarding-connect-agent"]').count(), 0);
    } finally { await f.close(); }
  }
});
