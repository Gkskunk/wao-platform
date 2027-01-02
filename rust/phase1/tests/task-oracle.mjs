// No socket, server, real database, actor or platform writes.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {networkApi} from '../../../team/network.mjs';
import {matchCapability,validateInput} from '../../../team/capabilities.mjs';
import {publicParticipation} from '../../../team/participation.mjs';
import {checkReceipts} from './review-oracle.mjs';

globalThis.fetch=()=>{throw Error('Offline test')};
const input=JSON.parse(readFileSync(0,'utf8'));
const fixture=JSON.parse(readFileSync(new URL('./tasks.json',import.meta.url)));
const cmp=(a,b)=>a<b?-1:a>b?1:0;
function storage(row){
  const copy={...row};
  for(const k of ['mechanism','bids','outputs','verdicts','settlement']){
    if(copy[k]!=null)copy[k]=JSON.stringify(copy[k]);
  }
  return copy;
}
// Exact read clauses only. The adapter supplies a stable id ordering for
// equal timestamps; SQL in the parent does not specify a secondary key.
function db(data){
  const rows=data.tasks.map(storage);
  return {
    prepare(query){
      const q=query.trim().replace(/\s+/g,' ');
      assert.match(q,/^SELECT /);
      if(q==='SELECT * FROM net_tasks ORDER BY updated_at DESC LIMIT 40'){
        return {all:()=>({results:rows.toSorted((a,b)=>cmp(b.updated_at,a.updated_at)||cmp(a.id,b.id)).slice(0,40)})};
      }
      if(q==='SELECT * FROM net_tasks WHERE id=?'){
        return {bind:id=>({first:()=>rows.find(t=>t.id===id)})};
      }
      if(q.includes('FROM net_events ev ')&&q.endsWith('WHERE ev.task=? ORDER BY ev.id')){
        return {bind:id=>({results:data.events.filter(e=>e.task===id).sort((a,b)=>a.id-b.id)})};
      }
      if(q.includes('FROM net_hitl h ')&&q.endsWith('WHERE h.task=? ORDER BY h.created_at')){
        return {bind:id=>({results:data.hitl.filter(h=>h.task===id)
          .sort((a,b)=>cmp(a.created_at,b.created_at)||cmp(a.id,b.id))
          .map(h=>({...h,task_demo:rows.find(t=>t.id===id).demo}))})};
      }
      throw Error('unexpected query');
    },
    batch(statements){assert.equal(statements.length,2);return statements}
  };
}
async function project(data,id){
  const url=new URL('https://fixture.invalid/api/net/tasks'+(id?'/'+id:''));
  const cap=matchCapability('GET',url.pathname);
  assert.equal(cap.auth,'none');
  const res=await networkApi(new Request(url),{TEAM_DB:db(data)},url);
  const result={status:res.status,body:await res.json()};
  if(res.ok)assert.deepEqual(validateInput(cap.responseSchema,result.body),[]);
  return result;
}
let compared=0;
for(const [i,variant] of input.variants.entries()){
  const data=structuredClone(fixture);
  if(i===1){data.tasks=[];data.hitl=[];data.events=[]}
  if(i===2){data.tasks.reverse();data.events.reverse();data.hitl.reverse()}
  if(i===3){data.tasks[3].outputs=[];data.hitl[0].id='hitl-pdu'}
  if(i===4){
    data.tasks=Array.from({length:40},(_,n)=>({...data.tasks[0],id:'bulk-'+n}));
    data.events=[];data.hitl=[];
  }
  assert.deepEqual(variant.list,await project(data));compared++;
  const ids=[...data.tasks.map(t=>t.id),'missing'];
  assert.deepEqual(Object.keys(variant.detail).sort(),ids.sort());
  for(const id of ids){
    const original=await project(data,id);
    assert.equal(original.status,id==='missing'?404:200);
    assert.deepEqual(variant.detail[id],original);
    compared++;
  }
}
assert.equal(input.variants.length,5);
// The JS stage fallback is informational, never an accepted Rust state.
const unknown=structuredClone(fixture);unknown.tasks[0].status='unrecognized';
assert.equal((await project(unknown,'task-0')).body.task.stage,-1);
const cap=matchCapability('GET','/api/public/reputation/sample');
assert.equal(input.registry.length,4);
for(const [i,entry] of input.registry.entries()){
  const row={id:'sample',name:'Fixture',kind:i%2?'human':'agent',reputation:9.999,hct:0,locked:0,
    domain:i<2?'technical':null,status:i%2?'active':null};
  const url=new URL('https://fixture.invalid/api/public/reputation/sample');
  const db={prepare(sql){assert.equal(sql,'SELECT * FROM net_entities WHERE id=?');
    return {bind(id){assert.equal(id,row.id);return {first:()=>row}}}}};
  const res=await publicParticipation(new Request(url),{TEAM_DB:db},url);
  const body=await res.json();
  assert.deepEqual(entry,{status:res.status,body});
  const errors=validateInput(cap.responseSchema,body).map(e=>[e.field,e.rule]).sort();
  assert.deepEqual(errors,[['domain','additionalProperties'],['status','additionalProperties']]);
  const {domain,status,...declared}=body;
  assert.deepEqual(validateInput(cap.responseSchema,declared),[]);
}
await checkReceipts(input.reports,project,fixture);
console.log(JSON.stringify({taskResponses:compared,registryCases:input.registry.length,unknownJsStage:-1}));
