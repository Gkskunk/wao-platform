// Test-only. No service, storage binding, auth header, or network transport.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publicParticipation} from '../../../team/participation.mjs';
import {matchCapability,validateInput} from '../../../team/capabilities.mjs';
import {normalizeDeclaration,canonicalDeclarationJson,computeCommitmentHash,verifyCommitment,matchDeclarations} from '../../../team/intentions.mjs';

const fixture=JSON.parse(readFileSync(new URL('./fixtures.json',import.meta.url)));
const rust=JSON.parse(readFileSync(0,'utf8'));
globalThis.fetch=()=>{throw Error('offline only')};
const {receipts,entity,levels,payload,plans}=fixture;
const expected=[];
const issues=new Set();
async function compare(path,row,body,prior){
  const url=new URL('/api/public/'+path,'https://fixture.invalid');
  const method=body?'POST':'GET';
  const request=new Request(url,body?{method,headers:{'Content-Type':'application/json','Idempotency-Key':'fixture-retry'},body:JSON.stringify(body)}:{});
  // A read-only adapter. Any unrecognized SQL, including a write, fails the test.
  const db={prepare(query){
    const q=query.trim().replace(/\s+/g,' ');
    assert.match(q,/^SELECT /);
    if(q.includes('FROM public_waos '))return {all:()=>({results:[]})};
    if(q.startsWith('SELECT salt FROM contribution_settings'))return {first:()=>({salt:'fixture'})};
    return {bind(id){return {first(){
      if(q.includes('FROM public_idempotency WHERE'))return {payload_hash:prior,receipt:row?.id??receipts[0].id};
      assert(q.includes('FROM net_entities WHERE')||q.includes('FROM public_contributions '),q);
      if(row)assert.equal(id,row.id);
      return row;
    }}}};
  }};
  const response=await publicParticipation(request,{TEAM_DB:db},url);
  const result={status:response.status,body:await response.json()};
  const cap=matchCapability(method,url.pathname);
  assert(cap);
  if(response.ok){
    assert.equal(response.status,cap.successStatus??200);
    for(const e of validateInput(cap.responseSchema,result.body)){
      assert.equal(cap.id,'public.reputation.get');
      assert.equal(e.rule,'additionalProperties');
      issues.add(e.field);
    }
  }
  expected.push(result);
}
for(const reputation of levels)await compare('reputation/'+entity.id,{...entity,reputation});
await compare('reputation/missing',null);
for(const row of receipts)await compare('contributions/'+row.id,row);
await compare('contributions/11111111-1111-4111-8111-111111111111',null);
for(const row of receipts)await compare('contributions',row,payload,rust.hash);
await compare('contributions',null,payload,rust.hash);
await compare('contributions',receipts[0],{...payload,evidenceUrl:payload.evidenceUrl+'/changed'},rust.hash);
await compare('contributions',receipts[0],{...payload,criteria:'Changed acceptance condition.'},rust.hash);
assert.deepEqual(rust.responses,expected);
assert.deepEqual([...issues].sort(),['domain','status'],'recheck the documented schema drift');
const norm=plans.map(normalizeDeclaration);
assert.deepEqual(rust.normalized,norm);
for(const [i,d] of norm.entries()){
  assert.equal(rust.canonical[i],canonicalDeclarationJson('game','player',d));
  assert.equal(rust.commitments[i],await computeCommitmentHash('game','player',d));
  assert.equal(await verifyCommitment('other','player',d,rust.commitments[i]),false);
}
const ranked=norm.flatMap(a=>norm.map(b=>matchDeclarations(a,b).opportunities.map(o=>({
  pair_id:o.pairId,score:o.score,relation:o.matchType,host:o.hostItem.id,guest:o.guestItem.id,
  tags:o.breakdown.matchedTags,keywords:o.breakdown.matchedKeywords
}))));
assert.deepEqual(rust.ranked,ranked);
console.log(JSON.stringify({fullResponses:expected.length,canonicalDeclarations:norm.length,rankedPairs:ranked.length,registryExtraFields:[...issues]}));
