import { HassEntities, HassEntity } from "home-assistant-js-websocket";
import merge from "lodash.merge";

import { configurationDefaults } from "./configurationDefaults";
import { generic } from "./types/strategy/generic";
import { DEVICE_CLASSES, DOMAIN_ACTIVE_STATES, MAGIC_AREAS_NAME, OWN_AGGREGATE_PLATFORMS, UNDISCLOSED, colorMapping, ALL_HOME_ASSISTANT_DOMAINS, STANDARD_DOMAIN_ICONS, TRANSLATION_NOT_FOUND } from "./variables";
import { getEntityDomain, getGlobalEntitiesExceptUndisclosed, getMAEntity, isAggregatableEntity, getMagicAreaSlug, groupEntitiesByDomain, slugify } from "./utils";
import { createDomainTag } from "./utils/domainTagHelper";
import {
  fallbackMode,
  jinjaString,
  numericAggregateEntityId,
  numericAggregateValueTemplate,
  numericFallbackTemplate,
  referenceUnit,
} from "./utils/numericAggregate";
import { IconResources } from "./types/homeassistant/data/frontend";
import { LinusDashboardConfig } from "./types/homeassistant/data/linus_dashboard";
import { LabelRegistryEntry } from "./types/homeassistant/data/label_registry";
import { PerformanceProfiler } from "./utils/performanceProfiler";

const DEVICE_CLASS_DOMAINS = new Set(Object.keys(DEVICE_CLASSES));

import MagicAreaRegistryEntry = generic.MagicAreaRegistryEntry;
import StrategyDevice = generic.StrategyDevice;
import StrategyEntity = generic.StrategyEntity;
import StrategyFloor = generic.StrategyFloor;
import StrategyArea = generic.StrategyArea;

/**
 * Helper Class
 *
 * Contains the objects of Home Assistant's registries and helper methods.
 */
class Helper {
  /**
   * An array of entities from Home Assistant's entity registry.
   *
   * @type {Record<string, StrategyEntity>}
   * @private
   */
  static #entities: Record<string, StrategyEntity>;

  /**
   * An array of entities from Home Assistant's entity registry.
   *
   * @type {Record<string, StrategyEntity[]>}
   * @private
   */
  static #domains: Record<string, StrategyEntity[]> = {};

  /**
   * An array of entities from Home Assistant's device registry.
   *
   * @type {Record<string, StrategyDevice>}
   * @private
   */
  static #devices: Record<string, StrategyDevice>;

  /**
   * An array of entities from Home Assistant's area registry.
   *
   * @type {Record<string, StrategyArea>}
   * @private
   */
  static #areas: Record<string, StrategyArea> = {};

  /**
   * An array of entities from Home Assistant's area registry.
   *
   * @type {Record<string, StrategyFloor>}
   * @private
   */
  static #floors: Record<string, StrategyFloor> = {};

  /**
   * Pre-sorted list of areas (computed once during initialization).
   *
   * @type {StrategyArea[]}
   * @private
   */
  static #orderedAreasList: StrategyArea[] = [];

  /**
   * Pre-sorted list of floors (computed once during initialization).
   *
   * @type {StrategyFloor[]}
   * @private
   */
  static #orderedFloorsList: StrategyFloor[] = [];

  /**
   * Index for O(1) area_id to slug lookup.
   *
   * @type {Map<string, string>}
   * @private
   */
  static #areaIdToSlugMap = new Map<string, string>();

  /**
   * Index for O(1) slug to area_id lookup.
   *
   * Reverse of #areaIdToSlugMap. Needed because the backend names its
   * area-scope group entities from the real `area_id`, while the frontend
   * indexes areas by a slug derived from the area *name* — the two diverge
   * as soon as an area is renamed or has a non-ASCII name.
   *
   * @type {Map<string, string>}
   * @private
   */
  static #slugToAreaIdMap = new Map<string, string>();

  /**
   * Sets for O(1) exclusion checks.
   *
   * @private
   */
  static #excludedEntityIds = new Set<string>();
  static #excludedAreaIds = new Set<string>();
  static #excludedDeviceIds = new Set<string>();
  static #excludedFloorIds = new Set<string>();
  static #excludedLabelIds = new Set<string>();

  /**
   * Label registry from Home Assistant.
   *
   * @type {Record<string, LabelRegistryEntry>}
   * @private
   */
  static #labels: Record<string, LabelRegistryEntry> = {};

  /**
   * An array of state entities from Home Assistant's Hass object.
   *
   * @type {HassEntities}
   * @private
   */
  static #hassStates: HassEntities;

  /**
   * Translation method.
   *
   * @type {any}
   * @private
   */
  static #hassLocalize: any;

  /**
   * Indicates whether this module is initialized.
   *
   * @type {boolean} True if initialized.
   * @private
   */
  static #initialized = false;

  /**
   * The Custom strategy configuration.
   *
   * @type {generic.StrategyConfig}
   * @private
   */
  static #strategyOptions: generic.StrategyConfig;

  /**
   * The Magic Areas devices mapped by area slug.
   *
   * @type {Record<string, MagicAreaRegistryEntry>}
   * @private
   */
  static #magicAreasDevices: Record<string, MagicAreaRegistryEntry> = {};

  /**
   * The entity resolver for Linus Brain / Magic Areas hybrid support.
   *
   * @type {EntityResolver}
   * @private
   */
  static #entityResolver: any; // Import will be added after

  /**
   * Promise that resolves when deferred initialization (preload + entity resolver) completes.
   * Fired during initialize() but not awaited — await this before generateView().
   *
   * @type {Promise<void> | null}
   * @private
   */
  static #deferredInitPromise: Promise<void> | null = null;

  /**
   * Set to true for more verbose information in the console.
   *
   * @type {boolean}
   * @private
   */
  static #debug: boolean;

  /**
   * Set to true for more verbose information in the console.
   *
   * @type {IconResources}
   * @private
   */
  static #icons: IconResources;

  /**
   * Set to true for more verbose information in the console.
   *
   * @type {LinusDashboardConfig}
   * @private
   */
  static #linus_dashboard_config: LinusDashboardConfig;
  /** Areas holding a camera hidden from this (non-admin) user. */
  static #areasWithHiddenCamera = new Set<string>();
  /** Entities hidden from this (non-admin) user; empty for an admin. */
  static #hiddenEntityIds = new Set<string>();

  /**
   * Per-domain on/off icon pair used by getIcon() Path B.
   * Kept as a static field so it is allocated once, not on every getIcon() call.
   *
   * Which states count as "active" is NOT declared here: it comes from the
   * shared DOMAIN_ACTIVE_STATES table in variables.ts (an exact mirror of
   * aggregate.py's). This used to carry its own `activeStates` per domain,
   * which is how the client-side count and the server-side one drifted apart
   * for media_player and climate. A domain missing from DOMAIN_ACTIVE_STATES
   * has no Path B and falls back to Path A (HA's own per-entity icon state
   * map), which the comment below warns is unreliable for a group of entities
   * in mixed states — so keep the two tables covering the same domains.
   */
  static readonly #DOMAIN_ICONS: Record<string, { on: string; off: string }> = {
    light:         { on: "mdi:lightbulb-on",           off: "mdi:lightbulb-off"                    },
    switch:        { on: "mdi:toggle-switch",          off: "mdi:toggle-switch-off"                },
    fan:           { on: "mdi:fan",                    off: "mdi:fan-off"                          },
    media_player:  { on: "mdi:cast-connected",         off: "mdi:cast-off"                         },
    climate:       { on: "mdi:thermostat",             off: "mdi:thermostat-box"                   },
    cover:         { on: "mdi:window-open",            off: "mdi:window-closed"                    },
    binary_sensor: { on: "mdi:checkbox-marked-circle", off: "mdi:checkbox-blank-circle-outline"    },
    siren:         { on: "mdi:alarm-light",            off: "mdi:alarm-light-off"                  },
  };

  /**
   * Class constructor.
   *
   * This class shouldn't be instantiated directly.
   * Instead, it should be initialized with method initialize().
   *
   * @throws {Error} If trying to instantiate this class.
   */
  constructor() {
    throw new Error("This class should be invoked with method initialize() instead of using the keyword new!");
  }

  /**
   * Custom strategy configuration.
   *
   * @returns {generic.StrategyConfig}
   * @static
   */
  static get strategyOptions(): generic.StrategyConfig {
    return this.#strategyOptions;
  }

  /**
   * Get the Magic Areas devices.
   *
   * @returns {Record<string, MagicAreaRegistryEntry>}
   * @static
   */
  static get magicAreasDevices(): Record<string, MagicAreaRegistryEntry> {
    return this.#magicAreasDevices;
  }

  /**
   * Get the entity resolver instance for Linus Brain / Magic Areas hybrid support.
   *
   * @returns {EntityResolver} The entity resolver.
   * @static
   */
  static get entityResolver(): any {
    return this.#entityResolver;
  }

  /**
   * Wait for deferred initialization (component preload + entity resolver) to complete.
   * Call this before generateView() to ensure all lazy-loaded resources are ready.
   *
   * @static
   */
  static async awaitDeferredInit(): Promise<void> {
    if (this.#deferredInitPromise) {
      await this.#deferredInitPromise;
    }
  }

  /**
   * Get the entities from Home Assistant's area registry.
   *
   * @returns {Record<string, StrategyArea>}
   * @static
   */
  static get areas(): Record<string, StrategyArea> {
    return this.#areas;
  }

  /**
   * Get the entities from Home Assistant's floor registry.
   *
   * Sorting priority:
   * 1. Manual order (HA 2025.1+) - if both areas have 'order' property
   * 2. Areas with order come before areas without order
   * 3. Alphabetical by name (fallback for backward compatibility)
   *
   * @returns {StrategyArea[]}
   * @static
   */
  static get orderedAreas(): StrategyArea[] {
    return this.#orderedAreasList;
  }

  /**
   * Check if an entity is unavailable or unknown.
   *
   * @param {string} entity_id - The entity ID to check
   * @returns {boolean} - True if entity is unavailable or unknown
   * @static
   */
  static isEntityUnavailable(entity_id: string): boolean {
    const state = this.getEntityState(entity_id)?.state;
    return state === "unavailable" || state === "unknown";
  }

  /**
   * Get the floor sort index for an entity.
   *
   * @param {string} entity_id - The entity ID
   * @returns {number} - Floor index in orderedFloors, or 999 if not found/UNDISCLOSED
   * @static
   */
  static getEntityFloorIndex(entity_id: string): number {
    const entity = this.entities[entity_id];
    if (!entity || !entity.floor_id || entity.floor_id === UNDISCLOSED) {
      return 999;
    }

    const floorIndex = this.orderedFloors.findIndex(floor => floor.floor_id === entity.floor_id);
    return floorIndex >= 0 ? floorIndex : 999;
  }

  /**
   * Get the area sort index for an entity.
   *
   * @param {string} entity_id - The entity ID
   * @returns {number} - Area index in orderedAreas, or 999 if not found/UNDISCLOSED
   * @static
   */
  static getEntityAreaIndex(entity_id: string): number {
    const entity = this.entities[entity_id];
    if (!entity || !entity.area_id) {
      return 999;
    }

    // O(1) lookup via pre-built index
    const areaSlug = this.getAreaSlugById(entity.area_id);

    if (!areaSlug || areaSlug === UNDISCLOSED) {
      return 999;
    }

    const areaIndex = this.orderedAreas.findIndex(area => area.slug === areaSlug);
    return areaIndex >= 0 ? areaIndex : 999;
  }

  /**
   * Sort entities by floor, then by area, then alphabetically by friendly name.
   *
   * Multi-tier sorting:
   * 1. Unavailable/unknown entities → end
   * 2. Floor order (using orderedFloors)
   * 3. Area order within same floor (using orderedAreas)
   * 4. Alphabetical by entity friendly name
   * 5. Original order as tiebreaker (stable sort)
   *
   * @param {string[]} entity_ids - Array of entity IDs to sort
   * @returns {string[]} - Sorted copy of entity IDs
   * @static
   */
  static sortEntitiesByFloorAndArea(entity_ids: string[]): string[] {
    if (!entity_ids || entity_ids.length === 0) {
      return [];
    }

    // Create index maps for O(1) lookups
    const floorIndexMap = new Map<string, number>();
    this.orderedFloors.forEach((floor, idx) => {
      floorIndexMap.set(floor.floor_id, idx);
    });

    const areaIndexMap = new Map<string, number>();
    this.orderedAreas.forEach((area, idx) => {
      areaIndexMap.set(area.slug, idx);
    });

    // Pre-build index for O(1) original-order lookups (avoids O(n) indexOf per comparison)
    const originalIndexMap = new Map<string, number>();
    for (let i = 0; i < entity_ids.length; i++) {
      originalIndexMap.set(entity_ids[i]!, i);
    }

    // Sort with multi-tier comparison
    return [...entity_ids].sort((entityIdA, entityIdB) => {
      // Tier 1: Unavailable entities go last
      const unavailableA = this.isEntityUnavailable(entityIdA);
      const unavailableB = this.isEntityUnavailable(entityIdB);

      if (unavailableA !== unavailableB) {
        return unavailableA ? 1 : -1;
      }

      // Get entities
      const entityA = this.entities[entityIdA];
      const entityB = this.entities[entityIdB];

      // Tier 2: Sort by floor order
      const floorIdA = entityA?.floor_id || UNDISCLOSED;
      const floorIdB = entityB?.floor_id || UNDISCLOSED;

      const floorSortA = floorIndexMap.get(floorIdA) ?? 999;
      const floorSortB = floorIndexMap.get(floorIdB) ?? 999;

      if (floorSortA !== floorSortB) {
        return floorSortA - floorSortB;
      }

      // Tier 3: Sort by area order within same floor
      // O(1) lookup via pre-built index
      const areaSlugA = entityA?.area_id
        ? this.getAreaSlugById(entityA.area_id)
        : null;
      const areaSlugB = entityB?.area_id
        ? this.getAreaSlugById(entityB.area_id)
        : null;

      const areaSortA = areaSlugA ? (areaIndexMap.get(areaSlugA) ?? 999) : 999;
      const areaSortB = areaSlugB ? (areaIndexMap.get(areaSlugB) ?? 999) : 999;

      if (areaSortA !== areaSortB) {
        return areaSortA - areaSortB;
      }

      // Tier 4: Sort alphabetically by friendly name
      const nameA = entityA?.name || entityIdA;
      const nameB = entityB?.name || entityIdB;

      const nameCompare = nameA.localeCompare(nameB);
      if (nameCompare !== 0) {
        return nameCompare;
      }

      // Tier 5: Preserve original order (stable sort) — O(1) via pre-built index
      return (originalIndexMap.get(entityIdA) ?? 0) - (originalIndexMap.get(entityIdB) ?? 0);
    });
  }

  /**
   * Get the entities from Home Assistant's floor registry.
   *
   * @returns {Record<string, StrategyFloor>}
   * @static
   */
  static get floors(): Record<string, StrategyFloor> {
    return this.#floors
  }

  /**
   * Get area slug by area_id (O(1) lookup).
   *
   * @param {string} areaId - The area ID to look up
   * @returns {string | undefined} The area slug or undefined if not found
   * @static
   */
  static getAreaSlugById(areaId: string): string | undefined {
    return this.#areaIdToSlugMap.get(areaId);
  }

  /**
   * Get area_id by area slug (O(1) lookup).
   *
   * Use this before building any backend-named entity_id for an area: the
   * Python side names its area-scope entities from `area_id`, not from the
   * name-derived slug areas are indexed by here. Returns `undefined` for an
   * unknown slug — callers must bail out rather than fall back to the slug,
   * which could otherwise resolve a *different* area's group entity.
   *
   * @param {string} slug - The area slug to look up
   * @returns {string | undefined} The area_id or undefined if not found
   * @static
   */
  static getAreaIdBySlug(slug: string): string | undefined {
    return this.#slugToAreaIdMap.get(slug);
  }

  /**
   * Get the entities from Home Assistant's floor registry.
   *
   * Sorting priority:
   * 1. Manual order (HA 2025.1+) - if both floors have 'order' property
   * 2. Floors with order come before floors without order
   * 3. Numeric level (legacy behavior for backward compatibility)
   * 4. Alphabetical by name (final fallback)
   *
   * @returns {StrategyFloor[]}
   * @static
   */
  static get orderedFloors(): StrategyFloor[] {
    return this.#orderedFloorsList;
  }

  /**
   * Get the label registry from Home Assistant.
   *
   * @returns {Record<string, LabelRegistryEntry>}
   * @static
   */
  static get labels(): Record<string, LabelRegistryEntry> {
    return this.#labels;
  }

  /**
   * Get display name for a label ID.
   *
   * @param {string} labelId - The label ID
   * @returns {string} Display name or labelId as fallback
   * @static
   */
  static getLabelName(labelId: string): string {
    return this.#labels[labelId]?.name ?? labelId;
  }

  /**
   * Get label info (id, name, icon, color).
   *
   * @param {string} labelId - The label ID
   * @returns {LabelRegistryEntry | undefined} Label info or undefined
   * @static
   */
  static getLabel(labelId: string): LabelRegistryEntry | undefined {
    return this.#labels[labelId];
  }

  /**
   * Get the area for an entity, considering device inheritance.
   * Entities can inherit their area from their parent device.
   *
   * @param {string} entityId - The entity ID
   * @returns {StrategyArea | null} Area object or null if not found
   * @static
   */
  static getEntityArea(entityId: string): StrategyArea | null {
    const entity = this.#entities[entityId];
    if (!entity) return null;

    // Get effective area_id: entity's own area_id or inherited from device
    let effectiveAreaId = entity.area_id;

    // If entity has no direct area, check if device has one
    if (!effectiveAreaId && entity.device_id) {
      const device = this.#devices[entity.device_id];
      effectiveAreaId = device?.area_id;
    }

    if (!effectiveAreaId) return null;

    // O(1) lookup via pre-built index
    const areaSlug = this.getAreaSlugById(effectiveAreaId);

    return areaSlug ? this.#areas[areaSlug] : null;
  }

  /**
   * Get the devices from Home Assistant's device registry.
   *
   * @returns {Record<string, StrategyDevice>}
   * @static
   */
  static get devices(): Record<string, StrategyDevice> {
    return this.#devices;
  }

  /**
   * Get the entities from Home Assistant's entity registry.
   *
   * @returns {Record<string, StrategyEntity>}
   * @static
   */
  static get entities(): Record<string, StrategyEntity> {
    return this.#entities;
  }

  /**
   * Get the domains from Home Assistant's entity registry.
   *
   * @returns {Record<string, StrategyEntity[]>}
   * @static
   */
  static get domains(): Record<string, StrategyEntity[]> {
    return this.#domains;
  }

  /**
   * Get the icons from Home Assistant's frontend.
   *
   * @returns {IconResources}
   * @static
   */
  static get icons(): IconResources {
    return this.#icons;
  }

  /**
   * Get the linus_dashboard_config from Home Assistant's frontend.
   *
   * @returns {LinusDashboardConfig}
   * @static
   */
  /**
   * A declared area sensor (temperature, humidity) that this user may see:
   * set, and not hidden from a non-admin user.
   */
  static #isVisibleEntity(entityId: string | null | undefined): boolean {
    return !!entityId && !this.#hiddenEntityIds.has(entityId);
  }

  /**
   * Whether the area holds a camera hidden from this (non-admin) user.
   */
  static hasHiddenCamera(areaId: string): boolean {
    return this.#areasWithHiddenCamera.has(areaId);
  }

  static get linus_dashboard_config(): LinusDashboardConfig {
    return this.#linus_dashboard_config;
  }

  /**
   * Get the current debug mode of the mushroom strategy.
   *
   * @returns {boolean}
   * @static
   */
  static get debug(): boolean {
    return this.#debug;
  }

  /**
   * Convert floor_id to area_slugs array.
   * Used by getEntityIds(), getStates(), and other methods that support floor filtering.
   * 
   * @param {string} floor_id - The floor ID to resolve
   * @param {string} methodName - The calling method name (for logging)
   * @returns {string[] | null} Array of area slugs, or null if floor has no areas
   * @private
   * @static
   */
  static #resolveFloorToAreas(
    floor_id: string,
    methodName: string
  ): string[] | null {
    const floor = this.#floors[floor_id];

    if (!floor) {
      console.warn(`[Helper.${methodName}] Floor "${floor_id}" not found`);
      return null;
    }

    if (floor.areas_slug && floor.areas_slug.length > 0) {
      return floor.areas_slug;
    } else {
      console.warn(`[Helper.${methodName}] Floor "${floor_id}" (${floor.name}) has no areas`);
      return null;
    }
  }

  /**
   * Initialize this module.
   *
   * @param {generic.DashBoardInfo} info Strategy information object.
   * @returns {Promise<void>}
   * @static
   */
  static async initialize(info: generic.DashBoardInfo): Promise<void> {
    const perfKey = PerformanceProfiler.start('Helper.initialize');

    Helper.logDebug('Initialization started', {
      hasHass: !!info.hass,
      hasConfig: !!info.config
    });

    // Initialize properties.
    this.#hassStates = info.hass.states;
    this.#hassLocalize = info.hass.localize;
    this.#strategyOptions = merge(configurationDefaults, info.config?.strategy?.options ?? {});

    // console.log('this.#', info.hass)

    let homeAssistantRegistries = [];

    const wsKey = PerformanceProfiler.start('Helper.initialize.registries');
    try {
      // Query the registries of Home Assistant.
      homeAssistantRegistries = await Promise.all([
        info.hass.callWS({ type: "config/entity_registry/list" }),
        info.hass.callWS({ type: "config/device_registry/list" }),
        info.hass.callWS({ type: "config/area_registry/list" }),
        info.hass.callWS({ type: "config/floor_registry/list" }),
        info.hass.callWS({ type: "config/label_registry/list" }),
        info.hass.callWS({ type: "frontend/get_icons", category: "entity_component" }),
        info.hass.callWS({ type: "frontend/get_icons", category: "services" }),
        info.hass.callWS({ type: "linus_dashboard/get_config" }),
      ]);
    } catch (e) {
      Helper.logError("An error occurred while querying Home assistant's registries!", e);
      throw 'Check the console for details';
    } finally {
      PerformanceProfiler.end(wsKey, { registryCount: 8 });
    }

    const [entities, devices, areas, floors, labelsList, entity_component_icons, services_icons, linus_dashboard_config] = homeAssistantRegistries as [any[], any[], any[], any[], any[], { resources: any }, { resources: any }, LinusDashboardConfig];

    // Preserve HA ordering: the array index returned by config/area_registry/list and
    // config/floor_registry/list reflects the user-defined order (drag & drop in HA Settings).
    // Assign it to the `order` field so the existing sort logic uses it correctly.
    areas.forEach((area: any, index: number) => {
      area.order = index;
    });
    floors.forEach((floor: any, index: number) => {
      floor.order = index;
    });

    this.#icons = merge(entity_component_icons.resources, services_icons.resources);
    this.#linus_dashboard_config = linus_dashboard_config;

    // Hidden from non-admin users (sent by the backend for a non-admin only;
    // display only, not a security boundary): these entities, and every
    // group containing one of them, are removed from the states the whole
    // dashboard is generated from, so no view, popup, chip or server-side
    // aggregate lookup can reach them.
    const hiddenEntityIds = linus_dashboard_config?.hidden_entity_ids ?? [];
    this.#hiddenEntityIds = new Set();
    this.#areasWithHiddenCamera = new Set();
    if (hiddenEntityIds.length > 0) {
      const hidden = new Set(hiddenEntityIds);
      this.#hiddenEntityIds = hidden;
      this.#hassStates = Object.fromEntries(
        Object.entries(info.hass.states).filter(([entity_id]) => !hidden.has(entity_id))
      );
      // The native area card shows the area's camera on its own: note the
      // areas holding a hidden camera, so their card turns it off.
      const deviceAreas = new Map((devices as any[]).map(device => [device.id, device.area_id]));
      for (const entity of entities as any[]) {
        if (!entity.entity_id?.startsWith("camera.") || !hidden.has(entity.entity_id)) continue;
        const areaId = entity.area_id ?? deviceAreas.get(entity.device_id);
        if (areaId) this.#areasWithHiddenCamera.add(areaId);
      }
    }

    // Build labels map from label registry
    this.#labels = (labelsList as LabelRegistryEntry[]).reduce((acc, label) => {
      acc[label.label_id] = label;
      return acc;
    }, {} as Record<string, LabelRegistryEntry>);

    Helper.logDebug('Registries loaded', {
      entities: entities.length,
      devices: devices.length,
      areas: areas.length,
      floors: floors.length,
      labels: Object.keys(this.#labels).length,
      embedded_dashboards: linus_dashboard_config.embedded_dashboards?.length ?? 0
    });

    // Use backend debug setting if available, otherwise fall back to local config
    if (typeof linus_dashboard_config.debug !== 'undefined') {
      this.#debug = linus_dashboard_config.debug;
    } else {
      // Fallback to local config for backward compatibility
      this.#debug = this.#strategyOptions.debug;
    }

    // Enable profiling in debug mode
    if (this.#debug) {
      PerformanceProfiler.enable();
    }

    // Create Map-based indexes for O(1) lookups (faster than Object)
    const indexKey = PerformanceProfiler.start('Helper.initialize.indexing');

    const areasById = new Map(areas.map((a: any) => [a.area_id, a]));
    const floorsById = new Map(floors.map((f: any) => [f.floor_id, f]));
    const deviceAreaMap = new Map(devices.map((d: any) => [d.id, d.area_id]));

    // Use Map for grouping (faster than Object for frequent set operations)
    const entitiesByDeviceId = new Map<string, StrategyEntity[]>();
    const entitiesByAreaId = new Map<string, StrategyEntity[]>();
    const devicesByAreaId = new Map<string, StrategyDevice[]>();

    PerformanceProfiler.end(indexKey, {
      areasCount: areas.length,
      floorsCount: floors.length,
      devicesCount: devices.length
    });

    // Build exclusion Sets early for O(1) checks during entity processing
    const initExcludedTargets = linus_dashboard_config?.excluded_targets;
    this.#excludedEntityIds = new Set(initExcludedTargets?.entity_id ?? []);
    this.#excludedAreaIds = new Set(initExcludedTargets?.area_id ?? []);
    this.#excludedDeviceIds = new Set(initExcludedTargets?.device_id ?? []);
    this.#excludedFloorIds = new Set(initExcludedTargets?.floor_id ?? []);
    this.#excludedLabelIds = new Set(initExcludedTargets?.label_id ?? []);

    // An excluded label excludes whatever carries it: an area (room) or a
    // device, not only an entity. Expand it into the concrete id sets once,
    // so every isAreaExcluded/isDeviceExcluded/isEntityExcluded check (room
    // list, room tiles, popups, device selector, ...) honours it. Same
    // expansion as the backend's ExclusionConfig.from_config_entry.
    // Floors carry no labels in Home Assistant.
    if (this.#excludedLabelIds.size > 0) {
      const hasExcludedLabel = (item: any) =>
        Array.isArray(item?.labels) && item.labels.some((label: string) => this.#excludedLabelIds.has(label));
      for (const area of areas) if (hasExcludedLabel(area)) this.#excludedAreaIds.add(area.area_id);
      for (const device of devices) if (hasExcludedLabel(device)) this.#excludedDeviceIds.add(device.id);
      for (const entity of entities) if (hasExcludedLabel(entity)) this.#excludedEntityIds.add(entity.entity_id);
    }

    const excludedIntegrations = new Set(linus_dashboard_config?.excluded_integrations ?? []);
    const excludedDomains = new Set(linus_dashboard_config?.excluded_domains ?? []);
    const excludedDeviceClasses = new Set(linus_dashboard_config?.excluded_device_classes ?? []);

    const entityKey = PerformanceProfiler.start('Helper.initialize.entities');
    this.#entities = entities.reduce((acc: any, entity: any) => {
      // Exclusion par entité
      if (!(entity.entity_id in this.#hassStates) || entity.hidden_by) return acc;
      const effectiveAreaId = entity.area_id ?? deviceAreaMap.get(entity.device_id ?? "");

      // Filter entities from excluded floors
      if (effectiveAreaId && this.#excludedFloorIds.size > 0) {
        const area = areasById.get(effectiveAreaId);
        if (area?.floor_id && this.#excludedFloorIds.has(area.floor_id)) {
          return acc;
        }
      }

      if (effectiveAreaId && this.#excludedAreaIds.has(effectiveAreaId)) return acc;
      if (this.#excludedEntityIds.has(entity.entity_id)) return acc;
      if (entity.device_id && this.#excludedDeviceIds.has(entity.device_id)) return acc;

      // Exclusion par intégration
      if (excludedIntegrations.size > 0) {
        if (excludedIntegrations.has(entity.platform)) return acc;
      }

      // // Exclusion des entités Linus Brain (entités de contrôle, pas des vraies entités à afficher)
      // // On filtre toutes les entités dont le nom contient "linus_brain" car ce sont des entités de contrôle
      // if (entity.entity_id.includes('linus_brain')) {
      //   return acc;
      // }

      const domain = getEntityDomain(entity.entity_id);
      if (!domain) return acc;

      let device_class;

      if (DEVICE_CLASS_DOMAINS.has(domain)) {
        const entityState = Helper.getEntityState(entity.entity_id);
        if (entityState?.attributes?.device_class) device_class = entityState.attributes.device_class;
      }

      const domainTag = createDomainTag(domain, device_class);

      if (!this.#domains[domainTag]) this.#domains[domainTag] = [];

      // Exclusion par domaine
      if (excludedDomains.has(domain)) return acc;

      // Exclusion par classe de dispositif
      if (device_class && excludedDeviceClasses.has(device_class)) return acc;

      // Use Map.get() for O(1) lookups (faster than Object property access)
      const area = entity.area_id ? areasById.get(entity.area_id) : {} as StrategyArea;
      const floor = area?.floor_id ? floorsById.get(area.floor_id) : {} as StrategyFloor;
      const enrichedEntity = {
        ...entity,
        floor_id: floor?.floor_id || null,
      };

      acc[entity.entity_id] = enrichedEntity;

      // Exclude Magic Areas/Linus Brain's own aggregate entities (as before)
      // and now also Linus Dashboard's own group entities — the same
      // self-inclusion risk documented in entity_group.py's CRITICAL
      // PATTERN comment applies here too, now that area-scoped group
      // devices are actually placed in their real HA area (see
      // ensure_area_device_placed): without this, e.g.
      // light.linus_dashboard_all_lights_area_salon would show up as an
      // extra "individual" tile in the Salon light popup, indistinguishable
      // from a real light.
      const isOwnAggregateEntity = OWN_AGGREGATE_PLATFORMS.has(entity.platform);

      if (!isOwnAggregateEntity) {
        const areaId = entity.area_id ?? deviceAreaMap.get(entity.device_id ?? "") ?? UNDISCLOSED;
        if (!entitiesByAreaId.has(areaId)) {
          entitiesByAreaId.set(areaId, []);
        }
        entitiesByAreaId.get(areaId)!.push(enrichedEntity);
      }

      if (entity.device_id) {
        if (!entitiesByDeviceId.has(entity.device_id)) {
          entitiesByDeviceId.set(entity.device_id, []);
        }
        entitiesByDeviceId.get(entity.device_id)!.push(enrichedEntity);
      }

      if (!isOwnAggregateEntity) this.#domains[domainTag].push(enrichedEntity);

      return acc;
    }, {} as Record<string, StrategyEntity>);
    PerformanceProfiler.end(entityKey, { entityCount: entities.length });

    Helper.logDebug('Entity filtering complete', {
      totalProcessed: entities.length,
      kept: Object.keys(this.#entities).length,
      excluded: entities.length - Object.keys(this.#entities).length,
      domains: Object.keys(this.#domains).length
    });

    // Enrich devices
    const deviceKey = PerformanceProfiler.start('Helper.initialize.devices');
    this.#devices = devices.reduce((acc, device) => {
      // Use Map.get() - O(1) instead of Object property access
      const entitiesInDevice = entitiesByDeviceId.get(device.id) || [];
      const area = device.area_id ? areasById.get(device.area_id) : {} as StrategyArea;
      const floor = area?.floor_id ? floorsById.get(area.floor_id) : {} as StrategyFloor;

      const enrichedDevice = {
        ...device,
        floor_id: floor?.floor_id || null,
        entities: entitiesInDevice.map(entity => entity.entity_id),
      };

      acc[device.id] = enrichedDevice;

      if (device.manufacturer !== MAGIC_AREAS_NAME) {
        const areaId = device.area_id ?? UNDISCLOSED;
        if (!devicesByAreaId.has(areaId)) {
          devicesByAreaId.set(areaId, []);
        }
        devicesByAreaId.get(areaId)!.push(enrichedDevice);
      }

      if (device.manufacturer === MAGIC_AREAS_NAME) {
        const magicAreaSlug = getMagicAreaSlug(device as MagicAreaRegistryEntry);
        this.#magicAreasDevices[magicAreaSlug] = {
          ...device,
          area_name: device.name!,
          slug: magicAreaSlug,
          entities: entitiesInDevice.reduce((entities: Record<string, StrategyEntity>, entity) => {
            entities[entity.translation_key!] = entity;
            return entities;
          }, {} as Record<string, StrategyEntity>)
        };
      }

      return acc;
    }, {} as Record<string, StrategyDevice>);
    PerformanceProfiler.end(deviceKey, { deviceCount: devices.length });

    // Create and add the undisclosed area if not hidden in the strategy options.
    if (!this.#strategyOptions.areas.undisclosed?.hidden) {
      this.#strategyOptions.areas.undisclosed = {
        ...configurationDefaults.areas.undisclosed,
        ...this.#strategyOptions.areas.undisclosed,
      };
      areas.push(this.#strategyOptions.areas.undisclosed);
    }

    // Enrich areas
    const areaKey = PerformanceProfiler.start('Helper.initialize.areas');
    this.#areas = areas.reduce((acc, area) => {
      // Use Map.get() for O(1) lookups
      const areaEntitiesArray = entitiesByAreaId.get(area.area_id) || [];
      const areaEntities = areaEntitiesArray.map(entity => entity.entity_id);
      const slug = area.area_id === UNDISCLOSED ? area.area_id : slugify(area.name);

      const enrichedArea = {
        ...area,
        floor_id: area?.floor_id || UNDISCLOSED,
        slug,
        domains: groupEntitiesByDomain(areaEntities) ?? {},
        devices: (devicesByAreaId.get(area.area_id) || []).map(device => device.id),
        entities: areaEntities,
      };

      acc[slug] = enrichedArea;
      return acc;
    }, {} as Record<string, StrategyArea>);
    PerformanceProfiler.end(areaKey, { areaCount: areas.length });

    // Create and add the undisclosed floor if not hidden in the strategy options.
    if (!this.#strategyOptions.areas.undisclosed?.hidden) {
      this.#strategyOptions.floors.undisclosed = {
        ...configurationDefaults.floors.undisclosed,
        ...this.#strategyOptions.floors.undisclosed,
      };
      floors.push(this.#strategyOptions.floors.undisclosed);
    }

    // Enrich floors
    const floorKey = PerformanceProfiler.start('Helper.initialize.floors');
    this.#floors = floors.reduce((acc, floor) => {
      const areasInFloor = Object.values(this.#areas).filter(area => area?.floor_id === floor.floor_id);

      acc[floor.floor_id] = {
        ...floor,
        areas_slug: areasInFloor
          .sort((a, b) => {
            // Sort by order property first (if defined), then alphabetically by name
            if (a.order !== undefined && b.order !== undefined) {
              return a.order - b.order;
            }
            if (a.order !== undefined) return -1;  // a has order, b doesn't → a comes first
            if (b.order !== undefined) return 1;   // b has order, a doesn't → b comes first
            return a.name.localeCompare(b.name);   // Neither has order → alphabetical
          })
          .map(area => area.slug),
      };

      return acc;
    }, {} as Record<string, StrategyFloor>);
    PerformanceProfiler.end(floorKey, { floorCount: floors.length });

    // Build pre-computed indexes for O(1) lookups (computed once, not cached)
    const precomputeKey = PerformanceProfiler.start('Helper.initialize.precompute');

    // Phase 1: Pre-sort areas and floors once (avoid re-sorting on every getter access)
    this.#orderedAreasList = Object.values(this.#areas).sort((a, b) => {
      if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
      if (a.order !== undefined) return -1;
      if (b.order !== undefined) return 1;
      return a.name.localeCompare(b.name);
    });

    this.#orderedFloorsList = Object.values(this.#floors).sort((a, b) => {
      if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
      if (a.order !== undefined) return -1;
      if (b.order !== undefined) return 1;
      if (a.level !== undefined && b.level !== undefined) return a.level - b.level;
      return (a.name ?? '').localeCompare(b.name ?? '');
    });

    // Phase 2: Build area_id ⇄ slug indexes for O(1) lookups
    this.#areaIdToSlugMap.clear();
    this.#slugToAreaIdMap.clear();
    for (const [slug, area] of Object.entries(this.#areas)) {
      this.#areaIdToSlugMap.set(area.area_id, slug);
      this.#slugToAreaIdMap.set(slug, area.area_id);
    }

    // Note: Exclusion Sets (#excludedEntityIds, etc.) were already built before entity processing

    PerformanceProfiler.end(precomputeKey, {
      orderedAreas: this.#orderedAreasList.length,
      orderedFloors: this.#orderedFloorsList.length,
      areaIdToSlug: this.#areaIdToSlugMap.size,
      slugToAreaId: this.#slugToAreaIdMap.size,
      excludedEntities: this.#excludedEntityIds.size,
      excludedAreas: this.#excludedAreaIds.size,
      excludedDevices: this.#excludedDeviceIds.size,
      excludedFloors: this.#excludedFloorIds.size,
      excludedLabels: this.#excludedLabelIds.size,
    });

    // Sort custom and default views of the strategy options by order first and then by title.
    this.#strategyOptions.views = Object.fromEntries(
      Object.entries(this.#strategyOptions.views).sort(([, a], [, b]) => {
        return (a.order ?? Infinity) - (b.order ?? Infinity) || (a.title ?? "undefined").localeCompare(b.title ?? "undefined");
      }),
    );

    // Sort custom and default domains of the strategy options by order first and then by title.
    this.#strategyOptions.domains = Object.fromEntries(
      Object.entries(this.#strategyOptions.domains).sort(([, a], [, b]) => {
        return (a.order ?? Infinity) - (b.order ?? Infinity) || (a.title ?? "undefined").localeCompare(b.title ?? "undefined");
      }),
    );

    // Generate extra_views from embedded_dashboards configuration
    // Note: The actual view metadata (title, icon, type) will be populated
    // by the strategy when loading the embedded dashboards
    if (linus_dashboard_config.embedded_dashboards?.length) {

      if (!this.#strategyOptions.extra_views) {
        this.#strategyOptions.extra_views = [];
      }

      for (const embedConfig of linus_dashboard_config.embedded_dashboards) {
        const embedCard: any = {
          type: "linus.embed_view",
          dashboard: embedConfig.dashboard,
          view_index: embedConfig.view_index,
        };

        // Only add view_path if it exists
        if (embedConfig.view_path) {
          embedCard.view_path = embedConfig.view_path;
        }

        // Create placeholder view - will be updated with actual metadata by strategy
        this.#strategyOptions.extra_views.push({
          title: embedConfig.title || embedConfig.dashboard,
          icon: embedConfig.icon || "mdi:view-dashboard",
          path: embedConfig.path || embedConfig.dashboard,
          cards: [embedCard],
          // Store config for later use (TypeScript will complain but it's ok)
          _embedConfig: embedConfig,
        } as any);
      }
    }

    // Defer component preload and entity resolver initialization (fire-and-forget).
    // These are only needed during generateView(), not generateDashboard().
    // Awaiting them here would block the critical path unnecessarily.
    this.#deferredInitPromise = (async () => {
      try {
        const { ComponentRegistry } = await import("./utils/componentRegistry");
        const preloadKey = PerformanceProfiler.start('Helper.initialize.preload');
        await ComponentRegistry.preloadCommon();
        PerformanceProfiler.end(preloadKey);
      } catch (e) {
        Helper.logError('Deferred preload failed (non-critical)', e);
      }

      try {
        const { EntityResolver } = await import("./utils/entityResolver");
        this.#entityResolver = new EntityResolver({ ...info.hass, states: this.#hassStates });
      } catch (e) {
        Helper.logError('EntityResolver init failed', e);
      }
    })();

    this.#initialized = true;

    PerformanceProfiler.end(perfKey);

    // Print summary in debug mode
    if (this.#debug) {
      PerformanceProfiler.printSummary();
      Helper.logDebug('Initialization complete', {
        entities: Object.keys(this.#entities).length,
        devices: Object.keys(this.#devices).length,
        areas: Object.keys(this.#areas).length,
        floors: Object.keys(this.#floors).length,
        labels: Object.keys(this.#labels).length,
        views: Object.keys(this.#strategyOptions.views).length,
        extra_views: this.#strategyOptions.extra_views?.length ?? 0
      });
    }
  }

  /**
   * Get the initialization status of the Helper class.
   *
   * @returns {boolean} True if this module is initialized.
   * @static
   */
  static isInitialized(): boolean {
    return this.#initialized;
  }

  /**
   * Refresh all registries and reinitialize Helper data.
   * 
   * This method resets the Helper and reloads all entity, device, area, and floor registries
   * from Home Assistant. Useful when configuration changes occur (e.g., adding a room to a device).
   * 
   * @param {generic.DashBoardInfo} info Dashboard info containing hass instance and configuration.
   * @returns {Promise<void>}
   * @static
   */
  static async refresh(info: generic.DashBoardInfo): Promise<void> {
    if (this.#debug) {
      console.warn('[Linus Dashboard] Refreshing registries...');
    }

    try {
      // Reset initialized flag to allow re-initialization
      this.#initialized = false;

      // Re-initialize with fresh data from Home Assistant
      await this.initialize(info);

      if (this.#debug) {
        console.warn('[Linus Dashboard] Registries refreshed successfully');
      }

      // Fire custom event to notify dashboard components
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('linus-dashboard-refreshed', {
          detail: { timestamp: Date.now() }
        }));
      }

    } catch (error) {
      this.logError('Failed to refresh registries', error);
      throw error;
    }
  }

  /**
   * Get a template string to define the number of a given domain's entities with a certain state.
   *
   * @param {object} options The options object containing the parameters.
   * @param {string} options.domain The domain of the entities.
   * @param {string} options.operator The Comparison operator between state and value.
   * @param {string | string[]} options.value The value to which the state is compared against.
   * @param {string | string[]} [options.area_slug] The area slug(s) to filter entities by.
   * @param {string | string[]} [options.device_class] The device class of the entities.
   * @param {boolean} [options.allowUnavailable] Whether to allow unavailable states.
   * @param {string} [options.prefix] The prefix to add to the result.
   *
   * @return {string} The template string.
   * @static
   */
  static getCountTemplate({
    domain,
    operator,
    value,
    area_slug,
    device_class,
    allowUnavailable,
    prefix
  }: {
    domain: string;
    operator: string;
    value: string | string[];
    area_slug?: string | string[];
    device_class?: string;
    allowUnavailable?: boolean;
    prefix?: string;
  }): string {

    if (!this.isInitialized()) {
      console.warn("Helper class should be initialized before calling this method!");
    }

    const entitiesId = this.getEntityIds({
      domain,
      ...(device_class && { device_class }),
      ...(area_slug && { area_slug })
    });
    const states = this.getStateStrings(entitiesId);

    const formattedValue = Array.isArray(value) ? JSON.stringify(value).replaceAll('"', "'") : `'${value}'`;

    return `{% set entities = [${states}] | reject('none') | list %}{% set count = entities ${allowUnavailable ? "" : "| selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable')"}| selectattr('state','${operator}',${formattedValue}) | list | count %}{% if count > 0 %}{{ '${prefix ?? ""}' ~ count }}{% else %}{% endif %}`;
  }

  /**
   * Generates a Jinja2 template string to filter and transform a list of sensor entities.
   *
   * This function constructs a Jinja2 template string that filters the provided list of entities
   * based on their state and attributes, specifically targeting entities with a defined device class
   * that matches the provided `device_class` parameter. The resulting template string can be used
   * to extract and convert the states of the matching entities to a list of floating-point numbers.
   *
   * @param entities - An array of entity IDs to be filtered and transformed.
   * @param device_class - The device class to filter the entities by.
   * @returns A Jinja2 template string that filters and transforms the entities.
   */
  static getSensorEntities(entities: string[], device_class: string): string {
    return `[${entities}] | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | selectattr('attributes', 'defined') | selectattr('attributes.device_class', 'defined') | selectattr('attributes.device_class', 'eq', '${device_class}') | map(attribute='state') | map('float') | list`
  }

  /**
   * Get a template string to define the sum or average state of sensor entities with a given device class.
   *
   * @param {string} device_class The device class of the entities.
   * @param {string | string[]} area_slug The area slug(s) to filter entities by.
   *
   * @return {string} The template string.
   * @static
   */
  static getSensorStateTemplate(device_class: string, area_slug: string | string[] = "global"): string {
    const entityIds: string[] = [];

    if (!this.isInitialized()) {
      console.warn("Helper class should be initialized before calling this method!");
    }

    // 1. The backend aggregate of this scope (one area, or the whole house):
    // already converted to a single unit, and what the chips and popups show.
    if (!Array.isArray(area_slug)) {
      const aggregateId = numericAggregateEntityId(
        device_class,
        area_slug === "global" ? "global" : "area",
        { areaId: area_slug === "global" ? undefined : this.getAreaIdBySlug(area_slug) }
      );
      const aggregateState = aggregateId ? this.getEntityState(aggregateId) : undefined;
      if (aggregateId && aggregateState && aggregateState.state !== "unavailable") {
        return numericAggregateValueTemplate(aggregateId);
      }
    }

    const areaSlugs = Array.isArray(area_slug) ? area_slug : [area_slug];

    for (const slug of areaSlugs) {
      const magic_entity = getMAEntity(slug, "sensor", device_class);

      let entities: string[] | undefined;

      if (magic_entity) {
        entities = [magic_entity.entity_id];
      } else if (slug === "global") {
        // Mode global : récupérer toutes les entités sauf undisclosed
        entities = getGlobalEntitiesExceptUndisclosed('sensor', device_class);
      } else {
        // Vérifier si on a une entité spécifique pour cette area
        const area = this.#areas[slug];
        if (area) {
          if (device_class === 'temperature' && this.#isVisibleEntity(area.temperature_entity_id)) {
            entities = [area.temperature_entity_id!];
          } else if (device_class === 'humidity' && this.#isVisibleEntity(area.humidity_entity_id)) {
            entities = [area.humidity_entity_id!];
          } else {
            // Fallback vers toutes les entités du device_class dans l'area
            entities = area.domains?.[`sensor:${device_class}`]
              ?.filter((entity_id) => this.#entities[entity_id] === undefined || isAggregatableEntity(this.#entities[entity_id]!));
          }
        }
      }

      if (entities) entityIds.push(...entities);
    }

    // 2. No backend aggregate: members sharing one unit only.
    return numericFallbackTemplate(entityIds, device_class, (entity_id) => this.getEntityState(entity_id));
  }

  /**
   * Get device entities from the entity registry, filtered by area and domain.
   *
   * The entity registry is a registry where Home-Assistant keeps track of all entities.
   * A device is represented in Home Assistant via one or more entities.
   *
   * The result excludes hidden and disabled entities.
   *
   * @param {AreaRegistryEntry} area Area entity.
   * @param {string} domain The domain of the entity-id.
   *
   * @return {StrategyEntity[]} Array of device entities.
   * @static
   */
  static getAreaEntities(area: StrategyArea, domain?: string, device_class?: string | null): StrategyEntity[] {

    if (!this.isInitialized()) {
      console.warn("Helper class should be initialized before calling this method!");
    }

    if (domain) {
      // device_class === null: ONLY entities WITHOUT device_class
      if (device_class === null) {
        return area.domains?.[domain]?.map(entity_id => this.#entities[entity_id]).filter(Boolean) as StrategyEntity[] ?? [];
      }
      // device_class with a specific value: entities WITH this device_class
      else if (device_class) {
        // Vérifier si on a une entité spécifique pour cette area
        if (domain === 'sensor') {
          if (device_class === 'temperature' && this.#isVisibleEntity(area.temperature_entity_id)) {
            return [this.#entities[area.temperature_entity_id!]].filter(Boolean) as StrategyEntity[];
          } else if (device_class === 'humidity' && this.#isVisibleEntity(area.humidity_entity_id)) {
            return [this.#entities[area.humidity_entity_id!]].filter(Boolean) as StrategyEntity[];
          }
        }

        // Fallback vers la logique normale
        const domainTag = createDomainTag(domain, device_class);
        return area.domains?.[domainTag]?.map(entity_id => this.#entities[entity_id]).filter(Boolean) as StrategyEntity[] ?? [];
      }
      // device_class === undefined: ALL entities (with and without device_class)
      else {
        const domainTags = Object.keys(area.domains || {}).filter(tag => tag.startsWith(`${domain}:`) || tag === domain);
        return domainTags.flatMap(tag => area.domains?.[tag]?.map(entity_id => this.#entities[entity_id]).filter(Boolean) as StrategyEntity[] ?? []);
      }
    } else {
      // If domain is not specified, return all entities in the area
      return area.entities.map(entity_id => this.#entities[entity_id]).filter(Boolean) as StrategyEntity[];
    }
  }

  /**
   * Get state entities, filtered by area and domain.
   *
   * The result excludes hidden and disabled entities.
   *
   * @param {StrategyArea} area Area entity.
   * @param {string} domain Domain of the entity-id.
   *
   * @return {HassEntity[]} Array of state entities.
   */
  static getStateEntities(area: StrategyArea, domain: string): HassEntity[] {
    if (!this.isInitialized()) {
      console.warn("Helper class should be initialized before calling this method!");
    }

    // Get states whose entity-id starts with the given string.
    const stateEntities = this.#areas[area.slug]?.domains?.[domain]?.map(entity_id => this.#hassStates[entity_id]).filter(Boolean) as HassEntity[];

    return stateEntities ?? [];
  }

  /**
   * Sanitize a classname.
   *
   * The name is sanitized by capitalizing the first character of the name or after an underscore.
   * Underscores are removed.
   *
   * @param {string} className Name of the class to sanitize.
   * @returns {string} The sanitized classname.
   */
  static sanitizeClassName(className: string): string {
    className = className.charAt(0).toUpperCase() + className.slice(1);

    return className.replace(/([-_][a-z])/g, (group) => group
      .toUpperCase()
      .replace("-", "")
      .replace("_", ""),
    );
  }

  /**
   * Get the ids of the views which aren't set to hidden in the strategy options.
   *
   * @return {string[]} An array of view ids.
   */
  static getExposedViewIds(): string[] {
    if (!this.isInitialized()) {
      console.warn("Helper class should be initialized before calling this method!");
    }

    return this.#getObjectKeysByPropertyValue(this.#strategyOptions.views, "hidden", false);
  }

  /**
   * Get the ids of the domain ids which aren't set to hidden in the strategy options.
   *
   * @return {string[]} An array of domain ids.
   */
  static getExposedDomainIds(): string[] {
    if (!this.isInitialized()) {
      console.warn("Helper class should be initialized before calling this method!");
    }

    return this.#getObjectKeysByPropertyValue(this.#strategyOptions.domains, "hidden", false);
  }

  /**
   * Get the keys of nested objects by its property value.
   *
   * @param {Object<string, any>} object An object of objects.
   * @param {string|number} property The name of the property to evaluate.
   * @param {*} value The value which the property should match.
   *
   * @return {string[]} An array with keys.
   */
  static #getObjectKeysByPropertyValue(
    object: Record<string, any>,
    property: string, value: any
  ): string[] {
    const keys: string[] = [];

    for (const key of Object.keys(object)) {
      if (object[key][property] === value) {
        keys.push(key);
      }
    }

    return keys;
  }

  /**
   * Logs an error message to the console.
   *
   * @param {string} userMessage - The error message to display.
   * @param {unknown} [e] - (Optional) The error object or additional information.
   *
   * @return {void}
   */
  static logError(userMessage: string, e?: unknown): void {
    if (Helper.debug) {
      console.error(userMessage, e);

      return;
    }

    console.error(userMessage);
  }

  /**
   * Logs a debug message to the console if debug mode is enabled.
   *
   * @param {string} message - The debug message to display.
   * @param {unknown[]} [args] - (Optional) Additional arguments to log.
   *
   * @return {void}
   */
  static logDebug(message: string, ...args: unknown[]): void {
    if (Helper.debug) {
      // eslint-disable-next-line no-console
      console.debug(`[Linus Dashboard] ${message}`, ...args);
    }
  }

  /**
   * Get entity state.
   *
   * @return {HassEntity}
   */
  static getEntityState(entity_id: string): HassEntity {
    return this.#hassStates[entity_id]!;
  }

  /**
   * Whether a light entity currently reports a color mode beyond plain
   * on/off (brightness, color, color temp, ...). A light-brightness tile
   * feature on a light group whose supported_color_modes is only ["onoff"]
   * renders empty — nothing to bind the slider to — so callers building a
   * feature list should check this first and fall back to no feature at
   * all (the tile's own tap-to-toggle still works either way) rather than
   * unconditionally assuming every light supports dimming.
   *
   * @param entity_id - The light entity to check.
   * @return {boolean}
   */
  static lightSupportsBrightness(entity_id: string): boolean {
    const modes: string[] | undefined = this.getEntityState(entity_id)?.attributes?.supported_color_modes;
    // No color-mode data yet (e.g. the group is still "unavailable" right after a HA
    // restart, before the strategy has ever seen it report real attributes) — assume
    // dimmable rather than permanently baking "no slider" into the generated dashboard;
    // the caller's conditional wrapper already hides the tile while unavailable.
    if (!modes || modes.length === 0) {
      return true;
    }
    return modes.some(mode => mode !== "onoff");
  }


  /**
   * Get translation.
   *
   * @return {string}
   */
  static localize(translationKey: string): string {
    return this.#hassLocalize(translationKey) ?? TRANSLATION_NOT_FOUND;
  }

  /**
   * Get state strings (Jinja2 templates) for entities.
   *
   * @param {object} options The options object containing the parameters.
   * @param {string} options.domain The domain of the entities.
   * @param {string} [options.device_class] The device class of the entities.
   * @param {string | string[]} [options.area_slug] The area slug(s) to filter entities by.
   * @param {string} [options.floor_id] The floor ID to filter entities by (gets all areas on that floor).
   * @param {boolean} [options.aggregate] Leave out diagnostic/config sensors and binary_sensors (battery excepted), as aggregates must.
   *
   * @return {string[]} An array of Jinja2 state template strings.
   * @static
   */
  static getStates({ domain, device_class, area_slug, floor_id, aggregate }: { domain: string, device_class?: string, area_slug?: string | string[], floor_id?: string, aggregate?: boolean }): string[] {
    // Handle floor_id resolution
    if (floor_id) {
      const areaSlugs = this.#resolveFloorToAreas(floor_id, 'getStates');
      if (areaSlugs === null) return [];

      const stateStrings = this.getStates({
        domain,
        device_class,
        area_slug: areaSlugs,
        aggregate
      });

      if (this.debug) {
        console.warn(`[Helper.getStates] Found ${stateStrings.length} state strings for floor "${floor_id}"`);
      }
      return stateStrings;
    }

    // Delegate to core logic with Jinja template transformer
    return this.#getEntitiesCore({
      domain,
      device_class,
      area_slug,
      aggregate,
      transformer: (id) => `states['${id}']`  // Jinja wrapper
    });
  }

  /**
   * Get the entity IDs from the entity registry, filtered by domain, device class, area slug, or floor ID.
   *
   * @param {object} options The options object containing the parameters.
   * @param {string} options.domain The domain of the entities.
   * @param {string} [options.device_class] The device class of the entities.
   * @param {string | string[]} [options.area_slug] The area slug(s) to filter entities by.
   * @param {string} [options.floor_id] The floor ID to filter entities by (gets all areas on that floor).
   * @param {boolean} [options.aggregate] Leave out diagnostic/config sensors and binary_sensors (battery excepted), as aggregates must.
   *
   * @return {string[]} An array of entity IDs.
   * @static
   */
  static getEntityIds({
    domain,
    device_class,
    area_slug = "global",
    floor_id,
    aggregate
  }: {
    domain: string;
    device_class?: string | null;
    area_slug?: string | string[];
    floor_id?: string;
    aggregate?: boolean;
  }): string[] {

    // Handle floor_id resolution
    if (floor_id) {
      const areaSlugs = this.#resolveFloorToAreas(floor_id, 'getEntityIds');
      if (areaSlugs === null) return [];

      const entities = this.getEntityIds({
        domain,
        device_class,
        area_slug: areaSlugs,
        aggregate
      });

      return entities;
    }

    // Delegate to core logic with identity transformer
    return this.#getEntitiesCore({
      domain,
      device_class,
      area_slug,
      aggregate,
      transformer: (id) => id  // Identity function
    });
  }

  /**
   * Core logic for retrieving entities with optional transformation.
   * This method is used by getEntityIds(), getStates(), and potentially other methods.
   * 
   * @param {object} options - Query options
   * @param {string} options.domain - Domain to filter by
   * @param {string} [options.device_class] - Device class to filter by
   * @param {string | string[]} [options.area_slug] - Area slug(s) to filter by
   * @param {boolean} [options.aggregate] - Leave out entities that must not be aggregated (see isAggregatableEntity)
   * @param {function} options.transformer - Function to transform each entity_id
   * @returns {T[]} Array of transformed results
   * @private
   * @static
   * @template T
   */
  static #getEntitiesCore<T>({
    domain,
    device_class,
    area_slug = "global",
    aggregate,
    transformer
  }: {
    domain: string;
    device_class?: string | null;
    area_slug?: string | string[];
    aggregate?: boolean;
    transformer: (entityId: string) => T;
  }): T[] {
    if (aggregate) {
      return this.#getEntitiesCore<string>({ domain, device_class, area_slug, transformer: (id) => id })
        .filter((id) => this.#entities[id] === undefined || isAggregatableEntity(this.#entities[id]!))
        .map(transformer);
    }

    const results: T[] = [];

    if (!this.isInitialized()) {
      console.warn("Helper class should be initialized before calling this method!");
    }

    // Si le domaine est "all", on traite tous les domaines directement pour optimiser les performances
    if (domain === "all") {
      const areaSlugs = Array.isArray(area_slug) ? area_slug : [area_slug];

      for (const slug of areaSlugs) {
        if (slug) {
          // Pour chaque area, récupérer toutes les entités de tous les domaines
          if (slug === "global") {
            // Mode global : récupérer toutes les entités sauf undisclosed
            for (const cardDomain of ALL_HOME_ASSISTANT_DOMAINS) {
              if (device_class) {
                const entities = getGlobalEntitiesExceptUndisclosed(cardDomain, device_class);
                if (entities) results.push(...entities.map(transformer));
              } else {
                // Récupérer toutes les device classes pour ce domaine
                const domainTags = Object.keys(this.#domains).filter(tag => tag.startsWith(`${cardDomain}:`));
                if (domainTags.length > 0) {
                  for (const domainTag of domainTags) {
                    const entities = getGlobalEntitiesExceptUndisclosed(cardDomain, domainTag.split(":")[1]);
                    if (entities) results.push(...entities.map(transformer));
                  }
                } else {
                  const entities = getGlobalEntitiesExceptUndisclosed(cardDomain);
                  if (entities) results.push(...entities.map(transformer));
                }
              }
            }
          } else {
            // Mode area spécifique : récupérer toutes les entités de l'area pour tous les domaines
            const area = this.#areas[slug];
            if (area?.domains) {
              for (const domainKey of Object.keys(area.domains)) {
                // Filtrer par device_class si spécifié
                if (!device_class || domainKey === device_class || domainKey.endsWith(`:${device_class}`)) {
                  const entities = area.domains[domainKey];
                  if (entities) results.push(...entities.map(transformer));
                }
              }
            }
          }
        } else {
          // Mode toutes les areas : récupérer toutes les entités de toutes les areas pour tous les domaines
          for (const area of Object.values(this.#areas)) {
            if (area.area_id === UNDISCLOSED) continue;

            if (area.domains) {
              for (const domainKey of Object.keys(area.domains)) {
                // Filtrer par device_class si spécifié
                if (!device_class || domainKey === device_class || domainKey.endsWith(`:${device_class}`)) {
                  const entities = area.domains[domainKey];
                  if (entities) results.push(...entities.map(transformer));
                }
              }
            }
          }
        }
      }
      return results;
    }

    const areaSlugs = Array.isArray(area_slug) ? area_slug : [area_slug];

    for (const slug of areaSlugs) {
      if (slug) {
        // Handle device_class === null: ONLY entities WITHOUT device_class
        if (device_class === null) {
          const entities = slug === "global"
            ? getGlobalEntitiesExceptUndisclosed(domain, null)  // Pass null explicitly
            : this.#areas[slug]?.domains?.[domain];
          if (entities) results.push(...entities.map(transformer));
        }
        // Handle device_class with a specific value
        else if (device_class) {
          // For binary_sensor, sensor, and cover, do NOT use Magic Areas aggregate entities
          const useMagicArea = domain !== "binary_sensor" && domain !== "sensor" && domain !== "cover";
          const magic_entity = useMagicArea ? getMAEntity(slug, domain, device_class) : null;

          let entities: string[] | undefined;

          if (magic_entity) {
            entities = [magic_entity.entity_id];
          } else if (slug === "global") {
            // Mode global : récupérer toutes les entités sauf undisclosed
            entities = getGlobalEntitiesExceptUndisclosed(domain, device_class);
          } else {
            // Vérifier si on a une entité spécifique pour cette area
            const area = this.#areas[slug];
            if (area && domain === 'sensor') {
              if (device_class === 'temperature' && this.#isVisibleEntity(area.temperature_entity_id)) {
                entities = [area.temperature_entity_id!];
              } else if (device_class === 'humidity' && this.#isVisibleEntity(area.humidity_entity_id)) {
                entities = [area.humidity_entity_id!];
              } else {
                // Fallback vers toutes les entités du device_class dans l'area
                entities = area.domains?.[createDomainTag(domain, device_class)];
              }
            } else {
              // Pour les autres domaines, utiliser la logique normale
              entities = this.#areas[slug]?.domains?.[createDomainTag(domain, device_class)];
            }
          }

          if (entities) results.push(...entities.map(transformer));
        }
        // Handle device_class === undefined: ALL entities (with and without device_class)
        else {
          // If device_class is undefined, get all device_classes for the domain
          const domainTags = Object.keys(this.#domains).filter(tag => tag.startsWith(`${domain}:`));

          // First, retrieve entities WITHOUT device_class
          const entitiesWithoutDeviceClass = slug === "global"
            ? getGlobalEntitiesExceptUndisclosed(domain)
            : this.#areas[slug]?.domains?.[domain];
          if (entitiesWithoutDeviceClass) results.push(...entitiesWithoutDeviceClass.map(transformer));

          // Then, retrieve entities WITH device_class
          if (domainTags.length > 0) {
            for (const domainTag of domainTags) {
              const magic_entity = getMAEntity(slug, domain, domainTag.split(":")[1]);
              const entities = magic_entity
                ? [magic_entity.entity_id]
                : slug === "global"
                  ? getGlobalEntitiesExceptUndisclosed(domain, domainTag.split(":")[1])
                  : this.#areas[slug]?.domains?.[domainTag];
              if (entities) results.push(...entities.map(transformer));
            }
          }
        }
      } else {
        for (const area of Object.values(this.#areas)) {
          if (area.area_id === UNDISCLOSED) continue;

          // Handle device_class === null: ONLY entities WITHOUT device_class
          if (device_class === null) {
            const entities = this.#areas[area.slug]?.domains?.[domain];
            if (entities) results.push(...entities.map(transformer));
          }
          // Handle device_class with a specific value
          else if (device_class) {
            const entities = this.#areas[area.slug]?.domains?.[createDomainTag(domain, device_class)];
            if (entities) results.push(...entities.map(transformer));
          }
          // Handle device_class === undefined: ALL entities (with and without device_class)
          else {
            // If device_class is undefined, get all device_classes for the domain
            const domainTags = Object.keys(this.#domains).filter(tag => tag.startsWith(`${domain}:`));

            // First, retrieve entities WITHOUT device_class
            const entitiesWithoutDeviceClass = this.#areas[area.slug]?.domains?.[domain];
            if (entitiesWithoutDeviceClass) results.push(...entitiesWithoutDeviceClass.map(transformer));

            // Then, retrieve entities WITH device_class
            for (const domainTag of domainTags) {
              const entities = this.#areas[area.slug]?.domains?.[domainTag];
              if (entities) results.push(...entities.map(transformer));
            }
          }
        }
      }
    }

    return results;
  }

  /**
   * Get state strings (Jinja2 templates) for entities.
   * Converts an array of entity IDs into Jinja2 state references.
   *
   * @param {string[]} entityIds - Array of entity IDs
   * @returns {string[]} Array of Jinja2 state strings like "states['entity_id']"
   */
  static getStateStrings(entityIds: string[]): string[] {
    return entityIds.map((entity_id) => `states['${entity_id}']`);
  }

  static getLastChangedTemplate({ domain, device_class, area_slug }: { domain: string, device_class?: string, area_slug?: string | string[] }): string {

    const states = this.getStateStrings(this.getEntityIds({
      domain,
      ...(device_class && { device_class }),
      ...(area_slug && { area_slug })
    }));

    // NOTE: relative_time() returns English text only (Home Assistant limitation)
    // See: https://github.com/home-assistant/core/issues/97358
    // Removed now().strftime() trick — it forced ALL template cards to re-evaluate every minute.
    // The template still updates on state changes (which update last_changed).
    return `{% set entities = [${states}] | reject('none') | list %}{% set valid = entities | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | list %}{% if valid %}{{ relative_time(valid | map(attribute='last_changed') | max) }}{% endif %}`;
  }

  static getLastChangedEntityIdTemplate({ domain, device_class, area_slug }: { domain: string, device_class?: string, area_slug?: string | string[] }): string {

    const states = this.getStateStrings(this.getEntityIds({
      domain,
      ...(device_class && { device_class }),
      ...(area_slug && { area_slug })
    }));

    return `{% set entities = [${states}] | reject('none') | list %}{{ entities | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | sort(attribute='last_changed', reverse=True) | first }}`;
  }
  static getFromDomainState({ domain, device_class, operator = 'eq', value, ifReturn, elseReturn, area_slug, allowUnavailable }: { domain: string, device_class?: string, operator?: string, value?: string | string[], ifReturn?: string, elseReturn?: string, area_slug?: string | string[], allowUnavailable?: boolean }): string {

    if (!this.isInitialized()) {
      console.warn("Helper class should be initialized before calling this method!");
    }

    const states = this.getStateStrings(this.getEntityIds({
      domain,
      ...(device_class && { device_class }),
      ...(area_slug && { area_slug })
    }));

    const domainColors = colorMapping[domain] || {};
    let defaultColor = "grey";

    if (device_class && domainColors[device_class] && typeof domainColors[device_class] === "object") {
      const thresholds = domainColors[device_class] as Record<number, string>;
      const thresholdKeys = Object.keys(thresholds).map(Number).sort((a, b) => b - a);
      const matchingThreshold = thresholdKeys.find(threshold => Number(value) >= threshold);
      defaultColor = matchingThreshold !== undefined ? (thresholds[matchingThreshold] ?? "grey") : "grey";
    } else {
      const colorValue = domainColors[device_class as string];
      defaultColor = typeof colorValue === "string" ? colorValue : (typeof domainColors.default === "string" ? domainColors.default : "grey");
    }

    ifReturn = ifReturn ?? defaultColor;

    const formattedValue = Array.isArray(value) ? JSON.stringify(value).replaceAll('"', "'") : `'${value ?? 'on'}'`;

    return `{% set entities = [${states}] | reject('none') | list %}{{ '${ifReturn}' if entities ${allowUnavailable ? "" : "| selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable')"}| selectattr('state','${operator}', ${formattedValue}) | list | count > 0 else '${elseReturn ?? 'grey'}' }}`;
  }

  /**
   * Get an icon based on domain, device_class, and optionally state.
   *
   * @param {string} domain - The domain of the entity (e.g., "sensor", "binary_sensor").
   * @param {string | undefined} device_class - The device class of the entity (e.g., "temperature", "motion").
   * @param {string | undefined} state - The state of the entity (e.g., "on", "off").
   * @returns {string} - The icon string (e.g., "mdi:thermometer").
   */
  static getIcon(domain: string, device_class: string | null = '_', entity_ids?: string[]): string {
    // If device_class not provided or is default '_', try to auto-detect from first entity
    // BUT do NOT auto-detect if device_class is explicitly null (means "no device_class")
    if ((!device_class || device_class === '_') && device_class !== null && entity_ids?.length) {
      const firstEntity = this.#hassStates[entity_ids[0]];
      if (firstEntity?.attributes?.device_class) {
        device_class = firstEntity.attributes.device_class;
      }
    }

    const domainIcons = Helper.icons[domain as keyof IconResources];
    if (!domainIcons) {
      // Fallback to STANDARD_DOMAIN_ICONS if Helper.icons doesn't have this domain
      return STANDARD_DOMAIN_ICONS[domain] || "mdi:help-circle";
    }

    const states = entity_ids?.length ? Helper.getStateStrings(entity_ids) : [];

    if (domain === "sensor" && device_class === "battery") {
      // Handle battery level icons
      if (states.length) {
        return `{% set entities = [${states}] | reject('none') | list %}{% set valid_states = entities | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | map(attribute='state') | map('float') | list %}{% if valid_states | length > 0 %}{% set battery_level = valid_states | max %}{% if battery_level >= 95 %}mdi:battery{% elif battery_level >= 85 %}mdi:battery-90{% elif battery_level >= 75 %}mdi:battery-80{% elif battery_level >= 65 %}mdi:battery-70{% elif battery_level >= 55 %}mdi:battery-60{% elif battery_level >= 45 %}mdi:battery-50{% elif battery_level >= 35 %}mdi:battery-40{% elif battery_level >= 25 %}mdi:battery-30{% elif battery_level >= 15 %}mdi:battery-20{% elif battery_level >= 5 %}mdi:battery-10{% else %}mdi:battery-outline{% endif %}{% else %}mdi:battery-outline{% endif %}`;
      }
      return "mdi:battery-outline"; // Default battery icon if no states are available
    }

    if (domain === "sensor" && device_class === "temperature") {
      // Handle temperature icons
      if (states.length) {
        return `{% set entities = [${states}] | reject('none') | list %}{% set valid_states = entities | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | map(attribute='state') | map('float') | list %}{% set temperature = valid_states | max if valid_states | length > 0 else 0 %}{% if temperature >= 30 %}mdi:thermometer-high{% elif temperature >= 20 %}mdi:thermometer{% elif temperature >= 10 %}mdi:thermometer-low{% else %}mdi:snowflake{% endif %}`;
      }
      return "mdi:thermometer"; // Default temperature icon if no states are available
    }

    // If device_class is not specified, use domain default icon with states
    if (!device_class || device_class === '_') {
      // Access the default resource entry (_) which holds domain-level icons
      const defaultResource = domainIcons._ || domainIcons;

      if (states.length) {
        const statePrefix = `{% set entities = [${states}] | reject('none') | list %}{% set state = entities | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | map(attribute='state') | list %}`;
        const iconConfig = Helper.#DOMAIN_ICONS[domain];
        const activeStates = DOMAIN_ACTIVE_STATES[domain];

        if (iconConfig && activeStates) {
          // Path B — known domain: show on-icon if at least one entity is in an active state.
          // This is always preferred over Path A for known domains because the HA icon registry
          // only maps inactive states (e.g. 'off', 'closed'), which would incorrectly fire even
          // when other entities are still active.
          const stateChecks = activeStates.map(s => `'${s}'`).join(', ');
          return `${statePrefix}{% if state | select('in', [${stateChecks}]) | list | count > 0 %}${iconConfig.on}{% else %}${iconConfig.off}{% endif %}`;
        }

        if (defaultResource.state) {
          // Path A — unknown domain: fall back to HA icon registry state map.
          let template = statePrefix;
          for (const [stateKey, icon] of Object.entries(defaultResource.state)) {
            template += `{% if state | select('eq', '${stateKey}') | list | count > 0 %}${icon}{% else %}`;
          }
          template += `${defaultResource.default || STANDARD_DOMAIN_ICONS[domain] || "mdi:help-circle"}` + "{% endif %}".repeat(Object.keys(defaultResource.state).length);
          return template;
        }
      }

      return typeof defaultResource.default === "string" ? defaultResource.default : (STANDARD_DOMAIN_ICONS[domain] || "mdi:help-circle");
    }

    if (device_class && domainIcons[device_class as keyof IconResources[keyof IconResources]]) {
      const deviceClassIcons = domainIcons[device_class as keyof IconResources[keyof IconResources]];

      if (device_class !== '_' && deviceClassIcons?.state) {
        let stateIconTemplate = states.length
          ? `{% set entities = [${states}] | reject('none') | list %}{% set state = entities | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | map(attribute='state') | list %}`
          : '{% set state = [] %}';
        for (const [stateKey, icon] of Object.entries(deviceClassIcons.state)) {
          stateIconTemplate += `{% if state | select('eq', '${stateKey}') | list | count > 0 %}${icon}{% else %}`;
        }
        stateIconTemplate += `${deviceClassIcons.default || "mdi:help-circle"}` + "{% endif %}".repeat(Object.keys(deviceClassIcons.state).length);
        return stateIconTemplate;
      }
      return deviceClassIcons?.default || "mdi:help-circle";
    }

    // Final fallback: use domain default resource
    const fallbackResource = domainIcons._ || domainIcons;

    if (fallbackResource.state && states.length) {
      let stateIconTemplate = `{% set entities = [${states}] | reject('none') | list %}{% set state = entities | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | map(attribute='state') | list %}`

      for (const [stateKey, icon] of Object.entries(fallbackResource.state)) {
        stateIconTemplate += `{% if state | select('eq', '${stateKey}') | list | count > 0 %}${icon}{% else %}`;
      }
      stateIconTemplate += `${fallbackResource.default || STANDARD_DOMAIN_ICONS[domain] || "mdi:help-circle"}` + "{% endif %}".repeat(Object.keys(fallbackResource.state).length);

      return stateIconTemplate;
    }

    return typeof fallbackResource.default === "string" ? fallbackResource.default : (STANDARD_DOMAIN_ICONS[domain] || "mdi:help-circle"); // Default icon for domain
  }

  /**
   * Get the color of an icon based on domain, device_class, and optionally state.
   *
   * @param {string} domain - The domain of the entity (e.g., "sensor", "binary_sensor").
   * @param {string | undefined} device_class - The device class of the entity (e.g., "temperature", "motion").
   * @param {string[]} entity_ids - The list of entity IDs to evaluate.
   * @returns {string} - The color string (e.g., "red", "blue").
   */
  static getIconColor(domain: string, device_class: string | null = '_', entity_ids: string[] = []): string {
    const states = entity_ids.length ? Helper.getStateStrings(entity_ids) : [];
    const domainColors = colorMapping[domain] || colorMapping.default;
    let defaultColor = "grey";

    // Convert null device_class to '_' for lookup in color mapping
    const effectiveDeviceClass = device_class ?? '_';

    if (effectiveDeviceClass && domainColors?.[effectiveDeviceClass] && typeof domainColors[effectiveDeviceClass] === "object") {
      const deviceClassColors = domainColors[effectiveDeviceClass] as Record<string | number, string | Record<string, string>>;
      if (domain === "sensor" && typeof deviceClassColors === "object") {
        // Handle threshold-based color mapping for sensors
        const thresholds = deviceClassColors.state as Record<number, string>;
        const thresholdKeys = Object.keys(thresholds).map(Number).sort((a, b) => b - a); // Sort descending for maximum value
        // Same rule as the chip's value: members sharing the reference unit
        // only, combined the way the backend aggregate is (sum / min / mean).
        const getState = (entity_id: string) => Helper.getEntityState(entity_id);
        const unit = referenceUnit(entity_ids, getState);
        const unitFilter = unit === null
          ? ''
          : ` | selectattr('attributes.unit_of_measurement', 'eq', ${jinjaString(unit)})`;
        const aggregation = {
          sum: 'sum',
          min: 'min',
          average: 'sum / valid_states | length',
        }[fallbackMode(entity_ids, effectiveDeviceClass, getState)];
        defaultColor = states.length
          ? `{% set entities = [${states}] | reject('none') | list %}{% set valid_states = entities${unitFilter} | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | map(attribute='state') | map('float') | list %}{% set aggregated_state = valid_states | ${aggregation} if valid_states | length > 0 else 0 %}`
          : `{% set aggregated_state = 0 %}`;
        for (const threshold of thresholdKeys) {
          defaultColor += `{% if aggregated_state >= ${threshold} %}${thresholds[threshold]}{% else %}`;
        }
        defaultColor += "grey" + "{% endif %}".repeat(thresholdKeys.length);
        return defaultColor;
      } else if (deviceClassColors.state) {
        // Handle state-based color mapping for non-sensors
        let stateColorTemplate = states.length
          ? `{% set entities = [${states}] | reject('none') | list %}{% set state = entities | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | map(attribute='state') | list %}`
          : '';
        for (const [stateKey, color] of Object.entries(deviceClassColors.state)) {
          stateColorTemplate += `{% if state | select('eq', '${stateKey}') | list | count > 0 %}${color}{% else %}`;
        }
        stateColorTemplate += "grey" + "{% endif %}".repeat(Object.keys(deviceClassColors.state).length);
        return stateColorTemplate;
      }
    } else {
      // Handle state-based color mapping even without device_class
      if (domainColors?.state) {
        let stateColorTemplate = states.length
          ? `{% set entities = [${states}] | reject('none') | list %}{% set state = entities | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | map(attribute='state') | list %}`
          : '';
        for (const [stateKey, color] of Object.entries(domainColors.state)) {
          stateColorTemplate += `{% if state | select('eq', '${stateKey}') | list | count > 0 %}${color}{% else %}`;
        }
        stateColorTemplate += "grey" + "{% endif %}".repeat(Object.keys(domainColors.state).length);
        return stateColorTemplate;
      }

      if (domainColors?.default && typeof domainColors.default === "string") {
        defaultColor = domainColors.default;
      }
    }

    return states.length
      ? `{% set entities = [${states}] | reject('none') | list %}{% set valid_states = entities | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | map(attribute='state') | list %}{% if valid_states | count > 0 %}${defaultColor}{% else %}grey{% endif %}`
      : defaultColor;
  }

  /**
   * Get the content for an entity based on domain, device_class, and optionally state.
   *
   * @param {string} domain - The domain of the entity (e.g., "sensor", "binary_sensor").
   * @param {string | undefined} device_class - The device class of the entity (e.g., "temperature", "motion").
   * @param {string} entity_id - The entity ID.
   * @returns {string} - The content string.
   */
  static getContent(domain: string, device_class?: string | null, entity_ids: string[] = [], as_icon = false): string {
    // Numeric sensors: the value is aggregated over the members sharing one
    // unit (never across V/mV, W/kW, °C/°F...); only the count badge below
    // (as_icon) still goes through the per-domain templates.
    if (domain === "sensor" && !as_icon) {
      return numericFallbackTemplate(entity_ids, device_class, (entity_id) => Helper.getEntityState(entity_id));
    }

    const stateStrings = Helper.getStateStrings(entity_ids);

    const deviceClassFilter = device_class
      ? ` | selectattr('attributes.device_class', 'eq', '${device_class}')`
      : "";

    /** "How many of these entities are active" — one shape for every domain. */
    const activeCountTemplate = (activeStates: string[]) => ({
      filter: `active_entities = entities${deviceClassFilter} | selectattr('state', 'in', [${activeStates.map(s => `'${s}'`).join(', ')}]) | list`,
      default: `{{ active_entities | length }}`,
      icon: "mdi:numeric-{count}",
      icon_max: "mdi:numeric-9-plus"
    });

    // Define templates for each domain/device_class combination
    const templates: Record<string, { filter: string, default: string, icon?: string, icon_max?: string }> = {
      "sensor:battery": {
        filter: `valid_states = entities | selectattr('attributes.device_class', 'eq', 'battery') | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | map(attribute='state') | map('float') | list`,
        default: '', // unused: the value comes from numericFallbackTemplate (see top of getContent)
        icon: "mdi:battery",
        icon_max: "mdi:battery-90"
      },
      "sensor:temperature": {
        filter: `valid_states = entities | selectattr('attributes.device_class', 'eq', 'temperature') | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | map(attribute='state') | map('float') | list`,
        default: '', // unused: see sensor:battery
        icon: "mdi:thermometer",
        icon_max: "mdi:thermometer-high"
      },
      sensor: {
        filter: `valid_states = entities${device_class ? " | selectattr('attributes.device_class', 'eq', '" + device_class + "')" : ""} | selectattr('state', 'ne', 'unknown') | selectattr('state', 'ne', 'unavailable') | map(attribute='state') | map('float') | list`,
        default: '', // unused: see sensor:battery
        icon: "mdi:numeric-{count}",
        icon_max: "mdi:numeric-9-plus"
      },
      // Unknown domain: no entry in DOMAIN_ACTIVE_STATES to read, so keep the
      // historical grab-bag of "looks active in some domain" states.
      default: activeCountTemplate(['on', 'open', 'playing', 'heat', 'cool', 'auto'])
    };

    // One "count the active entities" template per known domain, all built
    // from the same DOMAIN_ACTIVE_STATES table the chip and the popup use.
    // These used to be hand-written per domain and had drifted from it
    // (climate ignored heat_cool/dry/fan_only, media_player ignored paused),
    // so a chip and the popup opened from it disagreed on the same entities.
    for (const knownDomain of Object.keys(DOMAIN_ACTIVE_STATES)) {
      templates[knownDomain] = activeCountTemplate(DOMAIN_ACTIVE_STATES[knownDomain]!);
    }

    // Prefer device_class-specific template if available
    const templateKey = createDomainTag(domain, device_class);
    const template = templates[templateKey] ?? templates[domain] ?? templates.default!;

    if (!template) {
      throw new Error(`No template found for ${templateKey}`);
    }

    // Compose the filter variable name (e.g., valid_states, active_lights, etc.)
    // @ts-ignore - template.filter is guaranteed to exist after null check above
    const filterVar = template.filter.split('=')[0].trim();

    // If as_icon is true, return an mdi icon with the count, and if count > 9, use the "9-plus" icon
    // Returns nothing when count is 0 (no badge displayed)
    if (as_icon) {
      return `
        {% set entities = [${stateStrings}] | reject('none') | list %}
        {% set ${template.filter} %}
        {% set count = ${filterVar} | length %}
        {% if count > 9 %}
          ${template.icon_max}
        {% elif count > 0 %}
          ${template.icon?.replace('{count}', '{{ count }}')}
        {% endif %}
      `;
    }

    // Default: return the count only if > 0, otherwise empty
    return `
      {% set entities = [${stateStrings}] | reject('none') | list %}
      {% set ${template.filter} %}
      {% if ${filterVar} | length > 0 %}
      ${template.default}
      {% else %}
      {% endif %}
    `;
  }

  /**
   * Check if a floor is excluded based on configuration.
   * Uses pre-built Set for O(1) lookup.
   * 
   * @param floor_id - The floor ID to check
   * @returns true if the floor should be excluded, false otherwise
   */
  static isFloorExcluded(floor_id: string | undefined): boolean {
    if (!floor_id) return false;
    return this.#excludedFloorIds.has(floor_id);
  }

  /**
   * Check if an area is excluded based on configuration.
   * Uses pre-built Set for O(1) lookup.
   * 
   * @param area_id - The area ID to check
   * @returns true if the area should be excluded, false otherwise
   */
  static isAreaExcluded(area_id: string | undefined): boolean {
    if (!area_id) return false;
    return this.#excludedAreaIds.has(area_id);
  }

  /**
   * Check if an entity is excluded based on configuration.
   * Uses pre-built Set for O(1) lookup.
   * 
   * @param entity_id - The entity ID to check
   * @returns true if the entity should be excluded, false otherwise
   */
  static isEntityExcluded(entity_id: string | undefined): boolean {
    if (!entity_id) return false;
    return this.#excludedEntityIds.has(entity_id);
  }

  /**
   * Check if a device is excluded based on configuration.
   * Uses pre-built Set for O(1) lookup.
   * 
   * @param device_id - The device ID to check
   * @returns true if the device should be excluded, false otherwise
   */
  static isDeviceExcluded(device_id: string | undefined): boolean {
    if (!device_id) return false;
    return this.#excludedDeviceIds.has(device_id);
  }
}

export { Helper };

// Expose refresh function globally for browser_mod navigation and console access
declare global {
  interface Window {
    refreshLinusDashboard?: () => Promise<void>;
  }
}

// Make refresh callable from browser console or browser_mod
if (typeof window !== 'undefined') {
  window.refreshLinusDashboard = async (): Promise<void> => {
    try {
      // Get current hass instance from home-assistant element
      const homeAssistant = document.querySelector('home-assistant') as any;
      const hass = homeAssistant?.hass;

      if (!hass) {
        console.error('[Linus Dashboard] Cannot refresh: hass instance not found');
        return;
      }

      // Build info object needed for refresh
      // We pass the existing config or an empty one - it will be refetched anyway
      const info: generic.DashBoardInfo = {
        hass,
        config: {
          views: [],
          strategy: {}
        } as any,
      };

      // Refresh registries
      await Helper.refresh(info);

      // Reload dashboard to apply changes
      window.location.reload();

    } catch (error) {
      console.error('[Linus Dashboard] Refresh failed:', error);

      // Try to show error in Home Assistant logs
      const homeAssistant = document.querySelector('home-assistant') as any;
      const hass = homeAssistant?.hass;
      if (hass) {
        try {
          await hass.callService('system_log', 'write', {
            message: `[Linus Dashboard] Refresh failed: ${error}`,
            level: 'error',
          });
        } catch (_) {
          // Ignore if logging fails
        }
      }
    }
  };
}
