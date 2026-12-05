# DataGrab 1.6.9 DevTools local candidate

**Status** The project owner's supplied 1.6.9 specification directs implementation and a side-by-side local build.

## Scope

- Apply the owner-supplied Database Studio grid, toolbar, Columns toggle, Settings icon, filter row, and theme swatch declarations.
- Remove the center status paragraph and the Database, Connections, and Settings titlebar buttons. Keep both optional SSH inputs absent. Render only the power icon, connection mode indicator, and connection label in the footer.
- Label the grid gutter Submissions and show the number of fetched rows in the filter row.
- Cycle the fullscreen button through normal, monitor-sized with the titlebar, and borderless with a floating restore button. Escape restores the original placement from either fullscreen state.
- Move neighboring tabs during pointer drag when the dragged tab crosses their midpoints. Confirm before opening a duplicate, or focus the existing tab. Each duplicate has its own tab state.
- Package the portable launcher, Inno Setup installer, and SHA-256 manifest under `dist/v1.6.9-devtools`. Keep existing packages and Git history intact.

## Verification

Record failing-first rendered tests, verify native fullscreen and window restoration, and run the Go, GRAB, frontend, and cross-layer gates before marking the candidate complete.
