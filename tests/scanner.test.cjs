'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const source = readFileSync(join(__dirname, '../popup/scanner.js'), 'utf8');
const origin = 'https://elearning.utm.my';

const preloadSource = readFileSync(join(__dirname, '../popup/preload.js'), 'utf8');

async function preloadTab({ privateTab = false, enabled = true, saveData = false,
  portal = origin, authorize = async () => false } = {}) {
  const events = {}, timers = new Map(), calls = [];
  const window = { addEventListener(name, fn) { events[name] = fn; } };
  window.top = window;
  let now = 0;
  const env = {
    location: new URL(portal + '/26271/my/courses.php'), window,
    coursePreloadKey: runInNewContext(source + '\ncoursePreloadKey', { URL }),
    document: { hidden: false, addEventListener: window.addEventListener },
    performance: { now: () => now }, Date: { now: () => 10000 + now }, navigator: { connection: { saveData } },
    AbortController, chrome: {
      extension: { inIncognitoContext: privateTab }, runtime: { id: 'test', sendMessage: authorize },
      storage: { local: {
        async get(defaults) { return { [Object.keys(defaults)[0]]: enabled }; },
        onChanged: { addListener(fn) { events.setting = fn; } }
      } }
    },
    setTimeout(fn, delay) { timers.set(fn, now + delay); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
    async scanMoodlePageInTab(...args) {
      calls.push(args);
      // Model pending observation until cancellation or a manual takeover.
      await new Promise(resolve => args[3].signal.addEventListener('abort', resolve, { once: true }));
    }
  };
  runInNewContext(preloadSource, env);
  await new Promise(resolve => setImmediate(resolve));
  function advance(ms) {
    now += ms;
    for (const [fn, due] of timers) if (due <= now && timers.delete(fn)) fn();
  }
  return { cache: env.courseDashboard, document: env.document, advance, calls, events };
}

test('preload skips private windows, data saver, opt-out, hidden and short visits, without polling', async () => {
  for (const settings of [{ privateTab: true }, { enabled: false }, { saveData: true }]) {
    const tab = await preloadTab(settings);
    tab.advance(60000);
    assert.equal(tab.calls.length, 0);
  }
  const tab = await preloadTab();
  assert.equal(tab.calls.length, 1, 'observe at DOM ready, without waiting for an idle callback');
  const first = tab.calls[0][3];
  tab.advance(150);
  tab.document.hidden = true;
  tab.events.visibilitychange();
  tab.advance(1000);
  assert.ok(first.signal.aborted, 'a short visit stops observation before any fetch');
  tab.document.hidden = false;
  tab.events.visibilitychange();
  tab.advance(500);
  tab.advance(120000);
  assert.equal(tab.calls.length, 2);
  assert.equal(tab.calls[1][3].preload, true);
  tab.events.visibilitychange();
  tab.events.pageshow({ persisted: true });
  tab.advance(600000);
  assert.equal(tab.calls.length, 2, 'no automatic rescans after cache expiry or tab switches');
});

test('pagehide, opt-out and an early click cancel pending card observation', async () => {
  for (const event of ['pagehide', 'off', 'click']) {
    const tab = await preloadTab();
    const options = tab.calls[0][3];
    if (event === 'pagehide') tab.events.pagehide();
    if (event === 'off') tab.events.setting({ preloadCourses: { newValue: false } });
    if (event === 'click') await tab.cache.run('A', 'popup', {}, async () => ({ courses: [] }));
    assert.ok(options.signal.aborted, event);
    assert.equal(await tab.cache.run('A', null, options, assert.fail), null);
    tab.events.visibilitychange();
    assert.equal(tab.calls.length, 1);
  }
});

test('optional preload rechecks access, honors its own switch and fails closed on disconnection', async () => {
  const portal = 'https://ebwise.mmu.edu.my';
  const key = 'preloadCourses:ebwise.mmu.edu.my';
  const tab = await preloadTab({ portal, enabled: false });
  tab.events.setting({ preloadCourses: { newValue: true } });
  assert.equal(tab.calls.length, 0);
  tab.events.setting({ [key]: { newValue: true } });
  assert.equal(tab.calls.length, 1);
  tab.events.setting({ [key]: { newValue: false } });
  assert.ok(tab.calls[0][3].signal.aborted);
  for (const revoked of [async () => false, async () => { throw new Error(); }]) {
    let count = 0;
    const page = await preloadTab({ portal, authorize: async message => {
      assert.equal(message.type, 'ALLOW_COURSE_PRELOAD');
      return ++count === 1 ? true : revoked();
    } });
    const data = await page.cache.run('A', null, { preload: true }, async job => {
      assert.ok(await job.authorize());
      assert.ok(!await job.authorize());
      assert.ok(job.controller.signal.aborted);
      return { courses: [] };
    });
    assert.equal(data, null);
  }
});

test('dashboard memory expires and invalidates on failure, roster changes, refresh, pagehide and opt-out', async () => {
  const { cache, advance, events } = await preloadTab();
  let reads = 0;
  const scan = (key, options = {}, failed = false) => cache.run(key, 'popup', options, async job => {
    job.statusFailed = failed;
    return { serial: ++reads, courses: [{ assignments: [{ status: failed ? '' : 'No submission' }] }] };
  });
  const first = await scan('A');
  advance(299999);
  const cached = await scan('A');
  assert.equal(cached.serial, 1);
  assert.equal(cached.cached, true);
  assert.equal(first.cached, undefined);
  assert.equal(cached.checkedAt, first.checkedAt);
  advance(1);
  assert.equal((await scan('A')).serial, 2);
  assert.equal((await scan('B')).serial, 3);
  assert.equal((await scan('B', { refresh: true }, true)).serial, 4);
  assert.equal((await scan('B')).serial, 5);
  events.pagehide();
  assert.equal((await scan('B')).serial, 6);
  events.setting({ preloadCourses: { newValue: false } });
  assert.equal((await scan('B')).serial, 7);
  assert.equal((await scan('B')).serial, 7, 'manual scans after opt-out remain reusable');
});

test('a missing row is cached briefly but an inaccessible course is retried', async () => {
  const { cache, advance } = await preloadTab();
  let reads = 0;
  const scan = unavailable => cache.run('A', 'popup', {}, async () => ({
    serial: ++reads, courses: [{ unavailable, assignments: [{ status: '' }] }]
  }));
  await scan(false);
  advance(29999);
  assert.equal((await scan(false)).serial, 1);
  advance(1);
  assert.equal((await scan(true)).serial, 2);
  assert.equal((await scan(false)).serial, 3);
});

test('hiding the dashboard cancels speculative work and never serves an aborted result', async () => {
  const tab = await preloadTab();
  const pending = tab.cache.run('A', null, { preload: true }, job => new Promise(resolve => {
    job.controller.signal.addEventListener('abort', () => resolve({ courses: [] }));
  }));
  tab.document.hidden = true;
  tab.events.visibilitychange();
  assert.equal(await pending, null);
});

test('opt-out cancels only speculative work while a popup scan is in flight', async () => {
  for (const mode of ['preload', 'manual', 'join']) {
    const tab = await preloadTab();
    let signal, finish;
    const start = job => new Promise(resolve => {
      signal = job.controller.signal;
      finish = () => resolve({ courses: [] });
    });
    const pending = mode === 'manual'
      ? tab.cache.run('A', 'popup', {}, start)
      : tab.cache.run('A', null, { preload: true }, start);
    const joined = mode === 'join' && tab.cache.run('A', 'popup', {}, assert.fail);
    tab.events.setting({ preloadCourses: { newValue: false } });
    assert.equal(signal.aborted, mode === 'preload');
    finish();
    const data = await pending;
    if (mode === 'preload') assert.equal(data, null);
    else {
      if (joined) assert.equal(await joined, data);
      assert.equal((await tab.cache.run('A', 'popup', {}, assert.fail)).cached, true);
    }
  }
});

test('dashboard routes exclude Moodle modules and support one installation prefix', async () => {
  const doc = { querySelector: () => null, querySelectorAll: () => [] };
  const location = new URL(origin);
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', { URL, location, document: doc });
  for (const root of ['/', '/26271/', '/moodle/']) {
    for (const path of ['', 'index.php', 'my', 'my/', 'my/index.php', 'my/courses.php']) {
      location.pathname = root + path;
      assert.equal((await scan(origin)).overviewUrl, origin + root + 'my/courses.php', location.pathname);
    }
    for (const path of ['course/index.php', 'calendar/', 'mod/forum/index.php', 'grade/', 'admin/index.php',
      'report/', 'badges/', 'blocks/', 'user/', 'message/', 'nested/extra/index.php']) {
      location.pathname = root + path;
      assert.equal((await scan(origin)).unsupported, true, location.pathname);
    }
    location.pathname = root + 'mod/assign/index.php';
    assert.equal((await scan(origin)).assignmentPage, true);
    location.pathname = root + 'login/index.php';
    assert.equal((await scan(origin)).login, true);
  }
});

test('preload stops observing course cards as soon as the tab hides', async () => {
  let hide, disconnected = false;
  const document = {
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener(name, fn) { hide = fn; },
    removeEventListener(name, fn) { assert.equal(hide, fn); hide = null; }
  };
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    URL, document, location: new URL(origin + '/my/courses.php'), setTimeout, clearTimeout,
    MutationObserver: class { observe() {} disconnect() { disconnected = true; } }
  });
  const result = scan(origin, null, null, { preload: true });
  document.hidden = true;
  hide();
  assert.equal(await result, null);
  assert.ok(disconnected);
  assert.equal(hide, null);
});

test('an empty classic index tries the overview and valid empty pages get a short cache', async () => {
  const location = new URL(origin + '/26271/course/view.php?id=42');
  const doc = { querySelector: () => null, querySelectorAll: () => [] };
  const calls = [];
  let now = 0;
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    URL, location, document: doc, AbortController, AbortSignal, performance: { now: () => now },
    window: { addEventListener() {}, removeEventListener() {} }, chrome: { extension: { inIncognitoContext: false } },
    setTimeout() {}, clearTimeout() {}, DOMParser: class { parseFromString() { return doc; } },
    async fetch(url) { calls.push(url.pathname); return { ok: true, url: url.href, text: async () => '' }; }
  });
  const lookup = () => scan(origin, { id: '42', page: location.href }, null, { manualCache: true });
  assert.equal((await lookup()).length, 0);
  assert.deepEqual(calls, ['/26271/mod/assign/index.php', '/26271/course/overview.php']);
  now = 29999;
  await lookup();
  assert.equal(calls.length, 2);
  now++;
  await lookup();
  assert.equal(calls.length, 4);
});

test('course status lookup falls back on partial matches and keeps verified entries', async () => {
  const location = new URL(origin + '/course/view.php?id=42');
  const link = id => origin + '/mod/assign/view.php?id=' + id;
  const calls = [];
  let fail, now = 0;
  function row(id, status) {
    const cell = value => ({ textContent: value, getAttribute: () => null, querySelector: () => null });
    const tr = { hasAttribute: () => false, querySelector: () => null, cells: [null, cell(''), cell(status)] };
    return { textContent: 'Task', getAttribute: () => link(id), closest: key => key === 'tr' ? tr : { cellIndex: 0 } };
  }
  const doc = rows => ({ querySelector: () => null, querySelectorAll: () => rows });
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    URL, location, document: doc([]), AbortSignal, performance: { now: () => now },
    DOMParser: class {
      parseFromString(key) {
        return doc(key === 'classic' ? [row(1, 'Submitted for grading'), row(2, ''), row(99, 'Reopened')]
          : [row(1, 'No submission'), row(2, 'Draft (not submitted)'), row(3, 'No attempt')]);
      }
    },
    async fetch(url) {
      calls.push(url.pathname);
      const classic = url.pathname.includes('/mod/assign/');
      if (classic && fail) return { status: fail, ok: false, url: url.href };
      return { ok: true, url: url.href, text: async () => classic ? 'classic' : 'modern' };
    }
  });
  const lookup = urls => scan(origin, { id: '42', page: location.href, urls });
  const rows = await lookup([link(1), link(2), link(3)]);
  assert.deepEqual(Array.from(rows, r => [r.url, r.status]), [
    [link(1), 'Submitted for grading'], [link(2), 'Draft (not submitted)'], [link(3), 'No attempt']
  ]);
  assert.deepEqual(calls, ['/mod/assign/index.php', '/course/overview.php']);
  calls.length = 0;
  assert.equal((await lookup([link(1)])).length, 1);
  assert.deepEqual(calls, ['/mod/assign/index.php']);
  for (fail of [401, 403, 429, 503]) {
    now += 60_000;
    calls.length = 0;
    assert.equal((await lookup([link(2)])).length, 0);
    if (fail === 429 || fail === 503) assert.equal((await lookup([link(2)])).length, 0);
    assert.deepEqual(calls, ['/mod/assign/index.php']);
  }
});

test('late course cards extend the wait, unrelated dashboard mutations do not', async () => {
  const links = [];
  const requests = [];
  let observer, limit, settle, restarts = 0;
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    URL, AbortSignal, location: new URL(origin + '/my/courses.php'),
    document: { querySelector: () => null, querySelectorAll: () => links },
    MutationObserver: class {
      constructor(change) { observer = change; }
      observe() {}
      disconnect() {}
    },
    setTimeout(callback) {
      if (!limit) limit = callback;
      else { settle = callback; restarts++; }
      return callback;
    },
    clearTimeout(timer) { if (timer === settle) settle = null; },
    async fetch(url) { requests.push(url.href); return { ok: false }; }
  });
  const pending = scan(origin);
  const card = id => ({ href: origin + '/course/view.php?id=' + id, title: 'Test', closest: () => null });
  links.push(card(2));
  observer();
  observer();
  links.push(card(3));
  observer();
  observer();
  assert.equal(restarts, 2);
  assert.deepEqual(requests, []);
  settle();
  await pending;
  assert.deepEqual(requests, links.map(link => link.href));
});

test('a dashboard without overview and a visible empty filter finish without waiting', async () => {
  for (const path of ['/my', '/my/', '/my/index.php', '/my/courses.php']) {
    const empty = { closest: () => null };
    const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
      URL, location: new URL(origin + '/26271' + path),
      document: {
        querySelector: s => s.includes('empty-message') ? empty : null,
        querySelectorAll: () => []
      },
      MutationObserver: class { constructor() { assert.fail('unexpected wait'); } }
    });
    const result = await scan(origin);
    assert.equal(result.overviewUrl, origin + '/26271/my/courses.php');
    if (path.endsWith('courses.php')) assert.equal(result.courses.length, 0);
    else assert.equal(result.landing, true);
  }
});

test('dashboard starts with two readers and stays at two on failed requests without referrers or cached pages, retaining the Moodle prefix', async () => {
  const links = Array.from({ length: 12 }, (_, i) => ({
    href: origin + '/26271/course/view.php?id=' + (i + 2),
    title: '\u2066Course\u202e ' + i,
    closest: () => null
  }));
  const requests = [];
  let peak = 0, active = 0;
  const location = new URL(origin + '/26271/my');
  const scope = { querySelectorAll: () => links };
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    URL, location, AbortSignal,
    document: { querySelector: s => s.includes('block_myoverview') ? scope : null },
    async fetch(url, options) {
      requests.push({ href: url.href, options });
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return { ok: false };
    }
  });
  const { courses } = await scan(origin);
  assert.equal(peak, 2);
  assert.deepEqual(requests.map(r => r.href), links.map(link => link.href));
  assert.equal(courses[0].courseName, 'Course 0');
  assert.equal(courses.length, 12);
  for (const { options } of requests) {
    assert.equal(options.cache, 'no-store');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.mode, 'same-origin');
  }
  location.pathname = '/26271/course/view.php';
  location.search = '?id=2';
  await scan(origin, { page: location.href, id: '2' });
  assert.equal(requests.at(-1).href, origin + '/26271/mod/assign/index.php?id=2');
});

test('leaving My courses stops the queue and discards partial results', async () => {
  const location = new URL(origin + '/26271/my/courses.php');
  const links = Array.from({ length: 8 }, (_, i) => ({
    href: origin + '/26271/course/view.php?id=' + (i + 2), title: 'Test', closest: () => null
  }));
  const requests = [], progress = [];
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    URL, location, AbortSignal,
    document: { querySelector: () => null, querySelectorAll: () => links },
    chrome: { runtime: { async sendMessage(message) { progress.push(message); } } },
    async fetch(url) {
      requests.push(url.href);
      await Promise.resolve();
      location.href = origin + '/login/index.php';
      return { ok: false };
    }
  });
  assert.equal(await scan(origin, null, 'scan-1'), null);
  assert.equal(requests.length, 2);
  assert.deepEqual(progress.map(p => [p.scanId, p.checked, p.total]), [['scan-1', 0, 8]]);
});

test('Moodle keeps mixed-case resource URLs intact and strips bidi controls from labels', async () => {
  const raw = origin + '/26271/PluginFile.PHP/42/lecture%E2%80%AE.pdf';
  const link = {
    getAttribute: key => key === 'href' ? raw : null, closest: () => null,
    textContent: '', querySelector: () => null
  };
  const doc = {
    title: 'Course: Demo\u061c title',
    querySelector: () => null,
    querySelectorAll: selector => selector.includes('pluginfile.php" i') ? [link] : []
  };
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    URL, location: new URL(origin + '/26271/course/view.php?id=42'), document: doc
  });
  const { courseName, items: [file] } = await scan(origin);
  assert.equal(courseName, 'Demo title');
  assert.equal(file.url, raw);
  assert.equal(file.id, origin + '/26271/pluginfile.php/42/lecture\u202e.pdf');
  assert.equal(file.title, 'lecture.pdf');
  assert.equal(file.filename, 'lecture.pdf');
  link.textContent = 'Lab\u200f one';
  assert.equal((await scan(origin)).items[0].title, 'Lab one');
});

test('one course link sweep excludes the index and prefers activity icons before fallback images', async () => {
  let sweeps = 0, checks = 0, fallbacks = 0;
  const image = src => ({ getAttribute: name => name === 'src' ? src : null });
  function link(path, indexed = false, icon = null) {
    return {
      textContent: 'Lab',
      getAttribute: name => name === 'href' ? path : null,
      closest(selector) {
        if (!selector.includes('#courseindex')) return null;
        checks++;
        return indexed && selector.includes('#courseindex-content') ? {} : null;
      },
      querySelector: selector => selector.includes('img.activityicon') && selector.includes('img.iconlarge') ? icon : null,
      querySelectorAll() { fallbacks++; return [image('/f/presentation-24')]; }
    };
  }
  const links = [
    link('/mod/resource/view.php?id=1', false, image('/f/pdf-24')),
    link('/mod/resource/view.php?id=2', false, image('/unknown')),
    link('/mod/assign/view.php?id=3&extra=ignored'), link('/mod/folder/view.php?id=4'),
    link('/pluginfile.php/5/notes.pdf', true), link('/mod/assign/view.php?id=6', true),
    link('/mod/folder/view.php?id=7', true)
  ];
  const document = {
    querySelector: () => null,
    querySelectorAll(selector) {
      if (!selector.includes('a[href')) return [];
      sweeps++;
      return links;
    }
  };
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    URL, location: new URL(origin + '/course/view.php?id=42'), document
  });
  const data = await scan(origin);
  assert.equal(sweeps, 1);
  assert.equal(checks, links.length);
  assert.equal(fallbacks, 1);
  assert.deepEqual(Array.from(data.items, item => item.fileType), ['PDF', 'PPT']);
  assert.deepEqual(Array.from(data.assignments, item => item.url), [origin + '/mod/assign/view.php?id=3']);
  assert.equal(data.folderCount, 1);
});

test('SPeCTRUM query icons identify files locally without changing resource URLs', async () => {
  const portal = 'https://spectrum.um.edu.my';
  const icon = name => '/theme/image.php?theme=remui&component=core&image=' + name + '&filtericon=1';
  const cases = [
    [icon('f%2Fpdf'), 'PDF'],
    [icon('f%2fpdf-24'), 'PDF'],
    [icon('f%2Fpdf_64'), 'PDF'],
    [portal + icon('f%2Fpdf'), 'PDF', 'data-src'],
    [icon('f%2Fdocument'), 'DOC'],
    [icon('f%2Fpresentation'), 'PPT'],
    [icon('f%2Fspreadsheet'), 'XLS'],
    [icon('f%2Fmp4_24'), 'MP4'],
    [icon('f%2Funknown') + '&description=pdf', 'FILE'],
    [icon('f%2F%ZZ'), 'FILE'],
    [icon('monologo'), 'FILE']
  ];
  const urls = cases.map((_, i) => portal + '/mod/resource/view.php?id=' + (i + 10) + '&redirect=1');
  const links = cases.map(([src, , attr = 'src'], i) => {
    const icon = { alt: 'File', getAttribute: k => k === attr ? src : null };
    return {
      textContent: 'Lecture ' + i, closest: () => null, getAttribute: k => k === 'href' ? urls[i] : null,
      querySelector: q => q.includes('img.activityicon') ? icon : null,
      querySelectorAll: () => [icon]
    };
  });
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    URL, location: new URL(portal + '/course/view.php?id=4'),
    document: { querySelector: () => null, querySelectorAll: s => s.startsWith('a[') ? links : [] },
    fetch: () => assert.fail('type detection must not open resources')
  });
  const { items } = await scan(portal);
  assert.deepEqual(Array.from(items, item => item.url), urls);
  assert.deepEqual(Array.from(items, item => [item.fileType, item.isPdf]),
    cases.map(([, type]) => [type, type === 'PDF']));
  assert.doesNotMatch(JSON.stringify(items), /theme\/image\.php/);
});

test('wrapped Moodle time takes precedence over localized text', async () => {
  const time = { dateTime: '2026-11-29T06:30:00+08:00' };
  const label = { textContent: 'Due:', nextSibling: { querySelector: () => time, textContent: 'Esok' } };
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    URL, location: new URL(origin + '/mod/assign/view.php?id=42'),
    document: {
      querySelector: () => null,
      querySelectorAll: selector => selector.includes('activity-dates') ? [label] : []
    }
  });
  assert.equal((await scan(origin)).assignments[0].due, time.dateTime);
});

test('LearnWorlds cleans fallback titles and download attributes while preserving the request', () => {
  const site = 'https://kolektif.org';
  const node = {
    tagName: 'A', download: 'Notes\u202e.pdf', innerText: 'Download',
    closest: () => null, getClientRects: () => [1], hasAttribute: key => key === 'download',
    getAttribute: key => key === 'href' ? '/attachments/My%E2%80%AE.pdf' : ''
  };
  const scan = runInNewContext(readFileSync(join(__dirname, '../popup/learnworlds.js'), 'utf8') +
      '\nscanLearnWorldsPage', {
    URL, location: new URL(site + '/path-player?courseid=abcd'),
    document: {
      title: 'My\u2066 Course\u2069', querySelector: () => null,
      querySelectorAll: selector => selector.includes('a[href]') ? [node] : []
    }
  });
  const { courseName, items: [file] } = scan(site);
  assert.equal(courseName, 'My Course');
  assert.equal(file.title, 'Notes.pdf');
  assert.equal(file.filename, file.title);
  assert.equal(file.url, site + '/attachments/My%E2%80%AE.pdf');
});

test('section pages without a course ID find only non-inline folders and clean their titles', async () => {
  const folders = [1, 2, 3].map(id => ({
    textContent: 'Notes Folder',
    closest: s => s.startsWith('li.activity') ? { querySelector: () => id === 1 ? null : {} } : null,
    getAttribute: () => '/26271/mod/folder/view.php?id=' + id, querySelector: () => null
  }));
  const doc = { querySelector: () => null, querySelectorAll: s => s.includes('mod/folder') ? folders : [] };
  const file = { getAttribute: () => '/pluginfile.php/1/a.pdf', closest: () => null, querySelector: () => null };
  const location = new URL(origin + '/26271/course/section.php?id=1');
  const calls = [];
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    location, URL, document: doc, AbortSignal, AbortController, window: new EventTarget(),
    fetch: async u => { calls.push(u.href); return { ok: true, url: u.href, text: async () => '' }; },
    DOMParser: class { parseFromString() {
      return { querySelector: () => null, querySelectorAll: s => s.includes('resource/view') ? [file] : [] };
    } }
  });
  assert.equal((await scan(origin)).folderCount, 1);
  assert.equal(calls.length, 0);
  const payload = await scan(origin, null, null, { folderPage: location.href });
  assert.equal(payload.items[0].section, 'Notes');
  assert.deepEqual(calls, [origin + '/26271/mod/folder/view.php?id=1']);
});

test('busy folders stop other folder reads and block a status lookup in the same document', async () => {
  const location = new URL(origin + '/course/view.php?id=4');
  const folders = [1, 2, 3, 4].map(id => ({
    textContent: 'Notes Folder', closest: () => null, querySelector: () => null,
    getAttribute: () => '/mod/folder/view.php?id=' + id
  }));
  const calls = [];
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    location, URL, AbortSignal, AbortController, window: new EventTarget(),
    document: { querySelector: () => null, querySelectorAll: q => q.includes('mod/folder') ? folders : [] },
    async fetch(url) { calls.push(url.pathname); return { ok: false, status: 503 }; }
  });
  const result = await scan(origin, null, 'popup', { folderPage: location.href });
  assert.ok(result.folderBusy);
  assert.equal(result.folderFailed, 4);
  await scan(origin, { page: location.href, id: '4' });
  assert.deepEqual(calls, ['/mod/folder/view.php', '/mod/folder/view.php']);
});

test('pagehide aborts both active folder reads and leaves the third unrequested', async () => {
  const location = new URL(origin + '/course/view.php?id=5');
  const folders = [1, 2, 3].map(id => ({
    textContent: 'Folder', closest: () => null, querySelector: () => null,
    getAttribute: () => '/mod/folder/view.php?id=' + id
  }));
  const signals = [], window = new EventTarget();
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    location, URL, window, AbortSignal, AbortController,
    document: { querySelector: () => null, querySelectorAll: q => q.includes('mod/folder') ? folders : [] },
    fetch(url, { signal }) {
      signals.push(signal);
      return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    }
  });
  const result = scan(origin, null, 'popup', { folderPage: location.href });
  assert.equal(signals.length, 2);
  window.dispatchEvent(new Event('pagehide'));
  assert.equal(await result, null);
  assert.equal(signals.length, 2);
  assert.ok(signals.every(signal => signal.aborted));
});

test('a manual dashboard join is fresh and monotonic expiry ignores wall clock changes', async () => {
  const location = new URL(origin + '/my/courses.php');
  const link = { href: origin + '/course/view.php?id=24', closest: () => null, title: 'Course' };
  const doc = { querySelector: () => null, querySelectorAll: () => [link] };
  let release, count = 0, now = 0, wall = 100;
  const waiting = new Promise(resolve => { release = resolve; });
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', {
    URL, location, document: doc, AbortSignal, AbortController,
    chrome: { extension: { inIncognitoContext: false } }, window: { addEventListener() {}, removeEventListener() {} },
    Date: { now: () => wall }, performance: { now: () => now }, setTimeout() {}, clearTimeout() {},
    async fetch(url) { count++; await waiting; return { url: url.href, ok: true, text: async () => '<main></main>' }; },
    DOMParser: class { parseFromString() { return { querySelector: () => null, querySelectorAll: () => [] }; } }
  });
  const open = () => scan(origin, null, null, { manualCache: true });
  const first = open(), join = open();
  release();
  assert.equal((await first).checkedAt, 100);
  assert.ok(!(await join).cached);
  wall = 900000;
  assert.equal((await open()).cached, true);
  assert.equal(count, 1);
  wall = 10;
  now = 300000;
  assert.ok(!(await open()).cached);
  assert.equal(count, 2);
});

test('file hints respect course, revision, private context and page lifetime', async () => {
  const location = new URL(origin + '/course/view.php?id=12');
  const link = {
    textContent: 'Lecture', getAttribute: k => k === 'href' ? '/mod/resource/view.php?id=3' : '',
    closest: () => null, querySelector: () => null, querySelectorAll: () => []
  };
  const document = { querySelector: () => null, querySelectorAll: s => s.includes('resource/view') ? [link] : [] };
  let hide;
  const chrome = { extension: { inIncognitoContext: false } };
  const { scan, remember } = runInNewContext(source + '\n({ scan:scanMoodlePageInTab, remember:rememberCheckedType })', {
    URL, location, chrome, document, window: { addEventListener(name, fn) { hide = fn; } }
  });
  const initial = await scan(origin);
  const type = async () => (await scan(origin)).items[0].fileType;
  const save = (key, revision) => remember(location.href, key, initial.items[0].id, revision, 'MP4');
  assert.equal(await type(), 'FILE');
  save('different', '');
  save(initial.courseKey, 'older');
  assert.equal(await type(), 'FILE');
  save(initial.courseKey, '');
  assert.equal(await type(), 'MP4');
  hide();
  chrome.extension.inIncognitoContext = true;
  save(initial.courseKey, '');
  assert.equal(await type(), 'FILE');
});

function recoveryPage(count, respond) {
  const location = new URL(origin + '/26271/my/courses.php');
  const links = Array.from({ length: count }, (_, index) => ({
    href: origin + '/26271/course/view.php?id=' + (index + 2), title: 'Course ' + index, closest: () => null
  }));
  const calls = [];
  let now = 0, active = 0, peak = 0;
  const env = {
    URL, location, AbortSignal, AbortController,
    document: { hidden: false, querySelector: () => null, querySelectorAll: () => links },
    chrome: { extension: { inIncognitoContext: false }, runtime: { async sendMessage() {} } },
    window: { addEventListener() {}, removeEventListener() {} },
    performance: { now: () => now }, Date: { now: () => 10000 + now },
    setTimeout(fn, delay) { if (delay <= 1000) { now += delay; fn(); } }, clearTimeout() {},
    DOMParser: class {
      parseFromString(body) {
        return { querySelector: q => body === 'login' && q.includes('#page-login') ? {} : null,
          querySelectorAll: () => [] };
      }
    },
    async fetch(url, options) {
      const id = Number(url.searchParams.get('id'));
      calls.push(id);
      peak = Math.max(peak, ++active);
      try {
        const reply = await respond(id, calls.filter(x => x === id).length, options);
        return { ok: true, url: url.href, text: async () => '<main></main>', ...reply };
      } finally { active--; }
    }
  };
  const scan = runInNewContext(source + '\nscanMoodlePageInTab', env);
  return { calls, env, scan, get peak() { return peak; }, advance(ms) { now += ms; },
    open: (refresh = false) => scan(origin, null, 'popup', { manualCache: true, refresh }) };
}

test('preload waits for a stable roster and skips unstable, cancelled or oversized lists', async () => {
  for (const mode of ['ready', 'timeout', 'aborted', 'oversized', 'login']) {
    const page = recoveryPage(mode === 'oversized' ? 13 : 2, () => ({}));
    const tab = await preloadTab();
    const controller = new AbortController();
    const timers = new Map();
    let change, disconnected = false, busy = true, login = false;
    Object.assign(page.env, {
      courseDashboard: tab.cache,
      MutationObserver: class {
        constructor(callback) { change = callback; }
        observe() {}
        disconnect() { disconnected = true; }
      },
      setTimeout(fn, delay) { timers.set(delay, fn); return delay; },
      clearTimeout(delay) { timers.delete(delay); }
    });
    const { document } = page.env;
    document.closest = () => busy;
    document.querySelector = selector => login && selector.includes('page-login-index') ? {} : null;
    document.addEventListener = document.removeEventListener = () => {};
    const scan = runInNewContext(source + '\nscanMoodlePageInTab', page.env);
    const pending = scan(origin, null, null, { preload: true, signal: controller.signal });
    assert.deepEqual([...timers.keys()], [15000]);
    busy = false;
    change();
    const settle = timers.get(200);
    change();
    assert.equal(timers.get(200), settle, 'unrelated mutations leave the quiet interval intact');
    busy = true;
    change();
    assert.ok(!timers.has(200));
    assert.deepEqual(page.calls, []);
    if (mode === 'timeout') timers.get(15000)();
    else if (mode === 'aborted') controller.abort();
    else {
      busy = false;
      change();
      login = mode === 'login';
      timers.get(200)();
    }
    await pending;
    assert.equal(timers.size, 0);
    assert.ok(disconnected);
    assert.deepEqual(page.calls, mode === 'ready' ? [2, 3] : []);
    if (mode === 'ready') {
      assert.ok((await page.open()).cached);
      assert.deepEqual(page.calls, [2, 3]);
    }
  }
});

test('UTM with preload off reuses successful pages until the original deadline and aborts on pagehide', async () => {
  const tab = await preloadTab({ enabled: false });
  let pending;
  const page = recoveryPage(2, (id, attempt, options) => {
    if (id === 3 && attempt === 1) return { ok: false, status: 403 };
    if (id === 2 && attempt === 3) {
      pending = options.signal;
      return new Promise(resolve => pending.addEventListener('abort', () => resolve({})));
    }
    return {};
  });
  page.env.courseDashboard = tab.cache;
  const advance = ms => { tab.advance(ms); page.advance(ms); };
  const first = await page.open();
  assert.equal(first.courses[1].failure, 'access');
  advance(10_000);
  const retry = await page.open();
  assert.equal(retry.reused, 1);
  assert.equal(retry.checkedAt, first.checkedAt);
  advance(289_999);
  assert.equal((await page.open()).cached, true);
  assert.deepEqual(page.calls, [2, 3, 3]);
  advance(1);
  assert.ok(!(await page.open()).cached);
  assert.deepEqual(page.calls, [2, 3, 3, 2, 3]);
  const refresh = page.open(true);
  assert.equal(pending.aborted, false);
  tab.events.pagehide();
  assert.equal(pending.aborted, true);
  assert.equal(await refresh, null);
  assert.ok(!(await page.open()).cached);
  assert.deepEqual(tab.calls, [], 'no background reads');
});

test('private UTM dashboards never install a preloader or reuse a manual scan', async () => {
  const tab = await preloadTab({ privateTab: true });
  assert.equal(tab.cache, undefined);
  const page = recoveryPage(1, () => ({}));
  page.env.chrome.extension.inIncognitoContext = true;
  await page.open();
  await page.open();
  assert.deepEqual(page.calls, [2, 2]);
  assert.equal(page.env.courseManualScan, undefined);
});

test('dashboard retries transient reads only once without increasing concurrency', async () => {
  const page = recoveryPage(6, async (id, attempt) => {
    if (id === 2 || attempt > 1 && id !== 7) return {};
    if (id === 3) throw new TypeError('network');
    return { ok: false, status: 502 };
  });
  const data = await page.open();
  assert.equal(page.peak, 2);
  assert.equal(data.courses.filter(c => !c.unavailable).length, 5);
  assert.equal(data.courses[5].failure, 'server');
  assert.equal(page.calls.filter(id => id === 2).length, 1);
  assert.equal(page.calls.length, 11);
});

test('one plain 503 slows new reads, preserves successes and never retries the busy course', async () => {
  const times = [];
  let following = 0;
  const page = recoveryPage(6, async (id, attempt) => {
    times.push(page.env.performance.now());
    if (id === 2 && attempt === 1) return { ok: false, status: 503 };
    if (id > 3) {
      assert.equal(++following, 1);
      await new Promise(resolve => setImmediate(resolve));
      following--;
    }
    return {};
  });
  const first = await page.open();
  assert.equal(first.courses[0].failure, 'busy');
  assert.deepEqual(page.calls, [2, 3, 4, 5, 6, 7]);
  assert.deepEqual(times, [0, 0, 1000, 2000, 3000, 4000]);
  assert.equal((await page.open(true)).reused, 5, 'Refresh keeps partial data during cooldown');
  assert.equal(page.calls.length, 6);
  page.advance(60_000);
  assert.equal((await page.open()).reused, 5);
  assert.deepEqual(page.calls, [2, 3, 4, 5, 6, 7, 2]);
});

test('pagehide releases a slow scan without waiting a second or requesting more courses', async () => {
  const page = recoveryPage(5, id => id === 2 ? { ok: false, status: 503 } : {});
  const timers = new Set();
  page.env.window = new EventTarget();
  page.env.setTimeout = (callback, ms) => {
    assert.equal(ms, 1000);
    timers.add(callback);
    return callback;
  };
  page.env.clearTimeout = timer => timers.delete(timer);
  const result = page.open();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(timers.size, 1);
  page.env.window.dispatchEvent(new Event('pagehide'));
  assert.equal(await result, null);
  assert.equal(timers.size, 0);
  assert.deepEqual(page.calls, [2, 3]);
});

test('hiding a throttled manual dashboard cancels queued requests', async () => {
  const page = recoveryPage(5, id => id === 2 ? { ok: false, status: 503 } : {});
  page.env.setTimeout = (wake, ms) => {
    if (ms === 1000) {
      page.env.document.hidden = true;
      wake();
    }
  };
  const data = await page.open();
  assert.deepEqual(page.calls, [2, 3]);
  assert.equal(data.courses[1].unavailable, undefined);
  assert.ok(data.courses.slice(2).every(c => c.failure === 'busy'));
});

test('a second 503 pauses the queue, including pending retries and popup reopens', async () => {
  for (const first of ['busy', 'network', 'timeout']) {
    let down = true;
    const page = recoveryPage(6, id => {
      if (!down) return {};
      if (id === 2 && first === 'network') throw new TypeError('offline');
      if (id === 2 && first === 'timeout') throw new DOMException('late', 'TimeoutError');
      return { ok: false, status: 503 };
    });
    const data = await page.open();
    assert.ok(data.courses.every(c => c.unavailable));
    const requests = [...page.calls];
    assert.ok(requests.length <= (first === 'busy' ? 2 : 3));
    assert.equal(new Set(requests).size, requests.length);
    down = false;
    page.advance(59_999);
    assert.equal((await page.open()).retryAfterMs, 1);
    assert.equal((await page.open(true)).retryAfterMs, 1);
    assert.deepEqual(page.calls, requests);
    page.advance(1);
    assert.ok((await page.open()).courses.every(c => !c.unavailable));
  }
});

test('Retry-After honors both HTTP dates and seconds, even on the first 503', async () => {
  for (const value of ['120', new Date(130000).toUTCString()]) {
    const page = recoveryPage(5, () => ({ ok: false, status: 503, headers: { get: () => value } }));
    page.env.Date.parse = Date.parse;
    await page.open();
    page.advance(119_999);
    await page.open(true);
    assert.equal(page.calls.length, 2);
    page.advance(1);
    await page.open();
    assert.equal(page.calls.length, 4);
  }
});

test('the document cooldown covers preloads, retries and refresh without exposing course data', async () => {
  const tab = await preloadTab();
  const page = recoveryPage(6, (id, attempt) => id === 2 && attempt === 1 ? { ok: false, status: 503 } : {});
  page.env.courseDashboard = tab.cache;
  const first = await page.scan(origin, null, null, { preload: true });
  assert.ok(first.courses[0].unavailable);
  assert.equal(first.courses[1].failure, undefined);
  assert.equal((await page.open()).reused, 1);
  assert.equal((await page.open(true)).reused, 1);
  assert.deepEqual(page.calls, [2, 3]);
  assert.equal(typeof page.env.courseScanPauseUntil, 'number');
  page.advance(60_000);
  tab.advance(60_000);
  assert.equal((await page.open()).reused, 1);
  assert.deepEqual(page.calls, [2, 3, 2, 4, 5, 6, 7]);
});

test('only missing pages are rechecked and recovery does not extend the original cache lifetime', async () => {
  const page = recoveryPage(3, (id, attempt) =>
    id === 3 && attempt === 1 ? { ok: false, status: 403 } : {});
  const first = await page.open();
  assert.equal(first.courses[1].failure, 'access');
  page.advance(30_000);
  const recovered = await page.open();
  assert.deepEqual(page.calls, [2, 3, 4, 3]);
  assert.equal(recovered.reused, 2);
  assert.equal(recovered.checkedAt, first.checkedAt);
  assert.ok((await page.open()).cached);
  page.advance(270_000);
  assert.ok(!(await page.open()).cached);
  assert.equal(page.calls.length, 7);
  await page.open(true);
  assert.equal(page.calls.length, 10);
});

test('login, throttle, redirect, isolated timeout with no successes and parse errors do not retry', async () => {
  for (const [reason, respond] of [
    ['login', () => ({ ok: false, status: 401 })],
    ['login', () => ({ text: async () => 'login' })],
    ['login', () => ({ url: origin + '/26271/login/index.php' })],
    ['busy', () => ({ ok: false, status: 429 })],
    ['busy', () => ({ ok: false, status: 503, headers: { get: () => '120' } })],
    ['redirect', () => ({ url: 'https://example.invalid/26271/course/view.php?id=2' })],
    ['redirect', () => ({ url: origin + '/26271/course/view.php?id=4' })],
    ['timeout', () => { throw Object.assign(new Error(), { name: 'TimeoutError' }); }],
    ['redirect', () => ({ ok: false, type: 'opaqueredirect' })],
    ['access', () => ({ ok: false, status: 403 })],
    ['unavailable', () => ({ text: async () => '' })],
    ['unavailable', () => ({ ok: false, status: 404 })]
  ]) {
    const page = recoveryPage(1, respond);
    assert.equal((await page.open()).courses[0].failure, reason);
    assert.equal(page.calls.length, 1);
  }
  for (const status of [401, 429]) {
    const page = recoveryPage(8, () => ({ ok: false, status }));
    assert.ok((await page.open()).courses.every(c => c.unavailable));
    assert.equal(page.calls.length, 2, 'stop scheduling after the first two in-flight responses');
  }
});

test('passive dashboard reads do not schedule retry traffic and sign-in invalidates partial reuse', async () => {
  let login = false;
  const page = recoveryPage(2, id => id === 2 ? {} : { ok: false, status: login ? 401 : 503 });
  page.env.document.hidden = true;
  await page.open();
  assert.deepEqual(page.calls, [2, 3]);
  login = true;
  page.advance(60_000);
  await page.open();
  await page.open();
  assert.deepEqual(page.calls, [2, 3, 3, 2, 3]);
});


test('only fast foreground reads expand from two to three and a slow response retires the extra reader', async () => {
  const releases = new Map();
  const page = recoveryPage(9, id => new Promise(resolve => releases.set(id, resolve)));
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const result = page.open();
  await tick();
  assert.deepEqual(page.calls, [2, 3]);
  releases.get(2)({});
  releases.get(3)({});
  await tick();
  assert.equal(page.calls.length, 5);
  assert.equal(page.peak, 3);
  page.advance(2600);
  for (const id of [4, 5, 6]) releases.get(id)({});
  await tick();
  assert.equal(page.calls.length, 7);
  for (const id of [7, 8, 9, 10]) {
    releases.get(id)({});
    await tick();
  }
  assert.equal((await result).courses.length, 9);
});

test('a popup joining slow preload stays at two readers and speculation never retries', async () => {
  for (const join of [false, true]) {
    let request;
    const page = recoveryPage(7, async id => {
      page.advance(2700);
      if (id === 2) return { ok: false, status: 503 };
      return {};
    });
    page.env.courseDashboard = { run(key, id, options, start) {
      const job = {};
      const result = start(job);
      if (join) job.join('popup');
      request = job;
      return result;
    } };
    await page.scan(origin, null, null, { preload: true });
    assert.ok(request.congested);
    assert.equal(page.peak, 2);
    assert.equal(request.paused, 'busy');
    assert.deepEqual(page.calls, [2, 3], 'a joined preload still stops on the first 503');
  }
});

test('one course timeout can recover with a longer deadline, never in a total outage or a hidden tab', async () => {
  for (const mode of ['recovered', 'outage', 'hidden', 'twice', 'paused']) {
    const deadlines = [];
    const page = recoveryPage(4, (id, attempt, options) => {
      assert.equal(options.redirect, 'manual');
      if (mode === 'paused' && id === 4) return { ok: false, status: 429 };
      if (mode === 'outage' || (id <= 3 && (attempt === 1 || mode === 'twice'))) {
        throw new DOMException('late', 'TimeoutError');
      }
      return {};
    });
    page.env.AbortSignal = { any: AbortSignal.any, timeout(ms) {
      deadlines.push(ms);
      return AbortSignal.timeout(ms);
    } };
    page.env.document.hidden = mode === 'hidden';
    const result = await page.open();
    const eligible = ['recovered', 'twice'].includes(mode);
    assert.equal(page.calls.length, mode === 'paused' ? 4 : eligible ? 5 : 4, mode);
    assert.deepEqual(deadlines.slice(0, 4), [15000, 15000, 15000, 15000]);
    if (eligible) assert.equal(deadlines[4], 10000);
    if (mode === 'recovered') assert.equal(result.courses.filter(c => c.unavailable).length, 1);
    if (mode === 'outage') assert.ok(result.courses.every(c => c.failure === 'timeout'));
  }
});

test('a late failure in the last borrowed slot still gets bounded server recovery', async () => {
  let release;
  const page = recoveryPage(4, (id, attempt) => id === 5 && attempt === 1 ?
    new Promise(resolve => { release = resolve; }) : {});
  const result = page.open();
  await new Promise(resolve => setImmediate(resolve));
  release({ ok: false, status: 502 });
  assert.ok((await result).courses.every(c => !c.unavailable));
  assert.equal(page.calls.length, 5);
});

test('status capability hints are root-specific, ephemeral, and exclude private windows', async () => {
  for (const unsupported of [{ status: 404 }, { type: 'opaqueredirect' }]) {
    const location = new URL(origin + '/a/course/view.php?id=5');
    const calls = [], timers = [], listeners = {};
    const doc = { querySelector: () => null, querySelectorAll: () => [] };
    let login = false;
    const chrome = { extension: { inIncognitoContext: false } };
    const env = {
      location, URL, document: doc, chrome, window: { addEventListener(k, fn) { listeners[k] = fn; } },
      AbortSignal: { timeout(ms) { timers.push(ms); return AbortSignal.timeout(ms); } },
      DOMParser: class { parseFromString() { return doc; } },
      async fetch(url, options) {
        calls.push(url.pathname);
        assert.equal(options.redirect, 'manual');
        assert.equal(options.referrerPolicy, 'no-referrer');
        assert.equal(options.cache, 'no-store');
        if (login) return { status: 401, ok: false };
        if (url.pathname.includes('overview')) return { ...unsupported, ok: false };
        return { url: url.href, ok: true, text: async () => '<main></main>' };
      }
    };
    const scan = runInNewContext(source + '\nscanMoodlePageInTab', env);
    const read = () => scan(origin, { page: location.href, id: '5' });
    await read();
    await read();
    assert.deepEqual(calls, ['/a/mod/assign/index.php', '/a/course/overview.php', '/a/mod/assign/index.php']);
    location.pathname = '/b/course/view.php';
    await read();
    assert.equal(calls.length, 5);
    login = true;
    await read();
    assert.equal(env.courseStatusRoots.size, 0);
    login = false;
    await read();
    assert.equal(calls.length, 8);
    listeners.pagehide();
    assert.equal(env.courseStatusRoots, undefined);
    chrome.extension.inIncognitoContext = true;
    await read();
    await read();
    assert.equal(calls.length, 12);
    assert.equal(env.courseStatusRoots, undefined);
    assert.ok(timers.every(t => t === 10000));
  }
});

test('progress streams titles before status and shares a single missing fallback probe', async () => {
  const page = recoveryPage(6, () => ({}));
  const messages = [];
  let release;
  const pendingStatus = new Promise(resolve => { release = resolve; });
  let indexes = 0, fallbacks = 0;
  const root = origin + '/26271/';
  page.env.chrome.runtime.sendMessage = async m => messages.push(structuredClone(m));
  page.env.DOMParser = class {
    parseFromString(body) {
      const { id, status } = JSON.parse(body);
      const cell = textContent => ({ textContent, getAttribute: () => null, querySelector: () => null });
      const tr = { hasAttribute: () => false, querySelector: () => null,
        cells: [null, cell(''), cell(id === '2' ? 'Submitted for grading' : '')] };
      const link = { textContent: 'Task ' + id, getAttribute: () => root + 'mod/assign/view.php?id=' + id,
        closest: s => s === 'tr' ? tr : s === 'td,th' ? { cellIndex: 0 } : null, querySelector: () => null };
      return { title: 'Course ' + id, querySelector: () => null,
        querySelectorAll: q => (status ? q.startsWith('tr ') : q.includes('assign/view.php')) ? [link] : [] };
    }
  };
  page.env.fetch = async url => {
    const id = url.searchParams.get('id');
    const status = url.pathname.includes('/mod/assign/');
    if (status) {
      indexes++;
      await pendingStatus;
    }
    if (url.pathname.endsWith('/overview.php')) {
      fallbacks++;
      await new Promise(resolve => setImmediate(resolve));
      return { ok: false, status: 404 };
    }
    return { ok: true, url: url.href, text: async () => JSON.stringify({ id, status }) };
  };
  const result = page.open();
  await new Promise(resolve => setImmediate(resolve));
  const first = messages.find(m => m.checking);
  assert.equal(first.checked, 0);
  assert.equal(first.course.assignments[0].title, 'Task 2');
  assert.equal(first.course.items, undefined);
  assert.ok(indexes > 0);
  release();
  await result;
  const checked = messages.find(m => !m.checking && m.course?.assignments?.[0]?.url === first.course.assignments[0].url);
  assert.equal(checked.course.assignments[0].status, 'Submitted for grading');
  assert.equal(fallbacks, 1);
  assert.equal(indexes, 6);
  assert.ok(messages.every((m, i) => !i || m.checked >= messages[i - 1].checked));
  await page.open(true);
  assert.equal(indexes, 12);
  assert.equal(fallbacks, 1);
});
