function validateReleaseEndpoint(value) {
  let url;
  try { url = new URL(value); } catch { /* Report the build setting below. */ }
  if (!url || url.protocol !== 'https:' || !/^\/api\/?$/.test(url.pathname) ||
      url.username || url.password || url.search || url.hash ||
      /(^|\.)example\.(com|net|org)$|\.invalid$/i.test(url.hostname)) {
    throw new Error('Set EXPO_PUBLIC_API_URL to your HTTPS server ending in /api.');
  }
  return value.replace(/\/$/, '');
}
module.exports = { validateReleaseEndpoint };
