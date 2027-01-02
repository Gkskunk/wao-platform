import test from 'node:test';
import assert from 'node:assert/strict';
import {walkthrough} from '../team/film-practice.ts';

function finish(mission,value,decision) {
  const run=walkthrough(mission);
  const a=run.read('A'), b=run.read('B');
  const shift=run.submit(value);
  let s=shift.initial;
  const turn=(role,event)=>s=shift.advance(s.marker,role,event);
  assert.throws(()=>run.submit(value));
  assert.throws(()=>turn('contributor','check'));
  assert.throws(()=>turn('human','accept'));
  turn('checker','check');
  if(!value){
    assert.equal(s.phase,'conflict');
    assert.throws(()=>turn('contributor','propose'));
    turn('contributor','revise');
    turn('checker','check');
  }
  turn('contributor','propose');
  const pending=s.marker;
  assert.throws(()=>run.receipt(pending));
  assert.throws(()=>turn('checker','accept'));
  turn('human',decision);
  assert.throws(()=>shift.advance(pending,'human',decision));
  assert.throws(()=>turn('human',decision));
  assert.throws(()=>run.receipt(pending));
  const receipt=run.receipt(s.marker);
  assert.equal(receipt.sourceA,a);
  assert.equal(receipt.sourceB,b);
  assert.notEqual(receipt.contributor,receipt.reviewer);
  assert.equal(receipt.realReputationChange,0);
  assert.equal(receipt.corrected,!value);
  return {run,receipt};
}

for(const [name,n] of [['civic',1],['community',2],['individual',14]]) {
  test(name+': inspect both, reject foreign evidence, duplicate and unsupported quantities',()=>{
    const g=walkthrough(name);
    assert.throws(()=>g.read('C'));
    assert.throws(()=>g.submit(n));
    g.read('B');
    assert.throws(()=>g.read('B'));
    assert.throws(()=>g.submit(n));
    g.read('A');
    for(const value of [NaN,null,{},String(n),n+1,-1]) assert.throws(()=>g.submit(value));
    assert.equal(g.submit(n).initial.phase,'submitted');
  });
  test(name+': repeatable, source-bound, terminal and immutable',()=>{
    const {run,receipt:r}=finish(name,n,'accept');
    assert.ok(Object.isFrozen(r));
    assert.equal(r.verified,n);
    assert.equal(r.mockReputation,1);
    assert.deepEqual(finish(name,n,'accept').receipt,r);
    assert.ok(run.matches(JSON.parse(JSON.stringify(r))));
    assert.equal(run.matches({...r,permission:true}),false);
    assert.equal(run.matches(null),false);
    for(const key of Object.keys(r)) {
      const altered={...r,[key]:String(r[key])+'!'};
      assert.equal(run.matches(altered),false,key);
      delete altered[key];
      assert.equal(run.matches(altered),false,key);
    }
    const held=finish(name,0,'hold');
    assert.equal(held.receipt.mockReputation,0);
    assert.equal(held.receipt.decision,'held');
    assert.equal(held.run.matches(r),false);
    assert.equal(run.matches(held.receipt),false);
    assert.equal(walkthrough(name).matches(r),false);
  });
}
test('mission allowlist and cross-project mismatch',()=>{
  for(const key of ['Civic','civic/accept','__proto__','',null]) assert.throws(()=>walkthrough(key));
  assert.equal(finish('individual',14,'accept').run.matches(finish('community',2,'accept').receipt),false);
});
