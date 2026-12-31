# Security

## Reporting a problem

The repository is public. If you find a security problem,
do not open an issue or a pull request about it. Report it to the owner,
Mooketsi Vincent Magwaza, directly through GitHub, with what you found and
how to reproduce it. You will get an answer, and the fix will be credited if
you want it to be.

## What there is to protect today

| Part | State | What that means |
| --- | --- | --- |
| Browser | Two modes | The counter uses same-origin cookies. The sample workspace has no account boundary and accepts invented data only. |
| Backend | Tested locally and in CI | Identity and register run against disposable data in tests. Live deployment and independent review remain open. |

## Protections in the backend code

Authentication and sessions (identity, and the shared crate in every
service):

- Sign-in is by one-time code sent by email or SMS. Codes are stored only
  as Argon2 hashes and expire after 5 minutes. API keys are stored hashed.
- Access tokens are JWTs that last 15 minutes by default, verified in
  every service. A signed-out
  token goes on a Redis denylist that every service checks, so logout takes
  effect everywhere at once.
- Echoing the one-time code in the response, for local development only
  (`OTP_DEV_ECHO_ENABLED`), is refused at start-up in staging and production,
  and the compose guard checks for it.

Authorisation (register):

- Every request inside a workspace checks the caller's membership and role
  on the server, using the same role table as the web app.
- A workspace the caller does not belong to answers 404, so workspace and
  item ids cannot be probed.

Every service (`backend/crates/shared`):

- Rate limiting, Redis-backed and shared across services (120 requests a
  minute per client by default).
- Security headers on every response: `Strict-Transport-Security`,
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy:
  no-referrer`, `X-Permitted-Cross-Domain-Policies: none`.
- CORS allows exact origins only; a wildcard is refused at start-up.
- Request bodies are capped at 15 MB and requests time out after 30 seconds.
- `Authorization` and `Cookie` headers are marked sensitive so they never
  reach the logs.
- `/internal/*` routes are never routed by the gateway and require a shared
  `X-Internal-Token`; `/metrics` is not routed by the gateway either.
- Database access is through parameterised queries (sqlx); there is no
  string-built SQL.

Data integrity (register): stock cannot go below zero (a check constraint
and a row lock inside each movement transaction), adjustments are idempotent, and asset edits are
version-checked so one person cannot silently overwrite another.

## Secrets

- No secret is committed. `.env` files are ignored by git; the compose file
  uses development-only values that are named as such.
- Supply production values from an external secret store at deploy time.
  Limit access to the container runtime and never share rendered configuration.

## Known gaps

Independent review, production TLS, secret rotation, monitored backups and
a restore drill are still required before live use. The web CI job checks
production npm dependencies and Dependabot proposes updates.
