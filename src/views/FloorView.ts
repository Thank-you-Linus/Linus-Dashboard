import { Helper } from "../Helper";
import { views } from "../types/strategy/views";
import { ChipsCardConfig } from "../types/lovelace-mushroom/cards/chips-card";
import { LovelaceGridCardConfig, StackCardConfig } from "../types/homeassistant/lovelace/cards/types";
import { TemplateCardConfig } from "../types/lovelace-mushroom/cards/template-card-config";
import { LovelaceViewConfig } from "../types/homeassistant/data/lovelace";
import { generic } from "../types/strategy/generic";
import { AREA_EXPOSED_CHIPS } from "../variables";
import { LovelaceChipConfig } from "../types/lovelace-mushroom/utils/lovelace/chip/types";
import { RefreshChip } from "../chips/RefreshChip";
import { DevicesChip } from "../chips/DevicesChip";
import { createFloorScopeChips, processEntitiesForAreaOrFloorView } from "../utils";

import StrategyFloor = generic.StrategyFloor;

// noinspection JSUnusedGlobalSymbols Class is dynamically imported.
/**
 * Floor View Class.
 *
 * Used to create a Floor view.
 *
 * @class FloorView
 */
class FloorView {
  /**
   * Default configuration of the view.
   *
   * @type {views.ViewConfig}
   * @private
   */
  config: views.ViewConfig = {
    icon: "mdi:home-assistant",
    type: "sections",
    subview: true,
  };

  /**
   * Default configuration of the view.
   *
   * @type {StrategyFloor}
   * @private
   */
  floor: StrategyFloor;

  /**
   * Class constructor.
   *
   * @param {views.ViewConfig} [options={}] Options for the view.
   */
  constructor(floor: StrategyFloor, options: views.ViewConfig = {}) {
    this.floor = floor;
    this.config = { ...this.config, ...options };
  }

  /**
   * Create the chips to include in the view.
   *
   * @return {Promise<(StackCardConfig | TemplateCardConfig | ChipsCardConfig)[]>} Promise a View Card array.
   * @override
   */
  async createSectionBadges(): Promise<(StackCardConfig | TemplateCardConfig | ChipsCardConfig)[]> {
    if (Helper.strategyOptions.home_view.hidden.includes("chips")) {
      return [];
    }

    const chips: LovelaceChipConfig[] = [];

    // Domain aggregate chips with floor scope (shows only entities on this floor)
    const floorChips = createFloorScopeChips(AREA_EXPOSED_CHIPS, this.floor.floor_id, {
      show_content: true
    });
    chips.push(...floorChips);

    // Devices chip - shows the floor's device count with a link to its devices view
    try {
      const devicesChipConfig = new DevicesChip({ scope: "floor", floor_id: this.floor.floor_id }).getChip();
      if ((devicesChipConfig as any).icon) chips.push(devicesChipConfig);
    } catch (e) {
      Helper.logError("An error occurred while creating the devices chip!", e);
    }

    // Refresh chip - allows manual refresh of registries
    const refreshChip = new RefreshChip();
    chips.push(refreshChip.getChip());

    return chips.map(chip => ({
      type: "custom:mushroom-chips-card",
      alignment: "center",
      chips: [chip],
    }));
  }

  /**
   * Create the cards to include in the view.
   *
   * @return {Promise<LovelaceGridCardConfig[]>} Promise a View Card array.
   * @override
   */
  async createSectionCards(): Promise<LovelaceGridCardConfig[]> {
    return processEntitiesForAreaOrFloorView({ floor: this.floor });
  }

  /**
   * Get a view object.
   *
   * The view includes the cards which are created by method createSectionCards().
   *
   * @returns {Promise<LovelaceViewConfig>} The view object.
   */
  async getView(): Promise<LovelaceViewConfig> {
    return {
      ...this.config,
      badges: await this.createSectionBadges(),
      sections: await this.createSectionCards(),
    };
  }

}

export { FloorView };
