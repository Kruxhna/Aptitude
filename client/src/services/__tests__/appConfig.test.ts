const path = require('path');

function loadAppConfig(nodeEnv: 'development' | 'production' | 'test', buildProfile?: string) {
  const configPath = path.resolve(__dirname, '../../../app.config.js');
  jest.resetModules();
  process.env.NODE_ENV = nodeEnv;
  if (buildProfile) process.env.EAS_BUILD_PROFILE = buildProfile;
  else delete process.env.EAS_BUILD_PROFILE;
  return require(configPath);
}

describe('Android cleartext traffic app config', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalBuildProfile = process.env.EAS_BUILD_PROFILE;

  const originalUrl = process.env.EXPO_PUBLIC_API_URL;
  beforeEach(()=>{ process.env.EXPO_PUBLIC_API_URL = 'https://study.test/api'; });

  test.each(['','https://api.example.com/api','http://study.test/api','https://study.test'])('rejects an unusable preview endpoint %s',value=>{
    process.env.EXPO_PUBLIC_API_URL = value;
    expect(()=>loadAppConfig('production','preview')).toThrow(/EXPO_PUBLIC_API_URL/);
  });

  afterAll(() => {
    if (originalUrl) process.env.EXPO_PUBLIC_API_URL=originalUrl;
    else delete process.env.EXPO_PUBLIC_API_URL;
    process.env.NODE_ENV = originalNodeEnv;
    if (originalBuildProfile) process.env.EAS_BUILD_PROFILE = originalBuildProfile;
    else delete process.env.EAS_BUILD_PROFILE;
  });

  test('allows local HTTP API traffic for development Android builds', () => {
    const config = loadAppConfig('development', 'development');
    const buildProperties = config.plugins.find((plugin: any) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties');
    expect(buildProperties[1].android.usesCleartextTraffic).toBe(true);
  });

  test('keeps development builds HTTP-capable even when Metro bundles with production NODE_ENV', () => {
    const config = loadAppConfig('production', 'development');
    const buildProperties = config.plugins.find((plugin: any) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties');
    expect(buildProperties[1].android.usesCleartextTraffic).toBe(true);
  });

  test('keeps preview builds HTTPS-only', () => {
    const config = loadAppConfig('production', 'preview');
    const buildProperties = config.plugins.find((plugin: any) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties');
    expect(buildProperties[1].android.usesCleartextTraffic).toBe(false);
  });

  test('keeps cleartext traffic disabled in production builds', () => {
    const config = loadAppConfig('production', 'production');
    const buildProperties = config.plugins.find((plugin: any) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties');
    expect(buildProperties[1].android.usesCleartextTraffic).toBe(false);
  });
});
