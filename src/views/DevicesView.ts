import { Helper } from "../Helper";
import { ControllerCard } from "../cards/ControllerCard";
import { DeviceCard } from "../cards/DeviceCard";
import { GroupedCard } from "../cards/GroupedCard";
import { RefreshChip } from "../chips/RefreshChip";
import { UnavailableChip } from "../chips/UnavailableChip";
import { LovelaceCardConfig, LovelaceViewConfig } from "../types/homeassistant/data/lovelace";
import { LovelaceGridCardConfig } from "../types/homeassistant/lovelace/cards/types";
import { ChipsCardConfig } from "../types/lovelace-mushroom/cards/chips-card";
import { TemplateCardConfig } from "../types/lovelace-mushroom/cards/template-card-config";
import { cards } from "../types/strategy/cards";
import { generic } from "../types/strategy/generic";
import { views } from "../types/strategy/views";
import { getAreaName, getDeviceName, getFloorName, getViewTitle } from "../utils";
import { getDevicesForScope } from "../utils/deviceSelector";
import { UNDISCLOSED } from "../variables";

import StrategyArea = generic.StrategyArea;
import StrategyDevice = generic.StrategyDevice;

// noinspection JSUnusedGlobalSymbols Class is dynamically imported.
/**
 * Devices View Class.
 *
 * Root tab listing every device, grouped by floor then area. The devices shown
 * are exactly those of `getDevicesForScope({ scope: "global" })`: this view adds
 * no filter of its own, so it follows HomeView's visibility.
 *
 * @class
 */
class DevicesView {
  /**
   * Default configuration of the view.
   *
   * @type {views.ViewConfig}
   */
  config: views.ViewConfig = {
    title: getViewTitle("devices", "devices"),
    icon: "mdi:devices",
    type: "sections",
    subview: false,
  };

  /**
   * Class constructor.
   *
   * @param {views.ViewConfig} [_options] View options from the strategy (unused).
   * @throws {Error} If the Helper module isn't initialized.
   */
  constructor(_options?: views.ViewConfig) {
    if (!Helper.isInitialized()) {
      throw new Error("The Helper module must be initialized before using this one.");
    }
  }

  /**
   * Create the badges (chips) to include in the view.
   *
   * @return {Promise<ChipsCardConfig[]>} Promise with chip cards.
   */
  async createSectionBadges(): Promise<ChipsCardConfig[]> {
    const chips: LovelaceCardConfig[] = [];

    try {
      const unavailableChip = new UnavailableChip().getChip();
      if (unavailableChip) chips.push(unavailableChip);
    } catch (e) {
      Helper.logError("An error occurred while creating the unavailable chip!", e);
    }

    try {
      chips.push(new RefreshChip().getChip());
    } catch (e) {
      Helper.logError("An error occurred while creating the refresh chip!", e);
    }

    return chips.map(chip => ({
      type: "custom:mushroom-chips-card",
      alignment: "center",
      chips: [chip],
    }) as ChipsCardConfig);
  }

  /**
   * Create the sections: one grid per floor, one group of device cards per area.
   *
   * @return {Promise<LovelaceGridCardConfig[]>} Promise with the sections.
   */
  async createSectionCards(): Promise<LovelaceGridCardConfig[]> {
    const keptDeviceIds = new Set(getDevicesForScope({ scope: "global" }).map(device => device.id));
    const sections: LovelaceGridCardConfig[] = [];

    for (const floor of Helper.orderedFloors) {
      const floorCards: LovelaceCardConfig[] = [];

      for (const areaSlug of floor.areas_slug) {
        const area = Helper.areas[areaSlug];
        if (!area) continue;
        floorCards.push(...this.#createAreaCards(area, keptDeviceIds));
      }

      if (!floorCards.length) continue;

      // Floor and area "undisclosed" share the same path: no navigation for them.
      const floorTitleOptions: cards.ControllerCardOptions = {
        title: getFloorName(floor),
        titleIcon: floor.icon ?? "mdi:floor-plan",
        ...(floor.floor_id !== UNDISCLOSED && { titleNavigate: floor.floor_id }),
        showControls: false,
      };

      sections.push({
        type: "grid",
        column_span: 1,
        cards: [
          ...new ControllerCard(floorTitleOptions, "", floor.floor_id).createCard(),
          ...floorCards,
        ],
      } as LovelaceGridCardConfig);
    }

    if (!sections.length) {
      sections.push({
        type: "grid",
        column_span: 1,
        cards: [{
          type: "custom:mushroom-template-card",
          primary: Helper.localize("component.linus_dashboard.entity.text.devices_view.state.no_devices"),
          icon: "mdi:devices",
          icon_color: "grey",
        } as TemplateCardConfig],
      } as LovelaceGridCardConfig);
    }

    return sections;
  }

  /**
   * Create the heading and the device cards of an area.
   *
   * @param {StrategyArea} area The area.
   * @param {Set<string>} keptDeviceIds Ids of the devices to show.
   * @return {LovelaceCardConfig[]} The area cards, empty if the area has no device to show.
   * @private
   */
  #createAreaCards(area: StrategyArea, keptDeviceIds: Set<string>): LovelaceCardConfig[] {
    const devices = (area.devices ?? [])
      .filter(deviceId => keptDeviceIds.has(deviceId))
      .map(deviceId => Helper.devices[deviceId])
      .filter((device): device is StrategyDevice => device !== undefined)
      .sort((a, b) => getDeviceName(a).localeCompare(getDeviceName(b)));

    if (!devices.length) return [];

    const areaTitleOptions: cards.ControllerCardOptions = {
      subtitle: getAreaName(area),
      subtitleIcon: area.area_id === UNDISCLOSED ? "mdi:help-circle" : area.icon ?? "mdi:floor-plan",
      ...(area.area_id !== UNDISCLOSED && { subtitleNavigate: area.slug }),
      showControls: false,
    };

    return [
      ...new ControllerCard(areaTitleOptions, "", area.slug).createCard(),
      new GroupedCard(devices.map(device => new DeviceCard(device).getCard())).getCard(),
    ];
  }

  /**
   * Get the complete view configuration.
   *
   * @return {Promise<LovelaceViewConfig>} The complete view configuration.
   */
  async getView(): Promise<LovelaceViewConfig> {
    return {
      ...this.config,
      badges: await this.createSectionBadges(),
      sections: await this.createSectionCards(),
    };
  }
}

export { DevicesView };
