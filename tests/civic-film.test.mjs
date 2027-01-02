import test from 'node:test';
import assert from 'node:assert/strict';
import {data,adapt} from '../scripts/civic-film-sidecar.mjs';
import {fixture,technical} from './helpers/film-fixture.mjs';
const C=FilmContract,bytes=new Uint8Array([3,1,4,1,5]).buffer;
const root=await C.hash(C.sourceBytes(data));
const utf=s=>new TextEncoder().encode(s).buffer;
const verify=(key,m,media=bytes,source=data)=>C.verify(source,key,root,media,utf(C.encode(m)));
const today=Date.parse('2027-01-02T00:00Z');
test('Four locked sources and both #57 profiles, no names or privileges in exports',async()=>{
  for(const key of ['la','glendale','burbank','hollywood']) for(const profile of ['hero','preview']){
    const m=await fixture(key,bytes,'documented-local-review',profile);
    const checked=await verify(key,m);
    assert.equal(checked.timeline.at(-1).end,profile==='hero'?30:10);
    assert.equal(checked.record,C.select(data,key).record.id);
    assert.throws(()=>C.receipt(checked,false,today));
    const note=C.receipt(checked,true,today);
    assert.equal(note.release,'HOLD');
    assert.ok(note.untrusted && !note.official && !note.externalAction);
    assert.equal(note.mediaSha256,await C.hash(bytes));
    assert.equal(note.sourceSnapshot,root);
    assert.doesNotMatch(JSON.stringify([note,m]),/synthetic\.mp4|synthetic\.png/);
  }
});
test('Mismatch, stale snapshot and closed schema are fail-closed, including duplicate keys',async()=>{
  const m=await fixture('la',bytes);
  await assert.rejects(verify('la',m,new Uint8Array([3,1,4,1,6]).buffer));
  await assert.rejects(verify('glendale',m));
  const changed=structuredClone(data);
  changed.records[0].unknown='changed';
  await assert.rejects(verify('la',m,bytes,changed));
  for(const change of [
    x=>x.additional=true,x=>x.profile='other',x=>x.record='glendale-3874',x=>x.source='unknown',
    x=>x.labels[0]='Verified',x=>x.rights='unknown',x=>x.rights='public',x=>x.release='approved',
    x=>x.timeline[0].caption='edited',x=>x.timeline[1].source='unknown',x=>x.timeline[0].end=7,
    x=>x.timeline.pop(),x=>x.checked='2027-01-02',x=>x.sourceSnapshot='0'.repeat(64),x=>delete x.binding
  ]){
    const copy=structuredClone(m);change(copy);await assert.rejects(verify('la',copy));
  }
  await assert.rejects(C.verify(data,'la',root,bytes,utf(C.encode(m).replace('{','{"place":"la",'))));
  await assert.rejects(C.verify(data,'la',root,bytes,new ArrayBuffer(C.sideLimit+1)));
  await assert.rejects(fixture('constructor',bytes));
  const altered=structuredClone(data);altered.records[0].source='https://example.org';
  assert.throws(()=>C.select(altered,'la'));
});
test('Untrusted rights, stale, future or malformed technical claims cannot authorize playback',async()=>{
  const unknown=await fixture('la',bytes,'unknown');
  assert.equal(C.playable(unknown,today),false);
  assert.throws(()=>C.receipt(unknown,true,today));
  const known=await fixture('la',bytes);
  for(const t of [NaN,Date.parse('2026-12-31'),Date.parse('2027-01-08')]){
    assert.equal(C.playable(known,t),false);
    assert.throws(()=>C.receipt(known,true,t));
  }
  for(const patch of [{release:'pass'},{audio:true},{samples:[]},{size:[1,2]},{seconds:20},{fps:30},{extra:2}])
    await assert.rejects(adapt('la',{...await technical(bytes),...patch}));
});
