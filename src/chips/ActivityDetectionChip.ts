import { Helper } from "../Helper";
import { LovelaceChipConfig } from "../types/lovelace-mushroom/utils/lovelace/chip/types";
import { ActivityDetectionPopup } from "../popups/ActivityDetectionPopup";

import { AbstractChip } from "./AbstractChip";

// noinspection JSUnusedGlobalSymbols Class is dynamically imported.
/**
 * Activity Detection Chip class.
 *
 * Shows the area's presence group (binary_sensor.hearth_presence_detection_area_X),
 * or a static icon when the area has none.
 */
class ActivityDetectionChip extends AbstractChip {

  getDefaultConfig({ area_slug }: { area_slug: string }): LovelaceChipConfig {

    const resolver = Helper.entityResolver;

    const presenceSensorEntity = resolver.resolvePresenceSensor(area_slug).entity_id;
    if (presenceSensorEntity) {
      return {
        type: "entity",
        entity: presenceSensorEntity,
        content_info: "none",
        tap_action: new ActivityDetectionPopup(area_slug).getPopup(),
      };
    }

    // No presence group for this area: static icon.
    return {
      type: "template",
      icon: "mdi:home-search",
      icon_color: "grey",
      content: "",
      tap_action: new ActivityDetectionPopup(area_slug).getPopup(),
    };
  }

  /**
   * Class Constructor.
   *
   * @param {string} area_slug The area slug.
   */
  constructor({ area_slug }: { area_slug: string }) {
    super();

    const defaultConfig = this.getDefaultConfig({ area_slug });

    this.config = Object.assign(this.config, defaultConfig);
  }
}

export { ActivityDetectionChip };
