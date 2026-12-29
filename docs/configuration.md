# Configuration

All of Hearth's options are in **Settings → Devices & services → Hearth → Configure**. The form has
three pages: the main options, the group entities, and the scene colours. After saving, reload the
dashboard to see the change.

## Main options

| Option | What it does | Default |
|---|---|---|
| Alarms to display | Alarm panels shown on the home and security views. | None |
| Weather entity | The weather shown on the home view. | None |
| Hide greeting message | Removes the greeting at the top of the home view. | Off |
| Hide zone/floor groups from voice assistants | Keeps Hearth's room, floor and house group entities out of Google Assistant and Alexa, so a voice command doesn't hit a dozen groups. | On |
| Show lights on room cards | Shows the lights tile on each room card of the home view. | On |
| Always show all devices | In a room, shows every device two per row instead of in a row you scroll sideways. | Off |
| Embedded dashboards | Views from your other dashboards to add as tabs. See [Embedded dashboards](embedded-dashboards.md). | None |

### Leaving things out

These options remove items from the dashboard, and from the group entities Hearth creates:

| Option | Takes |
|---|---|
| Targets to exclude | Entities, devices, areas, floors or labels. Excluding a label also excludes the devices and areas that carry it. |
| Domains to exclude | Whole domains, such as `camera` or `vacuum`. Excluding a domain also stops Hearth from creating that domain's group entities. |
| Device classes to exclude | Device classes, such as `battery` or `signal_strength`. |
| Integrations to exclude | Every entity that comes from an integration. |

Entities you have hidden in Home Assistant are left out without any option.

### Hide from non-admin users

This section hides domains, devices, entities, areas, floors or labels from users who are not
administrators, such as a guest account. For those users, Hearth leaves them out of every view, popup
and chip. It also leaves out any group that contains one of them: if a room has one hidden light, the
room's "all lights" group is hidden too, and chips count only what the user can see. Administrators
still see everything.

This only changes what the dashboard shows. It is **not a security boundary**: a non-admin user can
still reach those entities through the API, the History and Logbook pages, or by typing a URL. Use Home
Assistant's user permissions for real access control.

Views embedded from other dashboards are shown as they are, so leave hidden entities out of them
yourself.

## Group entities

This page chooses, for each kind of group, the levels it is created at: rooms, floors, the whole home,
or none. The kinds are presence, lights, switches, fans, covers, sirens, thermostats, media players,
binary sensors (doors, windows, motion…), measurements (temperature, humidity…) and unavailable
entities.

- Unticking a level deletes those entities from Home Assistant. The next level up then contains the
  entities directly: with no room groups, a floor's thermostat group contains the thermostats
  themselves.
- **Skip groups with a single member** creates no group where it would contain a single entity, such as
  the thermostat group of a room with one thermostat.
- Room cards on the home view use the room presence and "all lights" groups, so keep the room level for
  those two kinds if you want the cards to show them.

What the group entities contain, and how to use them, is in [Group entities](group-entities.md).

## Scene colours

In a room's light popup, each scene chip takes the main colour of the lights the scene turns on. This
works for scenes created in Home Assistant (the scene editor, `scenes.yaml` or `scene.create`) whose
lights are set to a colour or a white temperature, and only for administrator accounts.

Scenes from integrations, such as Philips Hue scenes, don't tell Home Assistant their colours. For those,
choose a colour on this page. A colour you choose always wins over the detected one. To remove it,
select the scene in the list at the bottom of the page.

## Room and floor order

Hearth shows floors and areas in the order Home Assistant lists them. To change it, use **Reorder** in
**Settings → Areas, labels & zones**, if your Home Assistant version has it, then reload the dashboard.
Hearth doesn't sort them by name or floor level.
