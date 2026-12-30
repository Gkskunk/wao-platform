// In-memory Workers KV stand-in with the subset the OAuth provider uses.
export function createKV() {
  const store = new Map();
  const live = key => { const e = store.get(key); if (!e) return null; if (e.exp && e.exp <= Date.now()) { store.delete(key); return null; } return e; };
  return {
    store,
    async get(key, opts) { const e = live(key); if (!e) return null; const type = typeof opts === 'string' ? opts : opts?.type; return type === 'json' ? JSON.parse(e.value) : e.value; },
    async put(key, value, opts = {}) { store.set(key, { value: typeof value === 'string' ? value : String(value), exp: opts.expirationTtl ? Date.now() + opts.expirationTtl * 1000 : opts.expiration ? opts.expiration * 1000 : 0 }); },
    async delete(key) { store.delete(key); },
    async list({ prefix = '', limit = 1000, cursor } = {}) {
      const names = [...store.keys()].filter(k => k.startsWith(prefix) && live(k)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = names.slice(start, start + limit);
      const done = start + limit >= names.length;
      return { keys: page.map(name => ({ name })), list_complete: done, ...(done ? {} : { cursor: String(start + limit) }) };
    },
  };
}
