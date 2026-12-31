# Tagwise

**Stock counter · release candidate** · [Watch the 41-second walkthrough](public/film/tagwise.mp4) · [Launch checklist](docs/LAUNCH.md)

Sign in at `/counter` to receive deliveries, check batches and expiry dates,
issue stock and review movements. The counter runs in a browser on a till or
phone. It requires a connection to the identity and register services.
It tracks inventory only. Payments and checkout are outside its scope.

The separate **sample workspace** at `/app` demonstrates asset labels,
imports, stock-takes and maps with invented records in browser storage.
Do not enter business data there. No production deployment has been verified.

## Why Tagwise exists

Tagwise started with a pharmacy problem in my own family. My sister needed a
practical way to track expiry dates, batches and bulk stock coming into the
pharmacy, but the usual options bundled those basics into a paid point-of-sale
subscription, separate extensions and a dedicated desktop setup. A spreadsheet
was familiar and flexible, but it did not provide scanning, shared stock-takes,
history, roles or reliable warnings before stock expired.

The product keeps the parts people already understand—an Excel-like table,
saved views, filters, bulk selection, and Excel/CSV import and export—then adds
QR and barcode scanning, printable labels, batch and expiry fields, expiring
stock alerts, stock movement history, multi-person counts and site maps. It is
built as a browser application so a retailer, pharmacy, school, clinic or
office can use the devices it already has instead of installing a dedicated
desktop client.

The long-term goal is an open-source alternative to recurring POS and add-on
fees. The repository is public today, but it is still **all rights reserved**;
an open-source licence must be selected before the project can truthfully be
called open source.

The [work orders](docs/WORK_ORDERS.md) track the remaining device and
operational checks. See [deployment](docs/DEPLOY.md) for the gateway build.

## Screens

Sample workspace screens in light and dark, captured from the running app with
`npm run screenshots` (desktop 1440 × 900; phone 390 × 844 at 2x).

| | Light | Dark |
| --- | --- | --- |
| The public page | ![The public page: the headline, the Open the app button and a large capture of the home screen in a window frame](public/screens/landing-light.webp) | ![The public page in the dark theme: the headline, the Open the app button and the home screen capture](public/screens/landing-dark.webp) |
| Home | ![Home: items overdue and due back, low stock, a stock-take in progress, assets by site and recent activity](public/screens/dashboard-light.webp) | ![Home in the dark theme, with the floating theme button in the bottom right corner](public/screens/dashboard-dark.webp) |
| The register | ![The register: saved views as a segmented control, search, filter and column buttons, and a table of 126 assets](public/screens/register-light.webp) | ![The register in the dark theme, with status pills and custodians in the table](public/screens/register-dark.webp) |
| An asset and its QR label | ![An asset page: details, who has it and that it is overdue, its QR label with a print button, and comments](public/screens/asset-light.webp) | ![An asset page in the dark theme; the QR label stays black on white so it scans](public/screens/asset-dark.webp) |
| Scan | ![Scan: a scanned asset with check-in, move and count actions, and sample codes to try](public/screens/scan-light.webp) | ![Scan in the dark theme, after scanning a laptop's tag](public/screens/scan-dark.webp) |
| Labels | ![Labels: seven assets chosen and their QR labels laid out three across on an A4 sheet](public/screens/labels-light.webp) | ![Labels in the dark theme; the A4 sheet stays white](public/screens/labels-dark.webp) |
| The import check | ![The import check: problem rows marked cell by cell, with counts of rows ready, rows with errors and rows already in the register](public/screens/import-light.webp) | ![The import check in the dark theme, showing the Problems view](public/screens/import-dark.webp) |
| A stock-take | ![A stock-take board: 14 of 22 found, progress by room, a live feed of scans and the items still to find](public/screens/count-light.webp) | ![The stock-take board in the dark theme](public/screens/count-dark.webp) |
| Sites | ![Six sample sites on a map of Botswana, with a list of each site's assets, items out and stock](public/screens/sites-light.webp) | ![The sites map in the dark theme, with a dark basemap](public/screens/sites-dark.webp) |
| People and roles | ![People and roles: the sample member you act as, and the members with their roles and last activity](public/screens/people-light.webp) | ![People and roles in the dark theme, with the settings sections as a segmented control](public/screens/people-dark.webp) |

On a phone:

| The public page | Home | Register | Scan |
| --- | --- | --- | --- |
| ![The public page on a phone: the headline, the Open the app button and the home screen in a phone frame](public/screens/phone-landing-light.webp) | ![Home on a phone, with the floating tab bar and the theme button just above it on the left](public/screens/phone-home-light.webp) | ![The register on a phone: saved views as a segmented control and assets as cards](public/screens/phone-register-light.webp) | ![A scan result on a phone: the asset with its actions](public/screens/phone-scan-light.webp) |
| ![The public page on a phone, dark](public/screens/phone-landing-dark.webp) | ![Home on a phone, dark](public/screens/phone-home-dark.webp) | ![The register on a phone, dark](public/screens/phone-register-dark.webp) | ![A scan result on a phone, dark](public/screens/phone-scan-dark.webp) |

The screenshots are of the sample workspace: the trust, the people and every
figure are invented, and the app says so on screen. Each capture is saved as
WebP (used here and on the public page) and as JPEG (mirrored by the docs
site); every file is under 150 KB.

## What works and what remains

| Area | State |
| --- | --- |
| Register (assets and stock): saved views, filters, sort, columns, search, bulk selection | Works in the browser |
| Asset and stock pages: edit, check out and in, issue and receive, comments, history | Works in the browser |
| Shared editing | A stale edit is caught (version check) and you choose which version to keep. Shown working between two tabs |
| Live updates and presence | Sample tabs use BroadcastChannel. The counter refreshes on search, manual refresh and confirmed adjustments. |
| Simulated teammates | Sample members shown as present (dashed ring) and an optional simulated counter in stock-takes. Marked on screen and can be switched off |
| Scanning | Typed codes and handheld scanners work. Camera decoding (BarcodeDetector, with ZXing as the fallback) is built but **not yet tested on a real phone** |
| QR labels | A4 sheets of 18 and single labels render with working QR codes. **Not yet printed and scanned from paper** |
| Excel and CSV import | Works with the practice register: column matching, row checks, duplicates, problem report |
| Excel and CSV export | Built, with a formula guard. The files were not opened in a spreadsheet program during testing |
| Batch and expiry tracking | The counter filters low stock and in-stock batches that have expired or expire within 60 days. Search includes every batch at the selected site. The sample dashboard also highlights upcoming expiry. |
| Stock-takes | Works in the browser (tried with the simulated counter, typed scans, repeats and unknown codes). Updates between tabs use the same mechanism that was shown working for edits |
| Sites map | Works with an internet connection (OpenFreeMap tiles) |
| Roles | The register checks membership and role on every counter request. Sample roles affect only the sample interface. |
| Sign-in | Email code at `/counter`. Local and CI tests use development codes. Production email still requires verification. |
| Data storage | Counter stock and movements live in PostgreSQL. A pending movement can be recovered on reload in the same tab. Sample records stay in local storage. |

## Backend and operations

| Part | State |
| --- | --- |
| Services (shared, identity, register, notifications, media, ops) | **Tested**: formatting, clippy with warnings as errors, and 51 unit tests pass in CI |
| Register rules | Nine PostgreSQL tests cover simultaneous issues and retries, stale edits, isolation, scan classification, paging, expiry filters and site history. |
| API reference | **Real**: generated from the services' own OpenAPI documents (53 paths, 68 operations); a CI guard keeps the committed snapshot in step with the routes |
| Documentation site (`docs-site/`) | **Builds** in CI; not deployed |
| Development stack | The full development stack ran in October. The current browser checks use local identity and register services with a test proxy. |
| Monitoring | See [monitoring](docs/OBSERVABILITY.md) for the checks and gaps. |
| Identity and register | 15 smoke checks with development codes, including concurrent session refresh, workspace isolation and logout. |
| Delivery | Real email, SMS and push delivery still require live provider testing. |
| Web API | The counter calls identity and register with same-origin cookies. Other screens use the sample repository. |
| Register's outbox, notifications from register, live updates between devices | **Not wired** |
| Deployment | Counter Compose profile for external databases, Redis, mail and a TLS proxy. No production instance verified. |

Where the backend came from, measured line by line, is in
[PROVENANCE.md](PROVENANCE.md).

## Run it

Use Node 22.22.2 or a compatible newer version listed in `package.json`.
The commands below start the sample workspace.

```sh
npm ci
npm run dev        # http://localhost:5280
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Type-check and build the static site into `dist/` |
| `npm run preview` | Serve `dist/` on port 5281 |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript |
| `npm test` | Unit tests (Vitest) |
| `npm run check:names` | Name gate: fails if another of the owner's product names appears in the code |
| `npm run test:counter` | Test the connected build against local services. See [launch checks](docs/LAUNCH.md). |
| `npm run screenshots` | Captures the screenshots above from a running dev server, using the Edge already installed |
| `npm run check:openapi` | Checks that the API snapshot matches the services' routes |

The backend's commands (build, lint, tests, database tests) are in
[docs/BACKEND.md](docs/BACKEND.md); the documentation site's in
[docs-site/README.md](docs-site/README.md).

## How it is built

- **React 18, TypeScript, Vite.** A static single-page app; any static host can serve `dist/`.
- **Data access** uses `src/data/counter.ts` for bounded counter requests and `src/data/repository.ts` for the sample workspace.
- **Design tokens** in `src/theme/tokens.css`; components in `src/ui` and `src/app` read only those tokens. Light and dark are separate palettes; reduced motion and reduced transparency are honoured.
- **Route-level code splitting**, so the map, the spreadsheet library and the scanner fallback load only on the pages that need them.
- **Backend** (`backend/`): a Rust workspace of five services (axum, sqlx, PostgreSQL, Redis), each with its own database and migrations. See [ARCHITECTURE.md](ARCHITECTURE.md).
- **Docker** (`docker/`): a development stack behind an nginx gateway, and an observability stack.
- **Decisions** are recorded in [docs/adr](docs/adr/README.md); security in [SECURITY.md](SECURITY.md); how to contribute in [CONTRIBUTING.md](CONTRIBUTING.md).

## Deploy

Use the gateway profile for the counter. Vercel alone serves the sample. See
[docs/DEPLOY.md](docs/DEPLOY.md).

## Dependencies

| Package | Why | Licence |
| --- | --- | --- |
| react, react-dom | Interface | MIT |
| lucide-react | Icons | ISC |
| qrcode | QR codes on labels | MIT |
| jsbarcode | EAN-13 and Code 128 barcodes | MIT |
| @zxing/library | Barcode decoding where the browser has no BarcodeDetector | Apache-2.0 |
| xlsx (SheetJS Community Edition 0.20.3, from cdn.sheetjs.com) | Reading and writing Excel files | Apache-2.0 |
| maplibre-gl | The sites map | BSD-3-Clause |
| @fontsource-variable/schibsted-grotesk | Display typeface, self-hosted | OFL-1.1 |

Development only: TypeScript, Vite, Vitest, ESLint and its plugins, jsdom,
playwright-core (screenshots). The backend's crates are listed in
`backend/Cargo.toml` and the documentation site's packages in
`docs-site/package.json`. Map tiles come from
[OpenFreeMap](https://openfreemap.org) (free, no key), with data ©
OpenStreetMap contributors.

## Licence

Copyright (c) 2026 Mooketsi Vincent Magwaza. **All rights reserved.** There is
no licence file on purpose: no permission is granted to use, copy, modify or
distribute this code. Where the code came from is recorded in
[PROVENANCE.md](PROVENANCE.md).
