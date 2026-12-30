// Deliberately broken stand-in: proxies a target and mutates selected responses,
// to prove the parity harness catches regressions. Local only.
//   node broken-proxy.mjs <listenPort> <upstreamBase>
import http from 'node:http';
const [port, upstream] = [Number(process.argv[2] || 8812), process.argv[3] || 'http://127.0.0.1:8811'];
const BREAK = process.env.BREAK !== '0'; // BREAK=0 makes it a faithful proxy (control)
http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const h = { ...req.headers }; delete h.host; delete h['accept-encoding'];
  const r = await fetch(upstream + req.url, { method: req.method, headers: h, body, redirect: 'manual' });
  let text = Buffer.from(Buffer.from(await r.arrayBuffer()).toString().split(new URL(upstream).origin).join('http://127.0.0.1:' + port));
  const out = {}; r.headers.forEach((v, k) => { if (!['content-length', 'content-encoding', 'transfer-encoding'].includes(k)) out[k] = v; });
  const path = req.url.split('?')[0];
  // Break 1: change one word in /llms.txt
  if (BREAK && path === '/llms.txt' && req.method === 'GET') text = Buffer.from(text.toString().replace('human-guided', 'autonomous'));
  // Break 2: drop a security header on /openapi.json
  if (BREAK && path === '/openapi.json') delete out['x-content-type-options'];
  // Break 3: change a reputation value in /api/public/reputation/h_maya
  if (BREAK && path === '/api/public/reputation/h_maya') text = Buffer.from(text.toString().replace(/"reputation":\s*288/, '"reputation":289'));
  // Break 4: reorder / drop nothing but change MCP tools order in tools/list; break 5: wrong status on missing site
  if (BREAK && path === '/mcp' && body && body.toString().includes('"tools/list"')) {
    const j = JSON.parse(text.toString()); if (j.result?.tools) j.result.tools.reverse(); text = Buffer.from(JSON.stringify(j));
  }
  let status = r.status;
  if (BREAK && path === '/api/public/waos/no-such-site') status = 200;
  // Break 6: change Allow header on POST /llms.txt
  if (BREAK && path === '/llms.txt' && req.method === 'POST') out['allow'] = 'GET';
  res.writeHead(status, out); res.end(req.method === 'HEAD' ? undefined : text);
}).listen(port, '127.0.0.1', () => console.log('broken proxy on ' + port));
