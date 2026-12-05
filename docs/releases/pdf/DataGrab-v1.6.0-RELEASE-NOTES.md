# DataGrab v1.6.0

### Release Type & Affected Layers

- **Release Version & SemVer Tier** `v1.6.0` (`MINOR 1.x.0`, backward-compatible desktop features)
- **Affected Layer(s)** `DataGrab` (`urbanspress/datagrab.progress` and `urbanspress/datagrab.stable`)
- **Neighboring Layer Upgrade Required?** No

| Ecosystem Layer | Repository | Required Version Range | Touched in This Release? | Neighbor Upgrade Required? |
|---|---|---|---|---|
| **Core Language, Bytecode VM & Grisp Server** | `urbanspress/grab` | `>= v1.1.0 (< v2.0.0)` | No | No |
| **Reactive Frontend Runtime & 20-Element Library** | `urbanspress/grex-js` | `>= v1.0.0 (< v2.0.0)` | No | No |
| **Flagship Zero-Plugin CMS** | `urbanspress/grablab-cms` | `>= v1.0.1 (< v2.0.0)` | No | No |
| **Exclusive Visual Theme & Studio** | `urbanspress/grex-builder` | `>= v1.0.0 (< v2.0.0)` | No | No |
| **Autonomous Design, Content & SEO Agent** | `urbanspress/groxy-ai` | `>= v1.0.0 (< v2.0.0)` | No | No |
| **Scaffolder, Orchestrator & VPS Panel** | `urbanspress/grabman`, `urbanspress/grabtaculous`, `urbanspress/gashboard` | `>= v1.0.0 (< v2.0.0)` | No | No |
| **Native Desktop Vibe-Coding IDE & Studio** | `urbanspress/datagrab.stable` | `>= v1.6.0 (< v2.0.0)` | Yes | No |

### Changes

- Open Code Studio, Browser & Radar, Grex Builder, or Fleet from the 32px title bar. Use the left rail to open Database Studio, search schema objects, change theme, or open the connection drawer. Settings opens appearance, connection, and editor preferences.
- Pick a saved database or set up a new connection in the drawer. The status dot turns green after DataGrab verifies the connection. Press Escape to close the drawer and return to its opener.
- Open multiple tables and switch between them without mixing rows or pending edits. The single Refresh button reloads the active table or the schema. SQL keeps its own editors, and database writes retain the approval and snapshot workflow.
- The Windows app is now named DataGrab. The Windows launcher and Inno Setup installer embed the emerald icon.

Install with `DataGrab-Setup-1.6.0.exe` and open `DataGrab-v1.6.0-Guide.pdf` for the walkthrough. Verify downloads with `SHA256SUMS.txt`.
