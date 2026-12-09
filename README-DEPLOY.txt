SHADAB PHARMACY — DEEP FORENSIC LIGHT MODE REPAIR
Build date: 10 December 2026

DEPLOYMENT
Upload ALL files in this directory to the SAME GitHub Pages root folder:
- index.html
- sw.js
- manifest.webmanifest
- icon-192.png
- icon-512.png
- apple-touch-icon.png
- FORENSIC-AUDIT-REPORT.txt

WHAT CHANGED
- Module-specific light theme surfaces and text colors were corrected across Reminders,
  Audit Center, Company Contacts, Customer Contacts, New Product Catalogue, Master Route
  Planner, Salesman Expenses, Summary Detail and the main Admin/dashboard screens.
- A same-origin iframe bridge applies the selected theme to Supply Control and Summary
  Scanner UI chrome. It deliberately preserves the scanned document pages/images.
- The legacy pull-to-refresh handler that called location.reload() was removed. Only the
  single capture-phase refreshAndHydrate flow remains, and open modal/module gestures are
  excluded. Refresh no longer intentionally reloads the whole app or restarts its logo.
- Service-worker cache namespace is bumped to v2 to retire the prior shell cache.

SAFETY
- Firebase Rules/configuration not changed.
- Existing 1-hour auto-sync and immediate Manual Sync cadence/logic not rewritten.
- Existing data keys and historical records not deleted or migrated.
- No paid APIs or paid third-party services added.

VERIFICATION LIMIT
Static JS syntax, CSS parsing, duplicate-ID, manifest and service-worker syntax checks passed.
Physical iPhone Safari/PWA, Android Chrome/PWA, Desktop and live Firebase tests are NOT
claimed as completed. Verify after deployment on each target device.
