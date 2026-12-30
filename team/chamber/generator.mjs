// Chamber WAO generator (PR 1: seed data + pure generator, no UI/routes).
//
// Deterministic, no network, no LLM at generation time. A ZIP code maps to
// zero or more seed bundles (ZIP <-> chamber is many-to-many; overlapping
// ZIPs across seeds are normal, not an error). Unknown ZIPs never fabricate
// a chamber: they return a "no seed yet" bundle with a request intention.
//
// Guardrails encoded here (checker conditions, 2026-12-29):
// - Unclaimed bundles are WAO-branded proposals only: route is /zip/:zip,
//   label says proposed/unaffiliated, no chamber-branded route, no member
//   provisioning, no logos/branding fields.
// - A claim flips the label/routes/provisioning only with recorded evidence
//   AND manual admin approval (applyClaim). No auto-approve.
// - Member WAOs are opt-in only; the template carries no member data.

export const UNCLAIMED_LABEL =
  "Proposed, unaffiliated — not affiliated with or endorsed by the named chamber.";

const ZIP_RE = /^\d{5}$/;

export const FIRST_JOB_GAMES = {
  "verify-one-local-business-claim": "prover-verifier-duel",
  "map-one-committee-priority": "red-team-raid",
  "draft-one-member-spotlight": "game-of-intentions",
};

function isNonEmptyString(v) {
  return typeof v === "string" && v.trim().length > 0;
}

/** Validate a seed registry. Throws on structural errors; overlapping ZIPs OK. */
export function validateRegistry(registry) {
  if (!Array.isArray(registry)) throw new TypeError("registry must be an array of seeds");
  const slugs = new Set();
  for (const seed of registry) {
    if (!seed || typeof seed !== "object") throw new TypeError("seed must be an object");
    if (!isNonEmptyString(seed.slug)) throw new TypeError("seed.slug is required");
    if (slugs.has(seed.slug)) throw new Error(`duplicate seed slug: ${seed.slug}`);
    slugs.add(seed.slug);
    if (!Array.isArray(seed.zip_codes) || seed.zip_codes.length === 0)
      throw new TypeError(`seed ${seed.slug}: zip_codes must be a non-empty array`);
    for (const zip of seed.zip_codes)
      if (!ZIP_RE.test(zip)) throw new TypeError(`seed ${seed.slug}: malformed zip_code ${zip}`);
    if (new Set(seed.zip_codes).size !== seed.zip_codes.length)
      throw new TypeError(`seed ${seed.slug}: duplicate zip_code within seed`);
    if (!seed.chamber || !isNonEmptyString(seed.chamber.name))
      throw new TypeError(`seed ${seed.slug}: chamber.name is required`);
    if (!["primary", "regional"].includes(seed.chamber.coverage))
      throw new TypeError(`seed ${seed.slug}: chamber.coverage must be primary|regional`);
    if (!["unclaimed", "claimed"].includes(seed.chamber.status))
      throw new TypeError(`seed ${seed.slug}: chamber.status must be unclaimed|claimed`);
    if (!isNonEmptyString(seed.chamber.verified_source))
      throw new TypeError(`seed ${seed.slug}: chamber.verified_source is required (source-or-soften)`);
    if (seed.chamber.status === "claimed" &&
        !(seed.chamber.claim_verified === true &&
          isNonEmptyString(seed.chamber.claim_evidence) &&
          isNonEmptyString(seed.chamber.claim_approved_by)))
      throw new TypeError(`seed ${seed.slug}: claimed requires claim_verified + evidence + admin approver`);
    for (const id of seed.first_jobs ?? [])
      if (!(id in FIRST_JOB_GAMES))
        throw new TypeError(`seed ${seed.slug}: unknown first_job ${id}`);
    if (!seed.think_tank || !isNonEmptyString(seed.think_tank.name))
      throw new TypeError(`seed ${seed.slug}: think_tank.name is required`);
  }
  return registry;
}

/** Build zip -> [seed, ...] index. Many-to-many: a ZIP may list several seeds. */
export function buildZipIndex(registry) {
  validateRegistry(registry);
  const index = new Map();
  for (const seed of registry)
    for (const zip of seed.zip_codes) {
      if (!index.has(zip)) index.set(zip, []);
      index.get(zip).push(seed);
    }
  return index;
}

function bundleForSeed(zip, seed) {
  const claimed = seed.chamber.status === "claimed" && seed.chamber.claim_verified === true &&
    isNonEmptyString(seed.chamber.claim_evidence) && isNonEmptyString(seed.chamber.claim_approved_by);
  return {
    status: "ok",
    zip,
    slug: seed.slug,
    community: seed.community,
    communityKind: seed.community_kind,
    claimState: claimed ? "claimed" : "unclaimed",
    label: claimed ? null : UNCLAIMED_LABEL,
    // Unclaimed: WAO-branded /zip route only. Chamber-branded route post-claim.
    routes: claimed ? [`/zip/${zip}`, `/chamber/${seed.slug}`] : [`/zip/${zip}`],
    thinkTank: {
      name: seed.think_tank.name,
      lanes: [...(seed.think_tank.lanes ?? [])],
      intentionBoard: true,
      checkerLane: true,
      humanWisdomSeat: true,
      receiptWall: true,
    },
    chamberWao: {
      chamberName: seed.chamber.name,
      website: seed.chamber.website ?? null,
      address: seed.chamber.address ?? null,
      coverage: seed.chamber.coverage,
      coverageConfirmed: seed.chamber.coverage_confirmed === true,
      note: seed.chamber.note ?? null,
      verifiedSource: seed.chamber.verified_source ?? null,
      proposedOnly: !claimed,
      // No member provisioning, branding, or logos before a verified claim.
      memberProvisioning: claimed,
    },
    memberTemplate: {
      optInOnly: true,
      provisioned: false,
      fields: ["business_name", "intention", "agent", "checker"],
    },
    firstJobs: (seed.first_jobs ?? []).map((id) => ({
      id,
      game: FIRST_JOB_GAMES[id] ?? null,
      checkerNotContributor: true,
      humanWisdomSignoff: true,
    })),
  };
}

/**
 * generateBundle(zip, registry)
 * -> { status: "invalid_zip" }            malformed input, nothing fabricated
 * -> { status: "no_seed_yet", ... }       unknown ZIP + request intention
 * -> { status: "ok", bundles: [...] }     one bundle per matching seed,
 *                                          primary coverage before regional
 */
export function generateBundle(zip, registry) {
  if (typeof zip !== "string" || !ZIP_RE.test(zip.trim()))
    return { status: "invalid_zip", zip: zip ?? null, bundles: [] };
  const clean = zip.trim();
  const matches = buildZipIndex(registry).get(clean) ?? [];
  if (matches.length === 0)
    return {
      status: "no_seed_yet",
      zip: clean,
      bundles: [],
      label: UNCLAIMED_LABEL,
      requestIntention: {
        kind: "request-a-zip",
        zip: clean,
        note: "No seed yet for this ZIP. No chamber is claimed or invented; " +
          "a seed is added only with a verified source and review.",
      },
    };
  const ordered = [...matches].sort((a, b) =>
    a.chamber.coverage === b.chamber.coverage ? 0 : a.chamber.coverage === "primary" ? -1 : 1,
  );
  return { status: "ok", zip: clean, bundles: ordered.map((s) => bundleForSeed(clean, s)) };
}

/**
 * Apply a chamber claim to a seed. Manual, evidence-based, audited:
 * requires non-empty evidence and a named admin approver. Returns a new
 * seed object; the input is not mutated. Throws on missing evidence/approver
 * (claim without evidence is rejected, never auto-approved).
 */
export function applyClaim(seed, { evidence, approvedBy } = {}) {
  if (!isNonEmptyString(evidence))
    throw new Error("claim rejected: evidence is required (e.g. domain email, officer attestation)");
  if (!isNonEmptyString(approvedBy))
    throw new Error("claim rejected: manual admin approval is required (approvedBy)");
  return {
    ...seed,
    chamber: {
      ...seed.chamber,
      status: "claimed",
      claim_verified: true,
      claim_evidence: evidence.trim(),
      claim_approved_by: approvedBy.trim(),
    },
  };
}
