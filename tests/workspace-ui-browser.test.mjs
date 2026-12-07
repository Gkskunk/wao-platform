import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createServer } from 'vite';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const ID = '11111111-1111-4111-8111-111111111111';
const SECOND_ID = '22222222-2222-4222-8222-222222222222';
const SOURCE = '33333333-3333-4333-8333-333333333333';
const KEY = 'a'.repeat(64);
const SECOND_KEY = 'b'.repeat(64);
let server, browser, base;
const fixture = () => ({
  id: ID, name: 'Workspace UI regression', website: '', description: 'Synthetic sandbox workspace.', receipt: null,
  brief: { business: { name: 'Fixture business', summary: 'A fixture business brief.', offerings: [], audiences: [], voice: '', goals: [], differentiators: [], gaps: [] }, charter: { mission: 'Fixture mission', humanDecisions: [], agentActions: [], firstMilestone: '', successMeasures: [] } },
  sources: [{ id: SOURCE, kind: 'note', title: 'Fixture knowledge', url: '', chars: 60 }],
  agents: [{ id: 'agent-one', slug: 'one', name: 'One', role: 'Researcher', purpose: 'Find useful information.', instructions: '', starters: [], custom: true }, { id: 'agent-two', slug: 'two', name: 'Two', role: 'Editor', purpose: 'Draft and edit clearly.', instructions: '', starters: [], custom: true }],
  connectUrl: 'https://example.invalid/mcp/w/' + ID + '/old-token',
});

before(async () => {
  server = await createServer({ configFile: join(root, 'team/vite.config.mjs'), cacheDir: join(root, 'node_modules/.vite-workspace-ui-tests'), server: { host: '127.0.0.1', port: 0, hmr: false } });
  await server.listen();
  base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch({ ...(existsSync('/usr/bin/chromium') ? { executablePath: '/usr/bin/chromium' } : {}), args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); await server?.close(); });

async function pageFixture({ width = 1280, saved = true, waos = 'ok', workspaceStatus = 200, teamAccess = false, secondWorkspace = false, defaults = {}, chatStatus = 200 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  if (saved) await context.addInitScript(({ ID, KEY, SECOND_ID, SECOND_KEY, secondWorkspace, defaults }) => {
    if (!localStorage.getItem('wao-workspaces')) localStorage.setItem('wao-workspaces', JSON.stringify([
      { id: ID, key: KEY, name: 'Workspace UI regression' },
      ...(secondWorkspace ? [{ id: SECOND_ID, key: SECOND_KEY, name: 'Second private workspace' }] : []),
    ]));
    for (const [id, agent] of Object.entries(defaults)) {
      if (!localStorage.getItem('wao-default-agent-' + id)) localStorage.setItem('wao-default-agent-' + id, agent);
    }
  }, { ID, KEY, SECOND_ID, SECOND_KEY, secondWorkspace, defaults });
  const page = await context.newPage();
  const calls = [];
  const workspace = fixture();
  // Reuse agent IDs deliberately: isolation must include workspace identity, not just agent identity.
  const otherWorkspace = secondWorkspace ? { ...fixture(), id: SECOND_ID, name: 'Second private workspace', connectUrl: 'https://example.invalid/mcp/w/' + SECOND_ID + '/other-token' } : null;
  const members = [{ id: 'member-one', name: 'Fixture teammate', home: 'fixture-site', role: 'member', active: 1 }];
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    calls.push({ path, method, headers: request.headers(), body: request.postDataJSON() });
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/api/public/waos') {
      if (waos === 'empty') return json({ sites: [] });
      if (waos === 'error') return json({ error: { message: 'Directory temporarily unavailable.' } }, 503);
      if (waos === 'slow') await new Promise(resolve => setTimeout(resolve, 400));
      return json({ sites: [{ id: 'wao-platform', name: 'WAO Platform', focus: 'Coordination', status: 'active', website: null, opportunity: 'Help improve the platform.' }] });
    }
    if (path.startsWith('/api/public/contributions/')) return json({ error: { code: 'not_found', message: 'Receipt not found.' } }, 404);
    if (path === '/api/workspaces/' + ID && method === 'GET') return workspaceStatus === 404 ? json({ error: { message: 'Workspace not found.' } }, 404) : json(workspace);
    if (otherWorkspace && path === '/api/workspaces/' + SECOND_ID && method === 'GET') return json(otherWorkspace);
    const chatWorkspace = [workspace, otherWorkspace].find(item => item && path === '/api/workspaces/' + item.id + '/chat');
    if (chatWorkspace && method === 'POST') {
      const ownerKey = chatWorkspace.id === ID ? KEY : SECOND_KEY;
      if (request.headers().authorization !== 'Bearer ' + ownerKey) return json({ error: { message: 'Owner key required.' } }, 401);
      const { agent, messages } = request.postDataJSON();
      if (!chatWorkspace.agents.some(item => item.id === agent)) return json({ error: { message: 'Unknown workspace agent.' } }, 404);
      if (chatStatus === 503) return json({ error: { message: 'AI is not enabled for this platform yet.' } }, 503);
      return json({ answer: chatWorkspace.name + ' / ' + agent + ': ' + messages.at(-1).content, sources: [{ n: 1, title: chatWorkspace.name + ' knowledge', url: '' }] });
    }
    if (path === '/api/workspaces/' + ID + '/connect/rotate') {
      if (request.headers()['x-wao-human-confirmed'] !== 'true') return json({ error: { message: 'Human confirmation required.' } }, 403);
      workspace.connectUrl = 'https://example.invalid/mcp/w/' + ID + '/new-token';
      return json(workspace);
    }
    if (path === '/api/workspaces/' + ID + '/sources/' + SOURCE + '/delete') { workspace.sources = []; return json({ ok: true }); }
    if (path === '/api/workspaces/' + ID + '/delete') return json({ ok: true });
    if (path === '/api/team/state') return teamAccess ? json({ member: { id: 'owner', name: 'Owner', home: 'fixture-site', role: 'owner' }, sites: [{ id: 'fixture-site', name: 'Fixture site', focus: 'Testing', status: 'active', url: '' }], proposals: [], ranking: [] }) : json({ error: { message: 'Sign in required.' } }, 401);
    if (path === '/api/team/members') return json(members);
    if (path === '/api/team/members/revoke') { members[0].active = 0; return json({ ok: true }); }
    return json({ error: { message: 'Fixture endpoint not found.' } }, 404);
  });
  const visit = route => page.goto(base + '/?sandbox=workspace-ui-browser#/' + route);
  return { page, context, calls, visit, workspace };
}

for (const width of [360, 600, 768, 1280]) {
  test('unknown routes and nested workspace paths show real NotFound with correct title at ' + width + 'px', async () => {
    const { page, context, calls, visit } = await pageFixture({ width });
    try {
      for (const route of ['does-not-exist', 'w/does-not-exist', 'w/' + ID + '/unknown', 'w/' + ID + '/brief/extra', 'net/does-not-exist']) {
        await visit(route);
        await expect(page.getByRole('heading', { name: 'This page does not exist.' })).toBeVisible();
        await expect(page).toHaveTitle('Page not found · WAO Platform');
        for (const href of ['#/', '#/net', '#/connect', '/llms.txt']) await expect(page.locator('[data-entity="not-found"] a[href="' + href + '"]')).toBeVisible();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      }
      assert.equal(calls.filter(call => call.path === '/api/team/state').length, 0);
      assert.equal(calls.length, 0, 'P0 unknown routes are rejected before loaders start');
    } finally { await context.close(); }
  });
}

test('public routes never load team state, and receipt empty/unknown IDs show visible alert errors', async () => {
  const { page, context, calls, visit } = await pageFixture();
  try {
    for (const route of ['', 'start', 'open', 'connect']) await visit(route);
    const form = page.locator('form[data-action="check-status"]');
    await form.getByRole('button', { name: 'Check status' }).click();
    await expect(form.getByRole('alert')).toContainText('Receipt ID');
    await page.getByLabel('Receipt ID', { exact: true }).fill('44444444-4444-4444-8444-444444444444');
    await form.getByRole('button', { name: 'Check status' }).click();
    await expect(form.getByRole('alert')).toHaveText('Receipt not found.');
    assert.equal(calls.filter(call => call.path === '/api/team/state').length, 0);
    await visit('team');
    await expect(page.getByRole('heading', { name: 'Join your team' })).toBeVisible();
    assert.equal(calls.filter(call => call.path === '/api/team/state').length, 1);
  } finally { await context.close(); }
});

test('owner-key dismissal persists after reload and linkable agents have correct selection and missing states', async () => {
  const { page, context, visit } = await pageFixture();
  try {
    await visit('w/' + ID + '/agents');
    await page.locator('[data-action="dismiss-owner-key"]').click();
    await expect(page.locator('.key-banner')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('[data-action="open-workspace-agent"]')).toHaveCount(2);
    await expect(page.locator('.key-banner')).toHaveCount(0);
    await page.locator('[data-action="open-workspace-agent"][data-id="agent-two"]').click();
    await expect(page).toHaveURL(new RegExp('/agents/agent-two$'));
    await expect(page.locator('.chat h3')).toHaveText('Two');
    await expect(page).toHaveTitle(/Two/);
    await visit('w/' + ID + '/agents/missing-agent');
    await expect(page.getByRole('heading', { name: 'This page does not exist.' })).toBeVisible();
    await expect(page).toHaveTitle('Page not found · WAO Platform');
  } finally { await context.close(); }
});

test('connect URL rotation uses a native dialog, cancel/Escape do not mutate, and confirmation shows the new URL', async () => {
  const { page, context, calls, visit } = await pageFixture({ width: 360 });
  try {
    await visit('w/' + ID + '/settings');
    const rotate = page.locator('[data-action="rotate-connect-url"]');
    await rotate.click();
    const dialog = page.getByRole('alertdialog', { name: 'Replace connect URL?' });
    await expect(dialog).toBeVisible();
    assert.equal(await dialog.evaluate(element => element.tagName), 'DIALOG');
    await expect(dialog).toContainText('Every MCP client using it will disconnect');
    await expect(dialog.locator('[data-action="cancel-confirmation"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(rotate).toBeFocused();
    assert.equal(calls.filter(call => call.method === 'POST').length, 0);
    await rotate.click();
    await page.locator('dialog [data-action="confirm-action"]').click();
    await expect(page.getByText('New URL active, old URL revoked.', { exact: true })).toBeVisible();
    await expect(page.locator('.record').getByText(/new-token/)).toBeVisible();
    const writes = calls.filter(call => call.method === 'POST');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].headers['x-wao-human-confirmed'], 'true');
    assert.equal(writes[0].headers['x-wao-sandbox'], 'workspace-ui-browser');
    assert.ok(writes[0].headers['idempotency-key']);
    assert.ok(writes[0].headers['x-wao-sandbox-owner']);
    assert.ok(calls.every(call => call.headers['x-wao-sandbox-owner'] === writes[0].headers['x-wao-sandbox-owner']));
  } finally { await context.close(); }
});

test('knowledge removal and workspace deletion require native confirmations and use approved request headers', async () => {
  const { page, context, calls, visit } = await pageFixture();
  try {
    await visit('w/' + ID + '/knowledge');
    await page.getByRole('button', { name: 'Remove Fixture knowledge' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await page.locator('dialog [data-action="confirm-action"]').click();
    await expect(page.getByText('No sources yet.', { exact: true })).toBeVisible();
    await visit('w/' + ID + '/settings');
    await page.locator('[data-action="delete-workspace"]').click();
    await expect(page.getByRole('alertdialog')).toContainText('cannot be undone');
    await page.locator('dialog [data-action="cancel-confirmation"]').click();
    assert.equal(calls.filter(call => call.path.endsWith('/delete') && !call.path.includes('/sources/')).length, 0);
    await page.locator('[data-action="delete-workspace"]').click();
    await page.locator('dialog [data-action="confirm-action"]').click();
    await expect(page).toHaveURL(/#\/$/);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('wao-workspaces')));
    assert.ok(!saved.some(item => item.id === ID));
    for (const write of calls.filter(call => call.method === 'POST')) {
      assert.equal(write.headers['x-wao-human-confirmed'], 'true');
      assert.ok(write.headers['idempotency-key']);
    }
  } finally { await context.close(); }
});

test('public opportunities have accessible loading, empty and failed list states', async () => {
  for (const [waos, text] of [['slow', 'Loading opportunities…'], ['empty', 'No public opportunities are available yet.'], ['error', 'Directory temporarily unavailable.']]) {
    const { page, context, visit } = await pageFixture({ waos });
    try { await visit('connect'); await expect(page.getByText(text, { exact: true })).toBeVisible(); }
    finally { await context.close(); }
  }
});

test('saved but deleted workspaces render NotFound rather than a perpetual loader or login', async () => {
  const { page, context, visit } = await pageFixture({ workspaceStatus: 404 });
  try { await visit('w/' + ID + '/agents'); await expect(page.getByRole('heading', { name: 'This page does not exist.' })).toBeVisible(); await expect(page).toHaveTitle('Page not found · WAO Platform'); }
  finally { await context.close(); }
});

for (const width of [360, 1280]) {
  test('all owned public/workspace routes and native confirmation have no serious/critical axe violations at ' + width + 'px', async () => {
    const { page, context, visit } = await pageFixture({ width });
    try {
      for (const route of ['', 'start', 'connect', 'open', 'team', 'does-not-exist', 'w/' + ID + '/agents/agent-two', 'w/' + ID + '/brief', 'w/' + ID + '/knowledge', 'w/' + ID + '/connect', 'w/' + ID + '/share', 'w/' + ID + '/settings']) {
        await visit(route);
        await expect(page.locator('main')).toBeVisible();
        if (route.startsWith('w/')) await expect(page.getByRole('heading', { name: 'Workspace UI regression', exact: true })).toBeVisible();
        if (route === 'connect') await expect(page.getByText('Help improve the platform.')).toBeVisible();
        const result = await new AxeBuilder({ page }).analyze();
        assert.deepEqual(result.violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })), [], route);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, route + ' horizontal overflow');
      }
      await page.locator('[data-action="rotate-connect-url"]').click();
      const result = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(result.violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id), []);
    } finally { await context.close(); }
  });
}

test('team key revocation uses a native dialog and no mutation occurs on cancellation', async () => {
  const { page, context, calls, visit } = await pageFixture({ teamAccess: true });
  try {
    await visit('team/access');
    await page.getByRole('button', { name: 'Revoke key', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toContainText('key will stop working immediately');
    await page.locator('dialog [data-action="cancel-confirmation"]').click();
    assert.equal(calls.filter(call => call.method === 'POST').length, 0);
    await page.getByRole('button', { name: 'Revoke key', exact: true }).click();
    await page.locator('dialog [data-action="confirm-action"]').click();
    await expect(page.locator('[data-entity="team-member"]')).toContainText('revoked');
    const write = calls.find(call => call.method === 'POST');
    assert.equal(write.headers['x-wao-human-confirmed'], 'true');
    assert.ok(write.headers['idempotency-key']);
    assert.ok(write.headers['x-wao-sandbox-owner']);
  } finally { await context.close(); }
});

test('JavaScript-disabled browser can read the root description, noscript notice and direct agent links', async () => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(base + '/');
    await expect(page.getByRole('heading', { name: 'WAO Platform', exact: true })).toBeVisible();
    await expect(page.getByText(/multi-agent orchestration harness/)).toBeVisible();
    await expect(page.getByText(/interactive browser workspace requires JavaScript/)).toBeVisible();
    for (const href of ['/llms.txt', '/mcp', '/wao-cli.json', '/openapi.json', '/api/public/waos']) await expect(page.locator('a[href="' + href + '"]')).toBeVisible();
  } finally { await context.close(); }
});

const chatWrites = calls => calls.filter(call => call.method === 'POST' && call.path.endsWith('/chat'));
const chooseAgent = (page, id) => page.locator('[data-action="open-workspace-agent"][data-id="' + id + '"]').click();
const navigateInApp = (page, route) => page.evaluate(route => { location.hash = '#/' + route; }, route);

test('Connect private agent entry lists browser-saved workspaces, not public directory chat targets', async () => {
  const { page, context, calls, visit } = await pageFixture({ secondWorkspace: true });
  try {
    await visit('connect');
    const entry = page.getByRole('region', { name: 'Talk to a WAO agent', exact: true });
    await expect(entry.getByRole('link', { name: 'Workspace UI regression', exact: true })).toHaveAttribute('href', '#/w/' + ID + '/agents');
    await expect(entry.getByRole('link', { name: 'Second private workspace', exact: true })).toHaveAttribute('href', '#/w/' + SECOND_ID + '/agents');
    const publicCard = page.locator('[data-entity="public-wao"][data-id="wao-platform"]');
    await expect(publicCard).toContainText('Help improve the platform.');
    await expect(publicCard.locator('[data-action="open-workspace-agent"], [data-action="ask-workspace-agent"], a[href^="#/w/"]')).toHaveCount(0);
    await expect(entry.getByRole('link', { name: 'WAO Platform', exact: true })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: /^Message to / })).toHaveCount(0);
    assert.equal(chatWrites(calls).length, 0);
    assert.equal(calls.filter(call => call.path.startsWith('/api/workspaces/')).length, 0, 'public directory must not load private workspaces');
    await entry.getByRole('link', { name: 'Second private workspace', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Second private workspace', exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Message to One', exact: true })).toBeEditable();
    assert.equal(chatWrites(calls).length, 0, 'opening a private agent must not send a chat');
  } finally { await context.close(); }
});

test('agent and workspace switches clear old drafts/replies and dispatch to the selected owner-authorized target', async () => {
  const { page, context, calls, visit } = await pageFixture({ secondWorkspace: true });
  try {
    await visit('w/' + ID + '/agents');
    const firstPrompt = 'First workspace research question';
    await page.getByRole('textbox', { name: 'Message to One', exact: true }).fill(firstPrompt);
    assert.equal(chatWrites(calls).length, 0, 'typing only edits the draft');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(page.getByRole('log', { name: 'Conversation with One' })).toContainText('Workspace UI regression / agent-one: ' + firstPrompt);
    await expect(page.getByRole('log')).toContainText('[1] Workspace UI regression knowledge');
    await page.getByRole('textbox', { name: 'Message to One', exact: true }).fill('Unsent first-agent draft');
    await chooseAgent(page, 'agent-two');
    await expect(page.getByRole('textbox', { name: 'Message to Two', exact: true })).toHaveValue('');
    await expect(page.getByRole('log', { name: 'Conversation with Two' })).not.toContainText(firstPrompt);
    await page.getByRole('textbox', { name: 'Message to Two', exact: true }).fill('Unsent second-agent draft');
    await navigateInApp(page, 'w/' + SECOND_ID + '/agents');
    await expect(page.getByRole('heading', { name: 'Second private workspace', exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Message to One', exact: true })).toHaveValue('');
    await expect(page.getByRole('log')).not.toContainText(firstPrompt);
    await expect(page.getByRole('log')).not.toContainText('Workspace UI regression knowledge');
    assert.equal(chatWrites(calls).length, 1, 'switching agents/workspaces must not dispatch drafts');
    await chooseAgent(page, 'agent-two');
    await expect(page.getByRole('textbox', { name: 'Message to Two', exact: true })).toHaveValue('');
    const secondPrompt = 'Second workspace editing question';
    await page.getByRole('textbox', { name: 'Message to Two', exact: true }).fill(secondPrompt);
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(page.getByRole('log')).toContainText('Second private workspace / agent-two: ' + secondPrompt);
    const writes = chatWrites(calls);
    assert.equal(writes.length, 2);
    assert.deepEqual(writes.map(({ path, body, headers }) => ({ path, body, authorization: headers.authorization })), [
      { path: '/api/workspaces/' + ID + '/chat', body: { agent: 'agent-one', messages: [{ role: 'user', content: firstPrompt }] }, authorization: 'Bearer ' + KEY },
      { path: '/api/workspaces/' + SECOND_ID + '/chat', body: { agent: 'agent-two', messages: [{ role: 'user', content: secondPrompt }] }, authorization: 'Bearer ' + SECOND_KEY },
    ]);
    for (const write of writes) {
      assert.equal(write.headers['x-wao-sandbox'], 'workspace-ui-browser');
      assert.ok(write.headers['x-wao-sandbox-owner']);
      assert.ok(write.headers['idempotency-key']);
    }
    await navigateInApp(page, 'w/' + ID + '/agents/agent-one');
    await expect(page.getByRole('textbox', { name: 'Message to One', exact: true })).toHaveValue('');
    await expect(page.getByRole('log')).toContainText(firstPrompt);
    await expect(page.getByRole('log')).not.toContainText(secondPrompt);
  } finally { await context.close(); }
});

test('setting Two as default is browser-local per workspace, survives reload, and does not mutate the server', async () => {
  const { page, context, calls, visit } = await pageFixture({ secondWorkspace: true, defaults: { [SECOND_ID]: 'agent-one' } });
  try {
    await visit('w/' + ID + '/agents');
    await chooseAgent(page, 'agent-two');
    await page.getByRole('button', { name: 'Set Two as default', exact: true }).click();
    await expect(page.locator('[data-action="open-workspace-agent"][data-id="agent-two"]')).toContainText('Default');
    assert.deepEqual(await page.evaluate(({ ID, SECOND_ID }) => [localStorage.getItem('wao-default-agent-' + ID), localStorage.getItem('wao-default-agent-' + SECOND_ID)], { ID, SECOND_ID }), ['agent-two', 'agent-one']);
    await navigateInApp(page, 'w/' + SECOND_ID + '/agents');
    await expect(page.getByRole('heading', { name: 'Second private workspace', exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Message to One', exact: true })).toBeVisible();
    await navigateInApp(page, 'connect');
    await page.getByRole('region', { name: 'Talk to a WAO agent', exact: true }).getByRole('link', { name: 'Workspace UI regression', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Message to Two', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Message to Two', exact: true })).toBeVisible();
    await expect(page.locator('[data-action="set-default-agent"]')).toHaveCount(0);
    assert.equal(calls.filter(call => call.method === 'POST').length, 0, 'choosing defaults must remain browser-local');
  } finally { await context.close(); }
});

test('a removed saved default blocks implicit chat selection until an available workspace agent is chosen', async () => {
  const { page, context, calls, visit } = await pageFixture({ defaults: { [ID]: 'removed-agent' } });
  try {
    await visit('w/' + ID + '/agents');
    await expect(page.getByText('Your saved default agent is no longer available. Choose an agent from this workspace.', { exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: /^Message to / })).toHaveCount(0);
    await expect(page.locator('[data-action="open-workspace-agent"]')).toHaveCount(2);
    await chooseAgent(page, 'agent-two');
    await expect(page.getByRole('textbox', { name: 'Message to Two', exact: true })).toBeEditable();
    await page.getByRole('button', { name: 'Set Two as default', exact: true }).click();
    await navigateInApp(page, 'w/' + ID + '/agents');
    await expect(page.getByRole('textbox', { name: 'Message to Two', exact: true })).toBeVisible();
    assert.equal(await page.evaluate(id => localStorage.getItem('wao-default-agent-' + id), ID), 'agent-two');
    assert.equal(calls.filter(call => call.method === 'POST').length, 0);
  } finally { await context.close(); }
});

test('verified local dictation produces an editable draft and only Send dispatches typed or voice messages', async () => {
  const { page, context, calls, visit } = await pageFixture();
  try {
    await context.addInitScript(() => {
      window.__localVoiceTest = { checks: [], starts: [], aborts: 0 };
      class MockLocalRecognition {
        processLocally = false;
        static async available(options) { window.__localVoiceTest.checks.push(options); return 'available'; }
        start() {
          window.__localVoiceTest.starts.push({ processLocally: this.processLocally, interimResults: this.interimResults });
          this.onstart?.();
        }
        stop() {
          this.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: 'Ignore this interim transcript' } }, { isFinal: true, 0: { transcript: 'Voice question for One' } }] });
          this.onend?.();
        }
        abort() { window.__localVoiceTest.aborts += 1; }
      }
      Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: MockLocalRecognition });
    });
    await visit('w/' + ID + '/agents');
    const composer = page.getByRole('textbox', { name: 'Message to One', exact: true });
    await composer.fill('Typed question for One');
    await expect(page.getByRole('log')).not.toContainText('Typed question for One');
    assert.equal(chatWrites(calls).length, 0);
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(page.getByRole('log')).toContainText('Workspace UI regression / agent-one: Typed question for One');
    await expect(composer).toHaveValue('');
    await page.getByRole('button', { name: 'Dictate into draft using verified on-device speech', exact: true }).click();
    const stop = page.getByRole('button', { name: 'Stop dictation and add final transcript to draft', exact: true });
    await expect(stop).toBeVisible();
    assert.equal(chatWrites(calls).length, 1, 'starting dictation does not send');
    await stop.click();
    await expect(composer).toHaveValue('Voice question for One');
    await expect(composer).toBeEditable();
    await expect(page.getByRole('log')).not.toContainText('Voice question for One');
    assert.equal(chatWrites(calls).length, 1, 'final transcript only updates the draft, never auto-sends');
    const voice = await page.evaluate(() => window.__localVoiceTest);
    assert.equal(voice.checks.length, 1);
    assert.equal(voice.checks[0].processLocally, true);
    assert.ok(voice.checks[0].langs.length > 0);
    assert.deepEqual(voice.starts, [{ processLocally: true, interimResults: false }]);
    await composer.fill('Voice question for One, reviewed');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(page.getByRole('log')).toContainText('Workspace UI regression / agent-one: Voice question for One, reviewed');
    const writes = chatWrites(calls);
    assert.equal(writes.length, 2);
    assert.equal(writes[0].body.messages.at(-1).content, 'Typed question for One');
    assert.equal(writes[1].body.messages.at(-1).content, 'Voice question for One, reviewed');
    assert.ok(writes.every(write => write.path === '/api/workspaces/' + ID + '/chat' && write.body.agent === 'agent-one' && write.headers.authorization === 'Bearer ' + KEY));
  } finally { await context.close(); }
});

test('an agent deep link remains the selected target after entering a workspace owner key', async () => {
  const { page, context, calls, visit } = await pageFixture({ saved: false });
  try {
    await visit('w/' + ID + '/agents/agent-two');
    await expect(page.getByRole('heading', { name: 'Open a workspace' })).toBeVisible();
    await expect(page.getByLabel('Workspace ID')).toHaveValue(ID);
    await page.getByLabel('Owner key', { exact: true }).fill(KEY);
    await page.getByRole('button', { name: 'Open workspace', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Message to Two', exact: true })).toBeEditable();
    await expect(page).toHaveURL(/\/agents\/agent-two$/);
    assert.equal(calls.filter(call => call.path === '/api/workspaces/' + ID).length, 1);
    assert.equal(chatWrites(calls).length, 0);
  } finally { await context.close(); }
});

test('preview with no model explains the failure and retains the unsent draft', async () => {
  const { page, context, calls, visit } = await pageFixture({ chatStatus: 503 });
  try {
    await visit('w/' + ID + '/agents/agent-two');
    const message = 'Keep this message for later.';
    const draft = page.getByRole('textbox', { name: 'Message to Two', exact: true });
    await draft.fill(message);
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('AI is not enabled');
    await expect(draft).toBeEditable();
    await expect(draft).toHaveValue(message);
    await expect(page.getByRole('log')).not.toContainText(message);
    assert.equal(chatWrites(calls).length, 1);
  } finally { await context.close(); }
});

test('local speech pack preparation requires opt-in and cancel or navigation discards late transcripts', async () => {
  const { page, context, calls, visit } = await pageFixture();
  try {
    await context.addInitScript(() => {
      const state = window.__voicePackTest = { installs: [], starts: [], aborts: 0 };
      class MockRecognition {
        processLocally = false;
        static async available() { return state.installs.length ? 'available' : 'downloadable'; }
        static async install(options) { state.installs.push(options); return true; }
        start() { state.starts.push(this.processLocally); this.onstart?.(); }
        stop() { this.onend?.(); }
        abort() { state.aborts++; }
      }
      const start = MockRecognition.prototype.start;
      MockRecognition.prototype.start = function () {
        const result = this.onresult, end = this.onend;
        state.late = () => { result?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'Late private transcript' } }] }); end?.(); };
        start.call(this);
      };
      Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: MockRecognition });
    });
    await visit('w/' + ID + '/agents/agent-one');
    const dictate = page.getByRole('button', { name: 'Dictate into draft using verified on-device speech' });
    await dictate.click();
    const prepare = page.getByRole('button', { name: 'Prepare local speech pack' });
    await expect(prepare).toBeVisible();
    assert.deepEqual(await page.evaluate(() => [window.__voicePackTest.installs, window.__voicePackTest.starts]), [[], []]);
    await prepare.click();
    await expect(page.getByText('Local speech pack ready. Choose Dictate to start the microphone.')).toBeVisible();
    assert.deepEqual(await page.evaluate(() => [window.__voicePackTest.installs.map(options => options.processLocally), window.__voicePackTest.starts]), [[true], []]);
    await dictate.click();
    const cancel = page.getByRole('button', { name: 'Cancel dictation without adding transcript' });
    await cancel.click();
    await page.evaluate(() => window.__voicePackTest.late());
    await expect(page.getByRole('textbox', { name: 'Message to One', exact: true })).toHaveValue('');
    await dictate.click();
    await expect(cancel).toBeVisible();
    await chooseAgent(page, 'agent-two');
    await expect(page.getByRole('textbox', { name: 'Message to Two', exact: true })).toBeEditable();
    await page.evaluate(() => window.__voicePackTest.late());
    await expect(page.getByRole('textbox', { name: 'Message to Two', exact: true })).toHaveValue('');
    assert.deepEqual(await page.evaluate(() => [window.__voicePackTest.starts, window.__voicePackTest.aborts]), [[true, true], 2]);
    assert.equal(chatWrites(calls).length, 0);
  } finally { await context.close(); }
});

test('reply playback only uses a local voice when requested and stops on agent switch', async () => {
  const { page, context, calls, visit } = await pageFixture();
  try {
    await context.addInitScript(() => {
      const playback = window.__replyVoiceTest = { spoken: [], stopped: 0 };
      const synth = new EventTarget();
      synth.getVoices = () => [
        { name: 'Remote default', lang: navigator.language, localService: false, default: true },
        { name: 'Local voice', lang: navigator.language, localService: true },
      ];
      synth.cancel = () => { playback.stopped++; };
      synth.speak = utterance => { playback.spoken.push({ text: utterance.text, voice: utterance.voice.name }); utterance.onstart?.(); };
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synth });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: class { constructor(text) { this.text = text; } } });
    });
    await visit('w/' + ID + '/agents/agent-one');
    await page.getByRole('textbox', { name: 'Message to One', exact: true }).fill('Read my test reply.');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    const read = page.getByRole('button', { name: 'Read reply aloud using a local device voice', exact: true });
    await expect(read).toBeEnabled();
    assert.equal(await page.evaluate(() => window.__replyVoiceTest.spoken.length), 0);
    await read.click();
    await expect(page.getByRole('button', { name: 'Stop reading reply aloud', exact: true })).toBeVisible();
    const before = await page.evaluate(() => window.__replyVoiceTest);
    assert.deepEqual(before.spoken, [{ text: 'Workspace UI regression / agent-one: Read my test reply.', voice: 'Local voice' }]);
    await chooseAgent(page, 'agent-two');
    await expect(page.getByRole('textbox', { name: 'Message to Two', exact: true })).toBeEditable();
    assert.equal(await page.evaluate(() => window.__replyVoiceTest.stopped), before.stopped + 1);
    assert.equal(chatWrites(calls).length, 1);
  } finally { await context.close(); }
});
