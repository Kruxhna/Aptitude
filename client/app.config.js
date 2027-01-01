const staticConfig = require('./app.json').expo;
const buildProfile = process.env.EAS_BUILD_PROFILE;
const isProductionBuild =
  buildProfile === 'production' ||
  buildProfile === 'preview' ||
  (!buildProfile && process.env.NODE_ENV === 'production');

if (isProductionBuild) {
  const { validateReleaseEndpoint } = require('./releaseEndpoint');
  validateReleaseEndpoint(process.env.EXPO_PUBLIC_API_URL);
}

const plugins = staticConfig.plugins.map((plugin) => {
  if (!Array.isArray(plugin) || plugin[0] !== 'expo-build-properties') return plugin;

  const options = plugin[1] || {};
  return [
    'expo-build-properties',
    {
      ...options,
      android: {
        ...options.android,
        usesCleartextTraffic: !isProductionBuild,
      },
    },
  ];
});

module.exports = {
  ...staticConfig,
  plugins,
};
