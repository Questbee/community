# Changelog

All notable changes to the Questbee server platform are documented here.

---

## [2.0.0] — 2026-12-27

**From the field to the paper.** Questbee used to end at a CSV file. It now checks what came in, keeps a trail of corrections, and exports a documented dataset you can publish.

### New
- **Studies.** A project can hold its title, summary, methods, authors with ORCID, ethics approval, funding and licence. These go into every package you export, and into a public page if you turn it on.
- **Results** for every form: a chart per question, a map, and a list of records worth checking (values far from the rest, poor GPS, identical records, forms filled in too fast, missing files).
- **Review.** Approve, flag or reject records, one or many at a time, with Undo.
- **Corrections with a trail.** Changing an answer needs a reason. The value as collected, who changed it and when are kept and exported.
- **Research package**: tidy tables, a codebook, scripts for R and Python, corrections, `CITATION.cff` and Data Package metadata.
- **Package to publish**: leaves out personal questions, photos and rejected records, rounds positions, and adds a checklist.
- **Public links and QR codes.** Anyone can answer from a browser, with a consent text. Drafts are kept and answers are sent again if the signal drops.
- **KoboToolbox and ODK forms.** Import and export XLSForm files, with a list of anything that could not be carried over.
- **Ten templates** for ecology, water, soil, households, interviews, archaeology, geology and citizen science.
- **Several languages in one form**, limits and units for numbers, a "personal data" mark, and **Try it** in the builder.
- **Read answers from R or Python** with an API key that has the `data:read` scope.
- The web form now has every field type, including GPS, photos and signatures.

### Fixed: data
- A required question hidden by a rule made the server refuse the whole record.
- Answers inside groups and "Other" write-ins were missing or unreadable in the CSV.
- Questions removed in a later version of a form disappeared from exports. Every version is now included.
- The end date of an export left out that day's records.
- **Timestamp** questions were never saved.
- Webhooks did not fire for answers sent with an API key.
- A photo sent again after a lost connection was stored twice.
- Two files with the same name in one record replaced each other.

- A dashboard with its own domain looked for the API at the wrong address. It now finds it by itself.
- `MAX_UPLOAD_MB` had no effect. It works now, and the default is 50 MB, the limit that was really in use.

### Fixed: security
- Sending records in bulk did not check who was sending. It now needs a paired phone.
- A crafted field name could write a file outside the media folder.
- Expired API keys kept working.
- Field workers could see everyone's records and edit forms. They now see only their own records.
- `docker-compose.prod.yml` said it closed ports 8000 and 3000, but left them open to the network. **If you use it, update and read the upgrade notes below.**
- Ten wrong passwords in five minutes now pause sign-in for that account.

### Changed
- An unanswered number in a calculation now gives an empty result, not one worked out as if it were zero.
- New passwords need at least 8 characters.
- API keys can be limited to sending or reading. Existing keys can send, as before.

### Upgrade
Back up first, then run `./questbee update`. Migration `007` runs by itself when the API starts. It only adds columns and one table.

If you use the production override, add `COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml` to `.env`, so `./questbee update` uses it too. It needs Docker Compose 2.24.4 or newer. A reverse proxy running in another container must now join the `external` network or run on the host, because the ports answer only on `127.0.0.1`.

Version 1.0 of the Android app still pairs, downloads forms and sends records to this server. It has limits that can cost you data. [App 2.0](https://github.com/Questbee/app/releases/latest) removes them: install it over the old one, without uninstalling first. On phones that still have version 1.0, avoid these:
- **Single choice with "Other".** The app doesn't show the question. If it is required, the form can't be sent. The soil, household and archaeology templates have one: change it to a single choice plus a text question.
- **Rules beyond simple comparisons**, such as `not(...)`, comparing dates or two questions, functions, or accented question ids. The question may stay hidden, or show when it shouldn't.
- **Calculations with functions**, such as `round(...)`, come out empty, and a missing number counts as zero. The litter template has one.
- **Photos, audio and files inside a group or repeat** stay on the phone.

The web form and public links have none of these limits.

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
