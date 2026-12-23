'use strict';

// Offline tests. Run with node --test tests/portals.test.cjs from the repository root.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const manifest = require('../manifest.json');
const read = path => readFileSync(path, 'utf8');
const utm = 'https://elearning.utm.my';
const mmu = 'https://ebwise.mmu.edu.my';
const qmul = 'https://qmplus.qmul.ac.uk';
const bucket = 'https://qmul-moodle-sitedata.s3.eu-west-2.amazonaws.com';

function extension(granted = [], config = manifest) {
  const listeners = { addListener() {} };
  const chrome = {
    runtime: { getManifest: () => config, onMessage: listeners },
    downloads: { onChanged: listeners, onErased: listeners },
    storage: { session: { get: async () => ({}) } },
    permissions: { getAll: async () => ({ origins: granted }) }
  };
  const env = vm.createContext({ chrome, URL, AbortController, importScripts() {} });
  for (const file of ['sites.js', 'course.js', 'background/history.js', 'background/resources.js', 'background/session.js', 'background/archive.js', 'background/service-worker.js', 'popup/scanner.js', 'popup/portal-picker.js']) {
    vm.runInContext(read(file), env, { filename: file });
  }
  return { env, ...vm.runInContext('({MoodleSites, PortalPicker, CourseFolder, resolveDownloadTarget, handleMessage, scanMoodlePageInTab})', env) };
}

test('UM and MAHSA are searchable opt-in portals and MUCM cannot be granted', async () => {
  const { MoodleSites, PortalPicker } = extension();
  const entries = PortalPicker.sites();
  for (const [code, home, queries] of [
    ['UM', 'https://spectrum.um.edu.my/', ['UM', 'SPeCTRUM', 'University of Malaya', 'Universiti Malaya']],
    ['MAHSA', 'https://newelearn.mahsa.edu.my/moodle/', ['mahsa', 'MAHSA University', 'mahsa lms', 'MAHSA eLearning']]
  ]) {
    const { origin, host } = new URL(home);
    for (const query of [...queries, host, home + 'course/view.php?id=900']) {
      const hits = PortalPicker.search(entries, query);
      assert.equal(hits.length, query.toLowerCase() === 'mahsa' ? 2 : 1, query);
      assert.equal(hits[0].code, code);
      assert.equal(hits[0].home, home);
    }
    assert.equal(await MoodleSites.granted(origin), false);
    assert.deepEqual(Array.from(MoodleSites.permissions(origin).origins), [origin + '/*']);
    assert.equal(await extension([origin + '/*']).MoodleSites.granted(origin), true);
    assert.equal(MoodleSites.detect(origin + '.example.org/'), null);
  }
  for (const host of ['student.manipal.edu.my', 'manipal.edu.my', 'www.mahsa.edu.my']) {
    assert.equal(MoodleSites.detect('https://' + host + '/'), null);
    assert(!manifest.optional_host_permissions.some(pattern => pattern.includes('://' + host + '/')));
  }
});

test('Malaysian campuses have searchable, independently granted Moodle sites', async () => {
  const { PortalPicker, MoodleSites } = extension();
  const entries = PortalPicker.sites();
  const campuses = {
    UTP: ['ulearn.utp.edu.my'],
    APU: ['lms2.apiit.edu.my'],
    UNIMAS: ['eleap.unimas.my', 'pg.unimas.my', 'prau.unimas.my'],
    USIM: ['goals.usim.edu.my'],
    UUM: ['learning.uum.edu.my'],
    UMS: ['itel.ums.edu.my'],
    IMU: ['elearn.imu.edu.my'],
    UMPSA: ['kalam.umpsa.edu.my'],
    IIUM: ['italeemc.iium.edu.my'],
    UTeM: ['ulearn.utem.edu.my'],
    UniSZA: ['kelipundergrad', 'kelipfoundation', 'kelipoffshore', 'kelippostgrad', 'kelipmedic']
      .map(prefix => prefix + '.unisza.edu.my'),
    UNM: ['moodle.nottingham.ac.uk'],
    "Taylor's": ['mytimes.taylors.edu.my'],
    UTAR: ['wble-kpr.utar.edu.my', 'ewble-kpr.utar.edu.my', 'wble-sl.utar.edu.my', 'ewble-sl.utar.edu.my']
  };
  const hosts = query => Array.from(PortalPicker.search(entries, query), entry => entry.host);
  for (const [code, expected] of Object.entries(campuses)) {
    assert.deepEqual(hosts(code), expected);
    for (const host of expected) {
      const origin = 'https://' + host;
      assert.deepEqual(hosts(host), [host]);
      assert.deepEqual(hosts(origin + '/course/view.php?id=2&token=fixture'), [host]);
      assert.deepEqual(hosts(origin + '.example.org/'), []);
      assert.deepEqual([...MoodleSites.permissions(origin).origins], [origin + '/*']);
      assert.equal(await MoodleSites.granted(origin), false);
    }
  }
  const { MoodleSites: granted } = extension(['https://eleap.unimas.my/*']);
  assert.ok(await granted.granted('https://eleap.unimas.my'));
  assert.ok(!await granted.granted('https://pg.unimas.my'));
  for (const host of ['sso.unisza.edu.my', 'wble.fmhs.utar.edu.my', 'itel-archive.ums.edu.my',
    'italeemc-arc.iium.edu.my', 'login.microsoftonline.com']) {
    assert.equal(MoodleSites.detect('https://' + host + '/'), null);
  }
  for (const [query, home] of [
    ['APIIT', 'lms2.apiit.edu.my/'], ['UUMOL', 'learning.uum.edu.my/'],
    ['ULearn Melaka', 'ulearn.utem.edu.my/hub/'], ['UIAM', 'italeemc.iium.edu.my/'],
    ['WBLE FICT', 'wble-kpr.utar.edu.my/wble-kpr/login/index.php'],
    ['UTAR Sungai Long FAM', 'wble-sl.utar.edu.my/wble-sl/login/index.php'],
    ['Taylor’s', 'mytimes.taylors.edu.my/login/index.php'],
    ['KeLIP MBBS', 'kelipmedic.unisza.edu.my/'], ['UNIMAS PPPU', 'prau.unimas.my/login/index.php']
  ]) {
    assert.deepEqual(Array.from(PortalPicker.search(entries, query), entry => entry.home), ['https://' + home]);
  }
});

test('MAHSA preserves its /moodle/ prefix and resolves a same-site PDF wrapper', async () => {
  const origin = 'https://newelearn.mahsa.edu.my';
  const { env, scanMoodlePageInTab, resolveDownloadTarget } = extension([origin + '/*']);
  env.document = { title: 'Test', querySelector: () => null, querySelectorAll: () => [] };
  env.location = new URL(origin + '/moodle/course/view.php?id=3');
  assert.equal((await scanMoodlePageInTab(origin)).courseKey, env.location.href);
  const address = origin + '/moodle/mod/resource/view.php?id=42';
  const path = '/moodle/pluginfile.php/9/mod_resource/content/1/sample.pdf';
  env.fetch = async url => url === address + '&redirect=1'
    ? { url, ok: true, headers: new Headers({ 'content-type': 'text/html' }),
        text: () => '<iframe src="' + path + '"></iframe>' }
    : { url, ok: true, headers: new Headers({ 'content-type': 'application/pdf' }) };
  const result = await resolveDownloadTarget({ url: address, isPdf: true }, null, origin);
  assert.equal(result.url, origin + path);
  assert.equal(result.fileName, 'sample.pdf');
});

const kolektif = 'https://kolektif.org';
const files = 'https://lwfiles.mycourse.app';
const school = files + '/63f733e46426c677d46a169b-public/';
const sample = school + 'notes.pdf?temporary=fixture';

test('Kolektif is optional, distinct from Moodle, and never implies shared file access', async () => {
  const { MoodleSites: sites, PortalPicker } = extension([kolektif + '/*']);
  const entries = PortalPicker.sites();
  for (const name of ['LearnWorlds', 'Kolektif', kolektif + '/mahsa', kolektif + '/ukm']) {
    assert.equal(PortalPicker.search(entries, name)[0].origin, kolektif);
  }
  for (const code of ['MAHSA', 'UKM']) {
    const hits = PortalPicker.search(entries, code);
    assert.equal(hits[0].code, code);
    assert.equal(hits[1].origin, kolektif);
  }
  assert.equal(PortalPicker.search(entries, files).length, 0);
  assert.deepEqual(Array.from(sites.permissions(kolektif).origins), [kolektif + '/*']);
  assert.equal(await sites.granted(kolektif), true);
  assert.equal(await sites.granted(kolektif, sample), false);
  assert.equal(sites.detect(sample), null);
  assert.equal(sites.source(sample), kolektif);
  assert.equal(sites.downloadTarget(new URL(sample), mmu), false);
  assert.equal(sites.downloadTarget(new URL(sample), kolektif), true);
  for (const address of [files + '/another-school/notes.pdf', files + '/notes.pdf', school + 'folder/notes.pdf',
    school + 'test%2fnotes.pdf', school + '../other/notes.pdf', 'https://user@kolektif.org/notes.pdf',
    'http://kolektif.org/notes.pdf', kolektif + '/course/example', kolektif + '/video.m3u8', kolektif + '/file.exe']) {
    assert.equal(sites.source(address), null, address);
  }
  const missing = extension([], { ...manifest, optional_host_permissions: [kolektif + '/*'] });
  assert.equal(missing.MoodleSites.source(sample), null);
});

test('malformed and unrelated file URLs fail closed even when both sites are granted', async () => {
  const { MoodleSites: sites } = extension([kolektif, files, mmu].map(host => host + '/*'));
  for (const file of ['', null, 'not a URL', 'https://', 'http://kolektif.org/notes.pdf', mmu + '/notes.pdf']) {
    assert.equal(await sites.granted(kolektif, file), false);
  }
  assert.equal(await sites.granted(mmu, sample), false);
  assert.equal(await sites.granted(kolektif, sample), true);
});

test('QMplus portal resolution and resolved PDF requests use distinct credential policies', async () => {
  const { env, MoodleSites: sites, resolveDownloadTarget } = extension([qmul + '/*', bucket + '/*']);
  const item = { url: qmul + '/mod/resource/view.php?id=9', isPdf: true };
  const signal = new AbortController().signal;
  const signed = bucket + '/notes.pdf?signature=example';
  const requests = [];
  env.fetch = async (url, options) => {
    requests.push([url, options.credentials, options.redirect, options.referrerPolicy]);
    return { url: signed, ok: true, headers: new Headers({ 'content-type': 'application/pdf' }) };
  };
  const result = await resolveDownloadTarget(item, signal, qmul, true);
  await sites.fetchFile(new URL(result.url), qmul, signal);
  await sites.fetchFile(new URL(signed), qmul, signal, { resolve: true });
  await sites.fetchFile(new URL(item.url), qmul, signal);
  await assert.rejects(sites.fetchFile(new URL(signed), mmu, signal), /Unsupported/);
  assert.deepEqual(requests, [
    [item.url + '&redirect=1', 'include', 'follow', 'no-referrer'],
    [signed, 'omit', 'error', 'no-referrer'],
    [signed, 'omit', 'error', 'no-referrer'],
    [item.url, 'include', 'error', 'no-referrer']
  ]);
});

test('LearnWorlds downloads check both grants, login responses, binary type and history redaction', async () => {
  const item = { url: sample, isPdf: true, title: 'Notes', id: 'example' };
  for (const scope of [[], [files + '/*'], [kolektif + '/*']]) {
    const denied = extension(scope);
    denied.env.fetch = () => assert.fail('must not fetch without both permissions');
    await assert.rejects(denied.resolveDownloadTarget(item, null, kolektif), /access removed/);
  }
  const { env, resolveDownloadTarget } = extension([kolektif + '/*', files + '/*']);
  let type = 'application/pdf';
  const signal = new AbortController().signal;
  env.fetch = async (url, options) => {
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, url.startsWith(files) ? 'omit' : 'include');
    return { url, ok: true, headers: new Headers({ 'content-type': type }) };
  };
  const target = await resolveDownloadTarget(item, signal, kolektif, true);
  assert.equal(target.fileName, 'notes.pdf');
  assert.equal(target.url, sample);
  const direct = { ...item, url: kolektif + '/attachments/lecture.pdf' };
  assert.equal((await resolveDownloadTarget(direct, signal, kolektif)).fileName, 'lecture.pdf');
  type = 'text/html';
  await assert.rejects(resolveDownloadTarget(item, signal, kolektif), /Kolektif returned a page/);
  type = 'video/mp4';
  await assert.rejects(resolveDownloadTarget(item, signal, kolektif, true), /PDF/);
  await assert.rejects(resolveDownloadTarget(item, signal, mmu), /Unsupported/);
  env.crypto = require('node:crypto').webcrypto;
  env.TextEncoder = TextEncoder;
  let stored;
  env.chrome.storage.local = { get: async () => stored || {}, set: async data => { stored = data; } };
  env.chrome.downloads.search = async ({ id }) => [{ id, state: 'complete', exists: true }];
  const history = vm.runInContext('DownloadHistory', env);
  await history.record({ courseName: 'Fixture' }, { ...item, downloadId: 49 }, 'saved');
  assert.deepEqual(Array.from((await history.matches([item])).ids), ['example']);
  assert.doesNotMatch(JSON.stringify(stored), /temporary=|lwfiles|https:/);
});

test('UPM can be found by institution, portal, domain or course address', () => {
  const { PortalPicker, MoodleSites } = extension();
  const entries = PortalPicker.sites();
  const upm = 'https://learninghub.upm.edu.my';
  for (const query of ['UPM', 'universiti putra malaysia', 'PutraBLAST', '  putra   upm  ',
    'learninghub.upm.edu.my', upm + '/blastdip/course/view.php?id=3']) {
    const matches = PortalPicker.search(entries, query);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].origin, upm);
    assert.equal(matches[0].code, 'UPM');
    assert.equal(matches[0].portal, 'PutraBLAST');
    assert.equal(matches[0].host, 'learninghub.upm.edu.my');
  }
  assert.deepEqual(Array.from(MoodleSites.permissions(upm).origins), [upm + '/*']);
  assert.equal(entries.find(entry => entry.code === 'UPM').home, upm + '/hub2/PutraBLAST.html');
  assert.equal(PortalPicker.search(entries, upm + '.example.org').length, 0);
});

test('the picker only lists declared portals and never a storage provider', () => {
  const { PortalPicker, MoodleSites } = extension();
  const sites = PortalPicker.sites();
  assert.equal(PortalPicker.search(sites, '').length, sites.length);
  assert.deepEqual(Array.from(sites, site => site.origin), [MoodleSites.primary, ...MoodleSites.optional]);
  for (const entry of sites) {
    assert.notEqual(entry.code, 'LMS');
    assert.equal(new URL(entry.home).origin, entry.origin);
    assert.equal(PortalPicker.search(sites, entry.host)[0].origin, entry.origin);
  }
  assert.equal(PortalPicker.search(sites, bucket).length, 0);
  assert.equal(PortalPicker.search(sites, 'something else').length, 0);
  const restricted = extension([], { ...manifest, optional_host_permissions: [] });
  assert.equal(restricted.PortalPicker.sites().length, 1);
});

test('existing and changed portal grants reconcile only supported dashboard and lesson scripts', async () => {
  const grants = [...manifest.optional_host_permissions];
  const { env, MoodleSites } = extension(grants);
  const scripts = new Map([['other-script', { id: 'other-script' }]]);
  let registrations = 0;
  env.chrome.scripting = {
    async getRegisteredContentScripts() { return [...scripts.values()]; },
    async registerContentScripts(list) {
      registrations++;
      for (const script of list) {
        assert.ok(!scripts.has(script.id));
        scripts.set(script.id, script);
      }
    },
    async unregisterContentScripts({ ids }) { for (const id of ids) scripts.delete(id); }
  };
  await env.syncPortalScripts();
  await env.syncPortalScripts();
  assert.equal(registrations, 1);
  assert.equal(scripts.size, MoodleSites.optional.length + 1);
  for (const origin of MoodleSites.optional) {
    const script = scripts.get('course-preload-' + new URL(origin).hostname);
    assert.equal(script.runAt, 'document_end');
    assert.ok(script.matches.every(pattern => pattern.startsWith(origin + '/')));
    if (origin === kolektif) {
      assert.deepEqual([...script.js], ['popup/learnworlds.js']);
    } else {
      assert.deepEqual([...script.matches], [origin + '/my/courses.php*', origin + '/*/my/courses.php*']);
      assert.deepEqual([...script.js], ['popup/scanner.js', 'popup/preload.js']);
    }
  }
  grants.splice(0, grants.length, qmul + '/*', files + '/*');
  await env.syncPortalScripts();
  assert.deepEqual([...scripts.keys()], ['other-script'], 'partial QMplus grants and storage hosts are insufficient');
  grants.push(bucket + '/*');
  await env.syncPortalScripts();
  assert.ok(scripts.has('course-preload-qmplus.qmul.ac.uk'));
});

test('UTM is the only default, portals are exact HTTPS hosts', async () => {
  const { MoodleSites: sites } = extension([mmu + '/*']);
  assert.deepEqual(manifest.host_permissions, [utm + '/*']);
  assert(!manifest.permissions.includes('tabs'));
  assert(manifest.permissions.includes('activeTab'));
  assert(!sites.needsReload);
  for (const origin of sites.optional) {
    assert.match(origin, /^https:\/\/[a-z0-9.-]+$/);
    assert(sites.allowed(new URL(origin)));
  }
  assert(await sites.granted(mmu));
  assert(!await sites.granted(qmul));
  assert(!sites.allowed(new URL(mmu + '.example.org')));
  assert(!sites.allowed(new URL('http://ebwise.mmu.edu.my/')));
  assert(!sites.allowed(new URL(mmu + ':8443/')));
  assert(!sites.allowed(new URL('https://test@ebwise.mmu.edu.my/')));
  assert(!sites.allowed(new URL(mmu), utm));
});

test('stale manifests cannot crash the popup or worker or grant missing sites', async () => {
  for (const value of [undefined, null, {}, 'https://ebwise.mmu.edu.my/*', []]) {
    const config = { ...manifest, optional_host_permissions: value };
    const { MoodleSites: sites } = extension([utm + '/*', mmu + '/*'], config);
    assert(sites.needsReload);
    assert.equal(sites.optional.length, 0);
    assert.equal(sites.primary, utm);
    assert(!await sites.granted(mmu));
  }
  const { MoodleSites: empty } = extension([], {});
  assert(empty.needsReload);
  assert.equal(empty.detect(utm), null);
  for (const permission of ['activeTab', 'offscreen', 'alarms']) {
    const permissions = manifest.permissions.filter(value => value !== permission);
    assert.equal(extension([], { ...manifest, permissions }).MoodleSites.needsReload, true, permission);
  }
  assert.equal(extension([], { ...manifest, version: '1.5.3' }).MoodleSites.needsReload, false);
  const old = extension([], { ...manifest, permissions: ['storage', 'scripting', 'downloads'] });
  assert(old.MoodleSites.needsReload);
});

test('detect exact active portal without treating visibility as site permission', async () => {
  const { MoodleSites: sites } = extension([utm + '/*']);
  for (const origin of [utm, ...sites.optional]) {
    const url = sites.detect(origin + '/session/my/courses.php?sort=name#list');
    assert.equal(url.origin, origin);
    assert.equal(await sites.granted(origin), origin === utm);
  }
  assert.equal(sites.optional.length, manifest.optional_host_permissions.length - 2, 'exclude both file hosts');
  for (const address of [null, '', 'invalid', 'chrome://extensions', bucket, mmu + '.example.org',
    'http://ebwise.mmu.edu.my', 'https://user@ebwise.mmu.edu.my', 'https://example.org/?next=' + mmu]) {
    assert.equal(sites.detect(address), null);
  }
});

test('delayed course cards are picked up once and the observer disconnects', async () => {
  const { env, scanMoodlePageInTab } = extension();
  const links = [];
  let disconnected = false;
  let requests = 0;
  env.location = new URL(mmu + '/my/courses.php');
  env.document = { querySelector: () => null, querySelectorAll: () => links };
  env.MutationObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {
      const link = { href: mmu + '/course/view.php?id=8', title: 'Example', closest: () => null };
      links.push(link, link);
      this.callback();
    }
    disconnect() { disconnected = true; }
  };
  Object.assign(env, { setTimeout, clearTimeout, AbortSignal });
  env.fetch = async () => { requests++; return { ok: false }; };
  const result = await scanMoodlePageInTab(mmu);
  assert.equal(result.courses.length, 1);
  assert.equal(requests, 1);
  assert(disconnected);
});

test('QMUL storage can only be a QMplus file destination', async () => {
  const { MoodleSites: sites } = extension([qmul + '/*']);
  const file = new URL(bucket + '/sample');
  assert(!sites.optional.includes(bucket));
  assert(!sites.allowed(file));
  assert(!sites.downloadTarget(file, mmu));
  assert(sites.downloadTarget(file, qmul));
  assert(!sites.downloadTarget(new URL(bucket + '.example.org/'), qmul));
  assert(!await sites.granted(qmul));
  assert.equal(sites.permissions(mmu).origins.length, 1);
  assert.equal(sites.permissions(qmul).origins.length, 2);
});

test('permission removal and mixed batches stop before any fetch', async () => {
  const item = { url: mmu + '/mod/resource/view.php?id=7' };
  await assert.rejects(extension().resolveDownloadTarget(item, null, mmu), /access removed/);
  const { handleMessage } = extension([mmu + '/*', utm + '/*']);
  const result = await handleMessage({ type: 'START_DOWNLOADS', origin: mmu,
    items: [item, { url: utm + '/pluginfile.php/9/document.pdf' }] });
  assert.equal(result.ok, false);
});

test('a login form, foreign wrapper, or foreign file response never becomes a download', async () => {
  const { env, resolveDownloadTarget } = extension([mmu + '/*']);
  const item = { url: mmu + '/mod/resource/view.php?id=7', title: 'Sample', isPdf: true };
  const signal = new AbortController().signal;
  for (const html of ['<form><input type="password"></form>',
    '<iframe src="https://example.org/pluginfile.php/x.pdf"></iframe>']) {
    env.fetch = async url => ({ url, ok: true, headers: new Headers({ 'content-type': 'text/html' }), text: () => html });
    await assert.rejects(resolveDownloadTarget(item, signal, mmu), /login|No downloadable/);
  }
  env.fetch = async () => ({ url: utm + '/pluginfile.php/x.pdf', ok: true });
  await assert.rejects(resolveDownloadTarget(item, signal, mmu), /login/);
});

test('opaque storage keys fall back to readable names and require binary content', async () => {
  const { env, resolveDownloadTarget } = extension([qmul + '/*', bucket + '/*']);
  const item = { url: qmul + '/mod/resource/view.php?id=8', title: 'Handout', isPdf: true };
  const signal = new AbortController().signal;
  const response = type => ({ url: bucket + '/opaque', ok: true, headers: new Headers({ 'content-type': type }) });
  env.fetch = async () => response('application/pdf');
  assert.equal((await resolveDownloadTarget(item, signal, qmul)).fileName, 'Handout.pdf');
  env.fetch = async () => response('text/html');
  await assert.rejects(resolveDownloadTarget(item, signal, qmul), /login/);
});

test('same course IDs at different portals have separate keys and preserve qualifiers', async () => {
  const { env, scanMoodlePageInTab, CourseFolder } = extension();
  env.document = { title: 'Sample', querySelector: () => null, querySelectorAll: () => [] };
  for (const host of [utm, mmu]) {
    env.location = new URL(host + '/course/view.php?id=3');
    const result = await scanMoodlePageInTab(host);
    assert.equal(result.courseKey, (host === utm ? '' : host) + '/course/view.php?id=3');
  }
  assert.equal(await scanMoodlePageInTab(utm), null);
  assert.equal(CourseFolder.parse('DEMO1234-01 Design (Workshop)', false).folder, 'DEMO1234 - Design (Workshop)');
  assert.equal(CourseFolder.parse('DEMO1234-01 REKA BENTUK (DESIGN)').folder, 'DEMO1234 - DESIGN');
});

test('an unavailable dashboard course stays in its own portal namespace', async () => {
  const { env, scanMoodlePageInTab } = extension();
  env.location = new URL(mmu + '/my/courses.php');
  const link = { href: mmu + '/course/view.php?id=3', title: 'Example', closest: () => null };
  env.document = { querySelector: () => null, querySelectorAll: () => [link] };
  env.AbortSignal = AbortSignal;
  env.fetch = async () => ({ ok: false });
  const { courses } = await scanMoodlePageInTab(mmu);
  assert(courses[0].unavailable);
  assert.equal(courses[0].courseKey, mmu + '/course/view.php?id=3');
});

test('a guest course and wrapper may contain a separate login widget', async () => {
  const { env, scanMoodlePageInTab, resolveDownloadTarget } = extension([mmu + '/*']);
  env.location = new URL(mmu + '/course/view.php?id=3');
  env.document = { title: 'Example', querySelector: s => /form input|\.course-content/.test(s) ? {} : null,
    querySelectorAll: () => [] };
  const result = await scanMoodlePageInTab(mmu);
  assert.equal(result.courseName, 'Example');
  const link = mmu + '/pluginfile.php/1/public.pdf';
  env.fetch = async url => url === link
    ? { url, ok: true, headers: new Headers({ 'content-type': 'application/pdf' }) }
    : { url, ok: true, headers: new Headers({ 'content-type': 'text/html' }),
        text: () => '<input type="password"><object data="' + link + '"></object>' };
  const target = await resolveDownloadTarget({ url: mmu + '/mod/resource/view.php?id=1', isPdf: true },
    new AbortController().signal, mmu);
  assert.equal(target.url, link);
});
