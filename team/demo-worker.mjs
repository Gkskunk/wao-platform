import teamRoom from './worker.mjs';
import { bodyOf, hash, json, Problem } from './http.mjs';
import { directory } from './participation.mjs';

const phxOrigin = 'https://wao-demo.kerr-greg.workers.dev';
const metadataNames = ['phx_projects', 'phx_agents'];
const inventoryTools = metadataNames.map(name => ({
  name,
  description: name === 'phx_projects' ? 'Read this demonstration’s project registration.' : 'List registered PHX agent identities.',
  inputSchema: {type: 'object', properties: {}, additionalProperties: false},
  annotations: {readOnlyHint: true},
}));
const directoryTool = {
  name:'team_room_waos', description:'Read the published WAO team-room directory.',
  inputSchema:{type:'object',properties:{},additionalProperties:false}, annotations:{readOnlyHint:true},
};

function protectedResponse(response) {
  const outgoing = new Response(response.body, response);
  outgoing.headers.set('Cache-Control', 'private, no-store');
  outgoing.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet, noimageindex');
  outgoing.headers.set('Referrer-Policy', 'no-referrer');
  outgoing.headers.set('X-Content-Type-Options', 'nosniff');
  outgoing.headers.set('X-Frame-Options', 'DENY');
  return outgoing;
}

async function matchesDigest(value, expected) {
  if (!value || !/^[a-f0-9]{64}$/.test(expected ?? '')) return false;
  const actual = await hash(value);
  let different = 0;
  for (let i = 0; i < expected.length; i++) different |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return different === 0;
}

async function authenticated(request, env) {
  const header = request.headers.get('Authorization') ?? '';
  if (!header.startsWith('Basic ') || header.length > 512) return false;
  let pair;
  try { pair = atob(header.slice(6)); } catch { return false; }
  if (!pair.startsWith('demo:')) return false;
  return matchesDigest(pair.slice(5), env.TEAM_DEMO_PASSWORD_SHA256);
}

// Only the two existing, argument-free inventory tools may reach the central PHX service.
async function metadata(request, env, name, args) {
  if (!metadataNames.includes(name) || !args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length) {
    throw new Problem(400, 'Choose an inventory tool with an empty arguments object.');
  }
  const result = await env.PHX.fetch(new Request(phxOrigin + '/mcp', {
    method: 'POST', redirect: 'manual',
    headers: {'Content-Type':'application/json', 'Accept':'application/json, text/event-stream',
              'Authorization': request.headers.get('Authorization')},
    body: JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name, arguments:{}}}),
  }));
  if (!result.ok) throw new Problem(503, 'PHX inventory is temporarily unavailable.');
  const reply = await result.json();
  if (!reply.result || reply.result.isError) throw new Problem(503, 'PHX inventory lookup failed.');
  const data = JSON.parse(reply.result.content[0].text);
  if (name === 'phx_projects') data.rows = data.rows.filter(project => project.slug === 'wao-platform');
  return data;
}

async function profile(request, env, url, connector) {
  if (url.pathname !== '/mcp') {
    const list = await metadata(request, env, 'phx_agents', {});
    if (!list.rows.some(row => row.name === url.pathname.split('/')[2])) return new Response(null,{status:404});
  }
  if (request.method !== 'POST') return new Response(null,{status:405, headers:{Allow:'POST'}});
  const rpc = await bodyOf(request,url);
  const reply = value => json({jsonrpc:'2.0',id:rpc.id ?? null, ...value});
  if (rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return reply({error:{code:-32600,message:'Invalid request.'}});
  if (rpc.id === undefined && rpc.method.startsWith('notifications/')) return new Response(null,{status:202});
  if (rpc.id === undefined) return reply({error:{code:-32600,message:'Request ID required.'}});
  if (rpc.method === 'initialize') return reply({result:{
    protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(rpc.params?.protocolVersion)
      ? rpc.params.protocolVersion : '2025-06-18', capabilities:{tools:{}}, serverInfo:{name:'phx-demo',version:'1.0.0'}}});
  if (rpc.method === 'ping') return reply({result:{}});
  if (rpc.method === 'tools/list') return reply({result:{tools:connector ? [...inventoryTools,directoryTool] : inventoryTools}});
  if (connector && rpc.method === 'tools/call' && rpc.params?.name === directoryTool.name) {
    const args = rpc.params.arguments ?? {};
    if (typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length)
      return reply({error:{code:-32602,message:'This tool takes an empty arguments object.'}});
    const data = {sites:await directory(env.TEAM_DB, url.origin)};
    return reply({result:{content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data}});
  }
  if (rpc.method === 'tools/call' && metadataNames.includes(rpc.params?.name)) {
    const data = await metadata(request,env,rpc.params.name,rpc.params.arguments ?? {});
    return reply({result:{content:[{type:'text',text:JSON.stringify(data)}], structuredContent:data}});
  }
  return reply({error:{code:-32601,message:'Unknown profile method or tool.'}});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/robots.txt') return protectedResponse(new Response('User-agent: *\nDisallow: /\n',
      {headers:{'Content-Type':'text/plain; charset=utf-8'}}));
    const namedProfile = /^\/agents\/[a-z0-9-]+\/mcp$/.test(url.pathname);
    const header = request.headers.get('Authorization') || '';
    const connector = (url.pathname === '/mcp' || namedProfile) && header.startsWith('Bearer ');
    const allowed = connector
      ? header.length <= 1024 && env.CONNECTOR_HASH !== env.TEAM_DEMO_PASSWORD_SHA256 && await matchesDigest(header.slice(7), env.CONNECTOR_HASH)
      : await authenticated(request,env);
    if (!allowed) return protectedResponse(new Response('Authentication required',
      {status:401,headers:{'WWW-Authenticate':connector ? 'Bearer realm="PHX demo"' : 'Basic realm="WAO demonstration", charset="UTF-8"'}}));
    try {
      if (namedProfile || connector) return protectedResponse(await profile(request,env,url,connector));
      const extra = {tools:inventoryTools, call:(name,args)=>metadata(request,env,name,args)};
      return protectedResponse(await teamRoom.fetch(request, {...env, TEAM_HTTP_AUTH:'basic', TEAM_EXTRA_MCP:extra}));
    } catch (err) {
      return protectedResponse(json({error:err instanceof Problem ? err.message : 'Team operation unavailable.'},
        err instanceof Problem ? err.status : 503));
    }
  },
};
