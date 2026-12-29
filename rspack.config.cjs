const path = require("path");
const { createBundleConfig } = require("./build-scripts/bundle.cjs");
const paths = require("./build-scripts/paths.cjs");
const env = require("./build-scripts/env.cjs");

// Simple configuration matching your working Webpack setup
const createHearthConfig = () => {
  return createBundleConfig({
    name: "hearth",
    entry: {
      "hearth-strategy": path.resolve(paths.src_dir, "hearth-strategy.ts"),
    },
    outputPath: paths.app_output_www,
    // Must match the URL __init__.py registers via async_register_static_paths
    // (f"/{DOMAIN}_files/www/...") — otherwise dynamically-loaded chunks 404.
    publicPath: "/hearth_files/www/",
    defineOverlay: {
      __HEARTH__: true,
      __VERSION__: JSON.stringify(env.version()),
    },
    isProdBuild: env.isProdBuild(),
    latestBuild: false, // Always use legacy for compatibility
    isStatsBuild: env.isStatsBuild(),
    isTestBuild: env.isTestBuild(),
    dontHash: new Set(["hearth-strategy"]),
  });
};

module.exports = createHearthConfig();
