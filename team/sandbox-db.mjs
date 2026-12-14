import { SCHEMA, SEED, OBJECTS, TABLES, SAFETY_SCHEMA } from './sandbox-schema.mjs';

const names = new Set(OBJECTS.map(o => o.name));
const statements = new WeakMap();
export const SANDBOX_TTL = 24 * 60 * 60 * 1000;
export const LEASE_TTL = 10 * 60 * 1000;
export function safetyFailure(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

// Token-based rewriting preserves string literals (including user text in seed SQL),
// while also rewriting FTS MATCH/bm25 arguments, indexes, triggers and foreign keys.
export function namespaceSql(sql, prefix) {
  if (!/^waos_[a-f0-9]{24}_$/.test(prefix)) throw safetyFailure(400, 'invalid_sandbox', 'Invalid namespace prefix.');
  if (/\b(?:ATTACH|DETACH|PRAGMA)\b/i.test(sql)) throw safetyFailure(403, 'sandbox_sql_blocked', 'Unsafe database operation.');
  const structural = sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'/g, ' ');
  const ctes = new Set([...structural.matchAll(/(?:\bWITH|,)\s*([a-zA-Z_]\w*)\s+AS\s*\(/gi)].map(m => m[1].toLowerCase()));
  for (const match of structural.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE|TABLE)\s+(?:IF\s+NOT\s+EXISTS\s+)?["`\[]?([a-zA-Z_]\w*)/gi)) {
    const name = match[1].toLowerCase();
    if (['of', 'set'].includes(name) || ctes.has(name)) continue;
    if (!TABLES.includes(name)) throw safetyFailure(403, 'sandbox_sql_blocked', 'A table outside this sandbox schema was requested.');
  }
  return sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`|\[[^\]]*\]|\b[a-zA-Z_][a-zA-Z0-9_]*\b/g, part => {
    if (part.startsWith("'") || part.startsWith('--') || part.startsWith('/*')) return part;
    const quoted = /^["`\[]/.test(part);
    const word = quoted ? part.slice(1, -1) : part;
    if (names.has(word.toLowerCase())) return quoted ? part[0] + prefix + word + part.at(-1) : prefix + word;
    if (/^(?:wao_|waos_|sqlite_)/i.test(word)) throw safetyFailure(403, 'sandbox_sql_blocked', 'Raw safety or database metadata is not available in a sandbox.');
    return part;
  });
}

export function sandboxDatabase(db, prefix, readOnly = false) {
  const wrap = stmt => {
    const item = {
      bind(...args) { return wrap(stmt.bind(...args)); },
      first(...args) { return stmt.first(...args); },
      all(...args) { return stmt.all(...args); },
      raw(...args) { return stmt.raw(...args); },
      run(...args) { return stmt.run(...args); },
    };
    statements.set(item, { db, prefix, stmt });
    return item;
  };
  return {
    prepare(sql) {
      if (readOnly && !/^\s*SELECT\b/i.test(sql)) throw safetyFailure(403, 'dry_run_write_blocked', 'Dry runs do not write.');
      return wrap(db.prepare(namespaceSql(sql, prefix)));
    },
    batch(items) {
      return db.batch(items.map(item => {
        const row = statements.get(item);
        if (!row || row.db !== db || row.prefix !== prefix) throw safetyFailure(403, 'sandbox_sql_blocked', 'Cross-namespace database statement blocked.');
        return row.stmt;
      }));
    },
    async exec() { throw safetyFailure(403, 'sandbox_sql_blocked', 'Use prepared namespace statements.'); },
  };
}
export async function initializeSafety(db) {
  await db.batch(SAFETY_SCHEMA.map(sql => db.prepare(sql)));
}

export async function purgeRun(db, run, lease) {
  if (!/^waos_[a-f0-9]{24}_$/.test(run.prefix)) throw safetyFailure(500, 'invalid_sandbox', 'Sandbox metadata is invalid.');
  // The caller owns an exclusive lease before entering. No production table names
  // are accepted; FTS shadow tables disappear when their parent is dropped.
  await db.batch([
    ...[...TABLES].reverse().map(name => db.prepare(`DROP TABLE IF EXISTS ${run.prefix}${name}`)),
    db.prepare('DELETE FROM wao_approvals WHERE namespace=?').bind(run.namespace),
    db.prepare('DELETE FROM wao_idempotency WHERE substr(scope,1,?)=?').bind(run.namespace.length + 1, run.namespace + ':'),
    db.prepare('DELETE FROM wao_sandbox_runs WHERE namespace=? AND lease=?').bind(run.namespace, lease),
  ]);
}
export async function purgeExpired(db, now) {
  const { results } = await db.prepare('SELECT * FROM wao_sandbox_runs WHERE expires_at<=? AND lease_until<=? LIMIT 8').bind(now, now).all();
  for (const run of results) {
    const lease = crypto.randomUUID();
    const claimed = await db.prepare('UPDATE wao_sandbox_runs SET lease=?,lease_until=? WHERE namespace=? AND lease_until<=? RETURNING namespace')
      .bind(lease, now + LEASE_TTL, run.namespace, now).first();
    if (claimed) await purgeRun(db, run, lease);
  }
  await db.batch([
    db.prepare('DELETE FROM wao_idempotency WHERE expires_at<=?').bind(now),
    db.prepare('DELETE FROM wao_approvals WHERE expires_at<=?').bind(now),
    db.prepare('DELETE FROM wao_safety_rate WHERE window<?').bind(Math.floor(now / 60_000) - 2),
  ]);
}
export async function sandboxMember(db, run, keyHash, connection) {
  if (!run.initialized) return false;
  const scoped = sandboxDatabase(db, run.prefix, true);
  if (keyHash) {
    for (const table of ['net_entities', 'net_apps', 'workspaces']) {
      if (await scoped.prepare(`SELECT id FROM ${table} WHERE key_hash=?`).bind(keyHash).first()) return true;
    }
  }
  if (connection) return !!(await scoped.prepare('SELECT id FROM workspaces WHERE id=? AND connect_token=?').bind(connection.id, connection.token).first());
  return false;
}
export async function scopeSandbox(db, namespace, ownerHash, prefix, now, membership = {}, { seedDemo = true } = {}) {
  await db.prepare(`INSERT OR IGNORE INTO wao_sandbox_runs(namespace,prefix,owner_hash,expires_at)
    SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM wao_sandbox_runs)<32
    AND (SELECT COUNT(*) FROM wao_sandbox_runs WHERE owner_hash=?)<8`)
    .bind(namespace, prefix, ownerHash, now + SANDBOX_TTL, ownerHash).run();
  let run = await db.prepare('SELECT * FROM wao_sandbox_runs WHERE namespace=?').bind(namespace).first();
  if (!run) throw safetyFailure(429, 'sandbox_limit', 'Sandbox limit reached (8 per owner, 32 total). Retry after expiry or clean up your run.');
  if (run.owner_hash !== ownerHash && !await sandboxMember(db, run, membership.keyHash, membership.connection)) throw safetyFailure(403, 'sandbox_owner_mismatch', 'This sandbox belongs to another caller. Keep X-WAO-Sandbox-Owner stable across auth changes, or use a key created inside this run.');
  if (run.expires_at <= now) throw safetyFailure(409, 'sandbox_expiring', 'This run is expiring. Retry once its active request finishes.');
  const lease = crypto.randomUUID();
  let claimed;
  const deadline = Date.now() + 3000;
  do {
    const at = Date.now();
    claimed = await db.prepare('UPDATE wao_sandbox_runs SET lease=?,lease_until=? WHERE namespace=? AND lease_until<=? RETURNING namespace')
      .bind(lease, at + LEASE_TTL, namespace, at).first();
    if (claimed) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  if (!claimed) throw safetyFailure(409, 'sandbox_busy', 'Another request is using this sandbox. Retry with the same idempotency key.');
  // A request ahead of us may have initialized the run while we were queued.
  // Re-read under our lease before deciding to apply non-repeatable seed updates.
  run = await db.prepare('SELECT * FROM wao_sandbox_runs WHERE namespace=? AND lease=?').bind(namespace, lease).first();
  if (!run) throw safetyFailure(409, 'sandbox_busy', 'Sandbox changed while waiting. Retry.');
  const release = async () => db.prepare('UPDATE wao_sandbox_runs SET lease=NULL,lease_until=0 WHERE namespace=? AND lease=?').bind(namespace, lease).run();
  try {
    if (!run.initialized) {
      // A single atomic D1 batch: interrupted initialization cannot double-apply demo ledger updates.
      await db.batch([
        ...SCHEMA.concat(seedDemo ? SEED : []).map(sql => db.prepare(namespaceSql(sql, prefix))),
        db.prepare('UPDATE wao_sandbox_runs SET initialized=1 WHERE namespace=? AND lease=?').bind(namespace, lease),
      ]);
    }
    return { db: sandboxDatabase(db, prefix), run, lease, release };
  } catch (error) { await release(); throw error; }
}
