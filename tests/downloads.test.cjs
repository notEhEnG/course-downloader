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
      onMessage: event(),
      onStartup: event(),
      sendMessage: async ({ job }) => progress.push(structuredClone(job))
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
  const rename = folder.rename || ((_, original) => original);
  folder.rename = (entry, original, mode) => {
    names.push({ entry, original, mode });
    return rename(entry, original, mode);
  };

  function send(type, args = {}) {
    return new Promise(resolve => {
      assert.deepEqual(chrome.runtime.onMessage.emit({ type, ...args }, {}, data => resolve(structuredClone(data))), [true]);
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
    local, session, records, timers, tickPoll, advance: days => { now += days * day; }
  };
}

function response(url, mime = 'application/pdf', extra = {}) {
  return { url, ok: true, headers: new Headers({ 'content-type': mime }), ...extra };
}

test('history starts off, keeps no outcome until enabled, and clears when disabled', async () => {
  const w = worker('complete');
  assert.deepEqual(await w.send('GET_HISTORY'), { entries: [], days: 0 });
  assert.equal((await w.start()).completed, 1);
  assert.deepEqual(w.local, {});
  assert.deepEqual(await w.send('MATCH_HISTORY', { items: [item] }), { ids: [], days: 0 });

  assert.deepEqual(await w.send('SET_HISTORY', { days: 30 }), { entries: [], days: 30 });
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
  assert.deepEqual(await w.send('SET_HISTORY', { days: 90 }), { entries: history.entries.slice(0, 1), days: 90 });
  assert.deepEqual(await w.send('CLEAR_HISTORY'), { entries: [], days: 90 });
  assert.deepEqual(await w.send('GET_HISTORY'), { entries: [], days: 90 });
});

test('history keeps the newest 250 outcomes when full', async () => {
  const w = worker('complete');
  const oldEntries = Array.from({ length: 250 }, (_, i) => ({
    status: 'failed', time: 99 * day - i, title: 'Old attempt ' + i, downloadId: null
  }));
  w.local.downloadHistory = { days: 7, entries: oldEntries };
  await w.start();
  const history = await w.send('GET_HISTORY');
  assert.equal(history.entries.length, 250);
  assert.equal(history.entries[0].downloadId, 200);
  assert.equal(history.entries.at(-1).title, 'Old attempt 248');
  assert.equal(w.local.downloadHistory.entries.length, 250);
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
  assert.deepEqual(await w.send('GET_HISTORY'), { entries: [], days: 7 });
  assert.equal(w.timers.size, 0);
  assert.equal(w.requests.length, 1);
});

test('preview reuses the permission and document checks and returns only a PDF link or error', async () => {
  const w = worker();
  w.env.fetch = async url => url === pdf
    ? response(pdf)
    : response(url, 'text/html', { text: async () => '<iframe src="' + pdf + '"></iframe>' });
  assert.deepEqual(await w.send('RESOLVE_PREVIEW', { item }), { url: pdf });
  w.env.fetch = async () => response(pdf, 'application/octet-stream');
  assert.deepEqual(await w.send('RESOLVE_PREVIEW', { item }), { url: pdf });
  for (const [url, mime] of [
    [origin + '/pluginfile.php/resource.doc', 'application/msword'],
    [origin + '/pluginfile.php/opaque', 'application/octet-stream'],
    ['https://lookalike.example/download.pdf', 'application/pdf'],
    [origin + '/login/index.php', 'text/html']
  ]) {
    w.env.fetch = async () => response(url, mime);
    assert.equal(typeof (await w.send('RESOLVE_PREVIEW', { item })).error, 'string');
  }
  w.chrome.permissions.getAll = async () => ({ origins: [] });
  assert.match((await w.send('RESOLVE_PREVIEW', { item })).error, /access removed/);
  assert.deepEqual(w.requests, []);
});

test('closing a window removes its preview contexts only', async () => {
  const w = worker();
  Object.assign(w.session, { 'preview:3': {}, 'preview:3:expanded': {}, 'preview:4': {} });
  w.chrome.windows.onRemoved.emit(3);
  await w.flush();
  assert.deepEqual(w.session, { 'preview:4': {} });
});
