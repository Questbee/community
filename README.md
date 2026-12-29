# Questbee

[![CI](https://github.com/Questbee/community/actions/workflows/ci.yml/badge.svg)](https://github.com/Questbee/community/actions/workflows/ci.yml)

**From the field to the paper.** Questbee is a free, open-source tool for collecting research data where there is no signal, checking it, and turning it into a dataset other people can use. It runs on your own computer or server.

Most field tools stop at a spreadsheet. Questbee carries on: it points out the records worth a second look, keeps a trail of every correction, and exports a documented package that opens in R or Python and is ready for a data repository.

![Results: what the answers to each question look like, with charts, a map and records to check](assets/screenshots/results.png)

<table>
<tr>
<td width="50%"><img src="assets/screenshots/builder.png" alt="Form builder with a species count template open"><br><sub><b>Build</b> from a template, from scratch, or from your KoboToolbox or ODK form.</sub></td>
<td width="50%"><img src="assets/screenshots/record.png" alt="One record with its map, readings and approve, flag and reject buttons"><br><sub><b>Check</b> each record, correct it with a reason, approve it.</sub></td>
</tr>
<tr>
<td width="50%"><img src="assets/screenshots/map.png" alt="Records on a map"><br><sub><b>See</b> where records come from while you can still go back.</sub></td>
<td width="50%"><img src="assets/screenshots/export.png" alt="Research package and package to publish"><br><sub><b>Publish</b> a package with codebook, scripts and citation.</sub></td>
</tr>
<tr>
<td width="50%" align="center"><img src="assets/screenshots/public-form.png" alt="A public form on a phone" width="45%"><br><sub><b>Invite the public</b> with a link or QR code. No app, no account.</sub></td>
<td width="50%" align="center"><img src="assets/screenshots/public-page.png" alt="A study's public page on a phone" width="45%"><br><sub><b>Show the study</b> on its own page: who, why, how many records.</sub></td>
</tr>
</table>

---

## What it does

**Before the field**
- Ten templates to start from: species counts, vegetation plots, water quality, soil samples, household surveys, interviews, archaeological finds, rock outcrops, community sightings and litter counts
- Opens **XLSForm** files, the format of KoboToolbox and ODK, and saves back to it. It tells you what it could not carry over
- 26 field types, including GPS points and routes, photos, audio, signatures, barcodes and repeating groups
- Limits, units, calculations and "show only when" rules, with a **Try it** button to test them
- Forms in several languages; people pick theirs

**In the field**
- An Android app that works with no signal and sends records when it returns
- Public links and QR codes for citizen science, with a consent text. They work in any phone browser, iPhones included, and keep a draft if the signal drops
- Limits are checked while the person is still there to fix them

**Back at the desk**
- Records worth a second look: values far from the rest, poor GPS, identical records, forms filled in too fast, files that never arrived
- Approve, flag or reject, one by one or many at a time
- Corrections need a reason, and the value as collected is kept
- Charts and a map for every form

**For the paper**
- A **research package**: tidy tables, a codebook, scripts for R and Python, the log of corrections, a citation file and machine-readable metadata ([Data Package](https://datapackage.org/))
- A **package to publish**: leaves out questions you marked personal, photos and rejected records, rounds positions, and adds a checklist to go through first
- A public page for the study
- A CSV address that R or Python can read, to keep an analysis up to date

**Under the hood**
- Runs on your own machine with Docker. No telemetry, no account with us, no limits on people or records
- Admin, manager and field worker roles; several organisations on one server
- API keys for sensors and scripts, and webhooks

> Questbee helps you prepare data for sharing, but it can't decide what is safe to publish. A combination of ordinary answers can still identify someone, so read the checklist in the package.

---

## Quickstart

**Windows 10 or 11**

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and open it once.
2. [Download the ZIP](https://github.com/Questbee/community/archive/refs/heads/main.zip), right-click it, choose **Extract All**, and put the folder where it can stay.
3. Double-click **install.bat** and answer its questions. If Windows says it protected your PC, click **More info**, then **Run anyway**.

**After that, on Windows:** open the folder, click its address bar, type `cmd` and press Enter. In the window that opens, type `questbee start` (it prints the address to open), `questbee stop` or `questbee update`. After restarting the computer, just open Docker Desktop: the server comes back by itself, unless you had stopped it.

**Mac**

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and open it once. Then in Terminal:

```bash
curl -fsSL https://github.com/Questbee/community/archive/main.tar.gz | tar xz && cd community-main && ./questbee install
```

**Linux**

```bash
git clone https://github.com/Questbee/community.git
cd community
./questbee install
```

Python and Git are optional: without them the installer downloads what it needs.

The setup wizard checks Docker, prompts for your admin email and password, generates strong random secrets, writes your `.env`, and starts all containers automatically.

When it's ready, the terminal prints two links to open the dashboard:

```
  This computer:    http://localhost:3000
  On your network:  http://192.168.1.42:3000   (phones, tablets, other computers)
  API docs:         http://localhost:8000/docs
```

Use the network link from any other device on the same Wi-Fi. When you open the dashboard that way, the **Mobile App** page fills in the server address for phones by itself.

Log in with the credentials you entered during setup. You will be asked to change the password the first time.

### Day-to-day commands

```
./questbee start      # start the server
./questbee stop       # stop the server
./questbee restart    # restart after editing .env
./questbee logs       # stream live logs
./questbee status     # check container health
./questbee update     # pull latest version and restart
./questbee hostname   # print all URLs (useful for mobile pairing)
./questbee help       # show all commands
```

Full reference: [docs/cli-reference](https://questbee.github.io/page/docs/cli-reference.html)

---

## Configuration

All configuration is through environment variables. See [`.env.example`](.env.example) for the full reference.

| Variable | Required | Description |
|---|---|---|
| `DB_PASSWORD` | Yes | PostgreSQL password |
| `SECRET_KEY` | Yes | JWT signing secret (32+ random chars) |
| `ADMIN_EMAIL` | No | First admin account email (default: `admin@yourorg.com`) |
| `ADMIN_PASSWORD` | No | First admin account password (default: `changeme`) |
| `ALLOWED_ORIGINS` | No | CORS origins for the dashboard (default: `http://localhost:3000`) |
| `MAX_UPLOAD_MB` | No | Largest photo or file accepted, in MB (default: 50) |
| `NEXT_PUBLIC_API_URL` | No | Only if the API has an address of its own. Otherwise the dashboard finds it by itself |

---

## Production deployment

Put this line in `.env`, so that every command, `./questbee update` included, uses the production settings:

```
COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml
```

It makes the dashboard and the API reachable only from the server itself, so a reverse proxy (Caddy, nginx, Traefik) can stand in front with HTTPS. It needs Docker Compose 2.24.4 or newer.

```bash
docker compose up -d --build
```

Key production checklist:
- Set strong `DB_PASSWORD` and `SECRET_KEY`
- Set `ALLOWED_ORIGINS` to your dashboard domain
- Send `/api/` to port 8000 and everything else to port 3000. The [deployment guide](https://questbee.github.io/page/docs/deployment.html) has a configuration to copy
- Put a reverse proxy with HTTPS in front of both services. **Public links need HTTPS**: phone browsers only share their position on secure pages
- Mount a persistent volume for media files (`/data/media`)

---

## Architecture

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│   Web dashboard │     │   Mobile app    │     │  Headless API   │
│   (Next.js 14)  │     │  (Expo/Android) │     │  (REST clients) │
└────────┬────────┘     └────────┬────────┘     └────────┬────────┘
         │                       │                        │
         └───────────────────────┼────────────────────────┘
                                 │
                    ┌────────────▼────────────┐
                    │      FastAPI backend     │
                    │  Python 3.11 / asyncpg  │
                    └────────────┬────────────┘
                                 │
                    ┌────────────▼────────────┐
                    │      PostgreSQL 15       │
                    └─────────────────────────┘
```

- **API** — FastAPI with async SQLAlchemy, Alembic migrations, JWT auth
- **Web** — Next.js 14 App Router, Tailwind CSS
- **Mobile** — Expo (React Native), SQLite offline store, background sync
- **Storage** — Media files on local disk (Docker volume), paths recorded in PostgreSQL

---

## Mobile app

The Android app is free to download, with no account needed on the phone.

**[Download APK → github.com/Questbee/app/releases](https://github.com/Questbee/app/releases)**

To connect it, open **Mobile App** in the dashboard, show the QR code, and scan it from the app. Your forms arrive by themselves.

The app's source code is not public. If your project needs its own version, with your name, language or a special instrument, [that can be arranged](https://questbee.github.io/page/pricing.html).

---

## Development

### API

```bash
cd api
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
# start a local postgres, then:
alembic upgrade head
uvicorn app.main:app --reload
```

### Web

```bash
cd web
npm install
NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1 npm run dev
```

### Tests

```bash
cd api && pytest          # some tests need DATABASE_URL to point at an empty, migrated PostgreSQL
cd web && npm test        # form rules, also run against the API's own cases
cd web && npm run lint && npm run typecheck
```

---

## Cite it

If Questbee helped with your research, please cite it. GitHub's **Cite this repository** button uses [CITATION.cff](CITATION.cff). Citations are what let a free research tool show that it is worth keeping alive.

## Take part

- **Used it in a study?** [Tell us about it](https://github.com/Questbee/community/issues/new?template=study.yml), and what was missing.
- **Have a protocol others could use?** [Propose a template](https://github.com/Questbee/community/issues/new?template=template.yml).
- **Speak another language?** The words people see when filling in a form are in [`web/src/lib/words.ts`](web/src/lib/words.ts): English, Spanish, Portuguese and French so far.
- **Need it adapted, hosted or supported?** See [services](https://questbee.github.io/page/pricing.html). They are what pays for the free version.

See [CONTRIBUTING.md](CONTRIBUTING.md) for code.

---

## License

The server platform (this repository) is MIT licensed. See [LICENSE](LICENSE).

The mobile app binary is free to use but its source is not included here.
