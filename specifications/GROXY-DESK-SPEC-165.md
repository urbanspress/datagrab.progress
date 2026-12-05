# DataGrab v1.6.5 desktop candidate

**Status** Approved for implementation by the project owner on 2026-11-28. The scope follows the nine items in the completed request.

## 1. Build version and isolation

- Use `1.6.5` across the desktop and daemon builds, About, the status bar, and release packaging. Use `DataGrab 1.6.5` for the Windows window, installer display name, and Start Menu and Desktop shortcuts.
- Set the Inno Setup `AppId` to `{{B80F3C5E-1605-4A1E-D466-DATAGRAB165}}`. Use `{autopf}\DataGrab 1.6.5`, normally `C:\Program Files\DataGrab 1.6.5`. Disable application closing and restarting. Preserve the same-version check that skips identical binaries on reinstall.
- Give each launcher `%LOCALAPPDATA%\groxy-desk\desktop-state-1.6.5-<PID>` for its WebView2 profiles. Prune only confined `desktop-state-1.6.5-*` directories whose PIDs are confirmed exited. Preserve other versions and active profiles. Use the existing locked and atomically updated shared `host-state` for saved host settings.

## 2. Emblem and Windows icon

- Copy the supplied `grex-about-emblem-synced-g-honey.svg` verbatim into `assets/`. Draw its exact circle, synced G, and database geometry inline using DOM SVG elements and CSS or presentation attributes. The circle and the matching G cutout use `var(--grex-accent)`. Use a `43 × 30 px` title-bar SVG and `116 × 116 px` inside About.
- Derive the Windows executable and installer ICO/PNG from the same emblem with Mocha Umber `#d98a4e`. Generate native `16`, `32`, and `48 px` HICONs for the active accent, select the appropriate small and large handles, and apply them with `WM_SETICON`. Release native handles when replaced or when the window closes.
- On launch, use the last selected palette saved under `%LOCALAPPDATA%\groxy-desk`. A fresh installation uses the Mocha Umber icon. Accept live palette updates only from the trusted local workbench over its existing native bridge, verify the palette or accent value, and update the current window. Save committed choices using the shared state lock. A palette preview must never persist as the last selected theme.

## 3. Header and footer

- In `.desk-header-left`, render `svg.desk-brand-badge.desk-about-emblem-header`, then `<h2 id="desk-heading-database" class="grex-heading desk-tabpanel-heading">DATAGRAB</h2>`, then `<span class="desk-version-badge">v1.6.5</span>`, then `nav.desk-menubar`.
- Use the supplied heading CSS with a `26 px` height and minimum height, flex centering, zero margin, `10 px` left padding, uppercase `11 px` bold text, `0.04em` tracking, and `--grex-text-muted`. Use the supplied version badge CSS with `6 px` left margin, `2px 6px` padding, `999 px` radius, `10 px` bold text, `0.03em` tracking, accent foreground, and a 14% accent background. Scope the About modal sizing override to its emblem.
- Remove `svg.desk-rail-icon-plug-footer` from `#desk-status-db` and retain the connection status text. Set `#desk-status-bar` to the supplied `36 px` height variable, flex layout, `space-between`, and `grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr)`.

## 4. Activity rail

- Use the exact two-path `512 × 512` plug-G supplied for `#desk-tab-database`, with the requested accent fills, strokes, and `40 × 40 px` SVG attributes. Copy `settings-svgrepo-com.svg` verbatim into `assets/` and render its exact cog path with `currentColor` in `#desk-rail-settings-btn`.
- Place `#desk-rail-uploads-btn` directly above Settings. Use a folder icon, the accessible label and title `Uploads & Media Library`, and open the existing Uploads category in one click.
- Use `align-self: center`, `flex-shrink: 0`, `width: 36px`, `height: 40px`, `border: 0`, and `padding: 0` for the collapse button. Set `margin-top: auto` on `button#desk-rail-user-btn`.

## 5. Spreadsheet sorting

- Copy the supplied sort SVG verbatim to `assets/sort-asc-desc.svg`. Use its up and down arrow geometry in an accessible `.desk-col-sort-btn` on the right of each filter input wrapper, with the existing filter icon on the left. Keep the first header row focused on the name and type. Preserve the existing sort cycle and exact decimal comparison.
- Keep both arrows muted while unsorted. In ascending or descending order highlight the corresponding arrow at full accent opacity and reduce the other muted arrow to `0.32` opacity. Reflect current order with `aria-sort` on the column header.

## 6. Startup splash

- From `0–550 ms`, scale in an oversized bold `DATAGRAB` wordmark and the themed emblem with a subtle elastic glow. From `550–1150 ms`, disperse the hero upwards into staggered translucent and solid accent bubbles using `dgHeroDisperse` and `dgBubbleFloat`. From `1150–1650 ms`, settle into the existing three-dot bouncing indicator and dissolve into the live Database Studio workbench.
- Use semantic Grex markup, CSS transforms and opacity, local assets, and a static or shortened reduced-motion path. Preserve the existing startup destination preference and onboarding timing.

## 7. Database connection modal

- Use the supplied SVG Repo action icons inside `#desk-db-conn-drawer .desk-conn-actions` alongside Connect. Disconnect uses `svgrepo-minus` at `30 × 30 px`, Edit `svgrepo-pen` at `22 × 22 px`, Delete `svgrepo-trash` at `18 × 20 px`, Switch `svgrepo-switch` at `26 × 26 px`, New Connection `svgrepo-plus` at `24 × 24 px` with `--grex-accent-hover` stroke, and Groxy Setup `svgrepo-ai-star` at `20 × 20 px`. Hide the duplicate bottom tunnel paragraph with a CSS class.
- Use the supplied drawer rules with fixed positioning, `28 px` inset, `1120 px` maximum width, `90vh` height, auto margin, `clamp(12px, 2vw, 24px)` padding, `1px solid var(--grex-border)`, `12 px` radius, `--grex-surface`, vertical overflow, a flex column with `12 px` gap, `0 16px 48px rgb(0 0 0 / 35%)` shadow, and full opacity. Use flex and `39 px` gap for both action groups. Use a `32 px` height, `12 px` inline padding, centered content, transparent background, and `--grex-text` for their connection buttons. Retain keyboard access and the modal's existing focus and narrow-window behavior.

## 8. Spreadsheet and Settings styles

- Set `.desk-col-name` to `inline-block`, `15 px`, and `6 px` right margin. Use `--grex-accent-foreground` for `td:hover` and `--grex-accent` for `.desk-db-grid td[data-active-cell]`. Remove the active-cell outline and offset while preserving visible keyboard focus and readable cell text. Remove `background-color` and `color` from the specified general button hover rule.
- Give `#desk-settings-categories` a flex column layout with `10 px` gap, `12px 8px` padding, and vertical scrolling. Remove its right border and background color.
- In `.desk-db-grid-wrap` and `.desk-db-table-wrap`, give both scrollbar axes `8 px` dimensions and hide directional buttons. Use `color-mix(in srgb, var(--grex-accent) 42%, var(--grex-surface-hover))` for the thumb, with `999 px` radius and a brighter hover state.

## 9. Verification and local installer

- Pass CGO-disabled Go build, vet, uncached tests, and `govulncheck`; frozen GRAB check and format parity; all Node tests; and the cross-layer integration suite. Verify zero `div` elements, `innerHTML` writes, dynamic evaluation, and unsafe URLs, alongside WCAG AA across themes, `ADR-025c` numeric fidelity, and `GROXY-SAFE-001` approval behavior.
- Verify startup and live native icon updates, first-run fallback, stale-profile pruning, concurrent isolated launches and shared preferences, CSS and keyboard behavior, and both motion preferences. Test side-by-side setup in isolation where practical, without operating on existing windows or SSH tunnels.
- Build `dist/DataGrab-Setup-1.6.5.exe` with `python scripts/package_release.py --version 1.6.5`. Verify package checksums and the packaged launcher smoke test. Keep `style backups/` ignored, preserve the frozen sibling repositories, and stop at the local installer for owner testing before any commit, tag, push, or release.

**Recommended Next Model & Effort Tier** GPT-6.2 Sol (High) for the Windows launcher, workbench, and verification after the owner approves this specification.
