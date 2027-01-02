import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import '../sites/municipal-think-tank/generator/desk/watch-policy.js';
const raw=readFileSync('sites/municipal-think-tank/generator/desk/watch.json');
const {decode,assess}=WatchPolicy;
const rows=await decode(raw);
const now=Date.parse('2027-01-02T23:59:59.999Z');
test('exact watch evidence, independent of device zone',()=>{
  assert.deepEqual(rows.map(r=>[r.id,r.date,r.reported,new URL(r.url).hostname,r.checked]),[
    ['SPEC 3874','2027-01-06','Open','www.glendaleca.gov','2027-01-02'],
    ['RAMP 231594','2027-01-11','Unknown','housing.lacity.gov','2027-01-02'],
    ['Bid Schedule 1467','2027-01-12','Unknown','www.burbankca.gov','2027-01-02'],
    [null,'2027-01-21','Unknown','business.hollywoodchamber.net','2027-01-02']]);
  assert.deepEqual(rows.map(r=>r.times.map(t=>t.slice(1))),[
    [['17:00',null]],[['17:00','PT'],['17:00','GMT+00:00']],[[null,null]],[['11:30','PST']]]);
  assert.match(assess(rows[0],now).holds.join(),/Time zone unknown/);
  assert.match(assess(rows[1],now).holds.join(),/Conflicting cutoffs/);
  assert.match(assess(rows[2],now).holds.join(),/Time unknown/);
  assert.doesNotMatch(assess(rows[3],now).holds.join(),/unknown|Conflicting/);
});
test('UTC expiry, clock rollback and milestones never create live status',()=>{
  for(const reported of ['Closed','Open','Unknown']){
    const r={...rows[0],reported};
    for(const t of [NaN,0,now,now+1,Date.UTC(2027,1,1)]){
      const result=assess(r,t);
      assert.equal(result.current,'Unknown');
      assert.equal(result.reported,reported);
      assert.deepEqual(result.holds.slice(0,2),['Eligibility unverified','Addenda / revisions unverified']);
      assert.equal(result.holds.join().includes('expired'),t>now);
      assert.equal(result.holds.join().includes('Clock'),!t);
      assert.equal(result.holds.join().includes('milestone'),t>=Date.UTC(2027,0,6));
    }
  }
});
test('reject malformed dates, times, zones, status and changed evidence',async()=>{
  for(const change of [{checked:'2027-02-29'},{date:'2027-01-32'},{reported:'Awarded'},
    {times:[['x','24:00','PT']]},{times:[['x','17:00','Local']]}])
    assert.throws(()=>assess({...rows[0],...change},now));
  for(const token of ['Open','www.glendaleca.gov','2027-01-06','PT','231594'])
    await assert.rejects(decode(Buffer.from(raw.toString().replace(token,'changed'))));
  await assert.rejects(decode(Buffer.alloc(0)));
});
