# Instructions for coding agents

Hearth is a Home Assistant integration (`custom_components/hearth/`, Python) with a TypeScript dashboard
strategy (`src/`). [CONTRIBUTING.md](CONTRIBUTING.md) explains the layout, the development environment
and releases, and [docs/architecture.md](docs/architecture.md) how the pieces fit. Read both before a
non-trivial change.

## Before you finish

- Run `make check`. It runs ruff, ESLint, tsc, pytest, Vitest and the build, like CI. Run
  `make test-integration` too when you touch the integration's setup, reload or registry code.
- A bug fix comes with a test that fails without it.
- For a visible change, check it in the development Home Assistant (`make dev`, then `make fake-house`),
  or say that you couldn't.

## Rules

- Never commit anything that `npm run build` writes to `custom_components/hearth/www/`, and don't edit
  the committed third-party files there.
- No hardcoded user-facing text: add keys to `translations/en.json` (and to `fr.json` when you can).
- Don't use a Home Assistant API newer than the minimum version in `hacs.json` without a guard.
- Don't change the version in `package.json` or `manifest.json`: releases stamp it from the tag.
- Hearth has no Linus Brain or Magic Areas support. It only keeps their group entities out of its own
  counts (`OWN_AGGREGATE_PLATFORMS` and the Magic Areas device filter), so nothing is counted twice.
- Write code, comments, commit messages and docs in English. Commit subjects start with a type
  (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `ci:`, `chore:`).
- Never commit `.env`, a token, or the address of a Home Assistant instance.
