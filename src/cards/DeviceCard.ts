import { Helper } from "../Helper";
import { SectionBuilder } from "../builders/SectionBuilder";
import { ActionConfig, LovelaceCardConfig, PopupActionConfig } from "../types/homeassistant/data/lovelace";
import { TemplateCardConfig } from "../types/lovelace-mushroom/cards/template-card-config";
import { generic } from "../types/strategy/generic";
import { escapeTemplate, getDeviceName, localizeOr } from "../utils";
import { getDeviceEntityIds } from "../utils/deviceSelector";

import StrategyDevice = generic.StrategyDevice;

const TRANSLATION_PREFIX = "component.linus_dashboard.entity.text";

/**
 * Device Card Class.
 *
 * A card for a whole device. A device has no `entity_id`, so this card does
 * not extend AbstractCard (whose `getCard()` needs one): it is a Mushroom
 * template card with no `entity` key.
 *
 * - tap: a browser_mod popup listing the device's entities flat, plus an
 *   "Open in Home Assistant" card (the hold action is not reachable by keyboard);
 * - hold: opens the device page in Home Assistant.
 *
 * browser_mod is vendored and registered as a resource by the integration
 * (custom_components/linus_dashboard/__init__.py), like for the other popups.
 *
 * Entities are listed flat, not with SectionBuilder.buildHierarchicalEntityCards:
 * a device belongs to one area, so floor/area headings would be redundant, and
 * resolving each entity's own area would split a device across areas.
 *
 * @class
 */
class DeviceCard {
  /**
   * @type {StrategyDevice} The device to create a card for.
   * @private
   */
  readonly #device: StrategyDevice;

  /**
   * Class constructor.
   *
   * @param {StrategyDevice} device The device to create a card for.
   */
  constructor(device: StrategyDevice) {
    this.#device = device;
  }

  /**
   * Path of the device page in Home Assistant.
   *
   * @return {string} The navigation path.
   */
  get devicePath(): string {
    return `/config/devices/device/${this.#device.id}`;
  }

  /**
   * Get the card.
   *
   * @return {TemplateCardConfig} The card configuration.
   */
  getCard(): TemplateCardConfig {
    const entityIds = getDeviceEntityIds(this.#device);
    const entitiesText = entityIds.length === 1
      ? localizeOr(`${TRANSLATION_PREFIX}.devices_view.state.entity`, "entity")
      : localizeOr(`${TRANSLATION_PREFIX}.devices_view.state.entities`, "entities");
    const holdAction: ActionConfig = { action: "navigate", navigation_path: this.devicePath };

    return {
      type: "custom:mushroom-template-card",
      // The name is plain text, never a template (Mushroom renders `primary` as Jinja).
      primary: escapeTemplate(getDeviceName(this.#device)),
      secondary: `${entityIds.length} ${entitiesText}`,
      multiline_secondary: true,
      icon: "mdi:devices",
      icon_color: "purple",
      tap_action: this.#createPopupAction(entityIds),
      hold_action: holdAction,
      double_tap_action: { action: "none" },
    };
  }

  /**
   * Create the popup listing the device's entities.
   *
   * @param {string[]} entityIds The device's entity ids.
   * @return {PopupActionConfig} The popup action.
   * @private
   */
  #createPopupAction(entityIds: string[]): PopupActionConfig {
    const openInHaCard: TemplateCardConfig = {
      type: "custom:mushroom-template-card",
      primary: Helper.localize(`${TRANSLATION_PREFIX}.devices_view.state.open_in_ha`),
      icon: "mdi:open-in-new",
      icon_color: "purple",
      tap_action: {
        action: "fire-dom-event",
        browser_mod: {
          service: "browser_mod.sequence",
          data: {
            // A bare navigate would leave the popup open.
            sequence: [
              { service: "browser_mod.close_popup", data: {} },
              { service: "browser_mod.navigate", data: { path: this.devicePath } },
            ],
          },
        },
      } as PopupActionConfig,
    };

    const entityCards: LovelaceCardConfig[] = entityIds.length
      ? SectionBuilder.buildSection({ entity_ids: entityIds })
      : [{
        type: "custom:mushroom-template-card",
        primary: Helper.localize(`${TRANSLATION_PREFIX}.devices_view.state.no_entities`),
        icon: "mdi:information-outline",
        icon_color: "grey",
      } as TemplateCardConfig];

    return {
      action: "fire-dom-event",
      browser_mod: {
        service: "browser_mod.popup",
        data: {
          title: getDeviceName(this.#device),
          content: {
            type: "vertical-stack",
            cards: [openInHaCard, ...entityCards],
          },
        },
      },
    };
  }
}

export { DeviceCard };
