'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const source = readFileSync(join(__dirname, '../popup/scanner.js'), 'utf8');
const origin = 'https://elearning.utm.my';

const preloadSource = readFileSync(join(__dirname, '../popup/preload.js'), 'utf8');

async function preloadTab({ privateTab = false, enabled = true, saveData = false } = {}) {
  const events = {}, timers = new Map(), calls = [];
  const window = { addEventListener(name, fn) { events[name] = fn; } };
  window.top = window;
  let now = 0;
  const env = {
    location: new URL(origin + '/26271/my/courses.php'), window,
    document: { hidden: false, addEventListener: window.addEventListener },
    performance: { now: () => now }, navigator: { connection: { saveData } },
    requestIdleCallback(fn) { fn(); }, cancelIdleCallback() {},
    AbortController, chrome: {
      extension: { inIncognitoContext: privateTab }, runtime: { id: 'test' },
      storage: { local: {
        async get() { return { preloadCourses: enabled }; },
        onChanged: { addListener(fn) { events.setting = fn; } }
      } }
    },
    setTimeout(fn, delay) { timers.set(fn, now + delay); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
    async scanMoodlePageInTab(...args) { calls.push(args); }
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
  tab.advance(150);
  tab.document.hidden = true;
  tab.events.visibilitychange();
  tab.advance(1000);
  assert.equal(tab.calls.length, 0);
  tab.document.hidden = false;
  tab.events.visibilitychange();
  tab.advance(500);
  tab.advance(120000);
  assert.equal(tab.calls.length, 1);
  assert.equal(tab.calls[0][3].preload, true);
  tab.events.visibilitychange();
  tab.events.pageshow({ persisted: true });
  tab.advance(600000);
  assert.equal(tab.calls.length, 1, 'no automatic rescans after cache expiry or tab switches');
});

test('dashboard memory expires and never reuses failed, changed, refreshed or disabled scans', async () => {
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
  assert.equal((await scan('B')).serial, 8);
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

test('dashboard reads four courses at a time without referrers or cached pages, retaining the Moodle prefix', async () => {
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
  assert.equal(peak, 4);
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
  assert.equal(requests.length, 4);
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
    location, URL, document: doc, AbortSignal,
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
    async fetch(url) { count++; await waiting; return { url: url.href, ok: true, text: async () => '' }; },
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
