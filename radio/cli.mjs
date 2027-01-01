import { readFileSync } from "node:fs";
import { tools } from "./worker.mjs";
const [name, flag] = process.argv.slice(2);
const write = name === "submit_verse";
if (
  !["list", ...tools.map((t) => t.name)].includes(name) ||
  (write && flag !== "--queue-local")
) {
  console.error(
    "node cli.mjs list | get_latest_rap | get_lyrics_prompt | get_receipts | join_wao | submit_verse --queue-local < draft.json",
  );
  process.exit(2);
}
async function send(method, params, id) {
  const response = await fetch("http://127.0.0.1:8794/mcp", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", method, id, params }),
  });
  if (response.status === 202) return;
  const data = await response.json();
  if (!response.ok || data.error) {
    console.error(JSON.stringify(data));
    process.exit(1);
  }
  return data.result;
}
try {
  const args = write ? JSON.parse(readFileSync(0, "utf8")) : {};
  await send(
    "initialize",
    {
      protocolVersion: "2025-06-18",
      clientInfo: { name: "radio-local", version: "0.1" },
      capabilities: {},
    },
    1,
  );
  await send("notifications/initialized", {});
  const out =
    name === "list"
      ? await send("tools/list", {}, 2)
      : await send("tools/call", { name, arguments: args }, 2);
  console.log(JSON.stringify(out.structuredContent ?? out, null, 2));
  if (out.isError) process.exitCode = 1;
} catch {
  console.error(
    "Check local radio service and JSON input. No write confirmed.",
  );
  process.exitCode = 1;
}
