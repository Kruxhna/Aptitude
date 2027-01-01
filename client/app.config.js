const staticConfig = require('./app.json').expo;
const buildProfile = process.env.EAS_BUILD_PROFILE;
const isProductionBuild =
  buildProfile === 'production' ||
  buildProfile === 'preview' ||
  (!buildProfile && process.env.NODE_ENV === 'production');

if (isProductionBuild) {
  const apiUrl = String(process.env.EXPO_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
  if (!apiUrl) {
    throw new Error('EXPO_PUBLIC_API_URL is required for preview and production builds.');
  }
  if (/example\.com|your-domain|<app_domain>/i.test(apiUrl)) {
    throw new Error(`EXPO_PUBLIC_API_URL must not use a placeholder host: ${apiUrl}`);
  }
  if (!apiUrl.startsWith('https://')) {
    throw new Error(`EXPO_PUBLIC_API_URL must use HTTPS in release builds: ${apiUrl}`);
  }
  if (!apiUrl.endsWith('/api')) {
    throw new Error(`EXPO_PUBLIC_API_URL must end with /api: ${apiUrl}`);
  }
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
