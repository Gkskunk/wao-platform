import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1, seedD1 } from './helpers/d1.mjs';

const read = name => readFileSync(new URL('../team/' + name, import.meta.url), 'utf8');
test('existing schema seeds independently into local SQLite with FTS5', async () => {
  const db = createD1();
  try {
    await seedD1(db);
    assert.ok((await db.prepare("SELECT COUNT(*) n FROM net_entities WHERE kind='agent'").first()).n >= 10);
    assert.ok(await db.prepare("SELECT name FROM sqlite_master WHERE name='workspace_chunks'").first());
  } finally { db.close(); }
});
test('security headers and manifest discovery are retained in source', () => {
  const worker = read('worker.mjs'), index = read('index.html');
  assert.match(worker, /frame-ancestors 'none'/);
  assert.match(worker, /nosniff/);
  assert.match(worker, /no-referrer/);
  assert.match(index, /rel="alternate"[^>]*href="\/wao-cli.json"/);
});
test('UI does not introduce unsafe HTML rendering', () => {
  for (const f of ['team.tsx','business.tsx','netview.tsx','arena.tsx','market.tsx']) assert.doesNotMatch(read(f), /dangerouslySetInnerHTML/);
});
