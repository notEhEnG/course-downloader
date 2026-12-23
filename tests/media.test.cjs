'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const origin = 'https://elearning.utm.my';
const resource = origin + '/mod/resource/view.php?id=8';
const file = origin + '/pluginfile.php/8/mod_resource/content/1/Lab%2001.MP4';
const signal = new AbortController().signal;
const run = (env, name) => vm.runInContext(readFileSync(join(__dirname, '..', name), 'utf8'), env, { filename: name });

function node(attrs, textContent = '', { activity, details, icon } = {}) {
  return {
    textContent,
    cloneNode: () => ({ textContent, querySelectorAll: () => [] }),
    getAttribute: name => attrs[name] ?? null,
    closest: selector => selector.includes('li.activity') ? activity : null,
    querySelector: selector => selector.includes('.resourcelinkdetails') ? details : null,
    querySelectorAll: selector => selector.includes('img') && icon ? [icon] : []
  };
}

test('scans links and video sources locally, separating MP4 from generic video and ignoring due dates', async () => {
  const links = [
    node({ href: file, 'data-timemodified': '12345' }, 'Recording'),
    node({ href: resource + '&token=123', 'data-due-date': '2026-05-01' }, 'Lecture', {
      activity: node({}, '', { icon: node({ src: '/theme/image.php/boost/core/123/f/video-24' }) })
    }),
    node({ href: resource + '1' }, 'Demo.mp4'),
    node({ href: resource + '2' }, 'Demo', { activity: node({ 'data-time-modified': '2026-10-01' }, '', {
      details: node({}, '40 MB · MP4 video')
    }) }),
    node({ href: resource + '3', 'data-mimetype': 'video/mp4', 'data-revision': 'r4' }, 'Experiment'),
    node({ href: resource + '4' }, 'Lab', { icon: node({ src: '/f/mp4-64.png' }) }),
    node({ href: resource + '5&revision=old&sesskey=ignored', 'data-date': '2026-01-01' }, 'Lecture'),
    node({ href: resource + '6' }, 'Lecture.webm'),
    node({ href: resource + '7' }, 'Video notes.pdf')
  ];
  const videos = [
    node({ src: file }),
    node({ src: '/pluginfile.php?file=%2F8%2FWeek%202.mp4&forcedownload=1' }),
    node({ src: '/pluginfile.php/8/opaque', type: 'video/mp4' }),
    node({ src: '/pluginfile.php/8/unknown' }),
    node({ src: '/pluginfile.php/8/doc.pdf' }),
    node({ src: 'https://other.example/pluginfile.php/8/foreign.mp4' }),
    node({ src: '/pluginfile.php/8/other.webm' })
  ].map(source => ({ ...source, tagName: 'SOURCE' }));
  const document = {
    title: 'Course', querySelector: () => null,
    querySelectorAll: selector => selector.startsWith('a[') ? links : selector.includes('video') ? videos : []
  };
  const env = vm.createContext({ URL, document, location: new URL(origin + '/course/view.php?id=8') });
  run(env, 'popup/scanner.js');
  const { items } = await env.scanMoodlePageInTab(origin);
  assert.deepEqual(Array.from(items, item => item.fileType),
    ['MP4', 'VIDEO', 'MP4', 'MP4', 'MP4', 'MP4', 'FILE', 'VIDEO', 'PDF', 'MP4', 'MP4', 'VIDEO']);
  assert.deepEqual(Array.from(items, item => item.revision),
    ['12345', '', '', '2026-10-01', 'r4', '', '', '', '', '', '', '']);
  assert.deepEqual(Array.from(items.filter(item => item.isPdf), item => item.title), ['Video notes.pdf']);
  assert.equal(items[9].filename, 'Week 2.mp4');
});

function worker(fetch) {
  const event = { addListener() {} };
  const session = {};
  const downloads = [];
  const chrome = {
    runtime: { getManifest: () => require('../manifest.json'), onMessage: event, sendMessage() {} },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
    storage: { session: { get: async () => session, set: async value => Object.assign(session, structuredClone(value)) } },
    permissions: { getAll: async () => ({ origins: [origin + '/*'] }) },
    downloads: {
      onChanged: event, onErased: event,
      download: async options => downloads.push(options),
      search: async ({ id }) => [{ state: 'complete', exists: true, mime: 'video/mp4', url: downloads[id - 1].url }]
    }
  };
  const env = vm.createContext({
    chrome, URL, importScripts() {}, fetch, AbortController, setTimeout, clearTimeout,
    DownloadHistory: { record: async () => {} }
  });
  for (const source of ['course.js', 'sites.js', 'background/resources.js', 'background/session.js', 'background/archive.js', 'background/service-worker.js']) run(env, source);
  return { env, session, downloads };
}

function response(url, mime = 'video/mp4', html = '', disposition = '') {
  return { url, ok: true, headers: new Headers({ 'content-type': mime, 'content-disposition': disposition }), text: () => html };
}

test('resolves direct MP4, binary headers, HTML5 wrappers, and document fallbacks', async () => {
  const { env } = worker();
  const item = { url: resource, title: 'Lab', fileType: 'FILE' };
  for (const html of [
    '<video src="' + file + '"></video>',
    '<video><source src="/pluginfile.php/8/sample.webm"><source src="' + file + '" type="video/mp4"></video>',
    '<div class="resourceworkaround"><a href="' + file + '">Download</a></div>'
  ]) {
    env.fetch = async url => url === file ? response(file, 'application/octet-stream') : response(url, 'text/html', html);
    const target = await env.resolveDownloadTarget(item, signal, origin);
    assert.equal(target.url, file);
    assert.equal(target.fileName, 'Lab 01.mp4');
  }
  env.fetch = async url => url.endsWith('/opaque') ? response(url)
    : response(url, 'text/html', '<video src="/pluginfile.php/8/opaque"></video>');
  assert.equal((await env.resolveDownloadTarget(item, signal, origin)).fileName, 'Lab.mp4');
  env.fetch = async url => response(url, 'application/octet-stream', '', 'attachment; filename="Video.mp4"');
  assert.equal((await env.resolveDownloadTarget(item, signal, origin)).fileName, 'Video.mp4');
  env.fetch = async url => response(url, 'video/mp4; codecs="avc1"');
  assert.equal((await env.resolveDownloadTarget({ url: file }, signal, origin)).fileName, 'Lab 01.mp4');
  env.fetch = async url => response(url, 'application/zip', '', 'attachment; filename="Lab.docx"');
  assert.equal((await env.resolveDownloadTarget(item, signal, origin)).fileName, 'Lab.docx');
});

test('unknown Moodle resources become MP4 jobs and keep only short revision strings', async () => {
  const { env, downloads, session } = worker(async url => response(url));
  const revisions = ['r7', 42, 'x'.repeat(101)];
  const items = revisions.map((revision, id) => ({
    id, revision, title: 'Demo', url: resource + id, fileType: 'FILE', isPdf: false
  }));
  await env.handleMessage({ type: 'START_DOWNLOADS', origin, items, courseName: 'Lab' });
  await new Promise(resolve => setImmediate(resolve));
  await vm.runInContext('queue', env);
  assert.equal(session.downloadJob.completed, 3);
  assert.deepEqual(session.downloadJob.items.map(item => item.revision), ['r7', '', '']);
  assert.ok(session.downloadJob.items.every(item => item.fileType === 'MP4' && !item.isPdf));
  assert.equal(downloads[0].filename, 'Lab/VIDEOS/Demo.mp4');
  const folder = vm.runInContext('CourseFolder', env);
  for (const mode of ['smart', 'title']) assert.equal(folder.rename({ title: 'Demo.MP4' }, 'abc.mp4', mode), 'Demo.mp4');
});

test('rejects non-MP4 video, HTML, login, external embeds and non-PDF previews', async () => {
  const { env } = worker();
  const item = { url: resource, title: 'Demo.mp4', fileType: 'MP4' };
  for (const result of [
    response(file, 'video/webm'),
    response(file.replace('.MP4', '.mov'), 'application/octet-stream'),
    response(origin + '/login/index.php', 'text/html'),
    response('https://other.example/pluginfile.php/movie.mp4'),
    response(resource, 'text/html', '<input type="password"><video src="' + file + '"></video>'),
    response(resource, 'text/html', '<video src="https://other.example/pluginfile.php/movie.mp4"></video>'),
    response(resource, 'text/html', '<picture><source src="' + file + '"></picture>')
  ]) {
    env.fetch = async () => result;
    await assert.rejects(env.resolveDownloadTarget(item, signal, origin), /Unsupported|login|No downloadable/);
  }
  env.fetch = async () => response(file, 'text/html', '<p>Unavailable</p>');
  await assert.rejects(env.resolveDownloadTarget({ url: file }, signal, origin), /web page/);
  for (const mime of ['video/mp4', 'application/octet-stream']) {
    env.fetch = async () => response(file, mime);
    await assert.rejects(env.resolveDownloadTarget({ ...item, isPdf: true }, signal, origin, true), /PDF/);
  }
});
