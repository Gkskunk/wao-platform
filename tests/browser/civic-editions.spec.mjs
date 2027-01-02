import {test,expect} from '@playwright/test';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';

const cases=[
  ['la','la-231594','Two clocks','GMT+00:00'],
  ['glendale','glendale-3874','Field 3','License class'],
  ['burbank','bor-permit-01','four business days','Monday through Thursday'],
  ['hollywood','hollywood-policy','mandate','Association meeting']
];
let out;
test.beforeAll(()=>{
  out=mkdtempSync(join(tmpdir(),'editions-'));
  execFileSync(process.execPath,['sites/municipal-think-tank/generator/generate.mjs','--state','CA','--out',out]);
});
test.afterAll(()=>{if(out) rmSync(out,{recursive:true,force:true});});
for(const width of [320,390,1366]) test('guest edition to source-bound draft '+width,async({browser})=>{
  const context=await browser.newContext({offline:true,reducedMotion:'reduce',hasTouch:width<500,viewport:{width,height:850}});
  const page=await context.newPage(), errors=[];
  await page.addInitScript({path:'node_modules/axe-core/axe.min.js'});
  page.on('request',r=>{if(!r.url().startsWith('file:')) errors.push(r.url());});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error') errors.push(e.text());});
  const path=p=>pathToFileURL(join(out,'public',p)).href;
  const {places}=JSON.parse(readFileSync(join(out,'public/desk/records.json')));
  const fits=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for(const [key,id,title,limit] of cases){
    await page.goto(path('ca/'+places[key].slug+'/index.html'));
    await page.getByText('Explore the local think tank').press('Enter');
    await expect(page.locator('h1')).toContainText(title);
    await expect(page.locator('body')).toContainText(limit);
    await expect(page.locator('iframe,video,img,audio,form,script:not([src])')).toHaveCount(0);
    expect(await page.locator('script').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('src'))))
      .toEqual(['snapshot.js','film-contract.js','film-review.js']);
    await expect(page.locator('[aria-current]')).toHaveText(places[key].name);
    // Inspect the loaded DOM without axe re-fetching CSS under connect-src none.
    const findings=await page.evaluate(async()=> (await axe.run(document,{preload:false,runOnly:['wcag2a','wcag2aa','wcag21aa']})).violations.map(v=>v.id));
    expect(findings).toEqual([]);
    await fits();
    if(key==='burbank'){
      await expect(page.locator('#evidence details[open]')).toContainText('HOLD');
      const five=page.getByText('5 qualifying days',{exact:true});
      if(width<500) await five.tap(); else await five.press('Enter');
      await expect(page.getByText(/Timing threshold only/)).toBeVisible();
    }
    await page.locator('section:last-of-type summary').first().press('Enter');
    await fits();
    await page.getByText('Draft a response',{exact:false}).press('Enter');
    await expect(page.locator('#basis')).toHaveValue(id);
    if(key==='la') await expect(page.locator('#question')).toHaveValue(/deadline labels conflict/);
    await expect(page.locator('#gate')).toContainText('unclaimed');
    await page.locator('#forward').press('Enter');
    await page.locator('#role').selectOption({index:1});
    await page.locator('#forward').press('Enter');
    await fits();
    await expect(page.locator('#download')).toBeDisabled();
    await page.locator('#confirm').press('Space');
    const download=page.waitForEvent('download');
    await page.locator('#download').press('Enter');
    const draft=JSON.parse(readFileSync(await (await download).path()));
    expect(draft.sources[0].id).toBe(id);
    expect(draft.contribution).toBe(draft.sources[0].task);
    expect(draft.contributor).toBe('Agent (simulated)');
    expect([draft.independentCheck,draft.humanDecision]).toEqual(['pending','pending']);
    expect([draft.official,draft.externalAction]).toEqual([false,false]);
    await page.locator('#back').press('Enter');
    await expect(page.locator('#download')).toBeDisabled();
  }
  await page.goto(path('desk/index.html')+'?place=glendale&story=bor-permit-01#studio');
  await expect(page.locator('#basis')).toHaveValue('glendale-3874');
  await page.goto(path('desk/index.html')+'?place=la&story=la-231594#studio');
  await page.locator('#basis').selectOption('la-budget');
  await expect(page.locator('#note')).toHaveValue('');
  await page.goto(path('desk/hollywood.html'));
  await page.getByText(/Pathways demo/).press('Enter');
  await expect(page.locator('#help')).toContainText('No intake');
  expect(errors).toEqual([]);
  await context.close();
});
