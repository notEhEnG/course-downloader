'use strict';

const assert = require('node:assert/strict');

async function pauseArchive(worker) {
  // Playwright page routes don't intercept an extension offscreen document.
  // Hold startup until Chrome's Fetch domain can serve the local PDFs.
  await worker.evaluate(() => {
    const create = chrome.offscreen.createDocument;
    chrome.offscreen.createDocument = async options => {
      await create(options);
      await new Promise(resolve => { globalThis.releaseFixture = resolve; });
    };
  });
}

async function serveArchive(cdp, worker, addresses, pdf) {
  for (let n = 0; n < 50 && !await worker.evaluate(() => !!globalThis.releaseFixture); n++) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const { targetInfos } = await cdp.send('Target.getTargets');
  const targetId = targetInfos.find(t => t.url === new URL('archive.html', worker.url()).href)?.targetId;
  assert.ok(targetId, 'offscreen fixture missing: ' + targetInfos.map(t => t.type + ' ' + t.url).join(', '));
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId });
  let sequence = 0;
  const send = (method, params) => cdp.send('Target.sendMessageToTarget', {
    sessionId, message: JSON.stringify({ id: ++sequence, method, params })
  });
  const urls = new Set(addresses);
  // Only fabricated responses in this offline test permit the temporary extension.
  const fixtureOrigin = 'chrome-extension://' + new URL(worker.url()).host;
  const requested = new Set();
  cdp.on('Target.receivedMessageFromTarget', event => {
    if (event.sessionId !== sessionId) return;
    const { method, params } = JSON.parse(event.message);
    if (method !== 'Fetch.requestPaused') return;
    assert.ok(urls.has(params.request.url));
    requested.add(params.request.url);
    send('Fetch.fulfillRequest', { requestId: params.requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'application/pdf' },
        { name: 'Access-Control-Allow-Origin', value: fixtureOrigin },
        { name: 'Access-Control-Allow-Credentials', value: 'true' }], body: pdf.toString('base64') });
  });
  await send('Fetch.enable', { patterns: addresses.map(urlPattern => ({ urlPattern })) });
  await worker.evaluate(() => globalThis.releaseFixture());
  let job;
  for (let n = 0; n < 100; n++) {
    job = await worker.evaluate(() => readJob());
    if (job.status !== 'running') break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.deepEqual(requested, urls);
  assert.equal(job.status, 'done', JSON.stringify(job.items.map(item => item.error)));
  return job;
}

module.exports = { pauseArchive, serveArchive };
