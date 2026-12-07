import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const script=fileURLToPath(new URL('../scripts/preview-resources.mjs',import.meta.url));
const id='33333333-3333-4333-8333-333333333333';
async function withConfig(run){const dir=await mkdtemp(join(tmpdir(),'wao-preview-config-'));try{return await run(join(dir,'wrangler.json'))}finally{await rm(dir,{recursive:true,force:true})}}
function invoke(output,extra=[]){return spawnSync(process.execPath,[script,'--branch','audit_safe','--d1-id',id,'--d1-name','wao-preview-audit_safe','--output',output,...extra],{encoding:'utf8'})}

test('preview configuration uses a separate per-branch Pages project and no live AI by default',()=>withConfig(async output=>{
  const result=invoke(output);assert.equal(result.status,0,result.stderr);const config=JSON.parse(await readFile(output,'utf8'));assert.equal(config.name,'wao-preview-audit-safe');assert.equal(config.account_id,undefined,'Pages rejects account_id; select the account through Wrangler environment');assert.equal(config.ai,undefined);assert.equal(config.d1_databases[0].database_id,id);const report=JSON.parse(result.stdout);assert.equal(report.provisioned,false);assert.equal(report.deployed,false);assert.equal(report.productionTouched,false);
}));
test('preview generator rejects production and shared staging D1 IDs without creating output',()=>withConfig(async output=>{
  for(const protectedId of ['67c8120a-c60b-4acd-9d85-25914debdd3e','b382c535-76d7-4fc5-92ae-4ff1896a366d']){const result=invoke(output,['--d1-id',protectedId]);assert.equal(result.status,2);await assert.rejects(readFile(output),{code:'ENOENT'})}
}));
test('preview generator rejects the production Pages project rather than changing its shared preview bindings',()=>withConfig(async output=>{
  const result=invoke(output,['--project-name','wao-platform-team']);assert.equal(result.status,2);await assert.rejects(readFile(output),{code:'ENOENT'});
}));
test('live AI binding is an explicit configuration opt-in, never a call or implied spending approval',()=>withConfig(async output=>{
  const result=invoke(output,['--live-ai','true']);assert.equal(result.status,0,result.stderr);const config=JSON.parse(await readFile(output,'utf8'));assert.deepEqual(config.ai,{binding:'AI'});assert.equal(JSON.parse(result.stdout).liveAiBinding,true);assert.equal(JSON.parse(result.stdout).deployed,false);
}));
