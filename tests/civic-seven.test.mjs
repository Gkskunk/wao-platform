import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validate} from '../scripts/civic-package.mjs';
import {loadSeven,validateSeven,projectSeven,routes,revision,tree} from '../scripts/civic-seven.mjs';
import {sevenAsset} from '../scripts/civic-seven-view.mjs';

const prefix='/__civic/005/',file='.wao-preview/civic-005.json';
test('hosted checkout without #77: bounded unavailable routes, no arbitrary links',async()=>{
  assert.equal(loadSeven(file+'.missing'),null);
  for(const bad of ['','null','{}',JSON.stringify({revision,tree,cards:[]})]) assert.throws(()=>validateSeven(bad));
  assert.throws(()=>projectSeven('team/public'));
  for(const path of ['../la.html','la.html?x','la.html/','santa%2Dfe.html','SANTA-FE.html',
    'la.html#task','snapshot.js','records.json','regional.json','%2e%2e/la.html','santa-fe.html/..','index.html','unknown.html'])
    assert.equal(sevenAsset(prefix+path,null).status,404,path);
  for(const file of routes){
    const response=sevenAsset(prefix+file,null);
    assert.equal(response.status,503);
    assert.equal(response.headers.get('Cache-Control'),'no-store');
    if(file.endsWith('.html'))assert.match(await response.text(),/Return to onboarding demo/);
  }
});
test('invalid source manifest is rejected before reading its file list',()=>{
  const dir=mkdtempSync(join(tmpdir(),'invalid-civic-'));
  try{
    writeFileSync(join(dir,'SHA256SUMS'),'0'.repeat(64)+'  ../other.html\n');
    assert.throws(()=>projectSeven(dir),/pin or shape/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
if(existsSync(file)||process.env.WAO_REQUIRE_SEVEN==='1'){
  const raw=readFileSync(file,'utf8');
  test('seven pin excludes old package, edited bytes, mixed identities and symlinks',()=>{
    const dir=mkdtempSync(join(tmpdir(),'seven-pin-'));
    try{
      const path=join(dir,'local.json');
      writeFileSync(path,raw);
      assert.equal(loadSeven(path).cards.length,7);
      symlinkSync(path,join(dir,'link.json'));
      assert.equal(loadSeven(join(dir,'link.json')),null);
      assert.throws(()=>validate(raw));
      assert.throws(()=>validateSeven(raw+' '));
      const old='.wao-preview/civic-004.json';
      if(existsSync(old))assert.throws(()=>validateSeven(readFileSync(old,'utf8')));
      for(const edit of [
        p=>p.revision='2fd030809c329750b88c1f17f5f17d5d8d66bef3',p=>p.tree='0'.repeat(40),
        p=>p.manifestHash='0'.repeat(64),p=>p.cards.reverse(),p=>p.cards.pop(),
        p=>p.cards[1].id=p.cards[0].id,p=>p.cards[2].a.checked='2030-01-01',
        p=>p.cards[5].b=p.cards[4].b,p=>p.cards[6].a.host='unknown',
        p=>p.cards[4].options[0]='changed',p=>p.style+='@import "other";',p=>p.extra=true
      ]){
        const data=JSON.parse(raw);edit(data);
        const bad=JSON.stringify(data)+'\n';
        assert.notEqual(bad,raw);writeFileSync(path,bad);
        assert.throws(()=>validateSeven(bad));assert.equal(loadSeven(path),null);
      }
    }finally{rmSync(dir,{recursive:true,force:true});}
  });
  test('seven views contain dated records, local choices, no scripts, media or offsite links',async()=>{
    const packet=validateSeven(raw);
    assert.equal(packet.cards.length,7);
    assert.equal(new Set(packet.cards.map(c=>c.id)).size,7);
    assert.doesNotMatch(raw,/https?:|file:|<script|@import|url\(/i);
    for(const name of routes){
      const response=sevenAsset(prefix+name,packet);
      assert.equal(response.status,200);
      assert.match(response.headers.get('Content-Security-Policy'),/default-src 'none'/);
      const body=await response.text();
      assert.doesNotMatch(body,/https?:|<script|<form|<iframe|<audio|<video|@import|url\(/i);
      if(!name.endsWith('.html'))continue;
      const c=packet.cards.find(c=>c.key+'.html'===name);
      for(const token of [c.id,c.a.id,c.a.host,c.a.checked,'Independent check pending','Return to onboarding demo','Back to the world'])
        assert.ok(body.includes(token),token);
      assert.equal((body.match(/class="proposal /g)||[]).length,2);
      assert.ok(c.b?body.includes(c.b.id):body.includes('Not an independent source.'));
      for(const [,href] of body.matchAll(/href="([^"]+)"/g)){
        if(href.startsWith('#'))assert.ok(body.includes('id="'+href.slice(1)+'"'));
        else assert.ok([...routes,'/#/','/#/practice/civic'].includes(href));
      }
    }
  });
}
