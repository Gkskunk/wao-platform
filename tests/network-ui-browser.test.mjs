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
async function pageFor({ signedIn = true, width = 1280, failTasks = false, approval = false, dashboard = false } = {}) {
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
    else if (approval && path === '/approvals/11111111-1111-4111-8111-111111111111') data = { approvalId: '11111111-1111-4111-8111-111111111111', expiresAt: '2027-01-01T00:00:00Z', state: approvalState, sandbox: 'network-ui-run', action: { capability: 'proposals.vote', method: 'POST', path: '/api/net/proposals/p1/vote', input: { option: 'yes', tokens: 16 }, preparedBy: { id: 'h_test', owner: 'h_test', kind: 'human' } } };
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
    await f.page.locator('[data-action="open-proposal"]').first().click(); await f.page.waitForFunction(() => location.hash === '#/net/gov/p1'); assert.equal(await f.page.locator('[data-entity="proposal"]').count(), 1); assert.match(await f.page.title(), /Proposal p1/);
  } finally { await f.close(); }
});
for (const width of [360, 600, 768, 1280]) test(`all network navigation destinations remain visible at ${width}px`, async () => {
  const f = await pageFor({ width }); try { await f.page.goto(base + '/#/net/agents'); await visible(f.page.getByRole('navigation', { name: 'Network' })); const boxes = await f.page.locator('.net-nav a').evaluateAll(links => links.map(a => { const r = a.getBoundingClientRect(); return { text: a.textContent, x: r.x, right: r.right, width: r.width, y: r.y }; })); assert.equal(boxes.length, 6); for (const box of boxes) { assert.ok(box.x >= 0 && box.right <= width, JSON.stringify(box)); assert.ok(box.width > 0); } if (width <= 768) assert.ok(new Set(boxes.map(b => b.y)).size > 1, 'visible wrap affordance'); assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); } finally { await f.close(); }
});
test('Arena shows empty and failed-list states rather than infinite loading', async () => {
  const empty = await pageFor(); try { await empty.page.goto(base + '/#/net/arena'); await visible(empty.page.getByText('No games yet. Submit a task to begin.')); assert.equal(await empty.page.getByText('Loading games…').count(), 0); } finally { await empty.close(); }
  const failed = await pageFor({ failTasks: true }); try { await failed.page.goto(base + '/#/net/arena'); await visible(failed.page.getByText('Games temporarily unavailable.', { exact: false })); assert.equal(await failed.page.getByText('Loading games…').count(), 0); } finally { await failed.close(); }
});
test('unknown market/gov/detail IDs recover with real NotFound titles', async () => {
  const f = await pageFor(); try { for (const route of ['market/missing', 'gov/missing', 'arena/missing', 'agents/missing']) { await f.page.goto(base + '/#/net/' + route); await visible(f.page.locator('[data-entity="not-found"]')); assert.match(await f.page.title(), /Page not found/); } } finally { await f.close(); }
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
  try {
    await f.page.addInitScript(({wid,ownerKey}) => localStorage.setItem('wao-workspaces', JSON.stringify([{id:wid,key:ownerKey,name:'Approval fixture workspace',backedUp:true}])), {wid,ownerKey});
    await f.page.route('**/api/net/approvals/**', async route => {
      const req = route.request(), path = new URL(req.url()).pathname.replace('/api/net',''); const call = {path,method:req.method(),headers:req.headers(),body:req.postDataJSON()};f.calls.push(call);
      if (call.headers.authorization !== 'Bearer '+ownerKey) return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({error:{code:'forbidden',message:'Only this workspace owner can review the approval.'}})});
      let data = {approvalId:aid,expiresAt:'2027-01-01T00:00:00Z',state,sandbox:'network-ui-run',action:{capability:'workspaces.rotate',method:'POST',path:'/api/workspaces/'+wid+'/connect/rotate',input:{},preparedBy:{id:wid,owner:wid,kind:'human'}}};
      if(path.endsWith('/confirm')){state='confirmed';data={approvalToken:'c'.repeat(64)}}
      if(path.endsWith('/commit')){state='done';data={connectUrl:'https://fixture.invalid/mcp/workspaces/'+wid+'/new-token'}}
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
    });
    await f.page.goto(base+'/?sandbox=network-ui-run#/net/approvals/'+aid);await visible(f.page.getByRole('alert'));
    await f.page.getByText('Use a workspace owner key',{exact:true}).click();
    await f.page.getByLabel('Workspace owner key',{exact:true}).fill('invalid');await f.page.locator('[data-action="load-workspace-approval"]').click();assert.match(await f.page.locator('[data-entity="approval"]').textContent(),/64-character workspace owner key/);
    await f.page.getByLabel('Saved workspace',{exact:true}).selectOption(wid);await f.page.locator('[data-action="load-workspace-approval"]').click();
    await f.page.waitForFunction(()=>!document.querySelector('[data-action="confirm-approval"]')?.disabled);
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
