import test from 'node:test';
import assert from 'node:assert/strict';
import {deskFor,deskFiles} from '../sites/municipal-think-tank/generator/desk/build.mjs';
const data = JSON.parse(deskFiles()['records.json']);
const {validate,filter,holds,step,verify} = globalThis.CivicRules;
const now = new Date('2027-01-01T22:00Z');
const la = data.records[0], pension = data.records[1];

test('checked sources, valid dates, known authorities and no contact fields',()=>{
  validate(data,now);
  for (const changes of [{day:'2027-02-29'},{checked:'2027-01-02'},{checked:''},
    {time:'24:60'},{source:'https://example.org'},{source:'javascript:alert(1)'},{unknown:''}])
    assert.throws(()=>validate({...data,records:[{...la,...changes}]},now));
  assert.doesNotMatch(JSON.stringify(data),/@|\d{3}-\d{3}-\d{4}/);
});
test('only exact profile identities match; each has 2-4 noncancelled dated desk leads',()=>{
  for (const [key,p] of Object.entries(data.places)) {
    assert.equal(deskFor({state:'CA',kind:p.authority,slug:p.slug}),key);
    assert.equal(deskFor({state:'CA',kind:'county',slug:p.slug}),'');
    const n = data.records.filter(r=>r.place===key && !r.cancelled && r.day >= '2027-01-01').length;
    assert.ok(n>=2 && n<=4);
  }
  assert.equal(data.places.hollywood.authority,'chamber');
});
test('conflict, cancellation and unknown eligibility hold independently',()=>{
  assert.ok(holds({...la,eligibility:'documented'},now).includes('Clock conflict'));
  assert.ok(data.records.every(r=>holds(r,now).includes('Eligibility unverified')));
  assert.ok(holds(data.records.find(r=>r.cancelled),now).includes('Cancelled'));
});
test('Pacific expiry at cutoff, no invented UTC for an unknown zone',()=>{
  const before = new Date('2027-02-11T00:29Z'), at = new Date('2027-02-11T00:30Z');
  assert.ok(!holds(pension,before).includes('Expired'));
  assert.ok(holds(pension,at).includes('Expired'));
  assert.ok(holds({...pension,zone:'unconfirmed'},at).includes('Time or zone unconfirmed'));
  assert.ok(holds(la,at).includes('Expired'));
});
test('combined filters, empty state and bid vs forecast',()=>{
  const find = opts=>filter(data,{query:'',...opts},now);
  assert.deepEqual(find({place:'la',query:'ServiceNow 231594',reason:'Clock conflict'}),[la]);
  assert.equal(find({kind:'Solicitation'}).length,3);
  assert.equal(find({place:'burbank',kind:'Solicitation'}).length,0);
  assert.equal(find({query:'1467',kind:'Calendar'}).length,1);
});
test('no out-of-order approval, role reuse, forgery or evidence substitution',async()=>{
  const chain = [];
  await assert.rejects(step(la,chain,'checker'));
  chain.push(await step(la,chain,'researcher'));
  await assert.rejects(step(la,chain,'researcher'));
  await assert.rejects(step(la,chain,'human'));
  chain.push(await step(la,chain,'checker'));
  chain.push(await step(la,chain,'human'));
  assert.ok(await verify(la,chain));
  assert.ok(chain.every(e=>e.externalAction===false));
  assert.ok(!await verify(pension,chain));
  chain[0].result = 'approved';
  assert.ok(!await verify(la,chain));
  await assert.rejects(step(la,chain.slice(0,2),'human'));
});
