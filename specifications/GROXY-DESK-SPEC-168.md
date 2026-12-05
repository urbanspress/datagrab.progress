# DataGrab 1.6.8 local Windows candidate

**Status** The project owner's supplied 1.6.8 specification authorizes local implementation and a side-by-side Windows build for testing.

## Scope

- Build the Windows icon from the Obsidian Teal default palette. Verify the ICO, Go resource, and packaged launcher pixels. Match the versioned launcher and shortcut taskbar identities, refresh the Explorer shortcuts, and set both native window icon sizes at creation and after showing the window.
- Refresh WebView2 workbench assets across builds. Render the supplied Database Connections wordmark inline at the drawer's available width and keep Saved Connections visible while scrolling. Place the custom password visibility control inside the input box and hide the native reveal control.
- Use the bottom **Confirm saving changes** checkbox with `Save(N)` for all pending profile edits. Open the themed engine and remembered-value pickers from the field or chevron. Keep keyboard navigation and manual entry for remembered-value fields. Remove the SSH password or key passphrase and tunnel ID inputs from the drawer.
- Fade in the padded Quick Theme Picker, with the active theme first and favorites after it. Keep the Theme and Settings rail backgrounds active while their surfaces are open. Apply the supplied Uploads layout and remove tooltips from the column checklist.
- Combine the Database Studio export actions into one button immediately before New Row. Google Sheets stages TSV on the clipboard. Google Docs stages a formatted table. Open the selected Google editor in the system browser with the table or database name encoded in the creation URL.
- Use accent-only hover on the fullscreen button, remove cell tooltips, apply the shared tooltip shadow, and show Re-dock as text only.
- Apply the supplied DevTools styles for the theme swatches, grid and Columns pane, Database Studio toolbar and subpanels, Uploads dropzone, status bar, and Connections drawer. Use the supplied Expand, Bot, and Power SVGs. Remove the watermark copyright and the Structure icon. Hide the title bar in fullscreen.
- Replace both window icon sizes on the main window and its undocked spreadsheets when the theme changes. Release the old native icon handles after applying the new ones.
- Place Edit-ready mode immediately below Default database in General. Rename the third tab to Extended Options. Show picker highlight only for the current hovered or keyboard-focused option, and animate neighboring tabs over 150 ms once a dragged tab crosses their midpoints.
- Use a black, 60 px Database Studio toolbar above the spreadsheet, with the table picker and menus accessible over it. Fill the Columns toggle with the active theme accent, offset the center panel by 2 px, and size the Settings icon to 32 px.

## Verification

Run the Go build with CGO disabled, Go vet and uncached tests, the Go vulnerability scan, GRAB validation and format parity, frontend and cross-layer suites, and Windows WebView2 and installer acceptance. Package 1.6.8 in its own local output directory. Keep Git and release publication untouched.
