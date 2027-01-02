# Municipal WAO Think Tank site (draft)

Static site for the municipal WAO think tank. Draft only: nothing is deployed, no DNS is changed.

## What is here

- `public/index.html`: the Los Angeles pilot site. Home page, one page each for the City of
  Los Angeles, LA County and the LA Area Chamber of Commerce (profile, agenda, decisions,
  budget accountability, two accountability reviews, unconfirmed items, sources), plus
  Take part (comment, policy proposal, poll, email sign up) and How we work.
- `content/`: where generated per organization content lands (see below).
- `deploy-mac.command`: click-to-run deploy for a Mac. It asks you to type GO first.

## Host: Cloudflare Pages

Picked because waoofwaos.com already uses Cloudflare DNS (Free plan), so attaching the
domain later is one step with no transfer; Pages is free for static sites; and Pages
Functions with D1 or KV (already used by the WAO platform) can store form entries later.
Hostinger blocks the cloud browser and needs manual uploads. GitHub Pages has no server
side for forms and would need DNS edits.

## Forms

The forms do not save or send anything yet. A later change can add a Pages Function that
writes to D1, with spam protection and a privacy notice, before any form goes live.

## Content rules

- Every fact links to a public source with the date read.
- Analysis is labeled "interpretation, not fact" and includes counterpoints.
- No positions on candidates, parties or ballot measures.
- Public safety: aggregate data only (police and sheriff budgets, clearance rates).
  Never individual cases, victims or suspects.
- Not affiliated with or endorsed by any government or chamber named.

## Scaling to every municipality and chamber

One template, many generated pages. Generated content goes in `content/` as:

- `content/orgs/<state>/<slug>.json`: profile, schema `wao.municipal_profile.v0`
  (spec in `PROFILE_SPEC.md` beside this README).
- `content/waos/<state>/<slug>.json`: draft WAO, schema `wao.organization_definition.v0`.
- `public/<state>/<slug>/index.html`: the page built from the LA template.

## Deploy (only when Greg says go)

Double-click `deploy-mac.command` on the Mac. It clones this branch, asks for GO, signs in
to Cloudflare if needed, and publishes `public/` to the Pages project `wao-think-tank`
at a pages.dev address. Adding waoofwaos.com as a custom domain is a separate step.
