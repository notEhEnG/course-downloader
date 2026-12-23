'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

function controls() {
  const nodes = new Map();
  const timers = new Map();
  const env = {
    TextEncoder, crypto: require('node:crypto').webcrypto, URL, MoodleSites: { kolektif: 'https://kolektif.org' },
    assignmentPanel: () => ({}), PortalPicker: { mount() {} },
    document: {
      addEventListener() {},
      querySelector(key) {
        if (!nodes.has(key)) nodes.set(key, { addEventListener() {} });
        return nodes.get(key);
      }
    },
    window: { addEventListener() {} },
    chrome: { runtime: { onMessage: { addListener() {} } } },
    setTimeout(fn, delay) { timers.set(fn, delay); return fn; },
    clearTimeout(timer) { timers.delete(timer); }
  };
  const src = readFileSync(join(__dirname, '../popup/popup.js'), 'utf8');
  const scanner = readFileSync(join(__dirname, '../popup/scanner.js'), 'utf8');
  const shared = readFileSync(join(__dirname, '../course.js'), 'utf8');
  return runInNewContext(shared + '\n' + scanner + '\n' + src.slice(0, src.lastIndexOf("command({ type: 'GET_JOB_STATE'")) +
    '\nsite = new URL("https://elearning.utm.my");' +
    '\nlet renders = 0; renderList = () => { cancelSearch(); renders++; }; setupTypes = () => {};' +
    '\n({ folderFilter, folderHint, activeFileLabel, search, list, applyResolvedType, bytesOnly, indexFile, matchesTerms,' +
    ' scanPreferences, chrome, get renders() {return renders;},' +
    ' setFiles(items, hidden, courseName) { course = { items, courseName }; filesUnseen = hidden; }, timers })', { ...env, timers });
}

test('history rechecks four IDs per batch and suspends work when hidden or closed', async () => {
  const calls = [], timers = new Map(), events = new EventTarget();
  const document = Object.assign(new EventTarget(), {
    hidden: true, getElementById: () => ({ addEventListener() {}, querySelectorAll: () => [] })
  });
  let poll;
  const history = runInNewContext(readFileSync(join(__dirname, '../popup/history.js'), 'utf8') +
    '\nDownloadHistory', {
    document, window: events, HTMLDialogElement: class { closedBy() {} },
    setTimeout(fn, delay) { timers.set(fn, delay); return fn; }, clearTimeout: fn => timers.delete(fn),
    setInterval(fn) { poll = fn; return 1; }, clearInterval() { poll = null; },
    chrome: { downloads: {
      onErased: { addListener() {} }, onChanged: { addListener() {} },
      async search({ id }) { calls.push(id); return [{ id, state: 'complete', exists: true }]; }
    } }
  });
  async function step(ms) {
    assert.equal(timers.size, 1);
    const [fn, delay] = timers.entries().next().value;
    assert.equal(delay, ms);
    timers.delete(fn);
    await fn();
  }
  history.watch([1, 1, 2, 3, 4, 5, 6, 7, 8, 9], new Set());
  poll();
  assert.equal(timers.size, 0);
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  await step(0);
  assert.deepEqual(calls, [1, 2, 3, 4]);
  await step(250);
  assert.deepEqual(calls, [1, 2, 3, 4, 5, 6, 7, 8]);
  events.dispatchEvent(new Event('pagehide'));
  assert.equal(timers.size, 0);
  assert.equal(poll, null);
});

test('folder filter uses only appended files and keeps a matching choice', () => {
  const { folderFilter, folderHint } = controls();
  const pick = (value, ...types) => folderFilter({
    items: ['PDF', ...types].map(fileType => ({ fileType })), folderAdded: types.length
  }, value);
  assert.equal(pick('PDF'), 'PDF');
  assert.equal(pick('PDF', 'DOCX', 'DOCX'), 'DOCX');
  assert.equal(pick('PDF', 'PPTX', 'ZIP'), 'all');
  assert.equal(pick('all', 'PPTX'), 'all');
  assert.equal(pick('ZIP', 'PPTX', 'ZIP'), 'ZIP');
  assert.equal(folderHint(1), '1 folder (open course to scan)');
  assert.equal(folderHint(2), '2 folders (open course to scan)');
});

test('large searches restart a single 60ms timer, block stale actions and release on render', () => {
  const ui = controls();
  ui.setFiles(Array(99));
  ui.search.oninput();
  assert.equal(ui.renders, 1);
  ui.setFiles(Array(100));
  ui.search.oninput();
  ui.search.oninput();
  assert.equal(ui.renders, 1);
  assert.equal(ui.list.inert, true);
  assert.deepEqual([...ui.timers.values()], [60]);
  [...ui.timers.keys()][0]();
  assert.equal(ui.list.inert, false);
  assert.equal(ui.renders, 2);
});

test('type resolution updates the data but does not render unseen dashboard files', () => {
  const ui = controls();
  for (const hidden of [true, false]) {
    const item = { id: '1', fileType: 'FILE' };
    ui.setFiles([item], hidden);
    ui.applyResolvedType(new Set(['1']), 'PDF');
    assert.equal(item.isPdf, true);
    assert.equal(ui.renders, hidden ? 0 : 1);
  }
});

test('file search uses indexed fields, excludes URLs and reindexes a resolved format', () => {
  const ui = controls();
  let reads = 0;
  const file = { id: 'one', courseName: 'SKEM', section: 'Week 3', fileType: 'FILE',
    get title() { reads++; return 'Lab notes'; }, filename: 'intro', url: 'https://example.org/private' };
  ui.setFiles([file], true);
  ui.indexFile(file);
  assert.ok(ui.matchesTerms(file, ['lab', 'skem', 'week', '3', 'intro']));
  assert.ok(!ui.matchesTerms(file, ['lab', 'private']));
  assert.ok(!ui.matchesTerms(file, ['ppt']));
  assert.equal(reads, 1);
  ui.applyResolvedType(new Set(['one']), 'PPTX');
  assert.ok(ui.matchesTerms(file, ['week', '3', 'ppt']));
  assert.ok(!ui.matchesTerms(file, ['file']));
  assert.equal(reads, 2);
});

test('single-course search ignores the page title but dashboard search includes each course', () => {
  const ui = controls();
  const file = { title: 'Syllabus', filename: 'intro.pdf', section: 'Week 1', fileType: 'PDF' };
  ui.setFiles([file], false, 'SKEM1001 Circuit Design');
  ui.indexFile(file);
  assert.ok(!ui.matchesTerms(file, ['design']));
  assert.ok(ui.matchesTerms(file, ['week', 'intro']));
  const overview = { ...file, courseName: 'SKEM1001 Circuit Design', courseFolder: 'Circuits' };
  ui.indexFile(overview);
  assert.ok(ui.matchesTerms(overview, ['design', 'intro']));
});

test('only byte ticks within an unchanged running batch can skip row updates', () => {
  const { bytesOnly } = controls();
  const job = { courseKey: 'course', startedAt: 1, status: 'running', items: [
    { id: 'a', status: 'downloading', bytesReceived: 5 }, { id: 'b', status: 'queued' }
  ] };
  const next = structuredClone(job);
  assert.ok(!bytesOnly(null, next));
  next.items[0].totalBytes = 30;
  assert.ok(bytesOnly(job, next));
  next.items[0].bytesReceived = 20;
  assert.ok(bytesOnly(job, next));
  for (const change of [{ courseKey: 'other' }, { startedAt: 2 }, { status: 'done' },
    { phase: 'saving' }, { items: next.items.slice(1) }]) {
    assert.ok(!bytesOnly(job, { ...next, ...change }));
  }
  for (const change of [{ id: 'c' }, { status: 'resolving' }, { fileType: 'MP4' },
    { resolvedFilename: 'notes' }, { error: 'failed' }]) {
    assert.ok(!bytesOnly(job, { ...next, items: [next.items[0], { ...next.items[1], ...change }] }));
  }
});

test('a scan reads global settings and all folder keys together with defaults', async () => {
  const ui = controls();
  const calls = [];
  ui.chrome.storage = { local: { async get(keys) {
    calls.push(keys);
    return { preloadCourses: false, renameMode: 'smart', [keys.find(k => k.startsWith('folder:v2:'))]: { name: 'Lab' } };
  } } };
  const { prefs, folders } = await ui.scanPreferences([{ courseKey: 'a' }, { courseKey: 'b' }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].filter(key => key.startsWith('folder:v2:')).length, 2);
  assert.deepEqual([...calls[0].filter(key => !key.startsWith('folder:v2:'))].sort(),
    ['bundle', 'bundleVideos', 'folder:a', 'folder:b', 'preloadCourses', 'renameMode', 'skipSaved']);
  assert.equal(folders[0].name, 'Lab');
  assert.equal(folders[1].name, undefined);
  assert.equal(prefs.preloadCourses, false);
  assert.equal(prefs.renameMode, 'smart');
  assert.equal(prefs.bundle, true);
  assert.equal(prefs.bundleVideos, false);
  assert.equal(prefs.skipSaved, true);
});

test('active file label is short, whitespace-normalized and safe for Unicode', () => {
  const { activeFileLabel } = controls();
  assert.equal(activeFileLabel(), '');
  assert.equal(activeFileLabel({ filename: 'Lab.pdf' }), 'Lab.pdf');
  assert.equal(activeFileLabel({ title: '  Weekly\n  notes  ' }), 'Weekly notes');
  assert.equal(activeFileLabel({ title: '📚'.repeat(60) }), '📚'.repeat(47) + '…');
});
