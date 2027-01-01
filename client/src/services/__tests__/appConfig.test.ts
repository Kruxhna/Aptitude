const fs = require('fs');
const path = require('path');

function loadAppConfig(
  nodeEnv: 'development' | 'production' | 'test',
  buildProfile?: string,
  apiUrl?: string
) {
  const configPath = path.resolve(__dirname, '../../../app.config.js');
  jest.resetModules();
  process.env.NODE_ENV = nodeEnv;
  if (buildProfile) process.env.EAS_BUILD_PROFILE = buildProfile;
  else delete process.env.EAS_BUILD_PROFILE;
  if (apiUrl !== undefined) process.env.EXPO_PUBLIC_API_URL = apiUrl;
  else delete process.env.EXPO_PUBLIC_API_URL;
  return require(configPath);
}

describe('Android cleartext traffic and release API URL validation', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalBuildProfile = process.env.EAS_BUILD_PROFILE;
  const originalApiUrl = process.env.EXPO_PUBLIC_API_URL;

  afterAll(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalBuildProfile) process.env.EAS_BUILD_PROFILE = originalBuildProfile;
    else delete process.env.EAS_BUILD_PROFILE;
    if (originalApiUrl !== undefined) process.env.EXPO_PUBLIC_API_URL = originalApiUrl;
    else delete process.env.EXPO_PUBLIC_API_URL;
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

  test('keeps preview builds HTTPS-only and requires a real HTTPS /api URL', () => {
    const config = loadAppConfig('production', 'preview', 'https://aptitude.my-personal-host.net/api');
    const buildProperties = config.plugins.find((plugin: any) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties');
    expect(buildProperties[1].android.usesCleartextTraffic).toBe(false);

    const eas = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../eas.json'), 'utf8'));
    const previewUrl = String(eas.build?.preview?.env?.EXPO_PUBLIC_API_URL || '');
    expect(previewUrl).not.toContain('example.com');
  });

  test('keeps cleartext traffic disabled in production builds', () => {
    const config = loadAppConfig('production', 'production', 'https://aptitude.my-personal-host.net/api');
    const buildProperties = config.plugins.find((plugin: any) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties');
    expect(buildProperties[1].android.usesCleartextTraffic).toBe(false);
  });

  test('fails release builds on missing, placeholder, non-HTTPS, or non-/api endpoints', () => {
    expect(() => loadAppConfig('production', 'preview')).toThrow(/EXPO_PUBLIC_API_URL/);
    expect(() => loadAppConfig('production', 'preview', 'https://api.example.com/api')).toThrow(/placeholder/i);
    expect(() => loadAppConfig('production', 'production', 'http://my-host.net/api')).toThrow(/https/i);
    expect(() => loadAppConfig('production', 'production', 'https://my-host.net')).toThrow(/\/api/);
  });
});
