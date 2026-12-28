"""
Shared scanning/nesting logic for Linus Dashboard area/floor/global group entities.

Used by binary_sensor.py, light.py, switch.py, fan.py, cover.py, siren.py,
climate.py and media_player.py to build the same three-tier hierarchy
(global > floor > area > raw entities) without duplicating the
entity-registry scanning and exclusion-filtering logic in every platform.

CRITICAL PATTERN - self-exclusion:
When iterating over entity_registry.entities.values(), always skip entities
created by this integration itself (entity.platform == DOMAIN). Area group
devices are placed in their real HA area, so their entities inherit that
area_id — without this filter, a group would include itself as a member,
causing perpetual recompute loops and, for controllable domains, recursive
service calls. See Linus Brain's area_manager.py for the same documented
pitfall this pattern is ported from.

NESTING:
Floor-scope groups contain the area-scope group entity_ids of that floor as
members (not raw entities). Global-scope groups contain the floor-scope group
entity_ids as members. This is a strict, one-directional hierarchy
(global > floor > area > raw entities) — never the reverse, never circular.
Only area-scope groups scan raw entities, so the self-exclusion risk above
only applies at that level.
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import ATTR_ENTITY_ID, STATE_UNAVAILABLE
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import (
    area_registry as ar,
)
from homeassistant.helpers import (
    device_registry as dr,
)
from homeassistant.helpers import (
    entity_registry as er,
)
from homeassistant.helpers import (
    floor_registry as fr,
)
from homeassistant.helpers.event import async_call_later, async_track_state_change_event

from .aggregate import (
    compute_color,
    compute_icon,
    resolve_active_states,
)
from .const import (
    CONF_GROUP_SCOPES,
    CONF_SKIP_SINGLE_MEMBER_GROUPS,
    DOMAIN,
    GROUP_SCOPE_AREA,
    GROUP_SCOPE_FLOOR,
    GROUP_SCOPE_GLOBAL,
    GROUP_SCOPES,
    get_area_device_info,
    get_floor_device_info,
    get_global_device_info,
)

_LOGGER = logging.getLogger(__name__)

# entity_ids of every live Linus Dashboard group entity (filled in
# NestedGroupMixin._init_group, discarded in async_will_remove_from_hass).
# compute_group_attributes reads it to tell a sub-group whose first state is
# not written yet (pending) from a plain leaf — see its docstring.
_GROUP_ENTITY_IDS: set[str] = set()


@dataclass
class ExclusionConfig:
    """Resolved exclusion options read from the config entry, once per setup."""

    excluded_domains: set[str] = field(default_factory=set)
    excluded_device_classes: set[str] = field(default_factory=set)
    excluded_entity_ids: set[str] = field(default_factory=set)
    excluded_device_ids: set[str] = field(default_factory=set)
    excluded_area_ids: set[str] = field(default_factory=set)
    excluded_floor_ids: set[str] = field(default_factory=set)
    excluded_integrations: set[str] = field(default_factory=set)

    @classmethod
    def from_config_entry(
        cls, config_entry: ConfigEntry, hass: HomeAssistant
    ) -> "ExclusionConfig":
        """
        Build from the config entry's exclusion options.

        Excluded labels are expanded into the concrete entity/device/area id
        sets: a label excludes whatever carries it (an entity, a device and
        so all its entities, or an area and so everything in it), and every
        scan then only has to check ids. Floors carry no labels in Home
        Assistant. The frontend does the same expansion (Helper.initialize).
        """
        options = config_entry.options
        excluded_targets = options.get("excluded_targets") or {}
        exclusions = cls(
            excluded_domains=set(options.get("excluded_domains") or []),
            excluded_device_classes=set(options.get("excluded_device_classes") or []),
            excluded_entity_ids=set(excluded_targets.get("entity_id") or []),
            excluded_device_ids=set(excluded_targets.get("device_id") or []),
            excluded_area_ids=set(excluded_targets.get("area_id") or []),
            excluded_floor_ids=set(excluded_targets.get("floor_id") or []),
            excluded_integrations=set(options.get("excluded_integrations") or []),
        )
        exclusions.expand_labels(hass, set(excluded_targets.get("label_id") or []))
        return exclusions

    def expand_labels(self, hass: HomeAssistant, label_ids: set[str]) -> None:
        """Add the entities, devices and areas carrying any of label_ids."""
        if not label_ids:
            return
        entity_reg = er.async_get(hass)
        device_reg = dr.async_get(hass)
        area_reg = ar.async_get(hass)
        for label_id in label_ids:
            self.excluded_entity_ids.update(
                entry.entity_id
                for entry in er.async_entries_for_label(entity_reg, label_id)
            )
            self.excluded_device_ids.update(
                device.id for device in dr.async_entries_for_label(device_reg, label_id)
            )
            self.excluded_area_ids.update(
                area.id for area in ar.async_entries_for_label(area_reg, label_id)
            )


@dataclass
class ScopedMembers:
    """Result of scanning the registries for a domain (+ optional device_class)."""

    # area_id -> raw member entity_ids in that area
    area_entities: dict[str, list[str]]
    # area_id -> area name
    area_names: dict[str, str]
    # floor_id -> list of area_ids on that floor that have members
    floor_areas: dict[str, list[str]]
    # floor_id -> floor name
    floor_names: dict[str, str]


def _resolve_entity_area_id(
    entity_entry: er.RegistryEntry, device_registry: dr.DeviceRegistry
) -> str | None:
    """Resolve an entity's area, falling back to its device's area."""
    if entity_entry.area_id:
        return entity_entry.area_id
    if entity_entry.device_id:
        device = device_registry.async_get(entity_entry.device_id)
        if device:
            return device.area_id
    return None


@dataclass(frozen=True)
class GroupScopeConfig:
    """
    Which levels one kind of group is built at, read from the options.

    `scopes`: the levels (area, floor, global) the user kept for this kind.
    `skip_single_member`: also skip a group that would have a single member,
    a plain duplicate of that member (a room with one thermostat).
    """

    scopes: frozenset[str] = frozenset(GROUP_SCOPES)
    skip_single_member: bool = False

    @classmethod
    def from_config_entry(
        cls, config_entry: ConfigEntry, kind: str
    ) -> "GroupScopeConfig":
        """Read `kind`'s levels; a kind the options never mention keeps all."""
        options = config_entry.options
        group_scopes = options.get(CONF_GROUP_SCOPES) or {}
        scopes = group_scopes.get(kind)
        if scopes is None:
            scopes = GROUP_SCOPES
        skipped = options.get(CONF_SKIP_SINGLE_MEMBER_GROUPS) or []
        return cls(
            scopes=frozenset(scopes) & frozenset(GROUP_SCOPES),
            skip_single_member=kind in skipped,
        )

    def wants(self, scope: str, member_ids: list[str]) -> bool:
        """Whether a group at `scope` with these members is built."""
        if scope not in self.scopes or not member_ids:
            return False
        return not (self.skip_single_member and len(member_ids) < 2)


def build_scoped_groups(
    scope_config: GroupScopeConfig,
    area_members: dict[str, list[str]],
    floor_areas: dict[str, list[str]],
    *,
    make_area: Callable[[str, list[str]], Any],
    make_floor: Callable[[str, list[str]], Any],
    make_global: Callable[[list[str]], Any],
) -> list:
    """
    Build the area > floor > global hierarchy of one kind of group.

    `area_members`: area_id -> raw member entity_ids. `floor_areas`: floor_id
    -> area_ids on that floor. Each `make_*` builds (or reuses) one group and
    returns it; this function only decides which groups exist and who their
    members are.

    A level that is not built hands its members up to the next one: with the
    area groups off, a floor group contains the raw entities of its areas;
    with the floor groups off too, the global group contains them all. The
    same holds for a group skipped for having a single member. With every
    level on, floor groups contain the area groups and the global group the
    floor groups, as always. As before, the global group only covers areas
    that are on a floor.
    """
    entities: list = []

    # area_id -> what stands for that area one level up
    area_level: dict[str, list[str]] = {}
    for area_id, member_ids in area_members.items():
        if not member_ids:
            continue
        if scope_config.wants(GROUP_SCOPE_AREA, member_ids):
            entity = make_area(area_id, list(member_ids))
            entities.append(entity)
            area_level[area_id] = [entity.entity_id]
        else:
            area_level[area_id] = list(member_ids)

    global_members: list[str] = []
    for floor_id, areas_on_floor in floor_areas.items():
        member_ids = [
            entity_id
            for area_id in areas_on_floor
            for entity_id in area_level.get(area_id, [])
        ]
        if not member_ids:
            continue
        if scope_config.wants(GROUP_SCOPE_FLOOR, member_ids):
            entity = make_floor(floor_id, member_ids)
            entities.append(entity)
            global_members.append(entity.entity_id)
        else:
            global_members.extend(member_ids)

    if scope_config.wants(GROUP_SCOPE_GLOBAL, global_members):
        entities.append(make_global(global_members))

    return entities


def domain_is_excluded(domain: str, exclusions: ExclusionConfig) -> bool:
    """
    Whether a whole domain's group platform should skip entity creation.

    Excluding a domain must suppress creation of its dedicated group entities
    entirely (at every scope), not just filter it out of some other count.
    """
    return domain in exclusions.excluded_domains


# Domains whose diagnostic/config entities are never aggregated as readings:
# a threshold or signal-strength sensor is not a measurement of the room.
CATEGORY_FILTERED_DOMAINS = ("sensor", "binary_sensor")


def is_aggregatable_entry(entry: er.RegistryEntry) -> bool:
    """
    Whether a registry entry may be counted in any aggregate or group scan.

    Hidden and disabled entries never count. For sensor/binary_sensor only,
    entities categorised diagnostic or config are not measurements and are
    left out (e.g. Linus Brain's diagnostic illuminance threshold must not
    show up as a room's lux reading), except device_class battery, which
    integrations routinely expose as diagnostic. Every other domain
    (switch, light, ...) keeps its config entities.
    """
    if entry.hidden_by or entry.disabled_by:
        return False
    if entry.domain not in CATEGORY_FILTERED_DOMAINS:
        return True
    if entry.entity_category is None:
        return True
    return (entry.device_class or entry.original_device_class) == "battery"


def scan_domain_members(
    hass: HomeAssistant,
    *,
    domain: str,
    device_class: str | None,
    exclusions: ExclusionConfig,
    require_state: bool = True,
) -> ScopedMembers:
    """
    Scan entity/area/floor registries for entities of a domain (optionally
    filtered to a single device_class), grouped by area and by floor.

    Always excludes this integration's own entities (entity.platform == DOMAIN),
    any *other* group entity (anything whose own state already carries an
    `entity_id` attribute — the same ATTR_ENTITY_ID convention this
    integration, Linus Brain, and HA's native `group:` entities all use to
    mark "I am a group of other entities" — so a foreign group never gets
    scanned in as if it were a raw leaf, which would double-count its
    members and skew averaged attributes like brightness), disabled
    entities, entities without a current state, and anything matched by the
    configured exclusions.

    With `require_state=False` (registry-based discovery, used by the numeric
    sensor aggregates so entities of late-loading integrations — MQTT,
    tuya_local, ... — that have no state yet at startup are still counted):
    an entity without a state is kept, its device_class is read from the
    entity registry (`device_class or original_device_class`, falling back to
    the state attribute when the registry has none), and the foreign-group
    exclusion is only applied when a state exists to inspect. The default
    (`True`) keeps the historical behaviour used by every other platform.
    """
    entity_reg = er.async_get(hass)
    device_reg = dr.async_get(hass)
    area_reg = ar.async_get(hass)
    floor_reg = fr.async_get(hass)

    area_entities: dict[str, list[str]] = {}
    area_names: dict[str, str] = {}
    floor_areas: dict[str, list[str]] = {}
    floor_names: dict[str, str] = {}

    for entity_entry in entity_reg.entities.values():
        if entity_entry.domain != domain:
            continue

        # Self-exclusion: never let a Dashboard-created entity include itself.
        if entity_entry.platform == DOMAIN:
            continue

        if not is_aggregatable_entry(entity_entry):
            continue

        entity_id = entity_entry.entity_id
        if entity_id in exclusions.excluded_entity_ids:
            continue
        if (
            entity_entry.device_id
            and entity_entry.device_id in exclusions.excluded_device_ids
        ):
            continue
        if (
            entity_entry.platform
            and entity_entry.platform in exclusions.excluded_integrations
        ):
            continue

        state_obj = hass.states.get(entity_id)
        if not state_obj and require_state:
            continue

        # Foreign group exclusion: see docstring above. Only checkable when a
        # state exists (a stateless entity has no `entity_id` attribute yet).
        if state_obj and ATTR_ENTITY_ID in state_obj.attributes:
            continue

        if require_state:
            entity_device_class = state_obj.attributes.get("device_class")
        else:
            entity_device_class = (
                entity_entry.device_class
                or entity_entry.original_device_class
                or (state_obj.attributes.get("device_class") if state_obj else None)
            )
        if device_class is not None and entity_device_class != device_class:
            continue
        if (
            entity_device_class
            and entity_device_class in exclusions.excluded_device_classes
        ):
            continue

        area_id = _resolve_entity_area_id(entity_entry, device_reg)
        if not area_id or area_id in exclusions.excluded_area_ids:
            continue

        area = area_reg.async_get_area(area_id)
        if not area:
            continue

        area_entities.setdefault(area_id, []).append(entity_id)
        area_names[area_id] = area.name

        floor_id = area.floor_id
        if floor_id and floor_id not in exclusions.excluded_floor_ids:
            areas_on_floor = floor_areas.setdefault(floor_id, [])
            if area_id not in areas_on_floor:
                areas_on_floor.append(area_id)
            if floor_id not in floor_names:
                floor = floor_reg.async_get_floor(floor_id)
                if floor:
                    floor_names[floor_id] = floor.name

    return ScopedMembers(
        area_entities=area_entities,
        area_names=area_names,
        floor_areas=floor_areas,
        floor_names=floor_names,
    )


def resolve_floors_for_areas(
    hass: HomeAssistant,
    area_ids: set[str],
    exclusions: ExclusionConfig,
) -> tuple[dict[str, list[str]], dict[str, str]]:
    """
    Map a set of area_ids (that already have members) to their floors.

    Used when merging several single-criterion scans into one composite
    group (e.g. presence: motion + presence + occupancy + media_player) so
    floor grouping is computed once from the merged area set rather than
    reconciling floor_areas/floor_names across multiple separate scans.
    """
    area_reg = ar.async_get(hass)
    floor_reg = fr.async_get(hass)

    floor_areas: dict[str, list[str]] = {}
    floor_names: dict[str, str] = {}

    for area_id in area_ids:
        area = area_reg.async_get_area(area_id)
        if not area or not area.floor_id:
            continue
        floor_id = area.floor_id
        if floor_id in exclusions.excluded_floor_ids:
            continue

        areas_on_floor = floor_areas.setdefault(floor_id, [])
        if area_id not in areas_on_floor:
            areas_on_floor.append(area_id)

        if floor_id not in floor_names:
            floor = floor_reg.async_get_floor(floor_id)
            if floor:
                floor_names[floor_id] = floor.name

    return floor_areas, floor_names


def _collect_leaves(
    hass: HomeAssistant,
    member_entity_ids: list[str] | tuple[str, ...],
    leaf_ids: set[str],
    seen: set[str],
) -> int:
    """
    Add the distinct leaves under `member_entity_ids` to `leaf_ids`, walking
    nested sub-groups through their published `entity_id` (direct members).

    Returns the leaves that could not be identified: a nested sub-group
    exposing `active_entity_ids` but an absent or empty member list (a
    group with no member publishes `total` 0) contributes its `total`
    as-is. Pending sub-groups contribute nothing (see
    compute_group_attributes); `seen` guards against a sub-group reached
    twice or a membership cycle.
    """
    unidentified = 0
    for entity_id in member_entity_ids:
        if entity_id in seen:
            continue
        seen.add(entity_id)
        state_obj = hass.states.get(entity_id)
        nested_active = (
            state_obj.attributes.get("active_entity_ids") if state_obj else None
        )
        if isinstance(nested_active, list | tuple):
            nested_members = state_obj.attributes.get(ATTR_ENTITY_ID)
            if isinstance(nested_members, list | tuple) and nested_members:
                unidentified += _collect_leaves(hass, nested_members, leaf_ids, seen)
            else:
                nested_total = state_obj.attributes.get("total")
                unidentified += (
                    nested_total
                    if isinstance(nested_total, int)
                    else len(nested_active)
                )
            continue
        if entity_id in _GROUP_ENTITY_IDS:
            continue
        leaf_ids.add(entity_id)
    return unidentified


def compute_group_attributes(
    hass: HomeAssistant,
    *,
    domain: str,
    device_class: str | None,
    member_entity_ids: list[str],
    active_states: list[str] | None = None,
) -> dict:
    """
    Build the standard extra_state_attributes for a group entity.

    `entity_id` (ATTR_ENTITY_ID) is the HA convention that makes the more-info
    dialog recognize this entity as a group and display its members — it must
    use exactly that attribute key, not a custom plural name, and it keeps
    listing this group's DIRECT members so the nesting contract stays intact.

    `active_entity_ids`/`active_count`/`unavailable_entity_ids`/
    `unavailable_count`/`total`, on the other hand, are ALWAYS leaf-level, at
    every scope. A member is recognized as a nested sub-group when its own
    state exposes an `active_entity_ids` attribute (only this integration's
    group entities do — a foreign group never gets scanned in as a member in
    the first place, see scan_domain_members); its lists are spliced in
    instead of the member being counted as one unit, and `total` counts the
    distinct leaves reached through its `entity_id` (see _collect_leaves), so
    a leaf shared by two sub-groups is counted once, as in the lists.
    Without this, a floor chip read "rooms with at least one active entity"
    and a global chip "floors with at least one active entity" — never the
    number of active entities, and never the number the popup lists for the
    same perimeter. Unavailable/unknown
    nested members are propagated even when the nested group itself is
    unavailable, so an unavailable intermediate group does not hide its leaf
    members. A non-group member with no state at all in HA is listed as
    unavailable too (it counts in `total` and cannot report), but stays out of
    icon/color.

    How that contract is held when a sub-group is fully offline: HA core
    writes no attributes at all for an entity whose `available` is False, so
    NestedGroupMixin keeps `available` True and writes the `unavailable` state
    itself (see NestedGroupMixin.available/_stringify_state) — the attributes
    above are therefore always published, even by a fully-offline group.
    The one window where they are still missing is startup: a member known as
    a Linus Dashboard group (_GROUP_ENTITY_IDS) but without
    `active_entity_ids` yet — no state, or HA's restored `unavailable` state
    (`restored: true`) before the entity is added — is *pending*: counted in
    no list and not in `total`. The parent recomputes when that sub-group
    writes its first real state (attribute changes wake it too, see below).

    Reactivity needs nothing extra: async_track_state_change_event also fires
    on an attribute-only change, so a sub-group publishing a new
    active_entity_ids already wakes its parent.

    `active_count` is published alongside the list so a chip template reads an
    integer directly instead of piping the (now possibly several dozen ids
    long) list through `| count`.

    icon/color deliberately keep consuming the DIRECT members' states, not the
    flattened leaves: a floor group's members are area groups reporting a
    plain on/off, which is exactly what "is anything on below me" needs, and
    flattening would make icon/color depend on entities this group never
    subscribed to.

    `active_states` overrides the per-domain active-state table for composite
    groups whose members span domains — see aggregate.resolve_active_states.
    """
    resolved_active_states = resolve_active_states(domain, active_states)

    entity_states: dict[str, str] = {}
    active_ids: list[str] = []
    unavailable_ids: list[str] = []

    for entity_id in member_entity_ids:
        state_obj = hass.states.get(entity_id)
        if entity_id in _GROUP_ENTITY_IDS and (
            state_obj is None
            or not isinstance(
                state_obj.attributes.get("active_entity_ids"), list | tuple
            )
        ):
            # Pending sub-group (startup order): not a leaf, see docstring.
            continue
        if state_obj is None:
            # Declared member absent from HA (entity removed, integration not
            # loaded): a leaf that cannot report, so it is listed unavailable.
            unavailable_ids.append(entity_id)
            continue

        available = state_obj.state not in ("unavailable", "unknown")
        if available:
            entity_states[entity_id] = state_obj.state

        nested_active = state_obj.attributes.get("active_entity_ids")
        if isinstance(nested_active, list | tuple):
            nested_unavailable = state_obj.attributes.get("unavailable_entity_ids")
            if isinstance(nested_unavailable, list | tuple):
                unavailable_ids.extend(nested_unavailable)
            if available:
                active_ids.extend(nested_active)
            continue

        if not available:
            unavailable_ids.append(entity_id)
        if available and state_obj.state in resolved_active_states:
            active_ids.append(entity_id)

    # A leaf reachable through two sub-groups must not be counted twice;
    # dict.fromkeys dedups while preserving member order.
    active_ids = list(dict.fromkeys(active_ids))
    unavailable_ids = list(dict.fromkeys(unavailable_ids))
    leaf_ids: set[str] = set()
    total = _collect_leaves(hass, member_entity_ids, leaf_ids, set()) + len(leaf_ids)

    icon = compute_icon(hass, domain, entity_states, device_class)
    color = compute_color(domain, device_class, entity_states)

    return {
        ATTR_ENTITY_ID: list(member_entity_ids),
        "total": total,
        "active_entity_ids": active_ids,
        "active_count": len(active_ids),
        "unavailable_entity_ids": unavailable_ids,
        "unavailable_count": len(unavailable_ids),
        "icon": icon,
        "color": color,
    }


# Entity factory signature shared by every simple single-domain group
# (light/switch/fan/cover/siren): construct one group entity instance.
EntityFactory = Callable[
    [HomeAssistant, str, str, dict[str, str] | None, dict, list[str]],  # noqa: UP007
    object,
]


def mean_float(*args: float) -> float:
    """
    Float-precision mean, for use as homeassistant.components.group.util's
    reduce_attribute(reduce=...) argument on non-integer attributes (e.g.
    temperature, volume_level). group.util's own default reducer, mean_int,
    truncates to an int — fine for brightness (0-255), wrong for anything
    with meaningful decimal precision.
    """
    return sum(args) / len(args)


def ensure_area_device_placed(
    hass: HomeAssistant, entry_id: str, area_id: str, device_info: dict
) -> None:
    """
    Explicitly place an area-scoped Linus Dashboard device in its real HA
    area.

    get_area_device_info()/get_floor_device_info() deliberately omit
    `suggested_area` (a name-matching heuristic with a duplicate-area risk —
    see their docstrings); the actual placement was meant to happen here,
    via device_registry.async_update_device(area_id=...) using the area's
    real registry ID directly, no name-matching involved. This had never
    actually been called anywhere, so every area-scoped device has been
    sitting with no area assigned at all since the feature first shipped —
    none of the "open Settings > Areas > Salon and see its Linus Dashboard
    device" UX the plan described was actually happening.

    Proactively get-or-create the device here (idempotent — resolves to the
    same device HA creates lazily later from the entity's own
    _attr_device_info, since both share the same `identifiers`) so area_id
    can be set immediately rather than racing a device creation that
    otherwise only happens on a background task scheduled by
    async_add_entities().
    """
    device_reg = dr.async_get(hass)
    device = device_reg.async_get_or_create(
        config_entry_id=entry_id,
        identifiers=device_info["identifiers"],
        name=device_info["name"],
        manufacturer=device_info["manufacturer"],
        model=device_info["model"],
        sw_version=device_info["sw_version"],
    )
    if device.area_id != area_id:
        device_reg.async_update_device(device.id, area_id=area_id)


async def build_nested_domain_groups(
    hass: HomeAssistant,
    config_entry: ConfigEntry,
    exclusions: ExclusionConfig,
    *,
    domain: str,
    unique_id_prefix: str,
    translation_key: str,
    translation_key_global: str,
    entity_factory: EntityFactory,
) -> list:
    """
    Build area/floor/global group entities for a single-domain, no-device_class
    group (light, switch, fan, cover, siren) using the shared nested hierarchy.

    `entity_factory(hass, unique_id, translation_key, placeholders, device_info,
    member_entity_ids)` must construct and return one group entity; this
    function only handles scanning, exclusion, and nesting — not the
    domain-specific control behavior (turn_on/turn_off/...), which stays in
    each platform's entity class. The levels built follow the `domain` kind
    of the group scope options (see build_scoped_groups).
    """
    if domain_is_excluded(domain, exclusions):
        return []

    scoped = scan_domain_members(
        hass, domain=domain, device_class=None, exclusions=exclusions
    )
    entry_id = config_entry.entry_id

    def make_area(area_id: str, member_ids: list[str]):
        area_device_info = get_area_device_info(
            entry_id, area_id, scoped.area_names[area_id]
        )
        ensure_area_device_placed(hass, entry_id, area_id, area_device_info)
        return entity_factory(
            hass,
            f"{unique_id_prefix}_area_{area_id}",
            translation_key,
            {"name": scoped.area_names[area_id]},
            area_device_info,
            member_ids,
        )

    def make_floor(floor_id: str, member_ids: list[str]):
        floor_name = scoped.floor_names.get(floor_id, floor_id)
        return entity_factory(
            hass,
            f"{unique_id_prefix}_floor_{floor_id}",
            translation_key,
            {"name": floor_name},
            get_floor_device_info(entry_id, floor_id, floor_name),
            member_ids,
        )

    def make_global(member_ids: list[str]):
        return entity_factory(
            hass,
            f"{unique_id_prefix}_global",
            translation_key_global,
            None,
            get_global_device_info(entry_id),
            member_ids,
        )

    return build_scoped_groups(
        GroupScopeConfig.from_config_entry(config_entry, domain),
        scoped.area_entities,
        scoped.floor_areas,
        make_area=make_area,
        make_floor=make_floor,
        make_global=make_global,
    )


def discover_device_classes(
    hass: HomeAssistant, domain: str, exclusions: ExclusionConfig
) -> set[str]:
    """
    Find every device_class actually present among `domain`'s entities.

    Used to build one set of area/floor/global groups per device_class
    without a hardcoded list — a fixed list can't cover every device_class
    an integration might report, and silently ignoring unlisted ones is
    exactly the shape of bug this replaces (cover's gate/garage groups
    never existed at all until device_class discovery was generalized
    beyond binary_sensor).
    """
    entity_reg = er.async_get(hass)
    device_classes: set[str] = set()
    for entity_entry in entity_reg.entities.values():
        if entity_entry.domain != domain or entity_entry.platform == DOMAIN:
            continue
        if not is_aggregatable_entry(entity_entry):
            continue
        state_obj = hass.states.get(entity_entry.entity_id)
        if not state_obj:
            continue
        device_class = state_obj.attributes.get("device_class")
        if not device_class:
            continue
        if device_class in exclusions.excluded_device_classes:
            continue
        device_classes.add(device_class)
    return device_classes


# Entity factory signature for build_nested_device_class_groups: like
# EntityFactory above, but with a trailing device_class argument.
DeviceClassEntityFactory = Callable[
    [HomeAssistant, str, str | None, dict[str, str] | None, dict, list[str], str],  # noqa: UP007
    object,
]


async def build_nested_device_class_groups(
    hass: HomeAssistant,
    config_entry: ConfigEntry,
    exclusions: ExclusionConfig,
    *,
    domain: str,
    unique_id_prefix: str,
    entity_factory: DeviceClassEntityFactory,
) -> list:
    """
    Build one set of area/floor/global group entities per device_class
    discovered for `domain` (e.g. cover's gate/garage/shutter/...).

    `entity_factory(hass, unique_id, translation_key, placeholders,
    device_info, member_entity_ids, device_class)` must construct or reuse
    (idempotently) one group entity. translation_key/placeholders are
    always None here: with the group's own _attr_device_class set instead,
    HA falls back to its own core per-device_class entity name combined
    with the device's own name — see binary_sensor.py's
    BinarySensorDeviceClassGroup for why that's preferred over a hand-
    rolled placeholder string. The levels built follow the `domain` kind of
    the group scope options (see build_scoped_groups).
    """
    entry_id = config_entry.entry_id
    scope_config = GroupScopeConfig.from_config_entry(config_entry, domain)
    entities: list = []

    for device_class in discover_device_classes(hass, domain, exclusions):
        scoped = scan_domain_members(
            hass, domain=domain, device_class=device_class, exclusions=exclusions
        )

        def make_area(
            area_id: str, member_ids: list[str], *, scoped=scoped, dc=device_class
        ):
            area_device_info = get_area_device_info(
                entry_id, area_id, scoped.area_names[area_id]
            )
            ensure_area_device_placed(hass, entry_id, area_id, area_device_info)
            return entity_factory(
                hass,
                f"{unique_id_prefix}_{dc}_area_{area_id}",
                None,
                None,
                area_device_info,
                member_ids,
                dc,
            )

        def make_floor(
            floor_id: str, member_ids: list[str], *, scoped=scoped, dc=device_class
        ):
            return entity_factory(
                hass,
                f"{unique_id_prefix}_{dc}_floor_{floor_id}",
                None,
                None,
                get_floor_device_info(
                    entry_id, floor_id, scoped.floor_names.get(floor_id, floor_id)
                ),
                member_ids,
                dc,
            )

        def make_global(member_ids: list[str], *, dc=device_class):
            return entity_factory(
                hass,
                f"{unique_id_prefix}_{dc}_global",
                None,
                None,
                get_global_device_info(entry_id),
                member_ids,
                dc,
            )

        entities.extend(
            build_scoped_groups(
                scope_config,
                scoped.area_entities,
                scoped.floor_areas,
                make_area=make_area,
                make_floor=make_floor,
                make_global=make_global,
            )
        )

    return entities


DEBOUNCE_SECONDS = 0.1


class NestedGroupMixin:
    """
    Shared plumbing for a group entity living at area/floor/global scope.

    Handles member subscription (debounced), the entity_id member-list
    attribute, and empty-group detection. Domain-specific state computation
    (`_recompute`) and control forwarding (turn_on/turn_off/...) stay in each
    platform's own entity class — this mixin only owns the parts that are
    identical across light/switch/fan/cover/siren/binary_sensor.

    Several platforms (light.py, switch.py, fan.py, cover.py,
    binary_sensor.py's per-device_class groups) additionally inherit HA
    core's own homeassistant.components.group.<domain> class alongside this
    mixin, to reuse its state-computation logic (async_update_group_state)
    instead of hand-rolling it — see _sync_ha_group_state below. Those core
    classes are themselves built on GroupEntity, whose own
    async_added_to_hass sets up an *undebounced* subscription — exactly what
    this mixin's own debounce (DEBOUNCE_SECONDS) exists to avoid (see PR
    #152's "flatline" performance issue). async_added_to_hass below
    deliberately does not call super() to avoid ever reaching that
    ancestor's version through the MRO.

    Fully-offline groups (TK-188): those same HA core classes set
    `_attr_available = False` when every member is unavailable, and HA core
    then writes NO attributes for the entity (helpers/entity.py
    `__async_calculate_state`, attributes merged only `if available` —
    L1105-L1111 in 2026.4.0). The parent group then lost this group's
    `active_entity_ids`, took it for a leaf and listed the group id instead of
    its offline members. `available` below therefore always answers True, and
    `_stringify_state` writes `unavailable` itself when HA core's verdict
    (`_attr_available`, read as is) says so: the own state is unchanged, the
    attributes are always there. For platforms without an HA core group class
    (climate, media_player, siren, presence) `_attr_available` stays at
    Entity's True default, so nothing changes for them.

    Risks: `_stringify_state` is a single-underscore HA method — same
    signature `(self, available: bool) -> str` and role from 2025.5.0
    (hacs.json minimum) through 2026.9.3, guarded by
    tests/python/test_offline_nested_groups.py. A service call on an offline
    group is accepted and relayed to its unavailable members: net effect nil.
    """

    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_entity_registry_visible_default = True

    def _init_group(
        self,
        hass: HomeAssistant,
        *,
        unique_id: str,
        entity_id_prefix: str,
        translation_key: str | None,
        translation_placeholders: dict[str, str] | None,
        device_info: dict,
        member_entity_ids: list[str],
    ) -> None:
        self.hass = hass
        self._attr_unique_id = unique_id
        self._attr_suggested_object_id = unique_id
        self._attr_translation_key = translation_key
        if translation_placeholders:
            self._attr_translation_placeholders = translation_placeholders
        self._attr_device_info = device_info
        self.entity_id = f"{entity_id_prefix}.{unique_id}"
        _GROUP_ENTITY_IDS.add(self.entity_id)
        self._member_entity_ids: list[str] = list(member_entity_ids)
        self._unsub_state_changed: Callable[[], None] | None = None
        self._debounce_unsub: Callable[[], None] | None = None

    @property
    def available(self) -> bool:
        """
        Always True so HA core always writes this group's attributes.

        The real availability verdict lives in `_attr_available` and is
        turned into the written state by `_stringify_state` — see class
        docstring.
        """
        return True

    def _stringify_state(self, available: bool) -> str:
        """Write `unavailable` when HA core judged the group offline."""
        if self._attr_available is False:
            return STATE_UNAVAILABLE
        return super()._stringify_state(available)

    def is_empty(self) -> bool:
        """Whether this group has no members (used to trigger auto-removal)."""
        return len(self._member_entity_ids) == 0

    async def async_update_members(self, member_entity_ids: list[str]) -> None:
        """Replace the member list and recompute state (dynamic refresh)."""
        self._member_entity_ids = list(member_entity_ids)
        await self._async_resubscribe()
        self._recompute()
        if self.hass:
            self.async_write_ha_state()

    async def _async_resubscribe(self) -> None:
        if self._unsub_state_changed:
            self._unsub_state_changed()
        self._unsub_state_changed = async_track_state_change_event(
            self.hass, self._member_entity_ids, self._async_state_changed
        )

    @callback
    def _async_state_changed(self, _event) -> None:
        if self._debounce_unsub:
            self._debounce_unsub()
        self._debounce_unsub = async_call_later(
            self.hass, DEBOUNCE_SECONDS, self._async_debounced_update
        )

    @callback
    def _async_debounced_update(self, _now=None) -> None:
        self._debounce_unsub = None
        self._recompute()
        self.async_write_ha_state()

    async def async_added_to_hass(self) -> None:
        """
        Deliberately does NOT call super().async_added_to_hass() — see class
        docstring. When a platform also inherits an HA core group.* class,
        that ancestor's own async_added_to_hass (via GroupEntity) would set
        up its own undebounced subscription if reached through the MRO;
        skipping the chain entirely here is simpler than fighting the MRO to
        bypass just that one ancestor.
        """
        await self._async_resubscribe()
        self._recompute()

    async def async_will_remove_from_hass(self) -> None:
        await super().async_will_remove_from_hass()
        _GROUP_ENTITY_IDS.discard(self.entity_id)
        if self._unsub_state_changed:
            self._unsub_state_changed()
            self._unsub_state_changed = None
        if self._debounce_unsub:
            self._debounce_unsub()
            self._debounce_unsub = None

    def _recompute(self) -> None:
        raise NotImplementedError

    def _sync_ha_group_state(
        self, *, domain: str, device_class: str | None = None
    ) -> None:
        """
        Drive an inherited HA core group.<domain> class's own
        async_update_group_state() using this mixin's debounced
        subscription instead of GroupEntity's own. For use by _recompute()
        implementations that multiply-inherit e.g.
        homeassistant.components.group.light.LightGroup alongside this
        mixin — see class docstring.

        - `self._entity_ids` is kept as an alias of `self._member_entity_ids`
          because that's the attribute name every HA core group.* class
          reads from internally; we can't rename theirs, so we mirror ours.
        - async_update_supported_features(entity_id, state) is called for
          every member first, for platforms whose HA class tracks features
          incrementally per-member (fan.py/cover.py's FanGroup/CoverGroup);
          it's a no-op on the base GroupEntity for platforms that don't
          (light/switch/binary_sensor), so calling it unconditionally here
          is harmless.
        - async_update_group_state() is HA's own — sets is_on/brightness/
          hvac_mode/percentage/position/etc. depending on which class this
          is mixed into.
        - compute_group_attributes() then *replaces*
          extra_state_attributes wholesale with our own entity_id/total/
          active_entity_ids/active_count/unavailable_entity_ids/unavailable_count/
          icon/color, same as every non-HA-inherited platform (climate.py,
          media_player.py, siren.py) — it already covers everything HA's own
          init sets there (just entity_id), so there's nothing worth preserving
          from it.
        """
        self._entity_ids = self._member_entity_ids
        for entity_id in self._member_entity_ids:
            self.async_update_supported_features(
                entity_id, self.hass.states.get(entity_id)
            )
        self.async_update_group_state()

        self._attr_extra_state_attributes = compute_group_attributes(
            self.hass,
            domain=domain,
            device_class=device_class,
            member_entity_ids=self._member_entity_ids,
        )
