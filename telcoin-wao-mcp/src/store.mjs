// State store for the stub. Two backends with one interface:
//   memoryStore()          tests and throwaway runs
//   fileStore(path)        a JSON file shared by the MCP server and the human approval CLI
// transact(fn) runs fn on a fresh copy of state and saves it only if fn returns normally,
// so a thrown validation error never leaves half-written state (the same all-or-nothing
// rule team/ledger.mjs gets from composing statements into one db.batch()).

import { mkdir, readFile, rename, rmdir, writeFile, open } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DIGITAL_CASH, TREASURY_ID, TREASURY_SEED } from './config.mjs';
import { toMinor } from './amounts.mjs';

export function emptyState(now = Date.now()) {
  const seed = toMinor(TREASURY_SEED, DIGITAL_CASH.decimals).toString();
  return {
    version: 1,
    createdAt: new Date(now).toISOString(),
    asset: DIGITAL_CASH.symbol,
    accounts: { [TREASURY_ID]: { available: seed, locked: '0' } },
    ledger: [{ seq: 1, at: new Date(now).toISOString(), entity: TREASURY_ID, asset: DIGITAL_CASH.symbol, available: seed, locked: '0', reason: 'Simulated treasury grant (no value)', ref: null, source: 'grant' }],
    quotes: {},
    proposals: {},
    idempotency: {},
  };
}

const clone = value => structuredClone(value);

export function memoryStore(initial = emptyState()) {
  let state = clone(initial);
  let chain = Promise.resolve();
  return {
    kind: 'memory',
    async read() { return clone(state); },
    transact(fn) {
      const run = chain.then(async () => {
        const draft = clone(state);
        const result = await fn(draft);
        state = draft;
        return result;
      });
      chain = run.catch(() => {});
      return run;
    },
  };
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Cross-process lock: mkdir is atomic. A lock is never broken automatically, because breaking a
// live holder's lock would let two writers in; a leftover lock after a crash needs a human to remove it.
async function withLock(lockPath, fn) {
  for (let attempt = 0; ; attempt++) {
    try { await mkdir(lockPath); break; }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (attempt > 400) throw Object.assign(new Error(`State file is locked (${lockPath}). If no telcoin-wao-mcp or approve.mjs process is running, a crash left the lock behind: remove that directory and retry.`), { code: 'state_locked' });
      await sleep(25);
    }
  }
  try { return await fn(); }
  finally { await rmdir(lockPath).catch(() => {}); }
}

export function fileStore(path) {
  const lockPath = path + '.lock';
  async function load() {
    try { return JSON.parse(await readFile(path, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return emptyState(); throw error; }
  }
  async function save(state) {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const temp = `${path}.${randomUUID()}.tmp`;
    await writeFile(temp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
    const handle = await open(temp, 'r');
    try { await handle.sync(); } finally { await handle.close(); }
    await rename(temp, path);
  }
  return {
    kind: 'file',
    path,
    async read() { return load(); },
    async transact(fn) {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      return withLock(lockPath, async () => {
        const draft = await load();
        const result = await fn(draft);
        await save(draft);
        return result;
      });
    },
  };
}
