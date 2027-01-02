import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { validateApprovalRequest } from "../src/envelope.ts";

const load = (name: string): unknown => JSON.parse(readFileSync(new URL(`../schemas/fixtures/${name}`, import.meta.url), "utf8"));

test("valid fixture passes approval-request.v1", () => {
  assert.deepEqual(validateApprovalRequest(load("approval-request.v1.valid.json")), []);
});

test("invalid fixture fails on every broken field", () => {
  const errors = validateApprovalRequest(load("approval-request.v1.invalid.json"));
  for (const needle of ["from", "createdAt", "recipient", "draft", "paymentLink", "checks", "unexpected field extra", "verdict", "decision.at"]) {
    assert.ok(errors.some((e) => e.includes(needle)), `expected an error about ${needle}; got ${errors.join(" / ")}`);
  }
});

test("rejects non-objects", () => {
  assert.deepEqual(validateApprovalRequest(null), ["envelope: expected object"]);
});
