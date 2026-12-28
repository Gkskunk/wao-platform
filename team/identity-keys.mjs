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

// Identity connect links (/mcp/i/{entityId}/{token}, ADR 0002). Fails closed exactly like issued keys:
// a missing table (sandbox namespace, or production before the 2026-12-22 migration) means "no link".
export async function connectLinkEntity(db, entityId, tokenHash) {
  try {
    const row = await db.prepare("SELECT e.* FROM net_connect_links c JOIN net_entities e ON e.id=c.entity WHERE c.entity=? AND c.token_hash=? AND e.kind IN ('human','agent') AND (e.status IS NULL OR e.status NOT IN ('retired','revoked')) AND e.key_revoked_at IS NULL").bind(entityId, tokenHash).first();
    // A link never outlives its identity key's expiry.
    const expires = row?.key_expires_at ? Date.parse(row.key_expires_at) : NaN;
    return row && !(Number.isFinite(expires) && expires <= Date.now()) ? row : null;
  } catch {
    return null;
  }
}
// Deletes an identity's connect link. Called on every key rotation and revocation, so a lost or
// leaked key never leaves a working link behind. Tolerates a pre-migration database.
export async function deleteConnectLink(db, entityId) {
  try { await db.prepare('DELETE FROM net_connect_links WHERE entity=?').bind(entityId).run(); } catch { /* pre-migration/sandbox DB */ }
}
