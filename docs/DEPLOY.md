# Deploying Tagwise

## Choose the build

The stock counter needs the web client, identity, register, two PostgreSQL
databases, shared Redis, an email sender and HTTPS on one origin. The
production profile in `docker/compose.prod.yml` runs the web client, two
services, migration jobs and gateway. It expects managed data stores and
an external TLS proxy. It does not run on the till. The till needs a
browser with session storage and a connection. Use a current browser with
Web Locks and BroadcastChannel on a shared terminal. They coordinate
cookie changes and sign-out between tabs. Validate the exact browser build
before deploying. Use one counter tab per operator.

The full development stack uses **development codes and placeholder secrets**.
Keep it on localhost. Start it with
`docker compose -f docker/compose.dev.yml up -d --build`. Open
`http://localhost:5290/counter`. Development identity returns a code in
the OTP request response instead of sending mail. Automated browser tests
consume this field only on isolated test services.

For a **sample-only preview** on Vercel, import the public GitHub repository
using its root directory and `vercel.json`. Leave `VITE_API_URL` unset.
The preview supports deep links to the local sample and the walkthrough.
A standalone static host does not provide counter services.

## Counter release procedure

1. Rehearse on an isolated host with disposable data. Provision separate
   PostgreSQL databases for identity and register, with permission to run
   their migrations, and a shared private Redis instance. Use dedicated
   credentials per environment. Verify the mail sender with the provider.
   Check that the Redis service supports EVAL with INCR, TTL and EXPIRE.
   The rate limiter logs a warning and allows requests on Redis errors.
2. Inject the following runtime values using the deployment secret store.
   Keep the deployment environment out of source control, images and logs.
   Docker operators can inspect container environment values.

| Input | Value |
| --- | --- |
| `TW_REVISION` | Reviewed commit SHA, also used to tag the images |
| `TW_ORIGIN` | Exact public HTTPS origin without a path or trailing slash |
| `TW_IDENTITY_DB`, `TW_REGISTER_DB` | PostgreSQL URLs for the two databases |
| `TW_REDIS_URL` | Redis URL reachable only from the private service network |
| `TW_JWT_SECRET`, `TW_INTERNAL_TOKEN` | Independent random secrets, at least 32 bytes each |
| `TW_MAIL_KEY`, `TW_MAIL_FROM` | Resend key and verified sender address |

3. Snapshot both databases, record the prior revision and verify a restore
   into isolated databases. Run these commands from the repository root.

```sh
docker compose -f docker/compose.prod.yml config --quiet
docker compose -f docker/compose.prod.yml build identity register web gateway
docker compose -f docker/compose.prod.yml up -d --no-build
docker compose -f docker/compose.prod.yml ps -a
curl --fail http://127.0.0.1:5291/gw-health
```

4. Verify both migration jobs exit successfully and all four services are
   healthy. The web image bakes in `VITE_API_URL=/api`. Point the host's
   TLS proxy to `127.0.0.1:5291`, preserve Host and overwrite
   `X-Forwarded-Proto` with `https` and `X-Real-IP` with the peer address.
   Disable caching of API responses. Never forward user-supplied values
   for those headers. The gateway keeps other services and metrics private.
5. Before directing users to this deployment, complete the checks in
   [Launch acceptance](LAUNCH.md). Verify delivery with a controlled mailbox
   and confirm the OTP response has no development code. Test a refresh
   after the access cookie expires and verify logout on the shared device.
   Record the revision, host, date and result for each check.

## Recovery

If a check fails, keep public traffic off the new revision. Preserve logs
and request IDs without codes, cookies or credentials. Stop new writes
before investigating balances. For a compatible schema, select the previous
image revision and recreate the four long-running services with
`--no-build --no-deps`. For an incompatible schema, restore into separate
databases first, reconcile movements after the snapshot and verify balances
before switching over. Never replay unconfirmed movements with fresh keys.
Repeat sign-in, stock and logout checks before reopening.
