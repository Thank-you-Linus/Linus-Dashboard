"""
Group scope options: the levels (area, floor, global) each kind of group is
built at, and the skipping of single-member groups.

A level that is not built hands its members up to the next one, so a floor
group without area groups contains the raw entities of its areas.
"""

from __future__ import annotations

import asyncio
from types import SimpleNamespace

import pytest

from custom_components.linus_dashboard import entity_group
from custom_components.linus_dashboard.config_flow import LinusDashboardEditFlow
from custom_components.linus_dashboard.const import (
    CONF_GROUP_SCOPES,
    CONF_SKIP_SINGLE_MEMBER_GROUPS,
    GROUP_KINDS,
    GROUP_SCOPES,
)
from custom_components.linus_dashboard.entity_group import (
    ExclusionConfig,
    GroupScopeConfig,
    build_nested_domain_groups,
    build_scoped_groups,
)
from custom_components.linus_dashboard.sensor import LinusDashboardHealthSensor


def _build(scope_config, area_members, floor_areas):
    def make(unique_id, members):
        return SimpleNamespace(
            entity_id=f"group.{unique_id}", unique_id=unique_id, members=members
        )

    entities = build_scoped_groups(
        scope_config,
        area_members,
        floor_areas,
        make_area=lambda area_id, members: make(f"area_{area_id}", members),
        make_floor=lambda floor_id, members: make(f"floor_{floor_id}", members),
        make_global=lambda members: make("global", members),
    )
    return {entity.unique_id: entity.members for entity in entities}


AREAS = {"salon": ["climate.salon"], "cuisine": ["climate.a", "climate.b"]}
FLOORS = {"ground": ["salon", "cuisine"]}


def test_every_level_by_default_nests_groups_as_before():
    assert _build(GroupScopeConfig(), AREAS, FLOORS) == {
        "area_salon": ["climate.salon"],
        "area_cuisine": ["climate.a", "climate.b"],
        "floor_ground": ["group.area_salon", "group.area_cuisine"],
        "global": ["group.floor_ground"],
    }


def test_without_area_groups_floor_group_contains_raw_entities():
    config = GroupScopeConfig(scopes=frozenset({"floor", "global"}))
    assert _build(config, AREAS, FLOORS) == {
        "floor_ground": ["climate.salon", "climate.a", "climate.b"],
        "global": ["group.floor_ground"],
    }


def test_without_floor_groups_global_group_contains_area_groups():
    config = GroupScopeConfig(scopes=frozenset({"area", "global"}))
    assert _build(config, AREAS, FLOORS) == {
        "area_salon": ["climate.salon"],
        "area_cuisine": ["climate.a", "climate.b"],
        "global": ["group.area_salon", "group.area_cuisine"],
    }


def test_no_level_builds_nothing():
    assert _build(GroupScopeConfig(scopes=frozenset()), AREAS, FLOORS) == {}


def test_single_member_groups_are_skipped_and_their_member_moves_up():
    config = GroupScopeConfig(skip_single_member=True)
    # salon has one thermostat: no group, the floor takes the thermostat
    # itself. One floor only: the global group would duplicate it.
    assert _build(config, AREAS, FLOORS) == {
        "area_cuisine": ["climate.a", "climate.b"],
        "floor_ground": ["climate.salon", "group.area_cuisine"],
    }


def test_scope_config_from_options():
    entry = SimpleNamespace(
        options={
            CONF_GROUP_SCOPES: {"climate": ["floor"], "fan": []},
            CONF_SKIP_SINGLE_MEMBER_GROUPS: ["climate"],
        }
    )
    climate = GroupScopeConfig.from_config_entry(entry, "climate")
    assert climate.scopes == {"floor"}
    assert climate.skip_single_member is True
    assert GroupScopeConfig.from_config_entry(entry, "fan").scopes == set()
    # A kind the options never mention keeps every level.
    light = GroupScopeConfig.from_config_entry(entry, "light")
    assert light.scopes == set(GROUP_SCOPES)
    assert light.skip_single_member is False
    assert (
        GroupScopeConfig.from_config_entry(SimpleNamespace(options={}), "light")
        == GroupScopeConfig()
    )


def test_domain_groups_follow_the_options_of_their_domain(
    entity_reg, mock_hass, mock_config_entry, fake_states, monkeypatch
):
    monkeypatch.setattr(entity_group, "ensure_area_device_placed", lambda *_a: None)
    for entity_id, area_id in [
        ("climate.salon", "salon"),
        ("climate.chambre", "chambre"),
    ]:
        entity_reg.add(entity_id, area_id=area_id)
        fake_states.set(entity_id, "heat")
    mock_config_entry.options = {CONF_GROUP_SCOPES: {"climate": ["floor"]}}

    def factory(_hass, unique_id, _key, _placeholders, _device_info, members):
        return SimpleNamespace(
            entity_id=f"climate.{unique_id}", unique_id=unique_id, members=members
        )

    entities = asyncio.run(
        build_nested_domain_groups(
            mock_hass,
            mock_config_entry,
            ExclusionConfig(),
            domain="climate",
            unique_id_prefix="linus_dashboard_climate_group",
            translation_key="climate_group",
            translation_key_global="climate_group_global",
            entity_factory=factory,
        )
    )

    assert [(e.unique_id, sorted(e.members)) for e in entities] == [
        (
            "linus_dashboard_climate_group_floor_ground",
            ["climate.chambre", "climate.salon"],
        )
    ]


def test_health_sensor_reads_child_sensors_and_checks_raw_members(
    mock_hass, fake_states
):
    fake_states.set(
        "sensor.linus_dashboard_unavailable_area_salon",
        "1",
        {"entity_id": ["light.salon"]},
    )
    fake_states.set("light.cuisine", "unavailable")
    fake_states.set("light.ok", "on")
    sensor = LinusDashboardHealthSensor(
        mock_hass,
        unique_id="linus_dashboard_unavailable_floor_ground",
        translation_key="unavailable",
        translation_placeholders={"name": "Ground"},
        device_info={},
        tracked_entity_ids=[
            "sensor.linus_dashboard_unavailable_area_salon",
            "light.cuisine",
            "light.ok",
        ],
        nested_entity_ids={"sensor.linus_dashboard_unavailable_area_salon"},
    )
    sensor._update_state()

    assert sensor.native_value == 2
    assert sensor.extra_state_attributes["entity_id"] == [
        "light.salon",
        "light.cuisine",
    ]


@pytest.fixture
def groups_flow(mock_hass, mock_config_entry):
    mock_config_entry.options = {
        CONF_GROUP_SCOPES: {"climate": ["floor"]},
        CONF_SKIP_SINGLE_MEMBER_GROUPS: ["switch"],
    }
    flow = LinusDashboardEditFlow(mock_config_entry)
    flow.hass = mock_hass

    async def no_scene_step():
        return {"type": "create_entry", "data": flow._pending}

    flow.async_step_scene_colors = no_scene_step
    return flow


def test_groups_step_shows_saved_levels_and_every_level_otherwise(groups_flow):
    form = asyncio.run(groups_flow.async_step_groups())

    assert form["step_id"] == "groups"
    defaults = {str(key): key.default() for key in form["data_schema"].schema}
    assert defaults["group_scopes_climate"] == ["floor"]
    assert defaults["group_scopes_light"] == list(GROUP_SCOPES)
    assert defaults[CONF_SKIP_SINGLE_MEMBER_GROUPS] == ["switch"]


def test_groups_step_saves_an_omitted_field_as_no_level(groups_flow):
    submitted = {f"group_scopes_{kind}": list(GROUP_SCOPES) for kind in GROUP_KINDS}
    submitted["group_scopes_climate"] = ["global", "floor"]
    del submitted["group_scopes_fan"]  # emptied in the UI, not sent

    done = asyncio.run(groups_flow.async_step_groups(submitted))

    scopes = done["data"][CONF_GROUP_SCOPES]
    assert scopes["climate"] == ["floor", "global"]
    assert scopes["fan"] == []
    assert scopes["light"] == list(GROUP_SCOPES)
    assert done["data"][CONF_SKIP_SINGLE_MEMBER_GROUPS] == []
