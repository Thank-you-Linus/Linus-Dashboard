import { Helper } from "../Helper";
import { ControllerCard } from "../cards/ControllerCard";
import { DeviceCard } from "../cards/DeviceCard";
import { RefreshChip } from "../chips/RefreshChip";
import { UnavailableChip } from "../chips/UnavailableChip";
import { LovelaceCardConfig, LovelaceViewConfig } from "../types/homeassistant/data/lovelace";
import { LovelaceGridCardConfig } from "../types/homeassistant/lovelace/cards/types";
import { ChipsCardConfig } from "../types/lovelace-mushroom/cards/chips-card";
import { TemplateCardConfig } from "../types/lovelace-mushroom/cards/template-card-config";
import { cards } from "../types/strategy/cards";
import { chips as chipTypes } from "../types/strategy/chips";
import { generic } from "../types/strategy/generic";
import { views } from "../types/strategy/views";
import { getDeviceName, getDevicesAreaName, getDevicesViewTitle, getFloorName } from "../utils";
import { DeviceScopeOptions, getDevicesForScope } from "../utils/deviceSelector";
import { UNDISCLOSED } from "../variables";

import StrategyArea = generic.StrategyArea;
import StrategyDevice = generic.StrategyDevice;

// noinspection JSUnusedGlobalSymbols Class is dynamically imported.
/**
 * Options of the devices view: the strategy view options plus a device scope.
 * Without a scope, the view is the global root tab.
 */
type DevicesViewOptions = views.ViewConfig & Partial<DeviceScopeOptions>;

/**
 * Devices View Class.
 *
 * Lists devices grouped by floor then area. The global view is the root tab
 * `devices`; an area or floor scope gives the subview a DevicesChip navigates
 * to. The devices shown are exactly those of `getDevicesForScope(scope)`: this
 * view adds no filter of its own, so it follows HomeView's visibility.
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
    title: getDevicesViewTitle(),
    icon: "mdi:devices",
    type: "sections",
    subview: false,
  };

  /**
   * Scope of the devices shown.
   *
   * @type {DeviceScopeOptions}
   * @private
   */
  readonly #scope: DeviceScopeOptions;

  /**
   * Class constructor.
   *
   * Only the scope is read from the options (`scope`, `area_slug`, `floor_id`);
   * `scope` defaults to "global".
   *
   * @param {DevicesViewOptions} [options] View options from the strategy.
   * @throws {Error} If the Helper module isn't initialized.
   */
  constructor(options: DevicesViewOptions = {}) {
    if (!Helper.isInitialized()) {
      throw new Error("The Helper module must be initialized before using this one.");
    }

    const { scope = "global", area_slug, floor_id } = options;
    this.#scope = { scope, area_slug, floor_id };

    if (scope === "area") {
      const area = area_slug ? Helper.areas[area_slug] : undefined;
      this.config = { ...this.config, title: getDevicesViewTitle(area ? getDevicesAreaName(area) : area_slug), subview: true };
    } else if (scope === "floor") {
      const floor = Helper.orderedFloors.find(f => f.floor_id === floor_id);
      this.config = { ...this.config, title: getDevicesViewTitle(floor ? getFloorName(floor) : floor_id), subview: true };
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
      const unavailableChip = new UnavailableChip(this.#unavailableChipOptions()).getChip();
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
   * Options of the unavailable chip: the areas of the view's scope, so a scoped
   * view counts its own unavailable entities, not the whole home's.
   *
   * @return {chipTypes.ChipOptions} The chip options; empty for the global scope.
   * @private
   */
  #unavailableChipOptions(): chipTypes.ChipOptions {
    const { scope, area_slug, floor_id } = this.#scope;
    if (scope === "area") return { area_slug: area_slug ?? [] };
    if (scope === "floor") {
      return { area_slug: Helper.orderedFloors.find(floor => floor.floor_id === floor_id)?.areas_slug ?? [] };
    }
    return {};
  }

  /**
   * Create the sections: one grid per floor, one group of device cards per area.
   *
   * @return {Promise<LovelaceGridCardConfig[]>} Promise with the sections.
   */
  async createSectionCards(): Promise<LovelaceGridCardConfig[]> {
    const { scope, area_slug, floor_id } = this.#scope;
    const keptDeviceIds = new Set(getDevicesForScope(this.#scope).map(device => device.id));
    const sections: LovelaceGridCardConfig[] = [];

    for (const floor of Helper.orderedFloors) {
      if (scope === "floor" && floor.floor_id !== floor_id) continue;

      const floorCards: LovelaceCardConfig[] = [];

      for (const areaSlug of floor.areas_slug) {
        if (scope === "area" && areaSlug !== area_slug) continue;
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
      subtitle: getDevicesAreaName(area),
      subtitleIcon: area.area_id === UNDISCLOSED ? "mdi:help-circle" : area.icon ?? "mdi:floor-plan",
      ...(area.area_id !== UNDISCLOSED && { subtitleNavigate: area.slug }),
      showControls: false,
    };

    return [
      ...new ControllerCard(areaTitleOptions, "", area.slug).createCard(),
      // One full-width card per device: two per row truncated the names and the
      // swipe of GroupedCard let a third card overflow on a phone (TK-61 captures).
      ...devices.map(device => ({ ...new DeviceCard(device).getCard(), grid_options: { columns: 12 } })),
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
