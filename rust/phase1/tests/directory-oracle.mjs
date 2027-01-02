// No service, credentials, production binding, network or persistent storage.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../../../team/worker.mjs';
import {sites} from '../../../team/sites.mjs';
import {SAFETY_SCHEMA} from '../../../team/sandbox-schema.mjs';
import {matchCapability,validateInput} from '../../../team/capabilities.mjs';

globalThis.fetch=()=>{throw Error('offline only')};
const corpus=JSON.parse(readFileSync(0,'utf8'));
const sqlite=new DatabaseSync(':memory:');
// Run the actual SELECT supplied by participation.mjs, not a JS implementation
// of Rust's filter. CTEs expose only the two synthetic arrays.
const tables=`WITH public_waos AS (
 SELECT json_extract(value,'$.id') id,json_extract(value,'$.active') active,
 json_extract(value,'$.focus') focus,json_extract(value,'$.opportunity') opportunity,
 json_extract(value,'$.website') website FROM json_each(?)
), team_proposals AS (
 SELECT json_extract(value,'$.id') id,json_extract(value,'$.title') title,
 json_extract(value,'$.status') status FROM json_each(?)
) `;
let reads=0;
const unexpected=[];
function adapter(fixture){
  // Worker safety initialization/expiry batches are inert markers. No SQL
  // from these batches is executed and no sandbox/auth override is used.
  const marker=Symbol('inert');
  return {
    batch(items){assert(items.every(s=>s===marker));return []},
    prepare(sql){
      const q=sql.trim().replace(/\s+/g,' ');
      if(SAFETY_SCHEMA.includes(sql))return marker;
      if(/^DELETE FROM wao_(idempotency|approvals|safety_rate) WHERE (expires_at<=|window<)\?$/.test(q))
        return {bind:()=>marker};
      if(q==='SELECT * FROM wao_sandbox_runs WHERE expires_at<=? AND lease_until<=? LIMIT 8')
        return {bind:()=>({all:()=>({results:[]})})};
      if(q.startsWith('SELECT p.id,p.title AS name,')&&q.includes('FROM public_waos w JOIN team_proposals p')&&!q.includes(';')){
        return {all(){
          reads++;
          return {results:sqlite.prepare(tables+sql).all(JSON.stringify(fixture.listings),JSON.stringify(fixture.proposals))};
        }};
      }
      unexpected.push('out of scope');throw Error('Unexpected storage operation');
    }
  };
}
const original=sites.slice();
let pairs=0,overLimit=0;
const statuses={};
try{
  for(const {fixture,cases} of corpus){
    // The module's data array is replaced only in this disposable process.
    // No Worker source/function/schema is replaced.
    sites.splice(0,sites.length,...fixture.builtins);
    const db=adapter(fixture);
    for(const {request,available,expected} of cases){
      const url=new URL(request.target,'https://fixture.invalid');
      const res=await worker.fetch(new Request(url,{method:request.method}),available?{TEAM_DB:db}:{});
      const body=res.status===204?null:await res.json();
      const actual={status:res.status,allow:res.headers.get('allow'),body};
      assert.deepEqual(actual,expected,request.method+' '+request.target);
      assert.equal(res.headers.get('cache-control'),'no-store');
      if(res.status===200){
        const cap=matchCapability(request.method,url.pathname);
        assert.equal(cap.auth,'none');
        const issues=validateInput(cap.responseSchema,body);
        if(body.sites?.length>100){
          // The parent query is not paged even though the registry caps arrays.
          assert.deepEqual(issues.map(e=>[e.field,e.rule]),[['sites','maxItems']]);
          overLimit++;
        }else assert.deepEqual(issues,[]);
      }
      statuses[res.status]=(statuses[res.status]??0)+1;
      pairs++;
    }
  }
}finally{
  sites.splice(0,sites.length,...original);
  sqlite.close();
}
assert.deepEqual(unexpected,[]);
assert.equal(overLimit,1);
assert.deepEqual(Object.keys(statuses),['200','204','404','405','422','503']);
console.log(JSON.stringify({directoryPairs:pairs,statuses,syntheticSelects:reads,registryMaxItemsMismatches:overLimit}));
