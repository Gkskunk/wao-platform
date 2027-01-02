import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  generateBundle,
  validateRegistry,
  buildZipIndex,
  applyClaim,
  UNCLAIMED_LABEL,
} from "../team/chamber/generator.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const seedDir = join(here, "..", "data", "chambers");
const registry = readdirSync(seedDir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(seedDir, f), "utf8")));

test("seed registry validates and holds the starter three", () => {
  assert.doesNotThrow(() => validateRegistry(registry));
  assert.deepEqual(registry.map((s) => s.slug).sort(), ["bel-air", "beverly-hills", "hollywood"]);
});

test("known ZIP: Hollywood 90028 primary, unclaimed label, /zip route only", () => {
  const r = generateBundle("90028", registry);
  assert.equal(r.status, "ok");
  assert.equal(r.bundles.length, 1);
  const b = r.bundles[0];
  assert.equal(b.slug, "hollywood");
  assert.equal(b.claimState, "unclaimed");
  assert.equal(b.label, UNCLAIMED_LABEL);
  assert.deepEqual(b.routes, ["/zip/90028"]);
  assert.equal(b.chamberWao.coverage, "primary");
  assert.equal(b.chamberWao.proposedOnly, true);
  assert.equal(b.chamberWao.memberProvisioning, false);
  assert.equal(b.memberTemplate.optInOnly, true);
  assert.equal(b.memberTemplate.provisioned, false);
  assert.ok(b.firstJobs.length > 0 && b.firstJobs.every((j) => j.game && j.checkerNotContributor));
});

test("Bel Air 90077: regional fallback, coverage unconfirmed, no invented chamber", () => {
  const r = generateBundle("90077", registry);
  assert.equal(r.status, "ok");
  const b = r.bundles[0];
  assert.equal(b.slug, "bel-air");
  assert.equal(b.chamberWao.coverage, "regional");
  assert.equal(b.chamberWao.coverageConfirmed, false);
  assert.match(b.chamberWao.chamberName, /Los Angeles Area/);
  assert.doesNotMatch(b.chamberWao.chamberName, /^Bel Air/);
  assert.equal(b.label, UNCLAIMED_LABEL);
});

test("Beverly Hills 90210: city think tank, primary coverage", () => {
  const b = generateBundle("90210", registry).bundles[0];
  assert.equal(b.communityKind, "city");
  assert.equal(b.chamberWao.coverage, "primary");
});

test("unknown ZIP: no seed yet, request intention, nothing fabricated", () => {
  const r = generateBundle("99999", registry);
  assert.equal(r.status, "no_seed_yet");
  assert.deepEqual(r.bundles, []);
  assert.equal(r.requestIntention.kind, "request-a-zip");
});

test("malformed ZIPs are rejected without fabrication", () => {
  for (const bad of ["", "9002", "900288", "abcde", "90028-1234", null, undefined, 90028]) {
    const r = generateBundle(bad, registry);
    assert.equal(r.status, "invalid_zip", `zip=${bad}`);
    assert.deepEqual(r.bundles, []);
  }
});

test("overlapping ZIPs are many-to-many: primary sorts before regional", () => {
  const overlap = [
    { slug: "regional-a", zip_codes: ["90028"], community: "X", community_kind: "neighborhood",
      chamber: { name: "Regional A", coverage: "regional", status: "unclaimed", verified_source: "test fixture" },
      think_tank: { name: "X Think Tank WAO", lanes: [] }, first_jobs: [] },
    { slug: "primary-b", zip_codes: ["90028"], community: "X", community_kind: "neighborhood",
      chamber: { name: "Primary B", coverage: "primary", status: "unclaimed", verified_source: "test fixture" },
      think_tank: { name: "X Think Tank WAO", lanes: [] }, first_jobs: [] },
  ];
  assert.equal(buildZipIndex(overlap).get("90028").length, 2);
  const r = generateBundle("90028", overlap);
  assert.deepEqual(r.bundles.map((b) => b.slug), ["primary-b", "regional-a"]);
});

test("duplicate slug and malformed seed ZIP are registry errors", () => {
  const dup = [registry[0], registry[0]];
  assert.throws(() => validateRegistry(dup), /duplicate seed slug/);
  const badZip = [{ ...registry[0], slug: "x", zip_codes: ["123"] }];
  assert.throws(() => validateRegistry(badZip), /malformed zip_code/);
});

test("claim without evidence or admin approval is rejected", () => {
  const seed = registry.find((s) => s.slug === "hollywood");
  assert.throws(() => applyClaim(seed, {}), /evidence is required/);
  assert.throws(() => applyClaim(seed, { evidence: "domain email" }), /admin approval/);
  assert.throws(() => applyClaim(seed, { evidence: "  ", approvedBy: "greg" }), /evidence/);
});

test("verified claim flips label, routes, and provisioning; input not mutated", () => {
  const seed = registry.find((s) => s.slug === "hollywood");
  const claimed = applyClaim(seed, { evidence: "officer attestation on file", approvedBy: "greg" });
  assert.equal(seed.chamber.status, "unclaimed");
  const b = generateBundle("90028", [claimed]).bundles[0];
  assert.equal(b.claimState, "claimed");
  assert.equal(b.label, null);
  assert.deepEqual(b.routes, ["/zip/90028", "/chamber/hollywood"]);
  assert.equal(b.chamberWao.memberProvisioning, true);
  assert.equal(b.chamberWao.proposedOnly, false);
});

test("claimed status without claim_verified/evidence is rejected (no auto-approve)", () => {
  const seed = registry.find((s) => s.slug === "hollywood");
  const sneaky = { ...seed, chamber: { ...seed.chamber, status: "claimed" } };
  assert.throws(() => generateBundle("90028", [sneaky]), /claimed requires/);
});

test("checker must-fixes: claimed seed without evidence/approver rejected; dup ZIP in seed; verified_source required", () => {
  const seed = registry.find((s) => s.slug === "hollywood");
  const bypass = { ...seed, chamber: { ...seed.chamber, status: "claimed", claim_verified: true } };
  assert.throws(() => validateRegistry([bypass]), /claimed requires/);
  assert.throws(() => generateBundle("90028", [bypass]), /claimed requires/);
});

test("registry rejects duplicate ZIP within a seed and missing verified_source", () => {
  const seed = registry.find((s) => s.slug === "hollywood");
  assert.throws(() => validateRegistry([{ ...seed, zip_codes: ["90028", "90028"] }]), /duplicate zip_code/);
  const noSource = { ...seed, chamber: { ...seed.chamber, verified_source: "" } };
  assert.throws(() => validateRegistry([noSource]), /verified_source is required/);
  assert.throws(() => validateRegistry([{ ...seed, first_jobs: ["bogus-job"] }]), /unknown first_job/);
});

test("every starter seed unclaimed: label, /zip only, no provisioning", () => {
  for (const seed of registry) {
    const b = generateBundle(seed.zip_codes[0], registry).bundles.find((x) => x.slug === seed.slug);
    assert.equal(b.label, UNCLAIMED_LABEL, seed.slug);
    assert.deepEqual(b.routes, [`/zip/${seed.zip_codes[0]}`], seed.slug);
    assert.equal(b.chamberWao.memberProvisioning, false, seed.slug);
  }
});
