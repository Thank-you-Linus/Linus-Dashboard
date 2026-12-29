import { Helper } from "./Helper";
import { EntityRegistryEntry } from "./types/homeassistant/data/entity_registry";
import { DeviceRegistryEntry } from "./types/homeassistant/data/device_registry";
import { generic } from "./types/strategy/generic";
import { ActionConfig, LovelaceCardConfig } from "./types/homeassistant/data/lovelace";
import {
    DEVICE_CLASSES,
    AGGREGATE_DOMAINS,
    LIGHT_DOMAIN,
    GROUP_DOMAINS,
    UNDISCLOSED,
    AREA_CARDS_DOMAINS,
    TRANSLATION_NOT_FOUND,
    VIEW_TITLE_FALLBACKS,
} from "./variables";
import { LovelaceChipConfig } from "./types/lovelace-mushroom/utils/lovelace/chip/types";
import { chips } from "./types/strategy/chips";
import { ControllerCard } from "./cards/ControllerCard";
import { GroupedCard } from "./cards/GroupedCard";
import { LovelaceGridCardConfig } from "./types/homeassistant/lovelace/cards/types";
import { ResourceKeys } from "./types/homeassistant/data/frontend";
import { EntityCardConfig } from "./types/lovelace-mushroom/cards/entity-card-config";
import { createDomainTag, parseDomainTag } from "./utils/domainTagHelper";
import { ImageAreaCard } from "./cards/ImageAreaCard";
import { AggregateChip } from "./chips/AggregateChip";
import { AggregateCard } from "./cards/AggregateCard";
import { CardFactory } from "./factories/CardFactory";
import { memoize, memoizeWeak } from "./utils/memoization";
import { PerformanceProfiler } from "./utils/performanceProfiler";

const DEVICE_CLASS_DOMAINS = new Set(Object.keys(DEVICE_CLASSES));

import StrategyEntity = generic.StrategyEntity;
import StrategyArea = generic.StrategyArea;
import StrategyFloor = generic.StrategyFloor;

/**
 * Domains whose diagnostic/config entities are never aggregated as readings.
 * Mirror of CATEGORY_FILTERED_DOMAINS in custom_components/linus_dashboard/entity_group.py.
 */
const CATEGORY_FILTERED_DOMAINS = new Set(['sensor', 'binary_sensor']);

/**
 * Whether an entity may be counted in an aggregate (chip value, popup, room
 * template). Exact mirror of `is_aggregatable_entry` (backend): a `sensor` or
 * `binary_sensor` categorised `config` or `diagnostic` is not a measurement
 * (e.g. Linus Brain's diagnostic illuminance threshold) and is left out,
 * except device_class `battery`. Every other domain is unaffected.
 *
 * @param entity - Registry entity (entity_id and entity_category are read)
 * @param deviceClass - Overrides the device_class, read from the state by default
 */
export function isAggregatableEntity(
    entity: { entity_id: string; entity_category?: string | null },
    deviceClass?: string | null
): boolean {
    const domain = getEntityDomain(entity.entity_id);
    if (!domain || !CATEGORY_FILTERED_DOMAINS.has(domain)) return true;
    if (entity.entity_category !== 'config' && entity.entity_category !== 'diagnostic') return true;

    const effectiveClass = deviceClass ?? Helper.getEntityState(entity.entity_id)?.attributes?.device_class;
    return effectiveClass === 'battery';
}

/**
 * Groups the elements of an array based on a provided function
 * @param {T[]} array - The array to group
 * @param {(item: T) => K} fn - The function to determine the group key for each element
 * @returns {Record<K, T[]>} - An object where the keys are the group identifiers et the values sont arrays of grouped elements
 */
export const groupBy = memoize(function groupBy<T, K extends string | number | symbol>(array: T[], fn: (item: T) => K): Record<K, T[]> {
    return array.reduce((result, item) => {
        const key = fn(item);
        if (!result[key]) {
            result[key] = [];
        }
        result[key].push(item);
        return result;
    }, {} as Record<K, T[]>);
}, { name: 'groupBy', maxSize: 500 });

/**
 * Converts a string to a slug format.
 * @param {string | null} text - The text to slugify.
 * @param {string} [separator="_"] - The separator to use.
 * @returns {string} - The slugified text.
 */
export const slugify = memoize(function slugify(text: string | null, separator = "_"): string {
    if (text === "" || text === null) {
        return "";
    }
    const slug = text.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, separator)
        .replace(/-/g, "_");
    return slug === "" ? "unknown" : slug;
}, { name: 'slugify', maxSize: 200 });

/**
 * Get the slug for a magic area device.
 * @param {generic.MagicAreaRegistryEntry} device - The magic area device.
 * @returns {string} - The slug for the device.
 */
export const getMagicAreaSlug = memoize(function getMagicAreaSlug(device: generic.MagicAreaRegistryEntry): string {
    return slugify(device.name ?? "").replace('-', '_');
}, { name: 'getMagicAreaSlug', maxSize: 100 });

/**
 * Get a magic area entity.
 * @param {string} magic_device_id - The magic device ID.
 * @param {string} domain - The domain.
 * @param {string} [device_class] - The device class.
 * @returns {EntityRegistryEntry | undefined} - The magic area entity.
 */
export const getMAEntity = memoize(function getMAEntity(magic_device_id: string, domain: string, device_class?: string): EntityRegistryEntry | undefined {
    const magicAreaDevice = Helper.magicAreasDevices[magic_device_id];

    if (domain === LIGHT_DOMAIN) return magicAreaDevice?.entities?.[''] ?? magicAreaDevice?.entities?.['all_lights']
    if (GROUP_DOMAINS.includes(domain)) return magicAreaDevice?.entities?.[`${domain}_group${device_class ? `_${device_class}` : ''}` as 'cover_group']
    if (device_class && [...DEVICE_CLASSES.binary_sensor, ...DEVICE_CLASSES.sensor].includes(device_class)) return magicAreaDevice?.entities?.[`aggregate_${device_class}` as 'aggregate_motion']
    return magicAreaDevice?.entities?.[domain] ?? undefined
}, { name: 'getMAEntity', maxSize: 300 }) as (magic_device_id: string, domain: string, device_class?: string) => EntityRegistryEntry | undefined;

/**
 * Get the state content for an entity.
 * @param {string} entity_id - The entity ID.
 * @returns {string} - The state content.
 */
export function getStateContent(entity_id: string): string {
    return entity_id.startsWith('binary_sensor.') ? 'last-changed' : 'state'
}

/**
 * Create an action config for navigation.
 * @param {string} path - The navigation path.
 * @returns {ActionConfig} - The action config.
 */
export function navigateTo(path: string): ActionConfig {
    return {
        action: "navigate",
        navigation_path: `${path}`,
    }
}


/**
 * Get the domain of an entity.
 * @param {string} entityId - The entity ID.
 * @returns {string} - The domain.
 */
export const getEntityDomain = memoize(function getEntityDomain(entityId: string): string | undefined {
    return entityId.split(".")[0];
}, { name: 'getEntityDomain', maxSize: 500 });

/**
 * Group entities by domain.
 *
 * NOTE: This function is NOT memoized intentionally. It needs to read fresh entity states
 * with device_class attributes on every call. Memoization was causing stale cache issues
 * where entity states were not fully loaded during initialization, resulting in incorrect
 * domain tags (e.g., "binary_sensor" instead of "binary_sensor:occupancy").
 *
 * Performance impact: None (function is called once per area during initialization only)
 *
 * @param {string[]} entity_ids - The entity IDs.
 * @returns {Record<string, string[]>} - The grouped entities.
 */
export function groupEntitiesByDomain(entity_ids: string[]): Record<string, string[]> {
    const grouped = entity_ids.reduce((acc: Record<string, string[]>, entity_id) => {
        const domain = getEntityDomain(entity_id);
        if (!domain) return acc;

        let device_class
        if (DEVICE_CLASS_DOMAINS.has(domain)) {
            const entityState = Helper.getEntityState(entity_id);
            if (entityState?.attributes?.device_class) {
                device_class = entityState.attributes.device_class;
            }
        }
        const domainTag = createDomainTag(domain, device_class);
        if (!acc[domainTag]) {
            acc[domainTag] = [];
        }
        acc[domainTag].push(entity_id);
        return acc;
    }, {});

    // Trier chaque groupe pour placer les entités unavailable/unknown à la fin
    Object.keys(grouped).forEach(domainTag => {
        const entities = grouped[domainTag];
        if (entities) {
            entities.sort((a, b) => {
                const stateA = Helper.getEntityState(a)?.state;
                const stateB = Helper.getEntityState(b)?.state;

                const isUnavailableA = stateA === "unavailable" || stateA === "unknown";
                const isUnavailableB = stateB === "unavailable" || stateB === "unknown";

                if (isUnavailableA && !isUnavailableB) return 1;
                if (!isUnavailableA && isUnavailableB) return -1;

                return 0;
            });
        }
    });

    return grouped;
}

/**
 * Determine if an item should be created for a domain/device_class combination.
 * Centralizes all validation logic to eliminate duplication.
 *
 * @param params - Validation parameters
 * @returns True if the item should be created, false otherwise
 */
function shouldCreateItem(params: {
    domain: string;
    device_class?: string;
    magic_device_id: string;
    area_slugs: string[];
    domains: string[];
}): boolean {
    const { domain, device_class, magic_device_id, area_slugs, domains } = params;

    // Check excluded domains
    if (Helper.linus_dashboard_config?.excluded_domains?.includes(domain)) {
        return false;
    }

    // Check excluded device classes
    if (device_class && Helper.linus_dashboard_config?.excluded_device_classes?.includes(device_class)) {
        return false;
    }

    // Check domain existence using createDomainTag for consistency
    const domainToCheck = createDomainTag(domain, device_class);
    if (!domains.includes(domainToCheck)) {
        return false;
    }

    // Check global entities
    if (getGlobalEntitiesExceptUndisclosed(domain, device_class).length === 0) {
        return false;
    }

    // For area-specific items, check area entities
    if (magic_device_id !== "global" && area_slugs.length > 0) {
        const hasAreaEntities = area_slugs.some(slug => {
            const area = Helper.areas[slug];
            if (!area) return false;
            const entities = Helper.getAreaEntities(area, domain, device_class);
            return entities && entities.length > 0;
        });

        if (!hasAreaEntities) {
            return false;
        }
    }

    return true;
}

/**
 * Resolve Magic Areas entity for domain/device_class if available.
 *
 * @param magic_device_id - The magic device ID
/**
 * Create a single chip or card for a domain/device_class.
 * Handles dynamic import, fallback creation, and error handling.
 *
 * @param params - Creation parameters
 * @returns The created chip/card or null if creation failed
 */
async function createSingleItem(params: {
    domain: string;
    device_class?: string;
    area_slug?: string | string[];
    itemOptions?: any;
    isChip: boolean;
}): Promise<LovelaceChipConfig | LovelaceCardConfig | null> {
    const { domain, device_class, area_slug, itemOptions, isChip } = params;

    const className = Helper.sanitizeClassName(device_class ?? domain + (isChip ? "Chip" : "Card"));

    try {
        // Try to import specific chip/card class
        const itemModule = await import(`./${isChip ? "chips" : "cards"}/${className}`);
        const item = new itemModule[className](
            { ...itemOptions, device_class, area_slug }
        );
        return isChip ? item.getChip() : item.getCard();
    } catch {
        // Fallback to Aggregate chip/card
        if (isChip) {
            const chipOptions: any = { ...itemOptions };
            delete chipOptions.icon; // Let AggregateChip calculate it

            const item = new AggregateChip({
                ...chipOptions,
                domain,
                device_class,
                area_slug,
            });
            return item.getChip();
        } else {
            const item = new AggregateCard({
                ...itemOptions,
                domain,
                device_class,
                area_slug,
                tap_action: navigateTo(domain === "binary_sensor" || domain === "sensor" ? device_class ?? domain : domain)
            });
            return item.getCard();
        }
    }
}

/**
 * Create items (chips or cards) from a list.
 * @param {string[]} itemList - The list of items.
 * @param {Partial<chips.AggregateChipOptions> | Partial<generic.StrategyEntity>} [itemOptions] - The item options.
 * @param {string} [area_slug_or_global="global"] - The area slug or "global".
 * @param {string | string[]} [area_slug] - The area slug.
 * @param {boolean} isChip - Flag to determine if creating chips or cards.
 * @returns {Promise<LovelaceChipConfig[] | LovelaceCardConfig[]>} - The created items.
 */
async function createItemsFromList(
    itemList: string[],
    itemOptions?: Partial<chips.AggregateChipOptions> | Partial<generic.StrategyEntity>,
    area_slug_or_global = "global",
    area_slug?: string | string[],
    isChip = true
): Promise<LovelaceChipConfig[] | LovelaceCardConfig[]> {
    const items: (LovelaceChipConfig | LovelaceCardConfig)[] = [];
    const area_slugs = area_slug ? Array.isArray(area_slug) ? area_slug : [area_slug] : [];
    const domains = area_slug_or_global === "global"
        ? Object.keys(Helper.domains)
        : area_slugs.flatMap(area_slug => Object.keys(Helper.areas[area_slug]?.domains ?? {}));

    for (const itemType of itemList) {
        // Parse domain and device_class from item type using helper
        const { domain, device_class } = parseDomainTag(itemType);

        // Validate if item should be created (eliminates duplicate code)
        if (!shouldCreateItem({ domain, device_class, magic_device_id: area_slug_or_global, area_slugs, domains })) {
            continue;
        }

        // Create the item
        try {
            const item = await createSingleItem({
                domain,
                device_class,
                area_slug,
                itemOptions,
                isChip
            });

            if (item) {
                items.push(item);
            }
        } catch (e) {
            Helper.logError(`An error occurred while creating the ${itemType} ${isChip ? 'chip' : 'card'}!`, e);
        }
    }
    return items;
}

/**
 * Create chips from a list.
 * @param {string[]} chipsList - The list of chips.
 * @param {Partial<chips.AggregateChipOptions>} [chipOptions] - The chip options.
 * @param {string} [area_slug_or_global="global"] - The area slug or "global".
 * @param {string | string[]} [area_slug] - The area slug.
 * @returns {Promise<LovelaceChipConfig[]>} - The created chips.
 */
export async function createChipsFromList(
    chipsList: string[],
    chipOptions?: Partial<chips.AggregateChipOptions>,
    area_slug_or_global = "global",
    area_slug?: string | string[]
): Promise<LovelaceChipConfig[]> {
    return createItemsFromList(chipsList, chipOptions, area_slug_or_global, area_slug, true) as Promise<LovelaceChipConfig[]>;
}

/**
 * Create cards from a list.
 * @param {string[]} cardsList - The list of cards.
 * @param {Partial<generic.StrategyEntity>} [cardOptions] - The card options.
 * @param {string} [area_slug_or_global="global"] - The area slug or "global".
 * @param {string | string[]} [area_slug] - The area slug.
 * @returns {Promise<LovelaceCardConfig[]>} - The created cards.
 */
export async function createCardsFromList(
    cardsList: string[],
    cardOptions?: Partial<generic.StrategyEntity>,
    area_slug_or_global = "global",
    area_slug?: string | string[]
): Promise<LovelaceCardConfig[]> {
    return createItemsFromList(cardsList, cardOptions, area_slug_or_global, area_slug, false) as Promise<LovelaceCardConfig[]>;
}

/**
 * Apply deduplication logic to domain tags for chip/card creation.
 *
 * When both a base domain (e.g., "cover") and device_class variants (e.g., "cover:blind")
 * exist in the list, this function ensures the base domain ONLY retrieves entities without
 * device_class by returning null instead of undefined.
 *
 * This prevents duplicates where entities with device_class would be included in both
 * the base domain and the device_class-specific domain.
 *
 * @param domainTag - The domain tag to process (e.g., "cover", "cover:blind")
 * @param domainTags - The full list of domain tags being processed
 * @returns The effective device_class to use: null (ONLY entities without device_class),
 *          undefined (keep original behavior), or the specific device_class value
 */
function getEffectiveDeviceClass(
    domainTag: string,
    domainTags: string[]
): string | null | undefined {
    const { domain, device_class } = parseDomainTag(domainTag);

    // If this is a device_class-specific tag, return it as-is
    if (device_class) {
        return device_class;
    }

    // Check if there are device_class variants for this base domain
    const hasDeviceClassVariants = domainTags.some(
        tag => tag !== domainTag && tag.startsWith(`${domain}:`)
    );

    // If base domain has variants, pass null to get ONLY entities without device_class
    // Otherwise, pass undefined to get ALL entities (original behavior)
    return hasDeviceClassVariants ? null : undefined;
}

/**
 * Create aggregate chips with global scope for hierarchical popup display.
 *
 * This function creates AggregateChip instances with scope: "global" which
 * ensures the popup displays entities grouped by Floor → Area → Entities.
 *
 * Unlike createChipsFromList which uses auto-detected scope, this function
 * explicitly sets scope: "global" for consistent hierarchical display.
 *
 * @param domainTags - List of domain tags (e.g., ["light", "climate", "cover:blind"])
 * @param options - Optional chip options
 * @returns Array of chip configurations
 */
export function createGlobalScopeChips(
    domainTags: string[],
    options?: {
        tapActionMode?: "popup" | "navigation";
        show_content?: boolean;
    }
): LovelaceChipConfig[] {
    const result: LovelaceChipConfig[] = [];

    for (const domainTag of domainTags) {
        const { domain, device_class } = parseDomainTag(domainTag);

        // Skip non-controllable domains (handled separately)
        if (domain === "weather" || domain === "alarm" || domain === "spotify" || domain === "safety") {
            continue;
        }

        // Check excluded domains
        if (Helper.linus_dashboard_config?.excluded_domains?.includes(domain)) {
            continue;
        }

        // Check excluded device classes
        if (device_class && Helper.linus_dashboard_config?.excluded_device_classes?.includes(device_class)) {
            continue;
        }

        // Apply deduplication logic using utility function
        const effectiveDeviceClass = getEffectiveDeviceClass(domainTag, domainTags);

        // Check global entities exist (excluding UNDISCLOSED)
        if (getGlobalEntitiesExceptUndisclosed(domain, effectiveDeviceClass).length === 0) {
            continue;
        }

        try {
            const chip = new AggregateChip({
                domain,
                device_class: effectiveDeviceClass,
                scope: "global",
                show_content: options?.show_content ?? true,
                tapActionMode: options?.tapActionMode ?? "popup"
            }).getChip();

            // Only add chips with valid icons
            if (chip && (chip as any).icon) {
                result.push(chip);
            }
        } catch (e) {
            if (Helper.debug) {
                console.warn(`[createGlobalScopeChips] Failed to create chip for ${domainTag}`, e);
            }
        }
    }

    return result;
}

/**
 * Create aggregate chips with area scope for area-specific display.
 *
 * This function creates AggregateChip instances with scope: "area" which
 * ensures the popup displays only entities within the specified area.
 *
 * @param domainTags - List of domain tags (e.g., ["light", "climate", "cover:blind"])
 * @param area_slug - The area slug to scope the chips to
 * @param options - Optional chip options
 * @returns Array of chip configurations
 */
export function createAreaScopeChips(
    domainTags: string[],
    area_slug: string,
    options?: {
        tapActionMode?: "popup" | "navigation";
        show_content?: boolean;
    }
): LovelaceChipConfig[] {
    const result: LovelaceChipConfig[] = [];

    for (const domainTag of domainTags) {
        const { domain, device_class } = parseDomainTag(domainTag);

        // Skip non-controllable domains (handled separately)
        if (domain === "weather" || domain === "alarm" || domain === "spotify" || domain === "safety") {
            continue;
        }

        // Check excluded domains
        if (Helper.linus_dashboard_config?.excluded_domains?.includes(domain)) {
            continue;
        }

        // Check excluded device classes
        if (device_class && Helper.linus_dashboard_config?.excluded_device_classes?.includes(device_class)) {
            continue;
        }

        // Apply deduplication logic using utility function
        const effectiveDeviceClass = getEffectiveDeviceClass(domainTag, domainTags);

        // Check area entities exist
        const areaEntities = Helper.getEntityIds({ domain, device_class: effectiveDeviceClass, area_slug });
        if (areaEntities.length === 0) {
            continue;
        }

        try {
            const chip = new AggregateChip({
                domain,
                device_class: effectiveDeviceClass,
                scope: "area",
                area_slug,
                show_content: options?.show_content ?? true,
                tapActionMode: options?.tapActionMode ?? "popup"
            }).getChip();

            // Only add chips with valid icons
            if (chip && (chip as any).icon) {
                result.push(chip);
            }
        } catch (e) {
            if (Helper.debug) {
                console.warn(`[createAreaScopeChips] Failed to create chip for ${domainTag}`, e);
            }
        }
    }

    return result;
}

/**
 * Create aggregate chips with floor scope for floor-specific display.
 *
 * This function creates AggregateChip instances with scope: "floor" which
 * ensures the popup displays only entities within the specified floor.
 *
 * @param domainTags - List of domain tags (e.g., ["light", "climate", "cover:blind"])
 * @param floor_id - The floor ID to scope the chips to
 * @param options - Optional chip options
 * @returns Array of chip configurations
 */
export function createFloorScopeChips(
    domainTags: string[],
    floor_id: string,
    options?: {
        tapActionMode?: "popup" | "navigation";
        show_content?: boolean;
    }
): LovelaceChipConfig[] {
    const result: LovelaceChipConfig[] = [];

    for (const domainTag of domainTags) {
        const { domain, device_class } = parseDomainTag(domainTag);

        // Skip non-controllable domains (handled separately)
        if (domain === "weather" || domain === "alarm" || domain === "spotify" || domain === "safety") {
            continue;
        }

        // Check excluded domains
        if (Helper.linus_dashboard_config?.excluded_domains?.includes(domain)) {
            continue;
        }

        // Check excluded device classes
        if (device_class && Helper.linus_dashboard_config?.excluded_device_classes?.includes(device_class)) {
            continue;
        }

        // Apply deduplication logic using utility function
        const effectiveDeviceClass = getEffectiveDeviceClass(domainTag, domainTags);

        // Check floor entities exist
        const floorEntities = Helper.getEntityIds({ domain, device_class: effectiveDeviceClass, floor_id });
        if (floorEntities.length === 0) {
            continue;
        }

        try {
            const chip = new AggregateChip({
                domain,
                device_class: effectiveDeviceClass,
                scope: "floor",
                floor_id,
                show_content: options?.show_content ?? true,
                tapActionMode: options?.tapActionMode ?? "popup"
            }).getChip();

            // Only add chips with valid icons
            if (chip && (chip as any).icon) {
                result.push(chip);
            }
        } catch (e) {
            if (Helper.debug) {
                console.warn(`[createFloorScopeChips] Failed to create chip for ${domainTag}`, e);
            }
        }
    }

    return result;
}

/**
 * Get the translation key for a domain.
 * @param {string} domain - The domain.
 * @param {string} [device_class] - The device class.
 * @returns {string} - The translation key.
 */
export const getDomainTranslationKey = memoize(function getDomainTranslationKey(domain: string, device_class?: string) {
    if (domain === 'scene') return 'ui.dialogs.quick-bar.commands.navigation.scene'
    // "devices" is a Linus Dashboard view, not a Home Assistant domain. It must be
    // matched before the device_class test: view titles pass device_class "_".
    if (domain === 'devices') return 'component.linus_dashboard.entity.text.devices_view.name'
    // Any domain can have a device_class-specific name (cover: gate/garage/...,
    // media_player: tv/speaker/..., not just binary_sensor/sensor) — gating this
    // on AGGREGATE_DOMAINS made every cover show HA's generic "Opening" name
    // instead of its actual device_class name everywhere covers are grouped
    // (Home/Area/Floor/Security views).
    if (device_class) return `component.${domain}.entity_component.${device_class}.name`
    return `component.${domain}.entity_component._.name`
}, { name: 'getDomainTranslationKey', maxSize: 150 });

/**
 * Localize a key, with a fallback when the translation is missing.
 *
 * `Helper.localize` returns `TRANSLATION_NOT_FOUND` when Home Assistant has no
 * entry, and can also return `""`: both give the fallback.
 *
 * @param {string} key - The translation key.
 * @param {string} fallback - The text returned when the translation is missing.
 * @returns {string} - The translation, or the fallback.
 */
export function localizeOr(key: string, fallback: string): string {
    const value = Helper.localize(key);
    return value && value !== TRANSLATION_NOT_FOUND ? value : fallback;
}

/**
 * Get the title of a root view or domain subview.
 *
 * Views listed in `VIEW_TITLE_FALLBACKS` get their fallback when the
 * translation is missing; the others keep `Helper.localize` unchanged.
 *
 * @param {string} viewId - The view id.
 * @param {string} domain - The domain of the view.
 * @param {string} [device_class] - The device class of the view.
 * @returns {string} - The view title.
 */
export function getViewTitle(viewId: string, domain: string, device_class?: string): string {
    const key = getDomainTranslationKey(domain, device_class);
    const fallback = VIEW_TITLE_FALLBACKS[viewId];
    return fallback !== undefined ? localizeOr(key, fallback) : Helper.localize(key);
}

/**
 * Title of a devices view: the translated "Devices", prefixed with the area or
 * floor name for a scoped view (e.g. "Salon · Appareils").
 *
 * @param {string} [scopeName] - Area or floor name; omitted for the global view.
 * @returns {string} - The view title.
 */
export function getDevicesViewTitle(scopeName?: string): string {
    const devicesTitle = getViewTitle("devices", "devices");
    return scopeName ? `${scopeName} · ${devicesTitle}` : devicesTitle;
}

/**
 * Name of an area in the devices views and their titles.
 *
 * The undisclosed area holds the devices without an area: Home Assistant's
 * "Area not found." reads as an error there, so it is named "No area".
 *
 * @param {StrategyArea} area - The area.
 * @returns {string} - The area name.
 */
export function getDevicesAreaName(area: StrategyArea): string {
    return area.area_id === UNDISCLOSED
        ? localizeOr("component.linus_dashboard.entity.text.devices_view.state.no_area", "No area")
        : getAreaName(area);
}

/**
 * Make a text safe to put in a field that Mushroom renders as a Jinja template.
 *
 * Text without a Jinja marker (`{{`, `{%`, `{#`) is returned unchanged; otherwise
 * it is wrapped in `{% raw %}...{% endraw %}`, so it renders exactly as written.
 * An `endraw` tag inside the text (any Jinja spelling: `{%endraw%}`, `{%- endraw -%}`…)
 * would close that block early, so its `{%` is emitted as a string expression and the
 * rest of the tag stays inside a reopened raw block: no part of the text is evaluated.
 *
 * @param {string} text - The plain text.
 * @returns {string} - The text, safe as a template.
 */
export function escapeTemplate(text: string): string {
    if (!/\{\{|\{%|\{#/.test(text)) return text;
    const body = text.replace(
        /\{%[-+]?\s*endraw\s*[-+]?%\}/g,
        (tag) => `{% endraw %}{{ '{%' }}{% raw %}${tag.slice(2)}`,
    );
    return `{% raw %}${body}{% endraw %}`;
}

/**
 * Get the translation key for a state.
 * @param {string} state - The state.
 * @param {string} domain - The domain.
 * @param {string} [device_class] - The device class.
 * @returns {string} - The translation key.
 */
export const getStateTranslationKey = memoize(function getStateTranslationKey(state: string, domain: string, device_class?: string) {
    if (domain === 'scene') return 'ui.dialogs.quick-bar.commands.navigation.scene'
    if (AGGREGATE_DOMAINS.includes(domain)) return `component.${domain}.entity_component.${device_class}.state.${state}`
    return `component.${domain}.entity_component._.name`
}, { name: 'getStateTranslationKey', maxSize: 200 });

/**
 * Get the name of a floor.
 * @param {StrategyFloor} floor - The floor.
 * @returns {string} - The floor name.
 */
export const getFloorName = memoize(function getFloorName(floor: StrategyFloor): string {
    return floor.floor_id === UNDISCLOSED ? (Helper.localize("component.linus_dashboard.entity.text.common_labels.state.other_areas") || "Other areas") : floor.name
}, { name: 'getFloorName', maxSize: 50 });

/**
 * Get the name of an area.
 * @param {StrategyArea} area - The area.
 * @returns {string} - The area name.
 */
export const getAreaName = memoize(function getAreaName(area: StrategyArea): string {
    return area.area_id === UNDISCLOSED ? Helper.localize("ui.card.area.area_not_found") : area.name
}, { name: 'getAreaName', maxSize: 100 });

/**
 * Get the display name of a device.
 *
 * Resolution order: non-empty `name_by_user`, then `name`, then `model`, then
 * Home Assistant's own "unnamed device" translation, then "Unnamed device".
 * Never falls back to `device.id` (an opaque registry UUID).
 * Memoized by object identity (WeakMap), as the argument is an object.
 *
 * @param {DeviceRegistryEntry} device - The device.
 * @returns {string} - The device name.
 */
export const getDeviceName = memoizeWeak(function getDeviceName(device: DeviceRegistryEntry): string {
    for (const candidate of [device.name_by_user, device.name, device.model]) {
        if (candidate && candidate.trim() !== "") return candidate;
    }

    const localized = Helper.localize("ui.panel.config.devices.unnamed_device");
    if (localized && localized !== "translation not found" && !localized.includes("{")) {
        return localized;
    }

    return "Unnamed device";
});

/**
 * Get global entities except undisclosed.
 * @param {string} device_class - The device class.
 * @returns {string[]} - The global entities.
 */
export const getGlobalEntitiesExceptUndisclosed = memoize(function getGlobalEntitiesExceptUndisclosed(domain: string, device_class?: string | null): string[] {
    const supportedDeviceClassDomains = ["binary_sensor", "sensor", "cover", "media_player"];
    const supportsDeviceClass = supportedDeviceClassDomains.includes(domain);
    const dc = supportsDeviceClass ? device_class : undefined;
    const domainTag = createDomainTag(domain, dc);

    // Handle device_class === null: ONLY entities WITHOUT device_class
    // Handle device_class === undefined: ALL entities (with and without device_class)
    let entities: StrategyEntity[];

    if (supportsDeviceClass) {
        // Domain supports device_class (cover, sensor, binary_sensor, media_player)
        if (device_class === null) {
            // ONLY entities WITHOUT device_class
            entities = Helper.domains[domain] ?? [];
        } else if (device_class === undefined) {
            // ALL entities (with and without device_class)
            const deviceClasses = DEVICE_CLASSES[domain as keyof typeof DEVICE_CLASSES] ?? [];
            entities = [
                ...(Helper.domains[domain] ?? []),  // Entities WITHOUT device_class
                ...deviceClasses.flatMap(d => Helper.domains[createDomainTag(domain, d)] ?? [])  // Entities WITH device_class
            ];
        } else {
            // Specific device_class
            entities = Helper.domains[domainTag] ?? [];
        }
    } else {
        // Domain doesn't support device_class (light, climate, fan, switch, etc.)
        entities = Helper.domains[domainTag] ?? [];
    }

    // Filter out entities in UNDISCLOSED area
    return entities?.filter(entity => {
        // For AGGREGATE_DOMAINS with undefined device_class (= ALL entities), check against all possible domainTags
        if (AGGREGATE_DOMAINS.includes(domain) && device_class === undefined) {
            // Check base domain (e.g., "cover")
            if (Helper.areas[UNDISCLOSED]?.domains?.[domain]?.includes(entity.entity_id)) {
                return false;
            }
            // Check all device_class variants (e.g., "cover:blind", "cover:curtain", etc.)
            const deviceClasses = DEVICE_CLASSES[domain as keyof typeof DEVICE_CLASSES] ?? [];
            for (const dc of deviceClasses) {
                if (Helper.areas[UNDISCLOSED]?.domains?.[createDomainTag(domain, dc)]?.includes(entity.entity_id)) {
                    return false;
                }
            }
            return true;
        }
        // For device_class === null (ONLY base domain without device_class)
        // Check if entity is in UNDISCLOSED base domain (e.g., "cover" without device_class)
        if (device_class === null) {
            return !Helper.areas[UNDISCLOSED]?.domains?.[domain]?.includes(entity.entity_id);
        }
        // For specific device_class, use simple filter with domainTag
        return !Helper.areas[UNDISCLOSED]?.domains?.[domainTag]?.includes(entity.entity_id);
    }).map(e => e.entity_id) ?? [];
}, { name: 'getGlobalEntitiesExceptUndisclosed', maxSize: 200 }) as (domain: string, device_class?: string | null) => string[];

/**
 * Add light groups to entities.
 * @param {generic.StrategyArea} area - The area.
 * @param {generic.StrategyEntity[]} entities - The entities.
 * @returns {generic.StrategyEntity[]} - The entities with light groups added.
 */
export function addLightGroupsToEntities(area: generic.StrategyArea, entities: generic.StrategyEntity[]) {
    const LIGHT_GROUPS = ["overhead_lights", "accent_lights", "task_lights", "sleep_lights"];
    const lightGroups = LIGHT_GROUPS
        .map(type => getMAEntity(area.slug, type))
        .filter(Boolean);

    for (const lightGroup of lightGroups) {
        if (!lightGroup) continue;
        const lightGroupState = Helper.getEntityState(lightGroup.entity_id);
        if (lightGroupState.attributes.entity_id?.length) {
            entities.unshift(lightGroup as generic.StrategyEntity);
            lightGroupState.attributes.entity_id.forEach((entity_id: string) => {
                const index = entities.findIndex(entity => entity.entity_id === entity_id);
                if (index !== -1) {
                    entities.splice(index, 1);
                }
            });
        }
    }

    return entities;
}

/**
 * Process floors and areas to generate view sections.
 * @param {string} domain - The domain of the entities.
 * @param {string} [device_class] - The device class of the entities.
 * @param {Function} processEntities - Function to process entities and generate cards.
 * @param {LovelaceCardConfig[]} viewControllerCard - Array of view controller cards.
 * @returns {Promise<LovelaceGridCardConfig[]>} - Promise resolving to an array of view sections.
 */
export async function processFloorsAndAreas(
    domain: string,
    device_class: string | undefined,
    processEntities: (entities: any[]) => Promise<any[]>,
    viewControllerCard: LovelaceCardConfig[]
): Promise<LovelaceGridCardConfig[]> {
    const viewSections: LovelaceGridCardConfig[] = [];
    let isFirstLoop = true;

    const floors = Helper.orderedFloors;

    for (const floor of floors) {
        // Skip excluded floors
        if (Helper.isFloorExcluded(floor.floor_id)) continue;

        if (floor.areas_slug.length === 0 || !AREA_CARDS_DOMAINS.includes(domain ?? "")) continue;

        const floorCards = [];

        for (const area of floor.areas_slug.map(area_slug => Helper.areas[area_slug])) {
            if (!area) continue;
            let entities = Helper.getAreaEntities(area, domain, device_class);

            if (entities.length === 0) continue;

            if (domain === "light") entities = addLightGroupsToEntities(area, entities);

            const entityCards = await processEntities(entities);

            if (entityCards.length) {
                const areaCards = [new GroupedCard(entityCards).getCard()]
                const titleCardOptions: any = {
                    subtitle: getAreaName(area),
                    subtitleIcon: area.area_id === UNDISCLOSED ? "mdi:help-circle" : area.icon ?? "mdi:floor-plan",
                    subtitleNavigate: area.slug
                };
                if (domain) {
                    if (area.slug !== UNDISCLOSED) {
                        // Always pass showControls and extraControls to ControllerCard
                        titleCardOptions.showControls = Helper.strategyOptions.domains[domain]?.showControls;
                        titleCardOptions.extraControls = Helper.strategyOptions.domains[domain]?.extraControls;

                        // Always create controlChipOptions
                        titleCardOptions.controlChipOptions = { device_class, area_slug: area.slug };

                        // Disable chips for sensor/binary_sensor UNLESS we're in an aggregate view (device_class is specified)
                        if ((domain === "sensor" || domain === "binary_sensor") && !device_class) {
                            titleCardOptions.showControls = false;
                        }
                    } else {
                        titleCardOptions.showControls = false;
                    }
                }

                const areaControllerCard = new ControllerCard(titleCardOptions, domain, area.slug).createCard();

                floorCards.push(...areaControllerCard, ...areaCards);
            }
        }

        if (floorCards.length) {
            const titleSectionOptions: any = {
                title: getFloorName(floor),
                titleIcon: floor.icon ?? "mdi:floor-plan",
                titleNavigate: floor.floor_id
            };
            if (domain) {
                if (floor.floor_id !== UNDISCLOSED) {
                    // Always pass showControls and extraControls to ControllerCard
                    titleSectionOptions.showControls = Helper.strategyOptions.domains[domain]?.showControls;

                    // Disable chips for sensor/binary_sensor UNLESS we're in an aggregate view (device_class is specified)
                    if ((domain === "sensor" || domain === "binary_sensor") && !device_class) {
                        titleSectionOptions.showControls = false;
                    }

                    titleSectionOptions.extraControls = Helper.strategyOptions.domains[domain]?.extraControls;

                    // Always create controlChipOptions
                    titleSectionOptions.controlChipOptions = {
                        device_class,
                        scope: "floor",
                        floor_id: floor.floor_id
                    };
                } else {
                    titleSectionOptions.showControls = false;
                }
            }

            const floorControllerCard = floors.length > 1 ? new ControllerCard(
                titleSectionOptions,
                domain,
                floor.floor_id
            ).createCard() : [];

            const section = { type: "grid", cards: [] } as LovelaceGridCardConfig;
            if (isFirstLoop) {
                section.cards.push(...viewControllerCard);
                isFirstLoop = false;
            }

            section.cards.push(...floorControllerCard);
            section.cards.push(...floorCards);
            viewSections.push(section);
        }
    }

    return viewSections;
}

/**
 * Process entities for a view based on domain and device class.
 * @param {string} domain - The domain of the entities.
 * @param {string} [device_class] - The device class of the entities.
 * @param {LovelaceCardConfig[]} viewControllerCard - Array of view controller cards.
 * @returns {Promise<LovelaceGridCardConfig[]>} - Promise resolving to an array of view sections.
 */
export async function processEntitiesForView(
    domain: string,
    device_class: string | undefined,
    viewControllerCard: LovelaceCardConfig[]
): Promise<LovelaceGridCardConfig[]> {
    return processFloorsAndAreas(domain, device_class, processEntities, viewControllerCard);
}

/**
 * Process entities for an area or floor view.
 * @param {object} params - The parameters object.
 * @param {StrategyArea} [params.area] - The area to process entities for.
 * @param {StrategyFloor} [params.floor] - The floor to process entities for.
 * @returns {Promise<LovelaceGridCardConfig[]>} - Promise resolving to an array of view sections.
 */
export async function processEntitiesForAreaOrFloorView({
    area,
    floor,
}: {
    area?: StrategyArea;
    floor?: StrategyFloor;
}): Promise<LovelaceGridCardConfig[]> {
    const viewSections: LovelaceGridCardConfig[] = [];
    const exposedDomainIds = Helper.getExposedDomainIds();
    const isFloorView = !!floor;

    const areas = isFloorView ? floor.areas_slug.map(slug => Helper.areas[slug]) : [area!];

    const domainCardsMap: Record<string, EntityCardConfig[]> = {};
    const miscellaneousEntities: string[] = [];

    // Pre-compute which base domains have device_class variants (O(n) instead of O(n²))
    const domainsWithVariants = new Set<string>();
    for (const tag of exposedDomainIds) {
        const colonIdx = tag.indexOf(':');
        if (colonIdx > 0) {
            domainsWithVariants.add(tag.substring(0, colonIdx));
        }
    }

    // Pre-compute excluded sets for O(1) lookup in inner loop
    const excludedDomains = new Set(Helper.linus_dashboard_config?.excluded_domains ?? []);
    const excludedDeviceClasses = new Set(Helper.linus_dashboard_config?.excluded_device_classes ?? []);

    for (const area of areas) {
        if (!area) continue;

        // Skip excluded areas
        if (Helper.isAreaExcluded(area.area_id)) continue;

        // Create global section card if area is not undisclosed
        if (!isFloorView && area.area_id !== UNDISCLOSED && area.picture) {
            viewSections.push({
                type: "grid",
                column_span: 1,
                cards: new ImageAreaCard(area.area_id).getCard(),
            });
        }

        for (const domainTag of exposedDomainIds) {
            if (excludedDomains.has(domainTag)) continue;
            if (excludedDeviceClasses.has(domainTag)) continue;
            if (domainTag === "default") continue;

            // Parse domain tag to extract base domain and device_class
            const { domain, device_class } = parseDomainTag(domainTag);

            // Use pre-computed set instead of O(n) .some() on every iteration
            const hasDeviceClassDomains = domainsWithVariants.has(domain);

            // If this is a base domain (no device_class) and device_class specific domains exist,
            // we should ONLY get entities without device_class to avoid duplicates
            const deviceClassParam = (!device_class && hasDeviceClassDomains) ? null : device_class;

            // Early exit: skip if area has no entities for this domain (avoids costly getAreaEntities call)
            const areaDomains = area.domains;
            if (areaDomains) {
                const hasDomainEntities = Object.keys(areaDomains).some(
                    tag => tag === domainTag || tag.startsWith(`${domainTag}:`)
                );
                if (!hasDomainEntities) continue;
            }

            try {
                const domainOptions = Helper.strategyOptions.domains?.[domainTag] ?? {};
                let entities = Helper.getAreaEntities(area, domain, deviceClassParam) ?? [];
                if (entities.length) {
                    if (!domainCardsMap[domain]) {
                        domainCardsMap[domain] = [];

                        if (isFloorView) {
                            const floorTitleCardOptions: any = {
                                title: Helper.localize(getDomainTranslationKey(domain)),
                                domain,
                                titleIcon: Helper.icons[domain as ResourceKeys]?._?.default,
                                titleNavigate: domain,
                            };

                            if (domain) {
                                // Apply same logic for ALL domains (aggregate or not)
                                floorTitleCardOptions.showControls = domainOptions.showControls ?? false;
                                floorTitleCardOptions.controlChipOptions = {
                                    scope: "floor",
                                    floor_id: floor.floor_id
                                };

                                // Disable chips for sensor/binary_sensor (too many device_classes)
                                if (domain === "sensor" || domain === "binary_sensor") {
                                    floorTitleCardOptions.showControls = false;
                                }
                            }

                            const floorTitleCard = new ControllerCard(floorTitleCardOptions, domain, area.slug).createCard();
                            domainCardsMap[domain].push(...floorTitleCard);
                        }
                    }

                    const titleCardOptions: any = {
                        ...(isFloorView ? {
                            subtitle: area.name,
                            subtitleIcon: area.icon ?? "mdi:floor-plan",
                            subtitleNavigate: area.slug,
                        } : {
                            title: Helper.localize(getDomainTranslationKey(domain)),
                            titleIcon: Helper.icons[domain as ResourceKeys]?._?.default,
                            titleNavigate: domain,
                        }),
                        domain,
                    };

                    if (domain) {
                        // Apply same logic for ALL domains (aggregate or not)
                        titleCardOptions.showControls = domainOptions.showControls ?? false;
                        titleCardOptions.extraControls = domainOptions.extraControls ?? [];
                        titleCardOptions.controlChipOptions = { area_slug: area.slug };

                        // Disable chips for sensor/binary_sensor (too many device_classes)
                        if (domain === "sensor" || domain === "binary_sensor") {
                            titleCardOptions.showControls = false;
                        }
                    }

                    const titleCard = new ControllerCard(titleCardOptions, domain, area.slug).createCard();

                    if (domain === "light") entities = addLightGroupsToEntities(area, entities);

                    let entityCards: any[] = [];
                    if (domain === "sensor") {
                        // Regroupe par device_class
                        const byDeviceClass: Record<string, any[]> = {};
                        for (const entity of entities) {
                            const entityState = Helper.getEntityState(entity.entity_id);
                            const deviceClass = entityState?.attributes?.device_class || "_";
                            if (!byDeviceClass[deviceClass]) byDeviceClass[deviceClass] = [];
                            byDeviceClass[deviceClass].push(entity);
                        }
                        for (const deviceClass in byDeviceClass) {
                            const cards = await processEntities(byDeviceClass[deviceClass] ?? []);
                            entityCards.push(...cards);
                        }
                    } else {
                        entityCards = await processEntities(entities);
                    }

                    if (entityCards.length) {
                        domainCardsMap[domain].push(...titleCard);
                        domainCardsMap[domain].push(new GroupedCard(entityCards).getCard());
                    }
                }
            } catch (e) {
                Helper.logError("An error occurred while creating the domain cards!", e);
            }
        }

        const areaDevices = Array.isArray(area.devices)
            ? area.devices.filter(device_id => Helper.devices?.[device_id]?.area_id === area.area_id)
            : [];
        const areaEntities = Array.isArray(area.entities)
            ? area.entities.filter(entity_id => {
                const entity = Helper.entities?.[entity_id];
                if (!entity) return false;
                const entityLinked = areaDevices.includes(entity.device_id ?? "null") || entity.area_id === area.area_id;
                const entityUnhidden = entity.hidden_by === null && entity.disabled_by === null;
                const domainExposed = exposedDomainIds.includes((entity.entity_id ?? '').split(".", 1)[0] ?? "");
                return entityUnhidden && !domainExposed && entityLinked;
            })
            : [];
        miscellaneousEntities.push(...areaEntities);
    }

    for (const domain in domainCardsMap) {
        if (!domainCardsMap[domain]?.length) continue;
        viewSections.push({
            type: "grid",
            column_span: 1,
            cards: domainCardsMap[domain],
        });
    }

    // Handle default domain if not hidden
    if (!(Helper.strategyOptions.domains?.default?.hidden ?? true) && miscellaneousEntities.length) {
        try {
            const miscellaneousEntityCards = (await Promise.all(
                miscellaneousEntities
                    .filter(entity_id => {
                        const entity = Helper.entities[entity_id];
                        const cardOptions = Helper.strategyOptions.card_options?.[entity?.entity_id];
                        const deviceOptions = Helper.strategyOptions.card_options?.[entity?.device_id ?? "null"];
                        return !cardOptions?.hidden && !deviceOptions?.hidden && !(entity?.entity_category === "config" && Helper.strategyOptions.domains["_"]?.hide_config_entities);
                    })
                    .map(async entity_id => {
                        const options = Helper.strategyOptions.card_options?.[entity_id];
                        const entity = Helper.entities[entity_id];
                        return await CardFactory.createCardByName("MiscellaneousCard", options, entity);
                    })
            )).filter((card): card is LovelaceCardConfig => card !== null);

            const miscellaneousCards = new GroupedCard(miscellaneousEntityCards).getCard();

            const titleCard = {
                type: "heading",
                heading: Helper.localize("component.linus_dashboard.entity.text.common_labels.state.other_devices") || "Other devices",
                heading_style: "title",
                icon: "mdi:dots-horizontal",
                badges: [],
            };

            viewSections.push({
                type: "grid",
                column_span: 1,
                cards: [titleCard, miscellaneousCards],
            });
        } catch (e) {
            Helper.logError("An error occurred while creating the domain cards!", e);
        }
    }

    return viewSections;
}

/**
 * Process entities for a view.
 * @param {any[]} entities - The entities to process.
 * @param {any} area - The area of the entities.
 * @param {string} domain - The domain of the entities.
 * @param {string} [device_class] - The device class of the entities.
 * @returns {Promise<any[]>} - Promise resolving to an array of cards.
 */
/**
 * Process entities for a view with parallel card creation.
 * Uses batching to avoid overwhelming the dynamic import system.
 *
 * @param entities - Entities to process
 * @returns Promise resolving to array of cards
 */
async function processEntities(entities: any[]): Promise<any[]> {
    const perfKey = PerformanceProfiler.start('processEntities', {
        entityCount: entities.length
    });

    // Pre-filter entities to avoid processing hidden ones
    const filteredEntities = entities.filter(entity => {
        const state = Helper.getEntityState(entity.entity_id);
        const entityDomain = state?.entity_id?.split(".")[0];
        const domainOptions = entityDomain && Helper.strategyOptions.domains
            ? Helper.strategyOptions.domains[entityDomain]
            : undefined;
        const configEntityHidden = (domainOptions?.hide_config_entities ?? false)
            || (Helper.strategyOptions.domains?.["_"]?.hide_config_entities ?? false);

        if (Helper.strategyOptions.card_options?.[entity.entity_id]?.hidden) return false;
        if (Helper.strategyOptions.card_options?.[entity.device_id ?? "null"]?.hidden) return false;
        if (entity.entity_category === "config" && configEntityHidden) return false;

        return true;
    });

    // Parallel card creation with batching to avoid browser concurrency limits
    const BATCH_SIZE = 10; // Optimal for browser import concurrency
    const cards: any[] = [];

    for (let i = 0; i < filteredEntities.length; i += BATCH_SIZE) {
        const batch = filteredEntities.slice(i, i + BATCH_SIZE);

        const batchKey = PerformanceProfiler.start('processEntities.batch', {
            batchSize: batch.length,
            batchIndex: Math.floor(i / BATCH_SIZE)
        });

        // Process batch in parallel using Promise.all
        const batchCards = await Promise.all(
            batch.map(async entity => {
                try {
                    return await CardFactory.createCard(entity, {});
                } catch (e) {
                    if (Helper.debug) {
                        Helper.logError(`Failed to create card for ${entity.entity_id}`, e);
                    }
                    return null;
                }
            })
        );

        PerformanceProfiler.end(batchKey);

        // Filter out nulls and add to results
        cards.push(...batchCards.filter((card): card is any => card !== null));
    }

    PerformanceProfiler.end(perfKey, { cardCount: cards.length });
    return cards;
}