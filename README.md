# Golf Handicap Tracker - Cloud Edition

A premium, PWA-ready golf score and activity tracker designed for high-performance use on the course.

## 📱 PWA Features
- **Standalone Display**: Native application feel with dedicated splash screens and no browser chrome.
- **Service Worker Lifecycle**: Automated cache purging and version management (currently v6.7.5).
- **Safe Area Support**: Optimized for edge-to-edge mobile displays with `safe-area-inset` protection for navigation.
- **Glassmorphism UI**: High-end translucent navigation with backdrop blurring for a premium experience.
- **GPS Integration**: Real-time yardage tracking (Front/Center/Back) with high-contrast, glove-friendly font sizes.

## 🔥 Firestore Architecture

The application uses Google Firestore for real-time synchronization across devices.

### `/users` Collection
Stores player identity and permission tiers.
- `displayName`: Player's public name.
- `handicapIndex`: The current calculated WHS Index.
- `isAdmin`: Boolean flag for Administrative Dashboard access.
- `isCoach`: Boolean flag for Coach Portal access.
- `following`: Sub-collection of followed player UIDs for social feed integration.
- `coaches`: Array of coach UIDs permitted to view the player's data.

### `/whs_rounds` Collection
Stores official round data for handicap calculation.
- `course`: Name of the golf course.
- `date`: Firestore Timestamp of the round.
- `adjustedGross`: The AGS used for WHS calculations.
- `rating / slope`: Course difficulty metrics.
- `stats`: Optional nested object containing `putts`, `gir`, and `fwy` hit percentages.
- Bingo Bango Bongo rounds also store `sideGame` as `bbb` and `bbbAwards` by hole number.
  Each new card includes only that player's wins, e.g. `{10: {bingo: "myUid"}}`,
  or `{}` for no wins. Only live state and the local group backup need all winners.
  Awards are independent of strokes and handicaps.

### `/shots` Collection
Stores granular tracking data for live rounds.
- `holeNumber`: The hole index (1-18).
- `club`: The club used (e.g., Driver, 7i, SW).
- `outcome`: The result of the shot (e.g., Fairway, Green, Miss-Left).
- `coordX / coordY`: Visual coordinates for shot plotting.

## Command help and exit codes

Use Node 24 and run `npm ci` from the repository root. For npm scripts, put
`--` before the flags you want npm to forward. For example, run
`npm run test:rules -- --help` or `npm run dev:emu -- --help` to see the
options without starting emulators. Direct commands accept `-h` or `--help`.

| Task | Where to start |
| --- | --- |
| Develop, build or preview | `npm run dev`, `build` and `preview` forward Vite options. |
| Unit and acceptance tests | `npm test` and `npm run test:unit` run the same Vitest suite. Use `npm run test:acceptance` for acceptance tests. |
| Emulator tests | `test:rules`, `test:auth` and `test:offline` use `node scripts/run-emulator-tests.mjs --help`. The runner reads `firebase.json` by default. Pin a port with e.g. `EMU_FIRESTORE_PORT`. |
| Browser tests | `npm run test:e2e -- --help` describes the standard launcher. `node scripts/run-e2e-isolated.mjs --help` describes private ports. Both forward Playwright test options. |
| Visual evidence | Use `node tests/visual/compare-results.mjs --help` for the comparison inputs or `node tests/visual/compare-selfcheck.mjs` for fixture tests. |
| Course files | Check the arguments before a download or merge with `node scripts/<command>.mjs --help`. The commands are `fetch-osm-holes`, `fetch-hole-imagery`, `fetch-course-context-imagery`, `validate-traced-holes` and `merge-traced-holes`. |
| Local hand-trace preview | Install the additional dependencies with `npm ci --prefix functions`. With Firestore running on loopback port 8080, run `node scripts/export-hand-traces.mjs --course keperra --emulator`. The default dry run leaves course files unchanged. |

Repository commands print help to stdout and exit 0. They report bad arguments
on stderr with usage and exit 2. Missing files, invalid configuration and
failed validation exit 1. The imagery batch also exits 2 for failed holes,
retaining successful downloads. The emulator runner exits 42 for an occupied
port. Once a test tool starts, its exit status passes through.

## Local UX harness

Run the demo-only UX views from the repository root in PowerShell or Git Bash:

```sh
npm run ux:harness
```

The command starts isolated Auth and Firestore emulators on private ports,
builds the app for `demo-golf-tracker`, and seeds synthetic player, pending,
coach, and admin accounts. It checks the signed-out view too. Playwright runs
both phone and iPhone SE layouts, writes synthetic screenshots to
`docs/ux-harness-screenshots/`. This opt-in suite has its own Playwright config
and is excluded from `npm run test:e2e`, so its fixed accounts do not affect
the shared browser journeys. No Functions emulator is started; the offline
demo project and existing network guards prevent production AI calls.
The pending persona has a verified email and is waiting for admin approval.

Use your shell's existing temporary directory settings. If the default private ports are occupied,
choose a free range using `E2E_PORT_BASE` (1024–55000); the runner adds 8080 for
Firestore, 9099 for Auth, and 4300 for the preview. For example, in PowerShell:

```powershell
$env:E2E_PORT_BASE = '47000'
npm run ux:harness
```

Or in Git Bash: `E2E_PORT_BASE=47000 npm run ux:harness`.

---

## 🧭 Navigation Lifecycle (v6.7.5)

The application employs a **Dynamic Refresh Architecture** to ensure data consistency without full-page reloads.

1.  **Direct Boot**: Upon authentication, the `Security Heartbeat` automatically redirects the user to their last-visted tab (persisted in `localStorage`).
2.  **Universal Hooks**: The `switchTab` navigation bridge triggers specific "Lifecycle Hooks" for dynamic modules:
    - **Admin Dashboard**: Triggers `refreshAdminDashboard()` to fetch the latest user management list.
    - **Coach Portal**: Triggers `refreshCoachDashboard()` to sync the athlete roster.
    - **Social Feed**: Triggers `refreshSocialFeed()` to pull the latest activity from your network.
3.  **Scroll Reset**: Every tab switch automatically executes `window.scrollTo(0, 0)` for a clean UI entry.
4.  **Authorized Initialization**: Admin and Coach specific logic is initialized **only after** roles are confirmed by the Firebase Auth callback, preventing empty dashboards.

---

## Credits and licences

- **Code:** © the author, all rights reserved. See `LICENSE`.
- **Course maps:** © OpenStreetMap contributors, available under the Open Database
  Licence (ODbL): https://www.openstreetmap.org/copyright
- **Aerial imagery** (`public/courses/imagery/`, and fairway lines traced from it):
  Includes material © State of Queensland (Department of Natural Resources and Mines,
  Manufacturing and Regional and Rural Development); © Planet Labs Netherlands B.V.
  reproduced under licence from Planet and Geoplex, all rights reserved. Source:
  Queensland Imagery – Latest State Program Public Basemap Service,
  https://www.data.qld.gov.au/dataset/queensland-imagery-latest-state-program-public-basemap-service.
  The service mixes State imagery (CC BY 4.0) with Planet imagery (CC BY-SA 4.0); the
  images here are used under Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0),
  https://creativecommons.org/licenses/by-sa/4.0/, which meets the terms of both.
  Changes: the images were cropped and resized from the original, and fairway lines
  were traced from them. These image files and traced lines keep that licence,
  separate from the code's.

  In consideration of the State of Queensland permitting use of this data you
  acknowledge and agree that the State gives no warranty in relation to the data
  (including accuracy, reliability, completeness, currency or suitability) and accepts
  no liability (including without limitation, liability in negligence) for any loss,
  damage or costs (including consequential damage) relating to any use of the data.
- **Font:** Outfit, SIL Open Font License, loaded from Google Fonts.
