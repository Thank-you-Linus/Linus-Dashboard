"""
Elements hidden from non-admin users (display only, not a security boundary).

The options hold a domain list and a target selection (devices, entities,
areas, floors, labels). For a non-admin user, `linus_dashboard/get_config`
merges them into the regular exclusions and sends the resolved entity ids as
`hidden_entity_ids`, which the frontend drops from the states it generates
the dashboard from. Admins get the config unchanged.

A non-admin user can still reach these entities through the API, History,
Logbook or a typed URL: this only keeps them out of the generated dashboard.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import TYPE_CHECKING, Any

from homeassistant.const import ATTR_ENTITY_ID
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er

from .const import (
    CONF_ALARM_ENTITY_IDS,
    CONF_EXCLUDED_DOMAINS,
    CONF_EXCLUDED_TARGETS,
    CONF_NON_ADMIN_HIDDEN_DOMAINS,
    CONF_NON_ADMIN_HIDDEN_TARGETS,
    CONF_WEATHER_ENTITY_ID,
)
from .entity_group import ExclusionConfig

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

TARGET_KEYS = ("entity_id", "device_id", "area_id", "floor_id", "label_id")


def _as_list(value: Any) -> list[str]:
    """A target value as a list: the selector stores a single id as a string."""
    if not value:
        return []
    if isinstance(value, str):
        return [value]
    return [item for item in value if isinstance(item, str)]


def hidden_settings(options: dict[str, Any]) -> tuple[list[str], dict[str, list[str]]]:
    """The hidden domains and targets of the options, normalized."""
    domains = _as_list(options.get(CONF_NON_ADMIN_HIDDEN_DOMAINS))
    raw_targets = options.get(CONF_NON_ADMIN_HIDDEN_TARGETS) or {}
    targets = {}
    if isinstance(raw_targets, dict):
        for key in TARGET_KEYS:
            ids = _as_list(raw_targets.get(key))
            if ids:
                targets[key] = ids
    return domains, targets


def _hidden_leaves(
    hass: HomeAssistant, domains: list[str], targets: dict[str, list[str]]
) -> set[str]:
    """
    Entity ids hidden by domain or target.

    Same rules as the frontend's own exclusions (Helper.initialize): an
    entity is hidden by its id, its device, its area (its own, else its
    device's), its area's floor, or a label carried by any of them.
    """
    resolved = ExclusionConfig(
        excluded_entity_ids=set(targets.get("entity_id", [])),
        excluded_device_ids=set(targets.get("device_id", [])),
        excluded_area_ids=set(targets.get("area_id", [])),
        excluded_floor_ids=set(targets.get("floor_id", [])),
    )
    resolved.expand_labels(hass, set(targets.get("label_id", [])))
    hidden_domains = set(domains)

    hidden: set[str] = set(resolved.excluded_entity_ids)
    for entity_id in hass.states.async_entity_ids():
        if entity_id.split(".", 1)[0] in hidden_domains:
            hidden.add(entity_id)

    if not (
        resolved.excluded_device_ids
        or resolved.excluded_area_ids
        or resolved.excluded_floor_ids
    ):
        return hidden

    entity_reg = er.async_get(hass)
    device_reg = dr.async_get(hass)
    area_reg = ar.async_get(hass)
    for entry in entity_reg.entities.values():
        if entry.device_id and entry.device_id in resolved.excluded_device_ids:
            hidden.add(entry.entity_id)
            continue
        area_id = entry.area_id
        if not area_id and entry.device_id:
            device = device_reg.async_get(entry.device_id)
            area_id = device.area_id if device else None
        if not area_id:
            continue
        if area_id in resolved.excluded_area_ids:
            hidden.add(entry.entity_id)
            continue
        area = area_reg.async_get_area(area_id)
        if area and area.floor_id and area.floor_id in resolved.excluded_floor_ids:
            hidden.add(entry.entity_id)
    return hidden


def _members(hass: HomeAssistant, entity_id: str) -> list[str]:
    """Member ids of a group: the `entity_id` attribute every group publishes."""
    state = hass.states.get(entity_id)
    if state is None:
        return []
    return _as_list(state.attributes.get(ATTR_ENTITY_ID))


def _contains_hidden(
    hass: HomeAssistant,
    entity_id: str,
    hidden: set[str],
    memo: dict[str, bool],
    visiting: set[str],
) -> bool:
    """Whether a group has a hidden member, at any depth (cycles stop)."""
    if entity_id in memo:
        return memo[entity_id]
    if entity_id in visiting:
        return False
    visiting.add(entity_id)
    result = any(
        member in hidden or _contains_hidden(hass, member, hidden, memo, visiting)
        for member in _members(hass, entity_id)
    )
    visiting.discard(entity_id)
    memo[entity_id] = result
    return result


def hidden_entity_ids(hass: HomeAssistant, options: dict[str, Any]) -> set[str]:
    """
    Every entity id a non-admin user must not see in the dashboard.

    The hidden leaves, plus every aggregate (any state carrying an
    `entity_id` member list: this integration's groups, Magic Areas, Linus
    Brain, HA's own groups) with a hidden member at any depth. Showing such
    a group would still let the user act on the hidden member.
    """
    domains, targets = hidden_settings(options)
    if not domains and not targets:
        return set()

    leaves = _hidden_leaves(hass, domains, targets)
    hidden = set(leaves)
    memo: dict[str, bool] = {}
    for entity_id in hass.states.async_entity_ids():
        if entity_id in hidden:
            continue
        if _contains_hidden(hass, entity_id, leaves, memo, set()):
            hidden.add(entity_id)
    return hidden


def _merge(first: Iterable[str] | None, second: Iterable[str]) -> list[str]:
    """Union of two id lists, order kept, no duplicates."""
    return list(dict.fromkeys([*_as_list(first), *second]))


def apply_to_config(
    hass: HomeAssistant, config: dict[str, Any], options: dict[str, Any]
) -> dict[str, Any]:
    """
    The frontend config of a non-admin user.

    Hidden domains and targets join the regular exclusions, so every view,
    popup and chip that already honours them leaves them out; a hidden alarm
    or weather entity is dropped; `hidden_entity_ids` lists what the
    frontend removes from its states. The hidden settings themselves are
    never sent.
    """
    domains, targets = hidden_settings(options)
    if not domains and not targets:
        return config

    hidden = hidden_entity_ids(hass, options)
    result = dict(config)
    result[CONF_EXCLUDED_DOMAINS] = _merge(config.get(CONF_EXCLUDED_DOMAINS), domains)

    excluded_targets = dict(config.get(CONF_EXCLUDED_TARGETS) or {})
    for key, ids in targets.items():
        excluded_targets[key] = _merge(excluded_targets.get(key), ids)
    result[CONF_EXCLUDED_TARGETS] = excluded_targets

    result[CONF_ALARM_ENTITY_IDS] = [
        entity_id
        for entity_id in _as_list(config.get(CONF_ALARM_ENTITY_IDS))
        if entity_id not in hidden
    ]
    if config.get(CONF_WEATHER_ENTITY_ID) in hidden:
        result[CONF_WEATHER_ENTITY_ID] = None
    result["hidden_entity_ids"] = sorted(hidden)
    return result
