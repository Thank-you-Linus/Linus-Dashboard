# Hearth

<img src="custom_components/hearth/brand/icon.png" alt="" width="96" align="right">

Hearth is a Home Assistant dashboard that builds itself. It reads the floors, areas, devices and
entities you already have and turns them into a dashboard organised by room and by kind of device. You
don't write any YAML, and a new device shows up in the right room by itself.

Hearth is a fork of [Linus Dashboard](https://github.com/Thank-you-Linus/Linus-Dashboard) by
Thank-you-Linus, which itself started from [Mushroom Strategy](https://github.com/AalianKhan/mushroom-strategy).
It is maintained separately and installs as its own integration. If you used Linus Dashboard, read
[Coming from Linus Dashboard](docs/coming-from-linus-dashboard.md).

## What you get

- **A home view** with the weather, the alarm, the people at home, house-wide chips (lights on, doors
  open, motion, climate, media…) and a card for every room, grouped by floor.
- **A view for every room and floor** with its devices, grouped by kind: lights, climate, covers, media
  and sensors.
- **A view for every kind of device**, such as all the lights or all the covers in the house, by floor
  and room.
- **Security, Devices, Labels and Unavailable views.** The Unavailable view lists what needs fixing.
- **Group entities you can use anywhere**: for every room, floor and the whole house, Hearth creates
  entities such as "all lights", presence, average temperature and "all covers". They work in your
  automations and other dashboards too. See [Group entities](docs/group-entities.md).
- **Your own views**: views from your other dashboards (energy, cameras…) can be shown as extra tabs.
  See [Embedded dashboards](docs/embedded-dashboards.md).

Hearth never changes your areas, devices, entities or other dashboards. It adds a **Hearth** panel to
the sidebar.

## Requirements

- Home Assistant 2025.5 or newer.
- [HACS](https://hacs.xyz/), to install and update Hearth (recommended).
- Areas assigned to your devices. Hearth organises the dashboard by area, and devices without one are
  gathered in an "unassigned" area.

Hearth bundles the custom cards it uses (Mushroom, card-mod, Swipe Card, Stack In Card and Browser Mod's
frontend). If you already installed one of them through HACS, Hearth uses your copy instead of loading
its own. Hearth also loads card-mod with Home Assistant's main page, as card-mod recommends, so you don't
need to list it under `extra_module_url`. After updating card-mod in HACS, restart Home Assistant.

## Install

### With HACS

Hearth is not in the HACS default list, so add it as a custom repository:

1. In Home Assistant, open **HACS**, then **⋮ → Custom repositories**.
2. Enter `https://github.com/flatline-84/Hearth`, choose the type **Integration**, and click **Add**.
3. Search HACS for **Hearth**, open it, and click **Download**.
4. Restart Home Assistant.

To get beta versions, turn on the **Pre-release** switch of Hearth's HACS device: **Settings → Devices &
services → HACS**, open the Hearth device, and enable the switch (it is disabled by default).

### Manually

1. Download `hearth.zip` from the [latest release](https://github.com/flatline-84/Hearth/releases/latest).
2. Unzip it into `config/custom_components/hearth/`, so that `manifest.json` ends up at
   `config/custom_components/hearth/manifest.json`.
3. Restart Home Assistant.

Don't download the repository's source code: it does not contain the built dashboard.

## Set up

1. Go to **Settings → Devices & services → Add integration**, and choose **Hearth**.
2. Click **Submit**. Hearth adds a **Hearth** entry with a fireplace icon to the sidebar.
3. To change what the dashboard shows, go to **Settings → Devices & services → Hearth → Configure**.
   The options are described in [Configuration](docs/configuration.md).

After you change an option, reload the dashboard: use the refresh chip on the home view, or reload the
browser page.

## Common questions

**The Hearth entry isn't in the sidebar.**
Check that the integration is listed under **Settings → Devices & services**, restart Home Assistant,
and reload the browser without its cache (Ctrl+F5, or Cmd+Shift+R on a Mac).

**A device is missing.**
Check that the device has an area, that it isn't excluded in Hearth's options, and that the entity isn't
hidden in Home Assistant. Unavailable entities are still shown, at the end of each list, and are
gathered in the Unavailable view.

**How do I change the order of rooms and floors?**
Hearth uses Home Assistant's order. If your version offers it, use **Reorder** under
**Settings → Areas, labels & zones**, then reload the dashboard.

**Which temperature does a room card show?**
The temperature sensor chosen for that area in Home Assistant (**Settings → Areas, labels & zones**, open
the area, then its settings). Without one, Hearth shows the average of the room's temperature sensors.
Humidity works the same way.

**Can I hide cameras or locks from guests?**
Yes, as a display option: see [Hide from non-admin users](docs/configuration.md#hide-from-non-admin-users).
It is not a security boundary.

**The dashboard shows a timeout or a red error.**
Your browser or the Home Assistant app is probably running an old copy of Hearth. Clear the browser
cache (or the app's cache in your phone's settings), plus any proxy cache such as Cloudflare, then
reload. If the error stays, [open an issue](https://github.com/flatline-84/Hearth/issues) with your Home
Assistant version, your Hearth version, and the error from the browser console.

## Uninstall

1. **Settings → Devices & services → Hearth → ⋮ → Delete.** This removes the panel, Hearth's devices
   and its entities.
2. **Settings → Dashboards → ⋮ → Resources**: delete each resource whose URL starts with `/hearth_files/`.
   If one of your other dashboards uses a card that only Hearth provided, install that card separately
   first.
3. Remove Hearth from HACS, if you installed it from there, and restart Home Assistant.

## Documentation

- [Configuration](docs/configuration.md): every option, exclusions, hiding things from guests, scene
  colours.
- [Group entities](docs/group-entities.md): the room, floor and house entities Hearth creates, and how to
  use them in automations.
- [Embedded dashboards](docs/embedded-dashboards.md): showing views from your other dashboards in Hearth.
- [Coming from Linus Dashboard](docs/coming-from-linus-dashboard.md): moving an existing setup across.
- [Contributing](CONTRIBUTING.md): the development environment, tests and releases.

## Licence and credits

Hearth is released under the [MIT licence](LICENSE). It is built on the work of the Linus Dashboard
contributors, Mushroom Strategy, and the authors of the bundled cards: [Mushroom](https://github.com/piitaya/lovelace-mushroom),
[card-mod](https://github.com/thomasloven/lovelace-card-mod), [Browser Mod](https://github.com/thomasloven/hass-browser_mod),
[Swipe Card](https://github.com/bramkragten/swipe-card) and [Stack In Card](https://github.com/custom-cards/stack-in-card).
