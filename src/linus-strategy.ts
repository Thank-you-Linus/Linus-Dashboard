import { Helper } from "./Helper";
import { generic } from "./types/strategy/generic";
import { LovelaceConfig, LovelaceViewConfig } from "./types/homeassistant/data/lovelace";
import { AGGREGATE_DOMAINS, DEVICE_CLASSES, STANDARD_DOMAIN_ICONS } from "./variables";
import { AreaView } from "./views/AreaView";
import { getAreaName, getDevicesAreaName, getDevicesViewTitle, getFloorName } from "./utils";
import { devicesViewPath } from "./utils/deviceSelector";
import { buildDomainViewConfig } from "./utils/domainViewConfig";
import { FloorView } from "./views/FloorView";
import { initVersionCheck } from "./version-check";
import { processEmbeddedViews, loadEmbeddedDashboard, applyEmbeddedViewMetadata } from "./embedLovelace";
import { PerformanceProfiler } from "./utils/performanceProfiler";

// Extend Window interface for refresh listener flag
declare global {
  interface Window {
    _linusDashboardRefreshListener?: boolean;
  }
}

/**
 * Linus Dashboard Strategy.<br>
 * <br>
 * Linus dashboard strategy provides a strategy for Home-Assistant to create a dashboard automatically.<br>
 * The strategy makes use of Mushroom and Mini Graph cards to represent your entities.<br>
 * <br>
 * Features:<br>
 *     🛠 Automatically create a dashboard with minimal configuration.<br>
 *     😍 Built-in views for several standard domains.<br>
 *     🎨 Many options to customize to your needs.<br>
 * <br>
 * Check the [Repository]{@link https://github.com/AalianKhan/linus-strategy} for more information.
 */
class LinusStrategy extends HTMLTemplateElement {
  /**
   * Generate a dashboard.
   *
   * Called when opening a dashboard.
   *
   * @param {generic.DashBoardInfo} info Dashboard strategy information object.
   * @return {Promise<LovelaceConfig>}
   */
  static async generateDashboard(info: generic.DashBoardInfo): Promise<LovelaceConfig> {
    const perfKey = PerformanceProfiler.start('generateDashboard');

    if (!Helper.isInitialized()) await Helper.initialize(info);

    // Initialize version check (runs async, doesn't block dashboard generation)
    initVersionCheck(info.hass).catch((error) => {
      console.error("[Linus Dashboard] Version check initialization failed:", error);
    });

    // Setup refresh listener (only once)
    if (!window._linusDashboardRefreshListener) {
      window._linusDashboardRefreshListener = true;

      window.addEventListener('linus-dashboard-refreshed', () => {
        // The refresh function in Helper.ts will handle the reload
        // No logging needed here as Helper already logs
      });
    }

    const views: LovelaceViewConfig[] = info.config?.views ?? [];

    LinusStrategy.createDomainSubviews(views);
    LinusStrategy.createUnavailableEntitiesSubview(views);
    LinusStrategy.createAreaSubviews(views);
    LinusStrategy.createFloorSubviews(views);

    // Process extra_views and embed their cards
    if (Helper.strategyOptions.extra_views) {
      // Filter out admin-only views for non-admin users
      const currentUser = info.hass?.user;
      const filteredViews = Helper.strategyOptions.extra_views.filter((extraView) => {
        const requireAdmin = (extraView as any).require_admin;
        if (requireAdmin && (!currentUser || !currentUser.is_admin)) {
          return false;
        }
        return true;
      });

      // Load all embedded dashboards in parallel
      const embedPromises = filteredViews.map(async (extraView) => {
        const firstCard = extraView.cards?.[0];
        if (firstCard?.type === "linus.embed_view") {
          try {
            const embedCard = firstCard as any;
            const result = await loadEmbeddedDashboard(
              info.hass,
              embedCard.dashboard,
              embedCard.view_index,
              embedCard.view_path
            );

            if (result.error) {
              Helper.logError(`Failed to load embedded view for "${extraView.title}"`, new Error(result.error));
              extraView.cards = [{
                type: "markdown",
                content: `⚠️ **Embedding Error**\n\n${result.error}`,
              }];
            } else {
              extraView.cards = result.cards;

              // Apply embedded view metadata for perfect replication
              if (result.viewMetadata) {
                applyEmbeddedViewMetadata(extraView, result.viewMetadata, result.cards.length > 0);
              }
            }
          } catch (e) {
            Helper.logError(`Failed to process embedded view "${extraView.title}"`, e);
          }
        }
        return extraView;
      });

      const resolvedViews = await Promise.all(embedPromises);
      views.push(...resolvedViews);
    }

    PerformanceProfiler.end(perfKey);

    return { views };
  }

  /**
   * Create subviews for each domain.
   *
   * @param {LovelaceViewConfig[]} views Array of Lovelace view configurations.
   */
  private static createDomainSubviews(views: LovelaceViewConfig[]) {
    const exposedViewIds = Helper.getExposedViewIds();
    exposedViewIds.forEach(viewId => {
      const viewConfig = buildDomainViewConfig(viewId);
      if (viewConfig) views.push(viewConfig);
    });
  }

  /**
   * Create a subview for unavailable entities.
   *
   * @param {LovelaceViewConfig[]} views Array of Lovelace view configurations.
   */
  private static createUnavailableEntitiesSubview(views: LovelaceViewConfig[]) {
    views.push({
      title: "Unavailable",
      path: "unavailable",
      subview: true,
      strategy: {
        type: "custom:linus-strategy",
        options: { viewId: "unavailable" },
      },
    });
  }

  /**
   * Create subviews for each area, each with its devices subview.
   *
   * @param {LovelaceViewConfig[]} views Array of Lovelace view configurations.
   */
  private static createAreaSubviews(views: LovelaceViewConfig[]) {
    for (const area of Helper.orderedAreas) {
      // Skip excluded areas
      if (!area.hidden && !Helper.isAreaExcluded(area.area_id)) {
        views.push({
          title: getAreaName(area),
          path: area.slug ?? area.name,
          subview: true,
          strategy: {
            type: "custom:linus-strategy",
            options: { area },
          },
        });
        views.push({
          title: getDevicesViewTitle(getDevicesAreaName(area)),
          path: devicesViewPath("area", area.slug),
          subview: true,
          strategy: {
            type: "custom:linus-strategy",
            options: { viewId: "devices", area },
          },
        });
      }
    }
  }

  /**
   * Create subviews for each floor, each with its devices subview.
   *
   * @param {LovelaceViewConfig[]} views Array of Lovelace view configurations.
   */
  private static createFloorSubviews(views: LovelaceViewConfig[]) {
    for (const floor of Helper.orderedFloors) {
      if (!floor.hidden) {
        // Check direct floor exclusion
        const isFloorExcluded = Helper.isFloorExcluded(floor.floor_id);

        // Check if ALL areas in this floor are excluded (by id or by label)
        const allAreasExcluded = floor.areas_slug.every((area_slug) => {
          const area = Helper.areas[area_slug];
          return area && Helper.isAreaExcluded(area.area_id);
        });

        // Skip floor if directly excluded OR all its areas are excluded
        if (!isFloorExcluded && !allAreasExcluded) {
          views.push({
            title: getFloorName(floor),
            path: floor.floor_id,
            subview: true,
            strategy: {
              type: "custom:linus-strategy",
              options: { floor },
            },
          });
          views.push({
            title: getDevicesViewTitle(getFloorName(floor)),
            path: devicesViewPath("floor", floor.floor_id),
            subview: true,
            strategy: {
              type: "custom:linus-strategy",
              options: { viewId: "devices", floor },
            },
          });
        }
      }
    }
  }

  /**
   * Generate a view.
   *
   * Called when opening a subview.
   *
   * @param {generic.ViewInfo} info The view's strategy information object.
   * @return {Promise<LovelaceViewConfig>}
   */
  static async generateView(info: generic.ViewInfo): Promise<LovelaceViewConfig> {
    // Ensure deferred initialization (component preload + entity resolver) is complete
    await Helper.awaitDeferredInit();

    const { viewId, floor, area } = info.view.strategy?.options ?? {};
    let view: LovelaceViewConfig = {};

    // A devices subview carries `viewId` with its area or floor: test `viewId`
    // first so it is not rendered as the AreaView / FloorView of that scope.
    if (area && !viewId) {
      try {
        view = await new AreaView(area).getView();
      } catch (e) {
        Helper.logError(`View for '${area?.name}' couldn't be loaded!`, e);
      }
    } else if (floor && !viewId) {
      try {
        view = await new FloorView(floor).getView();
      } catch (e) {
        Helper.logError(`View for '${floor?.name}' couldn't be loaded!`, e);
      }
    } else if (viewId) {
      try {

        if (viewId === "devices") {

          const scope = area ? "area" : floor ? "floor" : "global";
          const viewModule = await import("./views/DevicesView");
          view = await new viewModule.DevicesView({
            ...Helper.strategyOptions.views.devices,
            scope,
            area_slug: area?.slug,
            floor_id: floor?.floor_id,
          }).getView();

        } else if (viewId === "unavailable") {

          const viewModule = await import("./views/UnavailableView");
          view = await new viewModule.UnavailableView().getView();

        } else if (AGGREGATE_DOMAINS.includes(viewId)) {

          const viewModule = await import("./views/AggregateView");
          view = await new viewModule.AggregateView({ domain: viewId }).getView();

        } else if ([...DEVICE_CLASSES.binary_sensor, ...DEVICE_CLASSES.sensor].includes(viewId)) {

          const domain = DEVICE_CLASSES.binary_sensor.includes(viewId) ? "binary_sensor" : "sensor";

          const viewModule = await import("./views/AggregateView");
          view = await new viewModule.AggregateView({ domain, device_class: viewId }).getView();

        } else if (viewId in STANDARD_DOMAIN_ICONS) {

          // Use StandardDomainView for standard domains (light, climate, cover, fan, etc.)
          const viewModule = await import("./views/StandardDomainView");
          view = await new viewModule.StandardDomainView({
            domain: viewId,
            icon: STANDARD_DOMAIN_ICONS[viewId],
            viewOptions: Helper.strategyOptions.views[viewId],
          }).getView();

        } else {

          // Fallback: try to load a dedicated view class (for custom domains)
          const viewType = Helper.sanitizeClassName(viewId + "View");
          const viewModule = await import(`./views/${viewType}`);
          view = await new viewModule[viewType](Helper.strategyOptions.views[viewId]).getView();

        }
      } catch (e) {
        Helper.logError(`View for '${viewId}' couldn't be loaded!`, e);
      }

    }

    // Process embedded views (linus.embed_view cards)
    if (view.cards && Array.isArray(view.cards)) {
      try {
        view.cards = await processEmbeddedViews(info.hass, view.cards);
      } catch (e) {
        Helper.logError("Failed to process embedded views", e);
      }
    }

    return view;
  }
}

customElements.define("ll-strategy-linus-strategy", LinusStrategy);

// Version is injected at build time from package.json (single source of truth)
// eslint-disable-next-line @typescript-eslint/naming-convention
declare const __VERSION__: string;
export const version = __VERSION__;
// Linus Strategy loaded
// eslint-disable-next-line no-console
console.info(
  "%c Linus Strategy %c ".concat(version, " "),
  "color: #F5F5DC; background: #004225; font-weight: 700;", "color: #004225; background: #F5F5DC; font-weight: 700;"
);
