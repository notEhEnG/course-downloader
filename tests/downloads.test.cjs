'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const manifest = require('../manifest.json');

const origin = 'https://elearning.utm.my';
const mmu = 'https://ebwise.mmu.edu.my';
const day = 24 * 60 * 60 * 1000;
const pdf = origin + '/pluginfile.php/12/mod_resource/content/0/Lecture.pdf';
const item = { id: 'slot-1', url: origin + '/mod/resource/view.php?id=1&sesskey=private', title: 'Lecture', isPdf: true };

function worker(initialState = 'in_progress') {
  const local = {};
  const session = {};
  const records = new Map();
  const progress = [];
  const messages = [];
  const requests = [];
  const lookups = [];
  const timers = new Map();
  const alarms = new Map();
  const errors = [];
  const names = [];
  let timerId = 0;
  let downloadId = 200;
  let now = 100 * day;

  function event() {
    const callbacks = [];
    return {
      addListener: callback => callbacks.push(callback),
      emit: (...args) => callbacks.map(callback => callback(...args))
    };
  }

  function area(data) {
    return {
      get: async key => ({ [key]: structuredClone(data[key]) }),
      set: async entries => Object.assign(data, structuredClone(entries)),
      remove: async key => {
        for (const name of [key].flat()) delete data[name];
      }
    };
  }

  const chrome = {
    runtime: {
      getManifest: () => manifest,
      id: 'course-downloader',
      getURL: path => 'chrome-extension://course-downloader/' + path,
      onMessage: event(),
      onStartup: event(),
      onInstalled: event(),
      sendMessage: async ({ job }) => progress.push(structuredClone(job))
    },
    alarms: {
      onAlarm: event(),
      create: async (name, options) => alarms.set(name, structuredClone(options)),
      clear: async name => alarms.delete(name)
    },
    windows: { onRemoved: event() },
    permissions: { getAll: async () => ({ origins: [origin + '/*', mmu + '/*'] }) },
    storage: { local: area(local), session: area(session) },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
    downloads: {
      onChanged: event(),
      onErased: event(),
      download: async options => {
        requests.push(options);
        const id = downloadId++;
        records.set(id, {
          id, state: initialState, exists: true, filename: 'C:\\Downloads\\' + options.filename,
          byExtensionId: chrome.runtime.id, mime: 'application/pdf', finalUrl: options.url, totalBytes: -1, bytesReceived: 0
        });
        return id;
      },
      search: async ({ id }) => {
        lookups.push(id);
        return records.has(id) ? [structuredClone(records.get(id))] : [];
      },
      cancel: async id => { records.get(id).state = 'interrupted'; }
    }
  };

  function run(file) {
    vm.runInContext(readFileSync(join(__dirname, '..', file), 'utf8'), env, { filename: file });
  }

  const env = vm.createContext({
    chrome, URL, AbortController, TextEncoder, crypto: webcrypto,
    Date: class extends Date { static now() { return now; } },
    console: { error: (...args) => errors.push(args) },
    setTimeout: (callback, delay) => {
      timers.set(++timerId, { callback, delay });
      return timerId;
    },
    clearTimeout: id => timers.delete(id),
    fetch: async url => {
      messages.push(url);
      return response(pdf);
    },
    importScripts: (...files) => files.forEach(file => run(join('background', file)))
  });
  run('background/service-worker.js');
  const folder = vm.runInContext('CourseFolder', env);
  const rename = folder.rename;
  folder.rename = (entry, original, mode) => {
    names.push({ entry, original, mode });
    return rename(entry, original, mode);
  };

  function send(type, args = {}, sender) {
    sender ||= { id: chrome.runtime.id,
      url: chrome.runtime.getURL('popup/popup.html') };
    return new Promise(resolve => {
      assert.deepEqual(chrome.runtime.onMessage.emit({ type, ...args }, sender, data => resolve(structuredClone(data))), [true]);
    });
  }

  async function flush() {
    await new Promise(resolve => setImmediate(resolve));
    await vm.runInContext('queue', env);
  }

  async function start(items = [item], options = {}) {
    const result = await send('START_DOWNLOADS', { items, origin, courseName: 'Engineering', ...options });
    assert.equal(result.ok, true);
    await flush();
    return session.downloadJob;
  }

  async function tickPoll() {
    const polling = [...timers].filter(([, timer]) => timer.delay === 1000);
    assert.equal(polling.length, 1);
    const [id, { callback }] = polling[0];
    timers.delete(id);
    callback();
    await flush();
  }

  return {
    send, start, flush, env, chrome, progress, requests, messages, lookups, errors, names,
    local, session, records, timers, alarms, tickPoll, advance: days => { now += days * day; }
  };
}

function response(url, mime = 'application/pdf', extra = {}) {
  return { url, ok: true, headers: new Headers({ 'content-type': mime }), ...extra };
}

test('history defaults to 180 days and honors existing retention settings', async () => {
  const w = worker('complete');
  assert.deepEqual(await w.send('GET_HISTORY'), { entries: [], days: 180, trackedCount: 0 });
  assert.deepEqual(w.local, {});
  assert.deepEqual((await w.send('MATCH_HISTORY', { items: [item], track: true })).newIds, [item.id]);
  assert.equal((await w.start()).completed, 1);
  assert.equal(w.local.downloadHistory.entries.length, 1);
  assert.equal(w.local.downloadHistory.days, 180);
  for (const days of [0, 7, 30, 90, 180]) {
    w.local.downloadHistory = { days, entries: [] };
    assert.equal((await w.send('GET_HISTORY')).days, days);
  }
  w.local.downloadHistory = { days: 'invalid', entries: [] };
  assert.equal((await w.send('GET_HISTORY')).days, 0);
});

test('history without a saved duration defaults to 180 days and expires records at that boundary', async () => {
  const w = worker();
  w.local.downloadHistory = {
    entries: [{ title: 'Lecture notes', status: 'saved', time: 100 * day }],
    seen: [{ key: 'resource', time: 100 * day }]
  };
  w.advance(179);
  const current = await w.send('GET_HISTORY');
  assert.equal(current.days, 180);
  assert.equal(current.entries.length, 1);
  assert.equal(current.trackedCount, 1);
  w.advance(1);
  assert.deepEqual(await w.send('GET_HISTORY'), { days: 180, entries: [], trackedCount: 0 });
  assert.equal(w.local.downloadHistory.days, 180);
});

test('split mode isolates job messages and refuses a private download in a regular worker', async () => {
  assert.equal(manifest.incognito, 'split');
  const w = worker();
  w.session.downloadJob = { incognito: true, status: 'done', items: [item] };
  assert.equal((await w.send('GET_JOB_STATE')).job, null);
  const reply = await w.send('START_DOWNLOADS', { items: [item], origin, incognito: true });
  assert.equal(reply.ok, false);
  assert.equal(w.requests.length, 0);
  assert.deepEqual(w.local, {});
});

test('private workers suppress history, skip matching and badge updates even without a popup flag', async () => {
  const w = worker('complete');
  const session = vm.runInContext('DownloadSession', w.env);
  const records = new Map();
  session.isPrivate = true;
  session.set = async (key, value) => records.set(key, structuredClone(value));
  session.get = async key => structuredClone(records.get(key));
  let badges = 0;
  w.chrome.action.setBadgeText = async () => { badges++; };
  const reply = await w.send('START_DOWNLOADS', { items: [item], origin, skipSaved: true });
  assert.ok(reply.ok);
  await w.flush();
  const job = (await w.send('GET_JOB_STATE')).job;
  assert.equal(job.incognito, true);
  assert.equal(job.skipSaved, false);
  assert.equal(badges, 0);
  assert.deepEqual(w.session, {});
  assert.deepEqual(await w.send('GET_HISTORY'), { days: 0, entries: [] });
  assert.deepEqual(await w.send('MATCH_HISTORY', { items: [item], track: true }), { ids: [], days: 0 });
  assert.equal((await w.send('CLEAR_HISTORY')).ok, false);
  assert.deepEqual(w.local, {});
});

test('history stays off when disabled and skips incognito outcomes', async () => {
  const w = worker('complete');
  const history = vm.runInContext('DownloadHistory', w.env);
  await history.record({ incognito: true }, item, 'saved');
  await history.recordBatch({ incognito: true }, [item]);
  assert.deepEqual(w.local, {});
  assert.deepEqual(await w.send('SET_HISTORY', { days: 0 }), { entries: [], days: 0 });
  const disabled = w.local.downloadHistory;
  assert.equal((await w.start()).completed, 1);
  assert.deepEqual(await w.send('MATCH_HISTORY', { items: [item] }), { ids: [], days: 0 });

  assert.deepEqual(await w.send('MATCH_HISTORY', { items: [item], track: true }), { ids: [], days: 0 });
  assert.equal(w.local.downloadHistory, disabled);
  assert.deepEqual(await w.send('SET_HISTORY', { days: 30 }), { entries: [], days: 30, trackedCount: 0 });
  assert.equal((await w.start()).completed, 1);
  assert.equal(w.local.downloadHistory.entries.length, 1);
  w.local.skipSaved = true;
  assert.deepEqual(await w.send('SET_HISTORY', { days: 0 }), { entries: [], days: 0 });
  assert.equal(w.local.skipSaved, undefined);
  assert.equal((await w.start()).completed, 1);
  assert.deepEqual(await w.send('GET_HISTORY'), { entries: [], days: 0 });
});

test('history retains only redacted labels, basenames, outcomes and digests; expiry and clear honor retention', async () => {
  const w = worker('complete');
  await w.send('SET_HISTORY', { days: 7 });
  await w.start([{ ...item, title: 'Lecture https://example.com/secret', courseName: 'Lab C:\\private\\class' }]);
  w.advance(4);
  w.env.fetch = async () => response(origin + '/login/index.php', 'text/html');
  await w.start([{ ...item, title: 'Week 2', filename: 'C:\\private\\Week02.pdf' }]);
  let history = await w.send('GET_HISTORY');
  assert.deepEqual(history.entries, [
    { title: 'Week 2', filename: 'Week02.pdf', courseName: 'Engineering', status: 'failed', time: 104 * day, downloadId: null },
    { title: 'Lecture', filename: 'Lecture.pdf', courseName: 'Lab', status: 'saved', time: 100 * day, downloadId: 200 }
  ]);
  assert.match(w.local.downloadHistory.entries[1].key, /^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(w.local), /(?:private|https:|C:|sesskey)/i);
  w.advance(3);
  w.chrome.runtime.onStartup.emit();
  await w.flush();
  assert.equal(w.local.downloadHistory.entries.length, 1);
  assert.deepEqual(await w.send('SET_HISTORY', { days: 90 }), { entries: history.entries.slice(0, 1), days: 90, trackedCount: 0 });
  assert.deepEqual(await w.send('CLEAR_HISTORY'), { entries: [], days: 90, trackedCount: 0 });
  assert.deepEqual(await w.send('GET_HISTORY'), { entries: [], days: 90, trackedCount: 0 });
});

test('history keeps the newest 1000 outcomes when full', async () => {
  const w = worker('complete');
  const oldEntries = Array.from({ length: 1000 }, (_, i) => ({
    status: 'failed', time: 99 * day - i, title: 'Old attempt ' + i, downloadId: null
  }));
  w.local.downloadHistory = { days: 7, entries: oldEntries };
  await w.start();
  const history = await w.send('GET_HISTORY');
  assert.equal(history.entries.length, 1000);
  assert.equal(history.entries[0].downloadId, 200);
  assert.equal(history.entries.at(-1).title, 'Old attempt 998');
  assert.equal(w.local.downloadHistory.entries.length, 1000);
});

test('tracking is shared across views, redacted and unchanged on repeat scans', async () => {
  const w = worker();
  const scan = (items, track = true) => w.send('MATCH_HISTORY', { items, track });
  const first = { ...item, revision: 'hidden-revision', title: 'Secret lecture' };
  const dashboard = { id: 'dashboard', url: origin + '/mod/resource/view.php?redirect=1&id=1#part' };
  const normal = { ids: [], days: 180, newIds: [], updatedIds: [], mp4Ids: [] };
  const stored = w.local.downloadHistory;
  assert.deepEqual(await scan([first], false), normal);
  assert.equal(w.local.downloadHistory, stored);
  const invalid = { id: 'unknown', url: origin + '/login/index.php' };
  assert.deepEqual(await scan([first, invalid]), { ...normal, newIds: [first.id] });
  const baseline = w.local.downloadHistory;
  assert.match(baseline.seen[0].key, /^[0-9a-f]{64}$/);
  assert.match(baseline.seen[0].revision, /^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(w.local), /private|https:|sesskey|hidden-revision|secret lecture|slot-1/i);
  assert.deepEqual(await w.send('GET_HISTORY'), { days: 180, entries: [], trackedCount: 1 });
  w.advance(1);
  assert.deepEqual(await scan([dashboard]), normal);
  assert.deepEqual(await scan([first]), normal);
  assert.equal(w.local.downloadHistory, baseline);
  assert.deepEqual(w.messages, []);
  assert.deepEqual(w.lookups, []);
  w.advance(179);
  w.chrome.runtime.onStartup.emit();
  await w.flush();
  assert.deepEqual(w.local.downloadHistory.seen, []);
  assert.deepEqual((await scan([dashboard])).newIds, ['dashboard']);
  w.advance(7);
  assert.equal((await w.send('SET_HISTORY', { days: 7 })).trackedCount, 0);
  await scan([first]);
  await w.send('CLEAR_HISTORY');
  assert.deepEqual(w.local.downloadHistory.seen, []);
  await scan([first]);
  await w.send('SET_HISTORY', { days: 0 });
  assert.deepEqual(w.local.downloadHistory.seen, []);
});

test('only explicit changed revisions trigger updates, and only a successful save clears one', async () => {
  const w = worker('complete');
  await w.send('SET_HISTORY', { days: 180 });
  const scan = (file, track = true) => w.send('MATCH_HISTORY', { items: [file], track });
  const v1 = { ...item, revision: 'first-marker' };
  const v2 = { ...item, revision: 'second-marker' };
  assert.deepEqual((await scan(item)).newIds, [item.id]);
  assert.deepEqual((await scan(v1)).updatedIds, []);
  assert.deepEqual((await scan(v2)).updatedIds, [item.id]);
  assert.deepEqual((await scan(item, false)).updatedIds, [item.id]);
  await w.start([v2]);
  const saved = { ids: [item.id], days: 180, newIds: [], updatedIds: [], mp4Ids: [] };
  assert.deepEqual(await scan(v2), { ...saved, downloadIds: [200] });
  assert.deepEqual(w.local.downloadHistory.seen, []);
  const v3 = { ...item, revision: 'third-marker' };
  const pending = { ...saved, ids: [], updatedIds: [item.id] };
  assert.deepEqual(await scan(v3), pending);
  assert.deepEqual(await scan(v3), pending);
  const resolve = w.env.fetch;
  w.env.fetch = async () => response(origin + '/login/index.php', 'text/html');
  const failed = await w.start([item], { skipSaved: true });
  assert.equal(failed.failed, 1);
  assert.equal(failed.skipped, 0);
  assert.deepEqual(await scan(item), pending);
  w.env.fetch = resolve;
  const updated = await w.start([v3], { skipSaved: true });
  assert.equal(updated.completed, 1);
  assert.equal(updated.skipped, 0);
  assert.deepEqual(await scan(v3, false), { ...saved, downloadIds: [201] });
  assert.deepEqual(await scan(v3), { ...saved, downloadIds: [201] });
  assert.doesNotMatch(JSON.stringify(w.local), /-marker/);
  w.records.get(201).exists = false;
  assert.deepEqual(await scan(v3), { ...saved, ids: [] });
  assert.equal((await w.start([{ ...item, revision: 'fourth-marker' }], { skipSaved: true })).completed, 1);
});

test('skip compares a changed revision even without a scan and ignores failed attempts', async () => {
  const w = worker('complete');
  await w.send('SET_HISTORY', { days: 30 });
  await w.start([{ ...item, revision: '1' }]);
  const revised = { ...item, revision: '2' };
  assert.equal((await w.start([revised], { skipSaved: true })).completed, 1);
  assert.equal((await w.start([revised], { skipSaved: true })).skipped, 1);
  w.env.fetch = async () => response(origin + '/login/index.php', 'text/html');
  await w.start([{ ...item, revision: '3' }]);
  const match = await w.send('MATCH_HISTORY', { items: [revised], track: true });
  assert.deepEqual(match.ids, [item.id]);
  assert.deepEqual(match.newIds, []);
  assert.deepEqual(match.updatedIds, []);
});

test('a revision discovered during a download stays pending after the old job finishes', async () => {
  const w = worker();
  await w.send('SET_HISTORY', { days: 30 });
  await w.start([{ ...item, revision: '1' }]);
  w.advance(1);
  const scan = () => w.send('MATCH_HISTORY', { items: [{ ...item, revision: '2' }], track: true });
  assert.deepEqual((await scan()).newIds, [item.id]);
  w.records.get(200).state = 'complete';
  w.chrome.downloads.onChanged.emit({ id: 200, state: { current: 'complete' } });
  await w.flush();
  assert.equal(w.session.downloadJob.completed, 1);
  const result = await scan();
  assert.deepEqual(result.updatedIds, [item.id]);
  assert.deepEqual(result.ids, []);
  assert.equal((await w.start([item], { skipSaved: true })).skipped, 0);
});

test('matching remembers verified MP4 filenames and keeps pluginfile versions separate', async () => {
  const w = worker('complete');
  await w.send('SET_HISTORY', { days: 30 });
  const video = { ...item, url: pdf.replace('.pdf', '.mp4'), isPdf: false, fileType: 'mp4' };
  w.env.fetch = async () => response(video.url, 'video/mp4');
  assert.equal((await w.start([video])).completed, 1);
  const next = { ...video, id: 'next', url: video.url.replace('/content/0/', '/content/1/') };
  const match = await w.send('MATCH_HISTORY', { items: [video, next], track: true });
  assert.deepEqual(match.mp4Ids, [video.id]);
  assert.deepEqual(match.newIds, ['next']);
  assert.equal((await w.start([next], { skipSaved: true })).completed, 1);
  w.records.get(200).exists = false;
  assert.deepEqual((await w.send('MATCH_HISTORY', { items: [video], track: false })).mp4Ids, []);
});

test('scans bound discovery records to 1000 and prioritize new observations', async () => {
  const w = worker();
  await w.send('SET_HISTORY', { days: 180 });
  const items = Array.from({ length: 1001 }, (_, id) => ({
    id, url: origin + '/mod/resource/view.php?id=' + id, revision: '2026-12-20'
  }));
  await w.send('MATCH_HISTORY', { items: items.slice(0, 1000), track: true });
  await w.send('MATCH_HISTORY', { items: items.slice(1000), track: true });
  assert.equal(w.local.downloadHistory.seen.length, 1000);
  assert.deepEqual((await w.send('MATCH_HISTORY', { items: items.slice(999), track: true })).newIds, [999]);
});

test('preload authorization depends on the actual sender and its current grant', async () => {
  const w = worker();
  const sender = { id: w.chrome.runtime.id, frameId: 0, tab: { id: 2 }, url: mmu + '/my/courses.php' };
  const ask = patch => new Promise(resolve => {
    const accepted = w.chrome.runtime.onMessage.emit(
      { type: 'ALLOW_COURSE_PRELOAD', origin: mmu }, { ...sender, ...patch }, resolve);
    if (!accepted.includes(true)) resolve(false);
  });
  assert.ok(await ask({}));
  for (const patch of [{ frameId: 1 }, { id: 'another' }, { tab: { incognito: true } },
    { url: mmu + '/course/view.php?id=55' }, { url: 'https://kolektif.org/my/courses.php' },
    { url: 'https://spectrum.um.edu.my/my/courses.php' }, { url: 'https://unknown.example/my/courses.php' }]) {
    assert.equal(await ask(patch), false);
  }
  w.chrome.permissions.getAll = async () => ({ origins: [] });
  assert.equal(await ask({}), false);
  w.chrome.permissions.getAll = async () => { throw new Error(); };
  assert.equal(await ask({}), false);
  assert.deepEqual(w.requests, []);
});

test('history hashes each normalized revision once per scan or save batch', async () => {
  const w = worker();
  const history = vm.runInContext('DownloadHistory', w.env);
  const digests = [];
  w.env.crypto = { subtle: { digest(algorithm, data) {
    digests.push(new TextDecoder().decode(data));
    return webcrypto.subtle.digest(algorithm, data);
  } } };
  const items = Array.from({ length: 80 }, (_, id) => ({
    id, url: origin + '/mod/resource/view.php?id=' + id, downloadId: 78,
    revision: id % 2 ? 12345 : ' 12345 '
  }));
  await w.send('MATCH_HISTORY', { items, track: true });
  assert.equal(digests.filter(value => value === '12345').length, 1);
  await history.recordBatch({}, items);
  assert.equal(digests.filter(value => value === '12345').length, 2);
  assert.equal(w.local.downloadHistory.seen.length, 0);
  assert.equal(w.local.downloadHistory.entries.length, items.length);
  assert.doesNotMatch(JSON.stringify(w.local), /"12345"|https:/);
});

test('scans and saves visit unrelated history keys only a bounded number of times', async () => {
  const w = worker();
  const history = vm.runInContext('DownloadHistory', w.env);
  const items = Array.from({ length: 40 }, (_, id) => ({
    id, url: origin + '/mod/resource/view.php?id=' + id, downloadId: 55
  }));
  const unrelated = Array.from({ length: 100 }, (_, id) => ({
    key: 'other-' + id, status: 'saved', time: 100 * day, downloadId: id
  }));
  w.local.downloadHistory = { days: 7, entries: unrelated, seen: structuredClone(unrelated) };
  const { get } = w.chrome.storage.local;
  let visits = 0;
  w.chrome.storage.local.get = async key => {
    const data = await get(key);
    for (const record of [...data[key].entries, ...data[key].seen]) {
      const value = record.key;
      Object.defineProperty(record, 'key', { get() { visits++; return value; } });
    }
    return data;
  };
  await history.matches(items, false);
  assert.ok(visits <= unrelated.length * 8, 'scan should index unrelated records once');
  assert.deepEqual(w.lookups, []);
  visits = 0;
  await history.recordBatch({}, items);
  assert.ok(visits <= unrelated.length * 12, 'saving should not rescan all entries per item');
  assert.equal(w.local.downloadHistory.entries.length, unrelated.length + items.length);
});

test('a baseline evicted earlier in the same batch cannot supply a stale revision', async () => {
  const w = worker();
  const history = vm.runInContext('DownloadHistory', w.env);
  await history.recordBatch({}, [{ ...item, revision: 'first', downloadId: 1 }]);
  const entries = w.local.downloadHistory.entries;
  entries.unshift(...Array.from({ length: 999 }, () => ({ time: 100 * day, status: 'failed' })));
  await history.recordBatch({}, [{ ...item, url: pdf, downloadId: 2 }, { ...item, downloadId: 3 }]);
  const saved = w.local.downloadHistory.entries;
  assert.equal(saved.length, 1000);
  assert.equal(saved[0].revision, null);
  assert.deepEqual(saved.slice(0, 2).map(entry => entry.downloadId), [3, 2]);
});

test('indexed verification falls back by key, respects revision changes and checks Chrome afresh', async () => {
  const w = worker();
  const history = vm.runInContext('DownloadHistory', w.env);
  const first = { ...item, revision: 'one', downloadId: 41, filename: 'old.mp4' };
  const second = { ...first, downloadId: 42, filename: 'new.pdf' };
  const unrelated = { ...first, url: pdf, downloadId: 43 };
  const record = id => ({ id, exists: true, state: 'complete' });
  await history.recordBatch({}, [first, second, unrelated]);
  w.records.set(41, record(41));
  const scan = () => w.send('MATCH_HISTORY', { items: [first], track: false });
  assert.deepEqual((await scan()).mp4Ids, [first.id]);
  assert.deepEqual(w.lookups, [42, 41]);
  w.records.set(42, record(42));
  assert.deepEqual((await scan()).downloadIds, [42]);
  assert.deepEqual(w.lookups, [42, 41, 42]);

  await history.recordBatch({}, [{ ...second, revision: 'two' }, { ...second, revision: null }]);
  const { entries } = w.local.downloadHistory;
  assert.deepEqual(entries.map(e => e.downloadId), [42, 43, 41]);
  assert.equal(entries[2].key, null);
  assert.deepEqual((await scan()).updatedIds, [first.id]);
  assert.deepEqual(w.lookups, [42, 41, 42]);
});

test('archive outcomes share one write and one targeted Chrome lookup per scan without losing siblings', async () => {
  const w = worker();
  const history = vm.runInContext('DownloadHistory', w.env);
  const job = { archiveName: 'C:\\private\\Semester.zip', courseName: 'Lab' };
  const video = {
    ...item, id: 'video', url: origin + '/mod/resource/view.php?id=2', downloadId: 77,
    resolvedFilename: 'Lab/Recording.MP4', revision: 'clip-version'
  };
  const notes = { ...item, downloadId: 77, resolvedFilename: 'Lab/Notes.pdf', revision: 'pdf-version' };
  let reads = 0;
  let writes = 0;
  const { get, set } = w.chrome.storage.local;
  w.chrome.storage.local.get = key => { reads++; return get(key); };
  w.chrome.storage.local.set = value => { writes++; return set(value); };
  await history.recordBatch(job, [notes, video, { ...notes, title: 'Renamed' }]);
  assert.deepEqual([reads, writes], [1, 1]);
  const saved = await w.send('GET_HISTORY');
  assert.equal(saved.entries.length, 2);
  assert.equal(saved.entries[0].title, 'Renamed');
  assert.deepEqual(saved.entries.map(entry => [entry.filename, entry.archiveName, entry.downloadId]), [
    ['Notes.pdf', 'Semester.zip', 77], ['Recording.MP4', 'Semester.zip', 77]
  ]);
  assert.doesNotMatch(JSON.stringify(w.local), /private|https:|sesskey|C:|Lab\/|-version/i);
  const archive = {
    id: 77, state: 'complete', exists: true, filename: job.archiveName, byExtensionId: w.chrome.runtime.id
  };
  const queries = [];
  w.chrome.downloads.search = async query => {
    queries.push(structuredClone(query));
    return [structuredClone(archive)];
  };
  const scan = () => w.send('MATCH_HISTORY', { items: [notes, video], track: true });
  assert.deepEqual(await scan(), {
    ids: [notes.id, video.id], days: 180, newIds: [], updatedIds: [], mp4Ids: [video.id], downloadIds: [77]
  });
  assert.deepEqual(queries, [{ id: 77 }]);
  assert.equal((await history.verifiedDownload(video, await history.read())).filename, 'Recording.MP4');
  archive.byExtensionId = 'another-extension';
  assert.deepEqual((await scan()).ids, []);
  archive.byExtensionId = w.chrome.runtime.id;
  archive.exists = false;
  assert.deepEqual((await scan()).ids, []);
  assert.deepEqual(queries, Array(4).fill({ id: 77 }));
  archive.exists = true;
  notes.revision = 'changed';
  const revised = await scan();
  assert.deepEqual(revised.updatedIds, [notes.id]);
  assert.deepEqual(revised.ids, [video.id]);
  await history.record({ archiveName: 'https://private.example/archive.zip?sesskey=secret' },
    { ...video, resolvedFilename: 'Recording.MP4?sesskey=secret' }, 'saved');
  assert.doesNotMatch(JSON.stringify(w.local), /private|secret|sesskey|https:/i);
});

test('matching uses the Moodle resource identity and only existing Chrome download IDs', async () => {
  const w = worker('complete');
  await w.send('SET_HISTORY', { days: 30 });
  await w.start();
  await w.start([{ ...item, url: pdf }]);
  const items = [
    { id: 'course-overview-row', url: origin + '/mod/resource/view.php?redirect=1&id=1#part' },
    { id: 'query-pluginfile', url: origin + '/pluginfile.php?forcedownload=1&file=' + encodeURIComponent(new URL(pdf).pathname.slice('/pluginfile.php'.length)) },
    { id: 'other-portal', url: mmu + '/mod/resource/view.php?id=1' },
    { id: 'other-resource', url: origin + '/mod/resource/view.php?id=2' },
    { id: 'invalid-credentials', url: origin.replace('https://', 'https://test:password@') + '/mod/resource/view.php?id=1' }
  ];
  const matched = () => w.send('MATCH_HISTORY', { items });
  assert.deepEqual(await matched(), { ids: ['course-overview-row', 'query-pluginfile'], days: 30 });
  w.records.get(200).exists = false;
  assert.deepEqual(await matched(), { ids: ['query-pluginfile'], days: 30 });
  w.records.get(200).exists = true;
  w.records.get(200).state = 'interrupted';
  w.records.delete(201);
  assert.deepEqual(await matched(), { ids: [], days: 30 });
});

test('skip verifies immediately, avoids the resolver, and downloads again when the record is erased', async () => {
  const w = worker('complete');
  await w.send('SET_HISTORY', { days: 7 });
  await w.start([{ ...item, courseName: 'Per-item course' }], { renameMode: 'smart' });
  assert.equal(w.names[0].entry.courseName, 'Per-item course');
  assert.equal(w.names[0].original, 'Lecture.pdf');
  assert.equal(w.names[0].mode, 'smart');
  const savedFilename = w.session.downloadJob.items[0].resolvedFilename;
  const skipped = await w.start([item], { skipSaved: true });
  assert.equal(w.requests.length, 1);
  assert.equal(w.messages.length, 1);
  assert.equal(skipped.status, 'done');
  assert.deepEqual([skipped.skipped, skipped.completed, skipped.failed], [1, 0, 0]);
  assert.equal(skipped.items[0].status, 'skipped');
  assert.equal(skipped.items[0].downloadId, 200);
  assert.equal(skipped.items[0].resolvedFilename, savedFilename);

  await w.send('MATCH_HISTORY', { items: [item] });
  w.records.delete(200);
  const fallback = await w.start([item], { skipSaved: true });
  assert.equal(fallback.skipped, 0);
  assert.equal(fallback.completed, 1);
  assert.equal(w.requests.length, 2);
  assert.equal(w.messages.length, 2);
});

test('worker checks the sending extension page, including viewer frames and popup tabs', async () => {
  const w = worker();
  const { id, getURL, onMessage } = w.chrome.runtime;
  const popup = { id, tab: { id: 12 }, url: getURL('popup/popup.html') };
  const viewer = { id, tab: { id: 12 }, frameId: 1, url: getURL('viewer/viewer.html?embedded=1') };
  for (const sender of [{}, { ...popup, id: 'other' }, { id, url: origin + '/popup/popup.html' },
    { id, url: getURL('popup/popup.html.fake') }, viewer, { id, url: getURL('background/archive.html') }]) {
    assert.deepEqual(onMessage.emit({ type: 'CLEAR_HISTORY' }, sender, assert.fail), [false]);
  }
  assert.deepEqual(onMessage.emit({ type: 'ZIP_EVENT' }, popup, assert.fail), [false]);
  assert.deepEqual(onMessage.emit({ type: 'RESOLVE_PREVIEW', item }, popup, assert.fail), [false]);
  assert.equal((await w.send('GET_HISTORY', {}, popup)).days, 180);
  assert.deepEqual(onMessage.emit({ type: 'RESOLVE_PREVIEW', item }, viewer, assert.fail), [false]);
  assert.deepEqual(onMessage.emit({ type: 'CHECK_FILE_TYPE', item }, viewer, assert.fail), [false]);
});

test('Kolektif single downloads, history skip, reselect and revoked file permission', async () => {
  const w = worker('complete');
  const portal = 'https://kolektif.org';
  const storage = 'https://lwfiles.mycourse.app';
  const urls = [portal + '/attachments/guide.pdf', storage + '/63f733e46426c677d46a169b-public/doc.pdf?token=fixture'];
  const grants = [portal + '/*', storage + '/*'];
  w.chrome.permissions.getAll = async () => ({ origins: grants });
  w.env.fetch = async url => response(url);
  const options = { origin: portal, skipSaved: true, folderName: 'Lesson' };
  for (const url of urls) {
    const attachment = { ...item, url, id: url };
    assert.equal((await w.start([attachment], options)).completed, 1);
    assert.equal((await w.start([attachment], options)).skipped, 1);
    assert.equal((await w.start([{ ...attachment, redownload: true }], options)).completed, 1);
  }
  assert.deepEqual(w.requests.map(request => request.filename), [
    'Lesson/LECTURE NOTES/guide.pdf', 'Lesson/LECTURE NOTES/guide.pdf', 'Lesson/LECTURE NOTES/doc.pdf', 'Lesson/LECTURE NOTES/doc.pdf'
  ]);
  assert.doesNotMatch(JSON.stringify(w.local), /token=|https:|lwfiles/);
  grants.pop();
  const previous = w.session.downloadJob;
  for (const bundle of [false, true]) {
    const items = (bundle ? urls : urls.slice(1)).map(url => ({ ...item, url }));
    const failed = await w.send('START_DOWNLOADS', { origin: portal, items, bundle });
    assert.equal(failed.ok, false);
    assert.match(failed.error, /Allow file access/);
    assert.equal(w.session.downloadJob, previous);
  }
  assert.equal(w.requests.length, 4);
});

test('completed downloads require an allowed final URL or a valid original URL fallback', async () => {
  for (const [finalUrl, url, completed] of [
    [pdf, undefined, 1], ['', pdf, 1], [undefined, undefined, 0], [undefined, mmu, 0],
    [mmu, pdf, 0], ['not a URL', pdf, 0]
  ]) {
    const w = worker();
    await w.start();
    Object.assign(w.records.get(200), { state: 'complete', finalUrl, url });
    await w.tickPoll();
    assert.equal(w.session.downloadJob.completed, completed);
    assert.equal(w.session.downloadJob.failed, 1 - completed);
  }
});

test('probing a resource and embedded document omits referrers and cached responses', async () => {
  const w = worker();
  const probes = [];
  w.env.fetch = async (url, options) => {
    probes.push([options.referrerPolicy, options.cache]);
    return url === pdf ? response(pdf) : response(url, 'text/html', { text: () => '<iframe src="' + pdf + '"></iframe>' });
  };
  assert.equal((await w.env.resolveDownloadTarget(item, undefined, origin, true)).url, pdf);
  assert.deepEqual(probes, [['no-referrer', 'no-store'], ['no-referrer', 'no-store']]);
});

test('the viewer reads the validated direct or embedded PDF stream without a second fetch', async () => {
  const { readPdfBytes } = await import('../viewer/preview-data.mjs');
  for (const wrapped of [false, true]) {
    const w = worker();
    const requests = [];
    const signal = new AbortController().signal;
    const bytes = '%PDF-1.7\nfixture';
    w.env.fetch = async (url, options) => {
      assert.equal(options.signal, signal);
      requests.push(url);
      if (wrapped && url !== pdf) {
        return response(url, 'text/html', { text: async () => '<object data="' + pdf + '"></object>' });
      }
      return response(pdf, 'application/pdf', { body: new Response(bytes).body });
    };
    const target = await w.env.resolveDownloadTarget(wrapped ? item : { ...item, url: pdf }, signal, origin, true);
    assert.equal(new TextDecoder().decode(await readPdfBytes(target.response)), bytes);
    assert.deepEqual(requests, wrapped ? [item.url + '&redirect=1', pdf] : [pdf]);
    assert.equal(w.requests.length, 0);
  }
});

const recording = { ...item, isPdf: false, fileType: 'MP4', title: 'Recording' };

function stalledFetch(url, { signal }) {
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

async function expireProbe(w, delay) {
  assert.equal(w.timers.size, 1);
  const [[id, timer]] = w.timers;
  assert.equal(timer.delay, delay);
  w.timers.delete(id);
  timer.callback();
  await w.flush();
}

test('slow recording reopens once with a fresh grant and only one Chrome handoff', async () => {
  const w = worker('complete');
  const signals = [];
  w.env.fetch = async (url, options) => {
    signals.push(options.signal);
    return signals.length === 1 ? stalledFetch(url, options) : response(origin + '/pluginfile.php/9/Lab.mp4', 'video/mp4');
  };
  // A one-item retry uses the separate download path even with ZIP enabled.
  await w.start([recording], { bundle: true });
  assert.equal(w.requests.length, 0);
  await expireProbe(w, 25000);
  assert.equal(signals.length, 2);
  assert.notEqual(signals[0], signals[1]);
  assert.ok(signals.every(signal => signal.aborted));
  assert.equal(w.requests.length, 1);
  assert.equal(w.requests[0].filename, 'Engineering/VIDEOS/Lab.mp4');
  assert.equal(w.requests[0].conflictAction, 'uniquify');
  assert.equal(w.session.downloadJob.completed, 1);
  assert.equal(w.session.downloadJob.failed, 0);
  assert.equal(w.local.downloadHistory.entries.length, 1);
  assert.equal(w.timers.size, 0);
});

test('video opening timeout recovery is bounded and cancellation wins', async () => {
  for (const mode of ['cancel', 'denied', 'timeout', 'ordinary']) {
    const w = worker('complete');
    let reads = 0;
    w.env.fetch = (url, options) => { reads++; return stalledFetch(url, options); };
    await w.start([mode === 'ordinary' ? item : { ...recording, fileType: 'VIDEO' }]);
    if (mode === 'denied') w.chrome.permissions.getAll = async () => ({ origins: [] });
    await expireProbe(w, mode === 'ordinary' ? 18000 : 25000);
    if (mode === 'cancel' || mode === 'timeout') {
      assert.equal(w.session.downloadJob.items[0].retried, true);
      assert.equal(w.local.downloadHistory, undefined);
      if (mode === 'cancel') {
        await w.send('CANCEL_DOWNLOADS');
        await w.flush();
      } else await expireProbe(w, 25000);
    }
    const job = w.session.downloadJob;
    assert.equal(w.requests.length, 0);
    assert.equal(w.timers.size, 0);
    assert.equal(reads, mode === 'cancel' || mode === 'timeout' ? 2 : 1);
    if (mode === 'cancel') {
      assert.equal(job.status, 'cancelled');
      assert.equal(w.local.downloadHistory, undefined);
    } else {
      assert.equal(job.failed, 1);
      assert.equal(w.local.downloadHistory.entries.length, 1);
      assert.match(job.items[0].error, mode === 'denied' ? /access removed/ :
        mode === 'ordinary' ? /Timed out opening resource/ : /timed out twice/);
    }
  }
});

test('a rejected video link or an interrupted browser handoff is never retried', async () => {
  for (const mode of ['login', 'rate-limit', 'handoff']) {
    const w = worker('complete');
    let reads = 0;
    w.env.fetch = async url => {
      reads++;
      if (mode === 'login') return response(origin + '/login/index.php', 'text/html');
      if (mode === 'rate-limit') return response(url, 'text/html', { ok: false, status: 429 });
      return response(origin + '/pluginfile.php/9/Lab.mp4', 'video/mp4');
    };
    w.chrome.downloads.download = async options => {
      w.requests.push(options);
      throw new DOMException('Interrupted', 'AbortError');
    };
    const job = await w.start([recording]);
    assert.equal(reads, 1);
    assert.equal(w.requests.length, mode === 'handoff' ? 1 : 0);
    assert.equal(job.failed, 1);
    assert.match(job.items[0].error, mode === 'login' ? /login/ : mode === 'rate-limit' ? /429/ : /Check browser downloads/);
  }
});

test('a sleeping worker resumes a saved resolver once and tracks the browser ID until completion', async () => {
  const w = worker();
  const name = 'course-download-recovery';
  // A fresh worker has no in-memory probe or poll timer.
  w.session.downloadJob = { origin, courseName: 'Engineering', status: 'running', total: 1,
    completed: 0, failed: 0, items: [{ ...item, status: 'resolving' }] };
  const wake = () => w.chrome.alarms.onAlarm.emit({ name });
  w.chrome.alarms.onAlarm.emit({ name: 'unrelated' });
  await w.flush();
  assert.equal(w.requests.length, 0);
  wake();
  wake();
  await w.flush();
  await w.flush();
  assert.equal(w.requests.length, 1);
  assert.equal(w.session.downloadJob.items[0].downloadId, 200);
  w.records.get(200).state = 'complete';
  wake();
  await w.flush();
  assert.equal(w.session.downloadJob.completed, 1);
  assert.equal(w.requests.length, 1);
  assert.equal(w.timers.size, 0);
});

test('an interrupted browser handoff without an ID is never submitted a second time', async () => {
  const w = worker();
  w.chrome.downloads.download = async options => {
    w.requests.push(options);
    return new Promise(() => {});
  };
  // Simulate losing the worker between browser acceptance and saving the ID.
  await w.send('START_DOWNLOADS', { origin, items: [item] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(w.requests.length, 1);
  const fresh = worker();
  fresh.session.downloadJob = w.session.downloadJob;
  fresh.chrome.alarms.onAlarm.emit({ name: 'course-download-recovery' });
  await fresh.flush();
  assert.equal(fresh.requests.length, 0);
  assert.equal(fresh.session.downloadJob.failed, 1);
  assert.match(fresh.session.downloadJob.items[0].error, /Check your browser downloads/);
});

test('download recovery starts and stops with the batch and tolerates unavailable alarms', async () => {
  const w = worker();
  const name = 'course-download-recovery';
  await w.start();
  assert.deepEqual(w.alarms.get(name), { periodInMinutes: 1 });
  await w.send('CANCEL_DOWNLOADS');
  assert.equal(w.alarms.size, 0);
  const done = worker('complete');
  await done.start();
  assert.equal(done.alarms.size, 0);
  const archive = await archiveWorker();
  assert.equal(archive.alarms.size, 1);
  archive.chrome.alarms.onAlarm.emit({ name });
  await archive.flush();
  assert.equal(archive.session.downloadJob.status, 'running');
  for (const unavailable of [undefined, { create() { throw new Error('unavailable'); } }]) {
    const fallback = worker('complete');
    fallback.chrome.alarms = unavailable;
    assert.equal((await fallback.start()).completed, 1);
  }
});

test('live byte progress polls, wakes on completion and stops once finished', async () => {
  const w = worker();
  const job = await w.start();
  assert.equal(job.items[0].downloadId, 200);
  assert.equal(job.items[0].status, 'downloading');
  assert.equal(job.items[0].bytesReceived, 0);
  assert.equal(job.items[0].totalBytes, null);
  const record = w.records.get(200);
  record.bytesReceived = 96;
  record.totalBytes = 400;
  await w.tickPoll();
  assert.equal(w.progress.at(-1).items[0].bytesReceived, 96);
  assert.equal(w.progress.at(-1).items[0].totalBytes, 400);
  record.bytesReceived = 120;
  const current = await w.send('GET_JOB_STATE');
  assert.equal(current.job.items[0].bytesReceived, 120);
  record.state = 'complete';
  w.chrome.downloads.onChanged.emit({ id: 200, state: { current: 'complete' } });
  await w.flush();
  assert.equal(w.progress.at(-1).completed, 1);
  assert.equal(w.progress.at(-1).status, 'done');
  assert.equal(w.timers.size, 0);
  assert.deepEqual(w.errors, []);
});

test('cancellation stops polling and does not add cancelled files to history', async () => {
  const w = worker();
  await w.send('SET_HISTORY', { days: 7 });
  await w.start([item, { ...item, id: 'slot-2' }]);
  const result = await w.send('CANCEL_DOWNLOADS');
  assert.equal(result.job.status, 'cancelled');
  assert.deepEqual(result.job.items.map(entry => entry.status), ['cancelled', 'cancelled']);
  assert.deepEqual(await w.send('GET_HISTORY'), { entries: [], days: 7, trackedCount: 0 });
  assert.equal(w.timers.size, 0);
  assert.equal(w.requests.length, 1);
});

test('preview reuses the permission and document checks and returns a validated PDF response', async () => {
  const w = worker();
  w.env.fetch = async url => url === pdf
    ? response(pdf)
    : response(url, 'text/html', { text: async () => '<iframe src="' + pdf + '"></iframe>' });
  assert.equal((await w.env.resolveDownloadTarget(item, undefined, origin, true)).url, pdf);
  w.env.fetch = async () => response(pdf, 'application/octet-stream');
  assert.equal((await w.env.resolveDownloadTarget(item, undefined, origin, true)).url, pdf);
  for (const [url, mime] of [
    [origin + '/pluginfile.php/resource.doc', 'application/msword'],
    [origin + '/pluginfile.php/opaque', 'application/octet-stream'],
    ['https://lookalike.example/download.pdf', 'application/pdf'],
    [origin + '/login/index.php', 'text/html']
  ]) {
    w.env.fetch = async () => response(url, mime);
    await assert.rejects(w.env.resolveDownloadTarget(item, undefined, origin, true), /PDF|login/);
  }
  w.chrome.permissions.getAll = async () => ({ origins: [] });
  await assert.rejects(w.env.resolveDownloadTarget(item, undefined, origin, true), /access removed/);
  assert.deepEqual(w.requests, []);
});

test('closing a window removes its preview contexts only', async () => {
  const w = worker();
  Object.assign(w.session, { 'preview:3': {}, 'preview:3:expanded': {}, 'preview:4': {} });
  w.chrome.windows.onRemoved.emit(3);
  await w.flush();
  assert.deepEqual(w.session, { 'preview:4': {} });
});

test('explicit type check identifies a video without creating a browser download or record', async () => {
  const w = worker();
  w.env.fetch = async () => response(origin + '/pluginfile.php/8/part1.mp4', 'video/mp4');
  assert.deepEqual(await w.send('CHECK_FILE_TYPE', { item }), { fileType: 'MP4' });
  w.env.fetch = async () => response('https://external.invalid/video.mp4', 'video/mp4');
  assert.match((await w.send('CHECK_FILE_TYPE', { item })).error, /login|another site/);
  assert.equal(w.requests.length, 0);
  assert.equal(w.local.downloadHistory, undefined);
});

async function archiveWorker() {
  const w = worker();
  let open = false;
  w.chrome.offscreen = {
    hasDocument: async () => open,
    createDocument: async () => { open = true; },
    closeDocument: async () => { open = false; }
  };
  w.env.navigator = { storage: { getDirectory: async () => ({ removeEntry: async () => {} }) } };
  const notify = w.chrome.runtime.sendMessage;
  w.chrome.runtime.sendMessage = message => message.type === 'BUILD_ARCHIVE' ? { started: true } : notify(message);
  const items = [{ ...item, fileType: 'PDF' },
    { ...item, fileType: 'PDF', id: 'slot-2', url: origin + '/mod/resource/view.php?id=2' }];
  const job = await w.start(items, { bundle: true, skipSaved: true });
  const sender = { id: w.chrome.runtime.id, url: w.chrome.runtime.getURL('background/archive.html') };
  const signal = (event, args = {}) => w.send('ZIP_EVENT', { key: job.archiveKey, event, ...args }, sender);
  return { ...w, items, signal, job };
}

test('ZIP cleanup waits for a temporary file lock and never races the next batch', async () => {
  const w = await archiveWorker();
  const attempts = [];
  w.env.navigator.storage.getDirectory = async () => ({
    async removeEntry(name) {
      assert.equal(await w.chrome.offscreen.hasDocument(), false);
      attempts.push(name);
      if (attempts.length <= 2) throw new DOMException('Busy', 'NoModificationAllowedError');
    }
  });
  const cancel = w.send('CANCEL_DOWNLOADS');
  const next = w.send('START_DOWNLOADS', { origin, items: w.items, bundle: true });
  for (const delay of [50, 150]) {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(w.timers.size, 1);
    const [[id, timer]] = w.timers;
    assert.equal(timer.delay, delay);
    w.timers.delete(id);
    timer.callback();
  }
  assert.equal((await cancel).job.status, 'cancelled');
  assert.equal((await next).job.status, 'running');
  assert.ok(await w.chrome.offscreen.hasDocument());
  assert.deepEqual(attempts, Array(3).fill('course-downloader-staging.zip'));
  assert.equal(w.timers.size, 0);
  assert.deepEqual(w.errors, []);
});

test('cleanup tolerates absent staging files, limits lock retries and reports other errors once', async () => {
  for (const name of ['NotFoundError', 'SecurityError', 'NoModificationAllowedError']) {
    const w = await archiveWorker();
    let attempts = 0;
    w.env.setTimeout = callback => queueMicrotask(callback);
    w.env.navigator.storage.getDirectory = async () => ({
      async removeEntry() { attempts++; throw new DOMException('Cleanup', name); }
    });
    assert.equal((await w.send('CANCEL_DOWNLOADS')).job.status, 'cancelled');
    assert.equal(attempts, name === 'NoModificationAllowedError' ? 6 : 1);
    assert.deepEqual(w.errors, name === 'NotFoundError' ? [] : [['Temporary ZIP cleanup', name]]);
  }
});

test('startup and updates clean old staging files but never remove a running ZIP', async () => {
  const w = await archiveWorker();
  const removed = [];
  w.env.navigator.storage.getDirectory = async () => ({ removeEntry: async name => removed.push(name) });
  for (const event of [w.chrome.runtime.onStartup, w.chrome.runtime.onInstalled]) {
    w.session.downloadJob.status = 'running';
    event.emit();
    await w.flush();
    assert.deepEqual(removed, []);
    w.session.downloadJob.status = 'done';
    event.emit();
    await w.flush();
    assert.deepEqual(removed.splice(0), ['course-downloader-staging.zip']);
  }
});

test('ZIP saves once and records members only after verified browser completion', async () => {
  const w = await archiveWorker();
  assert.equal(w.job.archiveName, 'LECTURE NOTES.zip');
  const fake = { type: 'ZIP_EVENT', key: w.job.archiveKey, event: 'begin', index: 0 };
  assert.deepEqual(w.chrome.runtime.onMessage.emit(fake, {}, assert.fail), [false]);
  for (const index of [0, 1]) {
    assert.equal((await w.signal('begin', { index })).granted, true);
    await w.signal('progress', { index, received: 32, total: 64 });
    await w.signal('packed', { index, path: 'Week 1/Lecture ' + index + '.pdf' });
  }
  await w.signal('finalizing');
  assert.equal((await w.signal('ready', { url: 'https://external.invalid/fake.zip' })).ok, false);
  await w.signal('ready', { url: 'blob:' + w.chrome.runtime.getURL('archive-id') });
  assert.equal(w.requests.length, 1);
  assert.equal(w.requests[0].filename, 'Engineering/LECTURE NOTES.zip');
  assert.equal(w.requests[0].conflictAction, 'uniquify');
  assert.equal((await w.send('GET_HISTORY')).entries.length, 0);
  w.records.get(200).state = 'complete';
  await w.tickPoll();
  assert.equal(w.session.downloadJob.completed, 2);
  assert.equal(await w.chrome.offscreen.hasDocument(), false);
  const { entries } = await w.send('GET_HISTORY');
  assert.equal(entries.length, 2);
  assert.ok(entries.every(e => e.archiveName === 'LECTURE NOTES.zip' && e.downloadId === 200));
  const skipped = await w.start(w.items, { bundle: true, skipSaved: true });
  assert.equal(skipped.skipped, 2);
  assert.equal(w.requests.length, 1);
});

test('an unopened course ZIP, later PDF and later video share the same course folder', async () => {
  const w = await archiveWorker();
  for (const index of [0, 1]) {
    await w.signal('begin', { index });
    await w.signal('packed', { index, path: 'Week ' + index + '.pdf' });
  }
  await w.signal('finalizing');
  await w.signal('ready', { url: 'blob:' + w.chrome.runtime.getURL('notes') });
  w.records.get(200).state = 'complete';
  await w.tickPoll();
  const original = structuredClone(w.records.get(200));
  for (const [entry, name, mime] of [[recording, 'Tutorial.mp4', 'video/mp4'], [item, 'Extra.pdf', 'application/pdf']]) {
    const url = origin + '/pluginfile.php/9/' + name;
    w.env.fetch = async () => response(url, mime);
    await w.start([{ ...entry, id: name, url }], { bundle: true, skipSaved: true });
    w.records.get(w.session.downloadJob.items[0].downloadId).state = 'complete';
    await w.tickPoll();
    assert.equal(w.session.downloadJob.completed, 1);
  }
  assert.deepEqual(w.requests.map(r => r.filename), [
    'Engineering/LECTURE NOTES.zip', 'Engineering/VIDEOS/Tutorial.mp4', 'Engineering/LECTURE NOTES/Extra.pdf'
  ]);
  assert.ok(w.requests.every(r => r.conflictAction === 'uniquify'));
  assert.deepEqual(w.records.get(200), original);
  assert.doesNotMatch(JSON.stringify(w.local.downloadHistory), /Engineering[\\/]|Downloads/);
});

test('cancelled ZIP drops unfinished entries, releases resources and rejects late events', async () => {
  const w = await archiveWorker();
  await w.signal('begin', { index: 0 });
  await w.signal('packed', { index: 0, path: 'first.pdf' });
  await w.signal('begin', { index: 1 });
  const { job } = await w.send('CANCEL_DOWNLOADS');
  assert.equal(job.status, 'cancelled');
  assert.equal(job.completed, 0);
  assert.equal(await w.chrome.offscreen.hasDocument(), false);
  assert.equal((await w.signal('packed', { index: 1, path: 'second.pdf' })).ok, false);
  assert.equal((await w.send('GET_HISTORY')).entries.length, 0);
  assert.equal(w.requests.length, 0);
});

test('a failed ZIP never records a successful member or skips it next time', async () => {
  const w = await archiveWorker();
  await w.signal('begin', { index: 0 });
  await w.signal('packed', { index: 0, path: 'slides.pdf' });
  await w.signal('abort', { reason: 'Out of space' });
  assert.equal(w.session.downloadJob.failed, 2);
  assert.equal(w.session.downloadJob.completed, 0);
  assert.equal(await w.chrome.offscreen.hasDocument(), false);
  const { entries } = await w.send('GET_HISTORY');
  assert.equal(entries.length, 2);
  assert.ok(entries.every(entry => entry.status === 'failed' && !entry.archiveName));
  assert.deepEqual((await w.send('MATCH_HISTORY', { items: w.items })).ids, []);
});

test('a completed handoff wins a cancellation race for a single file or ZIP', async () => {
  for (const archive of [false, true]) {
    const w = archive ? await archiveWorker() : worker();
    if (archive) {
      for (const index of [0, 1]) {
        await w.signal('begin', { index });
        await w.signal('packed', { index, path: 'Lecture.pdf' });
      }
      await w.signal('finalizing');
      await w.signal('ready', { url: 'blob:' + w.chrome.runtime.getURL('archive-id') });
    } else await w.start();
    w.chrome.downloads.cancel = async id => {
      w.records.get(id).state = 'complete';
      throw new Error('Already finished');
    };
    const { job } = await w.send('CANCEL_DOWNLOADS');
    assert.equal(job.cancelled, false);
    assert.equal(job.status, 'done');
    assert.equal(job.completed, archive ? 2 : 1);
    assert.equal(w.alarms.size, 0);
    assert.equal((await w.send('GET_HISTORY')).entries.length, job.completed);
  }
});

test('a rejected cancellation rechecks the browser and keeps polling only live transfers', async () => {
  const w = worker();
  await w.start();
  w.chrome.downloads.cancel = async () => { throw new Error('Race'); };
  const live = await w.send('CANCEL_DOWNLOADS');
  assert.equal(live.ok, false);
  assert.equal(w.session.downloadJob.status, 'running');
  assert.equal(w.timers.size, 1);
  w.records.get(200).state = 'interrupted';
  assert.equal((await w.send('CANCEL_DOWNLOADS')).job.status, 'cancelled');
  assert.equal(w.timers.size, 0);
});

test('lost ZIP document fails safely, cleans staging and stops its alarm', async () => {
  const w = await archiveWorker();
  await w.signal('begin', { index: 0 });
  await w.chrome.offscreen.closeDocument();
  const removed = [];
  w.env.navigator.storage.getDirectory = async () => ({ removeEntry: async name => removed.push(name) });
  w.chrome.alarms.onAlarm.emit({ name: 'course-download-recovery' });
  await w.flush();
  assert.equal(w.session.downloadJob.status, 'done_with_errors');
  assert.equal(w.session.downloadJob.failed, 2);
  assert.equal(w.alarms.size, 0);
  assert.deepEqual(removed, ['course-downloader-staging.zip']);
  assert.equal(w.requests.length, 0);
});

test('ZIP opening retry requires a timed-out video and rechecks the grant exactly once', async () => {
  const w = await archiveWorker();
  w.session.downloadJob.items[0].fileType = 'MP4';
  const retry = index => w.signal('retry', { index, openingTimeout: true });
  assert.equal((await retry(0)).ok, false);
  for (const index of [0, 1]) await w.signal('begin', { index });
  assert.equal((await w.signal('retry', { index: 0 })).ok, false);
  assert.equal((await retry(1)).ok, false);
  w.chrome.permissions.getAll = async () => ({ origins: [] });
  assert.deepEqual(await retry(0), { ok: true, granted: false });
  assert.equal((await retry(0)).ok, false);
});

test('prefetch retry checks permission again, only once and before any bytes', async () => {
  const w = await archiveWorker();
  for (const index of [0, 1]) {
    assert.equal((await w.signal('retry', { index })).ok, false);
    assert.equal((await w.signal('begin', { index })).granted, true);
    await w.signal('progress', { index, received: index, total: 64 });
  }
  w.chrome.permissions.getAll = async () => ({ origins: [] });
  assert.deepEqual(await w.signal('retry', { index: 0 }), { ok: true, granted: false });
  await w.signal('progress', { index: 0, received: 0, total: 64 });
  for (const index of [0, 1]) assert.equal((await w.signal('retry', { index })).ok, false);
});

test('rejecting a completed file removes only the active extension handoff and keeps evidence on cleanup failure', async () => {
  for (const [patch, failRemove, expected] of [
    [{}, false, [200, 'erase:200']],
    [{ byExtensionId: undefined }, false, [200, 'erase:200']],
    [{ mime: 'application/pdf', finalUrl: mmu }, false, [200, 'erase:200']],
    [{}, true, [200]],
    [{ byExtensionId: 'foreign' }, false, []],
    [{ id: 201 }, false, []],
    [{ endTime: new Date(0).toISOString() }, false, []]
  ]) {
    const w = worker();
    await w.start();
    const operations = [];
    w.chrome.downloads.removeFile = async id => {
      operations.push(id);
      if (failRemove) throw new Error('Locked');
    };
    w.chrome.downloads.erase = async ({ id }) => operations.push('erase:' + id);
    Object.assign(w.records.get(200), { state: 'complete', mime: 'text/html' }, patch);
    await w.tickPoll();
    assert.equal(w.session.downloadJob.failed, 1);
    assert.deepEqual(operations, expected);
  }
});

test('old popup cannot dismiss a newer batch and history labels strip direction controls', async () => {
  const w = worker('complete');
  await w.start([{ ...item, title: 'Le\u202ecture\u2069' }], { courseName: 'Labs\u061c', courseKey: 'sample' });
  const current = w.session.downloadJob;
  const { entries } = await w.send('GET_HISTORY');
  assert.equal(entries[0].title, 'Lecture');
  assert.equal(entries[0].courseName, 'Labs');
  assert.doesNotMatch(JSON.stringify(w.local), /[\u061c\u202e\u2069]/);
  await w.send('CLEAR_JOB_STATE', { startedAt: current.startedAt - 1, courseKey: 'sample' });
  assert.ok(w.session.downloadJob);
  await w.send('CLEAR_JOB_STATE', { startedAt: current.startedAt, courseKey: 'sample' });
  assert.equal(w.session.downloadJob, undefined);
});
