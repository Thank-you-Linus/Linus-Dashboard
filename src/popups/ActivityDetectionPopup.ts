import { Helper } from "../Helper";
import { PopupActionConfig } from "../types/homeassistant/data/lovelace";
import { MEDIA_SCREEN_CLASSES, MEDIA_SCREEN_INACTIVE_STATES } from "../variables";
import { getCustomEntityName } from "../utils/entityName";

import { AbstractPopup } from "./AbstractPopup";

// noinspection JSUnusedGlobalSymbols Class is dynamically imported.
/**
 * Activity Detection Popup class.
 *
 * Shows activity detection information with activity history graph and presence sensors.
 * 
 * POPUP STRUCTURE (designed to help understand room activity):
 * 1. STATUS CHIPS: brightness and presence
 * 2. HISTORY: a 24-hour graph of the area's presence group
 * 3. SENSORS LIST: all presence sensors, active first
 * 
 * =============================================================================
 * FUTURE ENHANCEMENTS IDEAS (for AI-assisted development):
 * =============================================================================
 * 
 * 🚀 PRIORITY 1 - Timeline Visuelle
 * ----------------------------------
 * Replace simple history graph with annotated timeline:
 * 
 * Example:
 *   08:00 ━━━ Occupied (Motion + TV playing)
 *   09:30 ━━━ Empty
 *   12:15 ━━━ Movement (Kitchen sensor)
 *   13:00 ━━━ Occupied (Desk sensor)
 * 
 * Implementation ideas:
 * - Custom card with vertical timeline
 * - Show sensor type icons (motion/occupancy/presence/media)
 * - Color-coded by state (green=occupied, orange=movement, grey=empty)
 * - Click on event to see details
 * 
 * Value: Better understanding of what happened during the day
 * 
 * 
 * 🧠 PRIORITY 2 - Insights Automatiques
 * --------------------------------------
 * Add "Insights" section that analyzes patterns automatically:
 * 
 * Examples:
 * - "This room is most active in the morning (8-10am)"
 * - "Average occupancy: 3.2 hours/day"
 * - "Sensor 'Motion Kitchen' triggered 47 times today"
 * - "Unusual activity detected at 2:34 AM"
 * 
 * Implementation ideas:
 * - Analyze 7-day history to detect patterns
 * - Calculate statistics (avg occupancy, peak hours, sensor frequency)
 * - Detect anomalies (activity at unusual times)
 * - Display as markdown cards with icons
 * 
 * Value: Transform raw data into actionable information
 * 
 * 
 * 💡 PRIORITY 3 - Suggestions d'Automatisations
 * -----------------------------------------------
 * Detect patterns and suggest automations:
 * 
 * Examples:
 * - "💡 This room is occupied every weekday 8-9am"
 *   → Suggested automation: Turn on lights automatically
 * 
 * - "🌡️ Temperature drops when room is empty"
 *   → Suggested automation: Lower heating when unoccupied
 * 
 * Implementation ideas:
 * - Pattern detection engine (daily/weekly schedules)
 * - Cross-reference with other entities (lights, climate)
 * - Generate automation YAML snippet
 * - One-click "Create automation" button
 * 
 * Value: Proactive help to optimize smart home
 * 
 * 
 * 📊 PRIORITY 4 - Contextual comparison
 * -------------------------------------------
 * Compare with other days/rooms:
 * 
 * Examples:
 * - "Today: 4.5h occupied | Yesterday: 6.2h | Average: 5.8h"
 * - "Living room is 2x more active than bedroom"
 * - Sparkline graphs showing trends over 7 days
 * 
 * Implementation ideas:
 * - Store daily statistics in recorder
 * - Mini-charts (sparklines) for quick comparison
 * - Percentage comparison (+/- vs average)
 * 
 * Value: Put data in context
 * 
 * 
 * ⚠️ PRIORITY 5 - Alertes & Anomalies
 * ------------------------------------
 * Signal unusual behaviors:
 * 
 * Examples:
 * - "⚠️ Motion detected at 3:24 AM (unusual time)"
 * - "ℹ️ No activity for 48 hours (vacation mode?)"
 * - "🔥 Room occupied for 12+ hours (forgot to leave?)"
 * 
 * Implementation ideas:
 * - Define "normal" patterns from history
 * - Alert when deviating significantly
 * - Severity levels (info/warning/critical)
 * - Push notifications integration
 * 
 * Value: Security and awareness
 * 
 * 
 * 🏠 PRIORITY 6 - Multi-room comparison
 * ----------------------------------------------
 * Consolidated view of all rooms:
 * 
 * Example:
 *   Living Room: ████████░░ 80% active
 *   Kitchen:     ██████░░░░ 60% active
 *   Bedroom:     ███░░░░░░░ 30% active
 * 
 * Implementation ideas:
 * - New popup from home view
 * - Horizontal bar chart for all areas
 * - Click area to drill down to details
 * - Filter by floor/zone
 * 
 * Value: Overview of activity across entire home
 * 
 * =============================================================================
 */
class ActivityDetectionPopup extends AbstractPopup {

    getDefaultConfig(area_slug: string): PopupActionConfig {

        const resolver = Helper.entityResolver;

        const presenceSensorResolution = resolver.resolvePresenceSensor(area_slug);
        const presenceSensorEntity = presenceSensorResolution.entity_id;

        // Get all presence-related entities in the area
        const motion_entities = Helper.getEntityIds({
            domain: "binary_sensor",
            device_class: "motion",
            area_slug
        });
        const occupancy_entities = Helper.getEntityIds({
            domain: "binary_sensor",
            device_class: "occupancy",
            area_slug
        });
        const presence_entities = Helper.getEntityIds({
            domain: "binary_sensor",
            device_class: "presence",
            area_slug
        });
        const media_player_entities = Helper.getEntityIds({
            domain: "media_player",
            area_slug
        });

        // Members of Hearth's presence group for the area, if it exists: an
        // OR-gate over motion/presence/occupancy/media, so its member list
        // also catches entities the device_class filters above miss.
        // Reuse the sensor already resolved above rather than rebuilding its
        // entity_id here: the backend names it from the area_id, which the
        // resolver knows how to derive from the slug (they diverge on a
        // renamed or non-ASCII named area).
        const presenceGroupState = presenceSensorEntity
            ? Helper.getEntityState(presenceSensorEntity)
            : undefined;
        const groupMemberEntities: string[] = [];

        if (presenceGroupState?.attributes?.entity_id) {
            // Add group members to the list
            const members = presenceGroupState.attributes.entity_id;
            if (Array.isArray(members)) {
                groupMemberEntities.push(...members);
            }
        }

        // Combine all entities and remove duplicates
        // Group members are included to ensure all presence sensors appear
        // even if they don't match the standard device_class filters
        const allPresenceEntities = [
            ...motion_entities,
            ...occupancy_entities,
            ...presence_entities,
            ...media_player_entities,
            ...groupMemberEntities
        ].filter((entity, index, self) => self.indexOf(entity) === index); // Remove duplicates

        const area = Helper.areas[area_slug];
        const areaName = area?.name || area_slug;

        const cards: any[] = [];

        // === UNIVERSAL STATUS OVERVIEW (Top of Popup - Compact Chips) ===
        const statusChips: any[] = [];

        // Chip 1: brightness, from sun.sun
        const darkLabel = Helper.localize("component.hearth.entity.text.activity_detection_popup.state.dark");
        const brightLabel = Helper.localize("component.hearth.entity.text.activity_detection_popup.state.bright");
        statusChips.push({
            type: "template",
            icon: `{{ 'mdi:weather-night' if is_state('sun.sun', 'below_horizon') else 'mdi:white-balance-sunny' }}`,
            icon_color: `{{ 'indigo' if is_state('sun.sun', 'below_horizon') else 'amber' }}`,
            content: `{{ '${darkLabel}' if is_state('sun.sun', 'below_horizon') else '${brightLabel}' }}`,
            entity: "sun.sun",
            tap_action: { action: "more-info", entity: "sun.sun" }
        });

        // Chip 2: the area's presence group
        if (presenceSensorEntity) {
            const presenceLabel = Helper.localize("component.hearth.entity.text.activity_detection_popup.state.presence");
            statusChips.push({
                type: "template",
                entity: presenceSensorEntity,
                content: `${presenceLabel}`,
                icon: `{{ state_attr('${presenceSensorEntity}', 'icon') or 'mdi:home-search' }}`,
                icon_color: `{{ 'red' if is_state('${presenceSensorEntity}', 'on') else 'grey' }}`,
                tap_action: { action: "more-info", entity: presenceSensorEntity }
            });
        }

        // Add mushroom chips card for compact status display
        cards.push({
            type: "custom:mushroom-chips-card",
            alignment: "center",
            chips: statusChips
        });

        // === HISTORY SECTION ===
        if (presenceSensorEntity) {
            cards.push({
                type: "custom:mushroom-title-card",
                title: Helper.localize("component.hearth.entity.text.activity_detection_popup.state.history_title"),
                subtitle: Helper.localize("component.hearth.entity.text.activity_detection_popup.state.history_subtitle")
            });

            const historyEntities: any[] = [];

            if (presenceSensorEntity) {
                historyEntities.push({
                    entity: presenceSensorEntity,
                    name: Helper.localize("component.hearth.entity.text.activity_detection_popup.state.presence")
                });
            }

            cards.push({
                type: "history-graph",
                entities: historyEntities,
                hours_to_show: 24,
                refresh_interval: 60
            });
        }

        // Count total sensors (excluding the group entity itself)
        const sensorCount = allPresenceEntities.filter(e => e !== presenceSensorEntity).length;

        // === PRESENCE SENSORS SECTION (ALWAYS visible) ===
        cards.push({
            type: "custom:mushroom-title-card",
            title: Helper.localize("component.hearth.entity.text.activity_detection_popup.state.sensors_title"),
            subtitle: sensorCount > 0 ? `${sensorCount} sensor${sensorCount !== 1 ? 's' : ''}` : Helper.localize("component.hearth.entity.text.activity_detection_popup.state.no_sensors_title")
        });

        if (allPresenceEntities.length > 0) {
            // Helper function to check if entity is active
            const isEntityActive = (entity: string): boolean => {
                const state = Helper.getEntityState(entity);
                if (!state) return false;

                // Media players: screen devices active when not off/standby, audio only when playing
                if (entity.startsWith('media_player.')) {
                    const deviceClass = state.attributes?.device_class as string | undefined;
                    if (deviceClass && (MEDIA_SCREEN_CLASSES as readonly string[]).includes(deviceClass)) {
                        return !(MEDIA_SCREEN_INACTIVE_STATES as readonly string[]).includes(state.state);
                    }
                    return state.state === 'playing';
                }

                // Binary sensors: on state is active
                return state.state === 'on';
            };

            // Sort by state (active first) then by last changed (most recent first)
            const sortedEntities = allPresenceEntities
                .filter(e => e !== presenceSensorEntity) // Exclude the group itself
                .sort((a, b) => {
                    const aState = Helper.getEntityState(a);
                    const bState = Helper.getEntityState(b);
                    const aActive = isEntityActive(a);
                    const bActive = isEntityActive(b);

                    // First sort by state (active before inactive)
                    if (aActive && !bActive) return -1;
                    if (!aActive && bActive) return 1;

                    // Then by last changed
                    const lastChangeA = new Date(aState?.last_changed || 0).getTime();
                    const lastChangeB = new Date(bState?.last_changed || 0).getTime();
                    return lastChangeB - lastChangeA;
                });

            // Add entity cards for each sensor (compact)
            // tile card: auto-resolves entity icon + applies color reactively (colored=active, grey=inactive)
            sortedEntities.forEach(entity => {
                const isMediaPlayer = entity.startsWith('media_player.');

                cards.push({
                    type: "tile",
                    entity: entity,
                    name: getCustomEntityName(entity),
                    color: isMediaPlayer ? "blue" : "red",
                    state_content: "last-changed",
                    card_mod: {
                        style: "ha-card { box-shadow: none; margin: 2px 0; }"
                    }
                });
            });
        }

        // Add explanatory text about auto-detection criteria
        // This appears AFTER the sensor list but BEFORE the "Add sensors" button
        const explanationText = Helper.localize("component.hearth.entity.text.activity_detection_popup.state.auto_detection_criteria");

        cards.push({
            type: "markdown",
            content: explanationText,
            card_mod: {
                style: `
                    ha-card {
                        box-shadow: none;
                        padding: 12px 16px;
                        background: rgba(var(--rgb-info-color), 0.1);
                        border-left: 3px solid rgba(var(--rgb-info-color), 0.6);
                        margin-top: ${allPresenceEntities.length > 0 ? '8px' : '0'};
                        margin-bottom: 8px;
                    }
                `
            }
        });

        // Always show "Add sensors" card with consistent message
        // The button opens the entities page for assigning entities to this area
        const addSensorMessage = Helper.localize("component.hearth.entity.text.activity_detection_popup.state.manage_area_entities");

        cards.push({
            type: "custom:mushroom-template-card",
            primary: addSensorMessage,
            icon: "mdi:plus-circle-outline",
            icon_color: "blue",
            layout: "horizontal",
            tap_action: {
                action: "navigate",
                navigation_path: `/config/entities?area=${area_slug}`
            },
            card_mod: {
                style: `
                    ha-card { 
                        box-shadow: none;
                        background: rgba(var(--rgb-primary-color), 0.05);
                        cursor: pointer;
                        margin-top: ${allPresenceEntities.length > 0 ? '8px' : '0'};
                    }
                    ha-card:hover {
                        background: rgba(var(--rgb-primary-color), 0.1);
                    }
                `
            }
        });

        return {
            action: "fire-dom-event",
            browser_mod: {
                service: "browser_mod.popup",
                data: {
                    title: `${areaName} - ${Helper.localize("component.hearth.entity.text.activity_detection_popup.state.popup_title")}`,
                    initial_style: "classic",
                    content: {
                        type: "vertical-stack",
                        cards: cards
                    }
                }
            }
        };
    }

    /**
     * Class Constructor.
     *
     * @param {string} area_slug The area slug.
     */
    constructor(area_slug: string) {
        super();

        this.config = this.getDefaultConfig(area_slug);
    }
}

export { ActivityDetectionPopup };
