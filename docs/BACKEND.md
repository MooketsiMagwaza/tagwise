# Backend

A Rust workspace in `backend/`: five services and a shared crate, each
service with its own PostgreSQL database and migrations. The stock counter calls identity and register. The other screens use
browser sample data (TW-15).

| Crate | What it does | Port in the container |
| --- | --- | --- |
| `shared` | Config, errors, JWT auth with a Redis denylist, rate limiting, request IDs, Prometheus metrics, JSON logs, OpenTelemetry spans, the outbox | (library) |
| `identity` | Accounts, email and phone one-time codes, sessions, API keys, the staff admin console | 8080 |
| `register` | Workspaces and roles, sites, assets and custody, stock lines and movements, stock-takes, comments, activity | 8080 (8082 default outside Docker) |
| `notifications` | In-app inbox, preferences, push devices | 8080 |
| `media` | Presigned uploads for asset photos and attachments | 8080 |
| `ops` | Support tickets, the staff console's health, database and observability views | 8080 |

Where each crate came from is in `PROVENANCE.md`; what is finished and what
is scaffold is in `ARCHITECTURE.md`.

## Build and check

Use stable Rust. The December build used Rust 1.100.1 and SQLx 0.8.6.

```sh
cd backend
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace          # unit tests; database tests are ignored
```

CI runs the same three on every pull request.

Development builds carry no debug info (see the `[profile.dev]` section of
`backend/Cargo.toml`): it keeps `target/` around 1.5 GB instead of about
6 GB. Set `CARGO_PROFILE_DEV_DEBUG=true` to get it back when debugging.

## Database tests

Tests that need PostgreSQL are marked `#[ignore]` and say why. With the
compose stack's database running:

```sh
docker compose -f docker/compose.dev.yml up -d db
cd backend
TEST_DATABASE_URL=postgres://tagwise:tagwise@localhost:5453/tagwise_register \
  cargo test -p tagwise-register --test register_db -- --ignored --test-threads=1
```

Nine PostgreSQL tests cover concurrent issues, sequential and simultaneous
retries, stale edits, workspace isolation, scan classification and scoped
stock paging, including expiry boundaries and site-specific history.
All nine passed locally on PostgreSQL 15. The Redis checks also exercise
repair of missing rate-limit expiries. Run them against an isolated test
instance with `REDIS_URL=redis://localhost:6391 cargo test -p tagwise-shared middleware::rate_limit -- --ignored`.

## Identity and register together

`scripts/smoke-identity-register.mjs` checks the two services working as one
system. Two accounts sign in by one-time code. Only one of two concurrent
refreshes can rotate a session. One account creates a workspace in
register, the other gets 404 for it, and after the first signs out at
identity, register refuses the old token at once (the shared Redis denylist).
It runs against the gateway by default, or against the services directly:

```sh
docker compose -f docker/compose.dev.yml up -d db redis
# start identity (OTP_DEV_ECHO_ENABLED=true) and register with the compose
# file's environment, pointed at localhost:5453 and localhost:6391, after
# running each binary's `migrate`; then:
TW_IDENTITY_URL=http://127.0.0.1:8281 TW_REGISTER_URL=http://127.0.0.1:8282 \
  node scripts/smoke-identity-register.mjs
```

The direct smoke test passed 15 of 15 locally on 31 December. The
[launch checks](LAUNCH.md) also exercise the counter using a test proxy.

## Running a service on its own

Each service reads its configuration from the environment (see its
`config.rs`). The compose file (`docker/compose.dev.yml`) is the reference
for a working set of values. A service refuses to start while migrations are
pending; run `<binary> migrate` first.

```sh
cargo run -p tagwise-register -- openapi   # prints the OpenAPI document, needs nothing
```
