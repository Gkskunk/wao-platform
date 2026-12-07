import { DatabaseSync } from 'node:sqlite';
import { SCHEMA, SEED } from '../team/sandbox-schema.mjs';
import { withSafety } from '../team/safety.mjs';
import { networkApi } from '../team/network.mjs';
import { workspaceApi, workspaceMcp } from '../team/workspaces.mjs';
import { publicParticipation } from '../team/participation.mjs';

export function memoryD1({ seed = true } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  const db = { writes: 0, sqlite, prepare(sql) {
    const make = args => ({
      sql, args,
      bind(...values) { return make(values); },
      async first(column) { const rows = this.execute(); return column ? rows[0]?.[column] ?? null : rows[0] ?? null; },
      async all() { return { results: this.execute(), success: true, meta: {} }; },
      async raw() { return this.execute().map(row => Object.values(row)); },
      async run() { this.execute(); return { success: true, meta: { changes: Number(sqlite.prepare('SELECT changes() AS n').get().n) } }; },
      execute() {
        if (!/^\s*SELECT\b/i.test(sql)) db.writes++;
        const stmt = sqlite.prepare(sql);
        if (stmt.columns().length) return stmt.all(...args).map(row => ({ ...row }));
        stmt.run(...args); return [];
      },
    });
    return make([]);
  }, async batch(items) {
    sqlite.exec('BEGIN');
    try { const rows = items.map(item => ({ results: item.execute(), success: true, meta: {} })); sqlite.exec('COMMIT'); return rows; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  }, close() { sqlite.close(); } };
  for (const sql of SCHEMA) sqlite.exec(sql);
  if (seed) for (const sql of SEED) sqlite.exec(sql);
  return db;
}
export function environment(db = memoryD1()) {
  return { TEAM_DB: db, aiCalls: 0, AI: { async run() {
    this.calls = (this.calls || 0) + 1;
    return { response: 'Concrete locally simulated deliverable. This is an assumption, not a measurement.\nCONFIDENCE: 0.85\nOPEN QUESTION: none\nMISSING DATA: none' };
  } } };
}
export async function dispatch(request, env, url = new URL(request.url)) {
  if (url.pathname.startsWith('/api/workspaces')) return workspaceApi(request, env, url);
  if (url.pathname.startsWith('/mcp/w/')) return workspaceMcp(request, env, url);
  if (url.pathname === '/mcp' || url.pathname.startsWith('/api/public')) return publicParticipation(request, env, url);
  return networkApi(request, env, url);
}
export function client(env, { namespace = 'test-run', owner = 'test-owner-secret-123456789', key, dispatchHandler = dispatch } = {}) {
  return async (path, { method = 'GET', body, headers = {}, auth = key } = {}) => {
    const url = new URL(path, 'https://wao.example');
    const requestHeaders = new Headers(headers);
    if (namespace) requestHeaders.set('X-WAO-Sandbox', namespace);
    if (owner) requestHeaders.set('X-WAO-Sandbox-Owner', owner);
    if (auth) requestHeaders.set('Authorization', 'Bearer ' + auth);
    if (body !== undefined) requestHeaders.set('Content-Type', 'application/json');
    const request = new Request(url, { method, headers: requestHeaders, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return withSafety(request, env, url, dispatchHandler);
  };
}
export async function createHuman(call, name = 'Test human') {
  const response = await call('/api/net/identity', { method: 'POST', body: { name } });
  if (response.status !== 201) throw new Error(await response.text());
  return response.json();
}
export function namespaceTables(db) {
  return db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'waos_%' ORDER BY name").all().map(r => r.name);
}
