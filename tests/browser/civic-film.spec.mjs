import {test,expect} from '@playwright/test';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {fixture,solid} from '../helpers/film-fixture.mjs';

// Replace the global executablePath for this file only: an explicit path overrides channel.
const filmBrowser=process.env.WAO_FILM_BROWSER;
if(filmBrowser!==undefined){
  if(filmBrowser!=='chrome') throw Error('Unsupported WAO_FILM_BROWSER; expected chrome');
  test.use({channel:'chrome',launchOptions:{}});
}

let out,media;
test.beforeAll(({browser,channel,launchOptions})=>{
  if(filmBrowser){
    expect(channel).toBe('chrome');
    expect(launchOptions.executablePath).toBeUndefined();
    console.log('Film suite:',channel,browser.version());
  }
  out=mkdtempSync(join(tmpdir(),'review-film-'));
  execFileSync(process.execPath,['sites/municipal-think-tank/generator/generate.mjs','--state','CA','--out',out]);
  media=solid();
});
test.afterAll(()=>{if(out)rmSync(out,{recursive:true,force:true});});
const edition=key=>pathToFileURL(join(out,'public/desk',key+'.html')).href;
const movie=buffer=>({name:'local-example.mp4',mimeType:'video/mp4',buffer});
const side=m=>({name:'local-example.json',mimeType:'application/json',buffer:Buffer.from(FilmContract.encode(m))});
for(const width of [320,390,1366])test('opt-in film desk, captions and local notes '+width,async({browser})=>{
  const ctx=await browser.newContext({offline:true,hasTouch:width<500,reducedMotion:'reduce',viewport:{width,height:860}});
  const page=await ctx.newPage(),errors=[];
  page.on('request',r=>{if(!/^(file|blob):/.test(r.url()))errors.push(r.url());});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text());});
  await page.clock.setFixedTime(new Date('2027-01-02T15:00:00Z'));
  await page.addInitScript({path:'node_modules/axe-core/axe.min.js'});
  const q=s=>page.locator(s),enter=s=>q(s).press('Enter');
  for(const key of ['la','glendale','burbank','hollywood']){
    await page.goto(edition(key));
    await enter('a[href="#film"]');
    await expect(q('video')).toHaveCount(0);
    await expect(q('#export-cut')).toBeDisabled();
    const m=await fixture(key,media);
    await q('#cut').setInputFiles(movie(media));
    await expect(q('#verify-cut')).toBeDisabled();
    await q('#side').setInputFiles(side(m));
    if(width===390)await q('#verify-cut').tap();else await enter('#verify-cut');
    await expect(q('#cut-status')).toContainText('Bytes match',{timeout:4000});
    await expect(q('video')).toBeVisible();
    expect(await q('video').evaluate(v=>[v.paused,v.muted,v.textTracks[0].cues.length])).toEqual([true,true,2]);
    expect(await q('video').evaluate(async v=>{
      await v.play();
      v.pause();
      return [v.videoWidth,v.videoHeight,v.duration,v.error===null];
    })).toEqual([1920,1080,10,true]);
    await expect(q('#screen')).toContainText(m.sha256);
    await expect(q('#screen')).toContainText(m.source);
    await enter('#screen li:last-child button');
    await expect(q('.current-caption')).toHaveText(m.timeline[1].caption);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const axe=await page.evaluate(async()=> (await window.axe.run(document,{preload:false,runOnly:['wcag2a','wcag2aa','wcag21aa']})).violations.map(v=>[v.id,v.nodes[0].target]));
    expect(axe).toEqual([]);
    await expect(q('#record-cut')).toBeDisabled();
    await q('#attest-cut').press('Space');
    await expect(q('#export-cut')).toBeDisabled();
    await enter('#record-cut');
    const pending=page.waitForEvent('download');
    await enter('#export-cut');
    const note=JSON.parse(readFileSync(await (await pending).path()));
    expect(note).toMatchObject({untrusted:true,official:false,externalAction:false,release:'HOLD',mediaSha256:m.sha256,
      place:key,sourceSnapshot:m.sourceSnapshot,binding:m.binding,sidecarSha256:await FilmContract.hash(side(m).buffer)});
    expect(JSON.stringify(note)).not.toContain('local-example');
    await q('#side').setInputFiles(side(m));
    await expect(q('video')).toHaveCount(0);
    await expect(q('#export-cut')).toBeDisabled();
    await expect(q('#attest-cut')).not.toBeChecked();
    await enter('#clear-cut');
    expect(await page.evaluate(()=>[localStorage.length,sessionStorage.length])).toEqual([0,0]);
  }
  expect(errors).toEqual([]);
  await ctx.close();
});
test('wrong edition, altered bytes, undeclared rights, stale and late reads stay held',async({page,context})=>{
  await context.setOffline(true);
  await page.clock.setFixedTime(new Date('2027-01-02T15:00:00Z'));
  await page.goto(edition('la'));
  const m=await fixture('la',media),q=s=>page.locator(s);
  async function run(bytes,json){
    await q('#cut').setInputFiles(movie(bytes));
    await q('#side').setInputFiles(side(json));
    await q('#verify-cut').click();
  }
  // Matching digest but undecodable bytes must take the real media-error path, not the duration path.
  const invalid=Buffer.from('not an MP4');
  for(const [bytes,json,reason] of [[invalid,await fixture('la',invalid),'Cannot decode'],
    [media,await fixture('glendale',media),'No match'],[media.subarray(1),m,'No match'],
    [media,{...m,source:'unlisted'},'No match'],[media,{...m,rights:'unknown'},'No match'],
    [media,await fixture('la',media,'unknown'),'rights unknown'],[media,await fixture('la',media,'documented-local-review','hero'),'duration']]){
    await run(bytes,json);
    await expect(q('#cut-status')).toContainText(reason);
    await expect(q('#export-cut')).toBeDisabled();
    await expect(q('video')).toHaveCount(0);
  }
  await page.evaluate(()=>{
    const read=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=async function(){
      if(this.type==='video/mp4')await new Promise(resolve=>window.finishRead=resolve);
      return read.call(this);
    };
  });
  await run(media,m);
  await q('#cut').setInputFiles(movie(media.subarray(1)));
  await page.evaluate(()=>window.finishRead());
  await expect(q('#cut-status')).toContainText('Selection changed');
  await expect(q('video')).toHaveCount(0);
  await page.reload();
  await run(media,m);
  await expect(q('#cut-status')).toContainText('Bytes match');
  await q('#attest-cut').check(); await q('#record-cut').click();
  await page.clock.setFixedTime(new Date('2027-01-02T15:11:00Z'));
  await expect(q('#export-cut')).toBeDisabled();
  await expect(q('video')).toHaveCount(0);
  await page.clock.setFixedTime(new Date('2027-01-08T00:00:00Z'));
  await run(media,m);
  await expect(q('#cut-status')).toContainText('stale');
  await expect(q('video')).toHaveCount(0);
});
test('text editions remain usable without scripts',async({browser})=>{
  const ctx=await browser.newContext({offline:true,javaScriptEnabled:false});
  const page=await ctx.newPage();
  for(const key of ['la','glendale','burbank','hollywood']){
    await page.goto(edition(key));
    await expect(page.locator('#evidence')).toBeVisible();
    await expect(page.locator('#review-tools')).toBeHidden();
    await expect(page.locator('video')).toHaveCount(0);
  }
  await ctx.close();
});
