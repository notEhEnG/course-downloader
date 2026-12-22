'use strict';

// The popup's executeScript call shares this extension's isolated world in
// this document. Never put these results in page DOM, storage or the worker.
(() => {
  const origin = location.origin;
  if (location.protocol !== 'https:' || !/\/my\/courses\.php$/.test(location.pathname) ||
      chrome.extension.inIncognitoContext || window !== window.top) return;
  const preference = coursePreloadKey(origin);

  const lifetime = 5 * 60_000;
  const incompleteLifetime = 30_000;
  let enabled;
  let slot;
  let waiting;
  let suspended = false;
  let started = false;

  function stopWaiting() {
    waiting?.abort();
    waiting = null;
  }

  function discard() {
    stopWaiting();
    if (!slot) return;
    clearTimeout(slot.expiry);
    slot.controller.abort();
    slot = null;
  }

  function schedule() {
    if (slot && performance.now() >= slot.until) discard();
    if (!enabled || started || waiting || suspended || document.hidden ||
        navigator.connection?.saveData || slot || !chrome.runtime?.id) return;
    // Start observing at DOM ready. The scanner waits for stable course cards
    // before sending any requests, independently of images or idle callbacks.
    const attempt = new AbortController();
    waiting = attempt;
    scanMoodlePageInTab(origin, null, null, { preload: true, signal: attempt.signal })
      .catch(() => {}).finally(() => {
        if (waiting !== attempt) return;
        waiting = null;
        started = true;
      });
  }

  async function run(key, scanId, options, start) {
    const auto = options.preload;
    // The preference gates speculative reads only. Explicit scans still
    // need an abortable, document-local slot for joins and partial retries.
    if (auto && (!enabled || suspended || options.signal?.aborted || document.hidden ||
        navigator.connection?.saveData || !chrome.runtime?.id)) return null;
    let reuse;
    if (slot && slot.key === key && !options.refresh && performance.now() < slot.until) {
      if (slot.partial) reuse = slot.partial;
      else {
        if (slot.until !== Infinity) return { ...await slot.promise, cached: true };
        if (!auto) slot.auto = false;
        if (scanId) slot.join?.(scanId);
        return slot.promise;
      }
    }
    if (auto && slot) return null;
    discard();
    const job = { key, scanId, auto, reuse, controller: new AbortController(), until: Infinity };
    if (auto && origin !== 'https://elearning.utm.my') {
      // Registration prevents future injection after revocation. Recheck
      // before each queued read as well, including the overview fallback.
      job.authorize = async () => {
        let granted = false;
        try {
          granted = await chrome.runtime.sendMessage({ type: 'ALLOW_COURSE_PRELOAD' }) === true;
        } catch { /* The extension may have been reloaded. */ }
        if (slot !== job) return false;
        if (granted && (!job.auto || (enabled && !document.hidden && !navigator.connection?.saveData))) return true;
        discard();
        return false;
      };
    }
    slot = job;
    started = true;
    job.promise = start(job);
    try {
      const data = await job.promise;
      if (slot !== job) return null;
      if (data) data.checkedAt ??= Date.now();
      job.join = null;
      slot.partial = job.partial;
      if (!data || (!slot.partial && (job.statusFailed || data.courses.some(c => c.unavailable)))) {
        slot = null;
      } else {
        // Moodle may omit a submission row even on a valid index page.
        const incomplete = data.courses.some(c => c.assignments?.some(a => !a.status));
        const ttl = job.reuseTTL ?? (incomplete ? incompleteLifetime : lifetime);
        job.until = performance.now() + ttl;
        job.expiry = setTimeout(discard, ttl);
      }
      return data;
    } catch (error) {
      if (slot === job) discard();
      throw error;
    }
  }

  globalThis.courseDashboard = { run, discard };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) schedule();
    else if (slot?.auto && slot.until === Infinity) discard();
    else stopWaiting();
  });
  window.addEventListener('pagehide', () => { suspended = true; discard(); });
  window.addEventListener('pageshow', () => { suspended = false; schedule(); });
  function configure(value) {
    enabled = value !== false;
    if (enabled) schedule();
  }
  chrome.storage.local.onChanged.addListener(changes => {
    if (!changes[preference]) return;
    configure(changes[preference].newValue);
    // Opt-out clears the previous snapshot and cancels speculative work.
    // Let an in-flight popup request finish, including a joined preload.
    if (!enabled && (!slot || slot.auto || slot.until !== Infinity)) discard();
  });
  chrome.storage.local.get({ [preference]: true }).then(prefs => {
    // An explicit scan or a newer setting change may have arrived first.
    if (enabled === undefined) configure(prefs[preference]);
  }).catch(() => {});
})();
