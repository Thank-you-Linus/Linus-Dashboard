import { Helper } from "../Helper";
import type { PopupConfig } from "../services/PopupFactory";
import { generic } from "../types/strategy/generic";
import { OWN_AGGREGATE_PLATFORMS } from "../variables";

import StrategyArea = generic.StrategyArea;
import StrategyDevice = generic.StrategyDevice;

/**
 * Device selection by scope (global / floor / area).
 *
 * Reads what Helper already loaded — no websocket call. Devices are always
 * reached through `StrategyArea.devices` (never `Helper.devices` directly), so
 * Magic Areas' own devices are already filtered out upstream.
 *
 * Visibility mirrors HomeView exactly, for every scope (global included):
 * - floor: not `hidden`, not `Helper.isFloorExcluded`;
 * - area: not `strategyOptions.areas[slug].hidden`, not `Helper.isAreaExcluded`;
 * - a floor whose areas are all excluded contributes nothing.
 *
 * Device-level decisions (see TK-60):
 * - `Helper.isDeviceExcluded` devices are dropped (Helper only drops their entities);
 * - `disabled_by !== null` devices are dropped;
 * - `entry_type === "service"` devices are kept only if at least one entity
 *   remains after `getDeviceEntityIds` filtering;
 * - our own group devices (Linus Dashboard's per-area / per-floor devices, Linus
 *   Brain's) are dropped: every entity Helper kept for them is one of our own
 *   aggregates, so they have nothing to list (TK-62).
 */

/** Scope vocabulary, shared with popups. */
export type DeviceScope = PopupConfig["scope"];

export interface DeviceScopeOptions {
  scope: DeviceScope;
  /** Area slug (not area_id) — required for the "area" scope. */
  area_slug?: string;
  /** Floor id — required for the "floor" scope. */
  floor_id?: string;
}

/**
 * Path of the devices view of a scope, used by the chip that navigates to it.
 *
 * Scoped paths: this function is their only producer, also used when the area
 * and floor devices subviews are registered. Scoped views are prefixed with
 * their scope: the undisclosed area and the undisclosed floor share the id
 * `undisclosed`, so a bare id would collide.
 *
 * Global path: the root tab `devices`, registered by `buildDomainViewConfig`
 * with `path: viewId`; a test keeps the two equal.
 *
 * @param scope - Scope of the view.
 * @param id - Area slug (area scope) or floor id (floor scope); unused for global.
 * @returns The view path.
 */
export function devicesViewPath(scope: DeviceScope, id?: string): string {
  if (scope === "global") return "devices";
  return `devices-${scope}-${id}`;
}

/**
 * Entity ids of a device, restricted to entities kept by Helper and without
 * our own aggregate/group entities (Magic Areas, Linus Brain, Linus Dashboard),
 * which `StrategyDevice.entities` still contains.
 *
 * @param device - The device.
 * @returns Entity ids of the device's "real" entities.
 */
export function getDeviceEntityIds(device: StrategyDevice): string[] {
  return (device.entities ?? []).filter(entityId => {
    const entity = Helper.entities[entityId];
    if (!entity) return false;
    return !OWN_AGGREGATE_PLATFORMS.has(entity.platform);
  });
}

/**
 * Areas visible in Linus Dashboard, in floor order, with the same filters as HomeView.
 *
 * @param floorId - Optional floor id to restrict to.
 * @returns Visible areas.
 */
function getVisibleAreas(floorId?: string): StrategyArea[] {
  const areas: StrategyArea[] = [];

  for (const floor of Helper.orderedFloors) {
    if (floorId !== undefined && floor.floor_id !== floorId) continue;
    if (floor.hidden) continue;
    if (Helper.isFloorExcluded(floor.floor_id)) continue;

    for (const areaSlug of floor.areas_slug) {
      const area = Helper.areas[areaSlug];
      if (!area) continue;
      if (Helper.strategyOptions.areas[area.slug]?.hidden) continue;
      if (Helper.isAreaExcluded(area.area_id)) continue;
      areas.push(area);
    }
  }

  return areas;
}

/**
 * Whether a device only groups our own aggregate entities: it has at least one
 * entity kept by Helper, and all of them come from our own platforms.
 *
 * @param device - The device.
 * @returns True for a Linus Dashboard / Linus Brain / Magic Areas group device.
 */
function isOwnGroupDevice(device: StrategyDevice): boolean {
  const known = (device.entities ?? []).map(entityId => Helper.entities[entityId]).filter(entity => entity !== undefined);
  return known.length > 0 && known.every(entity => OWN_AGGREGATE_PLATFORMS.has(entity.platform));
}

/**
 * Whether a device should be listed.
 *
 * @param device - The device.
 * @returns True if the device is kept.
 */
function isDeviceKept(device: StrategyDevice): boolean {
  if (Helper.isDeviceExcluded(device.id)) return false;
  if (device.disabled_by !== null && device.disabled_by !== undefined) return false;
  if (device.entry_type === "service" && getDeviceEntityIds(device).length === 0) return false;
  if (isOwnGroupDevice(device)) return false;
  return true;
}

/**
 * Visible areas of a scope, with the filters of the devices views: hidden or
 * excluded floors and areas are left out.
 *
 * Unknown scope, or unknown / hidden / excluded area or floor, returns `[]`.
 *
 * @param options - Scope and its target (area_slug or floor_id).
 * @returns The areas of the scope, in floor order.
 */
export function getAreasForScope(options: DeviceScopeOptions): StrategyArea[] {
  const { scope, area_slug, floor_id } = options;
  switch (scope) {
    case "global":
      return getVisibleAreas();
    case "floor":
      return floor_id ? getVisibleAreas(floor_id) : [];
    case "area":
      return area_slug ? getVisibleAreas().filter(area => area.slug === area_slug) : [];
    default:
      return [];
  }
}

/**
 * Devices of a scope.
 *
 * Unknown scope, or unknown / hidden / excluded area or floor, returns `[]`.
 *
 * @param options - Scope and its target (area_slug or floor_id).
 * @returns Devices in floor → area order.
 */
export function getDevicesForScope(options: DeviceScopeOptions): StrategyDevice[] {
  const areas = getAreasForScope(options);

  const devices: StrategyDevice[] = [];
  for (const area of areas) {
    for (const deviceId of area.devices ?? []) {
      const device = Helper.devices[deviceId];
      if (device && isDeviceKept(device)) devices.push(device);
    }
  }

  return devices;
}
