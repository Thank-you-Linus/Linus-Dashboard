# Architecture

Hearth is a Home Assistant integration (Python) and a dashboard strategy (TypeScript). The integration
runs in Home Assistant; the strategy runs in the browser and turns the registries into a dashboard each
time it opens. They are released together, and the frontend checks that its version matches the
integration's.

## The integration: `custom_components/hearth/`

When the config entry loads, `__init__.py`:

1. serves `www/` at `/hearth_files/www/` (once per Home Assistant run: aiohttp routes can't be removed);
2. adds the bundled cards and `hearth-strategy.js` to the Lovelace resources, with the version as a
   cache-busting query string, and skips a bundled card the user already installed from HACS. card-mod
   is also added to the frontend's extra modules, at the same URL, so that it loads early;
3. registers the **Hearth** panel: a YAML-mode dashboard whose only content is
   `strategy: custom:hearth-strategy` (`lovelace/ui-lovelace.yaml`);
4. sets up the platforms that create the group entities;
5. answers `hearth/get_config`, the WebSocket call the frontend makes for the options (exclusions,
   embedded views, entities hidden from this user, scene colours…).

| Module | Role |
|---|---|
| `config_flow.py` | The setup step and the three options pages. |
| `entity_group.py` | Scans the registries and builds the area → floor → house nesting that every group platform uses. |
| `light.py`, `switch.py`, `fan.py`, `cover.py`, `climate.py`, `media_player.py`, `siren.py` | One group entity platform per domain. |
| `binary_sensor.py` | The presence groups and the per-device-class binary sensor groups. |
| `sensor.py`, `aggregate.py` | Measurement groups (average, sum or minimum) and the unavailable-entity counters. |
| `group_manager.py` | Keeps group members up to date as entities come and go, starting once Home Assistant has finished starting. |
| `registry_cleanup.py` | Removes group entities and devices that are no longer built. |
| `non_admin.py` | Works out which entities a non-admin user must not see. |
| `utils.py` | Lovelace resource registration. |

## The strategy: `src/`

Home Assistant calls two static methods of the `ll-strategy-hearth-strategy` element defined in
`hearth-strategy.ts`:

- **`generateDashboard`** runs once when the dashboard opens. `Helper.initialize` fetches the entity,
  device, area, floor and label registries, the icons and `hearth/get_config`, applies the exclusions,
  and indexes everything by area, floor and domain. The method then returns the list of views: home,
  security, devices, labels, one per domain, one per area and floor, unavailable, and any embedded
  views.
- **`generateView`** runs for each view as it is shown. It instantiates the view class, which builds the
  view's cards and chips.

| Folder | Contents |
|---|---|
| `views/` | One class per kind of view: `HomeView`, `AreaView`, `FloorView`, `AggregateView` and `StandardDomainView` (the per-domain views), `SecurityView`, `DevicesView`, `TagsView`, `UnavailableView`. |
| `cards/` | Card builders, mostly one per domain, plus the home view's room cards (`HomeAreaCard`) and the section cards (`ControllerCard`, `GroupedCard`, `SwipeCard`). |
| `chips/` | The chips at the top of views: aggregates (lights on, doors open…), weather, alarm, people, settings, refresh. |
| `popups/` | Popups opened by chips and cards. They are Browser Mod popups. |
| `factories/`, `builders/` | Pick the card or chip class for a domain, and assemble view sections. |
| `utils/` | Shared logic: device selection, finding Hearth's group entities (`entityResolver.ts`), scene colours, numeric aggregates. |
| `Helper.ts` | The registry data and lookups every view uses, and `localize`. |

Views, cards and chips are loaded with dynamic `import()`, so the browser only downloads what the
current view needs. That is why the build writes content-hashed chunks next to `hearth-strategy.js`, and
why the whole `www/` folder is served.

## Other integrations

Hearth works on its own and has no support for Magic Areas or Linus Brain. If either is installed,
Hearth leaves their group entities and Magic Areas' room devices out of its own lists and counts
(`OWN_AGGREGATE_PLATFORMS` in `src/variables.ts`, and the matching filters in the backend), so nothing
is counted twice.

## Build

`npm run build` runs Rspack with `rspack.config.cjs`. The output goes to `custom_components/hearth/www/`,
with the public path `/hearth_files/www/`, which must match the static path the integration serves.
`__VERSION__` is replaced at build time with the version from `package.json`. The release workflow
stamps that version, and the one in `manifest.json`, from the release tag.
