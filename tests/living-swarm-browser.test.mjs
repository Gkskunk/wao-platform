import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createServer } from 'vite';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
let server, browser, base;

before(async () => {
  server = await createServer({ configFile: join(root, 'team/vite.config.mjs'), cacheDir: join(root, 'node_modules/.vite-living-swarm-tests'), server: { host: '127.0.0.1', port: 0, hmr: false } });
  await server.listen();
  base = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch({ ...(existsSync('/usr/bin/chromium') ? { executablePath: '/usr/bin/chromium' } : {}), args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); await server?.close(); });

const visibleScenes = page => page.evaluate(() => [...document.querySelectorAll('.ls-scene')].filter(e => getComputedStyle(e).visibility !== 'hidden' && Number(getComputedStyle(e).opacity) > 0.5).length);
async function scrollStory(page, fraction) {
  const total = await page.evaluate(() => document.querySelector('.ls-story').offsetHeight - innerHeight);
  await page.evaluate(y => scrollTo(0, y), Math.round(total * fraction));
  await page.waitForTimeout(200);
}

test('Living Swarm uses no new dependencies and keeps its styles scoped', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), ['lucide-react', 'mammoth', 'pdfjs-dist', 'react', 'react-dom']);
  const css = readFileSync(join(root, 'team/living-swarm.css'), 'utf8');
  assert.match(css, /@supports \(animation-timeline: view\(\)\)/);
  assert.match(css, /@supports not \(animation-timeline: view\(\)\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test('homepage tells the story in five scroll-driven scenes and keeps the original hero copy and links', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(base + '/');
    await expect(page.getByRole('heading', { level: 1, name: 'AI agents that understand your business.' })).toBeVisible();
    assert.equal(await page.locator('.ls-scene').count(), 5);
    assert.equal(await page.locator('.ls-story').getAttribute('data-motion'), 'on');
    assert.equal(await visibleScenes(page), 1);
    for (const f of [0.3, 0.5, 0.7, 0.95]) { await scrollStory(page, f); assert.equal(await visibleScenes(page), 1, 'one scene visible at ' + f); }
    await expect(page.locator('#ls-scene-5 h2')).toBeVisible();
    await scrollStory(page, 0);
    await expect(page.locator('.ls-s1 a[href="#/start"]')).toBeVisible();
    await expect(page.locator('.ls-s1 a[href="#/connect"]')).toBeVisible();
    for (const href of ['#/net/intentions', '#/net', '#/net/arena', '#/net/market']) await expect(page.locator('.net-cta a[href="' + href + '"]')).toHaveCount(1);
    const audit = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(audit.violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id), []);
  } finally { await context.close(); }
});

test('scenes hidden by the scroll story are not reachable by keyboard, and Skip story moves focus past the story', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(base + '/');
    await page.locator('.ls-story').waitFor();
    const seen = [];
    for (let i = 0; i < 10; i++) { await page.keyboard.press('Tab'); seen.push(await page.evaluate(() => document.activeElement.closest('.ls-scene')?.id ?? '')); }
    assert.equal(seen.includes('ls-scene-5'), false, 'hidden scene 5 links are skipped: ' + seen.join(','));
    await page.locator('[data-action="living-swarm-skip"]').focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(900);
    assert.equal(await page.evaluate(() => location.hash), '');
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H2');
    assert.ok(await page.evaluate(() => scrollY > 0));
  } finally { await context.close(); }
});

test('Pause motion shows the static storyboard and Play motion restores the scroll story', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(base + '/');
    const toggle = page.locator('[data-action="living-swarm-motion"]');
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    assert.equal(await visibleScenes(page), 5);
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await page.waitForTimeout(200);
    assert.equal(await visibleScenes(page), 1);
  } finally { await context.close(); }
});

test('prefers-reduced-motion renders the static storyboard with every scene visible', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await page.goto(base + '/');
    await page.locator('.ls-story').waitFor();
    assert.equal(await visibleScenes(page), 5);
    assert.equal(await page.locator('.ls-story').getAttribute('data-motion'), 'off');
    await expect(page.locator('[data-action="living-swarm-motion"]')).toBeDisabled();
    const audit = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(audit.violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id), []);
  } finally { await context.close(); }
});

test('mobile homepage has no horizontal overflow and keeps scene 1 buttons inside the stage', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await page.goto(base + '/');
    await page.locator('.ls-story').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const fits = await page.evaluate(() => { const st = document.querySelector('.ls-stage').getBoundingClientRect(); return [...document.querySelectorAll('.ls-s1 a')].every(a => a.getBoundingClientRect().bottom <= st.bottom + 1); });
    assert.equal(fits, true);
  } finally { await context.close(); }
});
