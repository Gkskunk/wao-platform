# Test counts at 9f6a55b (run locally on this box, Node v24.24.0, Dec 30, 2026)

| Suite | Command | Result |
|---|---|---|
| Contract generation drift | npm run contracts:check | Contracts match |
| CLI | npm run test:cli | 11/11 passed |
| Contract/unit/browser-in-node | node --test tests/*test.mjs | 265 tests, 264 passed, 1 failed |
| Playwright e2e | npx playwright test | 50 passed (Playwright counts individual browser checks; the plan counted 2 spec files/tests at the top level) |
| Typecheck | npm run typecheck | passed |

The one failure is "governance refetches one current identity multiplier for every proposal after a vote"
(tests/network-ui-browser.test.mjs:86, expected 1, got 2). It is the same failure seen earlier on main.
Unlike the Dec 29 plan run, Playwright Chromium is installed on this box now, so the 45 browser tests ran.

Logs: tests/*.log in this folder.
