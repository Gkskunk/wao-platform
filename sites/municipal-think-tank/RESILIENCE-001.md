# Community preparedness tabletop | Synthetic exercise only

Base #69 de31dd45a4ed81f00064de2ea6a6a49134890d39, directly on #67 eafe802d002d41c327e6be3d56d355e3d4db767b. The desk generator packages the exercise and links it from the civic desk and evidence explorer. It reads neither the coverage roster nor municipal records. The national source and roster identifiers stay fixed. Only the generated output digest changes in MANIFEST.json.

## Run from the repository root

Use Node 22.23.5, installed dependencies and local Chromium. A CA build also works for a quick preview; only the national build matches MANIFEST.json.

    node sites/municipal-think-tank/generator/generate.mjs
    open sites/municipal-think-tank/build/public/desk/tabletop.html
    (cd sites/municipal-think-tank && node generator/replay.mjs build && cmp MANIFEST.json build/manifest.json && node generator/check-output.mjs build && cd build/public/desk && shasum -a 256 -c SHA256SUMS)
    node --test tests/civic-resilience.test.mjs
    npm run build
    npm test
    CI=1 npm run test:e2e

The browser suite uses a loopback fixture for unrelated platform tests. The tabletop tests use network-disabled file contexts. The module uses only native controls, text and HTML progress indicators. No external media, storage, data entry for identities, location or communications. JavaScript is required.

## Reproduce the lesson

Fable Terrace, Mosaic Commons and Paper Orchard are fictional. Each has four invented scores from 0 to 25. Apply two priorities equally, adding eight points (standard) or five (limited) per selected service in each community, capped at 25. Sum all twelve cells. Units are neither people nor probabilities. This toy model cannot predict a real disruption.

At standard capacity, leave the suggested first two priorities selected. Pick the lesson below. The mock checker independently sums the three unfilled amounts for that service and confirms the assumptions. Keep the reviewed priority plus the listed original, use the mock human gate, then replay.

| Exercise | Lesson | Checker calculation | Keep | First | Replay | Change |
|---|---|---|---|---:|---:|---:|
| Heat-related demand | Resource availability | 75 minus (8 + 11 + 10) = 46 | Accessible communications | 226 | 231 | +5 |
| Ordinary power outage | Service coordination | 75 minus (9 + 12 + 11) = 43 | Accessible communications | 230 | 242 | +12 |
| Communications interruption | Accessible communications | 75 minus (8 + 12 + 10) = 45 | Resource availability | 226 | 229 | +3 |

The largest unselected gap is a teaching heuristic, not a recommendation. Ties allow either. The checker path independently calculates deficits from fixture rows, checks the selected focus, and requires the entered total. For heat the resource score gains 24 while aggregate welfare coverage loses 19. Inspect differences by service and community, not just the total. Other choices can tie or regress. There is no score threshold for success or incentive to inflate outcomes.

## Review contract

The in-memory ledger permits planner rehearsal, planner lesson, separate mock checker, planner revision, mock human confirmation and facilitator replay, in order. No action accepts a real identity. The two mock roles are not proof of separate people. All inputs are fixed choices except the numerical check. A failed action cannot advance the ledger. Reset closes that session; reload clears local state; downloaded files remain. Exporting again only copies a completed receipt.

The JSON schema wao.synthetic-continuity.v1 has an exact field contract in continuity.js. Continuity.verify recomputes the complete event sequence and receipt, rejecting inconsistent scores, roles, assumptions, order, extra fields and status flags. This verifies consistency, not authenticity, signatures, real independence or approval. There is no file import, shared authority, account operation, external action or public record change.

Checker: test invalid gaps, wrong roles, duplicate replay, altered receipt fields, mobile overflow and reset. Compare assumptions and losses for all three examples. Unit tests exercise both capacities and all 72 combinations of scenario, first pair and retained priority. Independent verification and human acceptance remain pending.
