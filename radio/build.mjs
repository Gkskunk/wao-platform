import { readFileSync, writeFileSync } from "node:fs";
import episode from "./2026-12-31.json" with { type: "json" };
import { tools } from "./worker.mjs";
const template = readFileSync(
  new URL("station.template.html", import.meta.url),
  "utf8",
);
const data = JSON.stringify({ episode, tools }).replaceAll("<", "\\u003c");
writeFileSync(
  new URL("station.html", import.meta.url),
  template.replace("RADIO_DATA_PLACEHOLDER", () => data),
);
