import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './demo-worker.mjs';
import { hash } from './http.mjs';

const origin = 'https://wao-platform-demo.example';
const key = crypto.randomUUID();
const basic = 'Basic ' + btoa('demo:' + key);
const env = {
  TEAM_DEMO_PASSWORD_SHA256: await hash(key),
  ASSETS: { fetch: () => new Response('asset') },
  TEAM_DB: {},
  PHX: { async fetch(request) {
    assert.equal(request.url, 'https://wao-demo.kerr-greg.workers.dev/mcp');
    assert.equal(request.headers.has('Cookie'), false);
    const cmd = await request.json();
    assert.deepEqual(cmd.params.arguments, {});
    const rows = cmd.params.name === 'phx_agents' ? [{name:'codex'}] : [{slug:'wao-platform'},{slug:'other'}];
    return Response.json({result:{content:[{type:'text',text:JSON.stringify({rows})}]}});
  } },
};
const rpc = (path, method, params={}) => new Request(origin + path, {method:'POST', headers:{
  Authorization:basic, 'Content-Type':'application/json',
}, body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
test('the same gate covers HTML, assets, APIs and agent profiles',async()=>{
  for (const path of ['/','/assets/app.js','/api/team/health','/mcp','/agents/codex/mcp','/wao-cli.json']){
    const resp=await worker.fetch(new Request(origin+path),env);
    assert.equal(resp.status,401);
    assert.match(resp.headers.get('X-Robots-Tag'),/noindex/);
  }
  assert.equal((await worker.fetch(new Request(origin+'/robots.txt'),env)).status,200);
  const asset=await worker.fetch(new Request(origin+'/assets/app.js',{headers:{Authorization:basic}}),env);
  assert.equal(await asset.text(),'asset');
  assert.match(asset.headers.get('Cache-Control'),/no-store/);
});
test('the project advertises native tools and scoped PHX compatibility',async()=>{
  const listed=(await (await worker.fetch(rpc('/mcp','tools/list'),env)).json()).result.tools;
  assert.deepEqual(listed.map(t=>t.name).sort(),['contribution_status','get_wao','list_waos','phx_agents','phx_projects','submit_contribution']);
  const result=await (await worker.fetch(rpc('/mcp','tools/call',{name:'phx_projects',arguments:{}}),env)).json();
  assert.deepEqual(result.result.structuredContent.rows,[{slug:'wao-platform'}]);
  assert.equal((await worker.fetch(rpc('/agents/missing/mcp','tools/list'),env)).status,404);
  const scoped=await (await worker.fetch(rpc('/agents/codex/mcp','tools/list'),env)).json();
  assert.deepEqual(scoped.result.tools.map(t=>t.name),['phx_projects','phx_agents']);
});
