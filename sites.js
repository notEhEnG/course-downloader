'use strict';

// Exact HTTPS origins only. The manifest is the single list of allowed sites.
function createMoodleSites(manifest) {
  const kolektif = 'https://kolektif.org';
  const fileStore = 'https://lwfiles.mycourse.app';
  // Observed public asset namespace on Kolektif's MAHSA and UKM pages.
  // No other LearnWorlds school or private asset namespace is trusted.
  const publicFolder = '/63f733e46426c677d46a169b-public/';
  const storageHosts = new Map([
    ['https://qmplus.qmul.ac.uk', 'https://qmul-moodle-sitedata.s3.eu-west-2.amazonaws.com']
  ]);
  const storage = new Set([...storageHosts.values(), fileStore]);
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
  const originsDeclared = Array.isArray(manifest.optional_host_permissions) ? manifest.optional_host_permissions : [];
  const optional = origins(originsDeclared);
  const portals = new Set([...required, ...optional]);
  const needsReload = !primary || !optional.length ||
    ['activeTab', 'offscreen', 'alarms'].some(permission => !manifest.permissions?.includes(permission));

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

  function attachment(url) {
    if (!portals.has(kolektif) || url.protocol !== 'https:' || url.username || url.password) return false;
    const hosted = url.origin === fileStore && optional.includes(kolektif) &&
      originsDeclared.includes(fileStore + '/*') && url.pathname.startsWith(publicFolder);
    if (!hosted && url.origin !== kolektif) return false;
    if (/%(?:2f|5c|00|25)/i.test(url.pathname)) return false;
    const leaf = url.pathname.split('/').pop();
    if (!leaf) return false;
    if (hosted && url.pathname.slice(publicFolder.length).includes('/')) return false;
    return /\.(?:pdf|docx?|pptx?|xlsx?|zip|rar|txt|csv|od[pts]|7z|mp4)$/i.test(leaf) ||
      (!hosted && /\/(?:downloads?|attachments?)\//i.test(url.pathname) && /^[a-z0-9_-]+$/i.test(leaf));
  }

  // A shared storage URL can identify an attachment, never a selectable portal.
  function source(address) {
    try {
      const url = new URL(address);
      if (url.origin === kolektif || url.origin === fileStore) return attachment(url) ? kolektif : null;
      return allowed(url) ? url.origin : null;
    } catch { return null; }
  }

  // Storage hosts are never scanned as portal tabs.
  function downloadTarget(url, origin) {
    if (origin === kolektif) return attachment(url);
    return allowed(url, origin) || (url.protocol === 'https:' && !url.username && !url.password &&
      storageHosts.get(origin) === url.origin);
  }

  function permissions(origin) {
    const origins = [origin, storageHosts.get(origin)].filter(Boolean).map(host => host + '/*');
    return { origins };
  }

  // Only portal probes may follow Moodle redirects. A resolved PDF or a
  // direct file-host URL must never start a new redirect chain.
  async function fetchFile(url, origin, signal, { resolve = false } = {}) {
    if (!portals.has(origin) || !downloadTarget(url, origin)) throw new Error('Unsupported file host.');
    const portal = url.origin === origin;
    return fetch(url.href, {
      credentials: portal ? 'include' : 'omit',
      redirect: resolve && portal && origin !== kolektif ? 'follow' : 'error',
      cache: 'no-store', referrerPolicy: 'no-referrer', signal
    });
  }

  async function granted(origin, file) {
    if (!portals.has(origin)) return false;
    const required = permissions(origin).origins;
    if (file !== undefined) {
      let target;
      try { target = new URL(file); } catch { return false; }
      if (!downloadTarget(target, origin)) return false;
      if (target.origin === fileStore) required.push(fileStore + '/*');
    }
    // A toolbar click makes the URL readable via activeTab. Require each
    // persistent host permission before scanning or starting a batch.
    const { origins = [] } = await chrome.permissions.getAll();
    return required.every(pattern => origins.includes(pattern));
  }

  return { primary, optional, needsReload, detect, allowed, downloadTarget, fetchFile, permissions, granted, kolektif, fileStore, source };
}

// Offscreen documents receive the two host lists from the worker at startup.
let MoodleSites = chrome.runtime.getManifest ? createMoodleSites(chrome.runtime.getManifest()) : null;
