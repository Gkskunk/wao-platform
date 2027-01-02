import test from 'node:test';
import assert from 'node:assert/strict';
import { projects, rehearsal } from '../team/film-practice.ts';

for (const [index,expected] of [1,2,40,7,14].entries()) {
  test(projects[index].name+' · conflict, correction, role separation and single decision',()=>{
    const room=rehearsal();
    const {advance,initial}=room.begin(index);
    let s=initial;
    const turn=(role,event)=>s=advance(s.marker,role,event);
    assert.equal(s.receipt,null);
    assert.throws(()=>advance(s.marker+' ','contributor','flag'));
    assert.throws(()=>turn('human','accept'));
    turn('contributor','clear');
    assert.throws(()=>advance(initial.marker,'contributor','clear'));
    assert.throws(()=>turn('contributor','check'));
    assert.throws(()=>turn('checker','propose'));
    turn('checker','check');
    assert.equal(s.gap,expected);
    assert.equal(s.phase,'conflict');
    assert.throws(()=>turn('contributor','propose'));
    turn('contributor','revise');
    assert.throws(()=>turn('contributor','propose'));
    turn('checker','check');
    assert.equal(s.phase,'checked');
    assert.equal(s.receipt,null);
    turn('contributor','propose');
    const pending=s;
    assert.equal(s.phase,'pending');
    assert.throws(()=>turn('contributor','accept'));
    assert.throws(()=>turn('checker','hold'));
    turn('human','accept');
    assert.equal(s.receipt,pending.receipt);
    assert.equal(s.phase,'accepted');
    assert.throws(()=>advance(pending.marker,'human','accept'));
    assert.throws(()=>turn('human','hold'));
    assert.ok(Object.isFrozen(s) && Object.isFrozen(s.p));
    assert.deepEqual(Object.keys(s).sort(),['corrected','flagged','gap','incoming','marker','p','phase','receipt']);
  });
}
test('reset, switch, duplicate, malformed and previous-round replay are inert',()=>{
  const room=rehearsal();
  for(const i of ['0',-1,5,NaN,0.5]) assert.throws(()=>room.begin(i));
  const first=room.begin(0), second=room.begin(0);
  assert.throws(()=>first.advance(first.initial.marker,'contributor','flag'));
  assert.throws(()=>second.advance(first.initial.marker,'contributor','flag'));
  const s=second.advance(second.initial.marker,'contributor','flag');
  assert.throws(()=>second.advance(s.marker,'contributor','flag'));
  room.clear();
  assert.throws(()=>second.advance(s.marker,'checker','check'));
});
test('only accepted City can hand off once; transit has its own evidence and review',()=>{
  for (const choice of ['hold','accept']) {
    const city=rehearsal().begin(0);
    let s=city.initial;
    for (const [role,event] of [['contributor','flag'],['checker','check'],['contributor','propose']]) {
      s=city.advance(s.marker,role,event);
      assert.throws(()=>city.passToTransit(s.marker));
    }
    s=city.advance(s.marker,'human',choice);
    if(choice==='hold') {assert.throws(()=>city.passToTransit(s.marker));continue}
    assert.throws(()=>city.passToTransit(s.marker+'x'));
    const transit=city.passToTransit(s.marker);
    assert.throws(()=>city.passToTransit(s.marker));
    assert.equal(transit.initial.incoming,s.receipt);
    assert.equal(transit.initial.p.name,'Think tank');
    assert.equal(transit.initial.receipt,null);
    assert.throws(()=>transit.advance(transit.initial.marker,'human','accept'));
    assert.throws(()=>transit.passToTransit(transit.initial.marker));
  }
});
test('same inputs replay deterministically; a hold is terminal',()=>{
  function play(){
    const {initial,advance}=rehearsal().begin(3);
    const a=advance(initial.marker,'contributor','flag');
    const b=advance(a.marker,'checker','check');
    const c=advance(b.marker,'contributor','propose');
    const d=advance(c.marker,'human','hold');
    assert.equal(d.phase,'held');
    assert.throws(()=>advance(d.marker,'human','accept'));
    return [a,b,c,d];
  }
  assert.deepEqual(play(),play());
});
