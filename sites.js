'use strict';

// Exact HTTPS origins only. The manifest is the single list of allowed sites.
function createMoodleSites(manifest) {
  const storageHosts = new Map([
    ['https://qmplus.qmul.ac.uk', 'https://qmul-moodle-sitedata.s3.eu-west-2.amazonaws.com']
  ]);
  const storage = new Set(storageHosts.values());
  // After an unpacked update the popup can see new JS while Chrome still
  // reports the previous manifest. Do not infer grants from the files on disk.
  function origins(patterns) {
    if (!Array.isArray(patterns)) return [];
    const result = new Set();
    for (const pattern of patterns) {
      if (typeof pattern !== 'string' || !/^https:\/\/[a-z0-9.-]+\/\*$/i.test(pattern)) continue;
      try {
        const origin = new URL(pattern).origin;
        if (!storage.has(origin)) result.add(origin);
      } catch { /* Ignore invalid patterns without disabling other sites. */ }
    }
    return [...result];
  }
  const required = origins(manifest.host_permissions);
  const primary = required[0];
  const optional = origins(manifest.optional_host_permissions);
  const portals = new Set([...required, ...optional]);
  const needsReload = !primary || !optional.length || !manifest.permissions?.includes('activeTab');

  function allowed(url, origin = url.origin) {
    return url.protocol === 'https:' && !url.username && !url.password &&
      url.origin === origin && portals.has(origin);
  }

  function detect(address) {
    if (!address) return null;
    try {
      const url = new URL(address);
      return allowed(url) ? url : null;
    } catch {
      return null;
    }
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
    if (!portals.has(origin)) return false;
    // A toolbar click makes the URL readable via activeTab. Require each
    // persistent host permission before scanning or starting a batch.
    const { origins = [] } = await chrome.permissions.getAll();
    return permissions(origin).origins.every(pattern => origins.includes(pattern));
  }

  return { primary, optional, needsReload, detect, allowed, downloadTarget, permissions, granted };
}

// Offscreen documents receive the two host lists from the worker at startup.
let MoodleSites = chrome.runtime.getManifest ? createMoodleSites(chrome.runtime.getManifest()) : null;
