// Bearer keys issued at Google or GitHub sign-in (team/oauth.mjs), one per browser, stored as SHA-256 only.
// Shared by network.mjs who() and safety.mjs authenticate() so every authenticated route accepts them.
//
// Fails closed: any lookup error resolves to "no such key" (401), never a 500. That covers sandbox
// namespaces (their schema snapshot has no net_identity_keys table and OAuth keys never live there)
// and a production database that has not had the 2026-12-08 migration applied yet.
export async function issuedKeyEntity(db, keyHash) {
  try {
    return await db.prepare("SELECT e.* FROM net_identity_keys k JOIN net_entities e ON e.id=k.entity WHERE k.key_hash=? AND e.kind='human' AND (e.status IS NULL OR e.status!='retired')").bind(keyHash).first();
  } catch {
    return null;
  }
}
