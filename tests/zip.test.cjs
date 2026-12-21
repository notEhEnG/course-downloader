'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const ZipWriter = vm.runInNewContext(readFileSync(join(__dirname, '../background/zip.js'), 'utf8') + '\nZipWriter',
  { Uint8Array, TextEncoder });

test('only the extension service worker can start an offscreen ZIP', () => {
  const id = 'course-downloader';
  const base = 'chrome-extension://' + id + '/';
  const worker = { id, url: base + 'background/service-worker.js' };
  let listener;
  const env = vm.createContext({
    URL, location: new URL(base + 'background/archive.html'),
    chrome: { runtime: { id, onMessage: { addListener(fn) { listener = fn; } } } }
  });
  vm.runInContext(readFileSync(join(__dirname, '../sites.js'), 'utf8'), env);
  vm.runInContext(readFileSync(join(__dirname, '../background/archive-page.js'), 'utf8'), env);
  let builds = 0;
  env.buildArchive = () => { builds++; };
  const start = sender => listener({ type: 'BUILD_ARCHIVE', rules: {} }, sender, reply => assert.ok(reply.started));
  for (const sender of [undefined, { id }, { ...worker, id: 'other' }, { ...worker, tab: { id: 1 } },
    { id, url: base + 'popup/popup.html' }, { id, url: worker.url + '?other' }]) {
    start(sender);
  }
  assert.equal(builds, 0);
  start(worker);
  start(worker);
  assert.equal(builds, 1);
});

class MemoryFile {
  data = Buffer.alloc(0);
  position = 0;
  closed = false;
  async write(bytes) {
    assert.ok(bytes instanceof Uint8Array);
    assert.ok(!this.closed);
    const end = this.position + bytes.length;
    this.data = Buffer.concat([this.data.subarray(0, this.position), bytes, this.data.subarray(end)]);
    this.position = end;
  }
  async truncate(size) { this.data = this.data.subarray(0, size); }
  async seek(offset) { this.position = offset; }
  async close() { this.closed = true; }
}

function stream(...chunks) {
  return new ReadableStream({
    pull(controller) {
      if (!chunks.length) return controller.close();
      const chunk = chunks.shift();
      if (chunk instanceof Error) return controller.error(chunk);
      controller.enqueue(Buffer.from(chunk));
    }
  });
}

// Independent CRC and extraction checks. All archive data travels through stdin.
function extract(bytes, t) {
  const result = spawnSync('python', ['-c', [
    'import io, json, sys, zipfile',
    'with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:',
    '  assert z.testzip() is None',
    '  assert all(i.compress_type == zipfile.ZIP_STORED for i in z.infolist())',
    '  print(json.dumps([[i.filename, z.read(i).hex()] for i in z.infolist()]))'
  ].join('\n')], { input: bytes, encoding: 'utf8' });
  if (result.error?.code === 'ENOENT') {
    t.skip('Python unavailable for independent ZIP extraction');
    return null;
  }
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

// Use the real streaming writer and archive event sequence, with no network.
function archiveBatch(types, resolveDownloadTarget, onEvent = () => ({})) {
  const events = [];
  const file = new MemoryFile();
  file.abort = async () => { file.aborted = true; };
  const handle = { createWritable: async () => file, getFile: async () => file.data };
  const env = {
    AbortController, Blob, ZipWriter, performance, setTimeout, clearTimeout, resolveDownloadTarget,
    CourseFolder: vm.runInNewContext(readFileSync(join(__dirname, '../course.js'), 'utf8') + '\nCourseFolder'),
    URL: { createObjectURL: () => 'blob:fixture' },
    navigator: { storage: { getDirectory: async () => ({ getFileHandle: async () => handle }) } },
    chrome: { runtime: {
      onMessage: { addListener() {} },
      async sendMessage(message) {
        events.push(message);
        return { ok: true, granted: true, ...onEvent(message) };
      }
    } }
  };
  const build = vm.runInNewContext(readFileSync(join(__dirname, '../background/archive-page.js'), 'utf8') +
    '\nbuildArchive', env);
  const items = types.map((fileType, id) => ({ id, fileType, status: fileType ? 'queued' : 'skipped' }));
  return { file, events, complete: build({ items, courseName: 'Course', folderName: 'Course' }, 'test.zip') };
}

test('ZIP overlaps at most three document requests, skips saved items and writes in selection order', async t => {
  const started = [];
  const active = new Set();
  let resume;
  const first = new Promise(resolve => { resume = resolve; });
  const types = ['PDF', '', 'PDF', 'DOCX', 'PDF', 'MP4', 'FILE', 'PDF'];
  const { file, events, complete } = archiveBatch(types, async ({ id, fileType }, signal) => {
    active.add(id);
    signal.addEventListener('abort', () => active.delete(id));
    started.push([...active]);
    if (id === 0) await first;
    if (id === 3) throw new Error('Unavailable');
    return { fileName: 'Lecture.' + fileType.toLowerCase(), response: new Response(String(id)) };
  });
  await new Promise(resolve => setImmediate(resolve));
  resume();
  assert.deepEqual(started, [[0], [0, 2], [0, 2, 3]]);
  assert.ok(events.every(e => e.event === 'begin'));
  await complete;
  assert.deepEqual(started.slice(3), [[2, 3, 4], [5], [6], [7]]);
  assert.equal(active.size, 0);
  assert.deepEqual(events.filter(e => e.event === 'failed').map(e => e.index), [3]);
  assert.deepEqual(events.filter(e => e.event === 'packed').map(e => e.index), [0, 2, 4, 5, 6, 7]);
  assert.equal(events.at(-1).event, 'ready');
  const entries = extract(file.data, t);
  if (entries) assert.deepEqual(entries, [
    ['Course/Lecture.pdf', '30'], ['Course/Lecture (2).pdf', '32'], ['Course/Lecture (3).pdf', '34'],
    ['Course/Lecture.mp4', '35'], ['Course/Lecture.file', '36'], ['Course/Lecture (4).pdf', '37']
  ]);
});

test('ZIP session ending aborts all outstanding requests and starts no further files', async () => {
  const signals = [];
  const { file, events, complete } = archiveBatch(Array(6).fill('PDF'), async ({ id }, signal) => {
    signals.push(signal);
    if (id) return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    });
    return { fileName: 'File.pdf', response: new Response('one') };
  }, event => ({ ok: event.event === 'begin' }));
  await complete;
  assert.equal(signals.length, 3);
  assert.ok(signals.every(signal => signal.aborted));
  assert.equal(file.aborted, true);
  assert.equal(events.at(-1).event, 'abort');
  assert.ok(!events.some(e => e.event === 'packed' || e.event === 'ready'));
});

test('ZIP rechecks permission and retries a dropped prefetch once before any payload is written', async t => {
  const calls = [];
  const { file, events, complete } = archiveBatch(['PDF', 'PDF', 'PDF'], async ({ id }, signal) => {
    calls.push(id);
    const dropped = id === 1 && calls.filter(i => i === id).length === 1;
    return { fileName: 'Lab.pdf', response: new Response(dropped ? stream(new TypeError('offline')) : String(id)) };
  });
  await complete;
  assert.deepEqual(calls, [0, 1, 2, 1]);
  assert.deepEqual(events.filter(e => e.index === 1).map(e => e.event), ['begin', 'progress', 'retry', 'progress', 'packed']);
  assert.equal(events.at(-1).event, 'ready');
  const entries = extract(file.data, t);
  if (entries) assert.deepEqual(entries, [['Course/Lab.pdf', '30'], ['Course/Lab (2).pdf', '31'], ['Course/Lab (3).pdf', '32']]);
});

test('ZIP retries are bounded and exclude rejected, cancelled, partial and non-prefetched transfers', async () => {
  const calls = [];
  const { events, complete } = archiveBatch(Array(8).fill('PDF'), async ({ id }) => {
    calls.push(id);
    if (id === 1) throw new TypeError('Resolver rejected');
    if (id === 2) return { fileName: 'Lab.pdf', response: new Response('partial', { status: 206 }) };
    const interruption = new TypeError('connection lost');
    const body = id === 3 ? stream('partial', interruption) :
      id === 4 ? stream(new DOMException('Cancelled', 'AbortError')) :
      id === 7 ? stream('success') : stream(interruption);
    return { fileName: 'Lab.pdf', response: new Response(body) };
  }, ({ index, event }) => ({ granted: index !== 5 || event !== 'retry' }));
  await complete;
  assert.deepEqual(events.filter(e => e.event === 'retry').map(e => e.index), [5, 6]);
  assert.deepEqual(calls.sort(), [0, 1, 2, 3, 4, 5, 6, 6, 7]);
  assert.deepEqual(events.filter(e => e.event === 'failed').map(e => e.index), [0, 1, 2, 3, 4, 5, 6]);
  assert.match(events.find(e => e.index === 5 && e.event === 'failed').reason, /access removed/);
  assert.equal(events.at(-1).event, 'ready');
});

test('ZIP storage quota failure aborts without retrying', async () => {
  const { file, events, complete } = archiveBatch(['PDF', 'PDF'], async ({ id }) => {
    const body = id ? stream(new DOMException('Storage full', 'QuotaExceededError')) : stream('a');
    return { fileName: 'Lab.pdf', response: new Response(body) };
  });
  await complete;
  assert.equal(events.filter(e => e.event === 'retry').length, 0);
  assert.equal(events.at(-1).event, 'abort');
  assert.equal(file.aborted, true);
});

test('ZIP dates clamp the DOS year in both local and central headers', async () => {
  for (const [year, expected] of [[1979, 1980], [2026, 2026], [2108, 2107]]) {
    const ClockZip = vm.runInNewContext(readFileSync(join(__dirname, '../background/zip.js'), 'utf8') + '\nZipWriter',
      { Uint8Array, TextEncoder, Date: class extends Date { constructor() { super(year, 10, 12); } } });
    const file = new MemoryFile();
    const zip = new ClockZip(file);
    await zip.add('Lab.pdf', stream('x'));
    await zip.finish();
    const central = file.data.readUInt32LE(file.data.length - 6);
    const date = ((expected - 1980) << 9) | (11 << 5) | 12;
    assert.equal(file.data.readUInt16LE(12), date);
    assert.equal(file.data.readUInt16LE(central + 14), date);
  }
});

test('one flat folder per course preserves duplicate names across sections and ignores old grouping settings', async t => {
  const folder = vm.runInNewContext(readFileSync(join(__dirname, '../course.js'), 'utf8') + '\nCourseFolder');
  const job = { folderName: 'My course', organizeByFolder: true };
  const file = new MemoryFile();
  const zip = new ZipWriter(file);
  for (const [section, courseFolder, body] of [['Week 1', '', 'a'], ['Chapter 2', '', 'b'], ['Week 1', 'Lab', 'c']]) {
    const path = folder.path(job, { courseFolder, section, resolvedFilename: 'Notes.pdf' });
    await zip.add(path, stream(body));
  }
  await zip.finish();
  const entries = extract(file.data, t);
  if (entries) assert.deepEqual(entries, [['My course/Notes.pdf', '61'], ['My course/Notes (2).pdf', '62'], ['Lab/Notes.pdf', '63']]);
});

test('streams UTF-8 paths and case-insensitive duplicate names into an extractable ZIP', async t => {
  const file = new MemoryFile();
  const zip = new ZipWriter(file);
  const deltas = [];
  assert.equal(await zip.add('主题/Notes.pdf', stream('123', '456789'), { onChunk: n => deltas.push(n) }), '主题/Notes.pdf');
  assert.deepEqual(deltas, [3, 6]);
  assert.equal(file.data.readUInt32LE(14), 0xcbf43926);
  assert.equal(await zip.add('主题/notes.PDF', stream([0, 255, 0])), '主题/notes (2).PDF');
  await zip.add('Week 1/Démo.mp4', stream('film'));
  await zip.finish();
  assert.ok(file.closed);
  await assert.rejects(zip.finish(), /closed/);
  const entries = extract(file.data, t);
  if (entries) assert.deepEqual(entries, [
    ['主题/Notes.pdf', '313233343536373839'], ['主题/notes (2).PDF', '00ff00'], ['Week 1/Démo.mp4', '66696c6d']
  ]);
});

test('failed streams and cancelled reads roll back bytes and release the name', async t => {
  const file = new MemoryFile();
  const zip = new ZipWriter(file);
  await zip.add('first', stream('ok'));
  const previous = Buffer.from(file.data);
  await assert.rejects(zip.add('video.mp4', stream('partial', new Error('offline'))), /offline/);
  assert.deepEqual(file.data, previous);
  assert.equal(file.position, previous.length);
  const controller = new AbortController();
  let cancelled = false;
  const blocked = new ReadableStream({
    start(source) { source.enqueue(Buffer.from('partial')); },
    cancel() { cancelled = true; }
  });
  const pending = zip.add('video.mp4', blocked, { signal: controller.signal });
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.ok(cancelled && !blocked.locked);
  assert.deepEqual(file.data, previous);
  assert.equal(await zip.add('video.mp4', stream('ok')), 'video.mp4');
  await zip.finish();
  const entries = extract(file.data, t);
  if (entries) assert.deepEqual(entries, [['first', '6f6b'], ['video.mp4', '6f6b']]);
});

test('rejects unsafe and oversized paths and stops after failed rollback', async () => {
  const file = new MemoryFile();
  const zip = new ZipWriter(file);
  for (const path of ['../evil', 'good/../evil', '/absolute', 'x\\..\\evil', 'C:/x', 'a//b', 'a/./b', 'aux.pdf', 'a/\u202enotes.pdf', 'a\x7f/file', 'a\u2069/file']) {
    await assert.rejects(zip.add(path, stream()), /Unsafe ZIP path/);
  }
  await assert.rejects(zip.add('é'.repeat(32768), stream()), /65,535/);
  assert.equal(file.data.length, 0);
  file.truncate = async () => { throw new Error('disk error'); };
  await assert.rejects(zip.add('a', stream(new Error('failed'))), { fatal: true });
  await assert.rejects(zip.add('b', stream()), /unusable/);
  await assert.rejects(zip.finish(), /unusable/);
  assert.ok(!file.closed);
});

test('ZIP64 sizes, offsets and end records extract without allocating a 4 GiB fixture', async t => {
  // Lower only the threshold. ZIP field widths and 0xffffffff sentinels stay real.
  class SmallLimitZip extends ZipWriter {
    static get zip64Threshold() { return 64; }
  }
  assert.equal(ZipWriter.zip64Threshold, 0xffffffff);
  const file = new MemoryFile();
  const zip = new SmallLimitZip(file);
  await zip.add('video.mp4', stream('v'.repeat(64)));
  await zip.add('notes.pdf', stream('p'));
  await zip.finish();
  assert.equal(file.data.readUInt32LE(18), 0xffffffff);
  assert.equal(file.data.readUInt32LE(file.data.length - 98), 0x06064b50);
  assert.equal(file.data.readUInt32LE(file.data.length - 42), 0x07064b50);
  const entries = extract(file.data, t);
  if (entries) assert.deepEqual(entries, [['video.mp4', '76'.repeat(64)], ['notes.pdf', '70']]);
});
