import {test,expect} from '@playwright/test';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {solid,fixture} from '../helpers/film-fixture.mjs';
import {data} from '../../scripts/civic-film-sidecar.mjs';
if(process.env.WAO_FILM_BROWSER==='chrome')test.use({channel:'chrome',launchOptions:{}});
const keys=['oxnard','duluth','santa-fe'];
const root='sites/municipal-think-tank/generator/generate.mjs';
let dir;
test.beforeAll(()=>{
  dir=mkdtempSync(join(tmpdir(),'regional-'));
  for(const mode of ['present','missing'])execFileSync(process.execPath,[root,'--state','CA','--out',join(dir,mode),
    ...(mode==='missing'?['--without-regional-evidence']:[])]);
});
test.afterAll(()=>{if(dir)rmSync(dir,{recursive:true,force:true});});
const local=(file,mode='present')=>new URL(file,pathToFileURL(join(dir,mode,'public/desk/index.html'))).href;
async function open(browser,width) {
  const ctx=await browser.newContext({offline:true,reducedMotion:'reduce',hasTouch:width<500,viewport:{width,height:850}});
  const page=await ctx.newPage(),errors=[];
  page.on('request',r=>{if(!/^(file|blob):/.test(r.url()))errors.push(r.url());});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text());});
  await page.clock.setFixedTime(new Date('2027-01-02T21:30:00Z'));
  await page.addInitScript({path:'node_modules/axe-core/axe.min.js'});
  const q=s=>page.locator(s),enter=s=>q(s).press('Enter');
  async function check(){
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const issues=await page.evaluate(async()=> (await axe.run(document,{preload:false,runOnly:['wcag2a','wcag2aa','wcag21aa']})).violations.map(v=>[v.id,v.nodes[0].target]));
    expect(issues).toEqual([]);
    expect(errors).toEqual([]);
  }
  return {page,q,enter,check,close:async()=>{expect(errors).toEqual([]);await ctx.close();}};
}
for(const width of [320,390,768,1280])test('regional evidence to paired proposal '+width,async({browser})=>{
  const {page,q,check,enter,close}=await open(browser,width);
  for(const key of keys){
    const p=data.regional.places[key],rows=data.regional.records.filter(r=>r.place===key);
    await page.goto(local('index.html'));
    await enter('nav a[href="'+key+'.html"]');
    await expect(q('h1')).toHaveText(p.lead[1]);
    await expect(q('#evidence a[href^="https:"]')).toHaveCount(2);
    await expect(q('.chronology time')).toHaveCount(3);
    await enter('.challenge summary');
    await expect(q('.challenge')).toContainText(p.check);
    await enter('#cut-text summary');
    await expect(q('#cut-text li')).toHaveCount(5);
    await expect(q('video')).toHaveCount(0);
    await check();
    await enter('.crosscheck a[href*="explore"]');
    await expect(q('#geo circle')).toHaveCount(3);
    await expect(q('#events li')).toHaveCount(2);
    await expect(q('#decision')).toContainText(p.hold);
    await expect(q('#split article')).toHaveCount(2);
    await enter('#list');
    await expect(q('#geo')).toBeHidden();
    if(width===390)await q('#map').tap();else await enter('#map');
    await expect(q('#geo')).toBeVisible();
    await check();
    await enter('#paired');
    await expect(q('#gate')).toContainText('No claim exercise');
    await expect(q('#citation')).toContainText(rows[1].source);
    await expect(q('#basis')).toHaveValue(rows[0].id);
    await enter('#forward');
    await expect(q('#a')).toHaveValue(p.options[0]);
    await expect(q('#b')).toHaveValue(p.options[2]);
    await enter('#forward');
    await expect(q('#brief')).toContainText(p.check);
    await expect(q('#download')).toBeDisabled();
    await check();
    await q('#confirm').press('Space');
    const download=page.waitForEvent('download');
    await enter('#download');
    const result=JSON.parse(readFileSync(await (await download).path()));
    expect(result.sources.map(r=>r.id)).toEqual(rows.map(r=>r.id));
    expect(result).toMatchObject({independentTask:p.check,exerciseOnly:true,independentCheck:'pending',official:false,externalAction:false,comparison:{status:'HOLD'}});
  }
  await close();
});
test('regional film desk runs only on matched local evidence and in-window synthetic bytes',async({browser})=>{
  const {page,q,enter,check,close}=await open(browser,320),video=solid();
  for(const key of keys){
    await page.goto(local(key+'.html'));
    const m=await fixture(key,video);
    await q('#cut').setInputFiles({name:'signal.mp4',mimeType:'video/mp4',buffer:video});
    const select=async obj=>{
      await q('#side').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(FilmContract.encode(obj))});
      await enter('#verify-cut');
    };
    await select(await fixture(key,video,'unknown'));
    await expect(q('#cut-status')).toContainText('rights unknown');
    await select({...m,source:'changed'});
    await expect(q('#cut-status')).toContainText('No match');
    await select(m);
    await expect(q('#cut-status')).toContainText('Bytes match');
    expect(await q('video').evaluate(async v=>{await v.play();v.pause();return v.duration;})).toBe(10);
    await enter('#screen li:last-child button');
    await expect(q('.current-caption')).toHaveText(data.regional.places[key].beats[1]);
    await check();
    await enter('#clear-cut');
    await expect(q('video')).toHaveCount(0);
  }
  await close();
});
test('absent regional package holds direct links while original four remain usable',async({browser})=>{
  const {page,q,check,close}=await open(browser,320);
  for(const file of [...keys.map(k=>k+'.html'),'explore.html?place=duluth','index.html?place=santa-fe']){
    await page.goto(local(file,'missing'));
    await expect(q('main')).toContainText('2027-01-02 evidence pack missing');
    await expect(q('video,input[type=file],#wizard')).toHaveCount(0);
    await check();
  }
  await page.goto(local('la.html','missing'));
  await expect(q('#verify-cut')).toBeVisible();
  await close();
});
