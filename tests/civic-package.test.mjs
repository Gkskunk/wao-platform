import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,writeFileSync,mkdtempSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assemble,validate,civicAsset,loadCivic,packageHash,digest} from '../scripts/civic-package.mjs';

const file='.wao-preview/civic-004.json';
test('missing, stale and incomplete packages are unavailable, not inferred',async()=>{
  assert.equal(loadCivic(file+'.missing'),null);
  for(const input of ['','null','{}','{"revision":"old"}'])assert.throws(()=>validate(input));
  const response=civicAsset('/__civic/la.html',null);
  assert.equal(response.status,503);
  assert.match(await response.text(),/Return to onboarding demo/);
});
test('route allowlist rejects traversal, query strings, unknown IDs and private inputs',()=>{
  for(const path of ['../la.html','la.html?place=other','la.html/','la.html%00','%2e%2e%2fla.html',
    'LA.html','city.html','//example.invalid','snapshot.js','records.json','index.html','editions.css/..','a\\la.html']){
    assert.equal(civicAsset('/__civic/'+path,null).status,404,path);
  }
});
test('assembly requires the pinned desk, not a source tree or arbitrary folder',()=>{
  assert.throws(()=>assemble('team/public'));
  assert.throws(()=>assemble('package.json'));
});

// The normal repository has no peer checkout. Explicit evidence runs must
// never silently take the missing-package path.
if(existsSync(file)||process.env.WAO_REQUIRE_CIVIC==='1'){
  const raw=readFileSync(file,'utf8');
  test('fresh reads fail closed on stale replacement or a symlink to a good package',()=>{
    const folder=mkdtempSync(join(tmpdir(),'wao-civic-test-'));
    const path=join(folder,'packet.json');
    writeFileSync(path,raw);
    assert.equal(loadCivic(path).size,5);
    symlinkSync(path,join(folder,'link.json'));
    assert.equal(loadCivic(join(folder,'link.json')),null);
    writeFileSync(path,raw.replace('2027-01-01','2026-01-01'));
    assert.equal(loadCivic(path),null);
  });
  test('revision, exact bytes, host, manifest, catalog and lead record cannot be substituted',()=>{
    assert.equal(digest(raw),packageHash);
    const original=JSON.parse(raw);
    for(const mutate of [
      x=>x.revision='0'.repeat(40),
      x=>x.tree='0'.repeat(40),
      x=>x.manifest=x.manifest.replace('index.html','../index.html'),
      x=>x.files['la.html']=x.files['la.html'].replace('housing.lacity.gov','example.invalid'),
      x=>x.files['snapshot.js']=x.files['snapshot.js'].replace('us:place:0644000','us:place:0000000'),
      x=>x.files['snapshot.js']=x.files['snapshot.js'].replace('us:ca:chamber:hollywood-chamber-of-commerce-ca','us:ca:chamber:unknown'),
      x=>x.files['glendale.html']=x.files['la.html'],
      x=>x.files['editions.css']+='@import "https://example.invalid";',
      x=>x.files['hollywood.html']=x.files['hollywood.html'].replace('2027-01-01','1999-01-01'),
      x=>delete x.files['burbank.html'],
      x=>x.files['../other.html']='unused'
    ]) {
      const x=structuredClone(original);
      mutate(x);
      assert.notDeepEqual(x,original);
      assert.throws(()=>validate(JSON.stringify(x)+'\n'));
    }
  });
  test('only four inert, local editions and one stylesheet survive',async()=>{
    const pages=validate(raw);
    assert.equal(pages.size,5);
    for(const [name,body] of pages){
      const response=civicAsset('/__civic/'+name,pages);
      assert.equal(response.status,200);
      assert.equal(await response.text(),body);
      assert.match(response.headers.get('Content-Security-Policy'),/default-src 'none'/);
      assert.doesNotMatch(body,/<script|<form|href="(?:https?:|\/\/)|@import|url\(/i);
    }
  });
}
