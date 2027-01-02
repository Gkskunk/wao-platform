// Offline review of a completed build, run from the site folder.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname, extname, sep } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { DISCLAIMER, validateProfile, WAO_STATUS } from './build.mjs';
import { deskFor } from './desk/build.mjs';
import { identity } from './coverage.mjs';

const dir = resolve(process.argv[2] || 'build'), root = join(dir,'public');
const json = path => JSON.parse(readFileSync(path,'utf8'));
const m = json(join(dir,'manifest.json'));
const pages = readdirSync(root,{recursive:true}).filter(f => /^[a-z]{2}\/[^/]+\/index\.html$/.test(f));
assert.equal(pages.length,m.organization_pages);
const names = json(join(root,'directory/names.json'));
assert.equal(names.length,pages.length);
const index = new Set(names.map(([state,slug]) => state.toLowerCase() + '/' + slug));
assert.equal(index.size,pages.length);
let links = 0;
for (const page of pages) {
  const key = dirname(page);
  assert(index.has(key));
  const profile = json(join(dir,'content/orgs',key+'.json'));
  const proposal = json(join(dir,'content/waos',key+'.json'));
  assert.deepEqual(profile.binding,{candidateId:identity(profile),entityStatus:'candidate',claimStatus:'unclaimed',snapshot:m.source_snapshot});
  assert.deepEqual(proposal.binding,profile.binding);
  assert.deepEqual(validateProfile(profile),[]);
  assert.equal(profile.draft,true);
  assert.equal(proposal.status,WAO_STATUS);
  assert.equal(proposal.organization.name,profile.name);
  const html = readFileSync(join(root,page),'utf8');
  assert(html.includes('Unclaimed · activation disabled.'), key);
  assert(html.includes(DISCLAIMER) && html.includes('noindex') && html.includes('Evidence coverage'));
  assert(!/<(?:form|script|iframe)\b|mailto:|tel:|[\w.-]+@[\w.-]+\.[a-z]+/i.test(html),key);
  for (const [,href] of html.matchAll(/href="([^"]+)"/g)) {
    if (/^(https:\/\/|#)/.test(href)) continue;
    if (href.includes('?')) {
      assert(deskFor(profile));
      assert.equal(href,'../../desk/index.html?place='+deskFor(profile));
    }
    if (href.includes('#')) assert.equal(href,'../../coverage/index.html#'+profile.binding.candidateId);
    const dest = resolve(root,key,href.split(/[?#]/)[0]);
    assert(dest.startsWith(root+sep) && existsSync(dest),key+' '+href);
    links++;
  }
}
console.log({candidates:pages.length,localLinks:links});
// Serve only intercepted local files. A non-local HTTP request fails the check.
const browser = await chromium.launch();
const origin = 'http://municipal.test';
try {
  for (const width of [360,1280,768]) {
    const enabled = width !== 768;
    const page = await browser.newPage({viewport:{width,height:900},hasTouch:width===360,reducedMotion:'reduce',javaScriptEnabled:enabled});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*',route => {
      const url = new URL(route.request().url());
      if (url.href === origin + '/axe-test.js') return route.fulfill({body:readFileSync(new URL(import.meta.resolve('axe-core'))),contentType:'application/javascript'});
      const path = resolve(root,'.'+url.pathname);
      if (url.origin !== origin || !path.startsWith(root+sep) || !existsSync(path) || route.request().method() !== 'GET') {
        errors.push(url.pathname);
        return route.abort();
      }
      return route.fulfill({path,contentType:({'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.json':'application/json'})[extname(path)]});
    });
    page.setDefaultTimeout(6000);
    const audit = async () => {
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (!enabled) return;
      await page.addScriptTag({url:origin + '/axe-test.js'});
      const findings = await page.evaluate(async () => (await axe.run(document)).violations.filter(v=>['critical','serious'].includes(v.impact)).map(v=>v.id));
      assert.deepEqual(findings,[]);
    };
    await page.goto(origin+'/index.html');
    await page.waitForURL('**/directory/index.html');
    await audit();
    if (enabled) {
      const input = page.locator('#zip');
      for (const [q,expected] of [['123','five-digit'],['zzzzznotfound','No matching'],['San José','candidates'],['90028','Hollywood Chamber of Commerce']]) {
        await input.fill(q);
        await input.press('Enter');
        await page.locator('#zip-result').getByText(expected,{exact:false}).first().waitFor();
      }
      const result = page.locator('#zip-result a').filter({hasText:'Hollywood Chamber of Commerce'}).first();
      if (width===360) await result.tap(); else await result.press('Enter');
      await page.locator('#sources').waitFor();
      await audit();
      await page.goto(origin+'/directory/index.html');
    }
    await page.getByRole('link',{name:'California',exact:true}).click();
    if (enabled) {
      await page.locator('#filter').fill('City of Los Angeles');
      await page.locator('#count').getByText(/match/).waitFor();
    }
    await page.getByRole('link',{name:'City of Los Angeles',exact:true}).click();
    await page.getByRole('heading',{level:1,name:'City of Los Angeles',exact:true}).waitFor();
    await audit();
    if (enabled) {
      await page.getByText('Open civic desk',{exact:false}).press('Enter');
      await page.locator('#la-231594').waitFor();
      await audit();
    }
    assert.deepEqual(errors,[]);
    console.log({width,javaScript:enabled,errors});
    await page.close();
  }
} finally { await browser.close(); }
