import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {deskFiles,deskFor} from '../sites/municipal-think-tank/generator/desk/build.mjs';
import {pin,loadRegions} from '../sites/municipal-think-tank/generator/desk/regional.mjs';
import {data} from '../scripts/civic-film-sidecar.mjs';
import {fixture} from './helpers/film-fixture.mjs';

const C=FilmContract,keys=['oxnard','duluth','santa-fe'];
const pack=deskFiles(),without=deskFiles([],{},[],false);
const manifest=JSON.parse(pack['regional-manifest.json']);
const utf=s=>new TextEncoder().encode(s).buffer;
test('Reproducible regional snapshot: source checks, Census identity and no fabricated event dates',async()=>{
  assert.equal(manifest.status,'present');
  assert.equal(manifest.sha256,pin);
  assert.equal(await C.hash(pack['regional.json']),pin);
  assert.equal(deskFiles()['regional-manifest.json'],pack['regional-manifest.json']);
  assert.equal(await C.hash(C.sourceBytes(data,'oxnard')),manifest.sourceSnapshot);
  assert.deepEqual(data.regional.places.duluth.point,[46.7744583,-92.1341347]);
  for(const key of keys){
    const city=data.regional.places[key];
    const p={state:city.state,slug:city.slug,census_code:city.code,kind:'city',draft:true};
    assert.equal(deskFor(p),key);
    for(const change of [{draft:false},{state:'TX'},{kind:'county'},{census_code:'0000000'}])
      assert.equal(deskFor({...p,...change}),'');
    const rows=data.regional.records.filter(r=>r.place===key);
    assert.equal(rows.length,2);
    assert.equal(new Set(rows.map(r=>r.source)).size,2);
    for(const row of rows){
      assert.equal(row.checked,'2027-01-02');
      assert.ok(row.dateKind && row.unknown && row.task);
      assert.equal(row.time,null);
      assert.equal(new URL(row.source).hostname,city.hosts[0]);
      assert.ok(CivicRules.holds(row,new Date('2027-01-10T12:00Z')).includes('Source recheck required'));
    }
  }
});
test('Unavailable evidence is explicit; edited evidence fails closed, never silently repinned',()=>{
  const dir=mkdtempSync(join(tmpdir(),'evidence-pin-'));
  try {
    const file=join(dir,'regional.json');
    assert.equal(loadRegions(file),null);
    writeFileSync(file,pack['regional.json'].replace('0654652','0654653'));
    assert.throws(()=>loadRegions(file),/changed/);
  } finally {rmSync(dir,{recursive:true,force:true});}
  assert.equal(JSON.parse(without['regional-manifest.json']).status,'unavailable');
  assert.ok(!without['regional.json']);
  for(const key of keys){
    assert.match(without[key+'.html'],/HOLD/);
    assert.doesNotMatch(without[key+'.html'],/<script|<input|<video/);
    assert.throws(()=>C.select({...data,regional:null},key));
  }
  for(const key of ['la','glendale','burbank','hollywood']){
    const binding=html=>html.match(/data-root="([a-f0-9]{64})"/)[1];
    assert.equal(binding(pack[key+'.html']),binding(without[key+'.html']));
  }
});
test('Six regional sidecar profiles reject swapped cuts, dates, source drift, rights and city substitution',async()=>{
  const bytes=utf('synthetic-byte-test');
  for(const key of keys)for(const profile of ['hero','preview']){
    const m=await fixture(key,bytes,'documented-local-review',profile);
    const verify=(side,media=bytes,place=key,source=data)=>C.verify(source,place,manifest.sourceSnapshot,media,utf(C.encode(side)));
    const ok=await verify(m);
    assert.equal(ok.timeline.length,profile==='hero'?5:2);
    assert.equal(ok.timeline[1].caption,data.regional.places[key].beats[1]);
    assert.equal(C.playable(ok,Date.parse('2027-01-09')),false);
    assert.equal(C.playable(ok,Date.parse('2027-01-01')),false);
    assert.equal(C.playable(await verify(await fixture(key,bytes,'unknown',profile)),Date.parse('2027-01-03')),false);
    await assert.rejects(verify(m,utf('different')));
    await assert.rejects(verify(m,bytes,key==='oxnard'?'duluth':'oxnard'));
    for(const patch of [{checked:'2027-01-05'},{source:'other'},{rights:'unknown'},{labels:[]},{extra:1}])
      await assert.rejects(verify({...m,...patch}));
    const altered=structuredClone(data);
    altered.regional.records[1].fact='altered';
    await assert.rejects(verify(m,bytes,key,altered));
  }
});
