import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './demo-worker.mjs';
import { hash } from './http.mjs';
import { DatabaseSync } from 'node:sqlite';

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

test('HTTP and MCP list the same destinations and only explicitly published child WAOs', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE team_proposals (id TEXT, title TEXT, status TEXT);
      CREATE TABLE public_waos (id TEXT, active INTEGER, focus TEXT, opportunity TEXT, website TEXT);
      INSERT INTO team_proposals VALUES ('published', 'Published child', 'accepted'),
        ('hidden', 'Hidden child', 'accepted'), ('pending', 'Pending child', 'review');
      INSERT INTO public_waos VALUES ('published', 1, 'focus', 'task', ''), ('hidden', 0, '', '', ''),
        ('pending', 1, '', '', '');
    `);
    const scoped = {...env, TEAM_DB: {prepare: sql => ({all: () => ({results: db.prepare(sql).all()})})}};
    const response = await worker.fetch(new Request(origin + '/api/public/waos', {headers:{Authorization:basic}}), scoped);
    const {sites} = await response.json();
    const listed = await worker.fetch(rpc('/mcp','tools/call',{name:'list_waos',arguments:{}}), scoped);
    assert.deepEqual((await listed.json()).result.structuredContent.sites, sites);
    assert.deepEqual(sites.filter(s => s.status === 'Public directory listing').map(s => s.id), ['published']);
    assert.equal(sites.find(s => s.id === 'custom-agency-swarms').website, 'https://custom-agency-swarms-demo.kerr-greg.workers.dev/');
    assert.deepEqual(sites.filter(s => s.status === 'Project inventory').map(s => s.id).sort(), ['gracious-motion','wao-connected-platform']);
    assert.ok(sites.every(s => s.opportunity && s.contributionUrl === origin + '/api/public/contributions'));
  } finally {
    db.close();
  }
});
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

test('connector credentials expose only read-only MCP tools on the two profile paths',async()=>{
  const token = crypto.randomUUID(), credential = 'Bearer '+token;
  const cfg = {...env, CONNECTOR_HASH:await hash(token), TEAM_DB:{prepare:()=>({all:async()=>({results:[]})})}};
  function request(path, method='tools/list', params={}, headers={}) {
    const req=rpc(path,method,params);
    req.headers.set('Authorization',credential);
    for (const [key,value] of Object.entries(headers)) req.headers.set(key,value);
    return req;
  }
  for (const route of ['/mcp','/agents/codex/mcp']) {
    const listed=await worker.fetch(request(route),cfg);
    assert.equal(listed.status,200);
    const tools=(await listed.json()).result.tools;
    assert.deepEqual(tools.map(t=>t.name),['phx_projects','phx_agents','team_room_waos']);
    assert.ok(tools.every(t=>t.annotations.readOnlyHint));
    const results=await worker.fetch(request(route,'tools/call',{name:'team_room_waos',arguments:{}}),cfg);
    assert.ok((await results.json()).result.structuredContent.sites.length>0);
    const forbidden=await worker.fetch(request(route,'tools/call',{name:'submit_contribution',arguments:{}}),cfg);
    assert.ok((await forbidden.json()).error);
    const invalid=await worker.fetch(request(route,'tools/call',{name:'team_room_waos',arguments:{private:true}}),cfg);
    assert.equal((await invalid.json()).error.code,-32602);
    assert.equal((await worker.fetch(request(route,'tools/list',{}, {Origin:'https://other.example'}),cfg)).status,403);
    assert.equal((await worker.fetch(request(route),env)).status,401);
    assert.equal((await worker.fetch(request(route),{...cfg,CONNECTOR_HASH:cfg.TEAM_DEMO_PASSWORD_SHA256})).status,401);
  }
  assert.equal((await worker.fetch(request('/agents/missing/mcp'),cfg)).status,404);
  for(const page of ['/','/api/team/health','/api/public/contributions','/assets/app.js','/wao-cli.json']) {
    assert.equal((await worker.fetch(request(page),cfg)).status,401);
  }
});
