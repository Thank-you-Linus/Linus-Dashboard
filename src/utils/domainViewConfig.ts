import { Helper } from "../Helper";
import { LovelaceViewConfig } from "../types/homeassistant/data/lovelace";
import { ResourceKeys } from "../types/homeassistant/data/frontend";
import { CUSTOM_VIEWS, DEVICE_CLASSES, DOMAINS_VIEWS, VIEWS_ICONS } from "../variables";
import { getGlobalEntitiesExceptUndisclosed, getViewTitle } from "../utils";

/**
 * Build the configuration of a root view or domain subview.
 *
 * Extracted from `HearthStrategy.createDomainSubviews` so the view config
 * (title, icon, path, subview) can be tested without importing
 * `hearth-strategy`, which registers a custom element on load. Must not import
 * `hearth-strategy` nor `SettingsPopup`.
 *
 * @param {string} viewId - The view id.
 * @returns {LovelaceViewConfig | null} The view config, or null when the view is not shown.
 */
export function buildDomainViewConfig(viewId: string): LovelaceViewConfig | null {
  if (Helper.hearth_config?.excluded_domains?.includes(viewId)) return null;
  if (Helper.hearth_config?.excluded_device_classes?.includes(viewId)) return null;
  if (![...CUSTOM_VIEWS, ...DOMAINS_VIEWS].includes(viewId)) return null;

  let domain = viewId;
  let device_class;

  if (DEVICE_CLASSES.binary_sensor.includes(viewId)) {
    domain = "binary_sensor";
    device_class = viewId;
  } else if (DEVICE_CLASSES.sensor.includes(viewId)) {
    domain = "sensor";
    device_class = viewId;
  }
  const entities = getGlobalEntitiesExceptUndisclosed(domain, device_class);
  if (DOMAINS_VIEWS.includes(viewId) && entities.length === 0) return null;

  return {
    title: getViewTitle(viewId, domain, device_class ?? "_"),
    icon: (VIEWS_ICONS as Record<string, string>)[viewId] ?? Helper.icons[device_class === "battery" ? "binary_sensor" : domain as ResourceKeys]?.[device_class ?? "_"]?.default ?? "mdi:view-dashboard",
    path: viewId,
    // The devices view is opened from the devices chip and the settings popup, not from a tab.
    subview: viewId === "devices" || !Object.keys(VIEWS_ICONS).includes(viewId),
    strategy: {
      type: "custom:hearth-strategy",
      options: { viewId },
    },
  };
}

/**
 * Whether the `devices` view is registered: exposed in the view options and
 * built by `buildDomainViewConfig`, the same test `createDomainSubviews` applies.
 * Anything that navigates to the view checks this first, so it never targets a
 * path no view has.
 *
 * @returns {boolean} True when the devices view exists.
 */
export function isDevicesViewShown(): boolean {
  return Helper.getExposedViewIds().includes("devices") && buildDomainViewConfig("devices") !== null;
}
