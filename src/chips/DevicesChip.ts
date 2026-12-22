import { TemplateChipConfig } from "../types/lovelace-mushroom/utils/lovelace/chip/types";
import { navigateTo } from "../utils";
import { DeviceScopeOptions, devicesViewPath, getDevicesForScope } from "../utils/deviceSelector";

import { AbstractChip } from "./AbstractChip";

/**
 * Devices Chip class.
 *
 * Shows the number of devices of a scope (global, floor or area) and navigates
 * to the devices view of that scope. The count is static, like TagsChip: the
 * device registry has no state to template on; the RefreshChip regenerates it.
 *
 * With no device in the scope, the chip follows TagsChip's empty contract
 * (`icon: ""`, `tap_action: { action: "none" }`): callers skip it on its icon.
 */
class DevicesChip extends AbstractChip {
  /**
   * Class Constructor.
   *
   * @param {DeviceScopeOptions} options Scope of the devices to count.
   */
  constructor(options: DeviceScopeOptions) {
    super();

    const count = getDevicesForScope(options).length;

    if (count === 0) {
      this.config = {
        type: "template",
        icon: "",
        content: "",
        tap_action: { action: "none" },
      } as TemplateChipConfig;
      return;
    }

    const id = options.scope === "area" ? options.area_slug : options.scope === "floor" ? options.floor_id : undefined;

    this.config = {
      type: "template",
      icon: "mdi:devices",
      icon_color: "purple",
      content: String(count),
      tap_action: navigateTo(devicesViewPath(options.scope, id)),
    } as TemplateChipConfig;
  }
}

export { DevicesChip };
