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
  const disc = readFileSync(new URL('../../../discovery.mjs', base), 'utf8');
  assert.match(disc, /\/media\/agent-videos\//);
  assert.match(page, /No covert instructions/);
  assert.match(page, /checker ≠ contributor/);
  assert.match(index.code_disclosure, /No obligation/);
  for (const e of index.entries) {
    if (e.embed) assert.equal(e.publish_status, 'published');
    if (e.lyrics_url) assert.ok(readFileSync(new URL(e.lyrics_url.replace('/media/agent-videos/', ''), base), 'utf8').length > 100);
  }
});
