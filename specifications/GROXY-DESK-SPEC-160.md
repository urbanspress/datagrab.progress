# DataGrab v1.6.0 — Sculpted Minimal IDE Shell, Slide-Out Connection Drawer, Open-Table Document Tabs & Branded Windows Taskbar Icon

**Status** The project owner approved the specification on 2026-11-22. Independent Stage 4 verification passed on 2026-11-23 and the owner approved publication.

**Release tier** Backward-compatible minor release affecting DataGrab. The existing bridge, Grex runtime, and frozen sibling repository contracts remain in force.

## Workbench layout

- Port the owner's `dev-ui-mock.html` and `dev-ui-mock.css` into `public/desk/desk.css`, `public/desk/workbench.js`, and `public/desk/db-studio-panel.js`. Match the reference geometry, spacing, type, and styling. Apply the written milestone requirements where the capture differs, including the rail order, one Refresh button, and the new drawer and document tabs. Compare mounted views with the prototype before removing the two temporary files from the release worktree.
- Keep the 18px emerald mark and the 32px title bar with `File`, `Edit`, `View`, `Database`, `Browser`, `Tools`, and `Help`, followed by `Code Studio`, `Browser & Radar`, `Grex Builder`, and `Fleet`. The four workspace options retain their existing destinations. Keep the three trusted native caption controls at the right. Preserve an empty draggable title-bar region and access to the workspace options and caption controls at narrow window widths.
- Remove Command Search and its visible affordances. Order the five icons in `.desk-activity-rail` as Database (`#desk-tab-database`), Search, Theme (`#desk-theme-toggle`), Circle-Plus (`#db-new-conn-btn`), and Settings (`#desk-action-settings`, bottom aligned). Database opens Database Studio and retains the active studio's sidebar toggle. Search opens Database Studio and expands the schema pane when needed before focusing `#desk-db-object-filter`. Give icon buttons accessible names and visible keyboard focus.
- Use semantic Grex elements. Keep compatibility IDs on the controls that still perform their original functions. A legacy test that only requires the presence of a removed ID may use a minimal stub inside a `[hidden][aria-hidden="true"]` container. The stubs are excluded from the visible UI and keyboard tab order. Update assertions about intentionally changed behavior to exercise the replacement controls.
- Use this button rule in `public/desk/desk.css` and apply the same borderless typography to Data, SQL, ER Diagram, Export, Save, and Refresh. Keep an accessible selected state for the subviews.

```css
.grex-button {
  appearance: none;
  border: none;
  background-color: #ffffff00;
  color: var(--grex-text);
  border-radius: 4px;
  height: 26px;
  padding: 0 8px;
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
```

## Database Studio

- Keep `#desk-db-sidebar` dedicated to the search field and collapsible Tables, Views, and Triggers groups. The Circle-Plus button opens the semantic `<aside>` `#desk-db-conn-drawer` from the left with a backdrop, close control, and a reduced-motion path. Support keyboard operation, Escape, backdrop dismissal, and focus restoration to the opener. Keep closed drawer controls out of the keyboard tab order.
- Move Saved Connections and New/Edit Connection into the drawer. Preserve one-click connect, Edit, Disconnect, Delete, Save, and Connect through the existing profile and tunnel actions. General retains the engine, host, port, user, password, and default database fields, plus the existing engine-specific fields. SSH Tunnel retains host, port, user, private key, `known_hosts`, SHA-256 fingerprint, remote port, and existing supported credentials. Retain encrypted persistence and cache only the existing non-secret profile metadata. Keep pending form edits separate from the current database target until a connection succeeds. Display failures and preserve a usable form for retry.
- Display a bright emerald `#10b981` or `#22c55e` indicator with a subtle glow for a confirmed active connection and a muted gray indicator when disconnected. Keep readable connection text beside the dot. Reflect successful connection and disconnect transitions, including tunnel closure, and keep the indicator consistent across database document switches.
- Mount `#desk-db-open-tabs` immediately after the Database Studio `h3` and before the content section. Open a document when the user selects a table, return to the existing document for the same connection, schema, and table, and let users switch or close each document with the compact `×` action. Keep a document's data and edit context bound to its target. Select a remaining document or show the empty workspace when closing the active document. A connection change or disconnect must not expose a previous target's rows, pending writes, or save actions. Keep the separate SQL tab workflow and preserve read-only browsing and exact base-10 values.
- Keep one visible Refresh control. It refreshes the current table rows when a table is open and the schema when no table is open. Save continues to open the existing approval and snapshot workflow.

## Windows branding and packaging

- Render `assets/groxy-desk.ico` from the existing 18px title-bar mark with transparent PNG/RGBA frames at 16, 24, 32, 48, 64, and 256px. Embed it in an amd64 Windows resource object in `cmd/groxy-desk/`. The ordinary Windows Go build must include the resource. Load the embedded icon at the appropriate sizes and set `WM_SETICON` for `ICON_SMALL` and `ICON_BIG` on the top-level window. Keep Windows GUI and daemon console subsystem settings.
- Set `SetupIconFile=..\assets\groxy-desk.ico` and `UninstallDisplayIcon={app}\datagrab.exe`. Verify the taskbar, Alt+Tab, installed executable, Start menu shortcut, Desktop shortcut, and installer branding. The ZIP bundle includes the icon asset needed by the bundled installer script.
- Keep the frozen GRAB and grabman version checks in the packager. The sibling grabman build reports `v1.1.0`, and DataGrab's existing `dist/grabman-v1.0.0.exe` reports the required `v1.0.0`. Make the standard package command use the verified frozen binary when it is present, preserving explicit CLI path overrides.

## Stage 2 — PASS for the proposed design

- The existing DataGrab client provides saved connection list, save and delete, pinned SSH tunnel open and close, and scoped schema and row reads. The server validates loopback session credentials and CSRF. Saved profile responses expose metadata and credential-presence flags. The design reuses these contracts, confines local database files to the workspace, and retains read-only browsing, target-bound mutation approvals, and SHA-256 snapshots.
- Database targets and query results are currently associated through `targetFor` and `sameTarget`. Per-document state must retain that association on switches, closes, connection changes, and in-flight responses. The existing Grex elements can implement the drawer, buttons, and tab strip through semantic DOM construction.
- Win32 icon loading can stay in the top-level launcher and use embedded resources. Caption messages retain exact trusted-origin validation. The research controller retains its isolated profile, proxy, host-object restrictions, and message policy. The design requires no upstream, API, or WebView2 trust changes.

## Verification and release

- Run `CGO_ENABLED=0 go build ./...` and `go vet ./...` on Windows and Linux amd64, `go test -count=1 ./...`, `go mod verify`, and `govulncheck ./...`. Run the frozen GRAB CLI check on `src/desk.grab` and `views/workbench.grab.html` and verify format parity.
- Run `node --test tests/*.test.js` and verify zero `div` elements, zero `innerHTML` writes, zero dynamic evaluation, safe URLs, WCAG AA text contrast across all six themes of at least 4.5:1, and exact database values. Exercise all five rail icons, drawer focus and actions, empty and active status, one Refresh, table reuse and close behavior, and document isolation between targets. Compare the visible workbench with the supplied prototype at normal window widths and verify keyboard access and caption control visibility at narrow widths.
- Run `TestNativeWebView2Isolation` with the native test enabled, the full cross-layer integration suite, and the applicable live Radar/CMS and PostgreSQL/MariaDB recovery checks from the previous release. Check that all ten frozen sibling repositories have empty `git status --short` output.
- Set the workbench, native launcher, health response, installer, and package version to `1.6.0`. Run `python scripts/package_release.py --version 1.6.0`. Verify the six PNG/RGBA icon frames, the launcher PE icon resource group and Windows GUI subsystem, the installer icon, expected package contents, and `dist/SHA256SUMS.txt`. Include the Inno Setup `DataGrab-Setup-1.6.0.exe`, bundle, and plain-English `DataGrab-v1.6.0-Guide.pdf`.
- After independent Stage 4 sign-off and the GitHub repository renames to `urbanspress/datagrab.progress` and `urbanspress/datagrab.stable`, mark the milestone complete in the roadmap and record the verification evidence in this specification and `HANDOFF.md`. Commit the verified release, create the annotated `v1.6.0` tag, and publish the same `main`, tag, release notes with the seven-layer compatibility matrix, and verified assets on `origin` and `stable`. Verify both published releases and run `sync-notebook-sources.ps1` and `generate-codex-handoff.ps1` from GRAB.

## Stage 4 — Verification evidence

- Windows and native Linux amd64 build, vet, and Go tests passed with CGO disabled. The Linux tests used frozen GRAB v1.1.0 and grabman v1.0.0. Module verification and frozen GRAB check and format parity passed. `govulncheck` reported zero vulnerabilities.
- All 16 Node tests passed with zero `div` elements, `innerHTML` writes, dynamic evaluation, or unsafe URLs. All six themes met WCAG AA contrast. The drawer and table-tab tests covered connection retry, target isolation during delayed reads, and exact decimal values.
- The 1440px mounted workbench matched the prototype's 32px header, 48px rail, 240px schema pane, and 48px toolbar. The 640px render kept all three native caption buttons visible and all four workspace controls keyboard-accessible. Escape closed the drawer and restored focus. The two temporary mock files were removed after comparison.
- `TestNativeWebView2Isolation`, the full cross-layer integration suite, and the live Radar handoffs to GrabLab CMS v1.4.0 and v1.5.0 passed. All ten frozen sibling repositories were clean. PostgreSQL 18.6 and MariaDB 11.8.9 replay and recovery passed, including the pinned DataGrab API tests. The catalog tests also passed against MySQL 8.4.
- The launcher and installer PE resources matched all six transparent PNG frames in the source icon. The launcher used the GUI subsystem and returned both icon sizes from its top-level window. The daemon used the console subsystem. An isolated Inno Setup installation verified the installed icon target and both shortcuts. DataGrab launched from the Start menu with the emerald icon visible in the taskbar and Alt+Tab switcher. The ZIP contents and all six checksum entries matched the packaged assets.
- The independent reviewer verified the Windows Go suite with the database package isolated from an active host tunnel, the native WebView2 test, all 16 Node tests, frozen GRAB validation, module verification, and a clean vulnerability scan. The cross-layer suite passed against ten clean checkouts, including a separate checkout of GRAB at the local commit. The independent package check verified the manifest, embedded emerald icon frames, GUI and console subsystems, and the ZIP contents. [Release handoff](../HANDOFF.md)
