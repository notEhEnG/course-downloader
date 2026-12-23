'use strict';

// Same PLAYWRIGHT_PATH and optional unpacked-extension argument as browser-smoke.cjs.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const extension = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const courseUrl = 'https://elearning.utm.my/course/view.php?id=992010';
const courseHtml = `
  <header id="page-header"><h1>ZZTEST1210-01 Fictional Semester</h1></header>
  <main id="region-main">
    <section class="course-section"><h2>Week 01</h2>
      <a href="/pluginfile.php/992010/mod_resource/content/1/lecture.pdf">Lecture notes</a>
      <div class="activity"><a href="/mod/resource/view.php?id=992011">Orientation.mp4</a></div>
      <div class="activity"><a href="/mod/resource/view.php?id=992012">Tutorial</a>
        <span class="resourcelinkdetails">MP4, 12 MB</span></div>
      <a href="/pluginfile.php/992013/mod_resource/content/1/demo.mp4">Demonstration</a>
    </section>
  </main>`;
const nextWeek = `
  <section class="course-section"><h2>Week 02</h2>
    <a id="guide" data-timemodified="1750000000"
       href="/pluginfile.php/992014/mod_resource/content/1/guide.pdf">Lab guide</a>
  </section>`;

async function rescan(popup) {
  await popup.locator('#refresh').click();
  await popup.locator('#refresh:enabled').waitFor();
  await popup.locator('#type').waitFor();
}

async function openHistory(popup, expectedDays) {
  await popup.locator('#historyButton').click();
  const days = popup.locator('#historyDays:enabled');
  await days.waitFor();
  assert.equal(await days.inputValue(), String(expectedDays));
  assert.equal(await days.locator('option[value="180"]').textContent(), '180 days');
  assert.equal(await days.locator('option[value="180"]').evaluate(option => option.defaultSelected), true);
}

async function seedDownload(popup, worker) {
  // Use the real scanned revision and history writer, without creating a file.
  const guide = await popup.evaluate(() => course.items.find(item => item.title === 'Lab guide'));
  assert.ok(guide.revision, 'the scanner should capture the resource modification time');
  await worker.evaluate(async item => {
    const downloadId = 992014;
    chrome.downloads.search = async ({ id }) => id === downloadId
      ? [{ id, exists: true, state: 'complete', byExtensionId: chrome.runtime.id }]
      : [];
    await DownloadHistory.record({ courseName: 'Fictional Semester' }, { ...item, downloadId }, 'saved');
  }, guide);
}

async function checkSemester(tab, popup, worker) {
  const type = popup.locator('#type');
  const lecture = popup.locator('.file').filter({ hasText: 'Lecture notes' });
  const guide = popup.locator('.file').filter({ hasText: 'Lab guide' });
  const selectGuide = guide.getByRole('checkbox');
  const badges = popup.locator('.file .fresh:visible');
  const history = () => worker.evaluate(() => DownloadHistory.read());

  await lecture.waitFor();
  assert.ok(await popup.evaluate(() => {
    const item = { ...course.items[0], fileType: 'TXT', isPdf: false };
    return ['https://example.invalid/doc.txt', 'https://ebwise.mmu.edu.my/doc.txt'].every(url => {
      const row = makeFile({ ...item, url }, []);
      return !row.querySelector('a').hasAttribute('href');
    });
  }));
  await popup.locator('#refresh:enabled').waitFor();
  assert.equal(await type.inputValue(), 'PDF');
  assert.deepEqual(await popup.locator('.file .name').allTextContents(), ['Lecture notes']);
  assert.deepEqual(await popup.evaluate(() => chosen().map(item => item.fileType)), ['PDF']);
  await type.selectOption('all');
  assert.deepEqual(await badges.allTextContents(), Array(4).fill('Newly added'));
  assert.equal(await popup.locator('#list.first-scan .fresh[data-kind=new]').count(), 4);
  assert.ok(await popup.locator('.search-hint').isVisible());
  await popup.locator('#search').fill('tutorial');
  assert.ok(await popup.locator('.search-hint').isHidden());
  await popup.locator('#clear-search').click();
  assert.equal(await popup.locator('#search').inputValue(), '');
  assert.ok(await popup.locator('#search').evaluate(el => el === document.activeElement));
  assert.ok(await popup.locator('#clear-search').isHidden());
  assert.equal(await popup.locator('.file input:checked').count(), 4);
  await popup.locator('#destination').click();
  assert.ok(await popup.locator('#bundle').isChecked());
  assert.ok(await popup.locator('#skipSaved').isChecked());
  await popup.locator('#discard').click();
  await openHistory(popup, 180);
  await popup.locator('#historyClose').click();
  await type.selectOption('MP4');
  assert.deepEqual(await popup.locator('.file .name').allTextContents(),
    ['Orientation.mp4', 'Tutorial', 'Demonstration']);
  assert.equal(await popup.locator('.file input:checked').count(), 3);
  assert.equal(await popup.locator('#download').innerText(), 'Download 3 files');
  await popup.locator('#destination').click();
  const videoZip = popup.getByRole('switch', { name: 'Save videos as one ZIP' });
  assert.equal(await videoZip.isChecked(), false);
  assert.match(await popup.locator('#path').getAttribute('aria-label'), /^Downloads \/ ZZTEST1210 - Fictional Semester \/ VIDEOS$/);
  assert.equal(await popup.locator('#sampleTarget').innerText(), 'VIDEOS');
  await videoZip.check();
  assert.equal(await popup.locator('#sampleTarget').innerText(), 'VIDEOS.zip');
  assert.match(await popup.locator('#path').getAttribute('aria-label'), /^Downloads \/ ZZTEST1210 - Fictional Semester \/ VIDEOS\.zip$/);
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await popup.locator('#settings').waitFor({ state: 'hidden' });
  assert.match(await popup.locator('#download').innerText(), /Download ZIP/);
  await popup.locator('#destination').click();
  await videoZip.uncheck();
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await popup.locator('#settings').waitFor({ state: 'hidden' });
  await type.selectOption('all');
  assert.match(await popup.locator('#download').innerText(), /Download ZIP/);
  console.log('PASS MP4 detection, video folder, optional ZIP and independent mixed selection setting');

  await rescan(popup);
  assert.equal(await type.inputValue(), 'PDF', 'rescan resets a manual MP4 filter');
  assert.equal(await popup.locator('#download').innerText(), 'Download 1 PDF');
  await popup.locator('#search').fill('semester');
  assert.equal(await popup.locator('#list .file').count(), 0, 'the course title must not match every file');
  await popup.locator('#search').fill('missing file');
  await popup.getByRole('button', { name: 'Clear search', exact: true }).click();
  assert.equal(await type.inputValue(), 'PDF', 'clearing search must preserve the selected format');
  assert.deepEqual(await popup.evaluate(() => chosen().map(item => item.fileType)), ['PDF']);
  assert.equal(await badges.count(), 0, 'unchanged files should lose their first-scan badge');
  await lecture.getByRole('checkbox').uncheck();
  await tab.locator('main').evaluate((main, html) => main.insertAdjacentHTML('beforeend', html), nextWeek);
  await rescan(popup);
  assert.deepEqual(await badges.allTextContents(), ['Newly added']);
  assert.ok(await guide.locator('.fresh').isVisible());
  assert.ok(await selectGuide.isChecked(), 'new PDF should be selected despite previous picks');
  assert.ok(await lecture.getByRole('checkbox').isChecked(), 'unsaved files start checked on a new scan');
  const changes = popup.locator('#changes-only');
  assert.equal(await changes.innerText(), 'New & updated (1)');
  await changes.click();
  assert.deepEqual(await popup.locator('.file .name').allTextContents(), ['Lab guide']);
  await changes.click();
  assert.equal(await popup.locator('.file input:checked').count(), 2);
  console.log('PASS 180-day default, first encounter, repeat scan and new week');

  await seedDownload(popup, worker);
  await rescan(popup);
  assert.ok(!await selectGuide.isChecked(), 'saved PDF should be deselected on rescan');
  await lecture.getByRole('checkbox').uncheck();
  assert.ok(await popup.locator('#download').isDisabled());
  await selectGuide.check();
  assert.ok(await popup.locator('#download').isEnabled(), 'manual recheck should allow another download');
  await selectGuide.uncheck();
  await tab.locator('#guide').evaluate(link => { link.dataset.timemodified = '1750604800'; });
  await rescan(popup);
  assert.deepEqual(await badges.allTextContents(), ['Updated']);
  assert.equal(await badges.first().getAttribute('data-kind'), 'updated');
  assert.ok(await guide.locator('.fresh').isVisible());
  assert.ok(await selectGuide.isChecked(), 'a revised PDF at the same URL should be selected');
  await changes.click();
  assert.deepEqual(await popup.locator('.file .name').allTextContents(), ['Lab guide']);
  await changes.click();
  console.log('PASS saved PDF, manual recheck and revised resource at the same link');

  await openHistory(popup, 180);
  const query = popup.locator('#historySearch');
  await query.fill('GUIDE   fictional  lab');
  assert.equal(await popup.locator('#historyList li').count(), 1);
  await query.fill('fictional unknown');
  assert.equal(await popup.locator('#historyList li').count(), 0);
  await popup.locator('#clear-history-search').click();
  assert.equal(await query.inputValue(), '');
  assert.ok(await query.evaluate(el => el === document.activeElement));
  assert.ok(await popup.locator('#clear-history-search').isHidden());
  await popup.locator('#historyUsage').waitFor();
  assert.deepEqual(await popup.locator('#historyCapacity').evaluate(el => [el.value, el.max]), [1, 1000]);
  await query.fill('semester guide');
  assert.equal(await popup.locator('#historyList li').count(), 1);
  assert.ok(!(await history()).entries.some(entry => 'searchText' in entry));
  await popup.locator('#historyClear').click();
  await popup.locator('#historyDelete').click();
  await popup.locator('#historyClose').click();
  assert.deepEqual(await history(), { days: 180, entries: [], seen: [] });
  assert.equal(await badges.count(), 0);
  await rescan(popup);
  assert.deepEqual(await badges.allTextContents(), ['Newly added', 'Newly added']);
  await openHistory(popup, 180);
  await popup.locator('#historyDays').selectOption('0');
  await popup.locator('#historyDelete').click();
  await popup.locator('#historyClose').click();
  await rescan(popup);
  assert.equal(await badges.count(), 0);
  assert.deepEqual(await history(), { days: 0, entries: [], seen: [] });
  await openHistory(popup, 0);
  await popup.locator('#historyDays').selectOption('180');
  await popup.locator('#historyClose').click();
  await lecture.locator('.fresh:visible').filter({ hasText: 'Newly added' }).waitFor();
  assert.deepEqual(await badges.allTextContents(), ['Newly added', 'Newly added']);
  console.log('PASS clear, opt-out across scans and explicit re-enabling');

  await tab.locator('a[href$=".pdf"]').evaluateAll(links => links.forEach(link => link.remove()));
  await rescan(popup);
  assert.equal(await type.inputValue(), 'PDF');
  assert.equal(await type.locator('option:checked').evaluate(option => option.label), 'PDFs (0)');
  await popup.getByRole('heading', { name: 'No PDFs found' }).waitFor();
  assert.ok(await popup.locator('#download').isDisabled());
  assert.equal(await popup.evaluate(() => chosen().length), 0);
  await popup.setViewportSize({ width: 360, height: 320 });
  await popup.getByRole('button', { name: 'Show all files' }).click();
  assert.equal(await type.inputValue(), 'all');
  assert.equal(await popup.locator('.file input:checked').count(), 3);
  assert.ok(await popup.locator('#download').isEnabled());
  console.log('PASS PDF-only default, manual formats, rescan and explicit access to video-only courses');
}

async function checkControls(tab, popup, worker) {
  await tab.goto(courseUrl);
  await tab.locator('main').evaluate(main => main.insertAdjacentHTML('beforeend',
    '<a href="/mod/resource/view.php?id=992015">Other resource</a>'));
  await tab.bringToFront();
  await popup.setViewportSize({ width: 464, height: 576 });
  await popup.reload();
  await popup.locator('#refresh:enabled').waitFor();
  await popup.locator('#type').selectOption('all');
  const boxes = popup.locator('.file input');
  assert.equal(await boxes.count(), 5);
  await popup.locator('#clear').click();
  await boxes.nth(0).click();
  const title = popup.locator('.file .name').nth(2);
  await title.evaluate(el => {
    window.labelPresses = [];
    el.closest('label').addEventListener('mousedown', event => {
      window.labelPresses.push(event.defaultPrevented);
    });
  });
  await title.click({ modifiers: ['Shift'] });
  assert.equal(await popup.evaluate(() => getSelection().toString()), '');
  assert.deepEqual(await boxes.evaluateAll(nodes => nodes.map(node => node.checked)), [true, true, true, false, false]);
  await title.click();
  assert.deepEqual(await popup.evaluate(() => window.labelPresses), [true, false]);
  assert.ok(!await boxes.nth(2).isChecked());
  await popup.keyboard.press('/');
  assert.equal(await popup.evaluate(() => document.activeElement.id), 'search');
  await popup.keyboard.type('Tutorial');
  assert.equal(await boxes.count(), 1);
  await popup.keyboard.press('Escape');
  assert.equal(await boxes.count(), 5);
  await popup.locator('#clear').focus();
  await popup.keyboard.press('Control+f');
  assert.equal(await popup.evaluate(() => document.activeElement.id), 'search');
  const stored = () => popup.evaluate(async () =>
    Object.entries(await chrome.storage.local.get(null)).filter(([key]) => key.startsWith('folder:')));
  async function saveFolder(name) {
    await popup.locator('#destination').click();
    if (name) await popup.locator('#folder-input').fill(name);
    else await popup.locator('#automatic').click();
    await popup.locator('#apply').click();
    await popup.locator('#settings').waitFor({ state: 'hidden' });
  }
  for (const [bytes, expected] of [[1000, '1.0 KB'], [1_000_000, '1.00 MB']]) {
    await popup.evaluate(value => { chrome.storage.local.getBytesInUse = async () => value; }, bytes);
    await openHistory(popup, 180);
    await popup.locator('#historyUsage').filter({ hasText: expected }).waitFor();
    await popup.locator('#historyClose').click();
  }
  await saveFolder('');
  assert.deepEqual(await stored(), []);
  await popup.evaluate(() => chrome.storage.local.set({ ['folder:' + course.courseKey]: { name: 'Lab' } }));
  await rescan(popup);
  assert.equal(await popup.locator('#folder-name').innerText(), 'Lab');
  const prefs = await stored();
  assert.equal(prefs.length, 1);
  assert.match(prefs[0][0], /^folder:v2:[a-f0-9]{64}$/);
  await popup.evaluate(() => {
    const query = chrome.tabs.query;
    chrome.tabs.query = async options => (await query(options)).map(t => ({ ...t, incognito: true }));
  });
  await rescan(popup);
  assert.notEqual(await popup.locator('#folder-name').innerText(), 'Lab');
  await saveFolder('Private test');
  await rescan(popup);
  assert.equal(await popup.locator('#folder-name').innerText(), 'Private test');
  assert.deepEqual(await stored(), prefs);
  await popup.reload();
  await popup.locator('#refresh:enabled').waitFor();
  await saveFolder('');
  assert.deepEqual(await stored(), []);
  await popup.locator('#type').selectOption('all');
  await popup.evaluate(() => {
    const file = course.items[0];
    job = { status: 'running', courseKey: course.courseKey, total: 1, completed: 0, failed: 0,
      folderName: 'Old folder', renameMode: 'original', items: [{ ...file, status: 'downloading',
        totalBytes: 18_000_000, bytesReceived: 4_200_000 }] };
    update();
  });
  assert.ok(await popup.locator('.check-type').isDisabled());
  assert.match(await popup.locator('#status').innerText(), /4\.2 \/ 18 MB/);
  const activeLabel = await popup.locator('#status').getAttribute('title');
  const activeFile = popup.locator('#active-file');
  assert.equal(await activeFile.innerText(), await popup.evaluate(() => job.items[0].title));
  assert.ok(activeLabel.includes(await popup.evaluate(() => job.items[0].title)));
  assert.match(activeLabel, /4\.2 \/ 18 MB/);
  const snapshot = await popup.evaluate(() => {
    window.rowWrites = 0;
    const observer = new MutationObserver(records => { window.rowWrites += records.length; });
    observer.observe(list, { attributes: true, childList: true, subtree: true });
    return job;
  });
  const tick = () => worker.evaluate(job =>
    chrome.runtime.sendMessage({ type: 'JOB_PROGRESS', job }).catch(() => {}), snapshot);
  snapshot.items[0].bytesReceived = 9_000_000;
  await tick();
  await popup.getByText('50%', { exact: true }).waitFor();
  assert.equal(await popup.evaluate(() => window.rowWrites), 0);
  assert.ok(await activeFile.isVisible());
  assert.equal(await popup.locator('#progress').evaluate(el => el.value), 50);
  snapshot.items[0].status = 'resolving';
  await tick();
  await popup.locator('.file .result').filter({ hasText: 'Checking link' }).waitFor();
  assert.ok(await popup.evaluate(() => window.rowWrites > 0));
  assert.ok(await activeFile.isHidden());
  assert.equal(await popup.locator('#progress').getAttribute('value'), null);
  await popup.evaluate(() => {
    job.status = 'done_with_errors';
    job.failed = 1;
    job.items[0].status = 'error';
    course.folderName = 'New folder';
    course.renameMode = 'smart';
    const send = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = async message => {
      if (message.type !== 'START_DOWNLOADS') return send(message);
      window.attempt = message;
      return { ok: true };
    };
    update();
  });
  assert.match(await popup.locator('#status').innerText(), /Last attempt.*1 failed/);
  assert.match(await popup.locator('#retry').getAttribute('title'), /only the 1 failed file/);
  await popup.locator('#retry').click();
  assert.deepEqual(await popup.evaluate(() => [attempt.folderName, attempt.renameMode]), ['New folder', 'smart']);
  await popup.evaluate(() => {
    const downloadId = 87767;
    job = { status: 'done', courseKey: course.courseKey, startedAt: 123, total: 1, completed: 1, failed: 0,
      items: [{ ...course.items[0], status: 'done', downloadId, resolvedFilename: 'Old.pdf' }] };
    chrome.downloads.search = async ({ id }) => [{ id, exists: false, state: 'complete' }];
    chrome.downloads.show = async () => { window.revealed = true; };
    DownloadHistory.watch([downloadId], new Set([downloadId]));
    update();
  });
  await popup.locator('#reveal').click();
  await popup.getByText(/File unavailable/).waitFor();
  assert.ok(!await popup.evaluate(() => window.revealed));
  await popup.waitForFunction(() => job === null);
  console.log('PASS keyboard, range selection, private and migrated folders, retry settings, bytes and missing files');
}

async function checkAssignments(tab, popup) {
  const base = 'https://elearning.utm.my/26271/';
  const course = base + 'course/view.php?id=42';
  const view = base + 'mod/assign/view.php?id=';
  const index = base + 'mod/assign/index.php?id=42';
  const overview = base + 'course/overview.php?id=42&expand[]=assign';
  const near = new Date(Date.now() + 9000000).toISOString();
  const later = new Date(Date.now() + 72 * 3600000).toISOString();
  const cardDates = ['Tuesday, 10 November 2026, 12:00 AM',
    `<time datetime="${near}"></time>`, `<time datetime="${later}"></time>`, ''];
  const titles = ['Homework 1', 'Homework Resubmission', 'Lab report', 'Design brief'];
  const requests = [];
  let mode = 'classic';
  await tab.route(base + '**', route => {
    const url = route.request().url();
    requests.push(url);
    const html = body => route.fulfill({ contentType: 'text/html', body: '<main id="region-main">' + body + '</main>' });
    if (url === base + 'my/courses.php') return html('<a href="' + course + '">Electronics</a>' +
      (mode === 'partial' ? '<a href="' + base + 'course/view.php?id=96">Unavailable</a>' : ''));
    if (url === base + 'course/view.php?id=96') return route.fulfill({ status: 403, body: '' });
    if (url === course) return html('<h1>DEMO1210 Circuit Design</h1>' +
      (mode === 'partial' ? '' : '<a href="/pluginfile.php/42/' +
        (mode === 'modern' ? 'new' : 'lecture') + '.pdf">Lecture 1</a>') +
      titles.map((title, i) => `<div class="activity"><a href="${view + (i+1)}&extra=private">${title}</a>
      <div data-region="activity-dates"><strong>Opened:</strong> Tuesday, 3 November 2026, 12:00 AM
      <strong>Due:</strong> ${cardDates[i]}</div></div>`).join('') +
      '<a href="https://example.invalid/mod/assign/view.php?id=3">Foreign</a>');
    if (url === index && mode === 'modern') return route.fulfill({ status: 303, headers: { location: overview } });
    if (url === index && mode === 'login') return html('<form><input type="password"></form>');
    if (url === index && mode === 'mixed') {
      return html('<table><tr><th><a href="./view.php?id=1">Homework 1</a></th>' +
        '<td></td><td><span class="badge">Submitted for grading</span></td></tr>' +
        '<tr><td><a href="./view.php?id=2">Homework Resubmission</a></td><td></td><td></td></tr></table>');
    }
    if (url === overview && mode === 'mixed') {
      return html('<table>' + ['No submission', 'Reopened', 'Draft (not submitted)', 'Submitted for grading']
        .map((status, i) => '<tr><td><a href="' + view + (i+1) + '">Exercise</a></td>' +
          '<td data-mdl-overview-item="submissionstatus" data-mdl-overview-value="0">' +
          '<span class="badge">' + status + '</span></td></tr>').join('') + '</table>');
    }
    if (url === index || url === overview) {
      const statuses = ['partial', 'complete'].includes(mode) ? Array(4).fill('Submitted for grading') : mode === 'past' ? ['Submitted for grading', 'No submission', 'Submitted for grading'] :
        ['Submitted for grading', mode === 'done' ? 'Submitted for grading' : 'Reopened',
        'Draft (not submitted)', 'Unrecognised'];
      return html('<table>' + statuses.map((status, i) => {
        const due = mode === 'past' ? new Date(Date.now() - 86400000).toISOString() : i === 2 ? later : near;
        // Blank or unrecognised dates should retain the usable course-card time.
        if (mode === 'classic' && (i === 1 || i === 2)) {
          return `<tr><td><a href="${view + (i+1)}">${titles[i]}</a></td><td>${i === 1 ? '' : 'Unknown'}</td><td>${status}</td></tr>`;
        }
        const cells = mode === 'modern'
          ? `<td data-mdl-overview-item="duedate" data-mdl-overview-value="${Math.floor(Date.parse(due)/1000)}">Today</td>
             <td data-mdl-overview-item="submissionstatus" data-mdl-overview-value="${status}"></td>`
          : `<td><time datetime="${due}">Deadline</time></td><td>${status}</td>`;
        return `<tr ${mode === 'modern' ? 'data-mdl-overview-cmid="' + (i+1) + '"' : ''}>
          <td>Week 1</td><td><a href="${view + (i+1)}">${titles[i]}</a></td>${cells}<td>Not graded</td></tr>`;
      }).join('') + '</table>');
    }
    if (url === view + 2) return html(`<h1>Homework Resubmission</h1>
      <div data-region="activity-dates"><span class="date-item-label">Due:</span> <time datetime="${near}"></time></div>
      <div class="submissionstatustable"><table>
        <tr><th>Submission status</th><td class="submissionstatussubmitted">Submitted for grading</td></tr>
        <tr><th>Grading status</th><td>Not graded</td></tr>
        <tr><th>Extension due date</th><td><time datetime="${later}"></time></td></tr>
      </table></div><a href="/pluginfile.php/42/private.pdf">Private submission</a>`);
    return route.abort();
  });
  await tab.goto(course);
  await tab.bringToFront();
  await popup.setViewportSize({ width: 464, height: 576 });
  // Exercise the pre-134 fallback. Remove native backdrop handling from this dialog below.
  await popup.addInitScript(() => { delete HTMLDialogElement.prototype.closedBy; });
  await popup.reload();
  const panel = popup.locator('#assignmentDialog');
  const open = popup.locator('#assignments');
  const ready = text => popup.waitForFunction(expected => document.querySelector('#assignmentHint').textContent === expected, text);
  await ready('1 due soon');
  const firstLookup = requests.length;
  await popup.reload();
  await ready('1 due soon');
  assert.equal(requests.length, firstLookup, 'reuse a single course index without a second request');
  assert.equal(await popup.locator('#assignmentCount').innerText(), '(4)');
  assert.equal(await popup.locator('.file').count(), 1);
  await open.click();
  assert.equal(await panel.locator('.soon strong').innerText(), titles[1]);
  assert.equal(await panel.locator('.soon .assignment-code').innerText(), 'DEMO1210');
  assert.equal(await panel.locator('.soon .assignment-name').innerText(), 'Circuit Design');
  assert.match(await panel.locator('a').filter({ hasText: titles[2] }).locator('small').innerText(), /^Due /);
  await panel.evaluate(el => el.removeAttribute('closedby'));
  await popup.mouse.click(2, 2);
  await panel.waitFor({ state: 'hidden' });
  await open.click();
  assert.equal(await panel.locator('.soon').getAttribute('href'), view + 2);
  assert.equal(await panel.locator('details[data-group=submitted] a').count(), 1);
  assert.equal(await panel.locator('.soon .assignment-state').innerText(), 'Reopened');
  assert.match(await panel.locator('.soon .time-left').innerText(), /h .*m left/);
  assert.match(await panel.locator('.upcoming .time-left').innerText(), /days left/);
  assert.equal(await panel.locator('.upcoming.near').count(), 1);
  assert.ok(await panel.locator('.soon').evaluate(el => {
    const clock = el.querySelector('.time-left');
    const open = el.querySelector('.assignment-open');
    return getComputedStyle(el, '::before').content === 'none' &&
      getComputedStyle(clock).borderTopWidth === '0px' &&
      getComputedStyle(open).borderTopWidth !== '0px' &&
      open.querySelector('[data-icon=arrow]').ariaHidden === 'true' &&
      !el.querySelector('a, button, [tabindex]');
  }), 'the card is a single link with an unboxed countdown and a decorative arrow');
  assert.match(await panel.locator('.soon small').innerText(), /^Due [A-Z][a-z]{2}, /);
  assert.ok(await open.evaluate(el => el.classList.contains('urgent') && !el.classList.contains('overdue')));
  assert.equal(await panel.locator('[data-group=soon] summary span').innerText(), '1');
  await popup.emulateMedia({ reducedMotion: 'reduce' });
  await panel.locator('[data-group=soon] summary').press('Tab');
  assert.ok(await panel.locator('.soon').evaluate(el => {
    const arrow = getComputedStyle(el.querySelector('[data-icon=arrow]'));
    const brand = getComputedStyle(el).getPropertyValue('--brand').trim();
    const marker = document.createElement('span');
    marker.style.color = brand;
    el.append(marker);
    const color = getComputedStyle(marker).color;
    marker.remove();
    return el.matches(':focus-visible') && getComputedStyle(el).borderTopColor === color && arrow.color === color &&
      arrow.transform === 'none' && arrow.transitionDuration === '0s';
  }));
  await popup.emulateMedia({ reducedMotion: 'no-preference' });
  await panel.locator('[data-group=submitted] summary').click();
  assert.equal(await panel.locator('.submitted strong').innerText(), titles[0]);
  assert.equal(await panel.locator('.submitted .assignment-state').innerText(), 'Submitted');
  assert.ok(await panel.locator('.submitted .assignment-state [data-icon=check]').isVisible());
  assert.equal(await panel.locator('.submitted .time-left').count(), 0);
  await popup.setViewportSize({ width: 360, height: 320 });
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight));
  await popup.keyboard.press('Escape');
  assert.ok(await open.evaluate(el => document.activeElement === el));
  mode = 'done';
  await rescan(popup);
  await popup.waitForFunction(() => document.querySelector('#assignmentHint').textContent.startsWith('Next · '));
  assert.equal(await panel.locator('.soon').count(), 0);
  await tab.locator('.activity').last().evaluate(node => node.remove());
  mode = 'past';
  await rescan(popup);
  await ready('1 past due');
  assert.ok(await open.evaluate(el => el.classList.contains('overdue') && !el.classList.contains('urgent')));
  await open.click();
  assert.equal(await panel.locator('#assignmentSummary').innerText(), '1 past due · 2 submitted');
  assert.equal(await panel.locator('.past .assignment-state').innerText(), 'Not submitted');
  assert.ok(await panel.locator('.past .time-left [data-icon=late]').isVisible());
  assert.ok(await panel.locator('.past').evaluate(el => {
    const state = el.querySelector('.assignment-state');
    const date = el.querySelector('small');
    return state.querySelector('[data-icon=pending] circle') && !state.querySelector('path') &&
      getComputedStyle(state).color === getComputedStyle(el.querySelector('.time-left')).color &&
      date.getBoundingClientRect().right <= el.getBoundingClientRect().right;
  }));
  await panel.locator('[data-group=submitted] summary').click();
  assert.equal(await panel.locator('.submitted').count(), 2);
  assert.equal(await panel.locator('[data-group=submitted] .past').count(), 0);
  await popup.keyboard.press('Escape');
  await tab.reload();
  await tab.bringToFront();
  mode = 'login';
  await rescan(popup);
  await ready('Check status');
  assert.equal(await panel.locator('.soon').count(), 0);
  assert.match(await panel.textContent(), /10 Nov 2026/);
  await open.click();
  for (const title of titles.slice(1, 3)) {
    const link = panel.locator('.unknown').filter({ hasText: title });
    assert.match(await link.getAttribute('aria-label'), /Check in Moodle, Due in /);
    assert.equal(await link.locator('.assignment-state').innerText(), 'Check in Moodle');
    assert.ok(await link.locator('.assignment-state [data-icon=question]').isVisible());
  }
  assert.match(await panel.locator('.unknown .time-left').first().innerText(), /^Due in /);
  assert.equal(await panel.locator('.past, .near, .soon').count(), 0);
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.equal(await panel.locator('#assignmentSummary').innerText(), '4 unconfirmed');
  await popup.keyboard.press('Escape');
  mode = 'mixed';
  const beforeMixed = requests.length;
  await rescan(popup);
  await ready('1 due soon');
  assert.deepEqual(requests.slice(beforeMixed), [index, overview]);
  assert.equal(await panel.locator('.submitted').count(), 2, 'keep the first known submission');
  assert.equal(await panel.locator('.soon .assignment-state').textContent(), 'Reopened');
  assert.equal(await panel.locator('.upcoming .assignment-state').textContent(), 'Draft');
  mode = 'modern';
  await tab.goto(base + 'my/courses.php');
  await tab.bringToFront();
  await popup.reload();
  await ready('1 due soon');
  const board = popup.locator('#assignmentBoard');
  await board.locator('.soon strong').waitFor();
  assert.equal(await board.locator('.soon strong').textContent(), titles[1]);
  assert.ok(await popup.locator('#courseFilters').isHidden());
  assert.equal(await board.locator('.soon .assignment-code').innerText(), 'DEMO1210');
  assert.equal(await board.locator('.soon .assignment-name').innerText(), 'Circuit Design');
  assert.equal(await popup.locator('#course-name').innerText(), '1 due soon · 1 upcoming');
  const badge = popup.locator('#assignmentTotal');
  assert.equal(await badge.innerText(), '2');
  assert.equal(await popup.locator('#fileTotal').innerText(), '1');
  assert.equal(await popup.locator('#viewAssignments').getAttribute('data-priority'), 'soon');
  assert.match(await popup.locator('#viewAssignments').getAttribute('aria-label'), /2 pending, 4 total, 1 due soon/);
  assert.ok(await open.isHidden());
  assert.ok(await popup.locator('#download').isHidden());
  assert.deepEqual(await board.locator('#assignmentList details').evaluateAll(nodes => nodes.map(el => el.dataset.group)),
    ['soon', 'upcoming', 'unknown', 'submitted']);
  assert.match(await board.locator('.unknown .time-left').innerText(), /^Due in /);
  assert.equal(await board.locator('.submitted .time-left').count(), 0);
  assert.equal(await board.locator('.submitted .assignment-state').textContent(), 'Submitted');
  assert.equal(await board.locator('a .assignment-open').count(), await board.locator('a').count());
  assert.ok(await board.locator('.submitted').isHidden());
  assert.equal(await board.locator('.soon').getAttribute('href'), view + 2);
  const beforeSwitch = requests.length;
  const historySize = () => popup.evaluate(async () =>
    (await chrome.storage.local.get('downloadHistory')).downloadHistory.seen.length);
  const initialSize = await historySize();
  assert.equal(await popup.locator('#list .file').count(), 0);
  await popup.locator('#viewFiles').click();
  await popup.locator('#download:enabled').waitFor();
  assert.equal(await historySize(), initialSize + 1);
  await popup.locator('#clear').click();
  await popup.locator('#viewAssignments').click();
  await board.locator('[data-group=upcoming] summary').click();
  assert.ok(await board.locator('.upcoming').isHidden());
  await popup.locator('#viewFiles').click();
  assert.ok(await popup.locator('#download').isDisabled());
  await popup.locator('#viewAssignments').click();
  assert.ok(await board.locator('.upcoming').isHidden());
  assert.equal(requests.length, beforeSwitch);
  assert.ok(await board.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight));
  assert.ok(requests.includes(overview));
  assert.ok(!requests.some(url => url.startsWith(view)), 'no automatic individual assignment views');
  // A failed course or an assignment-only course must still have a useful landing view.
  mode = 'partial';
  await tab.reload();
  await tab.bringToFront();
  assert.equal(await tab.locator('a').count(), 2);
  await popup.reload();
  await board.locator('.submitted').first().waitFor({ state: 'attached' });
  assert.equal(await popup.locator('#course-name').innerText(), 'Partial results');
  assert.match(await board.locator('#courseWarning').innerText(), /1 course unavailable/);
  assert.ok(await board.locator('.submitted').first().isHidden());
  await popup.locator('#viewFiles').click();
  assert.ok(await popup.locator('#download').isHidden());
  assert.ok(await popup.locator('#empty').isVisible());
  await popup.locator('#viewAssignments').click();
  await board.locator('#assignmentList summary').click();
  assert.ok(await board.locator('.submitted').first().isVisible());
  mode = 'complete';
  await tab.reload();
  await tab.bringToFront();
  assert.equal(await tab.locator('a').count(), 1);
  await popup.reload();
  await board.locator('.submitted').first().waitFor({ state: 'attached' });
  assert.equal(await popup.locator('#course-name').innerText(), 'All submitted');
  assert.equal(await badge.innerText(), '4');
  assert.equal(await popup.locator('#viewAssignments').getAttribute('data-priority'), '');
  assert.equal(await badge.locator('svg').count(), 0);
  assert.ok(await board.locator('#courseWarning').isHidden());
  assert.equal(await board.locator('.time-left').count(), 0);
  assert.equal(await board.locator('.submitted').count(), 4);
  await tab.goto(view + 2);
  await tab.bringToFront();
  await popup.reload();
  await popup.getByRole('heading', { name: 'Submitted', exact: true }).waitFor();
  assert.ok(await open.isHidden());
  assert.ok(await popup.locator('#download').isHidden());
  assert.equal(await popup.evaluate(() => course), null);
  await tab.locator('.submissionstatussubmitted').evaluate(cell => {
    cell.className = 'submissionstatusreopened';
    cell.innerText = 'Reopened';
  });
  await popup.reload();
  await popup.getByRole('heading', { name: /Reopened · [23] days left/ }).waitFor();
  await tab.getByText('Extension due date').evaluate(cell => cell.parentElement.remove());
  await popup.reload();
  await popup.getByText(/Reopened · [0-9]+h/).waitFor();
  console.log('PASS assignment lists, dashboard, current attempt, extension, unknown status and 48-hour reminders');
}

async function checkEarlyPreload(tab, popup) {
  const base = 'https://elearning.utm.my/early/';
  const reads = [];
  let release;
  const image = new Promise(resolve => { release = resolve; });
  await tab.route(base + '**', route => {
    const url = new URL(route.request().url());
    const id = url.searchParams.get('id');
    const html = body => route.fulfill({ contentType: 'text/html', body: '<main>' + body + '</main>' });
    if (url.pathname.endsWith('/banner.png')) return image.then(() => route.fulfill({ status: 204 }));
    if (url.pathname.endsWith('/my/courses.php')) {
      return html('<img src="' + base + 'banner.png"><div data-region="myoverview" aria-busy="true">' +
        '<a href="' + base + 'course/view.php?id=99">Old filter</a></div>');
    }
    reads.push(url.href);
    const assignment = '<a href="' + base + 'mod/assign/view.php?id=' + id + '">Practice ' + id + '</a>';
    if (url.pathname.endsWith('/course/view.php')) return html('<h1>Unit ' + id + '</h1>' + assignment);
    if (url.pathname.endsWith('/mod/assign/index.php')) {
      return html('<table><tr><td>' + assignment + '</td><td>15 Jan 2027</td><td>No submission</td></tr></table>');
    }
    return route.abort();
  });
  try {
    await tab.goto(base + 'my/courses.php', { waitUntil: 'domcontentloaded' });
    await tab.bringToFront();
    await tab.waitForTimeout(400);
    assert.deepEqual(reads, [], 'a busy overview may still show links from the previous filter');
    const checked = Promise.all([2, 3].map(id => tab.waitForResponse(base + 'mod/assign/index.php?id=' + id)));
    await tab.locator('[data-region=myoverview]').evaluate((block, base) => {
      block.replaceChildren(...[2, 3].map(id => {
        const a = document.createElement('a');
        a.href = base + 'course/view.php?id=' + id;
        a.textContent = 'Unit ' + id;
        return a;
      }));
      block.setAttribute('aria-busy', 'false');
    }, base);
    await checked;
    assert.equal(await tab.evaluate(() => document.readyState), 'interactive', 'fetch before the slow banner loads');
  } finally { release(); }
  await tab.waitForLoadState('load');
  await popup.reload();
  await popup.locator('#refresh:enabled').waitFor();
  assert.match(await popup.locator('#boardTime').innerText(), /^Cached /);
  assert.equal(await popup.locator('#assignmentList a').count(), 2);
  assert.equal(reads.length, 4, 'opening the popup reuses both course and status requests');
  console.log('PASS stable UTM roster and pre-click assignment reads before window load');
}

async function checkStreaming(tab, popup) {
  const base = 'https://elearning.utm.my/stream/';
  const due = new Date(Date.now() + 86400000).toISOString();
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  await tab.route(base + '**', async route => {
    const address = new URL(route.request().url());
    const id = Number(address.searchParams.get('id'));
    const html = body => route.fulfill({ contentType: 'text/html', body: '<main>' + body + '</main>' });
    const link = '<a href="' + base + 'mod/assign/view.php?id=' + id + '">Lab ' + id + '</a>';
    if (address.pathname.endsWith('/my/courses.php')) return html([2, 3].map(n =>
      '<a href="' + base + 'course/view.php?id=' + n + '">DEMO120' + n + ' Design</a>').join(''));
    if (address.pathname.endsWith('/course/view.php')) return html('<h1>DEMO120' + id +
      ' Design</h1><div class="activity">' + link + '<div data-region="activity-dates"><strong>Due:</strong>' +
      '<time datetime="' + due + '"></time></div></div>');
    if (address.pathname.endsWith('/mod/assign/index.php')) {
      await hold;
      return html('<table><tr><td>' + link + '</td><td></td><td>No submission</td></tr></table>');
    }
    return route.abort();
  });
  const preloading = tab.waitForRequest(base + 'mod/assign/index.php?id=2');
  await tab.goto(base + 'my/courses.php');
  await tab.bringToFront();
  await preloading;
  await popup.reload();
  const board = popup.locator('#assignmentBoard');
  try {
    await board.locator('a.checking').nth(1).waitFor();
    assert.equal(await board.locator('a').count(), 2);
    assert.equal(await board.locator('.unknown, .past, .soon, .time-left').count(), 0);
    assert.match(await board.locator('a.checking small').first().innerText(), /^Due /);
    assert.equal(await board.locator('a.checking .assignment-state [data-icon=clock]').count(), 2);
    assert.equal(await board.locator('a.checking .assignment-state').first().innerText(), 'Checking');
    assert.equal(await popup.locator('#courseScan').evaluate(el => el.value), 0);
    assert.equal(await popup.locator('#section').innerText(), '2 of 2 opened');
    assert.ok(await popup.locator('#assignmentTotal').isHidden());
  } finally { release(); }
  await board.locator('a.soon').nth(1).waitFor();
  assert.equal(await board.locator('a').count(), 2);
  assert.equal(await board.locator('a.checking').count(), 0);
  assert.equal(await popup.locator('#assignmentTotal').innerText(), '2');
  console.log('PASS pending assignments replay on join, retain dates and resolve without duplicate cards');
}

async function checkCourseFilters(tab, popup) {
  const base = 'https://elearning.utm.my/filters/';
  const requests = [];
  let age = 41;
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  const courses = ['DEMO1001-01 Engineering', 'DEMO1002 Digital Design', 'DEMO1003 Mechanics',
    'DEMO1004 Optics', 'DEMO1005 Circuit Analysis', 'DEMO1001-02 Engineering'];
  await tab.route(base + '**', route => {
    const address = new URL(route.request().url());
    requests.push(address.href);
    const id = Number(address.searchParams.get('id'));
    const link = '<a href="' + base + 'mod/assign/view.php?id=' + (100 + id) + '">Project ' + id + '</a>';
    const html = body => route.fulfill({ contentType: 'text/html', body: '<main>' + body + '</main>' });
    if (address.pathname.endsWith('/my/courses.php')) {
      return html(courses.map((name, i) => '<a href="' + base + 'course/view.php?id=' + (i+2) + '">' + name + '</a>').join(''));
    }
    if (address.pathname.endsWith('/course/view.php')) {
      const respond = () => html('<h1>' + courses[id-2] + '</h1>' + link);
      return id === 7 ? slow.then(respond) : respond();
    }
    if (address.pathname.endsWith('/mod/assign/index.php')) {
      const due = new Date(Date.now() + (id === 2 ? -age : id) * 86400000 + (id === 3 ? 30000 : 0)).toISOString();
      return html('<table><tr><td>' + link + '</td><td><time datetime="' + due + '"></time></td>' +
        '<td>No submission</td></tr></table>');
    }
    return route.abort();
  });
  await popup.clock.install({ time: new Date() });
  await popup.addInitScript(() => {
    if (location.protocol !== 'chrome-extension:' || window !== window.top) return;
    new MutationObserver(changes => {
      for (const change of changes) {
        if ([...change.addedNodes].some(node => node.textContent?.includes('Finding assignments'))) {
          window.showedLoader = true;
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });
  // Observe an automatic status check before opening the popup. The last
  // course is held so the popup must join the in-flight queue.
  const preloaded = tab.waitForResponse(base + 'mod/assign/index.php?id=2');
  await tab.goto(base + 'my/courses.php');
  await tab.bringToFront();
  await preloaded;
  await popup.setViewportSize({ width: 360, height: 320 });
  await popup.reload();
  // One pending course must not block verified results from the other five.
  try {
    await popup.getByText('5 of 6 checked', { exact: true }).waitFor();
    assert.ok(!await popup.evaluate(() => window.showedLoader), 'show ready assignments immediately on join');
    await popup.locator('#assignmentBoard a').nth(4).waitFor();
    assert.equal(await popup.locator('#assignmentBoard a').count(), 5);
    assert.equal(await popup.locator('#assignmentList').getAttribute('aria-busy'), 'true');
    assert.equal(await popup.locator('#assignmentBoard .upcoming').count(), 4);
    const meter = popup.getByRole('progressbar', { name: 'Courses checked' });
    assert.deepEqual(await meter.evaluate(el => [el.value, el.max]), [5, 6]);
    assert.ok(await popup.locator('#assignmentTotal').isHidden());
    assert.ok(await popup.locator('#fileTotal').isHidden());
    assert.doesNotMatch(await popup.locator('#courseViews').innerText(), /…/);
    await popup.locator('#viewFiles').click();
    await popup.locator('#waitingFiles').waitFor();
    assert.ok(await popup.locator('#assignmentBoard').isHidden());
    assert.ok(await popup.locator('#download').isHidden());
    assert.ok(await popup.locator('#courseFilters').isHidden());
  } finally { release(); }
  await popup.locator('#empty').waitFor();
  assert.ok(await popup.locator('#waitingFiles').isHidden());
  assert.ok(await popup.locator('#open-utm').isHidden());
  assert.match(await popup.locator('#empty-title').innerText(), /No downloadable files/);
  assert.equal(await popup.locator('#viewFiles').getAttribute('aria-pressed'), 'true');
  await popup.locator('#viewAssignments').click();
  const heading = popup.getByRole('heading', { name: '5 upcoming · 1 past due', exact: true });
  await heading.waitFor();
  assert.ok(await popup.locator('#courseScan').isHidden());
  assert.equal(await popup.locator('#fileTotal').innerText(), '0');
  assert.equal(requests.length, 13); // Dashboard plus six course/index pairs.
  assert.equal(new Set(requests).size, 13);
  assert.ok(await popup.locator('#preloadCourses').isChecked());
  const checkedAt = await popup.locator('#boardTime').innerText();
  assert.match(checkedAt, /^Checked /);
  await tab.bringToFront();
  await popup.reload();
  await heading.waitFor();
  assert.equal(await popup.locator('#boardTime').innerText(), checkedAt.replace(/^Checked /, 'Cached '));
  assert.ok(!await popup.evaluate(() => window.showedLoader), 'no loading flash for a cache hit');
  assert.equal(requests.length, 13, 'reopening the popup reuses the completed scan');
  const filters = popup.locator('#courseFilters');
  const buttons = filters.locator('button');
  const board = popup.locator('#assignmentBoard');
  const order = () => board.locator('#assignmentList details').evaluateAll(nodes => nodes.map(el => el.dataset.group));
  assert.deepEqual(await order(), ['upcoming', 'past']);
  assert.equal(await buttons.count(), 7);
  await popup.locator('#courseFilters.fade-right:not(.fade-left)').waitFor();
  assert.equal(await buttons.first().textContent(), 'All (6)');
  assert.match(await buttons.nth(1).innerText(), /DEMO1001-01/);
  assert.match(await buttons.last().innerText(), /DEMO1001-02/);
  assert.match(await buttons.nth(1).getAttribute('aria-label'), /DEMO1001-01/);
  assert.match(await buttons.last().getAttribute('aria-label'), /DEMO1001-02/);
  assert.equal(await popup.locator('#assignmentTotal').textContent(), '6');
  assert.equal(await popup.locator('#viewAssignments').getAttribute('data-priority'), 'past');
  assert.equal(await board.locator('a.past').isVisible(), true);
  const initial = requests.length;
  await buttons.nth(2).click();
  assert.equal(await board.locator('a strong').innerText(), 'Project 3');
  await popup.keyboard.press('ArrowLeft');
  assert.equal(await board.locator('a strong').innerText(), 'Project 2');
  await popup.keyboard.press('End');
  assert.equal(await board.locator('a strong').innerText(), 'Project 7');
  assert.equal(await board.locator('.assignment-code').innerText(), 'DEMO1001-02');
  assert.ok(await buttons.last().evaluate(el => el.matches(':focus-visible') && el.ariaPressed === 'true'));
  assert.ok(await filters.evaluate(el => el.scrollLeft > 0));
  await popup.locator('#courseFilters.fade-left:not(.fade-right)').waitFor();
  await popup.keyboard.press('ArrowRight');
  assert.equal(await board.locator('a').count(), 6);
  await popup.keyboard.press('End');
  await popup.keyboard.press('Home');
  assert.equal(await buttons.first().getAttribute('aria-pressed'), 'true');
  assert.equal(await filters.locator('[aria-pressed=true]').count(), 1);
  assert.equal(requests.length, initial);
  await board.locator('[data-group=past] summary').click();
  assert.ok(await board.locator('a.past').isHidden());
  const firstClock = board.locator('.upcoming .time-left').first();
  assert.equal(await firstClock.innerText(), '3 days left');
  await popup.clock.fastForward(61000);
  assert.equal(await firstClock.innerText(), '2 days left');
  assert.ok(await board.locator('a.past').isHidden());
  assert.equal(requests.length, initial);
  age = 10;
  await popup.locator('#refresh').click();
  await popup.locator('#refresh:enabled').waitFor();
  await board.locator('a.past').waitFor();
  assert.deepEqual(await order(), ['past', 'upcoming']);
  assert.equal(await popup.locator('#assignmentTotal').textContent(), '6');
  assert.equal(requests.length, initial + 12, 'refresh skips the cache');
  assert.match(await popup.locator('#boardTime').innerText(), /^Checked /);
  await tab.locator('a').last().evaluate(link => link.remove());
  await tab.bringToFront();
  await popup.reload();
  await popup.getByText('5 on this page', { exact: true }).waitFor();
  assert.equal(requests.length, initial + 22, 'changed Moodle filters invalidate the snapshot');
  assert.equal(await board.locator('a').count(), 5);
  console.log('PASS preloading, joining, reopening, refresh and Moodle filter changes');
  console.log('PASS keyboard course filters, duplicate course codes, countdown refresh and 14-day overdue ordering');
}

async function checkResourceDiscovery(tab, popup) {
  const base = 'https://elearning.utm.my/demo/';
  const folder = base + 'mod/folder/view.php?id=';
  const requests = [];
  await tab.route(base + '**', route => {
    const url = route.request().url();
    requests.push(url);
    const html = body => route.fulfill({ contentType: 'text/html', body: '<main>' + body + '</main>' });
    if (url === base + 'course/view.php?id=56') {
      // SPeCTRUM's RemUI theme puts the icon beside an extensionless activity title.
      const activity = (id, icon) => '<div class="activity-grid"><div class="activitytitle modtype_resource">' +
        '<div class="activityiconcontainer"><img alt="File" class="activityicon" loading="lazy" ' +
        'src="/theme/image.php?theme=remui&amp;component=core&amp;image=' + icon + '&amp;filtericon=1"></div>' +
        '<div class="activityname"><a href="' + base + 'mod/resource/view.php?id=' + id + '">Lecture ' +
        id + '</a></div></div></div>';
      return html('<h1>DEMO1100 Design</h1>' + [1, 2, 3, 4, 5, 6].map(id => activity(id, 'f%2Fpdf')).join('') +
        activity(7, 'f%2Fpresentation') + activity(8, 'monologo'));
    }
    if (url === base + 'course/view.php?id=55') {
      return html('<h1>DEMO1100 Design</h1><a href="/pluginfile.php/1/notes.pdf">Notes</a>' +
        '<div id="courseindex-content"><a href="/pluginfile.php/9/index.pdf">Index</a>' +
        '<a href="' + folder + '9">Index</a><a href="' + base + 'mod/assign/view.php?id=9">Index</a></div>' +
        '<div class="activity"><img alt="PDF"><img class="activityicon" alt="PowerPoint">' +
        '<a href="' + base + 'mod/resource/view.php?id=12">Deck</a></div>' +
        '<a href="' + folder + '1&extra=ignored">Tutorials</a><a href="' + folder + '1">Tutorials</a>' +
        '<a href="' + folder + '2">Locked</a><a href="' + folder + '3">Slides</a>' +
        '<a href="https://example.org/mod/folder/view.php?id=44">Foreign</a>' +
        '<a href="/other/mod/folder/view.php?id=45">Another installation</a>');
    }
    if (url === folder + '1') return html('<a href="/pluginfile.php/1/notes.pdf">Duplicate</a>' +
      '<a href="/pluginfile.php/2/lab.pdf">Lab</a><a href="' + folder + '4">Nested</a>');
    if (url === folder + '2') return route.fulfill({ status: 403, body: '' });
    if (url === folder + '3') return html('<a href="/pluginfile.php/3/slides.pdf">Slides</a>');
    if (url === base + 'mod/book/view.php?id=1&chapterid=2') return html(
      '<a href="/pluginfile.php/4/notes.pdf">Chapter</a><object data="/pluginfile.php/5/examples.pdf"></object>' +
      '<video src="/pluginfile.php/6/demo.mp4"></video><a href="view.php?id=1&chapterid=3">Next</a>');
    return route.abort();
  });
  async function open(path) {
    await tab.goto(base + path);
    await tab.bringToFront();
    await popup.reload();
    await popup.locator('#refresh:enabled').waitFor();
  }
  await open('course/view.php?id=55');
  await popup.getByText('3 folders found').waitFor();
  assert.equal(requests.length, 1, 'folder discovery is local');
  assert.deepEqual(await popup.evaluate(() => course.items.map(item => item.fileType)), ['PDF', 'PPT']);
  assert.equal(await popup.evaluate(() => course.assignments.length), 0);
  await popup.locator('#clear').click();
  await popup.locator('#scan-folders').click();
  await popup.getByText('2 files added · 1 folder unavailable').waitFor();
  assert.deepEqual(requests.slice(1).sort(), [folder + 1, folder + 2, folder + 3]);
  assert.equal(await popup.locator('#summary').innerText(), '2 of 3 selected');
  await open('mod/book/view.php?id=1&chapterid=2');
  await popup.getByText('2 of 2 selected').waitFor();
  await popup.locator('#type').selectOption('all');
  assert.equal(await popup.locator('#summary').innerText(), '3 of 3 selected');
  assert.equal(requests.length, 5);
  await open('course/view.php?id=56');
  await popup.locator('#type').selectOption('PDF');
  assert.equal(await popup.locator('#summary').innerText(), '6 of 6 selected');
  assert.equal(await popup.locator('#type option[value=PDF]').textContent(), 'PDFs (6)');
  assert.equal(await popup.locator('#type option[value=FILE]').textContent(), 'Other (1)');
  assert.equal(await popup.locator('#type option[value=PPT]').textContent(), 'PPT (1)');
  assert.equal(await popup.locator('.file .preview-file').count(), 6);
  assert.ok(!requests.some(url => url.includes('/mod/resource/view.php')));
  console.log('PASS encoded Moodle PDF icons, separate formats and unknown resources');
  console.log('PASS explicit folder scanning, deduplication, failed folders, selection and Book chapters');
}

async function checkFolderAndTypeEdges(tab, popup) {
  const base = 'https://elearning.utm.my/edges/';
  const folder = id => '<a href="' + base + 'mod/folder/view.php?id=' + id + '">Lab ' + id + ' Folder</a>';
  const pdf = '<a href="/pluginfile.php/1/course.pdf">Outline</a>';
  const resource = '<a href="' + base + 'mod/resource/view.php?id=91">Recording</a>' +
    '<a href="' + base + 'mod/resource/view.php?id=92">Video demonstration</a>';
  const inline = '<div class="activity">' + folder(1) + '<div class="foldertree">' + pdf + '</div></div>' +
    '<div class="activity">' + folder(2) + '<span class="fp-filename-icon">' + pdf + '</span></div>';
  const fetched = [];
  let includeSlides = true;
  const near = new Date(Date.now() + 3600_000).toISOString();
  await tab.route(base + '**', route => {
    const url = new URL(route.request().url());
    const id = +url.searchParams.get('id');
    const html = body => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<main>' + body + '</main>' });
    if (url.pathname.endsWith('/course/section.php')) {
      return html(inline + (id === 9 ? '' : folder(3)) + (id === 5 ? folder(4) : ''));
    }
    if (url.pathname.endsWith('/mod/folder/view.php')) {
      fetched.push(id);
      return html('<a href="/pluginfile.php/42/slide.' + (id === 3 ? 'pptx' : 'docx') + '">Slides</a>');
    }
    if (url.pathname.endsWith('/my/courses.php')) {
      return html([2, 3, 4].map(i => '<a href="' + base + 'course/view.php?id=' + i + '">Unit</a>').join(''));
    }
    if (url.pathname.endsWith('/course/view.php')) {
      if (id === 5) return html(Array.from({length: 100}, (_, i) =>
        '<a href="/pluginfile.php/5/week' + i + '.pdf">Sheet ' + i + '</a>').join(''));
      const slides = includeSlides ? '<a href="/pluginfile.php/8/lab.pptx">Slides</a>' : '';
      const files = id === 2 ? folder(3) + folder(4) + slides : id === 3 ? pdf + resource : inline;
      return html('<h1>DEMO100' + id + ' Test</h1>' + files +
        '<a href="' + base + 'mod/assign/view.php?id=' + id + '">Tugasan</a>');
    }
    if (url.pathname.endsWith('/mod/assign/index.php')) {
      const due = id === 2 ? '<time datetime="' + near + '"></time>' : 'Jumaat, 14 Ogos 2020, 11:00 PG';
      const status = id === 2 ? 'Draf (tidak diserah)' : id === 3 ? 'Tiada serahan' : 'Diserah untuk digredkan';
      return html('<table><tr><td><a href="' + base + 'mod/assign/view.php?id=' + id + '">Lab</a></td>' +
        '<td>' + due + '</td><td>' + status + '</td></tr></table>');
    }
    if (url.pathname.endsWith('/mod/assign/view.php')) {
      return html('<table class="submissionstatustable"><tr><th>Status serahan</th><td>Dibuka semula</td></tr>' +
        '<tr><th>Tarikh akhir</th><td>11 Mei 2020, 10:00 AM</td></tr>' +
        '<tr><th>Tarikh lanjutan</th><td>Selasa, 15 Dis 2020, 11:00 PTG</td></tr></table>');
    }
    return route.abort();
  });
  async function open(path) {
    await tab.goto(base + path);
    await tab.bringToFront();
    await popup.reload();
    await popup.locator('#refresh:enabled').waitFor();
  }
  await open('course/section.php?id=9');
  assert.ok(await popup.locator('#folder-notice').isHidden());
  for (const [id, expected] of [[3, 'PPTX'], [5, 'all']]) {
    await open('course/section.php?id=' + id);
    assert.equal(await popup.locator('#type').inputValue(), 'PDF');
    await popup.locator('#scan-folders').click();
    await popup.locator('#refresh:enabled').waitFor();
    assert.equal(await popup.locator('#type').inputValue(), expected);
    assert.ok(await popup.getByText('Lab 3', { exact: true }).isVisible());
  }
  assert.deepEqual(fetched.sort(), [3, 3, 4]);
  await open('mod/assign/view.php?id=2');
  assert.match(await popup.locator('#empty-title').innerText(), /^Reopened/);
  assert.match(await popup.locator('#empty-detail').innerText(), /15 Dec 2020, 23:00/);
  await open('my/courses.php');
  const chips = popup.locator('#courseFilters button');
  assert.deepEqual(await chips.evaluateAll(nodes => nodes.map(node => node.dataset.priority || '')),
    ['', 'soon', 'past', '']);
  for (const [index, label, color] of [[1, 'Due soon', '--brand'], [2, 'Past due', '--error']]) {
    const chip = chips.nth(index);
    assert.ok((await chip.getAttribute('aria-label')).includes(label));
    assert.ok(await chip.evaluate((el, token) => {
      const dot = getComputedStyle(el, '::before');
      const sample = document.createElement('span');
      el.append(sample);
      sample.style.color = 'var(' + token + ')';
      const matches = dot.backgroundColor === getComputedStyle(sample).color && dot.width === '6px';
      sample.remove();
      return matches;
    }, color));
  }
  await popup.evaluate(() => {
    const item = course.items.find(i => i.fileType === 'FILE');
    applyResolvedType(new Set([item.id]));
  });
  assert.equal(await popup.locator('#list .file').count(), 0);
  await popup.locator('#viewFiles').click();
  await popup.locator('#download:enabled').waitFor();
  assert.match(await popup.locator('#list .skipped').first().innerText(),
    /DEMO1002.*No matching files · 2 folders \(open course to scan\)/);
  assert.equal(await popup.locator('#list .file').count(), 0);
  await popup.locator('#type').selectOption('all');
  const query = popup.locator('#search');
  await query.fill('  PPT   demo1002 lab  ');
  assert.deepEqual(await popup.locator('.file .name').allTextContents(), ['Slides']);
  await query.fill('demo1003  recording mp4');
  assert.deepEqual(await popup.locator('.file .name').allTextContents(), ['Recording']);
  await query.fill('');
  assert.equal(await popup.locator('.file').count(), 0, 'search expansions are temporary');
  assert.deepEqual(fetched.sort(), [3, 3, 4], 'no automatic folder requests on dashboard');
  await popup.reload();
  await popup.locator('#viewFiles').click();
  await popup.locator('#type').selectOption('all');
  await popup.locator('#expand').click();
  await popup.evaluate(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    window.probes = [];
    chrome.runtime.sendMessage = message => message.type === 'CHECK_FILE_TYPE'
      ? new Promise(resolve => window.probes.push(resolve)) : send(message);
  });
  const probe = label => popup.getByRole('button', { name: 'Check file type for ' + label, exact: true });
  await probe('Recording').click();
  await probe('Video demonstration').click();
  await popup.evaluate(() => window.probes[0]({ fileType: 'MP4' }));
  await probe('Recording').waitFor({ state: 'detached' });
  const second = probe('Video demonstration');
  assert.equal(await second.getAttribute('aria-busy'), 'true');
  assert.ok(await second.isDisabled());
  await second.evaluate(el => el.click());
  assert.equal(await popup.evaluate(() => window.probes.length), 2);
  await popup.evaluate(() => window.probes[1]({ fileType: 'MP4' }));
  await second.waitFor({ state: 'detached' });
  await popup.reload();
  await popup.locator('#viewFiles').click();
  await popup.locator('#type').selectOption('MP4');
  assert.equal(await popup.locator('.check-type').count(), 0);
  assert.equal(await popup.locator('#summary').innerText(), '2 of 2 selected');
  includeSlides = false;
  await tab.locator('main > a').evaluateAll(links => links.slice(1).forEach(link => link.remove()));
  await popup.reload();
  await popup.locator('#viewFiles').click();
  await popup.getByText('Files may be inside folders', { exact: true }).waitFor();
  assert.match(await popup.locator('#empty-detail').innerText(), /DEMO1002.*2 folders/);
  assert.deepEqual(fetched.sort(), [3, 3, 4]);
  await open('course/view.php?id=5');
  await popup.clock.pauseAt(new Date(await popup.evaluate(() => Date.now()) + 1000));
  const edit = value => popup.locator('#search').fill(value);
  await edit('Sheet 1');
  await popup.clock.fastForward(40);
  await edit('Sheet 11');
  await popup.clock.fastForward(59);
  assert.equal(await popup.locator('#list .file').count(), 100);
  assert.ok(await popup.locator('#list').evaluate(el => el.inert));
  assert.ok(await popup.locator('#download').isDisabled());
  await popup.clock.fastForward(1);
  assert.equal(await popup.locator('#list .file').count(), 1);
  assert.ok(!await popup.locator('#list').evaluate(el => el.inert));
  await popup.clock.resume();
  console.log('PASS folder filters, inline folders, Malay dates and priorities, tab-only type hints, 60ms debounce');
}

async function checkDashboardRecovery(tab, popup) {
  const root = 'https://elearning.utm.my/recovery/';
  const attempts = new Map();
  const reads = [];
  let mode;
  await tab.route(root + '**', route => {
    const url = new URL(route.request().url());
    const id = Number(url.searchParams.get('id'));
    const html = body => route.fulfill({ contentType: 'text/html', body: '<main>' + body + '</main>' });
    if (url.pathname.endsWith('/my/courses.php')) {
      return html([2, 3, 4, 5, 6, 7].map(i =>
        '<a href="' + root + 'course/view.php?id=' + i + '">DEMO100' + i + ' Design</a>').join(''));
    }
    const link = '<a href="' + root + 'mod/assign/view.php?id=' + id + '">Tutorial ' + id + '</a>';
    if (url.pathname.endsWith('/course/view.php')) {
      reads.push('course' + id);
      attempts.set(id, (attempts.get(id) || 0) + 1);
      if (mode === 'busy') return route.fulfill({ status: 503, body: 'temporary' });
      if (id !== 2 && (mode === 'down' || (mode === 'flaky' && attempts.get(id) === 1))) {
        return route.fulfill({ status: 502, body: 'temporary' });
      }
      return html('<h1>DEMO100' + id + ' Design</h1>' + link +
        '<a href="/pluginfile.php/' + id + '/notes.pdf">Notes</a>');
    }
    if (url.pathname.endsWith('/mod/assign/index.php')) {
      reads.push('status' + id);
      if (mode === 'status' && id === 5) return route.fulfill({ status: 502, body: '' });
      if (mode === 'busyStatus') return route.fulfill({ status: 503, body: '' });
      return html('<table><tr><td>' + link + '</td><td>15 Jan 2027</td><td>Submitted for grading</td></tr></table>');
    }
    return route.abort();
  });
  const ready = async () => {
    if (mode === 'busy' || mode === 'busyStatus') {
      await popup.locator('#retryCourses:disabled').filter({ hasText: 'Retry in' }).waitFor();
    } else await popup.locator('#refresh:enabled').waitFor();
    await popup.locator('#assignmentBoard').waitFor();
  };
  async function open(kind) {
    mode = kind;
    attempts.clear();
    reads.length = 0;
    await tab.goto(root + 'my/courses.php');
    await tab.bringToFront();
    if (kind === 'flaky') {
      await tab.waitForTimeout(650); // Past the automatic preload delay.
      assert.deepEqual(reads, [], 'disabled preload must be quiet until the popup opens');
    }
    await popup.reload();
    await ready();
  }
  const warning = popup.locator('#courseWarning');
  await popup.evaluate(() => chrome.storage.local.set({ preloadCourses: false }));
  await open('flaky');
  assert.ok(!await popup.locator('#preloadCourses').isChecked());
  assert.ok(await warning.isHidden());
  assert.equal(await popup.locator('#fileTotal').textContent(), '6');
  assert.equal(attempts.get(2), 1);
  for (const id of [3, 4, 5, 6, 7]) assert.equal(attempts.get(id), 2);
  reads.length = 0;
  await popup.reload();
  await ready();
  assert.deepEqual(reads, [], 'manual UTM scan is cached with preload off');
  const time = popup.locator('#boardTime');
  assert.match(await time.innerText(), /^Cached /);
  assert.equal(await time.getAttribute('data-freshness'), 'cached');
  assert.match(await time.getAttribute('title'), /Refresh to check Moodle now/);
  await popup.locator('#viewFiles').click();
  await popup.locator('#download:enabled').waitFor();
  const toggles = popup.locator('.group-head button');
  const files = popup.locator('#list .file input');
  assert.equal(await files.count(), 0);
  assert.equal(await popup.evaluate(() => chosen().length), 6);
  assert.equal(await popup.locator('.overview .group.has-selection').count(), 6);
  for (const forcedColors of ['active', 'none']) {
    await popup.emulateMedia({ forcedColors });
    assert.ok(await popup.locator('.has-selection .group-head').first().evaluate(header => {
      const style = getComputedStyle(header);
      return style.boxShadow === 'none' && style.borderInlineStartWidth === '0px' &&
        header.querySelector('input').checked && header.querySelector('.count').textContent === '1 / 1';
    }));
  }
  await popup.setViewportSize({ width: 320, height: 320 });
  assert.ok(await popup.locator('#list').evaluate(el => el.clientHeight >= 48 && el.scrollWidth <= el.clientWidth));
  await popup.setViewportSize({ width: 464, height: 576 });
  await toggles.nth(2).click();
  assert.equal(await files.count(), 1);
  await toggles.first().click();
  await toggles.nth(1).click();
  await popup.evaluate(() => {
    window.selectionWrites = 0;
    window.selectionObserver = new MutationObserver(records => { window.selectionWrites += records.length; });
    for (const row of document.querySelectorAll('.file')) {
      window.selectionObserver.observe(row, { subtree: true, childList: true, attributes: true });
    }
  });
  await files.first().click();
  assert.equal(await popup.evaluate(() => {
    window.selectionObserver.disconnect();
    return window.selectionWrites;
  }), 0, 'a checkbox change must not rewrite file badges or status attributes');
  await files.nth(2).click({ modifiers: ['Shift'] });
  assert.equal(await popup.locator('#summary').innerText(), '3 of 6 selected', 'range follows DOM order');
  await toggles.first().click();
  await popup.locator('.group-head input').first().check();
  await toggles.first().click();
  assert.equal(await files.count(), 3);
  assert.ok(await files.first().isChecked());
  await popup.locator('#expand').click();
  await popup.locator('#expand').click();
  assert.equal(await files.count(), 6);
  await popup.evaluate(() => {
    assignments.clear();
    return assignments.show({ courses: [{ courseName: 'Unknown', unavailable: true,
      failure: 'constructor', assignments: [], items: [] }] }, {}, site);
  });
  assert.match(await warning.locator('li').textContent(), /Course unavailable/);
  assert.doesNotMatch(await warning.textContent(), /undefined|function|constructor/);
  await open('down');
  assert.equal(await popup.locator('#fileTotal').textContent(), '1');
  assert.match(await warning.innerText(), /5 courses unavailable.*Server error/);
  assert.doesNotMatch(await warning.innerText(), /sign.in/i);
  await warning.locator('summary').click();
  assert.equal(await warning.locator('li').count(), 5);
  await popup.setViewportSize({ width: 320, height: 320 });
  assert.ok(await warning.evaluate(el => el.querySelector('summary').getBoundingClientRect().right <=
    el.querySelector('button').getBoundingClientRect().left));
  await popup.setViewportSize({ width: 464, height: 576 });
  await popup.locator('#viewFiles').click();
  await popup.locator('#download:enabled').waitFor();
  await popup.locator('#clear').click();
  await popup.locator('#viewAssignments').click();
  mode = 'ok';
  reads.length = 0;
  await popup.locator('#retryCourses').click();
  await ready();
  assert.equal(reads.length, 10);
  assert.match(await time.innerText(), /^Oldest check /);
  assert.equal(await time.getAttribute('data-freshness'), 'reused');
  assert.match(await time.getAttribute('title'), /earlier results.*Refresh to check Moodle now/);
  assert.ok(!reads.includes('course2') && !reads.includes('status2'));
  assert.ok(await warning.isHidden());
  await popup.locator('#viewFiles').click();
  await popup.locator('#download:enabled').waitFor();
  assert.equal(await popup.locator('#summary').innerText(), '5 of 6 selected');
  await open('status');
  assert.match(await warning.innerText(), /Status unavailable/);
  mode = 'ok';
  reads.length = 0;
  await popup.locator('#retryCourses').click();
  await ready();
  assert.deepEqual(reads, ['status5']);
  assert.ok(await warning.isHidden());
  assert.equal(await popup.locator('#assignmentBoard a.submitted').count(), 6);
  reads.length = 0;
  await popup.evaluate(() => {
    const get = chrome.storage.local.get.bind(chrome.storage.local);
    window.prefReads = 0;
    chrome.storage.local.get = keys => { window.prefReads++; return get(keys); };
  });
  await popup.locator('#refresh').click();
  await ready();
  assert.equal(await popup.evaluate(() => window.prefReads), 1);
  assert.equal(await time.getAttribute('title'), null);
  assert.equal(reads.length, 12, 'Refresh still checks all courses');
  for (const kind of ['busy', 'busyStatus']) {
    await open(kind);
    assert.match(await warning.innerText(), /Server busy/);
    assert.equal(reads.filter(r => r.startsWith('course')).length, 2);
    assert.equal(reads.filter(r => r.startsWith('status')).length, kind === 'busy' ? 0 : 2);
    const count = reads.length;
    assert.ok(await popup.locator('#refresh').isDisabled());
    assert.match(await popup.locator('#retryCourses').innerText(), /^Retry in \d+s$/);
    await popup.setViewportSize({ width: 320, height: 320 });
    assert.ok(await warning.evaluate(el => el.scrollWidth <= el.clientWidth));
    await popup.setViewportSize({ width: 464, height: 576 });
    await popup.reload();
    await ready();
    assert.equal(reads.length, count, 'no new reads during the cooldown');
    assert.match(await warning.innerText(), /Server busy/);
    await popup.evaluate(() => showCooldown(30));
    await popup.locator('#refresh:enabled').waitFor();
    assert.ok(await popup.locator('#retryCourses').isEnabled());
    assert.equal(reads.length, count, 'cooldown expiry never triggers an automatic request');
    if (kind === 'busyStatus') assert.equal(await popup.locator('#fileTotal').textContent(), '2');
  }
  console.log('PASS headerless 503 pauses course and status reads across retry, refresh and popup reopen');
  console.log('PASS one-shot recovery, failure details, retained picks, retry missing courses or status only and full refresh');
}

async function checkManualDashboard(tab) {
  const base = 'https://ebwise.mmu.edu.my/';
  const requests = [];
  await tab.route(base + '**', route => {
    const url = new URL(route.request().url());
    requests.push(url.pathname);
    const id = url.searchParams.get('id');
    const html = body => route.fulfill({ contentType: 'text/html', body: '<main>' + body + '</main>' });
    if (url.pathname === '/my/courses.php') {
      return html(Array.from({ length: 8 }, (_, i) => '<a href="/course/view.php?id=' + (i+2) + '">Test</a>').join(''));
    }
    const link = '<a href="/mod/assign/view.php?id=' + id + '">Exercise</a>';
    if (url.pathname === '/course/view.php') return html(link);
    if (url.pathname === '/mod/assign/index.php') return html('<p>Use activities overview</p>');
    if (url.pathname === '/course/overview.php') return html('<table><tr><td>' + link +
      '</td><td>15 Jan 2027</td><td>No submission</td></tr></table>');
    return route.abort();
  });
  await tab.goto(base + 'my/courses.php');
  await tab.addScriptTag({ path: path.join(extension, 'popup/scanner.js') });
  assert.equal(requests.length, 1);
  // Mock only the extension flag on this offline page. No live portal access.
  const result = await tab.evaluate(async () => {
    window.chrome.extension = { inIncognitoContext: false };
    const scan = refresh => scanMoodlePageInTab(location.origin, null, null, { manualCache: true, refresh });
    const [first, joined] = await Promise.all([scan(false), scan(false)]);
    const realNow = Date.now;
    Date.now = () => realNow() + 24 * 3600000;
    const second = await scan(false);
    Date.now = realNow;
    return [first.courses.filter(c => c.assignments[0].status === 'No submission').length, !!joined.cached, second.cached];
  });
  assert.deepEqual(result, [8, false, true]);
  assert.equal(requests.filter(p => p === '/course/view.php').length, 8);
  assert.equal(requests.filter(p => p === '/course/overview.php').length, 8);
  assert.ok(requests.filter(p => p === '/mod/assign/index.php').length <= 4);
  assert.ok(requests.indexOf('/course/overview.php') < requests.lastIndexOf('/course/view.php'));
  console.log('PASS manual portal cache, early status checks and reuse of the working overview endpoint');
}

async function checkOptionalPreload(tab, worker) {
  // Chrome registration runs in the extension. Simulate previously granted
  // hosts and inject the registered files on fixture pages only.
  const scripts = await worker.evaluate(async () => {
    const original = chrome.permissions.getAll;
    const list = () => chrome.scripting.getRegisteredContentScripts();
    const before = await list();
    if (before.length) throw new Error('Unexpected optional scripts in new profile');
    try {
      chrome.permissions.getAll = async () => ({ origins: chrome.runtime.getManifest().optional_host_permissions });
      await syncPortalScripts();
      return await list();
    } finally {
      chrome.permissions.getAll = original;
      await syncPortalScripts();
    }
  });
  const expected = await worker.evaluate(() => MoodleSites.optional.map(origin =>
    'course-preload-' + new URL(origin).hostname));
  assert.deepEqual(scripts.map(script => script.id).sort(), expected.sort());
  assert.equal((await worker.evaluate(() => chrome.scripting.getRegisteredContentScripts())).length, 0);
  const script = scripts.find(item => item.id === 'course-preload-newelearn.mahsa.edu.my');
  const base = 'https://newelearn.mahsa.edu.my/moodle/';
  const reads = [];
  await tab.route(base + '**', route => {
    const url = new URL(route.request().url());
    const html = body => route.fulfill({ contentType: 'text/html', body: '<main>' + body + '</main>' });
    if (url.pathname.endsWith('/my/courses.php')) return html('<a href="' + base + 'course/view.php?id=2">Unit</a>');
    reads.push(url.href);
    const link = '<a href="' + base + 'mod/assign/view.php?id=23">Lab</a>';
    return html(url.pathname.endsWith('/course/view.php') ? link :
      '<table><tr><td>' + link + '</td><td>15 Jan 2027</td><td>No submission</td></tr></table>');
  });
  await tab.goto(base + 'my/courses.php');
  await tab.bringToFront();
  await tab.evaluate(() => {
    chrome.extension = { inIncognitoContext: false };
    chrome.runtime = { id: 'fixture', sendMessage: async message => message.type === 'ALLOW_COURSE_PRELOAD' };
    chrome.storage = { local: {
      get: async defaults => ({ ...defaults, preloadCourses: false }),
      onChanged: { addListener(callback) { window.onSetting = callback; } }
    } };
  });
  const status = tab.waitForResponse(base + 'mod/assign/index.php?id=2');
  for (const file of script.js) await tab.addScriptTag({ path: path.join(extension, file) });
  await status;
  await tab.waitForFunction(() => !!window.onSetting);
  const result = await tab.evaluate(async () => {
    const scan = () => scanMoodlePageInTab(location.origin, null, null, { manualCache: true });
    await scan();
    return (await scan()).cached;
  });
  assert.equal(result, true);
  assert.deepEqual(reads, [base + 'course/view.php?id=2', base + 'mod/assign/index.php?id=2']);
  console.log('PASS dynamic registration, removal and pre-click MAHSA checks with simulated grants');
}

async function checkPortals(tab, popup) {
  // Fixture-only pages, with no portal permissions or live network requests.
  await popup.waitForLoadState('domcontentloaded');
  const bases = await popup.evaluate(() => PortalPicker.sites()
    .filter(site => site.origin !== MoodleSites.kolektif)
    .map(site => site.home.replace(/\/(?:login\/index\.php|hub2\/PutraBLAST\.html)?$/, '')));
  for (const base of bases) {
    const origin = new URL(base).origin;
    const folder = base + '/mod/folder/view.php?id=123';
    await tab.route(folder, route => route.fulfill({ contentType: 'text/html', body:
      '<main><a href="' + base + '/pluginfile.php/1/doc.pdf">Notes</a>' +
      '<a href="' + base + '/pluginfile.php/1/demo.mp4">Demo</a>' +
      '<a href="https://example.org/pluginfile.php/1/private.pdf">Foreign</a></main>' }));
    await tab.goto(folder);
    await tab.addScriptTag({ path: path.join(extension, 'popup/scanner.js') });
    const result = await tab.evaluate(site => scanMoodlePageInTab(site), origin);
    // UTM keeps its original path-only keys for existing folder preferences.
    assert.equal(result.courseKey, origin === new URL(courseUrl).origin ? folder.slice(origin.length) : folder);
    assert.deepEqual(result.items.map(item => item.fileType), ['PDF', 'MP4']);
  }

  await tab.goto('about:blank');
  await tab.bringToFront();
  await popup.setViewportSize({ width: 464, height: 576 });
  await popup.reload();
  const field = popup.locator('#portal');
  await field.waitFor();
  const pending = popup.locator('#portal-list [aria-disabled=true]');
  for (const name of ['Manipal Malaysia', 'MUCM']) {
    await field.fill(name);
    assert.match(await pending.innerText(), /Awaiting verification/);
    await field.press('Enter');
    assert.ok(await popup.locator('#connect').isHidden());
    assert.equal(await field.getAttribute('aria-activedescendant'), null);
  }
  await popup.setViewportSize({ width: 340, height: 365 });
  await field.fill('UniSZA');
  assert.equal(await popup.locator('#portal-list [role=option]').count(), 5);
  await field.fill('UTAR');
  await field.press('ArrowDown');
  await field.press('Enter');
  assert.match(await popup.locator('#chosen-site').innerText(), /ewble-kpr\.utar\.edu\.my/);
  assert.equal(await popup.locator('#connect').innerText(), 'Allow site');
  assert.ok(await popup.locator('#site-choice').evaluate(el => el.scrollWidth <= el.clientWidth));
  await popup.locator('#site-choice').click();
  await field.fill('https://learning.uum.edu.my/ss2627/course/view.php?id=42&token=fixture');
  await field.press('Enter');
  const chosen = await popup.locator('#chosen-site').innerText();
  assert.match(chosen, /learning\.uum\.edu\.my/);
  assert.doesNotMatch(chosen, /fixture|token|course\/view/);
  await popup.evaluate(() => {
    window.siteRequests = [];
    chrome.permissions.request = async grant => {
      window.siteRequests.push(grant);
      return window.siteRequests.length === 2;
    };
    chrome.tabs.create = async ({ url }) => { window.openedPortal = url; };
  });
  const connect = popup.locator('#connect');
  await connect.click();
  assert.match(await popup.locator('#access-note').innerText(), /declined/);
  await connect.click();
  assert.match(await connect.innerText(), /^Open /);
  await connect.click();
  const grant = { origins: ['https://learning.uum.edu.my/*'] };
  assert.deepEqual(await popup.evaluate(() => window.siteRequests), [grant, grant]);
  assert.equal(await popup.evaluate(() => window.openedPortal), 'https://learning.uum.edu.my/');
  await popup.locator('#site-choice').click();
  await popup.setViewportSize({ width: 464, height: 576 });
  await field.fill('UPM');
  await field.press('Enter');
  assert.match(await popup.locator('#access-note').innerText(), /learninghub/);
  await popup.evaluate(() => { chrome.permissions.request = async () => true; });
  await connect.click();
  assert.match(await popup.locator('#access-note').innerText(), /Open a course/);
  await popup.locator('#site-choice').click();
  await field.fill('UM');
  assert.match(await popup.locator('#portal-list').innerText(), /SPeCTRUM/);
  await field.fill('MAHSA');
  await field.press('Enter');
  await popup.locator('#connect').waitFor();
  assert.match(await popup.locator('#chosen-site').innerText(), /newelearn\.mahsa\.edu\.my/);
  assert.equal(await popup.locator('#connect').innerText(), 'Allow site');
  console.log('PASS', bases.length, 'Moodle folder scans, campus picker, permission review and disabled Manipal entry');
}

async function run() {
  const context = await chromium.launchPersistentContext('', {
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    executablePath: process.env.BROWSER_EXECUTABLE_PATH || undefined,
    headless: true,
    args: ['--enable-unsafe-extension-debugging', '--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
    ignoreDefaultArgs: ['--disable-extensions'],
    viewport: { width: 464, height: 576 }
  });
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  context.setDefaultTimeout(8000);
  try {
    await context.route(/^https?:\/\//, route => route.request().url() === courseUrl
      ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: courseHtml })
      : route.abort());
    const cdp = await context.browser().newBrowserCDPSession();
    const { id } = await cdp.send('Extensions.loadUnpacked', { path: extension });
    const extensionUrl = 'chrome-extension://' + id + '/';
    const worker = context.serviceWorkers().find(item => item.url().startsWith(extensionUrl)) ||
      await context.waitForEvent('serviceworker', item => item.url().startsWith(extensionUrl));
    const tab = context.pages()[0];
    await tab.goto(courseUrl);
    await tab.bringToFront();
    const opened = context.waitForEvent('page', page => page.url().startsWith(extensionUrl));
    await worker.evaluate(() => chrome.tabs.create({
      url: chrome.runtime.getURL('popup/popup.html'), active: false
    }));
    const popup = await opened;
    await checkSemester(tab, popup, worker);
    await checkControls(tab, popup, worker);
    await checkAssignments(tab, popup);
    await checkResourceDiscovery(tab, popup);
    await checkEarlyPreload(tab, popup);
    await checkStreaming(tab, popup);
    await checkCourseFilters(tab, popup);
    await checkFolderAndTypeEdges(tab, popup);
    await checkDashboardRecovery(tab, popup);
    await checkManualDashboard(tab);
    await checkOptionalPreload(tab, worker);
    await checkPortals(tab, popup);
    // Simulate new popup files loaded with the previous manifest.
    await popup.addInitScript(() => {
      if (location.protocol !== 'chrome-extension:' || window !== window.top) return;
      const current = chrome.runtime.getManifest();
      chrome.runtime.getManifest = () => ({
        ...current, permissions: current.permissions.filter(value => value !== 'alarms')
      });
      chrome.runtime.reload = () => { window.reloadRequested = true; };
    });
    await popup.reload();
    await popup.getByRole('button', { name: 'Reload extension' }).click();
    assert.equal(await popup.evaluate(() => window.reloadRequested), true);
    console.log('PASS stale manifest shows an actionable reload button');
    assert.deepEqual(errors, [], 'no unhandled browser errors');
  } finally {
    await context.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
