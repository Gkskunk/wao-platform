import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

/** Local-only D1-compatible adapter. Never connects to Cloudflare or production. */
export function createD1(path = ':memory:') {
  const sqlite = new DatabaseSync(path);
  let batchId = 0;
  const statement = (sql, values = []) => ({
    sql,
    values,
    bind(...bindings) { return statement(sql, bindings.map(x => x === undefined ? null : x)); },
    async all() {
      const results = sqlite.prepare(sql).all(...values);
      return { results, success: true, meta: { changes: 0 } };
    },
    async first(column) {
      const row = sqlite.prepare(sql).get(...values) ?? null;
      return column && row ? row[column] : row;
    },
    async run() {
      const info = sqlite.prepare(sql).run(...values);
      return { results: [], success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
    },
    async raw() { return sqlite.prepare(sql).all(...values).map(row => Object.values(row)); },
  });
  return {
    sqlite,
    prepare(sql) { return statement(sql); },
    async batch(statements) {
      const savepoint = 'batch_' + (++batchId);
      sqlite.exec('SAVEPOINT ' + savepoint);
      try {
        const results = [];
        for (const s of statements) {
          if (/^\s*(?:SELECT|WITH|PRAGMA)/i.test(s.sql) || /\bRETURNING\b/i.test(s.sql)) {
            const result = await s.all();
            result.meta.changes = Number(sqlite.prepare('SELECT changes() n').get().n);
            results.push(result);
          } else results.push(await s.run());
        }
        sqlite.exec('RELEASE ' + savepoint);
        return results;
      } catch (error) { sqlite.exec('ROLLBACK TO ' + savepoint); sqlite.exec('RELEASE ' + savepoint); throw error; }
    },
    async exec(sql) { sqlite.exec(sql); return { count: 1, duration: 0 }; },
    close() { sqlite.close(); },
  };
}

export async function seedD1(db, { demoSeed = true } = {}) {
  // ledger.sql (Phase 1 M1 migration) always applies. network-seed.sql is the demo data
  // set; pass { demoSeed: false } for a fresh-boot database with no synthetic records.
  const files = ['schema.sql', 'participation.sql', 'workspaces.sql', 'network.sql', 'ledger.sql', ...(demoSeed ? ['network-seed.sql'] : []), 'site-proposals.sql', 'intentions.sql', 'games.sql'];
  for (const file of files) {
    await db.exec(readFileSync(new URL('../../team/' + file, import.meta.url), 'utf8'));
  }
  // Test-only dates remain valid in future CI runs; never alter production seed files.
  await db.prepare("UPDATE net_proposals SET closes_at=strftime('%Y-%m-%d %H:%M:%S','now','+7 days') WHERE status='open'").run();
}
