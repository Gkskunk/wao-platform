import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { gzipSync } from 'node:zlib';
import { readdirSync, readFileSync } from 'node:fs';

test('entry JS and CSS fit the compressed budget', () => {
  const dir = 'dist/team/assets/';
  const files = readdirSync(dir).filter(f => /^index-.*\.(js|css)$/.test(f));
  expect(files).toHaveLength(2);
  expect(files.reduce((n,f) => n + gzipSync(readFileSync(dir + f)).length, 0)).toBeLessThan(140000);
});

for (const width of [375,1440]) {
  test('guest mission, text parity and navigation at ' + width, async ({ page, baseURL }) => {
    if (!baseURL || new URL(baseURL).hostname !== '127.0.0.1') throw Error('Run on loopback only');
    const unexpected = [];
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== new URL(baseURL).origin || request.method() !== 'GET' ||
          /^(fetch|xhr|media)$/.test(request.resourceType()) || url.pathname.startsWith('/api/')) {
        unexpected.push(url.pathname);
        return route.abort();
      }
      return route.continue();
    });
    await page.setViewportSize({width, height:width === 375 ? 812 : 900});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.goto('/#/');
    await expect(page.locator('.lw')).toBeVisible();
    await expect(page.locator('.lw-mission')).toContainText('Fictional activity');
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const paths = await page.locator('#root a').evaluateAll(links => links.map(a => a.getAttribute('href')));
    expect(paths).toEqual(expect.arrayContaining(['#/','#/start','#/connect','#/team','#/net','#/net/intentions','#/net/arena','#/net/market']));
    if (process.env.WAO_SHOTS) {
      await page.screenshot({path:process.env.WAO_SHOTS+'/'+width+'.png',fullPage:true});
    }
    await page.getByRole('button',{name:'Explore the world'}).press('Enter');
    await expect(page.locator('#lw-mission')).toBeFocused();
    const records = [];
    for (const kind of ['City','Chamber','Business','Think tank','Entertainment']) {
      const button = page.getByRole('button',{name:kind+' WAO,'});
      await button.press('Space');
      await expect(button).toHaveAttribute('aria-pressed','true');
      const item = page.locator('.lw article');
      await expect(item).toHaveAttribute('data-id',kind);
      await expect(item).toContainText('Independent check · simulated');
      records.push(await item.textContent());
    }
    for (const plain of [false,true]) {
      if (plain) await page.locator('.lw-switch').press('Enter');
      const results = await new AxeBuilder({page}).analyze();
      expect(results.violations.filter(v=>['critical','serious'].includes(v.impact)).map(v=>v.id)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    expect(await page.locator('.lw article').allTextContents()).toEqual(records);
    await expect(page.locator('.lw-art,.lw-map')).toHaveCount(0);
    await page.locator('.lw-switch').press('Enter');
    await expect(page.locator('.lw article')).toHaveAttribute('data-id','Entertainment');
    expect(unexpected).toEqual([]);
  });
}
