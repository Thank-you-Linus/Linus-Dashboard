# Group entities

For every area, every floor and the whole house, Hearth creates group entities, so you don't need
another integration for "all the lights in the kitchen" or "is anyone upstairs". They live on one Hearth
device per area, one per floor and one for the house, with **Hearth** as the manufacturer. You can use
them in automations, scripts and other dashboards like any other entity.

## The entities

`<area>` and `<floor>` are the area and floor IDs from Home Assistant, such as `kitchen` or
`ground_floor`.

| Kind | Room | Floor | Whole house |
|---|---|---|---|
| Presence | `binary_sensor.hearth_presence_detection_area_<area>` | `…_floor_<floor>` | `binary_sensor.hearth_presence_detection_global` |
| Lights | `light.hearth_all_lights_area_<area>` | `…_floor_<floor>` | `light.hearth_all_lights_global` |
| Switches | `switch.hearth_all_switches_area_<area>` | `…_floor_<floor>` | `switch.hearth_all_switches_global` |
| Fans | `fan.hearth_all_fans_area_<area>` | `…_floor_<floor>` | `fan.hearth_all_fans_global` |
| Covers | `cover.hearth_all_covers_area_<area>` | `…_floor_<floor>` | `cover.hearth_all_covers_global` |
| Thermostats | `climate.hearth_all_climates_area_<area>` | `…_floor_<floor>` | `climate.hearth_all_climates_global` |
| Media players | `media_player.hearth_all_media_players_area_<area>` | `…_floor_<floor>` | `media_player.hearth_all_media_players_global` |
| Sirens | `siren.hearth_all_sirens_area_<area>` | `…_floor_<floor>` | `siren.hearth_all_sirens_global` |
| Measurements | `sensor.hearth_temperature_area_<area>` | `…_floor_<floor>` | `sensor.hearth_temperature_global` |
| Unavailable entities | `sensor.hearth_unavailable_area_<area>` | `…_floor_<floor>` | `sensor.hearth_unavailable_global` |

A group only exists where it has members: a room with no fan has no fan group.

- **Covers, media players and binary sensors** also get a group per device class, such as
  `cover.hearth_shutter_area_<area>`, `cover.hearth_garage_…`, `media_player.hearth_tv_…`,
  `media_player.hearth_speaker_…`, `binary_sensor.hearth_door_…` and `binary_sensor.hearth_motion_…`.
- **Measurements** exist for each sensor device class found, such as temperature, humidity and
  illuminance. Each one is the average, sum or minimum of its members, whichever makes sense for that
  device class.
- **Presence** is on when a motion, occupancy or presence sensor in the area is on, or a media player
  there is playing.

Which levels each kind is created at is set in the options: see
[Configuration → Group entities](configuration.md#group-entities). By default, Hearth hides these groups
from voice assistants.

## Controlling a group

The light, switch, fan, cover, climate, media player and siren groups can be controlled, and pass the
command to all their members. A light group takes a brightness, a fan group a speed and a cover group a
position, when its members support it.

A floor group contains its rooms' groups, and the house group contains the floors' groups. If you turn
off a level in the options, the next level up contains the entities directly.

## Attributes

Every group, and every on/off binary sensor group, counts its members:

| Attribute | Meaning |
|---|---|
| `entity_id` | The direct members: entities, or the groups of the level below. |
| `total` | The number of entities underneath, counted once even when two sub-groups share one. |
| `active_count`, `active_entity_ids` | The entities that are on, open, playing or detecting. |
| `unavailable_count`, `unavailable_entity_ids` | The entities that are `unavailable` or `unknown`, or that no longer exist. |
| `icon`, `color` | What the dashboard shows for the group's current state. |

For example, a template sensor for the number of closed shutters on the ground floor:

```jinja
{% set g = 'cover.hearth_shutter_floor_ground_floor' %}
{{ state_attr(g, 'total') - state_attr(g, 'active_count') - state_attr(g, 'unavailable_count') }}
```

Or an automation that turns off every light in the house when the last person leaves:

```yaml
triggers:
  - trigger: state
    entity_id: binary_sensor.hearth_presence_detection_global
    to: "off"
    for: "00:10:00"
actions:
  - action: light.turn_off
    target:
      entity_id: light.hearth_all_lights_global
```
