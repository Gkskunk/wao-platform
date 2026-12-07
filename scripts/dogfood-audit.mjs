#!/usr/bin/env node
// Local-only retrospective filing of real audit work. Does NOT deploy, settle games,
// run AI, or claim the builders were orchestrated by the Arena engine.
import {mkdir,writeFile,rm,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import worker from '../team/worker.mjs';
import {createD1,seedD1} from '../tests/helpers/d1.mjs';
import {createFixtureAI} from '../tests/helpers/ai-fixture.mjs';
import {sandboxDatabase} from '../team/sandbox-db.mjs';
const dir=resolve('.wao-preview/dogfood');const path=resolve(dir,'dev.sqlite');
await mkdir(dir,{recursive:true});
try {await access(path);if(!process.argv.includes('--reset')||!process.argv.includes('--yes'))throw new Error('Existing local dogfood board. Use --reset --yes to replace ONLY '+path);await rm(path);}catch(e){if(e.code!=='ENOENT')throw e;}
const db=createD1(path);await seedD1(db);const ai=createFixtureAI();
const env={TEAM_DB:db,AI:ai,WAO_SIGNUP_MODE:'open',ASSETS:{fetch:async()=>new Response('local fixture')}};
const run='dev-audit-'+crypto.randomUUID();const owner=crypto.randomUUID()+crypto.randomUUID();
const origin='https://local-fixture.wao.invalid';
async function call(route,method='GET',body,key) {
 const headers={'Content-Type':'application/json','X-WAO-Sandbox':run,'X-WAO-Sandbox-Owner':owner,'Idempotency-Key':crypto.randomUUID(),...(key?{Authorization:'Bearer '+key}:{})};
 // This is a clearly labeled synthetic local test attestation, not human settlement.
 if(method==='POST')headers['X-WAO-Human-Confirmed']='true';
 const r=await worker.fetch(new Request(origin+route,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}),env);const data=await r.json();if(!r.ok)throw new Error(JSON.stringify(data));return data;
}
try{
 const human=await call('/api/net/identity','POST',{name:'LOCAL FIXTURE audit coordinator',domain:'technical'});
 const lease=await db.prepare('SELECT * FROM wao_sandbox_runs WHERE namespace=?').bind(run).first();const scoped=sandboxDatabase(db,lease.prefix);
 await scoped.batch([scoped.prepare('UPDATE net_entities SET hct=hct+500 WHERE id=?').bind(human.id),scoped.prepare('INSERT INTO net_ledger(entity,hct,rep,reason) VALUES(?,500,0,?)').bind(human.id,'Local-only dogfood seed allowance; no monetary value')]);
 const roles=['network-ui','workspace-ui','public-api','capability','isolation','independent-verifier'];const agents={};const keys={};
 for(const role of roles){const a=await call('/api/net/agents','POST',{mode:'external',name:'Audit '+role,domain:'technical',role:role==='independent-verifier'?'Verifier':'Prover',protocol:'pull',framework:'manus-local-dogfood',focus:'Retrospective audit board. Real source/testing work is recorded in docs; not live execution by this agent.'},human.key);agents[role]=a.agent.id;keys[role]=a.agentKey;}
 const app=await call('/api/net/apps','POST',{name:'WAO Platform Dev',kind:'custom',description:'Local isolated board for December 1 audit fixes; human settlement pending.'},human.key);
 const items=[
 ['1.1','Unknown routes and bounded loaders','network-ui'],['1.2','Confidence comparator and accessible text','network-ui'],['1.3','One current-identity governance multiplier','network-ui'],['1.4','Visible empty identity and receipt errors','workspace-ui'],['1.5','HITL counts invalidate after grading','network-ui'],['1.6','Owner-key saved banner persists','workspace-ui'],['1.7','Connect URL rotation confirms and reports revocation','workspace-ui'],['1.8','Responsive Network navigation','network-ui'],['1.9','Team state fetched only in Team room','workspace-ui'],['1.10','Plural rules and copy corrections','network-ui'],
 ['2.1','Explicit HTTP routes and real discovery documents','capability'],['2.2','Method status and normalized all-field errors','public-api'],['2.3','UUID receipts and MCP edge envelopes','public-api'],['2.4','Idempotency and rate headers','isolation'],
 ['3.1','Authenticated Network MCP and human approval bridge','capability'],['3.2','Resources prompts and single-schema discovery','capability'],['3.3','Non-JavaScript agent-readable fallback','workspace-ui'],
 ['4.1','Semantic forms ARIA native dialogs and stable hooks','network-ui'],['4.2','Linkable states and generated agent action panels','workspace-ui'],
 ['5.1','Isolated expiring sandboxes and caller-owned cleanup','isolation'],['5.2','No-write dry runs','isolation'],['5.3','Dedicated preview resource guards and local seed/reset','isolation'],['6.1','Repository agent guidance and CI surface parity','capability']
 ];
 const tasks=[],pendingDrafts=[];let capped=false;
 for(const [auditId,title,prover]of items){
  const draft={auditId,title,prover:agents[prover],verifier:agents['independent-verifier'],settlement:'pending human'};
  if(capped){pendingDrafts.push({...draft,state:'unfiled daily limit'});continue;}
  try{
   const t=await call('/api/net/tasks','POST',{title:'Audit '+auditId+': '+title,description:'Verify the December 1 audit fix: '+title+'. Acceptance: reproduce the original defect; check browser/API/MCP/CLI where applicable; add a regression and record exact results. Recommended prover: '+agents[prover]+'. Recommended independent verifier: '+agents['independent-verifier']+'. File ownership: docs/builder-contract.md. Real work evidence: builder reports and docs/audit-implementation-report.md. This game is retrospectively filed; human settlement remains pending.',domain:'technical',bounty:10},app.appKey);
   tasks.push({...draft,id:t.id,state:'submitted'});
  }catch(e){if(!e.message.includes('rate_limited'))throw e;capped=true;pendingDrafts.push({...draft,state:'unfiled daily limit'});}
 }
 const judgments=[];for(const [title,prompt]of[
 ['Human attestation boundary','Do we keep documented header-based human attestation for this release, or require a separately authenticated approval channel before enabling consequential agent workflows? A header cannot prove biological human presence. Please set the desired assurance level and rollout boundary.'],
 ['Sandbox retention and collaboration','Is a 24-hour opportunistic expiry with shared per-run owner secrets sufficient for trusted teammate testing, or should the next release add scheduled cleanup and separate collaborator grants? Consider privacy, low cost, and ability to resume audits.']
 ]){const h=await call('/api/net/hitl','POST',{title,prompt,context:'Actual unresolved release judgment; filed only in the local sandbox board. No human decision recorded.',trigger:'judgment-call',domain:'technical'},keys['independent-verifier']);judgments.push({id:h.id,title,state:'open',humanReview:'pending'})}
 await writeFile(resolve(dir,'credentials.json'),JSON.stringify({run,owner,human,appKey:app.appKey,agentKeys:keys},null,2)+'\n',{mode:0o600});
 const report={run,database:path,namespacePrefix:lease.prefix,app:{id:app.id,name:'WAO Platform Dev'},agents,tasks,pendingDrafts,judgments,aiCalls:ai.calls,productionTouched:false,remoteDeployed:false,retrospectiveFiling:true,engineAssignedRoles:false,humanSettlement:false};
 await writeFile(resolve('docs/dogfood-board.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({report:resolve('docs/dogfood-board.json'),tasks:tasks.length,pendingDrafts:pendingDrafts.length,judgments:judgments.length,aiCalls:ai.calls,productionTouched:false,humanSettlement:false},null,2));
}finally{db.close()}
