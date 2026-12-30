// Phase 0 baseline capture. Reads a LOCAL JS worker only (default http://127.0.0.1:8811).
// Usage: node capture-baseline.mjs [baseUrl]
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const base = (process.argv[2] || 'http://127.0.0.1:8811').replace(/\/$/, '');
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw new Error('baseline capture is local-only');
const out = new URL('.', import.meta.url).pathname;
for (const d of ['discovery', 'mcp', 'public', 'd1', 'contracts']) mkdirSync(out + d, { recursive: true });
const origin = base;
const norm = s => s.split(origin).join('{{ORIGIN}}');
async function snap(method, path, { body, headers = {} } = {}) {
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  const h = {}; for (const [k, v] of [...r.headers].sort()) if (!['date', 'content-length', 'connection', 'keep-alive'].includes(k)) h[k] = norm(v);
  return { method, path, status: r.status, headers: h, body: norm(text) };
}
const rpc = (id, method, params) => ({ body: { jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }, headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' } });
const save = (file, obj) => writeFileSync(out + file, typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) + '\n');

const discovery = ['/llms.txt', '/llms-full.txt', '/openapi.json', '/wao-cli.json', '/api/net', '/AGENTS.md', '/robots.txt', '/sitemap.xml', '/manifest.json',
  '/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/.well-known/mcp.json', '/.well-known/agent.json'];
const disc = [];
for (const p of discovery) { const s = await snap('GET', p); disc.push(s); save('discovery/' + (p.replace(/^\//, '').replace(/[\/]/g, '__')) + '.snapshot.json', s); }

const mcp = {};
for (const ep of ['/mcp', '/mcp/net']) {
  const auth = ep === '/mcp/net' && process.env.NET_KEY ? { Authorization: 'Bearer ' + process.env.NET_KEY } : {};
  const withAuth = o => ({ ...o, headers: { ...o.headers, ...auth } });
  mcp[ep] = {
    unauthenticated_tools_list: await snap('POST', ep, rpc(0, 'tools/list')),
    get: await snap('GET', ep, { headers: auth }),
    initialize: await snap('POST', ep, withAuth(rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'phase0-baseline', version: '1' } }))),
    discover: await snap('POST', ep, withAuth(rpc(2, 'server/discover', {}))),
    tools_list: await snap('POST', ep, withAuth(rpc(3, 'tools/list'))),
    resources_list: await snap('POST', ep, withAuth(rpc(4, 'resources/list'))),
    prompts_list: await snap('POST', ep, withAuth(rpc(5, 'prompts/list'))),
  };
  save('mcp' + ep.replace(/\//g, '_') + '.snapshot.json', mcp[ep]);
}
// Workspace MCP: a throwaway local workspace was created on the local D1; its connect token is read
// from the local sqlite file by the shell wrapper and passed in WS_MCP_PATH. The token is never written.
if (process.env.WS_MCP_PATH) {
  const ep = process.env.WS_MCP_PATH;
  const w = {
    initialize: await snap('POST', ep, rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'phase0-baseline', version: '1' } })),
    tools_list: await snap('POST', ep, rpc(3, 'tools/list')),
  };
  const red = JSON.parse(JSON.stringify(w).split(ep).join('/mcp/w/{id}/{connectToken}'));
  save('mcp_workspace.snapshot.json', red);
  mcp['/mcp/w/{id}/{connectToken}'] = red;
}
const names = o => { try { return JSON.parse(o.tools_list.body).result.tools.map(t => t.name); } catch { return null; } };
const toolLists = Object.fromEntries(Object.entries(mcp).map(([k, v]) => [k, names(v)]));
save('mcp/tool-lists.json', toolLists);

const pub = [];
for (const p of ['/api/public/waos', '/api/public/waos/wao-platform', '/api/public/waos/evervolve-wao', '/api/public/waos/no-such-site', '/api/public/reputation/h_maya', '/api/public/reputation/a_gamemaster', '/api/public/reputation/h_nobody', '/api/public/contributions/00000000-0000-4000-8000-000000000000', '/api/public/contributions/not-a-uuid', '/api/public/me', '/api/public/reviews', '/api/public']) pub.push(await snap('GET', p));
save('public/public-reads.snapshot.json', pub);
console.log(JSON.stringify({ discovery: disc.map(d => [d.path, d.status]), tools: Object.fromEntries(Object.entries(toolLists).map(([k, v]) => [k, v && v.length])), pub: pub.map(p => [p.path, p.status]) }, null, 1));
