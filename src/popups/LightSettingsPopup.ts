import { Helper } from "../Helper";
import { PopupActionConfig } from "../types/homeassistant/data/lovelace";
import { slugify } from "../utils";
import { MAGIC_AREAS_DOMAIN } from "../variables";

import { AbstractPopup } from "./AbstractPopup";


// noinspection JSUnusedGlobalSymbols Class is dynamically imported.
/**
 * Light Chip class.
 *
 * Used to create a chip to indicate how many lights are on and to turn all off.
 */
class LightSettings extends AbstractPopup {

  getDefaultConfig(device: any): PopupActionConfig {

    // Resolve full MA device if only slug was provided (from ControllerCard extraControls)
    const hasEntities = device?.entities && Object.keys(device.entities).length > 0;
    const effectiveDevice = (!hasEntities && device?.slug)
      ? Helper.magicAreasDevices[device.slug] || device
      : device;

    const { aggregate_illuminance, adaptive_lighting_range, minimum_brightness, maximum_brightness, maximum_lighting_level } = effectiveDevice?.entities ?? {}

    const device_slug = slugify(effectiveDevice?.name ?? effectiveDevice?.slug ?? "")

    const OPTIONS_ADAPTIVE_LIGHTING_RANGE = {
      "": 1,
      "Small": 10,
      "Medium": 25,
      "Large": 50,
      "Extra large": 100,
    } as Record<string, number>

    const adaptive_lighting_range_state = Helper.getEntityState(adaptive_lighting_range?.entity_id)?.state
    const adaptive_lighting_entity = Helper.getEntityState(`switch.adaptive_lighting_${device_slug}`)

    return {
      action: "fire-dom-event",
      browser_mod: {
        service: "browser_mod.popup",
        data: {
          title: Helper.localize("component.hearth.entity.text.light_settings_popup.name"),
          content: {
            type: "vertical-stack",
            cards: [
              adaptive_lighting_entity ? {
                type: "horizontal-stack",
                cards: [
                  {
                    type: "tile",
                    entity: `switch.adaptive_lighting_${device_slug}`,
                    vertical: "true",
                  },
                  {
                    type: "tile",
                    entity: `switch.adaptive_lighting_adapt_brightness_${device_slug}`,
                    vertical: "true",
                  },
                  {
                    type: "tile",
                    entity: `switch.adaptive_lighting_adapt_color_${device_slug}`,
                    vertical: "true",
                  },
                  {
                    type: "tile",
                    entity: `switch.adaptive_lighting_sleep_mode_${device_slug}`,
                    vertical: "true",
                  }
                ]
              } : false,
              adaptive_lighting_range?.entity_id ? {
                type: "custom:mushroom-select-card",
                entity: adaptive_lighting_range?.entity_id,
                secondary_info: "last-changed",
                icon_color: "blue",
              } : false,
              maximum_lighting_level?.entity_id ? {
                type: "horizontal-stack",
                cards: [
                  {
                    type: "custom:mushroom-number-card",
                    entity: maximum_lighting_level?.entity_id,
                    icon_color: "red",
                    card_mod: {
                      style: `
                          :host {
                            --mush-control-height: 20px;
                          }
                        `
                    }
                  },
                  {
                    type: "custom:mushroom-template-card",
                    primary: "Utiliser la valeur actuelle",
                    icon: "mdi:pencil",
                    layout: "vertical",
                    tap_action: {
                      action: "call-service",
                      service: `${MAGIC_AREAS_DOMAIN}.area_lux_for_lighting_max`,
                      data: {
                        area: effectiveDevice?.name || effectiveDevice?.slug
                      }
                    },
                  },
                ],
              } : false,
              minimum_brightness?.entity_id ? {
                type: "custom:mushroom-number-card",
                entity: minimum_brightness?.entity_id,
                icon_color: "green",
                card_mod: {
                  style: ":host {--mush-control-height: 10px;}"
                }
              } : false,
              maximum_brightness?.entity_id ? {
                type: "custom:mushroom-number-card",
                entity: maximum_brightness?.entity_id,
                icon_color: "green",
                card_mod: {
                  style: ":host {--mush-control-height: 10px;}"
                }
              } : false,
              (aggregate_illuminance?.entity_id &&
                adaptive_lighting_range?.entity_id &&
                maximum_lighting_level?.entity_id)
                ? {
                  type: "custom:apexcharts-card",
                  graph_span: "15h",
                  header: {
                    show: true,
                    title: Helper.localize("component.hearth.entity.text.light_settings_popup.state.brightness_by_time"),
                    show_states: true,
                    colorize_states: true
                  },
                  yaxis: [
                    {
                      id: "illuminance",
                      min: 0,
                      apex_config: {
                        tickAmount: 4
                      }
                    },
                    {
                      id: "brightness",
                      opposite: true,
                      min: 0,
                      max: 100,
                      apex_config: {
                        tickAmount: 4
                      }
                    }
                  ],
                  series: [
                    (aggregate_illuminance?.entity_id ? {
                      entity: aggregate_illuminance?.entity_id,
                      yaxis_id: "illuminance",
                      color: "orange",
                      name: Helper.localize("component.hearth.entity.text.light_settings_popup.state.ambient_illuminance"),
                      type: "line",
                      group_by: {
                        func: "last",
                        duration: "30m"
                      }
                    } : undefined),
                    {
                      entity: adaptive_lighting_range?.entity_id,
                      type: "area",
                      yaxis_id: "illuminance",
                      show: {
                        in_header: false
                      },
                      color: "blue",
                      name: Helper.localize("component.hearth.entity.text.light_settings_popup.state.adaptive_zone"),
                      unit: "lx",
                      transform: `return parseInt(hass.states['${maximum_lighting_level?.entity_id}'].state) + ${OPTIONS_ADAPTIVE_LIGHTING_RANGE[adaptive_lighting_range_state]};`,
                      group_by: {
                        func: "last",
                      }
                    },
                    {
                      entity: maximum_lighting_level?.entity_id,
                      type: "area",
                      yaxis_id: "illuminance",
                      name: Helper.localize("component.hearth.entity.text.light_settings_popup.state.full_brightness_zone"),
                      color: "red",
                      show: {
                        in_header: false
                      },
                      group_by: {
                        func: "last",
                      }
                    },
                  ].filter(Boolean)
                } : false,
            ].filter(Boolean)
          }
        }
      }
    }
  }

  /**
   * Class Constructor.
   *
   * @param {PopupActionConfig} options The chip options.
   */
  constructor(device: any) {
    super();

    const defaultConfig = this.getDefaultConfig(device)

    this.config = Object.assign(this.config, defaultConfig);

  }
}

export { LightSettings };
