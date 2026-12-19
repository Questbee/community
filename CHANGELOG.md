# Changelog

All notable changes to the Questbee server platform are documented here.

---

## [1.1.0] — 2026-12-19

A new look for the web dashboard ("Field notes"), a dashboard that tells you how collection is going, and fixes for several bugs that broke basic use.

### Fixed
- **Every submission failed with a server error.** The webhooks table was never created by a migration, so saving any answer (web form, mobile sync, single or bulk) returned 500. Migration `006` creates it; it is skipped on databases that already have the table.
- **A wrong password reloaded the sign-in page with no message.** It now says the email and password don't match, and says so separately when the server can't be reached.
- **The dashboard didn't work when opened from another computer** (it called `localhost:8000`, which is that computer, not the server). It now uses the address the page was opened with, and the API accepts home-network addresses.
- **Submissions past the first 50 couldn't be seen.** The list now has **Load more**.
- The list endpoints for submissions and API keys no longer redirect to `localhost` when called without a trailing slash.
- Server errors are now written to the API log with the full traceback, instead of a bare 500 with nothing logged.
- `./questbee` showed `127.0.1.1` as the network address on many Linux machines. It now finds the real network address and prints it on start.

### New
- **Dashboard**: answers this week, all answers, live forms, connected phones; a 14-day activity chart; a setup checklist (project → form → publish → phone → first answer) that turns into "busiest forms" once you're set up.
- **Forms**: full names, answer count and last answer per form, "Live on phones" / "Draft", Edit and Answers buttons, project filter. **New form** works from the main Forms page (pick the project there).
- **Submissions**: the form's name on every row (was an id), filter by form with counts, a full-screen detail view on phones.
- **Mobile App**: the server address for phones is filled in when you open the dashboard by its network address.
- **Startup links**: the web container prints "This computer" and "On your network" links on start.
- **New look**: dark sidebar with a contour-map texture, amber and moss colours, a split sign-in page, and a menu that collapses on phones. Fonts are bundled, so nothing is downloaded from Google at build or run time.

### Upgrade
Run `./questbee update`. The database migration runs by itself when the API starts.

---

## [1.0.0] — 2026-03-25

First public release of the Community Edition.

### Features
- Form builder with 20+ field types including GPS, media, signatures, barcodes, and repeating groups
- Published/draft versioning — forms are locked on publish; edits create a new draft
- Offline-first mobile sync engine — bulk submission endpoint with device-UUID deduplication
- Web dashboard (Next.js 14) — form builder, submissions browser, media preview, export
- Data export: CSV (flat + repeat groups), GeoJSON, GPX, media ZIP, full package
- Headless API — project/form discovery and submission via API key for IoT and automation
- Webhooks — per-form HTTP callbacks on new submissions
- Role-based access control: Admin, Manager, Field Worker
- Multi-tenancy — one instance serves multiple isolated organizations
- QR code device pairing — no separate login required on the mobile device
- JWT auth for dashboard, API keys for headless, device tokens for mobile
- Docker Compose deployment — single command to run the full stack
- Admin: hard delete forms (cascades submissions and media) and empty projects
