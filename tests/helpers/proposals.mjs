// Test-only: give a test its own open proposal so votes never depend on the fixed
// closing dates in the seed data. Writes only to the test's in-memory sandbox tables.

/** A closes_at value `days` from now, in the seed format (UTC, 'YYYY-MM-DD HH:MM:SS'). */
export function closesInDays(days = 7) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Insert an open proposal into an initialized sandbox and return its id.
 * `sqlite` is the test's in-memory node:sqlite database; `namespace` is the X-WAO-Sandbox value.
 */
export function addOpenProposal(sqlite, namespace, { days = 7 } = {}) {
  const run = sqlite.prepare('SELECT prefix FROM wao_sandbox_runs WHERE namespace=?').get(namespace);
  if (!run) throw new Error(`Sandbox ${namespace} is not initialized; create an identity in it first.`);
  if (!/^waos_[a-f0-9]{24}_$/.test(run.prefix)) throw new Error('Unexpected sandbox prefix.');
  const id = 'p-test-' + crypto.randomUUID().slice(0, 8);
  sqlite.prepare(`INSERT INTO ${run.prefix}net_proposals(id,kind,title,body,domain,options,status,closes_at) VALUES(?,?,?,?,?,?,'open',?)`).run(
    id, 'parameter', 'Test-only proposal', 'Created by a test, closing a fixed number of days after the test runs.', 'community',
    JSON.stringify([{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }]), closesInDays(days));
  return id;
}
