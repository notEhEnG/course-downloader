'use strict';

// The popup's executeScript call shares this extension's isolated world in
// this document. Never put these results in page DOM, storage or the worker.
(() => {
  const origin = 'https://elearning.utm.my';
  if (location.origin !== origin || !/\/my\/courses\.php$/.test(location.pathname) ||
      chrome.extension.inIncognitoContext || window !== window.top) return;

  const lifetime = 5 * 60_000;
  const incompleteLifetime = 30_000;
  const preloadCooldown = 60_000;
  let enabled = false;
  let slot;
  let delay;
  let idle;
  let lastStart = -Infinity;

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
    if (!enabled || document.hidden || navigator.connection?.saveData || slot ||
        performance.now() - lastStart < preloadCooldown) return;
    // Ignore quick visits. Never poll while a tab is sitting open.
    delay = setTimeout(() => {
      idle = requestIdleCallback(() => {
        if (document.hidden || !enabled || slot || !chrome.runtime?.id) return;
        lastStart = performance.now();
        scanMoodlePageInTab(origin, null, null, { preload: true }).catch(() => {});
      });
    }, 350);
  }

  async function run(key, scanId, options, start) {
    const auto = options.preload;
    if (!enabled || (auto && (document.hidden || navigator.connection?.saveData))) {
      if (auto) return null;
      const data = await start({ scanId });
      return data && { ...data, checkedAt: Date.now() };
    }
    if (slot && slot.key === key && !options.refresh && performance.now() < slot.until) {
      if (slot.until !== Infinity) return { ...await slot.promise, cached: true };
      if (scanId) slot.join?.(scanId);
      return slot.promise;
    }
    if (auto && slot) return null;
    discard();
    const job = { key, scanId, controller: new AbortController(), until: Infinity };
    slot = job;
    lastStart = performance.now();
    job.promise = start(job);
    try {
      const data = await job.promise;
      if (slot !== job) return null;
      if (data) data.checkedAt = Date.now();
      // Retry network, permission and sign-in failures on the next open.
      if (!data || job.statusFailed || data.courses.some(c => c.unavailable)) {
        slot = null;
      } else {
        // Moodle may omit a submission row even on a valid index page.
        const incomplete = data.courses.some(c => c.assignments.some(a => !a.status));
        const ttl = incomplete ? incompleteLifetime : lifetime;
        job.join = null;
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
    else if (slot && !slot.scanId && slot.until === Infinity) discard();
  });
  window.addEventListener('pagehide', discard);
  window.addEventListener('pageshow', event => {
    if (event.persisted) lastStart = -Infinity;
    schedule();
  });
  function configure(value) {
    enabled = value !== false;
    if (enabled) schedule();
    else discard();
  }
  chrome.storage.local.onChanged.addListener(changes => {
    if (changes.preloadCourses) configure(changes.preloadCourses.newValue);
  });
  chrome.storage.local.get({ preloadCourses: true }).then(prefs => configure(prefs.preloadCourses)).catch(() => {});
})();
