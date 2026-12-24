# Golf Handicap Tracker - Cloud Edition

A premium, PWA-ready golf score and activity tracker designed for high-performance use on the course.

See the [incident and rollback runbook](docs/RUNBOOK.md) for release recovery and player communications.

## 📱 PWA Features
- **Standalone Display**: Native application feel with dedicated splash screens and no browser chrome.
- **Service Worker Lifecycle**: [The service worker](public/sw.js) versions the app cache and removes old caches.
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

## Checking the documentation

Run `node scripts/check-doc-links.mjs` from the repository root with Node 22.
It checks local Markdown links and images, agent file imports, npm script names
and common repository paths in this README, the agent guides and `docs/`.
It runs offline without installing packages. It skips URL fragments and
external links and never runs the example commands.

## Local UX harness

See the [local UX guide](docs/LOCAL-UX-HARNESS.md) for prerequisites and
the interactive `npm run dev:emu` walkthrough. For a screenshot run, use
PowerShell or Git Bash from the repository root.

```sh
npm run ux:harness
```

The command starts isolated Auth and Firestore emulators on private ports,
builds the app for `demo-golf-tracker`, and seeds synthetic player, pending,
coach, and admin accounts. It checks the signed-out view too. Playwright runs
both phone and iPhone SE layouts and writes screenshots to
`docs/ux-harness-screenshots/`. The command creates this Git-ignored directory.
This opt-in suite has its own Playwright config and is excluded from
`npm run test:e2e`, so its fixed accounts do not affect the shared browser journeys. No Functions emulator is started; the offline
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

## 🧭 Navigation Lifecycle

[Navigation in `src/ui.js`](src/ui.js) opens the on-course tab for an active
round. Otherwise, it restores the last tab from local storage, defaulting to
on-course. `switchTab()` saves the selection, updates `AppState.activeTab` and
scrolls to the top.

The [admin tab](src/admin.js) refreshes its dashboard on click. The
[feed handler](src/app-v4.js) initializes the feed on first click and refreshes
it on subsequent clicks. The [coach dashboard](src/coach.js) loads its roster
when the dashboard is bound.

---

## Credits and licences

- **Code:** © the author, all rights reserved. See [LICENSE](LICENSE).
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
