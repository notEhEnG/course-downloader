'use strict';

// Offline integration. No university sign-in or real network requests.
// Host grants and injection are simulated in a disposable Chrome profile.
const assert = require('node:assert/strict');
const { readFileSync, readdirSync, mkdtempSync, unlinkSync, rmdirSync } = require('node:fs');
const { basename, join, resolve } = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const { pauseArchive, serveArchive } = require('./archive-fixture.cjs');
const extension = resolve(process.argv[2] || join(__dirname, '..'));
const origin = 'https://kolektif.org';
const host = 'https://lwfiles.mycourse.app';
const lesson = origin + '/path-player?courseid=demo&unit=one';
const direct = origin + '/attachments/notes.pdf';
const hosted = host + '/63f733e46426c677d46a169b-public/guide.pdf';
const pageHtml = `<main class="slug-path-player"><h1 class="course-title">TEST101 Design</h1>
<h2 class="unit-title">Week 4</h2>
<button aria-controls="unitAttachments" class="unit-attachments-wrapper-icon">Attachments</button>
<section class="unit-attachments-wrapper">
  <div id="unitAttachments" hidden>
    <a href="${direct}">Notes</a><a href="${direct}#copy">Duplicate</a>
    <a href="${hosted}" download="Workbook.pdf">Workbook</a>
    <a href="/downloads/lab.docx">Lab</a>
    <a hidden href="/private.pdf">Hidden</a>
    <a aria-disabled="true" href="/locked.pdf">Locked</a>
    <a href="${host}/other-school/notes.pdf">Other school</a>
    <a href="https://unrelated.invalid/notes.pdf">External</a>
  </div>
</section>
<iframe title="View only" src="about:blank"></iframe><a href="/not-an-attachment.pdf">Reading</a>
<video src="/stream.mp4" preload="none"></video></main>`;

async function run() {
  const context = await chromium.launchPersistentContext('', {
    channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true,
    args: ['--enable-unsafe-extension-debugging', '--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
    ignoreDefaultArgs: ['--disable-extensions'], viewport: { width: 464, height: 576 }
  });
  context.setDefaultTimeout(8000);
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  const directory = mkdtempSync(join(require('node:os').tmpdir(), 'course-lw-'));
  try {
    const tab = context.pages()[0];
    await tab.setContent('<h1>Fictional course attachment</h1>');
    const pdf = await tab.pdf({ format: 'A6' });
    await context.route(/^https?:/, route => {
      const url = route.request().url();
      if (url === lesson) return route.fulfill({ contentType: 'text/html', body: pageHtml });
      if ([direct, hosted].includes(url)) return route.fulfill({ contentType: 'application/pdf', body: pdf });
      if (url === origin + '/mahsa') return route.fulfill({ contentType: 'text/html', body:
        '<h1>MAHSA Programmes</h1><a href="/course/example">Course</a><input type="password" hidden>' });
      return route.abort();
    });
    const cdp = await context.browser().newBrowserCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
    const { id } = await cdp.send('Extensions.loadUnpacked', { path: extension });
    const worker = context.serviceWorkers().find(w => w.url().includes(id)) || await context.waitForEvent('serviceworker');
    await tab.goto(origin + '/mahsa');
    // Playwright serializes a function without its module scope, like executeScript.
    const scanner = require('node:vm').runInNewContext('args => {\n' +
      readFileSync(join(extension, 'popup/learnworlds.js'), 'utf8') +
      '\nreturn scanLearnWorldsPage(...args); }');
    const scan = (site, locate) => tab.evaluate(scanner, [site, locate]).then(result => [{ result }]);
    const popup = await context.newPage();
    await popup.exposeFunction('fixtureScan', scan);
    await popup.addInitScript(({ origin, host }) => {
      if (location.protocol !== 'chrome-extension:') return;
      const grants = [origin + '/*'];
      if (self !== top) grants.push(host + '/*');
      chrome.permissions.getAll = async () => ({ origins: grants });
      chrome.permissions.request = async ({ origins }) => {
        window.requested = origins;
        if (!window.allowStore) return false;
        grants.push(...origins);
        return true;
      };
      chrome.tabs.query = async () => [{ id: 1, url: origin + '/mahsa', windowId: window.fixtureWindow }];
      chrome.scripting.executeScript = ({ args }) => window.fixtureScan(...args);
    }, { origin, host });
    await tab.bringToFront();
    const windowId = await worker.evaluate(async () => (await chrome.windows.getCurrent()).id);
    await popup.addInitScript(value => { window.fixtureWindow = value; }, windowId);
    await popup.goto('chrome-extension://' + id + '/popup/popup.html');
    await popup.getByText('Open a Kolektif lesson', { exact: true }).waitFor();
    await tab.goto(lesson);
    await tab.bringToFront();
    // Simulate the granted content script in this fixture. Menu visibility
    // is always evaluated again, even if the candidate list is still fresh.
    await tab.evaluate(() => {
      window.chrome.runtime = { id: 'fixture' };
      window.chrome.extension = { inIncognitoContext: false };
    });
    await tab.addScriptTag({ path: join(extension, 'popup/learnworlds.js') });
    assert.equal(await tab.evaluate(() => typeof window.lessonCandidates), 'function');
    assert.equal(await tab.evaluate(() => scanLearnWorldsPage(location.origin).items.length), 0);
    assert.equal(await tab.evaluate(() => typeof window.lessonCandidates), 'undefined');
    await tab.evaluate(() => scanLearnWorldsPage(location.origin, false, true));
    const rescan = async () => {
      await popup.locator('#refresh').click();
      await popup.locator('#refresh:enabled').waitFor();
    };
    await rescan();
    await popup.locator('#locate-files').waitFor();
    assert.ok(await popup.locator('#download').isHidden());
    assert.equal((await scan('https://example.org'))[0].result, null);
    await tab.locator('#unitAttachments').evaluate(el => {
      const control = document.createElement('button');
      control.textContent = 'Download lesson notes';
      control.onclick = () => { window.clicked = true; };
      el.before(control);
    });
    assert.equal(await tab.evaluate(() => typeof window.lessonCandidates), 'undefined');
    await rescan();
    await popup.getByText('Download in Kolektif', { exact: true }).waitFor();
    await tab.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal((await scan(origin, true))[0].result, true);
    assert.equal(await tab.evaluate(() => document.activeElement.getAnimations().length), 0);
    assert.equal(await tab.evaluate(() => document.activeElement.innerText), 'Download lesson notes');
    assert.ok(!await tab.evaluate(() => window.clicked));
    await tab.locator('#unitAttachments').evaluate(el => {
      el.previousElementSibling.remove();
      el.hidden = false;
    });
    await rescan();
    assert.equal(await popup.locator('#type').inputValue(), 'PDF');
    assert.deepEqual(await popup.locator('.file .name').allTextContents(), ['Notes']);
    await popup.locator('#allow-files').click();
    assert.deepEqual(await popup.evaluate(() => window.requested), [host + '/*']);
    await popup.locator('#locate-files').waitFor();
    assert.match(await popup.locator('#attachment-text').innerText(), /declined/);
    assert.equal(await popup.locator('.file').count(), 1);
    await popup.evaluate(() => { window.allowStore = true; });
    await popup.locator('#allow-files').click();
    await popup.locator('#allow-files').waitFor({ state: 'hidden' });
    await popup.locator('#refresh:enabled').waitFor();
    assert.deepEqual(await popup.locator('.file .name').allTextContents(), ['Notes', 'Workbook']);
    await popup.locator('#type').selectOption('all');
    assert.deepEqual(await popup.locator('.file .name').allTextContents(), ['Notes', 'Workbook', 'Lab']);
    await popup.locator('#type').selectOption('PDF');
    console.log('PASS catalogue, paperclip, opt-in file host, filters, duplicates, hidden, locked and foreign links');
    await worker.evaluate(({ origin, host }) => {
      chrome.permissions.getAll = async () => ({ origins: [origin + '/*', host + '/*'] });
    }, { origin, host });
    await popup.locator('.preview-file').last().click();
    const viewer = popup.frameLocator('#previewFrame');
    await viewer.locator('#page-canvas').waitFor();
    await viewer.locator('#close-preview').click();
    await worker.evaluate(() => {
      const download = chrome.downloads.download;
      chrome.downloads.download = options => {
        globalThis.requestedZip = options.filename;
        return download(options);
      };
    });
    await pauseArchive(worker);
    await popup.locator('#download').click();
    await popup.waitForFunction(() => job?.archiveKey, null, { polling: 100 });
    // Check the requested name before CDP can replace it with a blob ID.
    assert.equal(await popup.evaluate(() => job.archiveName), 'LECTURE NOTES.zip');
    await popup.close();
    const job = await serveArchive(cdp, worker, [direct, hosted], pdf);
    assert.equal(job.completed, 2);
    assert.equal(await worker.evaluate(() => globalThis.requestedZip), 'TEST101 - Design/LECTURE NOTES.zip');
    const files = readdirSync(directory, { recursive: true }).filter(name => name.endsWith('.zip'));
    assert.equal(files.length, 1);
    const file = join(directory, files[0]);
    const paths = execFileSync('python', ['-c',
      'import sys,zipfile,json;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(json.dumps(sorted(z.namelist())))', file]);
    assert.match(basename(file), /^(LECTURE NOTES|[a-f0-9-]{36})\.zip$/i);
    assert.equal(job.archiveName, basename(file));
    assert.deepEqual(JSON.parse(paths), ['Workbook.pdf', 'notes.pdf']);
    assert.deepEqual(errors, []);
    console.log('PASS LearnWorlds hosted PDF preview, ZIP after popup close, filenames and independent extraction');
  } finally {
    await context.close();
    for (const file of readdirSync(directory, { recursive: true }).reverse()) {
      if (file.endsWith('.zip')) unlinkSync(join(directory, file));
      else if (file === 'TEST101 - Design') rmdirSync(join(directory, file));
    }
    rmdirSync(directory);
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
