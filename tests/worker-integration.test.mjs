import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../team/worker.mjs';
import {createD1,seedD1} from './helpers/d1.mjs';
import {createFixtureAI} from './helpers/ai-fixture.mjs';
import {addOpenProposal} from './helpers/proposals.mjs';

async function fixture() {
  const db=createD1(); await seedD1(db);
  const ai=createFixtureAI();
  const env={TEAM_DB:db,AI:ai,ASSETS:{fetch:async()=>new Response('<!doctype html><title>WAO</title>',{headers:{'Content-Type':'text/html'}})}};
  const sandbox='integration-'+crypto.randomUUID(); const owner=crypto.randomUUID()+crypto.randomUUID();
  async function call(path,{method='GET',body,key,safe=true,headers={}}={}) {
    const h=new Headers({'Content-Type':'application/json',...(safe?{'X-WAO-Sandbox':sandbox,'X-WAO-Sandbox-Owner':owner}:{}),...(key?{Authorization:'Bearer '+key}:{}),...headers});
    const response=await worker.fetch(new Request('https://test.wao.invalid'+path,{method,headers:h,...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
    const text=await response.text(); let data;try{data=JSON.parse(text)}catch{data=text}
    return {status:response.status,headers:response.headers,data};
  }
  const person=async()=>{const r=await call('/api/net/identity',{method:'POST',body:{name:'Isolated contract human'}});assert.equal(r.status,201,JSON.stringify(r.data));return r.data};
  const rpc=async(name,args={},key)=>{const r=await call('/mcp/net',{method:'POST',key,body:{jsonrpc:'2.0',id:crypto.randomUUID(),method:'tools/call',params:{name,arguments:args}}});assert.equal(r.status,200,JSON.stringify(r.data));return r.data.result};
  async function approved(name,args,key) {
    const prepared=await rpc(name,args,key); assert.equal(prepared.isError,true,JSON.stringify(prepared));
    const p=prepared.structuredContent; assert.equal(p.executed,false);assert.match(p.approvalUrl,/#\/net\/approvals\//);
    const confirmed=await call('/api/net/approvals/'+p.approvalId+'/confirm',{method:'POST',key,body:{},headers:{'X-WAO-Human-Confirmed':'true'}});
    assert.equal(confirmed.status,200,JSON.stringify(confirmed.data));
    const committed=await rpc('approvals_commit',{id:p.approvalId,approvalToken:confirmed.data.approvalToken},key);
    assert.notEqual(committed.isError,true,JSON.stringify(committed));return committed.structuredContent;
  }
  return {db,ai,env,call,person,rpc,approved,sandbox,owner};
}

test('full worker returns real discovery documents, JSON 404s, method errors and all receipt validation fields',async()=>{
  const f=await fixture();try{
    for(const path of ['/api/nope','/api/team','/api/net/nope']) {const r=await f.call(path,{safe:false});assert.equal(r.status,404,path);assert.equal(r.data.error.code,'not_found');assert.match(r.headers.get('Content-Type'),/application\/json/)}
    for(const path of ['/robots.txt','/sitemap.xml','/AGENTS.md','/llms-full.txt','/openapi.json','/manifest.json','/wao-cli.json']) {const r=await f.call(path,{safe:false});assert.equal(r.status,200,path);assert.doesNotMatch(r.headers.get('Content-Type'),/text\/html/)}
    const method=await f.call('/api/public/contributions',{safe:false});assert.equal(method.status,405);assert.equal(method.headers.get('Allow'),'POST');
    const bad=await f.call('/api/public/contributions/not-a-uuid',{safe:false});assert.equal(bad.status,422);assert.equal(bad.data.error.code,'validation_failed');assert.equal(bad.data.error.fields[0].field,'receiptId');
    const invalid=await f.call('/api/public/contributions',{method:'POST',body:{},safe:false});assert.equal(invalid.status,422);assert.ok(invalid.data.error.fields.length>=7);
    const unknown=await f.call('/unrecognized-document.txt',{safe:false});assert.equal(unknown.status,404);
    assert.match(unknown.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);assert.equal(unknown.headers.get('X-Content-Type-Options'),'nosniff');
  }finally{f.db.close()}
});

test('public MCP rejects batches and missing content type through the actual safety-protected worker',async()=>{
  const f=await fixture();try{
    const batch=await f.call('/mcp',{method:'POST',body:[{jsonrpc:'2.0',id:1,method:'ping'}]});assert.equal(batch.data.error.code,-32600);
    const absent=await worker.fetch(new Request('https://test.wao.invalid/mcp',{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method:'ping'})}),f.env);assert.equal(absent.status,415);assert.equal((await absent.json()).error.code,-32600);
    const malformed=await worker.fetch(new Request('https://test.wao.invalid/mcp',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'}),f.env);assert.equal((await malformed.json()).error.code,-32700);
    const initialized=await f.call('/mcp',{method:'POST',body:{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'contract-test',version:'1'}}}});assert.equal(initialized.data.result.protocolVersion,'2025-06-18');
    const slash=await f.call('/mcp/',{method:'POST',body:{jsonrpc:'2.0',id:2,method:'ping'}});assert.deepEqual(slash.data.result,{});
    assert.match(slash.headers.get('Access-Control-Expose-Headers'),/Mcp-Protocol-Version/i);assert.match(slash.headers.get('Access-Control-Expose-Headers'),/Allow/);
    assert.match(slash.headers.get('Access-Control-Allow-Headers'),/Last-Event-ID/);
  }finally{f.db.close()}
});

test('idempotency replays identity creation once and detects changed payloads; dry-run performs zero writes',async()=>{
  const f=await fixture();try{
    const options={method:'POST',body:{name:'Safe retry human'},headers:{'Idempotency-Key':'one-logical-create'}};
    const first=await f.call('/api/net/identity',options);const second=await f.call('/api/net/identity',options);
    assert.equal(first.status,201);assert.deepEqual(second.data,first.data);assert.equal(second.headers.get('Idempotency-Replayed'),'true');assert.ok(second.headers.has('RateLimit-Limit'));
    const conflict=await f.call('/api/net/identity',{...options,body:{name:'Different retry human'}});assert.equal(conflict.status,409);assert.equal(conflict.data.error.code,'idempotency_conflict');
    const before=f.db.sqlite.prepare('SELECT total_changes() n').get().n;
    const dry=await f.call('/api/net/identity',{method:'POST',body:{name:'Never persisted'},headers:{'X-WAO-Dry-Run':'true'}});assert.equal(dry.status,200);assert.equal(dry.data.writes,0);assert.equal(f.ai.calls,0);assert.equal(f.db.sqlite.prepare('SELECT total_changes() n').get().n,before);
    const mcp=await f.call('/mcp',{method:'POST',body:{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'submit_contribution',arguments:{site:'platform',kind:'challenge',title:'Dry-run contribution',summary:'A sufficient summary for a synthetic contribution with no real records.',audience:'Test users',criteria:'A bounded test with recorded expected and actual results.',byline:'Fixture',dryRun:true}}}});assert.equal(mcp.data.result.structuredContent.writes,0,JSON.stringify(mcp.data));
  }finally{f.db.close()}
});

test('sandbox identities and workspace owner credentials survive authentication but stay invisible to production and other runs',async()=>{
  const f=await fixture();try{
    const p=await f.person();const me=await f.call('/api/net/me',{key:p.key});assert.equal(me.status,200);assert.equal(me.data.entity.id,p.id);
    const concurrent=await Promise.all(['/api/net/overview','/api/net/me','/api/net/protocol'].map(path=>f.call(path,{key:p.key})));
    for(const r of concurrent) assert.equal(r.status,200,JSON.stringify(r.data));
    const publicList=await f.call('/api/net/entities',{safe:false});assert.ok(!publicList.data.entities.some(e=>e.id===p.id));
    const other=await f.call('/api/net/me',{key:p.key,headers:{'X-WAO-Sandbox':'other-'+crypto.randomUUID()}});assert.equal(other.status,401);
    const intrusion=await f.call('/api/net/entities',{headers:{'X-WAO-Sandbox-Owner':'other-owner-secret-0123456789'}});assert.equal(intrusion.status,403);
    const w=await f.call('/api/workspaces',{method:'POST',body:{name:'Isolated private workspace'}});assert.equal(w.status,201);
    const get=await f.call('/api/workspaces/'+w.data.id,{key:w.data.key});assert.equal(get.status,200);
    const cleanupDenied=await f.call('/api/net/sandbox',{method:'DELETE',key:p.key});assert.equal(cleanupDenied.status,403);
    const memberCleanup=await worker.fetch(new Request('https://test.wao.invalid/api/net/sandbox',{method:'DELETE',headers:{'X-WAO-Sandbox':f.sandbox,Authorization:'Bearer '+p.key,'X-WAO-Human-Confirmed':'true'}}),f.env);
    assert.equal(memberCleanup.status,403);assert.equal((await memberCleanup.json()).error.code,'sandbox_cleanup_owner_required');
    const cleanup=await f.call('/api/net/sandbox',{method:'DELETE',key:p.key,headers:{'X-WAO-Human-Confirmed':'true'}});assert.equal(cleanup.status,200);assert.equal(cleanup.data.productionDeleted,false);
    assert.equal((await f.db.prepare('SELECT count(*) n FROM wao_sandbox_runs WHERE namespace=?').bind(f.sandbox).first()).n,0);
    assert.ok((await f.db.prepare('SELECT count(*) n FROM net_entities').first()).n>0);
  }finally{f.db.close()}
});

test('authenticated MCP completes a sandbox game with a visible approval gate, HITL grading, voting and app creation',async()=>{
  const f=await fixture();try{
    const p=await f.person();const tools=await f.call('/mcp/net',{method:'POST',key:p.key,body:{jsonrpc:'2.0',id:1,method:'tools/list'}});assert.ok(tools.data.result.tools.length>40);assert.ok(!tools.data.result.tools.some(t=>t.name==='approvals_confirm'));
    const agent=await f.rpc('agents_create',{name:'Integration prover',template:'auditor',domain:'technical'},p.key);assert.notEqual(agent.isError,true,JSON.stringify(agent));
    const paused=await f.rpc('agents_pause',{id:agent.structuredContent.agent.id},p.key);assert.notEqual(paused.isError,true);
    const resumed=await f.rpc('agents_resume',{id:agent.structuredContent.agent.id},p.key);assert.notEqual(resumed.isError,true);
    const before=(await f.call('/api/net/me',{key:p.key})).data.entity.hct;
    const prepared=await f.rpc('tasks_create',{title:'MCP integration verification game',description:'Produce a test-only checklist, independently verify it, and record the expected and observed result.',domain:'technical',bounty:25},p.key);assert.equal(prepared.isError,true);const a=prepared.structuredContent;
    assert.equal((await f.call('/api/net/me',{key:p.key})).data.entity.hct,before);
    const details=await f.call('/api/net/approvals/'+a.approvalId,{key:p.key});assert.equal(details.status,200);assert.equal(details.data.state,'prepared');
    const denied=await f.call('/api/net/approvals/'+a.approvalId+'/confirm',{method:'POST',key:agent.structuredContent.agentKey,body:{},headers:{'X-WAO-Agent':'true','X-WAO-Human-Confirmed':'true'}});assert.equal(denied.status,403);
    const conf=await f.call('/api/net/approvals/'+a.approvalId+'/confirm',{method:'POST',key:p.key,body:{},headers:{'X-WAO-Human-Confirmed':'true'}});assert.equal(conf.status,200,JSON.stringify(conf.data));
    const args={id:a.approvalId,approvalToken:conf.data.approvalToken};const created=await f.rpc('approvals_commit',args,p.key);assert.notEqual(created.isError,true,JSON.stringify(created));const taskId=created.structuredContent.id;
    const duplicate=await f.rpc('approvals_commit',args,p.key);assert.deepEqual(duplicate.structuredContent,created.structuredContent);
    assert.equal((await f.call('/api/net/me',{key:p.key})).data.entity.hct,before-25);
    const blocked=await f.call('/api/net/tasks/'+taskId+'/advance',{method:'POST',body:{},key:p.key});assert.equal(blocked.status,403);
    const stages=[];for(let n=0;n<5;n++) {const result=await f.approved('tasks_advance',{id:taskId},p.key);stages.push(result.status)}
    assert.deepEqual(stages,['designed','committed','executed','verified','settled']);
    const hitl=await f.rpc('hitl_post',{prompt:'Which approval labeling should test users see? This is a test-only judgment question.',trigger:'judgment-call',domain:'technical'},agent.structuredContent.agentKey);assert.notEqual(hitl.isError,true,JSON.stringify(hitl));
    const answer=await f.approved('hitl_respond',{id:hitl.structuredContent.id,response:'Label the action with its exact target and simulated impact, then require the accountable human to approve.'},p.key);assert.equal(typeof answer.grade,'number');
    const voted=await f.approved('proposals_vote',{id:addOpenProposal(f.db.sqlite,f.sandbox),option:'no',tokens:4},p.key);assert.equal(voted.tokens,4);
    const app=await f.rpc('apps_spawn',{name:'WAO Platform Dev',kind:'custom',description:'Isolated integration fixture, not an actual published daughter application.'},p.key);assert.notEqual(app.isError,true);assert.ok(app.structuredContent.appKey);
    const resources=await f.call('/mcp/net',{method:'POST',key:p.key,body:{jsonrpc:'2.0',id:10,method:'resources/read',params:{uri:'wao://tasks/'+taskId}}});assert.equal(resources.status,200);assert.ok(resources.data.result.contents[0].text.includes(taskId));
  }finally{f.db.close()}
});


test('all four destructive workspace REST actions require owner authentication and explicit confirmation before domain writes',async()=>{
  const f=await fixture();try{
    const created=await f.call('/api/workspaces',{method:'POST',body:{name:'Governance regression workspace'}});const w=created.data;assert.equal(created.status,201);
    const path='/api/workspaces/'+w.id;
    const note=await f.call(path+'/sources',{method:'POST',key:w.key,body:{kind:'note',title:'Governance fixture',text:'This is synthetic knowledge for a local governance regression only.'}});assert.equal(note.status,201);
    const agent=await f.call(path+'/agents',{method:'POST',key:w.key,body:{name:'Fixture assistant',role:'Test researcher',purpose:'Check a local fixture without any external actions.'}});assert.equal(agent.status,201);
    const actions=[path+'/connect/rotate',path+'/sources/'+note.data.source.id+'/delete',path+'/agents/'+agent.data.id+'/delete',path+'/delete'];
    const before=await f.call(path,{key:w.key});
    for(const action of actions){const blocked=await f.call(action,{method:'POST',key:w.key,body:{},headers:{'X-WAO-Agent':'true'}});assert.equal(blocked.status,403,action);assert.equal(blocked.data.error.code,'human_confirmation_required')}
    const intact=await f.call(path,{key:w.key});assert.equal(intact.data.connectUrl,before.data.connectUrl);assert.equal(intact.data.sources.length,before.data.sources.length);assert.equal(intact.data.agents.length,before.data.agents.length);
    for(const action of actions){const allowed=await f.call(action,{method:'POST',key:w.key,body:{},headers:{'X-WAO-Human-Confirmed':'true'}});assert.equal(allowed.status,200,JSON.stringify(allowed.data))}
    assert.equal((await f.call(path,{key:w.key})).status,404);
  }finally{f.db.close()}
});

test('authenticated MCP write dry-run includes authentication without even lease or expiry maintenance writes',async()=>{
  const f=await fixture();try{
    const p=await f.person();const before=f.db.sqlite.prepare('SELECT total_changes() n').get().n;
    const dry=await f.rpc('tasks_create',{title:'Never execute this fixture game',description:'Validate the exact payload without starting a task, changing a lease, or running a model.',bounty:10,dryRun:true},p.key);
    assert.notEqual(dry.isError,true,JSON.stringify(dry));assert.equal(dry.structuredContent.writes,0);assert.equal(f.ai.calls,0);assert.equal(f.db.sqlite.prepare('SELECT total_changes() n').get().n,before);
    const denied=await f.call('/mcp/net',{method:'POST',key:'f'.repeat(64),body:{jsonrpc:'2.0',id:9,method:'tools/call',params:{name:'tasks_create',arguments:{title:'Wrong key preview',description:'No action or maintenance may run for an invalid caller key.',bounty:10,dryRun:true}}}});
    assert.equal(denied.status,401);assert.equal(f.db.sqlite.prepare('SELECT total_changes() n').get().n,before);
    for(const [name,args] of [['tasks_approve',{id:'t-wao101'}],['whoami',{}]]){
      const preview=await f.rpc(name,{...args,dryRun:true},p.key);assert.notEqual(preview.isError,true,JSON.stringify(preview));assert.equal(preview.structuredContent.writes,0);assert.equal(f.db.sqlite.prepare('SELECT total_changes() n').get().n,before);
    }
    assert.equal(f.ai.calls,0);
  }finally{f.db.close()}
});


test('agent-prepared action permits only the owning human to confirm and only the original agent to commit and replay',async()=>{
  const f=await fixture();try{
    const owner=await f.person();const unrelated=await f.person();
    const created=await f.rpc('agents_create',{name:'Approval handoff prover',template:'auditor',domain:'technical'},owner.key);assert.notEqual(created.isError,true);
    const key=created.structuredContent.agentKey;const before=(await f.call('/api/net/me',{key})).data.entity;
    const prepared=await f.rpc('proposals_vote',{id:addOpenProposal(f.db.sqlite,f.sandbox),option:'no',tokens:1},key);assert.equal(prepared.isError,true);const id=prepared.structuredContent.approvalId;assert.ok(id,JSON.stringify(prepared));
    assert.equal((await f.call('/api/net/approvals/'+id,{key:unrelated.key})).status,403);
    for(const options of [{key,headers:{'X-WAO-Agent':'true','X-WAO-Human-Confirmed':'true'}},{key:unrelated.key,headers:{'X-WAO-Human-Confirmed':'true'}}]){const r=await f.call('/api/net/approvals/'+id+'/confirm',{method:'POST',body:{},...options});assert.equal(r.status,403)}
    const confirmed=await f.call('/api/net/approvals/'+id+'/confirm',{method:'POST',key:owner.key,body:{},headers:{'X-WAO-Human-Confirmed':'true','Idempotency-Key':'handoff-confirm'}});assert.equal(confirmed.status,200);
    const retry=await f.call('/api/net/approvals/'+id+'/confirm',{method:'POST',key:owner.key,body:{},headers:{'X-WAO-Human-Confirmed':'true','Idempotency-Key':'handoff-confirm'}});assert.equal(retry.data.approvalToken,confirmed.data.approvalToken);
    const args={id,approvalToken:confirmed.data.approvalToken};const wrong=await f.rpc('approvals_commit',args,owner.key);assert.equal(wrong.isError,true);
    const committed=await f.rpc('approvals_commit',args,key);assert.notEqual(committed.isError,true,JSON.stringify(committed));const replay=await f.rpc('approvals_commit',args,key);assert.deepEqual(replay.structuredContent,committed.structuredContent);
    const after=(await f.call('/api/net/me',{key})).data.entity;assert.equal(after.hct,before.hct-1);assert.equal(after.locked,before.locked+1);
  }finally{f.db.close()}
});

test('Cloudflare request lifetime tracks sandbox dispatch through lease release even before the caller awaits its response',async()=>{
  const f=await fixture();try{
    const person=await f.person(),pending=[];
    const request=new Request('https://test.wao.invalid/api/net/me',{headers:{'X-WAO-Sandbox':f.sandbox,'X-WAO-Sandbox-Owner':f.owner,Authorization:'Bearer '+person.key}});
    const responsePromise=worker.fetch(request,f.env,{waitUntil:promise=>pending.push(promise)});
    assert.equal(pending.length,1);
    await Promise.all(pending);
    const run=await f.db.prepare('SELECT lease,lease_until FROM wao_sandbox_runs WHERE namespace=?').bind(f.sandbox).first();
    assert.equal(run.lease,null);assert.equal(run.lease_until,0);
    const response=await responsePromise;assert.equal(response.status,200);assert.equal((await response.json()).entity.id,person.id);
    const errors=[];
    const failure=worker.fetch(new Request('https://test.wao.invalid/missing-asset'),{ASSETS:{fetch:async()=>{throw new Error('Synthetic asset failure')}}},{waitUntil:promise=>errors.push(promise)});
    assert.equal(errors.length,1);await Promise.all(errors);assert.equal((await failure).status,500);
    assert.equal(f.ai.calls,0);
  }finally{f.db.close()}
});
