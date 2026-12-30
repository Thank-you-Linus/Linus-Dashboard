import { HomeAssistant } from "../types/homeassistant/types";
import { Helper } from "../Helper";

/**
 * The result of resolving one of Hearth's group entities.
 */
export interface EntityResolution {
  /** The resolved entity ID, or null if Hearth has no such entity. */
  entity_id: string | null;
  /** Always "native": every resolved entity is one of Hearth's own. */
  source: "native";
}

/**
 * Finds Hearth's own group entities for an area or a floor.
 *
 * The backend names area-scope entities after the registry's area_id
 * (`light.hearth_all_lights_area_{area_id}`), while the frontend indexes areas
 * by a slug derived from the area name. The two differ as soon as an area is
 * renamed or has a non-ASCII name, so every area lookup goes through
 * `areaKey`. Floors are keyed by floor_id on both sides.
 */
export class EntityResolver {
  constructor(private hass: HomeAssistant) {}

  /**
   * The area_id for an area slug, or undefined for an unknown slug.
   *
   * Callers give up on undefined rather than fall back to the slug: two areas
   * can be each other's rename, so a slug fallback could return another room's
   * group entity as a control target.
   */
  private areaKey(area_slug: string): string | undefined {
    return Helper.getAreaIdBySlug(area_slug);
  }

  private existing(entity_id: string): EntityResolution {
    return { entity_id: this.hass.states[entity_id] ? entity_id : null, source: "native" };
  }

  /** The presence group of an area: binary_sensor.hearth_presence_detection_area_{area_id}. */
  resolvePresenceSensor(area_slug: string): EntityResolution {
    const area_id = this.areaKey(area_slug);
    if (!area_id) return { entity_id: null, source: "native" };
    return this.existing(`binary_sensor.hearth_presence_detection_area_${area_id}`);
  }

  /** The presence group of a floor: binary_sensor.hearth_presence_detection_floor_{floor_id}. */
  resolvePresenceSensorForFloor(floor_slug: string): EntityResolution {
    return this.existing(`binary_sensor.hearth_presence_detection_floor_${floor_slug}`);
  }

  /** The all-lights group of an area: light.hearth_all_lights_area_{area_id}. */
  resolveAllLights(area_slug: string): EntityResolution {
    const area_id = this.areaKey(area_slug);
    if (!area_id) return { entity_id: null, source: "native" };
    return this.existing(`light.hearth_all_lights_area_${area_id}`);
  }

  /** The all-lights group of a floor: light.hearth_all_lights_floor_{floor_id}. */
  resolveAllLightsForFloor(floor_slug: string): EntityResolution {
    return this.existing(`light.hearth_all_lights_floor_${floor_slug}`);
  }

  /**
   * Another area-scope group, such as switch.hearth_all_switches_area_{area_id}.
   *
   * @param domain - The group's domain, e.g. "switch"
   * @param groupSlug - The slug its platform uses, e.g. "all_switches"
   * @param area_slug - The area slug
   */
  resolveGroupEntity(domain: string, groupSlug: string, area_slug: string): EntityResolution {
    const area_id = this.areaKey(area_slug);
    if (!area_id) return { entity_id: null, source: "native" };
    return this.existing(`${domain}.hearth_${groupSlug}_area_${area_id}`);
  }
}
