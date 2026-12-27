# Contributing to Questbee Community Edition

Thank you for your interest in contributing.

## Before you start

- **Bug reports** — open a GitHub issue with steps to reproduce, expected vs actual behavior, and your Docker / OS version.
- **Feature requests** — open a GitHub issue describing the use case. Features that belong in the enterprise tier will be noted.
- **Security issues** — do not open a public issue. See [SECURITY.md](SECURITY.md).

## Not a programmer? You can still help

- **Tell us about your study** and what got in the way. This decides what gets built next.
- **Propose a template** from a protocol you know well.
- **Translate** the words people see when filling in a form (`web/src/lib/words.ts`).

## Development setup

See the **Development** section in [README.md](README.md) for how to run the API and web dashboard locally.

## Pull requests

1. Fork the repo and create a branch from `main`.
2. Keep changes focused — one feature or fix per PR.
3. For backend changes, add or update tests in `api/tests/`.
4. Run `ruff check api/` and `pytest api/` before opening the PR.
5. Run `npm run lint`, `npm test` and `npm run build` in `web/`. The rule cases in `api/tests/expression_cases.json` are shared: the browser and the server must agree on them.
6. Describe what the PR does and why in the description.

## Code style

- **Python** — `ruff` for linting, `black`-compatible formatting, line length 100.
- **TypeScript** — ESLint config from the repo; no `any` unless unavoidable.
- Do not commit `.env` or any file with real credentials.

## What we will not accept

- Changes that break the Docker Compose single-command deployment.
- Enterprise-only features submitted as community PRs.
- Dependencies that require external cloud services (no AWS SDK, no Stripe, etc.).
