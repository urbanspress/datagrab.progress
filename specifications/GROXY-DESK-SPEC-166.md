# DataGrab v1.6.6 desktop candidate

**Status** Approved for local implementation by the project owner in the supplied 2026-11-29 v1.6.6 specification.

- Center Settings and Uploads with 4 px spacing. Place the vertical `DATAGRAB©` watermark directly above the account button. Open Database Studio by default and keep its Data Grid View available in the Database menu. Open Database Connections from the account button or the existing menu and status controls. Remove the title-bar wordmark heading and the two footer status groups. Place the Columns sidebar toggle in the Database Studio toolbar.
- Place Refresh immediately after Redo. Reload the active table through the existing read-only rows endpoint while retaining its column selection, filters, and sort when those columns still exist.
- Sort the displayed rows by the first column on initial load. The first click on any column starts in A–Z order, which highlights the down arrow. Selecting that column again toggles between Z–A and A–Z. Keep exact integer, decimal, and chronological comparisons.
- Extend the animated splash from 1,650 ms to 3,650 ms and show the theme-colored version after the DataGrab burst. Preserve the reduced-motion path.
- Build the local Windows candidate in a version-specific output and installation directory. Verify the Go, GRAB, frontend, integration, and Windows launch gates. Leave the prior builds and Git history in place for owner testing.
