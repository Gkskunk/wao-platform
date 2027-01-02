import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from './server.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');

for (const width of [390, 1280]) test('mock inbox, keyboard, receipts and axe at ' + width, async t => {
  const { server, origin, launch } = await start();
  t.after(() => server.close());
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport:{ width, height:844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    errors.push('Nonlocal request');
    return route.abort();
  });
  await page.goto(origin + '/#' + launch);
  const button = name => page.getByRole('button', { name, exact:true });
  const sales = page.locator('[data-id="sales"]');
  await sales.waitFor();
  assert.equal(await page.locator('article').count(), 3);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  async function scan() {
    const result = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(result.violations.map(v => [v.id, v.nodes.map(n => n.target)]), []);
  }
  await scan();
  await button('Approve Sales WAO').click();
  await button('Cancel').waitFor();
  await scan();
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state:'hidden' });
  await page.getByText('Cancelled. No decision recorded.').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'approve');
  assert.match(await sales.innerText(), /Pending/);
  await page.keyboard.press('Enter');
  await button('Confirm approve').click();
  await button('Revoke Sales WAO').click();
  await button('Confirm revoke').click();
  await sales.getByText('Revoked / Inactive').waitFor();
  await button('Decline Preparedness WAO').click();
  await button('Confirm decline').click();
  await page.getByText('Declined / Inactive').waitFor();
  await page.reload();
  await sales.locator('summary').click();
  assert.equal(await sales.locator('pre').count(), 3);
  assert.match(await sales.innerText(), /"active": false/);
  await scan();
  assert.deepEqual(errors, []);
});
