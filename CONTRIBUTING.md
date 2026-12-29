# Contributing

This page covers the development environment, the checks a change has to pass, and how releases work.
Bug reports and feature requests go in [GitHub issues](https://github.com/flatline-84/Hearth/issues).

## How the project is laid out

Hearth has two halves, released together:

- **The integration** (`custom_components/hearth/`, Python) runs inside Home Assistant. It creates the
  room, floor and house group entities, serves the frontend files, registers the **Hearth** panel, and
  answers the frontend's `hearth/get_config` WebSocket call with the user's options.
- **The dashboard strategy** (`src/`, TypeScript) runs in the browser. Home Assistant asks it for the
  dashboard and each view, and it builds them from the registries. It is bundled with Rspack into
  `custom_components/hearth/www/`.

[docs/architecture.md](docs/architecture.md) explains how the pieces fit.

```
custom_components/hearth/   the integration; www/ holds the build and the bundled third-party cards
src/                        the dashboard strategy: views/, cards/, chips/, popups/, Helper.ts
tests/python/               Python unit tests; integration/ runs against a real Home Assistant
tests/unit/                 frontend tests (Vitest)
config/                     the development Home Assistant's configuration and its fake house
scripts/                    helper scripts used by the Makefile, the devcontainer and CI
```

## Set up

### With the devcontainer

Open the repository in VS Code and choose **Reopen in Container**. The container runs `make setup` the
first time, which takes a few minutes. Then run `make dev`.

### On your own machine

You need [uv](https://docs.astral.sh/uv/), Node.js 24 and `make`. Then:

```sh
make setup   # .venv with Home Assistant and the test tools, plus the npm packages
make dev     # builds the frontend and starts Home Assistant on http://localhost:8123
```

`make setup` can be run again at any time, for example after a dependency changes.

## Run it

`make dev` rebuilds the frontend, then starts Home Assistant with the configuration in `config/`. Leave
it running, and in a second terminal run `make watch` to rebuild the frontend on every change. Reload
the browser to pick up a new build. Restart `make dev` after changing Python code.

### The fake house

`config/packages/fake_house.yaml` gives the development Home Assistant lights, covers, thermostats, media
players, switches and sensors whose values change by themselves. `make fake-house` then sets up the rooms
and floors and assigns every device to its room:

```sh
make fake-house   # run while `make dev` is running
```

The first time, it also creates the Home Assistant admin account and a long-lived token through the API,
and saves the token in `.env`. The admin password is printed once. Running it again is harmless.

In the devcontainer you don't need to run it: a background script waits for Home Assistant to start and
runs it for you. Its log is `/tmp/fake-house-watch.log`.

Then add Hearth to the development Home Assistant like a user would: **Settings → Devices & services →
Add integration → Hearth**.

## Check your change

```sh
make check              # lint, type check, unit tests and build: what CI runs
make test-integration   # the Python tests against a real Home Assistant, in their own venv
make format             # fix formatting and auto-fixable lint problems
```

Narrower commands: `make lint`, `make test-python`, `make test-frontend`.

CI runs all of these on every pull request and on `main`, along with Home Assistant's manifest check
(hassfest) and HACS validation. CI also builds the frontend and keeps it for a week as the
`build-output` artifact.

Unit tests don't show that the dashboard looks right. For a change you can see, try it in the
development Home Assistant, and say in the pull request what you checked.

## Rules

- **Never commit the frontend build.** `npm run build` writes `hearth-strategy.js` and its chunks to
  `custom_components/hearth/www/`; git ignores them, and CI fails if one is committed. The other files
  in `www/` (Browser Mod, Mushroom, card-mod, Swipe Card, Stack In Card, and the element guard) are
  committed third-party files: leave them out of feature work.
- **No hardcoded user-facing text.** Put it in `custom_components/hearth/translations/en.json`. Add the
  French to `fr.json` if you can: Home Assistant shows the English text for any key missing there.
- **Bug fixes come with a test** that fails without the fix.
- **Mind the minimum Home Assistant version** in `hacs.json`. Guard any newer API. CI runs part of the
  test suite on that version.
- **Don't change version numbers.** The repository stays at `0.0.0`, and a release stamps its tag's
  version (see below).
- **Commit messages** start with a type: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `ci:` or
  `chore:`.

## Releases

A release is a GitHub release. Publishing one runs `.github/workflows/release.yml`, which builds the
frontend, stamps the version, and attaches `hearth.zip`, the file HACS installs.

1. Go to **Releases → Draft a new release**.
2. Create a new tag on `main`, named after the version: `1.4.0`, or `1.5.0-beta.1` for a beta. Use
   [semantic versioning](https://semver.org/).
3. Click **Generate release notes**, then edit them if needed. The notes are grouped by pull request
   label; see `.github/release.yml`.
4. For a beta, tick **Set as a pre-release**. HACS only offers pre-releases to users who turned them
   on.
5. Click **Publish release**, and check that the workflow attached `hearth.zip`.

If the workflow fails, delete the release and its tag, fix the problem, and publish again.

## Updating Home Assistant

The development environment and CI use the Home Assistant version pinned in `requirements.txt`. To move
to a newer one:

1. Change `homeassistant==` in `requirements.txt`.
2. Change `pytest-homeassistant-custom-component==` in `.github/workflows/ci.yml` and in the `Makefile`
   (`PHCC`) to the release that pins the same Home Assistant version. Its changelog lists the version
   each release pins.
3. Run `make setup`, `make check` and `make test-integration`.

Raising the *minimum* version users need is a separate decision: it is `homeassistant` in `hacs.json`,
and the `python-ha-min` job in CI tests against it.
