# Stock counter launch acceptance

**31 December 2026 · Release candidate.** The tested path is inventory
management in a connected browser. A full public launch remains on hold.

## What a counter operator can do

1. Sign in with an email code. Choose a store or create one. A new store
   starts with one site called Main store.
2. Use Add item to enter the SKU, unit, reorder point and optional barcode,
   batch and expiry. Use a distinct SKU for each batch at the same site.
   Start at zero and record the first receipt with Receive.
3. Use **Show stock** to find lines at or below their reorder point.
   Expired and expiring views include positive balances only. Expiring
   covers today through day 60 using the till's local date. Verify its clock.
4. Scan with an Enter-terminated scanner, type a code or open the camera.
   Search clears the filter so it can find every matching batch at the site.
   Check the site, unit, batch and expiry. Select the correct row when
   several batches share a barcode. Confirm the adjustment separately.
5. Wait for the confirmed balance. After a lost acknowledgement, use
   **Retry movement**. This submits the original movement once if the
   server missed it, or reads the current balance if it already committed.
   A later receipt or issue by another operator can change that balance.
6. If you reload, use the **same tab, operator and store** to review and
   retry the unconfirmed movement. The counter never submits on reload.
   Closing the tab or clearing session storage can lose this recovery
   information. Check Activity and reconcile with a supervisor before
   re-entering an uncertain change. Activity shows the 25 most recent
   stock entries for the selected site. There is no offline queue.
7. Sign out before handing over the device. Do not share a login.

The [41-second walkthrough](../public/film/tagwise.mp4) uses invented
pharmacy records. It follows 24 boxes in batch A208, issues two, loses
the response after commit and retries. Activity records one issue. The
phone and till views both show 22 remaining.

## Evidence and acceptance gates

| Area | Evidence | Before live use |
| --- | --- | --- |
| Inventory | Nine PostgreSQL tests, including concurrent issues, repeated keys, cross-workspace isolation and 25-row searches | Reconcile a representative opening inventory, two operators and several batches sharing a barcode |
| Sign-in | 15 direct smoke checks and Chromium verification of two-tab sign-out during refresh using development codes | Validate actual mail, TLS proxy, role provisioning and expiry on a shared till |
| Resource use | Entry JavaScript fell from 71.51 to 56.07 kB gzip locally. 64 MiB V8 old-space limit, GPU disabled, 4× CPU throttle during issue. About 3.2 MB of live JS after reload and forced collection on a five-row store | Measure total browser and OS memory, latency and stability over a full shift with the largest expected store on the slowest actual terminal |
| Touch | 800 × 600 action visibility, 1024 × 768 workflow, phone and wide captures at 390 and 1440 px in both themes. Mocked two-site tests checked controls at 44 px or more from 320 to 1440 px | Verify physical touch accuracy, scanner focus and on-screen keyboard |
| Accessibility | Axe WCAG A/AA checks on sign-in, inventory and dark phone detail | Screen-reader session and full keyboard-only workflow |
| Camera and paper | Synthetic camera feed decoded by ZXing. All three URLs decoded from a rendered A4 PDF with ZBar | Scan the printed sheet on Android and iOS, test actual shop barcodes and printer margins |
| Operations | Compose guard, CI and [deployment procedure](DEPLOY.md) | Restore rehearsal, alerts, real deployment, incident owner, rollback test and independent review |
| Broader register | Assets, labels, Excel import, counts, people and maps remain in the separate sample workspace | Complete TW-15 before representing these as shared live workflows |

The heap result describes one JavaScript runtime. It excludes rendering,
camera buffers and the operating system. It sets no minimum RAM specification.
The counter does not handle payments, enforce dispensing policies or provide
a complete pharmacy system.

## Reproduce

See the `register-db` job in [CI](../.github/workflows/ci.yml) for a clean
setup with PostgreSQL 15, Redis 7, identity on 18281 and register on 18282.
Use development services only. The test creates disposable accounts and stores.

```sh
npm ci
VITE_API_URL=/api npm run build
CHROME_BIN=/usr/bin/chromium npm run test:counter
pdftoppm -scale-to 1600 -singlefile -png test-results/counter/labels.pdf test-results/counter/sheet
zbarimg -q --raw test-results/counter/sheet.png
```

The last two commands require Poppler and ZBar. Expect MCT-00001 through
MCT-00003. Browser evidence is written under ignored `test-results/counter/`.

## Research and file inventory

- [Counter research and test cases](reference/counter-feature-research.md) cover repeated scans, retry recovery, batch selection and decoder reuse.
- Product origin and the pharmacy workflow are in the [README](../README.md).
  [Design](DESIGN.md), [architecture](../ARCHITECTURE.md), the [decision records](adr/README.md)
  and [provenance](../PROVENANCE.md) describe design choices and code origins.
  The physical acceptance criteria above remain unverified. No customer
  research or hardware benchmark is implied.
- The [work orders](WORK_ORDERS.md) and [handoff](HANDOFF.md) track scope.
  See [backend](BACKEND.md), [monitoring](OBSERVABILITY.md),
  [security](../SECURITY.md) and [OpenAPI](reference/openapi.json) for operational details.
- Both working trees started clean. The marketing worktree at c235c06
  was already merged into the base at 26987e3. No untracked user files
  needed recovery. Leave ignored worktrees, dependencies, build outputs,
  generated documentation mirrors and browser test output out of commits.
- The opening GitHub review found zero open issues and 21 dependency PRs.
  The SQLx change uses #32 and the web toolchain supersedes #30. Other
  dependency updates need separate review, including grouped updates that
  overlap this branch. No unrelated PRs were merged.
