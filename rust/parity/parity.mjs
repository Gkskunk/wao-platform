#!/usr/bin/env node
// WAO Rust rebuild, Phase 0 parity harness.
// Checks a target base URL against golden snapshots recorded from the frozen JS baseline (9f6a55b).
//
//   node parity.mjs record --base http://127.0.0.1:8811 [--goldens goldens.json]
//   node parity.mjs check  --base http://127.0.0.1:8811 [--only id1,id2 | --prefix mcp.] [--report out.json]
//
// Exit code 0 = every selected case matches; 1 = at least one difference; 2 = usage/connection error.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const here = new URL('.', import.meta.url).pathname;
const args = process.argv.slice(2);
const mode = args[0];
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const base = (opt('--base', '') || '').replace(/\/$/, '');
const goldensPath = opt('--goldens', here + 'goldens.json');
const casesPath = opt('--cases', here + 'cases.json');
if (!['record', 'check'].includes(mode) || !base) {
  console.error('usage: node parity.mjs record|check --base URL [--only ids] [--prefix p] [--report file] [--goldens file]');
  process.exit(2);
}
const origin = new URL(base).origin;

// ---- Normalization. Every rule is listed here so a checker can review it. ----
export const NORMALIZATION_RULES = [
  'N1 origin: every occurrence of the target origin (scheme://host[:port]) in bodies and headers becomes {{ORIGIN}}',
  'N2 transport headers ignored: date, content-length, connection, keep-alive, transfer-encoding, content-encoding (compression negotiated per client), cf-*, server, alt-svc, nel, report-to, vary (except compared when present in golden? no: ignored)',
  'N3 rate-limit counters: RateLimit-Remaining and RateLimit-Reset depend on earlier requests and the clock; values replaced by {{VOLATILE}} (presence is still compared)',
  'N4 JSON body key "generatedAt"/"generated_at"/"serverTime"/"now" (none on the Phase 1 surface today) replaced by {{TIMESTAMP}}',
  'N5 header names compared case-insensitively; header order ignored',
  'N6 JSON bodies compared structurally (parsed, key order ignored); non-JSON bodies compared byte-for-byte after N1',
  'N7 HEAD bodies compared as empty',
];
const IGNORED_HEADERS = new Set(['date', 'content-length', 'connection', 'keep-alive', 'transfer-encoding', 'content-encoding', 'server', 'alt-svc', 'nel', 'report-to', 'vary']);
const VOLATILE_HEADERS = new Set(['ratelimit-remaining', 'ratelimit-reset']);
const VOLATILE_JSON_KEYS = new Set(['generatedAt', 'generated_at', 'serverTime', 'now']);

const normText = s => s.split(origin).join('{{ORIGIN}}');
function normJson(v) {
  if (Array.isArray(v)) return v.map(normJson);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, VOLATILE_JSON_KEYS.has(k) ? '{{TIMESTAMP}}' : normJson(v[k])]));
  if (typeof v === 'string') return normText(v);
  return v;
}
function normHeaders(h) {
  const out = {};
  for (const [k, v] of h) {
    const key = k.toLowerCase();
    if (IGNORED_HEADERS.has(key) || key.startsWith('cf-')) continue;
    out[key] = VOLATILE_HEADERS.has(key) ? '{{VOLATILE}}' : normText(v);
  }
  return Object.fromEntries(Object.entries(out).sort());
}

async function runCase(c) {
  const headers = { ...(c.headers || {}) };
  let body;
  if (c.rpc !== undefined) { headers['Content-Type'] ??= 'application/json'; headers['Accept'] ??= 'application/json, text/event-stream'; body = JSON.stringify(c.rpc); }
  else if (c.raw !== undefined) { if (!c.noContentType) headers['Content-Type'] ??= 'application/json'; body = c.raw; }
  // The safety layer allows 60 unauthenticated writes per minute per client. Repeated harness runs can hit
  // that limit; a 429 is a harness-environment condition, not a parity result, so wait for Retry-After and retry.
  let r;
  for (let attempt = 0; attempt < 4; attempt++) {
    r = await fetch(base + c.path, { method: c.method, headers, body, redirect: 'manual' });
    if (r.status !== 429) break;
    const wait = Math.min(65, Number(r.headers.get('retry-after')) || 60) + 1;
    console.error(`  ${c.id}: 429 rate limited, waiting ${wait}s before retry`);
    await new Promise(ok => setTimeout(ok, wait * 1000));
  }
  const text = c.method === 'HEAD' ? '' : await r.text();
  let parsed, isJson = false;
  const ct = r.headers.get('content-type') || '';
  if (text && /json/.test(ct)) { try { parsed = normJson(JSON.parse(text)); isJson = true; } catch { isJson = false; } }
  return { id: c.id, method: c.method, path: c.path, status: r.status, headers: normHeaders(r.headers), bodyType: isJson ? 'json' : 'text', body: isJson ? parsed : normText(text) };
}

function diff(expected, actual, path = '') {
  const out = [];
  if (typeof expected !== typeof actual || Array.isArray(expected) !== Array.isArray(actual) || expected === null || actual === null) {
    if (JSON.stringify(expected) !== JSON.stringify(actual)) out.push({ path, expected, actual });
    return out;
  }
  if (typeof expected === 'object') {
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    for (const k of keys) {
      if (!(k in expected)) out.push({ path: path + '/' + k, expected: '<absent>', actual: actual[k] });
      else if (!(k in actual)) out.push({ path: path + '/' + k, expected: expected[k], actual: '<absent>' });
      else out.push(...diff(expected[k], actual[k], path + '/' + k));
    }
    return out;
  }
  if (expected !== actual) out.push({ path, expected, actual });
  return out;
}
const short = v => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s && s.length > 160 ? s.slice(0, 160) + `... (${s.length} chars)` : s; };

const all = JSON.parse(readFileSync(casesPath, 'utf8')).cases;
const only = opt('--only'); const prefix = opt('--prefix');
let cases = all;
if (only) { const set = new Set(only.split(',')); cases = cases.filter(c => set.has(c.id)); }
if (prefix) cases = cases.filter(c => prefix.split(',').some(p => c.id.startsWith(p)));

const results = [];
for (const c of cases) {
  try { results.push(await runCase(c)); }
  catch (e) { console.error(`request failed for ${c.id}: ${e.message}`); process.exit(2); }
}

if (mode === 'record') {
  writeFileSync(goldensPath, JSON.stringify({ recordedFrom: '{{ORIGIN}} (normalized)', normalization: NORMALIZATION_RULES, cases: results }, null, 2) + '\n');
  console.log(`recorded ${results.length} golden responses to ${goldensPath}`);
  process.exit(0);
}

const goldenBytes = existsSync(goldensPath) ? readFileSync(goldensPath) : gunzipSync(readFileSync(goldensPath + '.gz'));
const goldens = new Map(JSON.parse(goldenBytes.toString('utf8')).cases.map(g => [g.id, g]));
let pass = 0, fail = 0; const report = [];
for (const r of results) {
  const g = goldens.get(r.id);
  if (!g) { fail++; report.push({ id: r.id, ok: false, diffs: [{ path: '', expected: '<no golden>', actual: '' }] }); console.log(`FAIL ${r.id}: no golden`); continue; }
  const d = diff({ status: g.status, headers: g.headers, bodyType: g.bodyType, body: g.body }, { status: r.status, headers: r.headers, bodyType: r.bodyType, body: r.body });
  if (d.length === 0) { pass++; report.push({ id: r.id, ok: true }); console.log(`PASS ${r.id} (${r.method} ${r.path} -> ${r.status})`); }
  else {
    fail++; report.push({ id: r.id, ok: false, diffs: d });
    console.log(`FAIL ${r.id} (${r.method} ${r.path}): ${d.length} difference(s)`);
    for (const x of d.slice(0, 8)) console.log(`     ${x.path}: expected ${short(x.expected)} | actual ${short(x.actual)}`);
  }
}
console.log(`\n${pass}/${pass + fail} cases match the frozen baseline at ${origin}`);
const rp = opt('--report');
if (rp) writeFileSync(rp, JSON.stringify({ base: origin, pass, fail, total: pass + fail, normalization: NORMALIZATION_RULES, results: report }, null, 2) + '\n');
process.exit(fail ? 1 : 0);
