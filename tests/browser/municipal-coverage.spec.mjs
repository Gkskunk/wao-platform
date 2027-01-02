import {test,expect} from '@playwright/test';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,sep,extname} from 'node:path';
import {execFileSync} from 'node:child_process';

let out;
test.beforeAll(()=>{
  out=mkdtempSync(resolve(tmpdir(),'municipal-browser-'));
  execFileSync(process.execPath,['sites/municipal-think-tank/generator/generate.mjs','--state','CA','--out',out]);
});
test.afterAll(()=>{if(out)rmSync(out,{recursive:true,force:true});});

for(const width of [360,1280,768])test('local coverage filters, safety and state fallback '+width,async({browser})=>{
  const js=width!==768;
  const ctx=await browser.newContext({viewport:{width,height:900},hasTouch:width===360,javaScriptEnabled:js,reducedMotion:'reduce'});
  try {
    const page=await ctx.newPage(),errors=[];
    const origin='http://local-coverage.test', root=resolve(out,'public');
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript({path:'node_modules/axe-core/axe.min.js'});
    await page.route('**/*',route=>{
      const request=route.request(), url=new URL(request.url());
      const path=resolve(root,'.'+url.pathname);
      if(url.origin!==origin||request.method()!=='GET'||!path.startsWith(root+sep)||!existsSync(path)){
        errors.push(url.pathname);return route.abort();
      }
      return route.fulfill({path,contentType:({'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.json':'application/json'})[extname(path)]});
    });
    await page.goto(origin+'/directory/index.html');
    await page.getByRole('link',{name:/Explore coverage/}).click();
    await expect(page.getByRole('heading',{level:1})).toContainText('Municipal and chamber');
    if(js){
      await expect(page.locator('#matches')).toContainText('Showing');
      await page.locator('#next').click();
      await expect(page.locator('#matches')).toContainText('Showing 21');
      await page.locator('#prev').click();
      await page.locator('#region').selectOption('CA');
      await page.locator('#kind').selectOption('chamber');
      await page.locator('#source').selectOption('irs');
      await page.locator('#term').fill('hollywood chamber');
      const first=page.locator('#results li').first();
      await expect(first).toContainText('Hollywood Chamber of Commerce');
      const button=first.getByRole('button');
      if(width===360) await button.tap(); else await button.press('Enter');
      await expect(page.locator('#subject')).toBeFocused();
      await expect(page.locator('#prepare')).toBeDisabled();
      await page.locator('#consent').check();
      await page.locator('#prepare').press('Enter');
      await expect(page.locator('#decision')).toContainText('Nothing sent or claimed');
      const draft=JSON.parse(await page.locator('#intent').textContent());
      expect(Object.keys(draft)).toEqual(['candidate','snapshot','consent']);
      expect(draft.candidate).toMatch(/^us:chamber:v1:ca:/);
      const problems=await page.evaluate(async()=>(await axe.run(document,{preload:false,runOnly:['wcag2a','wcag2aa','wcag21aa']})).violations.map(v=>[v.id,v.nodes[0].target]));
      expect(problems).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(button).toBeFocused();
      await expect(page.locator('#intent')).toHaveText('');
      await page.locator('#gap').selectOption('population');
      await expect(page.locator('#matches')).toContainText('No matching');
      await page.locator('#clear').click();
      await page.locator('#term').fill('us:place:0644000');
      await page.locator('#results a').first().click();
      await page.getByRole('link',{name:/Review evidence for us:place:0644000/}).click();
      await expect(page.locator('#results li')).toHaveCount(1);
      await expect(page.locator('#results')).toContainText('City of Los Angeles');
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.getByRole('link',{name:'California',exact:true}).click();
    await expect(page.locator('h1')).toHaveText('California');
    expect(errors).toEqual([]);
  } finally {await ctx.close();}
});
