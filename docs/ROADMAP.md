# DataGrab Roadmap

**Repositories:** `urbanspress/datagrab.progress` (active development) / `urbanspress/datagrab.stable` (verified releases)\

The planned GitHub names are `urbanspress/datagrab.progress` and `urbanspress/datagrab.stable`.
**Foundational Baselines:** **GRAB `v1.1.0`**, **Grex JS `v1.0.0`**, **GrabLab CMS `v1.0.1`**, **Grex Theme Builder `v1.0.0`**, **Groxy AI `v1.0.0`**, **`grabman v1.0.0`**, **Grabtaculous `v1.0.0`**, and **Gashboard `v1.0.0`**

**Status Labels:**
- **Approved target; specification in review** — Scope approved and the specification awaiting separate implementation approval.
- **Specification in Review** — Specification drafted and awaiting explicit project-owner approval before any Go, GRAB, C/Win32, or JS application code is written.
- **Approved** — Authorized by the project owner for implementation.
- **Complete** — Implemented, all 4 verification gates passing `100%`, walkthrough PDF generated, and synchronized to `origin` + `stable`.
- **Planned** — Future milestone awaiting prior milestone completion and spec drafting.

---

## `v1.6.9` DevTools local Windows candidate

**Status** Approved for local implementation and verification. [SPEC-169](../specifications/GROXY-DESK-SPEC-169.md)

- Apply the supplied Database Studio styles and simplify the titlebar and connection footer.
- Show the fetched row count in the Submissions gutter. Confirm opening an independent duplicate table tab and shift neighboring tabs during drag.
- Cycle fullscreen through titlebar and borderless modes before restoring the original window. Package the Windows candidate for side-by-side owner testing.

---

## `v0.1.0` — Native Desktop Shell, Local `Grisp` Multi-Worker Supervisor, Workspace Manager & Unified `Groxy AI` Host Bridge

**Status:** Complete ([`specifications/GROXY-DESK-SPEC-001.md`](../specifications/GROXY-DESK-SPEC-001.md)) — Released `v0.1.0` (All 4 Gates Passed)

Target Scope:
- **Native Windows WebView2 + `Grex JS v1.0.0` Zero-`<div>` Workbench:** Lightweight native desktop shell paired with a `127.0.0.1:9490` Go host daemon (`CGO_ENABLED=0`), zero-FOUC Light/Dark WCAG AA (`>= 4.5:1`) theme parity, and semantic 20-element layout (`divCount === 0`).
- **Local `Grisp` (`grab.exe`) Multi-Worker Supervisor:** 1-click start, stop, and atomic `--reload` for local GRAB / GrabLab / Grex sites on private loopback ports (`127.0.0.1:8765–8772`) with live `/_health` and `/_ready` telemetry and structured log streaming.
- **Workspace Project Manager (`grabman v1.0.0`):** Integrated UI for `grabman init`, `grabman doctor`, and `grabman solve --verify` with `GRAB-E401` path confinement and plain-English diagnostics.
- **Unified `Grex AI` Default Agent Bar & Adaptive Reasoning Router:** Single permanent built-in agent identity (zero model-switching dropdowns) automatically routing instant daily checks vs. deep multi-step reasoning locally via Ollama/OpenCode or optional encrypted provider keys.

---

## `v0.2.0` — Full-Parity `Groxy AI` Vibe-Coding Co-Pilot, Native `grab mcp` Bridge & Live `Grex` Split-Preview Canvas

**Status:** Complete ([`specifications/GROXY-DESK-SPEC-002.md`](../specifications/GROXY-DESK-SPEC-002.md) | [Walkthrough PDF](releases/pdf/Groxy-Desk-v0.2.0-Guide.pdf)) — Released as `v0.2.0`

Target Scope:
- **Full `grab mcp` Tool Parity:** Native execution of Core GRAB (`grab_check`, `grab_format`, `grab_inspect_routes`, `grab_inspect_schema`, `grab_scaffold`), GrabLab CMS (`list_content_types`, `query_entries`, `create_entry_draft` with `status_enforced: "draft"`, `update_entry_layout`, `list_media`, `list_menus`), and Grex Theme Builder (`GET /api/design-system.md`, `POST /api/mcp/layout` with `actor: "groxy-ai"`).
- **22-Rule Scorecard & 🚀 `"Let Groxy Boost This"`:** Embedded 4-pillar SEO/WCAG/DOM/Link audit (`A+`–`F` / `0–100`), side-by-side remediation diffs, `SITE-CONTEXT.md` internal linking & `schema.org` JSON-LD generation, media `alt`-text enrichment, and all 8 Design Style Packs (40 blueprint combinations).
- **Live Split-Screen `Grex` Preview Canvas:** Real-time code/visual split pane with 1-click `Ctrl+Z` (`applyAiLayout`) command-stack undo parity and `GROXY-SAFE-001` target-bound approval tokens.

---

## `v0.3.0` — Integrated `Gashboard` + `Grabtaculous` Fleet Deployer, Pinned SSH DB Tunnels, Visual DB Explorer, Namecheap DNS + Auto-HTTPS & 1-Click Local Author Mode

**Status:** Complete ([`specifications/GROXY-DESK-SPEC-003.md`](../specifications/GROXY-DESK-SPEC-003.md) | [Walkthrough PDF](releases/pdf/Groxy-Desk-v0.3.0-Guide.pdf)) — Released as `v0.3.0`

Target Scope:
- **Step 5 Fleet & `Grabtaculous` Bridge (`internal/fleet/`):** `known_hosts`-pinned SSH (`SHA256:...` fingerprint verification, zero `InsecureIgnoreHostKey`) to remote `grabtaculousd` (`127.0.0.1:9440`), `grabman` (`doctor`, `solve --verify`, `dna validate`/`diff`), 1-click `--read-only` Marketplace stack deployments, `groxy-site-dna-v0.4.0` fleet rollouts, and atomic SHA-256 Pre-Deploy Snapshot rollbacks.
- **Pinned `127.0.0.1` SSH Database Tunnels & Visual DB Explorer (`internal/dbstudio/`):** Built-in `known_hosts`-pinned loopback SSH tunnels (`<= 8` concurrent on `127.0.0.1:15432–15439`) + confined local SQLite (`GRAB-E401`), read-only-default schema/row explorer (`<= 100` rows/page, `ADR-025c` exact base-10 wire strings), and `GROXY-SAFE-001` single-use `approval_token` + Pre-Mutation Snapshots for any write/DDL/SQL import.
- **Encrypted Namecheap DNS Vault & Auto-HTTPS Wizard (`internal/dns/`):** `use crypto` `AES-256-GCM` (`v1:...`) credential vault, email-safe (`MX`/`TXT`/`SPF`/`DKIM`-preserving) DNS updates, `422` ACME propagation preflight (protecting Let's Encrypt rate limits), and Caddy / Nginx+Certbot / Cloudflare Tunnel wiring with 1-click rollback.
- **1-Click Local "Author Mode" & Optional Open-Weights Model Launcher (`internal/author/`):** 1-click local setup card initializing **GrabLab CMS + Groxy AI** for **Author Mode** (`Book`, `Chapter`, `CharacterBible`, `WorldLore` schemas + `schema.org/Book` JSON-LD preview) alongside an optional local Ollama open-weights status check/launcher (zero required external API fees, zero model-switching dropdowns).

---

## `v1.0.0` — Independent Cross-Layer Audit, Branded Inno Setup Installer & Production Freeze

**Status:** Approved & Frozen — Complete ([`specifications/GROXY-DESK-SPEC-100.md`](../specifications/GROXY-DESK-SPEC-100.md) | [Walkthrough PDF](releases/pdf/Groxy-Desk-v1.0.0-Guide.pdf)) — Released as `v1.0.0`

Target Scope:
- Pre-`v1.0.0` cross-layer security, IPC (`GrexPreviewBridge`), SSH pinning/tunnels, DB isolation, Namecheap DNS/HTTPS, Author Mode, Pure `Grex JS v1.0.0` DOM/WCAG AA, `ADR-025c`, and `GROXY-SAFE-001` audit (**Completed**, including `author.Manager.Shutdown()` teardown wiring in `server.Shutdown` and pre-token `DESK-E303` DNS email re-verification + explicit `SPF`/`DKIM`/`DMARC` protection; Gates 1–4 `100%` passing).
- Branded flicker-free Inno Setup Windows installer (`installer/groxy-desk.iss` -> `dist/Groxy-Desk-Setup-1.0.0.exe`, Inno Setup `.exe` only), `SHA256SUMS.txt`, plain-English walkthrough PDF (`docs/releases/pdf/Groxy-Desk-v1.0.0-Guide.pdf`), frozen `55` path / `57` route handler + `13` `grab mcp` tool contracts, and synchronized `v1.0.0` promotion to `origin` and `stable`.

---

## `v1.0.1` — NGINX `1.30.6` Edge Generator Alignment & Trusted-Proxy Header Completeness (`PATCH 1.0.x`)

**Status:** Complete ([`specifications/GROXY-DESK-SPEC-101.md`](../specifications/GROXY-DESK-SPEC-101.md) | [Walkthrough PDF](releases/pdf/Groxy-Desk-v1.0.1-Guide.pdf)) — Released as `v1.0.1`

Completed Scope:
- Updated `renderEdgeHTTPSConfig` in `internal/dns/dns.go` (`edgeProxy == "nginx"`) to emit NGINX `1.30.6` (`listen 443 ssl;`, `listen [::]:443 ssl;`, `http2 on;`) instead of deprecated `listen 443 ssl http2;`, and added full `Host`, `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto $scheme;`, and `X-Forwarded-Host $host;` forwarding headers for `GRAB v1.1.0` `--trusted-proxy` parity with **Grabtaculous `v1.1.0`**.
- Verified regression test coverage in `internal/dns/dns_test.go`, passed all 4 verification gates (`go build`, `go vet`, `go test -count=1`, `govulncheck`, `grab check`/`format`, `node --test`, `python tests/integration_e2e.py`), packaged `dist/Groxy-Desk-Setup-1.0.1.exe` + `Groxy-Desk-v1.0.1-Guide.pdf` + `SHA256SUMS.txt`, and synchronized `v1.0.1` across `origin` and `stable`.

---

## `v1.1.0` — Built-In Browser Co-Pilot, Bestseller Radar Side-Panel & DbGate-Parity Visual Database Workbench

**Status:** Approved & Frozen — Complete (**Stage 4 Pre-Release Cross-Layer Security & Contract Sign-Off: PASS — Released as `v1.1.0`**) ([`specifications/GROXY-DESK-SPEC-110.md`](../specifications/GROXY-DESK-SPEC-110.md) | [Walkthrough PDF](releases/pdf/Groxy-Desk-v1.1.0-Guide.pdf))

Completed Stage 3 Scope (All Section 9 Acceptance Gates Passed):
- **Full PostgreSQL 18 & Least-Privilege MariaDB 11.8 Recovery Gate Lifted:** Verified full logical replay, writer exclusion across the pre-check → restore → post-verify window (leaving unrelated databases connected), conflict rejection (`409`), forced recovery, CSV/XLSX/JSON/SQL import/export round-trips, cross-dialect schema-sync migrations, and MariaDB partial-DDL failure rollback to exact pre-mutation SHA-256 (tables, views, and triggers intact) through Desk's HTTP approval and rollback endpoints. MariaDB targets with any account holding global `*.*` write privileges continue to fail closed with HTTP `409 write_fence_unavailable` before approval.

Target Scope:
- **WebView2 Browser Co-Pilot:** Side-by-side research and registration browsing with approved `BRAND-DNA.md` form prefill. Users control passwords, CAPTCHAs, and submission.
- **Bestseller Radar:** Groxy AI `v1.8.0` consumes the single-use `rtok_res_<hex>` approval and returns a Desk-bound draft receipt. Separate approval creates a GrabLab CMS `v1.4.0`/`v1.5.0` book draft through the allowlisted MCP endpoint.
- **SSH-Tunneled Loopback Connections (`127.0.0.1`):** Workspace-confined SQLite, capability-gated remote SQLite, and `known_hosts` `SHA256:...`-pinned connections for PostgreSQL and MariaDB/MySQL on native Ubuntu `systemd` or containerized services.
- **Multi-Tab Autocomplete SQL Editor & Spreadsheet-Style Inline Cell Editing:** Schema-aware SQL autocomplete across tabs plus inline spreadsheet-style cell editing preserving exact `ADR-025c` base-10 `GrabDecimal` and `GrabInteger` wire strings (zero IEEE-754 float drift).
- **Visual ER Schema Diagrams & 1-Click Import/Export:** Interactive entity-relationship (ER) schema diagrams rendered in pure `Grex JS v1.0.0` (`divCount === 0`, `innerHTMLWriteCount === 0`, Light/Dark WCAG AA `>= 4.5:1`), plus 1-click **CSV**, **Excel (`.xlsx`)**, **JSON**, and **SQL dump** import/export.
- **Cross-Environment Schema Diffing & `GROXY-SAFE-001` Safety Gate:** Side-by-side schema diffing between **Local SQLite** and **VPS PostgreSQL/MariaDB**, with every mutating write, DDL change, import, or schema sync gated by a single-use `approval_token`, `X-CSRF-Token`, and automatic **SHA-256 Pre-Mutation Snapshot** with 1-click rollback.

---

## `v1.2.0` — DbGate-Parity 3-Tab Dedicated Workspace Studio & Visual Polish (`Database Studio` | `Browser & Radar` | `Code & Grex Studio`)

**Status:** Approved & Frozen — Complete (**Stage 4 Pre-Release Cross-Layer Security & Contract Sign-Off: PASS — Released as `v1.2.0`**) ([`specifications/GROXY-DESK-SPEC-120.md`](../specifications/GROXY-DESK-SPEC-120.md) | [Walkthrough PDF](releases/pdf/Groxy-Desk-v1.2.0-Guide.pdf))

Target Scope:
- **Sticky Top Workspace Mode Switcher & `Urbanist` Typography:** Clean sticky top header with `Urbanist` geometric typography, authenticated loopback status badge, Light/Dark theme toggle, and 3 dedicated full-viewport workspace tabs (`role="tablist"` with `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard navigation and URL hash/session persistence) while preserving shared workspace context, active SSH tunnels, and Unified `Grex AI` state.
- **Tab 1 — `Database Studio` (True DbGate 3-Pane Layout):** Left sidebar (saved/active `PostgreSQL`, `MariaDB`, `SQLite` connections + expandable `Tables`/`Views`/`Triggers` schema tree), center workspace (focused action toolbar: `Run Query`, `Export CSV/XLSX/JSON/SQL`, `ER Diagram`, `Schema Diff`, `Undo Snapshot` + multi-tab autocomplete SQL editor over spreadsheet-style data grid), and right inspector (`ADR-025c` exact-decimal editor, pre-mutation snapshot guard, and `GROXY-SAFE-001` approval/rollback drawer).
- **Tab 2 — `Browser & Radar` (Full-Height 50/50 Split Pane):** Isolated WebView2 allowlisted browser with origin lock badge on the left, paired with Bestseller Radar niche explorer, `BRAND-DNA.md` prefill preview, and `GrabLab CMS` draft handoff panel on the right.
- **Tab 3 — `Code & Grex Studio` (Clean 3-Pane Vibe-Coding Studio):** Workspace file explorer & `grabman` tools on the left, active `.grab`/`.html` code workbench & responsive `Grex` visual preview canvas in the center, and Unified `Grex AI` Adaptive Reasoning co-pilot & 22-rule audit scorecard on the right.
- **Zero Regression & Pure `Grex JS v1.0.0` Conformance:** 100% preservation of existing `v1.1.0` DOM element IDs, ARIA attributes, and API bindings (`divCount === 0`, `innerHTMLWriteCount === 0`, zero `eval()`, Light & Dark WCAG AA `>= 4.5:1` contrast).

---

## `v1.3.0` — VS Code / DbGate / Coolify High-Density Desktop IDE Shell

**Status:** Approved & Frozen — Complete (**Stage 4 Pre-Release Cross-Layer Security & Contract Sign-Off: PASS — Released as `v1.3.0`**) ([`specifications/GROXY-DESK-SPEC-130.md`](../specifications/GROXY-DESK-SPEC-130.md) | [Walkthrough PDF](releases/pdf/Groxy-Desk-v1.3.0-Guide.pdf))

Target Scope:
- **Locked `100vh` High-Density IDE Shell & Dark Obsidian / Clean Light Palettes (`public/desk/desk.css`, `public/desk/theme.js`):** Zero page scroll (`height: 100vh; max-height: 100vh; overflow: hidden` on `html, body, #desk-root`), Dark Obsidian (`#0f1115` / `#181b20`) and Clean Light (`#f8fafc` / `#ffffff`) token system with WCAG AA `>= 4.5:1` text and `>= 3.0:1` UI contrast, `1px solid var(--grex-border)` hairline pane dividers, and custom `26px–28px` dark/light semantic inputs (zero unstyled white browser inputs).
- **`32px` Top IDE Menu & Command Bar (`<header id="desk-header" class="desk-ide-header" role="banner">`):** Compact application menu bar (`<nav role="menubar">` with `File`, `Edit`, `View`, `Database`, `Browser`, `Tools`, `Help` and keyboard access keys), centered command search bar (`#desk-command-search`, `Ctrl+K`), active workspace badge, `#desk-host-status-badge` (`#desk-connection-badge`), and `#desk-theme-toggle`.
- **`48px` Far-Left Vertical Activity Icon Rail (`<nav id="desk-activity-rail" class="desk-activity-rail" role="tablist" aria-label="Activity Rail">`):** Crisp SVG icons (`grab-ide-icons` via Pure Grex JS `Icon`) switching panes cleanly (`#desk-tab-code` Explorer & Code, `#desk-tab-database` Database Studio, `#desk-tab-browser` Browser & Radar, `#desk-tab-grex` Grex Visual Builder, `#desk-tab-fleet` Server & Fleet, plus bottom-anchored `#desk-action-settings` and `#desk-action-shortcuts`) with WAI-ARIA keyboard navigation and `#studio=database|browser|code` hash/session persistence.
- **Main Locked Stage (`.desk-stage-locked`, `height: calc(100vh - var(--desk-header-h) - var(--desk-statusbar-h))`):** `240px` collapsible left sidebars (`#desk-db-sidebar` with `#desk-db-object-filter`), `28px`-row-height sticky-header zebra-striped spreadsheet grid (`.desk-grid-table`, `font-variant-numeric: tabular-nums`), `280px` right inspector (`#desk-db-inspector`), and Coolify-density Server & Fleet health pills.
- **`24px` Pinned Bottom IDE Status Bar (`<footer id="desk-status-bar" class="desk-ide-statusbar" role="status">`):** Live `#desk-status-db` connection pill (1-click connect/disconnect), `#desk-status-ssh` pinned `SHA256:...` fingerprint, `#desk-status-safety` (`GROXY-SAFE-001` guard state), `#desk-status-grisp` active worker pool, and `#desk-status-adr025c` exact-wire indicator, preserving 100% of frozen `v1.2.0` DOM element IDs and invariants.

---

## `v1.3.1` — Remote SSH schema inspection latency

**Status:** Approved & Frozen — Complete ([SPEC-131](../specifications/GROXY-DESK-SPEC-131.md) | [Walkthrough PDF](releases/pdf/Groxy-Desk-v1.3.1-Guide.pdf)).

- Batch catalog metadata and exact row counts for PostgreSQL and MariaDB/MySQL over pinned SSH. Apply a 20-second inspection deadline.
- Verify the delayed 40-table regression, existing compatibility and safety gates, and synchronized installer and release assets.

---

## `v1.4.0` — True DbGate-Parity Connection Manager, Collapsible Rail & Full-Screen Spreadsheet Grid

**Status:** Complete (**Stage 4 Pre-Release Cross-Layer Security & Contract Sign-Off: PASS — Released as `v1.4.0`**) ([`specifications/GROXY-DESK-SPEC-140.md`](../specifications/GROXY-DESK-SPEC-140.md) | [Walkthrough PDF](releases/pdf/Groxy-Desk-v1.4.0-Guide.pdf))

Target Scope:
- **Saved Connection Profiles & Tabbed Connection Modal (`<dialog id="desk-db-conn-dialog">`):** Compact `CONNECTIONS` manager in `#desk-db-sidebar` (`+ New Connection`, Edit, Disconnect, Delete) backed by non-secret `localStorage` metadata + encrypted `stateDir` profile endpoints (`GET/POST/DELETE /api/db/connections`), 1-click pinned SSH tunnel + schema load, and tabbed `General` | `SSH Tunnel` modal preserving all existing input DOM IDs.
- **Collapsible Left Sidebar & Clean Schema Tree:** Clicking active left-rail icon (`#desk-tab-database`, `#desk-tab-code`) toggles sidebar collapsed/open; lower 75% of `#desk-db-sidebar` dedicated to `Search in tables, views...` -> schema namespace (`public (N)`) -> clickable table/view/trigger rows with row-count badges that immediately load rows into the grid.
- **Edge-to-Edge Excel-Style Spreadsheet Grid & Sub-View Switcher:** Clean DbGate sub-tab bar (`Data` | `Structure` | `SQL Query` | `ER Diagram` | `Export & Diff`) + single-line toolbar (`Refresh`, `Inspect schema`, `Structure`, `SQL`, `Export`, `Undo Snapshot`, `Write SQL / Snapshot Guard`, `Inspector`); `Data` renders full-height `.desk-grid-table` with sticky row-number gutter, two-row sticky `<thead>` (column name + type + per-column live filter inputs), `1px` borders, `28px` rows, alternating shading, `tabular-nums`, and click/double-click cell inspection (`ADR-025c`).
- **Collapsed-by-Default Right Inspector (`#desk-db-inspector`):** Collapses to `0px` by default so the grid fills full width, automatically sliding open on cell edit (`ADR-025c`), `Write SQL / Snapshot Guard` (`GROXY-SAFE-001`), `Undo Snapshot`, or `Inspector` toggle.

---

## `v1.4.1` - Database Studio layout patch

**Status** Complete. [SPEC-141](../specifications/GROXY-DESK-SPEC-141.md) | [Walkthrough PDF](releases/pdf/Groxy-Desk-v1.4.1-Guide.pdf)

- Ported the owner’s WebView2 layout with an icon-only rail, inline database status, collapsed schema groups, and a single-row toolbar above the scrolling grid.
- Kept frozen DOM controls available in drawers and retained exact database wire values, approval before writes, and snapshots.
- Passed the Go, GRAB, Grex, native WebView2, and live cross-layer acceptance checks.

---

## `v1.4.2` - Console-free Windows launcher and workbench icons

**Status** Complete. [SPEC-142](../specifications/GROXY-DESK-SPEC-142.md) | [Walkthrough PDF](releases/pdf/Groxy-Desk-v1.4.2-Guide.pdf)

- Build the native launcher with the Windows GUI subsystem and retain the console subsystem for the standalone daemon.
- Add the emerald menu mark and inline monochrome workbench icons. Open the connection form as a centered native dialog within the compact Database Studio layout.
- Passed the Go, GRAB, Grex, native WebView2, and live integration gates. Verified shortcut startup, executable subsystems, and package checksums.
- **Independent Release Sign-Off (PASS)** on 2026-11-22 for `v1.4.2` at `a698284`. Verified both remote branches and tags, all six package hashes, both Windows PE subsystems, GRAB validation, all 15 Node tests, and ten clean frozen sibling worktrees. [Stage 4 evidence](../HANDOFF.md#independent-release-sign-off-pass)

---

## `v1.5.0` — Unified Windows title bar and silent background processes

**Status** Complete. Stage 2 and Stage 4 passed. [SPEC-150](../specifications/GROXY-DESK-SPEC-150.md) | [Walkthrough PDF](releases/pdf/Groxy-Desk-v1.5.0-Guide.pdf)

- Combine the brand mark, seven menus, Command Search, theme toggle, and window controls in the 32px Windows title bar. Preserve native window dragging, resizing, snapping, and the Windows system menu.
- Use a shared subprocess launcher to start Windows background tools with `CREATE_NO_WINDOW`, keeping their output and errors in the workbench.
- Preserve WebView2 research isolation, frozen Grex and workspace contracts, exact database values, and the approval and snapshot workflow.

---

## `v1.6.8` — Windows startup and database workflow refinements

**Status** Local Windows candidate for owner testing. The portable build passed side-by-side testing with 1.6.7. Fresh-install taskbar verification remains pending. [SPEC-168](../specifications/GROXY-DESK-SPEC-168.md) | [Walkthrough PDF](releases/pdf/DataGrab-v1.6.8-Guide.pdf)

- Rebuild the launcher icon from the default Obsidian Teal accent, apply theme icons at window creation, and refresh versioned Windows shortcuts and WebView2 assets.
- Render the supplied Connections heading at the drawer's available width. Keep saved profiles visible while scrolling. Use **Save(N)** and the bottom confirmation checkbox for all pending edits.
- Open the themed pickers by clicking the input or chevron. Move password visibility controls inside their input boxes and remove the SSH password or key passphrase and tunnel ID inputs.
- Fade in the padded Quick Theme Picker with the current palette first. Keep the Theme and Settings rail buttons highlighted while open. Update Uploads and remove tooltips from the column checklist.
- Combine table export actions and prepare spreadsheet or formatted document clipboard data for Google editors. Refine fullscreen hover and make the detached Re-dock control text only.
- Refresh the Windows icons on the main and undocked spreadsheet windows when the theme changes. Keep quick-theme swatches borderless and hide the title bar in fullscreen.
- Refine Database Studio spacing and controls, move Edit-ready mode into General, and rename Options to Extended Options. Clear picker hover on exit and animate neighboring table tabs during reordering.

## `v1.6.7` — Theme, fullscreen, and database workspace refinements

**Status** Local Windows candidate for owner testing. [SPEC-167](../specifications/GROXY-DESK-SPEC-167.md) | [Walkthrough PDF](releases/pdf/DataGrab-v1.6.7-Guide.pdf)

- Default to Obsidian Teal with theme-derived Windows icons. Use the same full-opacity layout transition on fullscreen entry and exit and restore the previous window placement.
- Show a five-column Themes grid when space permits, with Gingerbread, Arctic Ice, and a split-color Quick Theme Picker directly below Uploads.
- Hold the startup title and emblem before showing the version and four animated dots. Enlarge the database toolbar controls, use the supplied Undo and Redo icons, and simplify Export and the footer. Use 16 px column sort icons, an accent-colored Add Table plus, and a borderless bottom edge on the open tabs.
- Open the 700 px Connections drawer at the top from every entry point. Use the supplied animated plug artwork, center the password visibility control, and keep the 90 vh drawer scrollable on compact screens. Browse for SSH keys in Windows, suggest saved connection values, and check remembered host keys on subsequent connections.
- Mark the connected profile **Current**. Expand the saved connection card to switch profiles. Show the changed-field count and save when the user checks the accent confirmation box. Keep confirmation for deletion.
- Return to the data grid when the active Structure, SQL, or Diagram button is clicked again. Apply the Uploads layout refinements, square muted gray scrollbars, and black bordered custom tooltips in dark themes. Animate table-tab reordering.
- Walk through the workspace from the rail to the window controls. Package a separate Windows installer and WebView2 profile.

## `v1.6.6` — Spreadsheet refresh, two-state sorting, and startup polish

**Status** The local candidate passed Go, GRAB, frontend, native WebView2, and cross-layer verification. The versioned side-by-side installer is ready for owner testing. [SPEC-166](../specifications/GROXY-DESK-SPEC-166.md) | [Walkthrough PDF](releases/pdf/DataGrab-v1.6.6-Guide.pdf)

The title bar and footer drop redundant labels. The activity rail holds Settings and Uploads, then the DataGrab watermark and the account button that opens the animated Database Connections drawer. The spreadsheet toolbar holds the Columns toggle and Refresh, and the filter boxes contain the two-state sort buttons. The extended startup splash shows the current version in the theme accent after the DataGrab burst.

---

## `v1.6.0` — Compact workbench, connection drawer, table tabs, and DataGrab branding

**Status** Independent Stage 4 verification passed on 2026-11-23. The owner approved publication after the repository renames. [SPEC-160](../specifications/GROXY-DESK-SPEC-160.md) | [Walkthrough PDF](releases/pdf/DataGrab-v1.6.0-Guide.pdf)

- Move the workspace switches into the native title bar and put database search, appearance, and connection controls on the activity rail.
- Manage connections in a keyboard-accessible drawer. Keep table documents scoped to their database target and retain separate SQL tabs, exact values, approvals, and snapshots.
- Embed the emerald mark in the Windows GUI launcher and the Inno Setup installer.

---

## `v2.0.0` — Coordinated `Tier 3` Lexical Path Rename & Breaking Cleanup

**Status:** Planned — Major Breaking Release (requires explicit project-owner approval per `ADR-027c`; deferred from `v1.x` to preserve 100% backwards compatibility)

Scope:
- **Coordinated `Tier 3` Lexical Path Migration (`datagrab.progress` & `grex-ai.progress`):** Perform the breaking internal path and package renames deferred during `v1.x` in a single synchronized `v2.0` cutover:
  - `cmd/groxy-desk/` -> `cmd/datagrab/`
  - `internal/groxybridge/` -> `internal/grexbridge/`
  - `GROXY-EXPERT.md` -> `GREX-EXPERT.md` (Grex AI)
  - `public/groxy/` -> `public/grex/` (Grex AI)
  - `src/groxy.grab` -> `src/grex.grab` (Grex AI)
- **Cross-Repo Caller Fixtures & Test Alignment:** Update all cross-repository integration suites, Go/GRAB/Node imports, Windows packaging/Inno Setup scripts, and caller fixtures/tests across the ecosystem in tandem so all four verification gates pass after the `v2.0` path cutover.
