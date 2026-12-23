'use strict';

// Run with node tests/scan-timing.cjs [path/to/scanner.js].
// The same six fictional courses run against each version. Real timers, no network.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { performance } = require('node:perf_hooks');
const { setTimeout: wait } = require('node:timers/promises');
const source = readFileSync(process.argv[2] || join(__dirname, '../popup/scanner.js'), 'utf8');

async function measure(mode) {
  const origin = 'https://example.invalid';
  const location = new URL(origin + '/my/courses.php');
  const courses = Array.from({ length: 6 }, (_, i) => ({
    href: origin + '/course/view.php?id=' + (i + 2), title: 'Course ' + i, closest: () => null
  }));
  const cell = textContent => ({ textContent, getAttribute: () => null, querySelector: () => null });
  const doc = { querySelector: () => null, querySelectorAll: () => courses, hidden: false };
  const row = { hasAttribute: () => false, querySelector: () => null,
    cells: [null, cell(''), cell(mode === 'missing overview' ? '' : 'No submission')] };
  let start, first, tail = 0, active = 0, peak = 0, requests = 0, overviews = 0, stalls = 0;
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    URL, location, document: doc, performance, setTimeout, AbortSignal, AbortController,
    chrome: { extension: { inIncognitoContext: false }, runtime: { async sendMessage(event) {
      if (event.course?.assignments?.length) first ??= performance.now() - start;
    } } },
    window: { addEventListener() {}, removeEventListener() {} },
    DOMParser: class {
      parseFromString(body) {
        const { page, id } = JSON.parse(body);
        const a = { textContent: 'Exercise', getAttribute: () => origin + '/mod/assign/view.php?id=' + id,
          closest: key => key === 'tr' ? row : key === 'td,th' ? { cellIndex: 0 } : null,
          querySelector: () => null };
        return { title: 'Course ' + id, querySelector: () => null,
          querySelectorAll: q => (page ? q.includes('assign/view.php') : q.startsWith('tr ')) ? [a] : [] };
      }
    },
    async fetch(url, { signal }) {
      const id = url.searchParams.get('id');
      const page = url.pathname.endsWith('/course/view.php');
      const overview = url.pathname.endsWith('/overview.php');
      requests++;
      if (overview) overviews++;
      peak = Math.max(peak, ++active);
      let ms = 120;
      if (mode === 'serialized') {
        const now = performance.now();
        tail = Math.max(tail, now) + 1400;
        ms = tail - now;
      }
      if (mode === 'one timeout' && page && id === '2' && !stalls++) ms = 16000;
      if (mode === 'slow status' && !page) ms = 5400;
      try {
        await wait(ms, null, { signal });
        if (overview && mode === 'missing overview') return { ok: false, status: 404, url: url.href };
        return { ok: true, status: 200, url: url.href, text: async () => JSON.stringify({ page, id }) };
      } catch (err) { throw signal.reason || err; }
      finally { active--; }
    }
  });
  start = performance.now();
  const result = await scan(origin, null, 'popup');
  return { mode, firstMs: Math.round(first ?? performance.now() - start),
    totalMs: Math.round(performance.now() - start), peak, requests, overviews,
    checked: result.courses.filter(c => c.assignments?.[0]?.status).length,
    failures: result.courses.filter(c => c.unavailable || c.statusFailure).length };
}

Promise.all(['parallel', 'serialized', 'slow status', 'one timeout', 'missing overview'].map(measure))
  .then(rows => console.log(JSON.stringify(rows, null, 2)))
  .catch(error => { console.error(error); process.exitCode = 1; });
