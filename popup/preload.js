'use strict';

// The popup's executeScript call shares this extension's isolated world in
// this document. Never put these results in page DOM, storage or the worker.
(() => {
  const origin = 'https://elearning.utm.my';
  if (location.origin !== origin || !/\/my\/courses\.php$/.test(location.pathname) ||
      chrome.extension.inIncognitoContext || window !== window.top) return;

  const lifetime = 5 * 60_000;
  const incompleteLifetime = 30_000;
  let enabled;
  let slot;
  let delay;
  let idle;
  let started = false;

  function discard() {
    clearTimeout(delay);
    cancelIdleCallback(idle);
    if (!slot) return;
    clearTimeout(slot.expiry);
    slot.controller.abort();
    slot = null;
  }

  function schedule() {
    clearTimeout(delay);
    cancelIdleCallback(idle);
    if (slot && performance.now() >= slot.until) discard();
    if (!enabled || started || document.hidden || navigator.connection?.saveData || slot) return;
    // Ignore quick visits. Never poll while a tab is sitting open.
    delay = setTimeout(() => {
      idle = requestIdleCallback(() => {
        if (started || document.hidden || !enabled || slot || !chrome.runtime?.id) return;
        started = true;
        scanMoodlePageInTab(origin, null, null, { preload: true }).catch(() => {});
      });
    }, 350);
  }

  async function run(key, scanId, options, start) {
    const auto = options.preload;
    // The preference gates speculative reads only. Explicit scans still
    // need an abortable, document-local slot for joins and partial retries.
    if (auto && (!enabled || document.hidden || navigator.connection?.saveData)) return null;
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
  });
  window.addEventListener('pagehide', discard);
  window.addEventListener('pageshow', schedule);
  function configure(value) {
    enabled = value !== false;
    if (enabled) schedule();
  }
  chrome.storage.local.onChanged.addListener(changes => {
    if (!changes.preloadCourses) return;
    configure(changes.preloadCourses.newValue);
    // Opt-out clears the previous snapshot and cancels speculative work.
    // Let an in-flight popup request finish, including a joined preload.
    if (!enabled && (!slot || slot.auto || slot.until !== Infinity)) discard();
  });
  chrome.storage.local.get({ preloadCourses: true }).then(prefs => {
    // An explicit scan or a newer setting change may have arrived first.
    if (enabled === undefined) configure(prefs.preloadCourses);
  }).catch(() => {});
})();
