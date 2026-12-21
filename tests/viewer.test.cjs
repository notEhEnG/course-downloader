'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const manifest = require('../manifest.json');
const core = import('../viewer/preview-data.mjs');

const utm = 'https://elearning.utm.my';
const qmul = 'https://qmplus.qmul.ac.uk';
const bucket = 'https://qmul-moodle-sitedata.s3.eu-west-2.amazonaws.com';

function sites() {
  const environment = vm.createContext({ URL, chrome: { runtime: { getManifest: () => manifest } } });
  vm.runInContext(readFileSync(join(__dirname, '..', 'sites.js'), 'utf8'), environment);
  return vm.runInContext('MoodleSites', environment);
}

test('page jump accepts only whole pages inside the current PDF', async () => {
  const { parsePageNumber } = await core;
  assert.equal(parsePageNumber(' 01 ', 3), 1);
  assert.equal(parsePageNumber('3', 3), 3);
  for (const invalid of [null, '', '0', '-1', '+1', '1.1', '2e0', '4', '2 3', '1abc']) {
    assert.equal(parsePageNumber(invalid, 3), null);
  }
});

test('inline and expanded preview are scoped to their window', async () => {
  const { previewKey, selectPreview } = await core;
  assert.equal(previewKey(4, true), 'preview:4');
  assert.equal(previewKey(4, false), 'preview:4:expanded');
  assert.notEqual(previewKey(5, true), previewKey(4, true));
  const session = { windowId: 4, items: [{ id: 'first' }, { id: 'second' }], index: 1 };
  assert.equal(selectPreview(session, 4), session);
  assert.equal(selectPreview(session, 5), null);
  assert.equal(selectPreview({ ...session, index: 2 }, 4), null);
  assert.equal(selectPreview({ ...session, index: '1' }, 4), null);
  assert.equal(selectPreview(undefined, 4), null);
});

test('resolved PDF uses the originating Moodle host or its configured storage', async () => {
  const { resolvedPreviewUrl } = await core;
  const allowedSites = sites();
  const original = new URL(utm + '/mod/resource/view.php?id=8');
  assert.equal(resolvedPreviewUrl(allowedSites, original, utm + '/doc.pdf').href, utm + '/doc.pdf');
  for (const url of [qmul, 'https://elearning.utm.my.example/doc.pdf', 'https://evil@elearning.utm.my/doc.pdf',
    'http://elearning.utm.my/doc.pdf', 'https://elearning.utm.my:80/doc.pdf', 'file:///doc.pdf',
    bucket + '/doc.pdf', 'invalid']) {
    assert.equal(resolvedPreviewUrl(allowedSites, original, url), null, url);
  }
  const qmulOriginal = new URL(qmul + '/mod/resource/view.php?id=11');
  const signedPdf = bucket + '/doc.pdf?signature=example';
  assert.equal(resolvedPreviewUrl(allowedSites, qmulOriginal, signedPdf).href, signedPdf);
});

test('PDF sniffing accepts a split header and an octet-stream response', async () => {
  const { readPdfBytes } = await core;
  const encoder = new TextEncoder();
  const parts = ['%P', 'DF-1.7\n', 'body'];
  const stream = new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part));
      controller.close();
    }
  });
  const response = new Response(stream, { headers: { 'content-type': 'application/octet-stream' } });
  assert.equal(new TextDecoder().decode(await readPdfBytes(response)), parts.join(''));
});

test('PDF preview reports cumulative bytes without rereading the response', async () => {
  const { loadingProgress, readPdfBytes } = await core;
  const progress = [];
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('%PDF-1.7'));
      controller.enqueue(new Uint8Array(1024));
      controller.close();
    }
  });
  const bytes = await readPdfBytes(new Response(stream), undefined, size => progress.push(size));
  assert.equal(bytes.length, 1032);
  assert.deepEqual(progress, [8, 1032]);
  assert.equal(loadingProgress(1500), 'Loading PDF… 2 KB');
  assert.equal(loadingProgress(2_400_000), 'Loading PDF… 2.4 MB');
});

test('sign-in responses and invalid PDF bytes are rejected', async () => {
  const { readPdfBytes } = await core;
  const html = new Response('<html>%PDF-</html>', { headers: { 'content-type': 'text/html; charset=UTF-8' } });
  await assert.rejects(readPdfBytes(html), /did not return a PDF/);
  await assert.rejects(readPdfBytes(new Response(null, { status: 403 })), /sign-in/);
  await assert.rejects(readPdfBytes(new Response('not a pdf')), /did not return a PDF/);
  await assert.rejects(readPdfBytes(new Response('x'.repeat(1024) + '%PDF-')), /did not return a PDF/);
});

test('PDF size limit applies to declared and streamed sizes', async () => {
  const { readPdfBytes } = await core;
  const oversizedHeader = new Response('%PDF-1.7', { headers: { 'content-length': '64' } });
  await assert.rejects(readPdfBytes(oversizedHeader, 32), /too large/);

  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      controller.enqueue(encoder.encode('%PDF-1.7\n'));
      controller.enqueue(new Uint8Array(64));
    },
    cancel() { cancelled = true; }
  });
  await assert.rejects(readPdfBytes(new Response(stream), 32), /too large/);
  assert.equal(cancelled, true);
  assert.equal(stream.locked, false);
});
