import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root = new URL('../sites/municipal-think-tank/build/public/',import.meta.url);
const {places} = JSON.parse(readFileSync(new URL('desk/records.json',root)));
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
try {
  for (const width of [1280,360]) {
    const page = await browser.newPage({viewport:{width,height:850},offline:true});
    const errors = [];
    page.setDefaultTimeout(4000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if (!r.url().startsWith('file:')) errors.push(r.url())});
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text())});
    await page.clock.setFixedTime(new Date('2027-01-01T22:00Z'));
    for (const [key,p] of Object.entries(places)) {
      const profile = new URL('ca/'+p.slug+'/index.html',root).href;
      await page.goto(profile);
      await page.getByText('Open civic desk',{exact:false}).press('Enter');
      await page.waitForSelector('article');
      assert.equal(await page.inputValue('#place'),key);
      assert.ok(await page.locator('article').count()>=2);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.locator('#profile').press('Enter');
      await page.waitForURL(profile);
    }
    await page.goto(new URL('desk/index.html',root).href);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'results');
    await page.selectOption('#kind','Solicitation');
    assert.equal(await page.locator('article').count(),3);
    await page.fill('#query','no-match');
    assert.equal(await page.locator('article').count(),0);
    await page.click('#reset');
    await page.selectOption('#reason','Clock conflict');
    assert.equal(await page.locator('article').count(),1);
    await page.locator('article > details > summary').press('Enter');
    const button = name=>page.getByRole('button',{name});
    assert.ok(await button('Mock human approval').isDisabled());
    for (const name of ['Draft note','Check gaps','Mock human approval','Verify receipts'])
      await button(name).press('Enter');
    await page.getByText('Chain matches',{exact:false}).waitFor();
    await page.getByText('Receipt JSON').press('Enter');
    const log = JSON.parse(await page.textContent('article code'));
    assert.deepEqual(log.map(e=>e.actor),['researcher','checker','human']);
    assert.equal(log[2].previous,log[1].digest);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.getByText('Pathways demo',{exact:true}).press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'help');
    for (const topic of ['housing','access','business']) {
      await page.selectOption('#topic',topic);
      assert.ok((await page.textContent('#guide')).length>50);
    }
    await page.getByText('Back to filters').press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'place');
    assert.deepEqual(errors,[]);
    console.log(width,'offline: four profile round trips, filters, keyboard, receipt replay, Pathways, no errors or remote requests');
    await page.close();
  }
} finally { await browser.close(); }
