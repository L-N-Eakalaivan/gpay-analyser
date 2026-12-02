# GPay Analyser

Local-first personal finance analytics for **Google Pay statements** — a
**Windows desktop app** (React + Tauri) and an **Android app** (React Native),
sharing one categorisation engine, plus an optional **Python / FastAPI** server
for sync and reporting.

Import a GPay PDF, CSV or Excel export and immediately get categorised spending,
merchant analysis, monthly and yearly reports, budgets, duplicate detection and
recurring-payment detection — **without uploading anything anywhere**.

> **Privacy by construction.** No UPI PIN, OTP, card number, bank credential or
> GPay login is ever requested. The app only reads statement files *you* pick.
> No analytics, no telemetry, no cloud dependency.

---

## Download

Both builds live on the [Releases](../../releases) page. Everything is offline:
the desktop app never contacts the internet, and the Android app starts in
local-only mode.

### Android

| File | Size | Works on |
| --- | --- | --- |
| `gpay-analyser-1.0.0-android.apk` | ~63 MB | Android 7.0+ (API 24), arm64-v8a and armeabi-v7a |

1. Download the `.apk` on the phone (or copy it over USB).
2. Open it. Android asks to allow installs from your browser/file manager —
   allow it for that app only.
3. Install, then open **GPay Analyser**.

Installing over USB instead (recommended if you have `adb`):

```bash
adb install -r gpay-analyser-1.0.0-android.apk
```

> The APK is signed with the development keystore, which is what allows
> side-loading. It is not accepted by the Play Store; see
> [Signing for Play Store](#signing-for-play-store).

### Windows

| File | Size | Notes |
| --- | --- | --- |
| `GPay Analyser_1.0.0_x64-setup.exe` | ~51 MB | Recommended. Installs for the current user, no admin prompt |
| `GPay Analyser_1.0.0_x64_en-US.msi` | ~52 MB | For managed deployment / `msiexec` |

Requirements: Windows 10 or 11, x64. WebView2 is preinstalled on both; the setup
adds it if it is missing.

1. Run `GPay Analyser_1.0.0_x64-setup.exe`.
2. Choose the install folder (default: `%LOCALAPPDATA%\GPay Analyser`) and
   install. **No administrator rights are needed** — it installs per user.
3. The setup creates:
   * a **Start Menu** entry (`GPay Analyser`), and
   * a **desktop shortcut** (`GPay Analyser.lnk`), created by
     `desktop/src-tauri/windows/hooks.nsh` for every install mode.
4. Launch it from either shortcut. The bundled FastAPI sidecar starts on
   `127.0.0.1:8765` automatically — nothing else to install.

Uninstalling removes both shortcuts and the app; your data in
`%LOCALAPPDATA%\GPayAnalyser` is kept unless you delete it (use **Settings → Your
data → Delete everything** to erase it from inside the app).

The MSI installs the same binaries and creates the Start Menu entry; the extra
desktop shortcut comes from the NSIS setup.

---

## Features

### Import

* **GPay PDF** — desktop uses pdf.js, Android has a native PDF text extractor
  (pako) with no server round-trip.
* **CSV** — quoted fields, failed/declined rows, signed amounts, `1,23,456.78`
  Indian grouping.
* **Excel (.xlsx/.xls/.xlsm)** — SheetJS, sheet-by-sheet.
* Date formats handled: `12 Nov 2025`, `Nov 12, 2025`, `12/11/25`, ISO-8601.
* **Duplicate detection** — by UPI reference *and* by content fingerprint, so
  re-importing an overlapping statement never double-counts. Overlaps across
  statements are reported with the source statement ids.
* Statement originals are copied beside the database and kept with the
  statement, so a file can be reopened later.

### Categorisation

* ~60 merchant rules with alias resolution (`SWIGGY*ORDER`, `AMZN`, …), and a
  taxonomy read from `shared/categories.json`.
* Automatic income / expense / transfer classification (transfers are excluded
  from spend totals).
* Manual correction per transaction, plus **“remember this merchant”** which
  stores the choice and applies it to future imports.
* Custom categories (mobile groups over transactions; desktop via rules and
  categories) — rename, delete with confirmation, per-transaction overrides.

### Analysis

* Dashboard: net this month, money in/out, saved %, category mix donut, six
  month income-vs-spend trend.
* Monthly and yearly reports; weekday, daily and category trends.
* Merchant analysis: spend per merchant, transaction counts, share of total.
* Statement library: multi-file import, rename, descriptions, **nested groups**,
  colour-coded **labels**, search and filters.
* Selection analytics: select all / by date / by group / by label and compare
  sent, received, refunds, average, median, high and low, with category,
  merchant and daily/weekly/monthly breakdowns; statement and group comparison
  with % change.
* Advanced filters across date, type, amount range, category, merchant, free
  text, needs-review and recurring.
* **Recurring detection**: weekly, biweekly, monthly, quarterly and yearly
  cadences with predicted next charge.
* **Budgets**: per-category limits with healthy/watch/over states, month-end
  projection and suggestions.
* Exports: CSV, Excel and PDF on desktop; JSON backup sharing on Android.

### Interface

* Neutral **shadcn/ui “zinc”** design system; both apps read the same tokens, so
  they look like one product.
* Dark and light themes (chosen in Settings, not forced by the system).
* Monochrome accent — no coloured chrome competing with the category colours.
* Accessible defaults: labelled controls, 44 px touch targets, contrast-checked
  text, screen-reader roles on tabs and toggles.
* Offline everywhere. No spinners waiting on a network.

### Platform matrix

| Capability | Windows desktop | Android |
| --- | --- | --- |
| PDF / CSV / Excel import | ✅ | ✅ |
| Automatic + manual categorisation, merchant learning | ✅ | ✅ |
| Duplicate & overlap detection | ✅ | ✅ |
| Dashboard, trends, donut, merchant analysis | ✅ Recharts | ✅ SVG charts |
| Monthly / yearly reports | ✅ + PDF/Excel export | ✅ |
| Budgets with projection | ✅ | ✅ |
| Statement library, nested groups, labels | ✅ grid/list + drag-drop | ✅ library screen |
| Selection analytics & comparisons | ✅ | ✅ same engine |
| Recurring detection | ✅ | ✅ |
| Exports | CSV / XLSX / PDF | JSON backup share |
| Dark / light theme | ✅ | ✅ |
| Optional sync to your own server | ✅ | ✅ |
| Offline operation | ✅ | ✅ |

---

## How it works

```
shared/categories.json ──┬── shared/engine (TypeScript) ── desktop + Android
                         └── backend/app/engine (Python mirror, golden-tested)

desktop  → React + Tauri → loopback FastAPI sidecar → SQLite (Fernet-encrypted text)
Android  → React Native  → expo-sqlite (AES-256-GCM text) → optional sync to FastAPI
```

**Parity guarantee.** Both engines read the same rules file, and
`shared/fixtures/golden.json` (generated by the TypeScript engine) is asserted by
the Python suite. Transaction ids, fingerprints, merchants, categories,
confidences, summaries, monthly totals, category shares and recurring
predictions are compared field by field, so desktop, Android and server numbers
cannot silently diverge.

**Money is integer paise end to end.** Parsers convert once, at the edge; nothing
downstream does floating-point arithmetic on money.

Full detail: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) ·
API: [`docs/API.md`](docs/API.md).

---

## Repository layout

```
shared/
  categories.json                     taxonomy + keyword rules + merchant aliases
  fixtures/golden.json                canonical engine output (cross-language contract)
  fixtures/statements-golden.json     library/selection analytics parity fixture
  engine/                             TypeScript engine (parse → categorise → dedupe → analytics)
backend/
  app/main.py                         FastAPI app factory
  app/engine/                         Python mirror of the engine (pandas reporting)
  app/security.py                     PBKDF2, HS256 tokens, Fernet, log redaction
  app/services/library.py             statement files, groups, labels, dedupe
  app/routers/                        auth, statements, groups, labels, transactions,
                                      analytics, budgets, export, sync, data
  tests/                              102 tests incl. golden parity, API, security
  sidecar.py                          entry point bundled into the desktop installer
desktop/
  src/pages/                          Dashboard, StatementLibrary, StatementDetail, Groups,
                                      Labels, Analytics, Comparisons, Transactions,
                                      Merchants, Budgets, Reports, Settings
  src/lib/                            API client, local parser preview, formatting, filters
  src-tauri/                          Tauri v2 shell, sidecar launch, icons, capabilities
  src-tauri/windows/hooks.nsh         NSIS post-install desktop shortcut
mobile/
  App.tsx                             mobile shell (Home, Library, Activity, Budgets, Settings)
  src/screens/                        Dashboard, Library, Analytics, Transactions, Budgets, Settings
  src/lib/                            expo-sqlite, AES-GCM crypto, PDF extractor, sync client
  src/theme.ts                        shadcn tokens shared with the desktop CSS variables
  metro.config.js                     monorepo resolution for Metro
  tests/pdfText.test.ts               PDF extractor tests (no statement fixtures)
tools/make_icons.py                   generates the app icons (PNG + ICO)
docs/                                 architecture and API references
```

---

## Configuration

The apps need no configuration to run. These settings exist for the optional
server and for development.

### Backend / sidecar

| Variable | Default | Meaning |
| --- | --- | --- |
| `GPAY_DATA_DIR` | `%LOCALAPPDATA%\GPayAnalyser` | Where the SQLite database, its key file and stored statement files live |
| `GPAY_ALLOW_SYNC` | `1` | Set to `0` to disable the sync endpoints entirely (local-only server) |

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | readiness probe used by the desktop shell |
| `POST /api/auth/local` | device-local session, loopback only |
| `GET /docs` | interactive OpenAPI documentation |

The desktop shell probes `127.0.0.1:8765` and spawns the bundled sidecar when
nothing is listening. Data is stored under `%LOCALAPPDATA%\GPayAnalyser`.

### Desktop

`desktop/src-tauri/tauri.conf.json` holds the window, CSP, bundle targets and
installer settings:

* `bundle.targets`: `msi`, `nsis`
* `bundle.windows.nsis.installMode`: `currentUser` (no admin prompt)
* `bundle.windows.nsis.installerIcon` / `installerHooks`: installer icon and the
  desktop-shortcut hook

The CSP allows only `self`, `data:`/`blob:` images and the loopback API on
`8765`, so the window cannot load remote content even if a statement contained
it.

### Android

* Package id `com.gpayanalyser.mobile`, `minSdk 24`, `targetSdk 34`.
* Data lives in app-private storage (`expo-sqlite`); narrations and notes are
  encrypted with AES-256-GCM, key in Expo SecureStore (Android Keystore).
* **Settings → Optional sync** takes a server URL such as
  `http://192.168.1.5:8765` plus credentials. Leave it empty to stay local-only;
  the app then never opens a socket.
* `mobile/app.json → extra.syncUrl` pre-fills the sync field for a custom build.

---

## Optional sync

1. Run the server on the computer, reachable from the phone:

   ```bash
   GPAY_ALLOW_SYNC=1 python -m uvicorn app.main:app --host 0.0.0.0 --port 8765
   ```

2. Phone → **Settings → Optional sync** → enter URL, email and password →
   **Create account** on the first device, **Sign in** on the second.
3. `POST /api/sync/push` uploads local rows, `GET /api/sync/pull?since=…` returns
   rows changed since the cursor. Conflicts resolve last-write-wins per id;
   deletions are tombstones, so a deleted row cannot reappear from an offline
   device.

Android 9+ blocks cleartext HTTP. Use a TLS reverse proxy, or for a trusted LAN
test build only add `expo-build-properties` with
`android.usesCleartextTraffic: true`. **Never expose an unencrypted instance to
the internet.**

---

## Build from source

### Prerequisites

| Tool | Version | Needed for |
| --- | --- | --- |
| Node.js | 20+ / 22 | engine, desktop, mobile |
| Python | 3.11+ | backend, tests |
| Rust + Cargo | 1.77+ | Windows installer only |
| Visual Studio Build Tools (C++ workload) | 2022 | Tauri / Windows build |
| WebView2 | evergreen | desktop runtime |
| JDK | 17 or 21 | Android build (Expo SDK 52 / Gradle 8.10 reject newer) |
| Android SDK | Platform 35 + Build-Tools 35 | Android build (NDK 26.1 and CMake download on first run) |

```bash
npm install          # workspaces: shared/engine, desktop, mobile
npm run build:engine # tsc → shared/engine/dist (required by Vite and Metro)
```

### Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate      macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python -m uvicorn app.main:app --port 8765
```

Quick check with one of your own exports (no statement files ship with this
repository, real or synthetic):

```bash
curl -X POST http://127.0.0.1:8765/api/auth/local
curl -H "Authorization: Bearer <token>" \
     -F "file=@/path/to/your-statement.csv" -F "account=GPay" \
     http://127.0.0.1:8765/api/statements/import
```

### Desktop

```bash
cd backend && python -m uvicorn app.main:app --port 8765   # terminal 1
cd desktop && npm run dev                                  # terminal 2 → http://127.0.0.1:1420
```

`npm run tauri dev` gives the real desktop window instead of the browser tab.

### Windows installer

```bash
# 1. Build the FastAPI sidecar (inside backend's venv)
pip install pyinstaller
pyinstaller --noconfirm --onefile --name gpay-analyser-backend ^
  --distpath desktop/src-tauri/binaries ^
  --add-data "shared/categories.json;shared" ^
  backend/sidecar.py

# 2. Tauri expects a target-triple suffix
mv desktop/src-tauri/binaries/gpay-analyser-backend.exe ^
   desktop/src-tauri/binaries/gpay-analyser-backend-x86_64-pc-windows-msvc.exe

# 3. Package
cd desktop
npm run tauri:build
# → src-tauri/target/release/bundle/nsis/GPay Analyser_1.0.0_x64-setup.exe
# → src-tauri/target/release/bundle/msi/GPay Analyser_1.0.0_x64_en-US.msi
```

The icons in `desktop/src-tauri/icons/` are generated from
`mobile/assets/icon.png` by `tools/make_icons.py`, so both apps carry the same
mark. If you replace an icon while `target/` already exists, delete
`desktop/src-tauri/target/release/build/gpay-analyser` before rebuilding — Tauri
caches the embedded Windows icon resource.

### Android

```bash
npm run build:engine                         # once, from the repo root
cd mobile
npx expo prebuild --platform android         # generates android/ with the package id
npx expo run:android                         # debug build onto a device/emulator

# release APK (self-contained, no Metro server needed)
cd android && ./gradlew assembleRelease \
  -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
adb install -r app/build/outputs/apk/release/app-release.apk
```

`mobile/metro.config.js` points Metro at the workspace root so the hoisted
`node_modules` and `shared/categories.json` resolve inside the bundle — without
it the Android bundle fails to build.

#### Signing for Play Store

The release build is signed with the generated debug keystore, which is fine for
side-loading but not accepted by Google Play. Create your own keystore and point
`signingConfigs.release` in `android/app/build.gradle` at it:

```bash
keytool -genkeypair -v -keystore gpay-analyser.jks -keyalg RSA \
        -keysize 2048 -validity 10000 -alias gpay
```

Keep that keystore and its passwords out of version control — the repository
ships no keystores, no `.env` files and no databases.

---

## Tests

```bash
npm run test:engine      # shared TypeScript engine — 26 tests
npm run test:backend     # backend — 102 tests (uses backend/.venv)
cd mobile && npm test    # PDF extractor unit tests (inputs built in memory)
```

```bash
cd shared/engine && npx tsc --noEmit
cd desktop && npx tsc --noEmit
cd mobile && npx tsc --noEmit
```

Coverage by area:

* **Parsing** — GPay CSV (quotes, failed rows, signed amounts), stacked and
  single-line PDF layouts, Excel rows, Indian number grouping, four date
  formats, invalid dates.
* **Categorisation** — merchant rules, aliases, income vs transfer, unknown
  merchants, learned overrides.
* **Duplicates** — identical same-day payments both kept, re-import detected by
  reference and by fingerprint, within-list dedupe.
* **Calculations** — integer-paise summaries, transfer exclusion, monthly
  totals, category shares.
* **Filters** — every dimension, combinations, facets, sorting.
* **Recurring** — monthly detection, ignored one-offs, biweekly cadence.
* **Budgets** — healthy/watch/over thresholds, projections, suggestions.
* **API** — auth, token tampering, import/dedupe, merchant learning, budgets,
  analytics, xlsx/pdf exports, backup/restore/delete, sync, per-user isolation,
  local-only sync refusal, encrypted columns at rest.
* **Security** — PBKDF2, JWT signing/expiry, Fernet round-trip, log redaction.
* **Statement library** — stored originals, rename/description, nested groups
  (reparent on delete, cycle rejection), labels, bulk actions, cross-statement
  duplicate accounting, comparison, exports, per-user isolation.
* **Parity** — the Python engine reproduces both TypeScript golden fixtures.

---

## Security design

| Concern | Implementation |
| --- | --- |
| Credentials | None. No UPI PIN, OTP, card or bank password is requested anywhere |
| Account access | None. Only user-selected statement files are read |
| Data at rest (server / desktop) | Fernet (AES-128-CBC + HMAC-SHA256) on narrations and notes; key file `0600` beside the DB |
| Data at rest (Android) | AES-256-GCM via `@noble/ciphers`; key in Expo SecureStore |
| Passwords | PBKDF2-HMAC-SHA256, 240k iterations, per-user salt |
| API auth | HS256 JWT signed with an installation key, 7-day expiry, no third-party issuer |
| Transport | Loopback by default; TLS required for any remote use |
| Logging | Redaction filter removes narrations, UPI handles, amounts and long numbers |
| Data sharing | None. No analytics SDK, no ads, no telemetry |
| Portability | JSON backup, Excel/CSV/PDF export, destructive delete + UI |
| Network policy (desktop) | CSP restricted to `self` + loopback API |

Threat model and limitations: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#threat-model-notes).

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Desktop: “local finance service is not running” | Start uvicorn on port 8765 or rebuild the sidecar; check `%LOCALAPPDATA%\GPayAnalyser` is writable |
| Installed desktop app closes instantly | Check the sidecar binary exists in the install folder; reinstall from the release installer |
| “No transactions recognised” on a PDF | The PDF has no text layer (a scan). Export CSV/XLSX from GPay instead |
| PDF import works on desktop but not Android | Mobile uses its own extractor; import on desktop and sync |
| `npm run dev` fails resolving the engine | Run `npm run build:engine` (the `predev` hook does it automatically) |
| Android can’t reach the server | Use HTTPS or enable cleartext for a trusted LAN build; confirm the phone and computer share a network and the port is open |
| Android install blocked | Allow “install unknown apps” for the app you opened the APK with, then retry |
| Windows SmartScreen warning | The installer is unsigned; choose **More info → Run anyway**, or sign it with your own certificate |
| Duplicate-looking transactions | Both were kept because they are genuinely different payments; delete one manually |
| Old purple/blue icon after reinstall | Windows caches shortcut icons; delete and recreate the shortcut, or sign out/in |

---

## Known limitations

* **Scanned PDFs need OCR.** No OCR engine ships; the parser says so instead of
  inventing rows.
* **PDF layout coverage.** GPay and common bank layouts are handled; unusual
  layouts may need a CSV export.
* **Builds are unsigned** — the APK uses a development keystore and the Windows
  installers carry no code-signing certificate. Both are fine for side-loading
  and personal use; both need real signatures for store distribution.
* Single currency (INR) by design.
* The desktop loads up to 10,000 transactions into memory for instant filtering;
  beyond that, filtering should move server-side.
* Sync is last-write-wins per row, not mergeable (there is no per-field merge or
  conflict UI).

---

## Licence & attribution

Third-party libraries keep their own licences: React, Recharts, Tauri, FastAPI,
pandas, pdf.js, SheetJS, pako, `@noble/ciphers`, Expo, Radix UI, Tailwind CSS.
