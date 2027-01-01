import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createD1 } from "../tests/helpers/d1.mjs";
import { validateInput } from "../team/capabilities.mjs";
import worker from "./worker.mjs";
import schema from "./episode.schema.json" with { type: "json" };
import e from "./2026-12-31.json" with { type: "json" };
const db = createD1();
await db.exec(readFileSync(new URL("inbox.sql", import.meta.url), "utf8"));
const send = (body, env = { INBOX: db }, headers = {}) =>
  worker.fetch(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    env,
  );
async function rpc(method, params, env) {
  const response = await send({ jsonrpc: "2.0", id: 1, method, params }, env);
  const { result, error } = await response.json();
  assert.deepEqual(
    error?.data.compliance ?? result._meta["waoofwaos.com/compliance"],
    e.compliance,
  );
  if (result?.content) {
    assert.deepEqual(result.structuredContent.compliance, e.compliance);
    assert.deepEqual(
      JSON.parse(result.content[0].text),
      result.structuredContent,
    );
  }
  return result ?? error;
}
const submit = (a, env) =>
  rpc("tools/call", { name: "submit_verse", arguments: a }, env);
const draft = {
  episode: e.date,
  contributor: "Fixture",
  ownWork: true,
  receipt: "https://example.org/work",
  bars: ["I checked", "I built", "I paused", "I asked"],
  next: "review",
  blocker: "unknown",
};
test("curated schema, credit boundaries and evidence references", () => {
  assert.deepEqual(validateInput(schema, e), []);
  assert.equal(
    e.sections.filter((s) => s.credit === "Muse placeholder").length,
    5,
  );
  for (const s of e.sections)
    assert.ok(e.receipts.some((r) => r.id === s.receipt));
  assert.ok(validateInput(schema, { ...e, compliance: {} }).length);
});
test("handshake, discovery, read tools, no publishing surface", async () => {
  assert.equal((await rpc("initialize", {})).protocolVersion, "2025-06-18");
  const names = (await rpc("tools/list")).tools.map((t) => t.name);
  assert.deepEqual(names, [
    "get_latest_rap",
    "get_lyrics_prompt",
    "get_receipts",
    "submit_verse",
    "join_wao",
  ]);
  for (const name of names.filter((n) => n !== "submit_verse")) {
    const r = await rpc("tools/call", { name });
    assert.equal(r.isError, false);
    if (name === "join_wao")
      assert.equal(r.structuredContent.registered, false);
    if (name === "get_latest_rap") assert.deepEqual(r.structuredContent, e);
  }
  assert.equal((await rpc("tools/call", { name: "approve" })).code, -32602);
});
test("invalid, oversized and cross-origin requests fail closed", async () => {
  for (const [body, headers, status] of [
    ["{", {}, 200],
    ["x".repeat(16385), {}, 413],
    ["{}", { Origin: "https://elsewhere.example" }, 403],
    ["{}", { "content-type": "text/plain" }, 415],
  ]) {
    const response = await send(body, {}, headers);
    assert.equal(response.status, status);
    const r = await response.json();
    assert.deepEqual(r.compliance ?? r.error.data.compliance, e.compliance);
  }
});
test("notifications never mutate; invalid drafts and unavailable inbox never succeed", async () => {
  assert.equal(
    (
      await send({
        jsonrpc: "2.0",
        method: "tools/call",
        params: { name: "submit_verse", arguments: draft },
      })
    ).status,
    202,
  );
  for (const change of [
    { bars: ["I"] },
    { bars: Array(9).fill("I") },
    { bars: Array(4).fill("they") },
    { receipt: "http://example.org" },
    { receipt: "https://example.org/?key=x" },
    { checker: "Fixture" },
    { ownWork: false },
    { episode: "2025-01-01" },
    { bars: ["I", "a", "b", " "] },
  ])
    assert.equal((await submit({ ...draft, ...change })).isError, true);
  assert.equal((await submit(draft, {})).isError, true);
  assert.equal(
    await db.prepare("SELECT count(*) n FROM radio_inbox").first("n"),
    0,
  );
});
test("stable retries, no draft exposure and enforced review sequence", async () => {
  const a = (await submit(draft)).structuredContent,
    b = (await submit(draft)).structuredContent;
  assert.equal(a.disposition, "queued");
  assert.equal(a.published, false);
  assert.equal(a.submissionId, b.submissionId);
  assert.equal(b.disposition, "duplicate");
  assert.equal(
    await db.prepare("SELECT count(*) n FROM radio_inbox").first("n"),
    1,
  );
  for (const name of ["get_receipts", "get_latest_rap"])
    assert.ok(
      !JSON.stringify(await rpc("tools/call", { name })).includes("Fixture"),
    );
  const update = (sql) => db.sqlite.exec("UPDATE radio_inbox SET " + sql);
  assert.throws(() =>
    update(
      "status='approved',checker='Other',evidence='proof',approver='Greg Kerr'",
    ),
  );
  assert.throws(() =>
    update("status='checked',checker='fixture',evidence='proof'"),
  );
  update("status='checked',checker='Other',evidence='local test only'");
  assert.throws(() => update("status='approved',approver='Other'"));
  update("status='approved',approver='Greg Kerr'");
  assert.throws(() => update("status='queued'"));
  db.close();
});
