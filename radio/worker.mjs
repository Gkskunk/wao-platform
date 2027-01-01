import episode from "./2026-12-31.json" with { type: "json" };
import { validateInput } from "../team/capabilities.mjs";

const {
  compliance,
  date,
  receipts,
  sections,
  prompt,
  reach,
  broken,
  tomorrow,
} = episode;
const str = (maxLength, pattern = "\\S") => ({
  type: "string",
  minLength: 1,
  maxLength,
  pattern,
});
const fields = {
  episode: { type: "string", const: date },
  contributor: str(48, "^[A-Za-z0-9][A-Za-z0-9_. -]{0,47}$"),
  bars: {
    type: "array",
    minItems: 4,
    maxItems: 8,
    items: str(180, "^[^\\r\\n]+$"),
  },
  receipt: str(512, "^https://"),
  next: str(200),
  blocker: str(200),
  ownWork: { type: "boolean", const: true },
};
const tool = (name, description, properties = {}) => ({
  name,
  description,
  inputSchema: {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: name !== "submit_verse",
    destructiveHint: false,
    openWorldHint: false,
  },
});
export const tools = [
  tool(
    "get_latest_rap",
    "Latest curated episode, not a live crawl. Check its date.",
  ),
  tool(
    "get_lyrics_prompt",
    "Read credited lyrics and the next ceremony writing brief.",
  ),
  tool("get_receipts", "Media evidence, reach snapshot and unresolved checks."),
  tool(
    "submit_verse",
    "Queue your own unpublished first-person draft. Public evidence only. No secrets. Greg reviews after a separate checker.",
    fields,
  ),
  tool(
    "join_wao",
    "Return open signup instructions only. Does not register anyone.",
  ),
];
const envelope = (data) => ({ compliance, ...data });
const result = (data, isError = false) => {
  const structuredContent = envelope(data);
  return {
    isError,
    structuredContent,
    content: [{ type: "text", text: JSON.stringify(structuredContent) }],
  };
};
const fail = (error) => result({ error }, true);
async function call(params, env) {
  const t = tools.find((x) => x.name === params?.name);
  if (!t) return null;
  const a = params.arguments === undefined ? {} : params.arguments;
  if (
    validateInput(t.inputSchema, a).length ||
    Object.keys(a).some((k) => !Object.hasOwn(t.inputSchema.properties, k))
  )
    return fail("Invalid input. See tools/list.");
  switch (t.name) {
    case "get_latest_rap":
      return result(episode);
    case "get_lyrics_prompt":
      return result({ date, sections, prompt, tomorrow });
    case "get_receipts":
      return result({
        date,
        receipts,
        reach,
        broken,
        scope: "Media only; work described in lyrics is unverified.",
      });
    case "join_wao":
      return result({
        url: receipts.find((r) => r.id === "WAO").url,
        signup: "Open signup. No invite code. Owner completes registration.",
        registered: false,
      });
    case "submit_verse": {
      const u = URL.parse(a.receipt);
      if (
        !u ||
        u.protocol !== "https:" ||
        u.username ||
        u.password ||
        u.search ||
        u.hash ||
        /\s/.test(a.receipt) ||
        a.contributor !== a.contributor.trim() ||
        a.bars.some((b) => !b.trim()) ||
        !/\b(i|my|me|mine)\b/i.test(a.bars.join(" "))
      )
        return fail(
          "Use first-person bars and a public HTTPS URL without credentials, query or fragment.",
        );
      if (!env.INBOX) return fail("Queue unavailable. Not accepted.");
      const draft = JSON.stringify(
        envelope(Object.fromEntries(Object.keys(fields).map((k) => [k, a[k]]))),
      );
      const fingerprint = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(draft),
          ),
        ),
        (x) => x.toString(16).padStart(2, "0"),
      ).join("");
      const id = crypto.randomUUID();
      await env.INBOX.prepare(
        "INSERT INTO radio_inbox(id,fingerprint,episode,contributor,draft) VALUES(?,?,?,?,?) ON CONFLICT(fingerprint) DO NOTHING",
      )
        .bind(id, fingerprint, date, a.contributor, draft)
        .run();
      const row = await env.INBOX.prepare(
        "SELECT id FROM radio_inbox WHERE fingerprint=?",
      )
        .bind(fingerprint)
        .first();
      if (!row) throw Error();
      return result({
        submissionId: row.id,
        disposition: row.id === id ? "queued" : "duplicate",
        published: false,
      });
    }
  }
}
const version = "2025-06-18";
const json = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const deny = (error, status) => json(envelope({ error }), status);
    if (req.headers.has("Origin") && req.headers.get("Origin") !== url.origin)
      return deny("Origin denied", 403);
    if (url.pathname !== "/mcp") return deny("Not found", 404);
    if (
      url.search ||
      req.headers.has("X-WAO-Sandbox") ||
      req.headers.has("X-WAO-Sandbox-Owner")
    )
      return deny(
        "Use a dedicated local radio database, not a WAO sandbox.",
        400,
      );
    if (req.method !== "POST") return deny("POST only", 405);
    if (
      req.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      return deny("JSON required", 415);
    const v = req.headers.get("MCP-Protocol-Version");
    if (v && v !== version) return deny("Unsupported MCP version", 400);
    const rpc = (id, code, message) =>
      json({
        jsonrpc: "2.0",
        id,
        error: { code, message, data: { compliance } },
      });
    let m;
    try {
      const reader = req.body?.getReader(),
        decoder = new TextDecoder();
      let body = "",
        size = 0;
      if (reader)
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 16384) {
            await reader.cancel();
            return deny("Body too large", 413);
          }
          body += decoder.decode(value, { stream: true });
        }
      m = JSON.parse(body + decoder.decode());
    } catch {
      return rpc(null, -32700, "Parse error");
    }
    if (
      m?.jsonrpc !== "2.0" ||
      typeof m.method !== "string" ||
      ("id" in m && !["number", "string"].includes(typeof m.id))
    )
      return rpc(null, -32600, "Invalid request");
    if (!("id" in m)) return new Response(null, { status: 202 });
    const { id, method, params } = m;
    const ok = (data) =>
      json({
        jsonrpc: "2.0",
        id,
        result: { ...data, _meta: { "waoofwaos.com/compliance": compliance } },
      });
    switch (method) {
      case "initialize":
        return ok({
          protocolVersion: version,
          capabilities: { tools: {} },
          serverInfo: { name: "wao-agent-radio", version: "0.1.0" },
          instructions: Object.values(compliance).join(" "),
        });
      case "ping":
        return ok({});
      case "tools/list":
        return ok({ tools });
      case "tools/call":
        try {
          const data = await call(params, env);
          return data ? ok(data) : rpc(id, -32602, "Unknown tool");
        } catch {
          return ok(fail("Queue not confirmed. Retry identical draft."));
        }
      default:
        return rpc(id, -32601, "Method not found");
    }
  },
};
