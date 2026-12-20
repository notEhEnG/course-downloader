'use strict';

// Exact HTTPS origins only. The manifest is the single list of allowed sites.
const MoodleSites = (() => {
  const manifest = chrome.runtime.getManifest();
  const storageHosts = new Map([
    ['https://qmplus.qmul.ac.uk', 'https://qmul-moodle-sitedata.s3.eu-west-2.amazonaws.com']
  ]);
  const storage = new Set(storageHosts.values());
  const patterns = [...manifest.host_permissions, ...manifest.optional_host_permissions]
    .filter(pattern => !storage.has(new URL(pattern).origin));
  const primary = new URL(patterns[0]).origin;
  const optional = manifest.optional_host_permissions.map(pattern => new URL(pattern).origin)
    .filter(origin => !storage.has(origin));

  function allowed(url, origin = url.origin) {
    return url.protocol === 'https:' && !url.username && !url.password &&
      url.origin === origin && patterns.includes(origin + '/*');
  }

  // Storage is only a final binary destination, never a scan or initial link.
  function downloadTarget(url, origin) {
    return allowed(url, origin) || (url.protocol === 'https:' && !url.username && !url.password &&
      storageHosts.get(origin) === url.origin);
  }

  function permissions(origin) {
    const origins = [origin, storageHosts.get(origin)].filter(Boolean).map(host => host + '/*');
    return { origins };
  }

  async function granted(origin) {
    return patterns.includes(origin + '/*') && chrome.permissions.contains(permissions(origin));
  }

  return { primary, optional, allowed, downloadTarget, permissions, granted };
})();
