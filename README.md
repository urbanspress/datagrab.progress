# DataGrab

![Built with GRAB v1.1.0](docs/badges/built-with-grab.svg)
![Powered by Grex JS v1.0.0](docs/badges/powered-by-grex-js.svg)
![GRAB Ecosystem Step 6 — DataGrab](docs/badges/ecosystem-step-6.svg)
![Release v1.5.0](docs/badges/release-v1.5.0.svg)

**DataGrab** is the native desktop vibe-coding IDE, local `Grisp` (`grab.exe`) multi-worker supervisor, `grabman v1.0.0` workspace manager, Unified **`Grex AI`** Adaptive Reasoning studio, and Step 5 Fleet / DB Explorer / DNS / Author Workbench for **Step 6 of the Post-1.0 GRAB Ecosystem**.

DataGrab accepts `GREX_DESK_` settings for the local daemon, browser origins, Radar and CMS connections, tool locations and master key. Existing `GROXY_DESK_` names remain supported. Keep the existing master key value when migrating encrypted profiles.

- **Local release candidate** `v1.6.0` introduces the DataGrab name, a connection drawer, table tabs, and six themes. Start with the [DataGrab walkthrough](docs/releases/pdf/DataGrab-v1.6.0-Guide.pdf), [release notes](docs/releases/pdf/DataGrab-v1.6.0-RELEASE-NOTES.md), and [roadmap](docs/ROADMAP.md).
- **Published release** `v1.5.0` is available under the Groxy Desk name. See the [changelog](CHANGELOG.md).
- **Built Strictly Upon Frozen Baselines:** `GRAB v1.1.0`, `Grex JS v1.0.0`, `GrabLab CMS v1.0.1`, `Grex Theme Builder v1.0.0`, `Groxy AI v1.0.0`, `grabman v1.0.0`, `Grabtaculous v1.1.0`, and `Gashboard v1.0.0` (with optional `Groxy AI v1.8.0` Bestseller Radar & `GrabLab CMS v1.4.0`/`v1.5.0` draft handoff).
- **Development Repo (`origin`):** `https://github.com/urbanspress/datagrab.progress`
- **Production Release Repo (`stable`):** `https://github.com/urbanspress/datagrab.stable`

---

## Key Features (`v1.4.2` — Compact Database Studio)
- **Saved Connection Profiles & Tabbed Modal (`GET/POST/DELETE /api/db/connections`, `<dialog id="desk-db-conn-dialog">`):** Compact **`CONNECTIONS`** manager in `#desk-db-sidebar` (`+ New Connection`, 1-click pinned SSH tunnel + schema load, Edit, Disconnect, Delete) backed by non-secret `localStorage` caching and `AES-256-GCM` (`v1:...`) encrypted `stateDir/db-connections.json` storage, paired with a tabbed **`General` | `SSH Tunnel`** connection dialog.
- **Collapsible Left Rail Sidebar & Focused Schema Tree:** Clicking the active left-rail icon (`#desk-tab-database`, `#desk-tab-code`) toggles the sidebar open/collapsed; the lower 75% of `#desk-db-sidebar` is dedicated to `Search in tables, views...` -> schema namespace (`public (N)`) -> clickable tables/views/triggers with row-count badges.
- **Edge-to-Edge Excel-Style Spreadsheet Grid & Sub-Tab Switcher:** Clean DbGate sub-tabs (**`Data`** | **`Structure`** | **`SQL Query`** | **`ER Diagram`** | **`Export & Diff`**) + single-line toolbar, default full-height `.desk-grid-table` with sticky row-number gutter, two-row sticky headers (column names + types and per-column live filter inputs), `1px` borders, `28px` rows, alternating shading, `tabular-nums`, and click/double-click cell edit (`ADR-025c`).
- **Collapsed-by-Default Safety Inspector (`#desk-db-inspector`):** Starts at `0px` (`data-collapsed="true"`) so the grid fills full width, auto-opening on cell edit (`ADR-025c`) or **`Write SQL / Snapshot Guard`** (`GROXY-SAFE-001`).

## Key Features (`v1.3.0` — VS Code / DbGate / Coolify High-Density `100vh` Desktop IDE Shell)
- **Locked `100vh` High-Density IDE Shell & Dark Obsidian / Clean Light Palettes (`public/desk/desk.css`, `public/desk/theme.js`):**
  - Zero outer document scroll (`height: 100vh; max-height: 100vh; overflow: hidden;` on `html, body, #desk-root`), Dark Obsidian (`#0f1115` / `#181b20`) and Clean Light (`#f8fafc` / `#ffffff`) WCAG AA palettes (`>= 4.5:1` text, `>= 3.0:1` UI), `1px solid var(--grex-border)` hairline pane dividers, and compact `26px–28px` monospace form controls.
- **Five Coordinated IDE Chrome & Studio Layers (`Pure Grex JS v1.0.0`, `divCount === 0`, `innerHTMLWriteCount === 0`):**
  - **`32px` Top IDE Menu & Command Bar (`#desk-header`):** Application `<nav role="menubar">` (`File`, `Edit`, `View`, `Database`, `Browser`, `Tools`, `Help`), centered `#desk-command-search` (`Ctrl+K`), workspace badge, `#desk-host-status-badge` (`#desk-connection-badge`), and `#desk-theme-toggle`.
  - **`48px` Far-Left Vertical Activity Icon Rail (`#desk-activity-rail`):** Crisp `grab-ide-icons` SVG navigation buttons via Pure Grex JS `Icon` (`#desk-tab-code`, `#desk-tab-database`, `#desk-tab-browser`, `#desk-tab-grex`, `#desk-tab-fleet`, `#desk-action-settings`, `#desk-action-shortcuts`) with WAI-ARIA keyboard navigation and `#studio=database|browser|code` + `sessionStorage` persistence.
  - **Locked Main Stage (`.desk-stage-locked`):** Database Studio (`240px` `#desk-db-sidebar` with `#desk-db-object-filter`, `28px`-row `.desk-grid-table` with `tabular-nums`, `280px` `#desk-db-inspector`), Browser & Radar (`50/50` split pane), and Code & Grex Studio (3-pane workbench with Coolify-density Server & Fleet tools and Unified `Grex AI`).
  - **`24px` Pinned Bottom IDE Status Bar (`#desk-status-bar`):** Live `#desk-status-db`, `#desk-status-ssh`, `#desk-status-safety`, `#desk-status-grisp`, and `#desk-status-adr025c`.

## Key Features (`v1.2.0` — 3-Tab Dedicated Workspace Studio)
- **Sticky Top 3-Tab Workspace Switcher & Offline `Urbanist` Typography (`Database Studio` | `Browser & Radar` | `Code & Grex Studio`):**
  - Sticky `.desk-header` with locally bundled `Urbanist` (`.woff2`) UI typography (zero external CDN requests), Light/Dark WCAG AA (`>= 4.5:1`) toggle, wrapping `ArrowLeft`/`ArrowRight` + `Home`/`End` WAI-ARIA tablist navigation, and strictly allowlisted `#studio=database|browser|code` URL hash + `sessionStorage` persistence (`browser_policy.go` fragment-aware IPC).
- **Tab 1 — `Database Studio` (DbGate 3-Pane Full-Height Workspace):**
  - Saved/active `PostgreSQL`, `MariaDB`, and `SQLite` connections + expandable `Tables`/`Views`/`Triggers` schema tree on the left; focused action toolbar + multi-tab autocomplete SQL editor over spreadsheet-style data grid in the center; `ADR-025c` exact-decimal row/cell editor + `GROXY-SAFE-001` snapshot guard & approval drawer on the right.
- **Tab 2 — `Browser & Radar` (Full-Height 50/50 Split Pane):**
  - Isolated WebView2 allowlisted browser with live `GRAB-E402` origin-lock badge on the left; Bestseller Radar niche explorer, `BRAND-DNA.md` organization prefill preview, and separately approved `GrabLab CMS` draft handoff (`status_enforced: "draft"`) on the right.
- **Tab 3 — `Code & Grex Studio` (Clean 3-Pane Vibe-Coding Studio):**
  - Confined workspace explorer, `grabman v1.0.0` tools, and collapsible `Grisp` / Step 5 / DNS / Author accordions on the left; `.grab`/`.html` workbench + responsive `Grex` preview canvas in the center; Unified `Groxy AI` co-pilot, 22-rule audit scorecard, and Pre-Mutation Snapshots on the right.

## Key Features (`v1.1.0`, `v1.0.1` & `v1.0.0` GA)
- **NGINX `1.30.6` (`http2 on;`) & `GRAB v1.1.0` `--trusted-proxy` Edge Alignment (`v1.0.1` / `GROXY-DESK-SPEC-101.md`):**
  - Updated `renderEdgeHTTPSConfig` in `internal/dns/dns.go` to emit `listen 443 ssl;`, `listen [::]:443 ssl;`, `http2 on;`, and the complete `Host` / `X-Real-IP` / `X-Forwarded-For` / `X-Forwarded-Proto` / `X-Forwarded-Host` header tuple for seamless compatibility with **Grabtaculous `v1.1.0`** official `nginx.org` NGINX `1.30.6`.
- **Branded Windows Inno Setup 6 Installer (`dist/Groxy-Desk-Setup-1.0.1.exe` / `installer/groxy-desk.iss`):**
  - Flicker-free modern Windows `.exe` installer (**never `.msi`**) deploying `groxy-desk.exe`, `groxy-deskd.exe`, side-by-side `bin/grab.exe` (`v1.1.0`) + `bin/grabman.exe` (`v1.0.0`), Pure `Grex JS v1.0.0` web assets, and `Groxy-Desk-v1.0.1-Guide.pdf` under `{localappdata}\Groxy Desk` (`PrivilegesRequired=lowest`, zero mandatory UAC elevation), while strictly preserving user workspaces, encrypted vaults (`v1:...`), and `GROXY-SAFE-001` Pre-Mutation Snapshots on upgrade or uninstall.
- **Pre-`v1.0.0` 7-Layer Audit Sign-Off & Frozen Contracts (`specifications/GROXY-DESK-SPEC-100.md`):**
  - Freezes all **55 HTTP paths (57 route handlers)** on `127.0.0.1:9490`, all **13 unified `grab mcp` tools**, and the complete error taxonomy (`GRAB-E401`, `DESK-E101`, `DESK-E301`–`DESK-E304`, `DESK-E403`, `DESK-E405`, `DESK-E406`, `DESK-E409`, `DESK-E422`, `DESK-E501`–`DESK-E503`), including clean Ollama child-process teardown in `(*Server).Shutdown` and pre-token `DESK-E303` DNS email re-verification + explicit `SPF`/`DKIM`/`DMARC` protection.

## Key Features (`v0.3.0`)
- **Step 5 Fleet & `grabtaculous` Bridge (`internal/fleet/`):** Connects over `known_hosts`-pinned SSH (`SHA256:...` fingerprint verification — `403 DESK-E405` on mismatch, zero `InsecureIgnoreHostKey`, zero public VPS admin portals) to remote `grabtaculousd` (`127.0.0.1:9440`), integrates `grabman` (`doctor`, `solve --verify`, `Site DNA` validation `422 DESK-E302`), and enforces `--read-only` non-root `@sha256` deployments behind single-use `approval_token` + SHA-256 Pre-Deploy Snapshot (`snap_deploy_*`) rollback.
- **Encrypted `127.0.0.1` SSH Database Tunnels & Visual DB Explorer (`internal/dbstudio/`):** Manages up to 8 concurrent `127.0.0.1:15432–15439` SSH tunnels (`409 DESK-E409`) for PostgreSQL/MariaDB plus confined local SQLite (`GRAB-E401`), paginated browsing (`<= 100` rows/page) with exact `ADR-025c` base-10 wire strings, strict read-only SQL default (`403 DESK-E406` on writes), and Pre-Mutation Snapshot (`snap_db_*`) gated writes/rollbacks.
- **Namecheap `AES-256-GCM` Vault & Domain -> DNS -> Auto-HTTPS Wizard (`internal/dns/`):** Encrypts Namecheap API credentials at rest (`v1:...`), blocks edits that drop or modify `MX`/`TXT`/`SPF`/`DKIM`/`DMARC`/`CAA`/`SRV` email records (`422 DESK-E303`), checks live DNS propagation (`422 DESK-E304`) before ACME, and configures Caddy, Nginx + Certbot, or Cloudflare Tunnel Auto-HTTPS to `127.0.0.1:8765–8772` with 1-click snapshot rollback.
- **1-Click Local "Author Mode" & Optional Open-Weights Model Launcher (`internal/author/`):** Initializes a local **GrabLab CMS + Groxy AI** workspace pre-configured for **Author Mode** (`Book`, `Chapter`, `CharacterBible`, `WorldLore`, `status_enforced: "draft"`, `SITE-CONTEXT.md`, XSS-safe `schema.org/Book` JSON-LD) alongside a `127.0.0.1:11434` Ollama status check/launcher (zero required cloud fees, zero model-switching dropdowns).

## Key Features (`v0.2.0`)
- **Unified 13-Tool `grab mcp` Bridge:** Core GRAB `v1.1.0` stdio tools (`grab_check`, `grab_format`, `grab_inspect_routes`, `grab_inspect_schema`, `grab_scaffold`), GrabLab CMS `v1.0.1` draft/layout tools (`status_enforced: "draft"`, `422/-32602` validation), and Grex Theme Builder `v1.0.0` layout endpoints (`actor: "groxy-ai"`, 1-click `Ctrl+Z` undo parity).
- **Live Split-Preview Canvas & Origin-Checked Bridge:** Center `Code` / `Split` / `Visual & Scorecard` switcher connected to local `Grisp` workers via `GrexPreviewBridge` (`grex-preview-v1`, rejecting `"*"` and non-loopback origins) with `Base` / `Tablet (768px)` / `Mobile (375px)` viewports.
- **8 Style Packs × 5 Blueprints & 22-Rule Booster:** Synthesize WCAG AA Light & Dark zero-`<div>` layouts across all `40` Style Pack combinations enriched with `GRAB-DESIGN-SYSTEM.md` + `SITE-CONTEXT.md`, inspect the 4-pillar SEO/WCAG/DOM/Link scorecard, and run 🚀 `"Let Groxy Boost This"` side-by-side diffs with `DESK-E403`/`DESK-E409` single-use tokens and 1-click Pre-Mutation Snapshot rollback.

## Key Features (`v0.1.0`)

1. **Native Windows WebView2 Desktop App + Loopback Host Daemon (`127.0.0.1:9490`):**
   - Zero-CGo (`CGO_ENABLED=0`) native desktop shell embedding Microsoft Edge WebView2 (`go-webview2`) paired with an authenticated `127.0.0.1`-only daemon (`DESK-E501` fail-closed on `0.0.0.0`, `::`, or LAN binds).
   - Constant-time `Authorization: Bearer` + `X-CSRF-Token` validation (`403 DESK-E403`), memory-only session delivery over `window.chrome.webview`, strict CSP (`script-src 'self'`), and `GRAB-E401` path/symlink/junction/sensitive-file confinement.
2. **Local `Grisp` (`grab.exe`) Multi-Worker Supervisor (`127.0.0.1:8765–8772`):**
   - Run, monitor (`/_health` & `/_ready`), `grab check`-preflight atomic-reload, inspect secret-redacted logs for, and cleanly shut down up to 8 concurrent GRAB projects from one screen.
3. **Built-In `grabman v1.0.0` Workspace Manager:**
   - Scaffold apps (`app`, `cms-stack`, `ai-stack`) behind single-use approval tokens, run `grabman doctor`, verify lockfiles (`grabman solve --verify`), and check canonical `.grab` + `.grab.html` parity in one click.
4. **Unified `Grex AI` + Adaptive Reasoning Router (`GROXY-SAFE-001`):**
   - Single permanent assistant identity (`Grex AI`) with **zero model-switching dropdowns**.
   - Routes quick inspections and 22-rule WCAG/SEO/DOM/Link scorecard audits to the `fast` instant path, and gates code/template mutations on the `deep` path behind Plan -> Pre-Mutation SHA-256 Snapshot -> single-use target-bound `approval_token` (`403`/`409`) -> 1-click Snapshot Rollback.
5. **Pure `Grex JS v1.0.0` Zero-`<div>` Light & Dark UI:**
   - Vendored byte-identical `grex.js` + `grex.elements.json` (`divCount === 0`, `innerHTMLWriteCount === 0`, zero `eval()`/`new Function()`, 100% WCAG AA Light/Dark `>= 4.5:1` contrast, exact `ADR-025c` base-10 wire strings).

---

## Quickstart

```powershell
# Install on Windows via Branded Inno Setup 6 Installer (.exe only, never .msi)
.\dist\DataGrab-Setup-1.6.0.exe

# Launch headless smoke verification
go run ./cmd/groxy-desk --smoke-test --addr 127.0.0.1:0

# Launch Native Windows Desktop IDE against any GRAB project directory
go run ./cmd/groxy-desk --workspace C:\path\to\project

# Or launch pre-built static release binaries (dist/)
.\dist\datagrab-windows-amd64.exe --workspace C:\path\to\project
.\dist\datagrabd-windows-amd64.exe --addr 127.0.0.1:9490 --workspace C:\path\to\project
```

---

## Verification & Packaging Commands

```powershell
# Gate 1: Go host, supervisor, confinement & vulnerability audit + GRAB check/format
go build ./...
go vet ./...
go test -count=1 ./...
govulncheck ./...
C:\Development\grab.progress\dist\grab-windows-amd64.exe check src/desk.grab views/workbench.grab.html
C:\Development\grab.progress\dist\grab-windows-amd64.exe format src/desk.grab

# Gate 2: Pure Grex JS v1.0.0 DOM, WCAG AA, ADR-025c & Unified Groxy AI checks
node --test tests/*.test.js

# Gate 4 (and Gate 3 live probes): End-to-end multi-layer integration suite
python tests/integration_e2e.py

# Build dist binaries, PDF walkthrough guide, Inno Setup installer, bundle zip, and SHA256SUMS.txt
python scripts/package_release.py --version 1.6.0
```
