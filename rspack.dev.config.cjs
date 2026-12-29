const path = require("path");
const { createBundleConfig } = require("./build-scripts/bundle.cjs");
const paths = require("./build-scripts/paths.cjs");
const env = require("./build-scripts/env.cjs");

const createHearthDevConfig = () => {
  return createBundleConfig({
    name: "hearth",
    entry: {
      "hearth-strategy": path.resolve(paths.src_dir, "hearth-strategy.ts"),
    },
    outputPath: paths.app_output_www,
    publicPath: "/hearth_files/www/",
    defineOverlay: {
      __HEARTH__: true,
      __VERSION__: JSON.stringify(env.version()),
    },
    isProdBuild: false,
    latestBuild: true, // Development uses modern only
    isStatsBuild: false,
    isTestBuild: false,
    dontHash: new Set(["hearth-strategy"]),
  });
};

module.exports = createHearthDevConfig();
