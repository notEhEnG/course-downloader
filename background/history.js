'use strict';

const DownloadHistory = (() => {
  const storageKey = 'downloadHistory';
  const retentionDays = [0, 7, 30, 90];
  const maxEntries = 250;
  const dayMs = 24 * 60 * 60 * 1000;

  function persist(history) {
    return chrome.storage.local.set({ [storageKey]: history });
  }

  async function read() {
    const source = (await chrome.storage.local.get(storageKey))[storageKey];
    const days = retentionDays.includes(source?.days) ? source.days : 0;
    const cutoff = Date.now() - days * dayMs;
    const previous = Array.isArray(source?.entries) ? source.entries : [];
    const entries = days ? previous.filter(entry => entry.time > cutoff).slice(0, maxEntries) : [];
    const history = { days, entries };
    if (entries.length !== previous.length) await persist(history);
    return history;
  }

  function exposed(history) {
    return {
      days: history.days,
      entries: history.entries.map(({ title, filename, courseName, status, time, downloadId }) =>
        ({ title, filename, courseName, status, time, downloadId }))
    };
  }

  async function list() {
    return exposed(await read());
  }

  async function setDays(days) {
    if (!retentionDays.includes(days)) throw new Error('Choose history off or 7, 30 or 90 days.');
    const current = await read();
    const cutoff = Date.now() - days * dayMs;
    const history = { days, entries: days ? current.entries.filter(entry => entry.time > cutoff) : [] };
    await persist(history);
    if (!days) await chrome.storage.local.remove('skipSaved');
    return exposed(history);
  }

  async function clear() {
    const { days } = await read();
    const history = { days, entries: [] };
    await persist(history);
    return exposed(history);
  }

  function label(value, fallback) {
    const text = typeof value === 'string' ? value
      .replace(/(?:[a-z][a-z\d+.-]*:\/\/|^\/\/)\S+/gi, '')
      .replace(/(?:\b[a-z]:[\\/]|\\\\|(?:^|\s)\/(?=[^\s/]))[^\r\n]*/gi, '')
      .replace(/[\x00-\x1f\x7f]/g, ' ')
      .trim()
      .slice(0, 250) : '';
    return text || fallback;
  }

  async function resourceKey(address) {
    const url = MoodleSites.detect(address);
    if (!url) return null;
    const resource = /\/mod\/resource\/view\.php$/i.test(url.pathname);
    const plugin = url.pathname.match(/^(.*\/)pluginfile\.php(\/.*)?$/i);
    let identity;
    if (resource && /^\d+$/.test(url.searchParams.get('id'))) {
      identity = url.origin + url.pathname + '?id=' + url.searchParams.get('id');
    } else if (plugin) {
      const queryPath = url.searchParams.get('file');
      let filePath = queryPath || plugin[2];
      if (!filePath?.startsWith('/')) return null;
      if (!queryPath) {
        try { filePath = decodeURIComponent(filePath); } catch { /* Keep the literal path. */ }
      }
      identity = url.origin + plugin[1] + 'pluginfile.php' + filePath;
    }
    if (!identity) return null;
    // Retain a stable match key without retaining the URL or its parameters.
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function record(job, item, status) {
    const history = await read();
    if (!history.days) return;
    const downloadId = item.downloadId ?? null;
    const key = status === 'saved' ? await resourceKey(item.url) : null;
    const filename = (item.resolvedFilename || item.filename || '').split(/[\\/]/).pop();
    const entry = {
      key,
      title: label(item.title, 'Document'),
      filename: label(filename, ''),
      courseName: label(item.courseName || job.courseName, 'Course'),
      status,
      time: Date.now(),
      downloadId
    };
    const previous = history.entries.filter(saved => downloadId === null || saved.downloadId !== downloadId);
    history.entries = [entry, ...previous].slice(0, maxEntries);
    await persist(history);
  }

  async function verifiedDownload(item, entries) {
    if (!entries.some(entry => entry.status === 'saved')) return null;
    const key = await resourceKey(item.url);
    if (!key) return null;
    for (const entry of entries) {
      if (entry.key !== key || entry.status !== 'saved' || !Number.isInteger(entry.downloadId)) continue;
      // Chrome refreshes file existence asynchronously when searched.
      try {
        const [file] = await chrome.downloads.search({ id: entry.downloadId });
        if (file?.id === entry.downloadId && file.state === 'complete' && file.exists === true &&
            (!file.byExtensionId || file.byExtensionId === chrome.runtime.id)) return file;
      } catch {
        // An unavailable Chrome record cannot justify skipping the file.
      }
    }
    return null;
  }

  async function matches(items) {
    const { entries, days } = await read();
    if (!days || !Array.isArray(items)) return { ids: [], days };
    const ids = await Promise.all(items.map(async item =>
      item?.id != null && await verifiedDownload(item, entries) ? item.id : null));
    return { ids: ids.filter(id => id !== null), days };
  }

  return { read, list, setDays, clear, record, verifiedDownload, matches };
})();
