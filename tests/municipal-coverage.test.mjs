import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {identity,roster,snapshot} from '../sites/municipal-think-tank/generator/coverage.mjs';
import {loadSources,writeSite} from '../sites/municipal-think-tank/generator/generate.mjs';
import {buildAll,joinSources} from '../sites/municipal-think-tank/generator/build.mjs';
import {claimPreflight} from '../sites/municipal-think-tank/generator/claim-preflight.mjs';
import {environment,client,createHuman} from './isolation-fixtures.mjs';

const src=loadSources(), proof=snapshot(src.hashes);
const built=buildAll(src.data,src.date);
const ca=built.records.filter(r=>r.profile.state==='CA');
const ch=ca.find(r=>r.profile.slug==='hollywood-chamber-of-commerce-ca');
const city=ca.find(r=>r.profile.census_code==='0644000');
const out=mkdtempSync(join(tmpdir(),'coverage-'));
after(()=>rmSync(out,{recursive:true,force:true}));
writeSite(built,out,src.hashes,src.date,'KS');
const path=join(out,'public/coverage/roster.json');
const view=JSON.parse(readFileSync(path));
test('the source record numbers resolve in the pinned CSV order',()=>{
  for(const row of view.rows) {
    assert.deepEqual(Object.keys(row.records),row.sources);
    if(row.kind==='chamber') {
      const filing=src.data.chambers[row.records.irs-1];
      assert.equal(identity({kind:'chamber',state:filing.state,name_as_filed:filing.name,filing_city:filing.city}),row.id);
    } else {
      const code=row.id.split(':').at(-1);
      if (row.records.census) assert.equal(src.data.population[row.records.census-1].geoid,code);
      if (row.records.counties) assert.equal(src.data.counties[row.records.counties-1].fips,code);
      if (row.records.places) assert.equal(src.data.places[row.records.places-1].geoid,code);
    }
  }
});

test('authority keys use strings, geography type and filing tuple, not display slugs',()=>{
  assert.equal(identity(city.profile),'us:place:0644000');
  assert.equal(identity({...ch.profile,slug:'different',name:'Changed'}),identity(ch.profile));
  assert.notEqual(identity({...ch.profile,filing_city:'Different'}),identity(ch.profile));
  for(const census_code of [644000,'064400','9944000','0644000x']) assert.throws(()=>identity({...city.profile,census_code}));
  assert.throws(()=>identity({...ch.profile,name_as_filed:'...'}));
  const a=roster([ch,city],[],proof), b=roster([city,ch],[],proof);
  assert.deepEqual(a,b);
  assert.equal(a.report.byState.CA.byTypeSource.chamber.irs,1);
  assert.equal(a.report.totals.verifiedOrganizations,0);
  assert(a.report.rows.every(r=>r.claimStatus==='unclaimed' && r.entityStatus==='candidate'));
});

test('malformed duplicates and conflicting lineage fail closed; distinct filing cities stay on hold',()=>{
  const copy=structuredClone(ch);
  copy.profile.slug+='-other';
  assert.throws(()=>roster([ch,copy],[],proof),/Duplicate/);
  copy.profile.filing_city='Different';
  assert.equal(roster([ch,copy],[],proof).report.totals.conflicts,2);
  assert.throws(()=>roster([city],[{code:'06037',state:'CA',merged_into:'0699999',reason:'alias'}],proof),/unresolved/);
  assert.throws(()=>joinSources({...src.data,registry:[...src.data.registry,src.data.registry[0]]}),/duplicate/);
  assert.throws(()=>joinSources({...src.data,verified:[{...src.data.verified[0],city:'Different'}]}),/Ambiguous/);
  assert.throws(()=>snapshot({...src.hashes,'places.csv':undefined}),/unreviewed/);
  for (const item of [city,ch]) {
    const record=structuredClone(item);
    record.profile.sources=[];
    assert.throws(()=>roster([record],[],proof),/provenance/);
  }
});

test('opt-in uses actual WAO authentication in memory; no actor supplied by a client',async t=>{
  const preflight=claimPreflight(out);
  const env=environment(); t.after(()=>env.TEAM_DB.close());
  const namespace='coverage-only',owner=crypto.randomUUID()+crypto.randomUUID();
  const call=client(env,{namespace,owner});
  const human=await createHuman(call);
  const agent=await (await call('/api/net/agents',{method:'POST',auth:human.key,body:{name:'Isolated reviewer'}})).json();
  assert.ok(agent.agentKey);
  const row=view.rows.find(r=>!r.holds.length);
  const intent={snapshot:view.snapshot,candidate:row.id,consent:true};
  const check=(key,patch={},confirmed=true)=>preflight(new Request('https://wao.invalid/local-only',{method:'POST',
    headers:{'content-type':'application/json','X-WAO-Sandbox':namespace,'X-WAO-Sandbox-Owner':owner,
    ...(confirmed?{'X-WAO-Human-Confirmed':'true'}:{}),...(key?{Authorization:'Bearer '+key}:{})},
    body:JSON.stringify({...intent,...patch})}),env);
  await assert.rejects(check(null),/sign-in/);
  await assert.rejects(check(agent.agentKey),/Active human/);
  await assert.rejects(check(human.key,{},false),/Explicit human/);
  for (const patch of [{consent:false},{identity:'human'},{candidate:'unknown'},{snapshot:'stale'},
    {candidate:view.rows.find(r=>r.holds.length).id}]) await assert.rejects(check(human.key,patch),/opt-in|held/);
  const response=await check(human.key);
  assert.deepEqual(response,{snapshot:view.snapshot,candidate:row.id,status:'manual-review-required',claimed:false,submitted:false});
  assert.equal(env.TEAM_DB.sqlite.prepare('SELECT COUNT(*) AS n FROM net_entities WHERE id=?').get(human.id).n,0);
});

test('CLI replays receipts and detects modifications, even when counts are unchanged',()=>{
  const run=()=>spawnSync(process.execPath,['sites/municipal-think-tank/generator/replay.mjs',out],{encoding:'utf8'});
  const first=run();
  assert.equal(first.status,0,first.stderr);
  assert.equal(JSON.parse(first.stdout).candidates,view.rows.length);
  for(const file of [path,join(out,'public/coverage/receipt.json')]){
    const bytes=readFileSync(file);
    try {
      const data=JSON.parse(bytes);
      if (data.rows) data.rows[0].claimStatus='claimed'; else delete data.upstream;
      writeFileSync(file,JSON.stringify(data));
      const result=run();
      assert.equal(result.status,1); assert.match(result.stderr,/replay mismatch/);
    } finally { writeFileSync(file,bytes); }
  }
});
