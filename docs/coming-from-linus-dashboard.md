# Coming from Linus Dashboard

Hearth started as a fork of [Linus Dashboard](https://github.com/Thank-you-Linus/Linus-Dashboard) 2.0.2
(December 2026) and works the same way. It is a separate integration with its own domain, `hearth`, so
it doesn't update Linus Dashboard in place. You move across by removing one and setting up the other.
Your options don't carry over, and the group entity IDs change.

## What changes

- **Entity IDs.** Every group entity's ID starts with `hearth_` instead of `linus_dashboard_`, and the
  rest stays the same: `light.linus_dashboard_all_lights_area_kitchen` becomes
  `light.hearth_all_lights_area_kitchen`.
- **Options.** You set them again in Hearth.
- **The panel.** The sidebar entry is called **Hearth**, has a fireplace icon, and opens at `/hearth`.
- **What Hearth added** since the fork:
  - an option to show every device in a room, two per row, instead of in a sideways-scrolling row;
  - a choice of levels (room, floor, house) for each kind of group entity;
  - your own copy of a bundled card, if you installed one through HACS, is used instead of loading a
    second copy.
- **What Hearth removed:** support for Linus Brain and Magic Areas. Hearth no longer shows their room
  state, activity, automatic lighting switches, light and scene settings, or their tiles in the
  settings popup. Their group entities are still left out of Hearth's counts, so if you keep either
  integration installed, nothing is counted twice.

## Move across

1. **Write down your Linus Dashboard options.** Open **Settings → Devices & services → Linus Dashboard
   → Configure**, and take a screenshot of each page.
2. **Find where you use Linus Dashboard's entities.** Search your automations, scripts, template sensors
   and dashboards for `linus_dashboard_`. If you can reach your configuration folder, `grep -r
   linus_dashboard_ /config` lists the YAML files that mention them.
3. **Remove Linus Dashboard.**
   1. **Settings → Devices & services → Linus Dashboard → ⋮ → Delete.**
   2. **Settings → Dashboards → ⋮ → Resources**: delete each resource whose URL starts with
      `/linus_dashboard_files/`.
   3. If `configuration.yaml` lists `/linus_dashboard_files/` URLs under `frontend:` →
      `extra_module_url:`, remove them. Home Assistant would keep trying to load them.
   4. Remove Linus Dashboard from HACS, if you installed it from there.
4. **Install Hearth** and add the integration: see [Install](../README.md#install) and
   [Set up](../README.md#set-up). Restart Home Assistant when asked.
5. **Set your options again** from your screenshots, in **Settings → Devices & services → Hearth →
   Configure**.
6. **Update your automations and dashboards**: replace `linus_dashboard_` with `hearth_` in every place
   you found in step 2.

Removing Linus Dashboard first is the simplest route. The two can be installed side by side, but you
would then get two copies of every group entity and two sidebar panels until you remove one.
