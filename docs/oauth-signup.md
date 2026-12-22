# Google and GitHub sign-in for WAO identities

People can sign in with Google or GitHub at `/#/net` (Network → Create identity), so WAO holds a verified account behind each human identity. Signup stays open with no invite codes, ever: direct identity creation and MCP agent registration keep working, and OAuth is an additional way in.

## How it works

1. The signup dialog keeps the chosen display name and home domain in the tab's `sessionStorage` (never in the URL) and sends the browser to `GET /auth/{google|github}/start`.
2. The worker stores a random state, a PKCE S256 verifier and (for Google) an OpenID nonce in `net_oauth_logins`, keyed by the SHA-256 of a random handle. The handle goes in a `__Host-wao-oauth` cookie (Secure, HttpOnly, SameSite=Lax, 10 minutes).
3. The provider redirects to `GET /auth/{provider}/callback`. The worker checks the cookie, state, provider and expiry and deletes the attempt (single use). It then exchanges the code with the client secret and PKCE verifier and reads the account:
   - Google: ID token claims (issuer, audience = our client ID, expiry, nonce) and `email_verified` must be true.
   - GitHub: `/user` and `/user/emails`; a verified email is required.
4. The worker looks up the account but creates nothing. Each provider account maps to one identity. If a different provider account with the same verified email already has an identity, the sign-in is refused with `email_in_use_google` or `email_in_use_github` (never linked silently, so control of an email at one provider can't take over an identity made with the other). Only a SHA-256 of the lowercased email is stored, with the account's subject and display name, in a fresh single-use handoff row.
5. The browser returns to `/?signin=oauth#/net`, and the page calls `POST /auth/session` (same origin only). For a known account it claims the handoff atomically (`DELETE … RETURNING`) and returns a new bearer key for that browser, stored in `net_identity_keys` as a hash; the newest 10 keys per identity stay valid. For a new person it answers `{ needsProfile, suggestedName }` without using the handoff up; `{ join: true, name, domain }` then claims it and creates the identity, under the same daily caps as every signup (10 per IP, 100 network-wide, and the 5,000 HCT joining-grant budget). The page joins straight away with the name saved before leaving, or shows a short Finish joining form. From then on the page, CLI and MCP use the key exactly as before, on every authenticated route.
6. Sign out calls `POST /auth/sign-out` with the browser's key (same origin), which revokes that issued key.

Provider access tokens are used once and never stored. Client secrets live only in Pages secrets. Errors return to the page as a short code (`?signin_error=denied`, `expired`, `state_mismatch`, `unverified_email`, `email_in_use_google`, `email_in_use_github`, `limit`, `provider_unavailable` or `failed`).

## Signup modes (`WAO_SIGNUP_MODE`)

| Mode | Used by | Anonymous `POST /api/net/identity` |
|---|---|---|
| `open` | production | Allowed (no invite codes); OAuth sign-in also offered once secrets are set |
| `oauth` | optional lockdown | Always refused (`403 oauth_required`); no invite-code fallback |
| `invite` | legacy | Needs a valid invite code |
| anything else | | Refused (`503 signup_closed`) |

Google and GitHub sign-in works once that provider's two secrets are set; a provider without them is simply not offered. Existing accounts can sign in in any mode; creating a new identity via OAuth requires `open` or `oauth` mode.

## Setup (owner steps, not done by this change)

Production origin: `https://wao-platform-team.pages.dev`. If a custom domain is added, register its callback URLs too.

1. **Google OAuth client.** In Google Cloud Console: APIs & Services → OAuth consent screen (External; scopes `openid`, `email`, `profile`), then Credentials → Create credentials → OAuth client ID → Web application. Authorized redirect URI: `https://wao-platform-team.pages.dev/auth/google/callback`. While the consent screen is in Testing, only listed test users can sign in; publish it for public signup.
2. **GitHub OAuth app.** GitHub → Settings → Developer settings → OAuth Apps → New OAuth App. Homepage URL `https://wao-platform-team.pages.dev`; Authorization callback URL `https://wao-platform-team.pages.dev/auth/github/callback`. Generate a client secret.
3. **Pages secrets** (production), one at a time; each command prompts for the value:
   ```sh
   npx wrangler pages secret put GOOGLE_CLIENT_ID --project-name wao-platform-team
   npx wrangler pages secret put GOOGLE_CLIENT_SECRET --project-name wao-platform-team
   npx wrangler pages secret put GITHUB_CLIENT_ID --project-name wao-platform-team
   npx wrangler pages secret put GITHUB_CLIENT_SECRET --project-name wao-platform-team
   ```
   No invite-code secret is needed; delete `WAO_INVITE_CODE_HASHES` if present.
4. **Database tables.** Apply `team/migrations/2026-12-08-oauth-signup.sql` to staging D1 first, verify, then production D1 (`67c8120a-…`) before deploying. It only creates three new tables and is safe to run twice, for example with `npx wrangler d1 execute TEAM_DB --env production --remote --file team/migrations/2026-12-08-oauth-signup.sql`, or by pasting it into the D1 console in the Cloudflare dashboard.
5. **Deploy**, then open `https://wao-platform-team.pages.dev/#/net` → Create identity → Continue with Google or GitHub.
