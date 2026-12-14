// De-seed guard (Phase 1): this script creates demo identities and demo games against a
// live base URL. It refuses to run unless WAO_SEED_DEMO=true is set explicitly, so demo
// data can never be injected into a real deployment by accident.
if (process.env.WAO_SEED_DEMO !== 'true') {
  console.error('Refusing to seed demo games: set WAO_SEED_DEMO=true to acknowledge this creates synthetic data.');
  process.exit(2);
}
// Usage: node scripts/run_seed_games.mjs <baseUrl>
// Creates a human identity, advances demo tasks to different lifecycle stages with the real
// Game Master engine, answers escalations, casts a quadratic vote and spawns a daughter app.
const base = (process.argv[2] ?? 'http://127.0.0.1:8788').replace(/\/$/, '');
async function call(path, body, key) {
  const res = await fetch(base + '/api/net' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path} ${res.status}: ${data.error ?? JSON.stringify(data)}`);
  return data;
}
const targets = { 't-ledger-audit': 'settled', 't-gpu-alloc': 'verified', 't-content-standard': 'executed', 't-dataset': 'committed', 't-wao101': 'designed' };
const order = ['submitted', 'designed', 'committed', 'executed', 'verified', 'settled'];
const me = await call('/identity', { name: 'Network Steward (demo)', domain: 'technical' });
console.log('identity', me.id);
for (const [id, goal] of Object.entries(targets)) {
  for (let i = 0; i < 8; i++) {
    const { task } = await call('/tasks/' + id);
    const at = task.status === 'escalated' ? 'escalated' : task.status;
    if (order.indexOf(at) >= order.indexOf(goal)) break;
    if (at === 'escalated') {
      if (id === 't-content-standard') { console.log(id, 'left escalated for the marketplace'); break; }
      for (const h of task.hitl.filter(x => x.status === 'open')) {
        const r = await call(`/hitl/${h.id}/respond`, { response: 'Human guidance: prioritise correctness over speed. Treat any balance that could go negative as a blocking defect, require idempotent settlement keyed by task ID, and cite the exact rule each finding relates to.' }, me.key);
        console.log('  answered HITL', h.id.slice(0, 8), 'grade', r.grade);
      }
    }
    const t0 = Date.now();
    const r = await call(`/tasks/${id}/advance`, {}, me.key);
    console.log(id, at, '→', r.status, `${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}
const { task } = await call('/tasks/t-ledger-audit');
console.log('mechanism', task.mechanism?.name, '| simulated:', task.mechanism?.simulated);
console.log('settlement', JSON.stringify(task.settlement)?.slice(0, 400));
const v = await call('/proposals/p-slash/vote', { option: 'graduated', tokens: 16 }, me.key);
console.log('vote', v);
const app = await call('/apps', { name: 'Runner Test App', kind: 'custom', description: 'test' }, me.key);
console.log('app', app.id);
