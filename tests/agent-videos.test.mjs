import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const base = new URL('../team/public/media/agent-videos/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', base), 'utf8'));
const page = readFileSync(new URL('index.html', base), 'utf8');
test('agent video catalog is public-safe', () => {
  assert.ok(index.entries.length >= 9);
  const blob = JSON.stringify(index) + page + readdirSync(new URL('lyrics/', base)).map(f => readFileSync(new URL('lyrics/' + f, base), 'utf8')).join('');
  for (const banned of ['gracious', 'pathways', 'posetano']) assert.ok(!blob.toLowerCase().includes(banned), banned);
  const caps = readdirSync(new URL('captions/', base));
  assert.equal(caps.length, 6);
  const capBlob = caps.map(f => readFileSync(new URL('captions/' + f, base), 'utf8')).join('');
  assert.ok(!/private draft|claim guardrails/i.test(capBlob + blob));
  assert.match(blob, /nothing cleared or agreed with Telcoin/i);
  assert.match(blob, /proposed, unclaimed, unaffiliated/i);
  assert.match(blob, /APPROVED_UNSIGNED/);
  const llms = readFileSync(new URL('llms.txt', base), 'utf8');
  assert.match(llms, /media\/agent-videos/);
  assert.match(page, /No covert instructions/);
  assert.match(page, /checker ≠ contributor/);
  assert.match(index.code_disclosure, /No obligation/);
  for (const e of index.entries) {
    if (e.embed) assert.equal(e.publish_status, 'published');
    if (e.lyrics_url) assert.ok(readFileSync(new URL(e.lyrics_url.replace('/media/agent-videos/', ''), base), 'utf8').length > 100);
  }
});
test('worker serves agent-videos static HTML, hash-route guard intact', async () => {
  const { default: worker } = await import('../team/worker.mjs');
  // Mock Pages ASSETS canonicalization: index.html and bare dir 308 to the
  // trailing-slash URL, which serves the directory index with 200.
  const env = { ASSETS: { fetch: async req => {
    const p = new URL(req.url).pathname;
    if (p === '/media/agent-videos/' ) return new Response(page, { headers: { 'Content-Type': 'text/html' } });
    if (p === '/media/agent-videos' || p === '/media/agent-videos/index.html')
      return new Response(null, { status: 308, headers: { Location: '/media/agent-videos/' } });
    return new Response('<!doctype html>SPA', { headers: { 'Content-Type': 'text/html' } });
  } } };
  for (const p of ['/media/agent-videos', '/media/agent-videos/', '/media/agent-videos/index.html']) {
    // Follow redirects like a browser; must terminate, not loop.
    let url = 'https://wao.example' + p, r;
    for (let hop = 0; hop < 5; hop++) {
      r = await worker.fetch(new Request(url), env, {});
      if (r.status !== 308) break;
      url = new URL(r.headers.get('Location'), url).href;
    }
    assert.equal(r.status, 200, p); assert.match(await r.text(), /WAO Agent Music Videos/);
  }
  const unknown = await worker.fetch(new Request('https://wao.example/nope'), env, {});
  assert.equal(unknown.status, 404);
});
