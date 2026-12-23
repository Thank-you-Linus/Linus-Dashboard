"""Elements hidden from non-admin users (TK-960, issue #247)."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from homeassistant.core import State
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er

import custom_components.linus_dashboard as integration
from custom_components.linus_dashboard import config_flow, non_admin
from custom_components.linus_dashboard.config_flow import LinusDashboardEditFlow
from custom_components.linus_dashboard.const import (
    CONF_ALARM_ENTITY_IDS,
    CONF_EXCLUDED_DOMAINS,
    CONF_EXCLUDED_TARGETS,
    CONF_NON_ADMIN_HIDDEN,
    CONF_NON_ADMIN_HIDDEN_DOMAINS,
    CONF_NON_ADMIN_HIDDEN_TARGETS,
    CONF_WEATHER_ENTITY,
)

TRANSLATIONS = Path(config_flow.__file__).parent / "translations"


class States:
    """hass.states stand-in with async_entity_ids."""

    def __init__(self) -> None:
        self._states: dict[str, State] = {}

    def set(self, entity_id: str, attributes: dict | None = None) -> None:
        self._states[entity_id] = State(entity_id, "on", attributes or {})

    def get(self, entity_id: str) -> State | None:
        return self._states.get(entity_id)

    def async_entity_ids(self) -> list[str]:
        return list(self._states)


def _entry(entity_id, *, device_id=None, area_id=None, labels=()):
    return SimpleNamespace(
        entity_id=entity_id, device_id=device_id, area_id=area_id, labels=set(labels)
    )


@pytest.fixture
def home(monkeypatch):
    """
    A small home.

    camera.door (device dev_cam, area entrance, floor ground), lock.front
    (area entrance), light.salon and light.kitchen, their group
    light.linus_dashboard_all_lights_global, a nested group of that group,
    sensor.tagged (label secret), weather.home and alarm_control_panel.home.
    """
    states = States()
    for entity_id in (
        "camera.door",
        "lock.front",
        "light.salon",
        "light.kitchen",
        "sensor.tagged",
        "weather.home",
        "alarm_control_panel.home",
        "alarm_control_panel.garage",
    ):
        states.set(entity_id)
    states.set(
        "light.linus_dashboard_all_lights_global",
        {"entity_id": ["light.salon", "light.kitchen"]},
    )
    states.set(
        "light.linus_dashboard_all_lights_area_kitchen",
        {"entity_id": ["light.kitchen"]},
    )
    states.set(
        "group.everything",
        {"entity_id": ["light.linus_dashboard_all_lights_global"]},
    )
    states.set(
        "sensor.linus_dashboard_health",
        {"entity_id": []},
    )
    entries = {
        "camera.door": _entry("camera.door", device_id="dev_cam"),
        "lock.front": _entry("lock.front", area_id="entrance"),
        "light.salon": _entry("light.salon", area_id="salon"),
        "light.kitchen": _entry("light.kitchen", area_id="kitchen"),
        "sensor.tagged": _entry("sensor.tagged", area_id="kitchen", labels=["secret"]),
        "alarm_control_panel.garage": _entry(
            "alarm_control_panel.garage", area_id="garage"
        ),
    }
    devices = {"dev_cam": SimpleNamespace(id="dev_cam", area_id="entrance")}
    areas = {
        "entrance": SimpleNamespace(id="entrance", floor_id="ground"),
        "salon": SimpleNamespace(id="salon", floor_id="first"),
        "kitchen": SimpleNamespace(id="kitchen", floor_id="first"),
        "garage": SimpleNamespace(id="garage", floor_id="outside"),
    }
    entity_reg = SimpleNamespace(entities=entries)
    device_reg = SimpleNamespace(async_get=devices.get)
    area_reg = SimpleNamespace(async_get_area=areas.get)
    monkeypatch.setattr(er, "async_get", lambda _hass: entity_reg)
    monkeypatch.setattr(dr, "async_get", lambda _hass: device_reg)
    monkeypatch.setattr(ar, "async_get", lambda _hass: area_reg)
    monkeypatch.setattr(
        er,
        "async_entries_for_label",
        lambda _reg, label: [e for e in entries.values() if label in e.labels],
    )
    monkeypatch.setattr(dr, "async_entries_for_label", lambda _reg, _label: [])
    monkeypatch.setattr(ar, "async_entries_for_label", lambda _reg, _label: [])
    return SimpleNamespace(states=states)


def _hidden(home, **options):
    return non_admin.hidden_entity_ids(SimpleNamespace(states=home.states), options)


def test_empty_settings_hide_nothing(home):
    assert _hidden(home) == set()
    assert (
        _hidden(
            home,
            **{CONF_NON_ADMIN_HIDDEN_DOMAINS: [], CONF_NON_ADMIN_HIDDEN_TARGETS: {}},
        )
        == set()
    )


def test_hidden_domain(home):
    hidden = _hidden(home, **{CONF_NON_ADMIN_HIDDEN_DOMAINS: ["camera"]})
    assert hidden == {"camera.door"}


def test_hidden_device_area_floor_label_and_entity(home):
    assert _hidden(
        home, **{CONF_NON_ADMIN_HIDDEN_TARGETS: {"device_id": ["dev_cam"]}}
    ) == {"camera.door"}
    assert _hidden(
        home, **{CONF_NON_ADMIN_HIDDEN_TARGETS: {"area_id": "entrance"}}
    ) == {"camera.door", "lock.front"}
    assert _hidden(
        home, **{CONF_NON_ADMIN_HIDDEN_TARGETS: {"floor_id": ["outside"]}}
    ) == {"alarm_control_panel.garage"}
    assert _hidden(
        home, **{CONF_NON_ADMIN_HIDDEN_TARGETS: {"label_id": ["secret"]}}
    ) == {"sensor.tagged"}
    assert _hidden(
        home, **{CONF_NON_ADMIN_HIDDEN_TARGETS: {"entity_id": ["lock.front"]}}
    ) == {"lock.front"}


def test_aggregate_with_a_hidden_member_is_hidden_at_any_depth(home):
    hidden = _hidden(
        home, **{CONF_NON_ADMIN_HIDDEN_TARGETS: {"entity_id": ["light.salon"]}}
    )
    assert hidden == {
        "light.salon",
        "light.linus_dashboard_all_lights_global",
        "group.everything",
    }
    # Negative: a group without the hidden member stays, so does its member.
    assert "light.linus_dashboard_all_lights_area_kitchen" not in hidden
    assert "light.kitchen" not in hidden


def test_group_cycle_does_not_loop(home):
    home.states.set("group.a", {"entity_id": ["group.b"]})
    home.states.set("group.b", {"entity_id": ["group.a", "lock.front"]})
    hidden = _hidden(home, **{CONF_NON_ADMIN_HIDDEN_DOMAINS: ["lock"]})
    assert {"group.a", "group.b", "lock.front"} <= hidden


BASE_CONFIG = {
    CONF_ALARM_ENTITY_IDS: ["alarm_control_panel.home", "alarm_control_panel.garage"],
    "weather_entity_id": "weather.home",
    CONF_EXCLUDED_DOMAINS: ["update"],
    CONF_EXCLUDED_TARGETS: {"entity_id": ["light.old"]},
}


def test_apply_to_config_merges_and_drops(home):
    options = {
        CONF_NON_ADMIN_HIDDEN_DOMAINS: ["weather"],
        CONF_NON_ADMIN_HIDDEN_TARGETS: {
            "entity_id": ["light.salon"],
            "area_id": ["garage"],
        },
    }
    result = non_admin.apply_to_config(
        SimpleNamespace(states=home.states), dict(BASE_CONFIG), options
    )
    assert result[CONF_EXCLUDED_DOMAINS] == ["update", "weather"]
    assert result[CONF_EXCLUDED_TARGETS] == {
        "entity_id": ["light.old", "light.salon"],
        "area_id": ["garage"],
    }
    assert result[CONF_ALARM_ENTITY_IDS] == ["alarm_control_panel.home"]
    assert result["weather_entity_id"] is None
    assert "light.linus_dashboard_all_lights_global" in result["hidden_entity_ids"]
    assert CONF_NON_ADMIN_HIDDEN_DOMAINS not in result
    assert CONF_NON_ADMIN_HIDDEN_TARGETS not in result


def test_apply_to_config_without_settings_is_unchanged(home):
    config = dict(BASE_CONFIG)
    assert (
        non_admin.apply_to_config(SimpleNamespace(states=home.states), config, {})
        is config
    )


# ---------------------------------------------------------------------------
# linus_dashboard/get_config
# ---------------------------------------------------------------------------


def _get_config(home, options, *, is_admin):
    hass = MagicMock()
    hass.states = home.states
    entry = MagicMock()
    entry.options = options
    hass.config_entries.async_entries = lambda _domain: [entry]
    tasks = []
    hass.async_create_background_task = lambda coro, *_a, **_k: tasks.append(coro)
    sent = []
    connection = MagicMock()
    connection.user.is_admin = is_admin
    connection.send_message = sent.append
    integration.websocket_get_entities(
        hass, connection, {"id": 1, "type": "linus_dashboard/get_config"}
    )
    for task in tasks:
        asyncio.run(task)
    assert len(sent) == 1
    return json.loads(json.dumps(sent[0]))["result"]


HIDING_OPTIONS = {
    CONF_ALARM_ENTITY_IDS: ["alarm_control_panel.home"],
    CONF_WEATHER_ENTITY: "weather.home",
    CONF_EXCLUDED_DOMAINS: ["update"],
    CONF_NON_ADMIN_HIDDEN_DOMAINS: ["camera", "alarm_control_panel"],
    CONF_NON_ADMIN_HIDDEN_TARGETS: {"entity_id": ["light.salon"]},
}


def test_admin_config_is_unchanged(home, monkeypatch):
    monkeypatch.setattr(integration.utils, "scene_colors", lambda _hass: {})
    with_settings = _get_config(home, HIDING_OPTIONS, is_admin=True)
    without = dict(HIDING_OPTIONS)
    del without[CONF_NON_ADMIN_HIDDEN_DOMAINS]
    del without[CONF_NON_ADMIN_HIDDEN_TARGETS]
    assert with_settings == _get_config(home, without, is_admin=True)
    assert "hidden_entity_ids" not in with_settings


def test_non_admin_config_hides(home):
    result = _get_config(home, HIDING_OPTIONS, is_admin=False)
    assert result[CONF_EXCLUDED_DOMAINS] == ["update", "camera", "alarm_control_panel"]
    assert result[CONF_EXCLUDED_TARGETS] == {"entity_id": ["light.salon"]}
    assert result[CONF_ALARM_ENTITY_IDS] == []
    assert result["weather_entity_id"] == "weather.home"
    assert set(result["hidden_entity_ids"]) == {
        "camera.door",
        "alarm_control_panel.home",
        "alarm_control_panel.garage",
        "light.salon",
        "light.linus_dashboard_all_lights_global",
        "group.everything",
    }
    assert CONF_NON_ADMIN_HIDDEN_DOMAINS not in result
    assert CONF_NON_ADMIN_HIDDEN_TARGETS not in result


def test_non_admin_without_settings_gets_the_admin_config(home, monkeypatch):
    monkeypatch.setattr(integration.utils, "scene_colors", lambda _hass: {})
    options = {CONF_EXCLUDED_DOMAINS: ["update"]}
    admin = _get_config(home, options, is_admin=True)
    guest = _get_config(home, options, is_admin=False)
    admin.pop("scene_colors")
    guest.pop("scene_colors")
    assert guest == admin


# ---------------------------------------------------------------------------
# Options form
# ---------------------------------------------------------------------------


@pytest.fixture
def flow(monkeypatch):
    entry = MagicMock()
    entry.options = {
        CONF_NON_ADMIN_HIDDEN_DOMAINS: ["camera"],
        CONF_NON_ADMIN_HIDDEN_TARGETS: {"device_id": ["dev_cam"]},
    }
    edit_flow = LinusDashboardEditFlow(entry)
    edit_flow.hass = MagicMock()

    async def fake_domains():
        return [
            {"value": "camera", "label": "Camera"},
            {"value": "lock", "label": "Lock"},
        ]

    async def fake_empty():
        return []

    async def fake_classes():
        return {}

    monkeypatch.setattr(edit_flow, "_get_domain_options", fake_domains)
    monkeypatch.setattr(edit_flow, "_get_integration_options", fake_empty)
    monkeypatch.setattr(edit_flow, "_get_device_class_options", fake_classes)
    monkeypatch.setattr(edit_flow, "_get_device_options", fake_empty)
    monkeypatch.setattr(edit_flow, "_get_available_dashboard_views", fake_empty)
    return edit_flow


def test_form_has_the_section_with_saved_values(flow):
    schema = asyncio.run(flow._build_form_schema())
    keys = {str(key): (key, value) for key, value in schema.schema.items()}
    assert CONF_NON_ADMIN_HIDDEN in keys
    key, hidden_section = keys[CONF_NON_ADMIN_HIDDEN]
    assert hidden_section.options["collapsed"] is False
    inner = {str(k): k for k in hidden_section.schema.schema}
    assert inner[CONF_NON_ADMIN_HIDDEN_DOMAINS].default() == ["Camera"]
    assert inner[CONF_NON_ADMIN_HIDDEN_TARGETS].default() == {"device_id": ["dev_cam"]}


def test_form_section_collapsed_when_empty(flow):
    flow._config_entry.options = {}
    schema = asyncio.run(flow._build_form_schema())
    hidden_section = {str(k): v for k, v in schema.schema.items()}[
        CONF_NON_ADMIN_HIDDEN
    ]
    assert hidden_section.options["collapsed"] is True


def test_submitted_section_is_stored_flat(flow):
    processed = asyncio.run(
        flow._process_form_data({
            CONF_EXCLUDED_DOMAINS: ["Lock"],
            CONF_NON_ADMIN_HIDDEN: {
                CONF_NON_ADMIN_HIDDEN_DOMAINS: ["Camera"],
                CONF_NON_ADMIN_HIDDEN_TARGETS: {"entity_id": ["lock.front"]},
            },
        })
    )
    assert processed[CONF_EXCLUDED_DOMAINS] == ["lock"]
    assert processed[CONF_NON_ADMIN_HIDDEN_DOMAINS] == ["camera"]
    assert processed[CONF_NON_ADMIN_HIDDEN_TARGETS] == {"entity_id": ["lock.front"]}
    assert CONF_NON_ADMIN_HIDDEN not in processed


@pytest.mark.parametrize("lang", ["en", "fr"])
def test_translations_say_it_is_not_a_security_boundary(lang):
    init = json.loads((TRANSLATIONS / f"{lang}.json").read_text(encoding="utf-8"))[
        "options"
    ]["step"]["init"]
    hidden = init["sections"][CONF_NON_ADMIN_HIDDEN]
    phrase = {
        "en": "not a security boundary",
        "fr": "pas une frontière de sécurité",
    }[lang]
    assert phrase in hidden["description"]
    for key in (CONF_NON_ADMIN_HIDDEN_DOMAINS, CONF_NON_ADMIN_HIDDEN_TARGETS):
        assert hidden["data"][key]
        assert phrase in hidden["data_description"][key]
