import { Helper } from "../Helper";

/**
 * The name the user gave an entity in Home Assistant, if any.
 *
 * Since 2026.11, cards without a `name` show the device name followed by the
 * entity name, which buries the user's own name. Cards take this one as their
 * `name`. An entity the user didn't name returns undefined, so its card keeps
 * Home Assistant's default: names such as "Temperature" need their device name.
 *
 * @param {string} entity_id - The entity.
 * @returns {string | undefined} The name set by the user.
 */
export function getCustomEntityName(entity_id: string): string | undefined {
  return Helper.entities?.[entity_id]?.name?.trim() || undefined;
}
