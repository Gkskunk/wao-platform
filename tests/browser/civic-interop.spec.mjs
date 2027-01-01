import {test,expect} from '@playwright/test';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';

let out;
test.beforeAll(()=>{
  out=mkdtempSync(join(tmpdir(),'wao-4c-'));
  execFileSync(process.execPath,['sites/municipal-think-tank/generator/generate.mjs','--state','CA','--out',out]);
});
test.afterAll(()=>{if(out) rmSync(out,{recursive:true,force:true});});

for (const width of [360,1280]) test('offline discovery, rehearsal and policy export '+width,async({page,context})=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('request',r=>{if(!r.url().startsWith('file:')) errors.push(r.url());});
  await context.setOffline(true);
  await page.setViewportSize({width,height:820});
  const local=path=>pathToFileURL(join(out,'public',path)).href;
  const at=id=>page.locator('#'+id);
  const fits=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for (const [zip,name] of [['90012','Los Angeles'],['91201','Glendale'],['90028','Hollywood Chamber'],['91501','Burbank']]) {
    await page.goto(local('desk/index.html')+'#discover');
    await at('lookup').fill('99999');
    await expect(at('matches')).toContainText('No pilot match');
    await at('lookup').fill(zip+'-1234');
    if(zip==='90028') await expect(page.locator('#matches a')).toHaveCount(2);
    await page.locator('#matches a').filter({hasText:name}).press('Enter');
    await expect(page.locator('body')).toContainText('Unclaimed');
    await page.getByText('Open civic desk',{exact:false}).press('Enter');
    await expect(at('gate')).toContainText(name);
    await expect(page.locator('article').first()).toContainText('checked');
    if(name==='Burbank') await expect(at('scope')).toContainText('211');
    const button=page.locator('#gate button');
    for (const label of ['Start simulated','Simulate independent','Simulate human']) {
      await expect(button).toContainText(label);
      await button.press('Enter');
    }
    await expect(button).toBeDisabled();
    await expect(button).toContainText('still unclaimed');
    await expect(page.locator('#gate code')).toContainText(/SHA-256 [a-f0-9]{64}/);
    await fits();
  }
  for (let i=0;i<6;i++) {
    await at('example').selectOption(String(i));
    const question=await at('question').inputValue();
    await at('forward').press('Enter');
    await at('cost').fill('1200');
    await at('ceiling').fill('1000');
    const option=await at('b').inputValue();
    await at('b').fill(await at('a').inputValue());
    await at('note').fill('Compare the dated packet <img> to the minutes.');
    await at('forward').press('Enter');
    await expect(at('feedback')).toContainText('distinct');
    await at('b').fill(option);
    await at('forward').press('Enter');
    await expect(at('brief')).toContainText(question);
    await expect(page.locator('#brief img')).toHaveCount(0);
    await expect(at('download')).toBeDisabled();
    await fits();
    await at('confirm').press('Space');
    const event=page.waitForEvent('download');
    await at('download').press('Enter');
    const draft=JSON.parse(readFileSync(await (await event).path(),'utf8'));
    expect(draft.official).toBe(false);
    expect(draft.externalAction).toBe(false);
    expect(draft.frames).toHaveLength(3);
    expect(draft.proposalUSD).toBe(1200);
    expect(draft.overCeilingUSD).toBe(200);
    expect(draft.adoptedUSD).toBeNull();
    expect(draft.question).toBe(question);
    if(!i) expect(draft.sources.map(r=>r.id)).toEqual(['burbank-winter','burbank-housing']);
    await at('back').press('Enter');
    await at('forward').press('Enter');
    await expect(at('download')).toBeDisabled();
  }
  await page.reload();
  await expect(at('note')).toHaveValue('');
  expect(errors).toEqual([]);
});
