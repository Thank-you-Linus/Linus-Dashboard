"""
Reloading the config entry on a real HomeAssistant.

Every other reload used to end in setup_error: `RuntimeError: Added route will
never be executed, method GET is already registered`, because each
async_setup_entry registered the bundled JS files as static paths again on a
router that cannot drop a route while Home Assistant runs. Depending on the
registration order, main fails either with that RuntimeError on reload or
silently, with the same GET route registered twice; the single-route
assertion below catches both. The unit tests
(tests/python/test_reload_static_paths.py) use an HTTP double; this goes
through the real `http` component and its aiohttp router, the real config
entries manager, the real platforms and the real options update listener.
Only what needs the frontend is replaced: the Lovelace dashboards collection,
the panel registration/removal and the Lovelace resources.

Run by the CI `python-tests-integration` job (see
test_offline_nested_integration.py for why it is a separate process).
"""

from __future__ import annotations

from types import SimpleNamespace
from typing import TYPE_CHECKING

import pytest

pytest.importorskip("pytest_homeassistant_custom_component")

from homeassistant.components.frontend import DATA_EXTRA_MODULE_URL, UrlManager
from homeassistant.config_entries import ConfigEntryState
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

import custom_components.hearth as integration
from custom_components.hearth.const import CONF_HIDE_GREETING, DOMAIN

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

# The whole www/ directory is served under one prefix so the content-hashed
# chunks hearth-strategy.js loads with dynamic import() are reachable too.
STATIC_DIR_URL = f"/{DOMAIN}_files/www"
RELOADS = 5


@pytest.fixture
async def frontend_stub(
    hass: HomeAssistant, enable_custom_integrations, monkeypatch
) -> SimpleNamespace:
    """Real `http`; panel and Lovelace resources counted instead of served."""
    ctx = SimpleNamespace(panels={}, loads=0)
    assert await async_setup_component(hass, "http", {})
    hass.data["lovelace"] = SimpleNamespace(dashboards={})

    def fake_register_panel(_hass, url_path, _mode, config, _update):
        if url_path in ctx.panels:
            msg = f"Overwriting panel {url_path}"
            raise ValueError(msg)
        ctx.panels[url_path] = config
        ctx.loads += 1

    def fake_remove_panel(_hass, url_path):
        ctx.panels.pop(url_path)

    async def fake_init_resource(_hass, _url, _ver):
        return True

    monkeypatch.setattr(integration, "_register_panel", fake_register_panel)
    monkeypatch.setattr(integration.frontend, "async_remove_panel", fake_remove_panel)
    monkeypatch.setattr(integration.utils, "init_resource", fake_init_resource)

    async def fake_should_skip(_hass, _filename, _own_base_url):
        return None

    monkeypatch.setattr(
        integration.utils, "should_skip_vendored_resource", fake_should_skip
    )
    return ctx


def _static_get_routes(hass: HomeAssistant) -> list[str]:
    return [
        route.resource.canonical
        for route in hass.http.app.router.routes()
        if route.method == "GET"
        and route.resource is not None
        and route.resource.canonical.startswith(STATIC_DIR_URL)
    ]


def _assert_one_static_route_and_one_panel(
    hass: HomeAssistant, ctx: SimpleNamespace
) -> None:
    # One directory registration = two GET routes on the router: HA adds the
    # aiohttp StaticResource (serves files under the prefix) plus a plain GET
    # route for the exact URL. Registering it again would double this.
    assert _static_get_routes(hass) == [STATIC_DIR_URL] * 2
    assert list(ctx.panels) == [DOMAIN]


async def test_reload_via_config_entries_five_times(
    hass: HomeAssistant, frontend_stub: SimpleNamespace
):
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED

    for _ in range(RELOADS):
        assert await hass.config_entries.async_reload(entry.entry_id)
        await hass.async_block_till_done()
        assert entry.state is ConfigEntryState.LOADED

    assert frontend_stub.loads == RELOADS + 1
    _assert_one_static_route_and_one_panel(hass, frontend_stub)


async def test_options_change_reloads_entry(
    hass: HomeAssistant, frontend_stub: SimpleNamespace
):
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    for _ in range(2):
        assert await hass.config_entries.async_reload(entry.entry_id)
        await hass.async_block_till_done()
        assert entry.state is ConfigEntryState.LOADED
    loads_before = frontend_stub.loads

    hass.config_entries.async_update_entry(entry, options={CONF_HIDE_GREETING: True})
    await hass.async_block_till_done()

    assert frontend_stub.loads == loads_before + 1
    assert entry.state is ConfigEntryState.LOADED
    _assert_one_static_route_and_one_panel(hass, frontend_stub)


async def test_card_mod_is_an_extra_module_while_hearth_is_loaded(
    hass: HomeAssistant, frontend_stub: SimpleNamespace
):
    old = "/hacsfiles/lovelace-card-mod/card-mod.js?hacstag=1"
    new = "/hacsfiles/lovelace-card-mod/card-mod.js?hacstag=2"
    items = [{"id": "1", "type": "module", "url": old}]
    hass.data["lovelace"].resources = SimpleNamespace(async_items=lambda: items)
    extra = UrlManager(lambda _change, _url: None, [])
    hass.data[DATA_EXTRA_MODULE_URL] = extra
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)

    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert extra.urls == {old}

    items[0]["url"] = new
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert extra.urls == {new}

    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert extra.urls == frozenset()
