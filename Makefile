# Hearth development commands. Run `make` to list them.

VENV      := .venv
PY        := $(VENV)/bin/python
INT_VENV  := .venv-integration
# Exports the variables in .env, if there is one.
LOAD_ENV  := set -a; [ ! -f .env ] || . ./.env; set +a;
# Keep in step with requirements.txt's homeassistant pin and the CI workflow.
PHCC      := pytest-homeassistant-custom-component==0.13.321

.DEFAULT_GOAL := help
.PHONY: help setup dev watch build check lint format test test-python test-frontend \
        test-integration bootstrap fake-house clean

help: ## List the commands
	@grep -hE '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-17s %s\n", $$1, $$2}'

setup: ## Install everything: Python venv, Home Assistant, test tools, npm packages
	@command -v uv >/dev/null || { echo "uv is required: https://docs.astral.sh/uv/"; exit 1; }
	uv venv --allow-existing -p 3.14 $(VENV)
	uv pip install --python $(PY) -r requirements.txt -r requirements_test.txt
	$(PY) scripts/install_component_requirements.py
	npm ci
	@test -f .env || cp .env.example .env

dev: build ## Build the frontend, then run Home Assistant on http://localhost:8123
	@test -e config/custom_components || ln -s ../custom_components config/custom_components
	@$(LOAD_ENV) $(VENV)/bin/hass --config ./config

watch: ## Rebuild the frontend on every change (run next to `make dev`)
	npm run build:dev

build: ## Build the frontend into custom_components/hearth/www/
	npm run build

check: lint test ## Everything CI checks, except the real-Home-Assistant tests
	npm run type-check
	npm run build

lint: ## Lint Python and TypeScript, without changing files
	$(PY) -m ruff check .
	$(PY) -m ruff format . --check
	npm run lint:check

format: ## Fix formatting and auto-fixable lint problems
	$(PY) -m ruff format .
	$(PY) -m ruff check . --fix
	npm run lint

test: test-python test-frontend ## Python and frontend unit tests

test-python: ## Python unit tests
	$(PY) -m pytest tests/python --ignore=tests/python/integration

test-frontend: ## Frontend unit tests (Vitest)
	npx vitest run

test-integration: ## Python tests against a real Home Assistant, in their own venv
	uv venv --allow-existing -p 3.14 $(INT_VENV)
	uv pip install --python $(INT_VENV)/bin/python $(PHCC)
	$(INT_VENV)/bin/python -m pytest tests/python/integration

bootstrap: ## Create the Home Assistant admin account and an HA_TOKEN in .env
	@$(LOAD_ENV) $(PY) config/bootstrap_ha_onboarding.py

fake-house: bootstrap ## Add the fake test house (rooms, floors, devices) to the running Home Assistant
	@$(LOAD_ENV) $(PY) config/setup_fake_house_full.py

clean: ## Delete the frontend build output
	git clean -fdX custom_components/hearth/www
