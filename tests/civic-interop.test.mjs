import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {candidates,pilot} from '../sites/municipal-think-tank/generator/desk/adapter.mjs';
import '../sites/municipal-think-tank/generator/desk/review.js';
const site=new URL('../sites/municipal-think-tank/',import.meta.url);
const read=p=>JSON.parse(readFileSync(new URL(p,site)));
const {places,records}=read('generator/desk/records.json');
const profiles=['la','hollywood'].map(k=>read('samples/content/orgs/ca/'+places[k].slug+'.json'));
const [la,h]=profiles;
const areas={'90028':[null,null,null,['0644000'],[]],'90012':[null,null,null,['0644000'],[]]};
const index=[[la.slug,la.name,'city','0644000'],[h.slug,h.name,'chamber','','0644000',['90028']]];
const build=(ps=profiles,seeds=[pilot],ix=index)=>candidates(places,ps,areas,ix,seeds);
const catalog=build(), id=catalog[0].id, ref='la-231594';
const chamber=(...args)=>build(...args).find(c=>c.key==='hollywood');
test('overlap is not jurisdiction; filing city is not coverage',()=>{
  assert.deepEqual(catalog[0].zips,['90012','90028']);
  assert.equal(id,'us:place:0644000');
  assert.deepEqual(chamber().zips,['90028']);
  assert.equal(chamber().filing,'Los Angeles');
  assert.equal(chamber().id,chamber([...profiles].reverse()).id);
  assert.ok(catalog.every(c=>c.status==='unclaimed'));
  assert.ok(catalog.find(c=>c.key==='glendale').held);
});
test('adjacent and ambiguous profiles, duplicate seeds, claimed and regional fallbacks held',()=>{
  for (const ps of [[...profiles,{...h,slug:'neighbor'}],[la,{...h,filing_city:'Adjacent'}],[la,{...h,draft:false}]])
    assert.ok(chamber(ps).held);
  for (const seeds of [[],[pilot,pilot],[{...pilot,state:'claimed'}],[{...pilot,primary:false}],[{...pilot,proposed:false}]])
    assert.ok(chamber(profiles,seeds).held);
  assert.ok(build([...profiles,{...la,slug:'neighbor'}])[0].held);
  assert.ok(chamber(profiles,[pilot],[index[0],[...index[1].slice(0,5),[]]]).held);
});
test('only catalog sources, unique candidates and bound demo actors',async()=>{
  const g=CivicReview(catalog,records);
  for (const args of [[id,ref,'admin'],[id,'because I said so','demo:author'],
    [id,'hollywood-open','demo:author'],['unknown',ref,'demo:author']])
    await assert.rejects(g.start(...args));
  for (const bad of [CivicReview([...catalog,catalog[0]],records),CivicReview(catalog,[...records,records[0]])])
    await assert.rejects(bad.start(id,ref,'demo:author'));
});
test('exact evidence, owner separation, nonce consumption, no activation',async()=>{
  const g=CivicReview(catalog,records);
  const t=await g.start(id,ref,'demo:author');
  for (const actor of ['demo:author','demo:coauthor','demo:human-owner','checker','',null])
    assert.throws(()=>g.advance(t,actor));
  const checked=g.advance(t,'demo:checker');
  assert.throws(()=>g.advance(t,'demo:checker'));
  for (const patch of [{digest:'fake'},{ref:'la-budget'},{id:chamber().id},{expires:t.expires+1},{approvedBy:'any'}])
    assert.throws(()=>g.advance({...checked,...patch},'demo:human-owner'));
  assert.throws(()=>CivicReview(catalog,records).advance(checked,'demo:human-owner'));
  const done=g.advance(checked,'demo:human-owner');
  assert.equal(done.digest,t.digest);
  assert.equal(done.externalAction,false);
  assert.equal(done.status,'unclaimed');
  assert.throws(()=>g.advance(checked,'demo:human-owner'));
  assert.throws(()=>g.advance(done,'demo:human-owner'));
});
test('reject clock rollback, exact expiry and changed underlying payload',async()=>{
  let time=100;
  const rows=structuredClone(records);
  const g=CivicReview(catalog,rows,()=>time);
  const t=await g.start(id,ref,'demo:author');
  time=99;
  assert.throws(()=>g.advance(t,'demo:checker'));
  time=101;
  assert.throws(()=>g.advance(t,'demo:checker'));
  const checked=g.advance(await g.start(id,ref,'demo:author'),'demo:checker');
  time=checked.expires;
  assert.throws(()=>g.advance(checked,'demo:human-owner'));
  const fresh=g.advance(await g.start(id,ref,'demo:author'),'demo:checker');
  rows[0].fact='changed';
  assert.throws(()=>g.advance(fresh,'demo:human-owner'),/Snapshot changed/);
  await assert.rejects(g.start(id,ref,'demo:author'),/Snapshot changed/);
});
test('separate Burbank forecast items, neither adopted nor available',()=>{
  const [winter,housing]=['burbank-winter','burbank-housing'].map(id=>records.find(r=>r.id===id));
  assert.ok([winter,housing].every(r=>r.forecast && r.day==='2027-01-12'));
  assert.doesNotMatch(winter.fact,/463,500/);
  assert.match(housing.fact,/463,500/);
});
