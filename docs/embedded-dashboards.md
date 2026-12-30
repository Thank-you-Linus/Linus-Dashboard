# Embedded dashboards

Hearth builds its views for you, but some views are better made by hand: an energy view with graphs, a
grid of cameras, a media centre. You can keep those in your own dashboards and show them in Hearth as
extra tabs.

## Add a view

1. Make sure the view exists in a dashboard of your own (**Settings → Dashboards**). Any dashboard that
   has views works, whether you built it in the visual editor or in YAML.
2. Go to **Settings → Devices & services → Hearth → Configure**.
3. In **Embedded dashboards**, select the views you want. Each entry is listed as
   *dashboard name > view name*.
4. Click **Submit**, then reload Hearth.

The views appear as tabs after Hearth's own, in the order the option lists them. To change it, drag the
selected views into the order you want. Each tab keeps the view's title and icon.

## Good to know

- **Edits show up by themselves.** The tab shows the view's current content each time Hearth loads, so
  you keep editing the view in its own dashboard.
- **Adding or removing views needs the options.** If you add a view to a dashboard and want it in
  Hearth, select it in the options again.
- **The view is shown as it is.** Hearth's exclusions and [Hide from non-admin users](configuration.md#hide-from-non-admin-users)
  don't apply inside it.
- **Only dashboards with views can be embedded.** The default dashboard that Home Assistant generates,
  and dashboards built from a strategy, have no views of their own. If you have no other dashboard, the
  option says so instead of listing views.
- **If a view can't be loaded** (because it was deleted, for example), its tab shows an error message.
  Remove it from the options.
