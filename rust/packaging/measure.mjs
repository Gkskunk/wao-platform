// Latency measurement: N sequential requests per route, reports median and p95 in ms.
const [base, n = '200'] = process.argv.slice(2);
const N = Number(n);
const routes = [
  ['GET /llms.txt', 'GET', '/llms.txt'],
  ['GET /api/public/reputation/h_maya', 'GET', '/api/public/reputation/h_maya'],
  ['POST /mcp tools/list', 'POST', '/mcp', { jsonrpc: '2.0', id: 3, method: 'tools/list' }],
  ['GET /manifest.json (JS)', 'GET', '/manifest.json'],
];
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
for (const [label, method, path, body] of routes) {
  const ts = []; let status;
  for (let i = 0; i < N; i++) {
    const t = performance.now();
    const r = await fetch(base + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    await r.arrayBuffer();
    ts.push(performance.now() - t); status = r.status;
  }
  console.log(`${base} ${label} status=${status} n=${N} median=${pct(ts, 0.5).toFixed(2)}ms p95=${pct(ts, 0.95).toFixed(2)}ms min=${Math.min(...ts).toFixed(2)}ms`);
}
