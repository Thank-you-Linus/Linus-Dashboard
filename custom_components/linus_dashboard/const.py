"""Constants for linus_dashboard."""

import json
from logging import Logger, getLogger
from pathlib import Path

LOGGER: Logger = getLogger(__package__)

NAME = "Linus Dahboard"
DOMAIN = "linus_dashboard"
ICON = "mdi:bow-tie"


def _get_version() -> str:
    """Read version from manifest.json (Home Assistant standard)."""
    try:
        manifest_json = Path(__file__).parent / "manifest.json"
        with manifest_json.open(encoding="utf-8") as f:
            data = json.load(f)
            return data.get("version", "unknown")
    except Exception as e:  # noqa: BLE001
        LOGGER.warning("Failed to read version from manifest.json: %s", e)
        return "unknown"


VERSION = _get_version()


def is_logger_debug() -> bool:
    """Check if the logger is in DEBUG mode."""
    import logging

    return LOGGER.isEnabledFor(logging.DEBUG)


URL_PANEL = "linus_dashboard_panel"

CONF_ALARM_ENTITY_IDS = "alarm_entity_ids"
CONF_WEATHER_ENTITY = "weather_entity"
CONF_WEATHER_ENTITY_ID = "weather_entity_id"
CONF_EXCLUDED_DOMAINS = "excluded_domains"
CONF_EXCLUDED_DEVICE_CLASSES = "excluded_device_classes"
CONF_EXCLUDED_TARGETS = "excluded_targets"
CONF_HIDE_GREETING = "hide_greeting"
CONF_EXCLUDED_INTEGRATIONS = "excluded_integrations"

# Hidden from non-admin users (display only, see non_admin.py): the options
# form groups them in one section, stored flat under these two keys.
CONF_NON_ADMIN_HIDDEN = "non_admin_hidden"
CONF_NON_ADMIN_HIDDEN_DOMAINS = "non_admin_hidden_domains"
CONF_NON_ADMIN_HIDDEN_TARGETS = "non_admin_hidden_targets"

# Embedded dashboards configuration
CONF_EMBEDDED_DASHBOARDS = "embedded_dashboards"

# Area/floor/global group entities configuration
CONF_HIDE_GROUPS_FROM_VOICE_ASSISTANTS = "hide_groups_from_voice_assistants"
# {group kind: [scope, ...]}: the levels each kind of group is built at. A kind
# missing from the dict is built at every level, as before this option existed.
CONF_GROUP_SCOPES = "group_scopes"
# [group kind, ...]: kinds whose groups are only built with two members or more
CONF_SKIP_SINGLE_MEMBER_GROUPS = "skip_single_member_groups"

GROUP_SCOPE_AREA = "area"
GROUP_SCOPE_FLOOR = "floor"
GROUP_SCOPE_GLOBAL = "global"
GROUP_SCOPES = (GROUP_SCOPE_AREA, GROUP_SCOPE_FLOOR, GROUP_SCOPE_GLOBAL)

# Each kind of group entity the options can configure. Platform domains name
# their own groups (cover and media_player include their per-device_class
# groups, binary_sensor its per-device_class groups); "presence" is the
# composite presence group, "sensor" the numeric aggregates (temperature,
# humidity, ...) and "health" the unavailable-entities sensors.
GROUP_KINDS = (
    "presence",
    "light",
    "switch",
    "fan",
    "cover",
    "siren",
    "climate",
    "media_player",
    "binary_sensor",
    "sensor",
    "health",
)

# Manual scene chip colors: {scene entity_id: [r, g, b]} (ColorRGBSelector shape)
CONF_SCENE_COLOR_OVERRIDES = "scene_color_overrides"
# Home view area cards configuration
CONF_SHOW_LIGHTS_ON_AREA_CARDS = "show_lights_on_area_cards"
# Show every device of a room section, two per row, instead of a swipe card
CONF_SHOW_ALL_DEVICES = "show_all_devices"


def get_area_device_info(entry_id: str, area_id: str, area_name: str) -> dict:
    """
    Get device_info for an area-specific Linus Dashboard device.

    Creates a device per area that groups all Linus Dashboard group entities
    for that area (presence, light group, switch group, etc.).

    Note: suggested_area is deliberately omitted. Passing a raw area_id as
    suggested_area can make HA create a duplicate area when area_id isn't a
    clean human-readable slug (same pitfall documented in Linus Brain's
    get_area_device_info). Placement in the real area must go through the
    device registry (area_id=...) after creation, not this heuristic field.

    The device name is just the area name, no "Linus Dashboard -" prefix:
    the attribution already lives in manufacturer/model (visible on the
    device's own info page), and a bare area name reads naturally if any of
    these entities ever get exposed to a voice assistant.
    """
    return {
        "identifiers": {(DOMAIN, f"{entry_id}_area_{area_id}")},
        "name": area_name,
        "manufacturer": "Linus Dashboard",
        "model": "Area Group",
        "sw_version": VERSION,
    }


def get_floor_device_info(entry_id: str, floor_id: str, floor_name: str) -> dict:
    """
    Get device_info for a floor-specific Linus Dashboard device.

    Unlike areas, Home Assistant devices have no native floor_id field, so
    this device is not placed in a specific HA area (it groups floor-scoped
    group entities, which nest area-scoped group entities as members rather
    than raw entities, so it doesn't need to inherit an area to avoid the
    self-inclusion pitfall the way area-scoped entities do).
    """
    return {
        "identifiers": {(DOMAIN, f"{entry_id}_floor_{floor_id}")},
        "name": floor_name,
        "manufacturer": "Linus Dashboard",
        "model": "Floor Group",
        "sw_version": VERSION,
    }


def get_global_device_info(entry_id: str) -> dict:
    """
    Get device_info for the whole-house Linus Dashboard group device.

    Unlike area/floor devices, there's no HA-native name to reuse here, so
    the name is resolved from the "device" translation category
    (device.global_group.name in translations/*.json) instead of a literal
    English string — this is the same translation_key mechanism entities
    already use, applied to the device name.
    """
    return {
        "identifiers": {(DOMAIN, f"{entry_id}_global")},
        "translation_key": "global_group",
        "manufacturer": "Linus Dashboard",
        "model": "Global Group",
        "sw_version": VERSION,
    }
