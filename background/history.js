'use strict';

const DownloadHistory = (() => {
  const storageKey = 'downloadHistory';
  const retentionDays = [0, 7, 30, 90, 180];
  const defaultDays = 180;
  const maxEntries = 1000;
  const dayMs = 24 * 60 * 60 * 1000;

  function persist(history) {
    return chrome.storage.local.set({ [storageKey]: history });
  }

  function retained(records, days) {
    if (!days || !Array.isArray(records)) return [];
    const cutoff = Date.now() - days * dayMs;
    return records.filter(record => record?.time > cutoff).slice(0, maxEntries);
  }

  async function read(prune = true) {
    const source = (await chrome.storage.local.get(storageKey))[storageKey];
    // A legacy history record can exist without a saved duration.
    // Explicit Off and invalid preferences must never enable tracking.
    const unset = source === undefined || (source && typeof source === 'object' &&
      !Array.isArray(source) && !Object.hasOwn(source, 'days'));
    const days = unset ? defaultDays : retentionDays.includes(source?.days) ? source.days : 0;
    const entries = retained(source?.entries, days);
    const seen = retained(source?.seen, days);
    const history = { days, entries, seen };
    if (prune && (entries.length !== (source?.entries?.length || 0) ||
        seen.length !== (source?.seen?.length || 0))) await persist(history);
    return history;
  }

  function exposed(history) {
    return {
      days: history.days,
      ...(history.days ? { trackedCount: history.seen.length } : {}),
      entries: history.entries.map(({ title, filename, archiveName, courseName, status, time, downloadId }) =>
        ({ title: label(title, 'Document'), filename: fileLabel(filename),
          ...(archiveName ? { archiveName: fileLabel(archiveName) } : {}),
          courseName: label(courseName, 'Course'), status, time, downloadId }))
    };
  }

  async function list() {
    return exposed(await read());
  }

  async function setDays(days) {
    if (!retentionDays.includes(days)) throw new Error('Choose history off or 7, 30, 90 or 180 days.');
    const current = await read(false);
    const history = { days, entries: retained(current.entries, days), seen: retained(current.seen, days) };
    await persist(history);
    if (!days) await chrome.storage.local.remove('skipSaved');
    return exposed(history);
  }

  async function clear() {
    const { days } = await read(false);
    const history = { days, entries: [], seen: [] };
    await persist(history);
    return exposed(history);
  }

  function label(value, fallback) {
    const text = typeof value === 'string' ? value
      .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/(?:[a-z][a-z\d+.-]*:\/\/|^\/\/)\S+/gi, '')
      .replace(/(?:\b[a-z]:[\\/]|\\\\|(?:^|\s)\/(?=[^\s/]))[^\r\n]*/gi, '')
      .replace(/[\x00-\x1f\x7f]/g, ' ')
      .trim()
      .slice(0, 250) : '';
    return text || fallback;
  }

  function fileLabel(value) {
    if (typeof value !== 'string' || /(?:[a-z][a-z\d+.-]*:\/\/|^\/\/)/i.test(value)) return '';
    return label(value.split('?', 1)[0].split(/[\\/]/).pop(), '');
  }

  async function resourceKey(address) {
    if (MoodleSites.source(address) === MoodleSites.kolektif) {
      // Expiring signatures are session-only. Do not merge query-specific files.
      const file = new URL(address);
      return hash(file.origin + file.pathname + file.search);
    }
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
    return hash(identity);
  }

  let encoder;
  async function hash(value) {
    encoder ??= new TextEncoder();
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  // The worker can check several queued files against one read. Keep the
  // index private to that snapshot and never cache Chrome's existence check.
  const indexes = new WeakMap();
  function indexHistory(history) {
    if (indexes.has(history)) return indexes.get(history);
    const seenByKey = new Map();
    const savedByKey = new Map();
    for (const record of history.seen) {
      if (!seenByKey.has(record.key)) seenByKey.set(record.key, record);
    }
    // Keep all saved copies newest first, in case Chrome removed the latest.
    for (const entry of history.entries) {
      if (!entry.key || entry.status !== 'saved') continue;
      if (!savedByKey.has(entry.key)) savedByKey.set(entry.key, []);
      savedByKey.get(entry.key).push(entry);
    }
    const index = { seenByKey, savedByKey };
    indexes.set(history, index);
    return index;
  }

  async function identify(item, revisions) {
    const key = await resourceKey(item.url);
    if (!key) return null;
    const marker = typeof item.revision === 'string' || Number.isFinite(item.revision)
      ? String(item.revision).trim() : '';
    if (!/^[\w.:+ -]{1,100}$/.test(marker)) return { key, revision: null };
    // Store the promise before awaiting it so concurrent items share one digest.
    if (!revisions.has(marker)) revisions.set(marker, hash(marker));
    return { key, revision: await revisions.get(marker) };
  }

  // Missing metadata is not evidence of change. A pending update remains
  // actionable even on pages where Moodle omits the revision marker.
  function inspect(identity, index) {
    if (!identity) return null;
    const { key, revision } = identity;
    const seen = index.seenByKey.get(key);
    const saved = index.savedByKey.get(key) || [];
    const previous = seen || saved[0];
    const changed = Boolean(revision && previous?.revision && revision !== previous.revision);
    return { key, revision, previous, saved, updated: Boolean(seen?.updated || changed) };
  }

  function addOutcome(outcomes, index, job, item, status, match) {
    const downloadId = item.downloadId ?? null;
    const archiveName = status === 'saved' ? fileLabel(job.archiveName) : '';
    const entry = {
      key: match?.key || null,
      title: label(item.title, 'Document'),
      filename: fileLabel(item.resolvedFilename || item.filename),
      ...(archiveName ? { archiveName } : {}),
      courseName: label(item.courseName || job.courseName, 'Course'),
      status,
      time: Date.now(),
      downloadId
    };
    if (match) {
      // ZIP members share one ID. A replay replaces only this resource.
      const previous = match.saved.filter(saved => {
        if (downloadId === null || saved.downloadId !== downloadId) return true;
        outcomes.delete(saved);
        return false;
      });
      // A saved outcome is itself a baseline. Don't fall back to an older
      // version if the new file later disappears from Chrome Downloads.
      entry.revision = match.revision || match.previous?.revision || null;
      if (match.updated) {
        for (const saved of previous) saved.key = null;
        previous.length = 0;
      }
      // Don't let an in-flight download acknowledge a newer scan's revision.
      const seen = index.seenByKey.get(match.key);
      if (seen && seen.time > job.startedAt && seen.revision !== match.revision && match.updated) {
        seen.updated = true;
        entry.key = null;
      } else {
        index.seenByKey.delete(match.key);
        previous.unshift(entry);
      }
      index.savedByKey.set(match.key, previous);
    }
    outcomes.add(entry);
    if (outcomes.size > maxEntries) {
      const oldest = outcomes.values().next().value;
      outcomes.delete(oldest);
      if (oldest.key && oldest.status === 'saved') index.savedByKey.get(oldest.key).pop();
    }
  }

  async function recordBatch(job, items, status = 'saved') {
    if (job.incognito || !items.length) return;
    const history = await read(false);
    if (!history.days) return;
    const index = indexHistory(history);
    const revisions = new Map();
    const identities = status === 'saved' ? await Promise.all(items.map(item => identify(item, revisions))) : [];
    // Hash concurrently, then apply outcomes in order so later members see
    // earlier revisions. A Set avoids copying the whole history per member.
    const outcomes = new Set(history.entries.reverse());
    for (const [i, item] of items.entries()) {
      addOutcome(outcomes, index, job, item, status, inspect(identities[i], index));
    }
    history.entries = [...outcomes].reverse();
    history.seen = history.seen.filter(record => index.seenByKey.has(record.key));
    await persist(history);
  }

  function record(job, item, status) {
    return recordBatch(job, [item], status);
  }

  async function checkDownload(id) {
    // Query only an individual download ID from this extension's own saved
    // outcomes. Never enumerate Chrome downloads or browsing history.
    try {
      const [file] = await chrome.downloads.search({ id });
      if (file?.id === id && file.state === 'complete' && file.exists === true &&
          (!file.byExtensionId || file.byExtensionId === chrome.runtime.id)) return file;
    } catch {
      // An unavailable Chrome record cannot justify skipping the file.
    }
    return null;
  }

  async function verify(match, lookups = new Map()) {
    if (!match || match.updated) return null;
    for (const entry of match.saved) {
      const id = entry.downloadId;
      if (!Number.isInteger(id) || id < 0) continue;
      if (!lookups.has(id)) lookups.set(id, checkDownload(id));
      const file = await lookups.get(id);
      if (file) return { file, entry };
    }
    return null;
  }

  async function verifiedDownload(item, history) {
    const identity = await identify(item, new Map());
    const verified = await verify(inspect(identity, indexHistory(history)));
    if (verified?.entry.archiveName) return { ...verified.file, filename: verified.entry.filename };
    return verified?.file || null;
  }

  async function matches(items, track) {
    const history = await read();
    const { entries, days } = history;
    if (!days || !Array.isArray(items)) return { ids: [], days };
    // Share in-flight lookups for one scan, then verify afresh on the next.
    const index = indexHistory(history);
    const revisions = new Map();
    const lookups = new Map();
    const results = await Promise.all(items.map(async item => {
      if (item?.id == null) return null;
      const match = inspect(await identify(item, revisions), index);
      return match && { ...match, id: item.id, verified: await verify(match, lookups) };
    }));
    const ids = [], newIds = [], updatedIds = [], mp4Ids = [];
    const downloadIds = new Set();
    const changes = new Map();
    for (const result of results) {
      if (!result) continue;
      const { id, key, previous, revision, updated, verified } = result;
      if (verified) {
        ids.push(id);
        downloadIds.add(verified.file.id);
        if (/\.mp4$/i.test(verified.entry.filename)) mp4Ids.push(id);
      }
      if (updated) updatedIds.push(id);
      if (track !== true) continue;
      if (!previous) newIds.push(id);
      // Keep the first observation time until the marker actually changes.
      if (!previous || (revision && revision !== previous.revision)) {
        if (revision || !changes.has(key)) changes.set(key, { key, revision, updated, time: Date.now() });
      }
    }
    if (changes.size) {
      // An old download must stay ineligible even after the discovery cap
      // evicts the newer marker. Preserve the outcome for the history list.
      for (const entry of entries) {
        if (changes.get(entry.key)?.updated) entry.key = null;
      }
      const unchanged = history.seen.filter(record => !changes.has(record.key));
      history.seen = [...changes.values(), ...unchanged].slice(0, maxEntries);
      await persist(history);
    }
    return typeof track === 'boolean' ? {
      ids, days, newIds, updatedIds, mp4Ids, ...(ids.length ? { downloadIds: [...downloadIds] } : {})
    } : { ids, days };
  }

  return { read, list, setDays, clear, record, recordBatch, verifiedDownload, matches };
})();
