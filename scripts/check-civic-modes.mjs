// Optional end-to-end package swap checks. Never modify the operator's packets.
import {chromium} from 'playwright';
import {createServer} from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {validate} from './civic-package.mjs';
import {validateSeven} from './civic-seven.mjs';

const old=readFileSync('.wao-preview/civic-004.json','utf8');
const raw=readFileSync('.wao-preview/civic-005.json','utf8');
validate(old);
validateSeven(raw);
const cwd=mkdtempSync(join(tmpdir(),'wao-preview-test-'));
const folder=join(cwd,'.wao-preview');
const seven=join(folder,'civic-005.json'),four=join(folder,'civic-004.json');
mkdirSync(folder);
const browser=await chromium.launch();
async function run(mode,check){
  const handle=createServer();
  handle.listen(0,'127.0.0.1');
  await once(handle,'listening');
  const port=handle.address().port;
  await new Promise(resolve=>handle.close(resolve));
  const server=spawn(process.execPath,[resolve('scripts/audit-preview.mjs')],{
    cwd,env:{...process.env,PORT:String(port),WAO_CIVIC_MODE:mode,WAO_CIVIC_OFF:'0'},stdio:['ignore','pipe','inherit']
  });
  const exit=once(server,'exit');
  const origin='http://127.0.0.1:'+port;
  const ctx=await browser.newContext({baseURL:origin,reducedMotion:'reduce'});
  try{
    await Promise.race([once(server.stdout,'data'),exit.then(()=>{throw Error('Local fixture failed to start');})]);
    const page=await ctx.newPage(),bad=[];
    await page.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin||request.method()!=='GET'||url.pathname.startsWith('/api/')){
        bad.push(url.pathname);
        return route.abort();
      }
      return route.continue();
    });
    page.on('pageerror',err=>bad.push(err.message));
    const inspect=async count=>{
      // A same-hash navigation may not issue a request. Require a fresh server marker.
      await page.goto('about:blank');
      assert.equal((await page.goto('/#/')).status(),200);
      const entry=page.getByRole('region',{name:'Local civic evidence'});
      await entry.waitFor();
      assert.equal(await entry.locator('a[href^="/__civic/"]').count(),count);
      if(!count)assert.match(await entry.innerText(),/Civic evidence unavailable/);
    };
    await check(page,inspect);
    assert.deepEqual(bad,[]);
  }finally{
    server.kill('SIGTERM');
    await ctx.close();
    await exit;
  }
}
try{
  await run('seven',async(page,inspect)=>{
    const url='/__civic/005/oxnard.html';
    await inspect(0);
    assert.equal((await page.goto(url)).status(),503);
    writeFileSync(four,old);
    await inspect(0);
    writeFileSync(seven,old);
    await inspect(0);
    writeFileSync(seven,raw);
    await inspect(7);
    // Replace after the SPA has received its marker: the stale link must not open a different edition.
    const changed=JSON.parse(raw);
    changed.cards[4].a.fact='changed';
    writeFileSync(seven,JSON.stringify(changed)+'\n');
    const pending=page.waitForResponse(r=>new URL(r.url()).pathname===url);
    await page.getByRole('link',{name:/Oxnard/}).press('Enter');
    assert.equal((await pending).status(),503);
    await page.getByText('Return to onboarding demo').press('Enter');
    await page.getByText('Civic evidence unavailable',{exact:false}).waitFor();
    await inspect(0);
    const wrong=JSON.parse(raw);
    wrong.revision=JSON.parse(old).revision;
    writeFileSync(seven,JSON.stringify(wrong)+'\n');
    await inspect(0);
    writeFileSync(seven,raw);
    await inspect(7);
    assert.equal((await page.goto('/__civic/la.html')).status(),503);
    assert.equal((await page.goto(url+'?city=other')).status(),404);
    console.log('Seven: absent, only four, wrong packet, tamper after navigation, wrong revision, restore, wrong route: PASS');
  });
  await run('four',async(page,inspect)=>{
    await inspect(4);
    assert.equal((await page.goto('/__civic/005/la.html')).status(),503);
    assert.equal((await page.goto('/__civic/la.html')).status(),200);
    writeFileSync(four,raw);
    await inspect(0);
    console.log('Four: original packet and routes, rejects seven in old slot: PASS');
  });
}finally{
  await browser.close();
  rmSync(cwd,{recursive:true,force:true});
}
