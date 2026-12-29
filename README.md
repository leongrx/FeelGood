# FeelGood Fitness – v6.1

Mobile-first PWA for personal workouts, training history, skill progression and manual nutrition tracking. No build step or backend required. Deploy the static files with GitHub Pages.

## Tests

- `node --test tests/regression.test.cjs` (Node 20+; no packages required)
- Optional browser integration test: install Playwright locally (`npm install --no-save playwright`) and run `CHROMIUM_PATH=/path/to/chromium node tests/browser-smoke.cjs`. The test uses an ephemeral localhost server and synthetic data.

## v6.1 migration notes

- Keeps the existing `sf_*` storage keys, settings, templates, history, nutrition and active workout; historical volumes and dates are not recalculated.
- New calorie entries link to workouts by ID. Older links are removed only if a unique timestamp/label/calorie match is found. Ambiguous old records are retained.
- Isometric workouts created in v6.1 track seconds rather than rep-based volume; recognized in-progress legacy holds also retain their time units.
- Backup import validates before replacing data and saves the previous state locally. Download that copy in Setup. Unreadable stored values are retained locally under `sf_recovery_*` for recovery.
- New food/activity records use local calendar dates. Already stored day keys are not shifted automatically.
- Garmin imports use dates where recognized and skip repeat CSV/TCX records from the same export format; older entries without import IDs and equivalent records from different export formats cannot reliably be deduplicated.
- Timers use deadlines to catch up after browser throttling; browsers can still suspend vibration and timers when locked or backgrounded.
- The service worker caches only this app shell after successful installation. The setup page distinguishes the loaded app version from the latest GitHub main commit.

## Before merging

Export a backup from the current app. Test the optional browser smoke test on a machine with Chromium, then verify install/offline behavior, timer behavior with screen locked and live Bluetooth connect/disconnect on the actual device. Workout calorie estimates remain estimates; v6.1 does not change the calculation model.
