// Normalize a filesystem path for matching static asset suffixes. Express passes
// platform-native paths here; on Windows they contain backslashes, so matching
// `/js/sw.js` directly silently misses and the Service-Worker-Allowed header is lost.
export function normalizeAssetPath(filePath = '') {
  return String(filePath).replace(/\\/g, '/');
}

export function isServiceWorkerAsset(filePath = '') {
  return normalizeAssetPath(filePath).endsWith('/js/sw.js');
}
