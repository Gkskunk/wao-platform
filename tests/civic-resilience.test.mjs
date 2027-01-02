import test from 'node:test';
import assert from 'node:assert/strict';
import '../sites/municipal-think-tank/generator/desk/continuity.js';
const C=Continuity;
const actions=[
  ['rehearse','mock:planner',{scenario:'heat',capacity:'standard',plan:[0,3]}],
  ['lesson','mock:planner',{focus:1}],
  ['check','mock:checker',{gap:46,checked:true}],
  ['revise','mock:planner',{plan:[0,1]}],
  ['gate','mock:human',{accept:true}],
  ['replay','mock:facilitator',{}]
];
function run(n=6) {
  const game=C.session();
  for(const event of actions.slice(0,n)) game.act(...event);
  return game;
}
test('Every stage rejects wrong role, skip, duplicate, unexpected field and early export without changing state',()=>{
  for(let i=0;i<6;i++) {
    const game=run(i),before=game.read(),[stage,role,data]=actions[i];
    for(const other of [...new Set(C.roles),'anonymous']) if(role!==other)
      assert.throws(()=>game.act(stage,other,data));
    assert.throws(()=>game.act(...actions[(i+1)%6]));
    assert.throws(()=>game.act(stage,role,{...data,person:'invalid'}));
    assert.throws(()=>game.export());
    assert.deepEqual(game.read(),before);
    game.act(...actions[i]);
    assert.throws(()=>game.act(...actions[i]));
  }
});
test('Bad fixtures, lessons, checks, revisions and gates fail closed',()=>{
  const invalid=[
    [{scenario:'constructor'},{capacity:'toString'},{plan:[0,0]},{plan:[3,0]},{plan:[0,4]},{plan:[0,1,2]},{plan:[0,'1']},{plan:[-1,0]}],
    [{focus:0},{focus:2},{focus:'1'}],
    [{checked:false},{checked:1},{gap:45},{gap:'46'},{gap:NaN}],
    [{plan:[0,3]},{plan:[1,2]},{plan:[1,1]}],
    [{accept:false},{accept:'true'}]
  ];
  invalid.forEach((cases,i)=>{
    const [stage,role,data]=actions[i], game=run(i);
    for(const patch of cases) assert.throws(()=>game.act(stage,role,{...data,...patch}));
    assert.equal(game.read().stage,stage);
  });
});
test('Caller snapshots cannot change pending plans; completed and discarded games cannot replay',()=>{
  const g=C.session(),event=structuredClone(actions[0]);
  const first=g.act(...event);
  event[2].plan[0]=2;
  first.first.matrix[0][0]=0;
  assert.deepEqual(g.read(),run(1).read());
  const done=run();
  assert.throws(()=>done.act(...actions[5]));
  assert.equal(done.export().baseline.total,226);
  const copy=done.export();
  copy.delta.total=100;
  assert.equal(done.export().delta.total,5);
  assert.deepEqual(done.export().tradeoffs,[{service:'Aggregate welfare checks',change:-19}]);
  done.discard();
  assert.throws(()=>done.read());
  assert.throws(()=>done.export());
  assert.throws(()=>done.act(...actions[0]));
});
test('Receipt verification replays the exact schema, rejects changed flags, roles, outcomes and extra data',()=>{
  const valid=JSON.parse(JSON.stringify(run().export()));
  assert.ok(C.verify(valid));
  for(const change of [
    r=>r.official=true,r=>r.synthetic=false,r=>r.externalAction=true,r=>r.schema='unknown',
    r=>r.events.pop(),r=>r.events.reverse(),r=>r.events.push(r.events[5]),
    r=>r.events[2].role='mock:planner',r=>r.events[3].data.plan=[0,3],r=>r.events[4].data.accept=false,
    r=>r.assumptions.base[0][0]++,r=>r.baseline.total++,r=>r.rerun.total++,r=>r.delta.total++,
    r=>delete r.tradeoffs,r=>r.unexpected={},r=>r.events[0].data.identifiers=[]
  ]) {
    const bad=structuredClone(valid);
    change(bad);
    assert.equal(C.verify(bad),false);
  }
  for(const bad of [null,{},[],undefined,{events:[]}]) assert.equal(C.verify(bad),false);
});
test('All fixtures and choices: fixed capacity, equal weights, measured gains, ties and regressions',()=>{
  const signs=new Set();
  let count=0;
  for(const [scenario,fixture] of Object.entries(C.scenarios))
    for(const [capacity,boost] of Object.entries(C.capacities))
      for(const old of [[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]]) {
        const other=[0,1,2,3].filter(i=>!old.includes(i));
        const gap=i=>fixture.base.reduce((n,row)=>n+25-row[i],0);
        const focus=other.sort((a,b)=>gap(b)-gap(a))[0];
        for(const keep of old){
          const g=C.session(),plan=[keep,focus].sort();
          g.act('rehearse','mock:planner',{scenario,capacity,plan:old});
          g.act('lesson','mock:planner',{focus});
          g.act('check','mock:checker',{checked:true,gap:gap(focus)});
          g.act('revise','mock:planner',{plan});
          g.act(...actions[4]);g.act(...actions[5]);
          const r=g.export();
          assert.ok(C.verify(r));
          for(const score of [r.baseline,r.rerun]) {
            const points=fixture.base.flatMap(row=>row.map((v,i)=>v+(score.plan.includes(i)?Math.min(25-v,boost):0)));
            assert.equal(score.total,points.reduce((a,b)=>a+b,0));
          }
          assert.equal(r.delta.total,r.rerun.total-r.baseline.total);
          signs.add(Math.sign(r.delta.total)); count++;
        }
      }
  assert.equal(count,72);
  assert.deepEqual(signs,new Set([-1,0,1]));
});
