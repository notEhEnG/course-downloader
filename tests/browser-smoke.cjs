'use strict';

// Run with PLAYWRIGHT_PATH set if Playwright is installed outside this repo.
// Pass an unpacked extension directory to test a package other than this checkout.
const assert = require('node:assert/strict');
const { pauseArchive, serveArchive } = require('./archive-fixture.cjs');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const extension = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const { version } = JSON.parse(readFileSync(path.join(extension, 'manifest.json'), 'utf8'));
const [major, minor, patch = 0] = version.split('.').map(Number);
const supportsPreview = major > 1 || (major === 1 && minor >= 4);
const hasCourseViews = readFileSync(path.join(extension, 'popup/popup.html'), 'utf8').includes('id="courseViews"');
const readerKeys = supportsPreview && readFileSync(path.join(extension, 'viewer/viewer.html'), 'utf8').includes('PageDown');
const supportsMenus = supportsPreview && !(major === 1 && minor === 4 && patch === 0);
const semester = major > 1 || (major === 1 && minor >= 5);

const flat = major > 1 || minor > 5 || (minor === 5 && patch >= 1);
const courseSource = readFileSync(path.join(extension, 'course.js'), 'utf8');
const typedFolders = courseSource.includes('function category(');
const courseZips = courseSource.includes('function archivePath(');
const splitPreview = readFileSync(path.join(extension, 'popup/popup.html'), 'utf8').includes('id="sampleTarget"');
const checksCleanup = major > 1 || minor > 5 || (minor === 5 && patch >= 2);
const pdfDefault = major > 1 || minor > 5 || (minor === 5 && patch >= 3);
const origin = 'https://elearning.utm.my';
const firstCourse = '/course/view.php?id=992001';
const secondCourse = '/course/view.php?id=992002';
const manyTypes = '/course/view.php?id=992003';
const savedFolder = 'Offline fixtures';
const files = [
  ['Week 01', 'Lecture slides', 'lecture.pdf'],
  ['Week 01', 'Practice sheet', 'practice.pdf'],
  ['Week 01', 'Design worksheet', 'design.docx'],
  ['Week 02', 'Lab notes', 'lab.pdf']
];
const resource = name => '/pluginfile.php/992001/mod_resource/content/1/' + name;

function course(title, rows) {
  const sections = new Map();
  for (const row of rows) {
    const [section] = row;
    if (!sections.has(section)) sections.set(section, []);
    sections.get(section).push(row);
  }
  return '<header id="page-header"><h1>' + title + '</h1></header><main id="region-main">' +
    [...sections].map(([heading, entries]) => '<section class="course-section"><h2>' + heading + '</h2>' +
      entries.map(([, label, name]) => '<a href="' + resource(name) + '">' + label + '</a>').join('') +
      '</section>').join('') + '</main>';
}

const html = new Map([
  [firstCourse, course('ZZTEST1201-01 Fictional Design', files)],
  [manyTypes, course('ZZTEST1203 Mixed formats',
    ['pdf', 'txt', 'csv', 'docx', 'xlsx', 'pptx', 'odt', 'zip'].map(ext => ['Week 01', ext, 'file.' + ext]))],
  [secondCourse, course('ZZTEST1202-02 Fixture Lab', [['Week 01', 'Lab handbook', 'handbook.pdf']])],
  ['/my/courses.php', '<main class="block_myoverview"><a href="' + firstCourse + '">Fictional Design</a>' +
    '<a href="' + secondCourse + '">Fixture Lab</a></main>']
]);

async function waitForText(locator, expected) {
  await locator.filter({ hasText: expected }).waitFor({ state: 'visible' });
}

async function checkMenus(popup) {
  const type = popup.locator('#type');
  await type.waitFor();
  if (semester && !pdfDefault) {
    await popup.locator('#refresh:enabled').waitFor();
    assert.equal(await type.inputValue(), 'all');
    await waitForText(popup.locator('#summary'), /^4 of 4 selected$/);
    await type.selectOption('PDF');
  }
  const supported = await popup.evaluate(() =>
    CSS.supports('appearance', 'base-select') && CSS.supports('selector(select::picker(select))'));
  if (!supported || !supportsMenus) {
    console.log('SKIP enhanced menus on legacy builds or browsers');
    return;
  }
  assert.equal(await type.evaluate(el => getComputedStyle(el).appearance), 'base-select');
  async function checkOpenMenu(id) {
    const select = popup.locator('#' + id);
    await select.click();
    await popup.waitForSelector('#' + id + ':open');
    const layout = await select.evaluate(el => [...el.options].map(option => {
      const rect = option.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight &&
        rect.height >= 30 && option.scrollWidth <= option.clientWidth;
    }));
    assert.ok(layout.every(Boolean), id + ' options should fit in the popup');
  }
  await checkOpenMenu('type');
  const options = await type.locator('option').evaluateAll(rows => rows.map(row =>
    [row.value, row.label, row.dataset.count, row.matches(':checked')]));
  assert.deepEqual(options, [
    ['all', 'All files (4)', '4', false], ['PDF', 'PDFs (3)', '3', true], ['DOCX', 'DOCX (1)', '1', false]
  ]);
  await popup.keyboard.press('ArrowDown');
  await popup.keyboard.press('Enter');
  await waitForText(popup.locator('#summary'), semester ? /^1 of 1 selected$/ : /^0 of 1 selected$/);
  await type.press('Space');
  await popup.keyboard.press('ArrowUp');
  await popup.keyboard.press('Enter');
  await waitForText(popup.locator('#summary'), /^3 of 3 selected$/);
  await popup.locator('#destination').click();
  await checkOpenMenu('renameMode');
  const last = await popup.locator('#renameMode option').last().boundingBox();
  const example = await popup.locator('#sampleName').boundingBox();
  assert.ok(last.y + last.height <= example.y, 'menu should leave the filename example visible');
  await popup.mouse.click(last.x + 20, last.y + 12);
  assert.equal(await popup.locator('#renameMode').inputValue(), 'smart');
  await popup.locator('#discard').click();
  await popup.setViewportSize({ width: 340, height: 365 });
  await popup.locator('#destination').click();
  if (splitPreview) {
    assert.ok(await popup.locator('.settings-body').evaluate(el => el.scrollTop === 0));
    assert.ok(await popup.locator('#bundle').evaluate(el => document.activeElement === el));
  }
  const save = await popup.locator('#apply').boundingBox();
  assert.ok(save && save.y + save.height <= 365, 'Save must remain in view on short screens');
  await checkOpenMenu('renameMode');
  await popup.keyboard.press('End');
  await popup.keyboard.press('Enter');
  await waitForText(popup.locator('#sampleName'), /ZZTEST1201 - Week 01 - Lecture slides\.pdf/);
  await popup.locator('#renameMode').press('Space');
  await popup.keyboard.press('Home');
  await popup.keyboard.press('Escape');
  assert.equal(await popup.locator('#renameMode').inputValue(), 'smart');
  assert.ok(await popup.locator('#settings').isVisible());
  await popup.locator('#discard').click();
  await popup.setViewportSize({ width: 464, height: 576 });
  await popup.locator('#historyButton').click();
  await checkOpenMenu('historyDays');
  await popup.keyboard.press('Escape');
  assert.equal(await popup.locator('#historyDays').inputValue(), semester ? '180' : '0');
  await popup.locator('#historyClose').click();
  console.log('PASS menu counts, keyboard selection, Escape, short popup and smart filename preview');
}

async function checkFilters(popup) {
  const search = popup.getByRole('searchbox', { name: 'Search files and sections' });
  const type = popup.getByRole('combobox', { name: 'Filter by file type' });
  const summary = popup.locator('#summary');
  const week = popup.getByRole('button', { name: /^Week 01\b/ });
  const selectWeek = popup.getByRole('checkbox', { name: 'Select files in Week 01' });
  const lecture = popup.getByRole('checkbox', { name: 'Select Lecture slides in Week 01' });

  await waitForText(popup.locator('#course-name'), /^Fictional Design$/);
  assert.equal(await type.inputValue(), 'PDF');
  await waitForText(summary, /^3 of 3 selected$/);
  await week.click();
  assert.equal(await week.getAttribute('aria-expanded'), 'false');
  await lecture.waitFor({ state: 'hidden' });
  await selectWeek.uncheck();
  await waitForText(summary, /^1 of 3 selected$/);
  await selectWeek.check();
  await week.click();
  await lecture.uncheck();
  assert.equal(await selectWeek.evaluate(input => input.indeterminate), true);
  await waitForText(summary, /^2 of 3 selected$/);

  await search.fill('PRACTICE');
  await waitForText(summary, /^1 of 1 selected$/);
  await search.fill('no matches in this fixture');
  await popup.getByRole('heading', { name: 'No matches' }).waitFor();
  assert.equal(await popup.locator('#download').isDisabled(), true);

  await search.fill('');
  await type.selectOption('DOCX');
  await popup.getByRole('checkbox', { name: 'Select Design worksheet in Week 01' }).waitFor();
  await waitForText(summary, semester ? /^1 of 1 selected$/ : /^0 of 1 selected$/);
  await type.selectOption('all');
  await waitForText(summary, semester ? /^3 of 4 selected$/ : /^2 of 4 selected$/);
  await type.selectOption('PDF');
  await waitForText(summary, /^2 of 3 selected$/);
  console.log('PASS course scan, filters, no results, and collapsed section selection');
}

async function checkLongMenu(popup) {
  await popup.setViewportSize({ width: 340, height: 320 });
  const type = popup.locator('#type');
  await type.waitFor();
  if (!await type.evaluate(el => getComputedStyle(el).appearance === 'base-select')) return;
  await type.click();
  await popup.keyboard.press('End');
  const last = type.locator('option').last();
  await popup.locator('#type option:last-child:focus').waitFor();
  const box = await last.boundingBox();
  assert.ok(box.y >= 0 && box.y + box.height <= 320, 'End should scroll the final file type into view');
  await popup.keyboard.press('Enter');
  assert.equal(await type.inputValue(), 'ZIP');
  await type.click();
  await popup.mouse.click(3, 3);
  assert.equal(await popup.locator('select:open').count(), 0);
  console.log('PASS long file menu scrolling and outside dismissal');
}

async function checkPath(dialog, expected) {
  const path = dialog.locator('#path');
  if (!splitPreview) return waitForText(path, expected);
  await path.waitFor();
  assert.match(await path.getAttribute('aria-label'), expected);
  const visible = await path.locator('.sample-line:visible:not(:has(#sampleName))').allInnerTexts();
  assert.match(visible.join(' / '), expected);
}

async function checkFolders(popup) {
  const dialog = popup.locator('#settings');
  const input = dialog.getByRole('textbox', { name: 'Course folder name' });
  const group = dialog.getByRole('switch', { name: 'Group files by week or chapter' });
  const destination = popup.locator('#destination');

  await destination.click();
  await dialog.waitFor();
  if (major > 1 || minor >= 14) {
    if (splitPreview) {
      const labels = dialog.locator('.settings-group label');
      assert.equal(await labels.locator('svg[aria-hidden=true]').count(), 3);
      assert.ok(await dialog.evaluate(el => {
        const box = selector => el.querySelector(selector).getBoundingClientRect();
        const body = el.querySelector('.settings-body');
        return box('#preloadSetting').bottom < box('#folder-input').top &&
          box('#sampleFolder').right < box('#sampleTarget').left &&
          body.scrollHeight <= body.clientHeight + 1;
      }), 'preferences first and both preview columns visible at normal size');
    } else assert.equal(await dialog.locator('.sample-line svg').count(), 2);
    assert.equal(await dialog.locator('.settings-group input[role=switch]').count(), 3);
    await popup.setViewportSize({ width: 320, height: 320 });
    if (splitPreview) {
      await dialog.locator('#sampleName').scrollIntoViewIfNeeded();
      assert.ok(await dialog.evaluate(el => {
        const body = el.querySelector('.settings-body');
        return body.scrollWidth <= body.clientWidth &&
          el.querySelector('#sampleFolder').getBoundingClientRect().bottom <
          el.querySelector('#sampleTarget').getBoundingClientRect().top;
      }), 'narrow preview stacks without horizontal scrolling');
    }
    assert.ok(await dialog.evaluate(el => el.scrollHeight <= el.clientHeight + 1 &&
      el.querySelector('#apply').getBoundingClientRect().bottom <= innerHeight));
    await popup.setViewportSize({ width: 464, height: 576 });
  }
  await checkPath(dialog, courseZips ? /^Downloads \/ ZZTEST1201 - Fictional Design \/ LECTURE NOTES\.zip$/ :
    typedFolders ? /^ZZTEST1201 - Fictional Design\.zip \/ Slides$/ : flat ? /^ZZTEST1201 - Fictional Design$/ : /Week 01/);
  await input.fill(savedFolder);
  if (flat) assert.equal(await group.count(), 0);
  else await group.uncheck();
  await checkPath(dialog, courseZips ? /^Downloads \/ Offline fixtures \/ LECTURE NOTES\.zip$/ :
    typedFolders ? /^Offline fixtures\.zip \/ Slides$/ :
    semester ? /^Offline fixtures$/ : /^Downloads \/ Offline fixtures$/);
  if (typedFolders) {
    if (splitPreview) assert.equal(await dialog.locator('#sampleMode').innerText(), 'Inside ZIP');
    else assert.equal(await dialog.locator('.sample .caption').innerText(), 'Example inside the ZIP');
    await dialog.locator('#bundle').uncheck();
    if (splitPreview) assert.equal(await dialog.locator('#sampleMode').innerText(), 'File preview');
    await checkPath(dialog, courseZips ?
      /^Downloads \/ Offline fixtures \/ LECTURE NOTES$/ : /^Downloads \/ Offline fixtures \/ Slides$/);
    await dialog.locator('#bundle').check();
  }
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await popup.reload();
  await waitForText(popup.locator('#folder-name'), courseZips ? /^Offline fixtures \/ LECTURE NOTES\.zip$/ :
    typedFolders ? /^Offline fixtures\.zip$/ : /^Offline fixtures$/);
  await waitForText(popup.locator('#summary'), pdfDefault ? /^3 of 3 selected$/ :
    semester ? /^4 of 4 selected$/ : /^2 of 3 selected$/);
  await destination.click();
  assert.equal(await input.inputValue(), savedFolder);
  if (!flat) assert.equal(await group.isChecked(), false);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  console.log('PASS folder path, settings and selection defaults after popup reload');
}

async function checkRenderedPage(viewer, number) {
  const canvas = viewer.locator('#page-canvas[aria-label="Page ' + number + ' of 2"]');
  await canvas.waitFor();
  assert.equal(await canvas.evaluate(node => {
    const pixels = node.getContext('2d').getImageData(0, 0, node.width, node.height).data;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] > 200 && pixels[i] + pixels[i + 1] + pixels[i + 2] < 400) return true;
    }
    return false;
  }), true, 'the PDF fixture page should contain rendered text');
}

async function checkReaderKeys(popup, viewer) {
  const scroller = viewer.locator('#viewport');
  const waitForSwap = () => viewer.locator('#page-slot:not([aria-busy]) #page-canvas').waitFor();
  // Check immediately after the keydown handler, before PDF.js can finish rendering.
  assert.ok(await scroller.evaluate(el => {
    const old = el.querySelector('canvas');
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
    return old.isConnected && old.parentElement.ariaBusy === 'true' && old.getClientRects().length > 0;
  }), 'page turns keep the previous canvas until the next is ready');
  await checkRenderedPage(viewer, 2);
  for (const [key, page] of [['PageUp', 1], ['End', 2], ['Home', 1]]) {
    await popup.keyboard.press(key);
    await checkRenderedPage(viewer, page);
  }
  await popup.keyboard.press('=');
  await waitForSwap();
  const before = await scroller.evaluate(el => el.scrollLeft);
  assert.ok(before > 0, 'zooming from fit keeps the centre in view');
  await popup.keyboard.press('ArrowLeft');
  assert.ok(await scroller.evaluate(el => el.scrollLeft) < before);
  await popup.keyboard.press('ArrowRight');
  assert.ok(await scroller.evaluate(el => el.scrollLeft) >= before);
  await checkRenderedPage(viewer, 1);
  await scroller.evaluate(el => el.scrollTo(24, 130));
  const centre = () => scroller.evaluate(el => {
    const page = el.querySelector('canvas').getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return [(rect.left + el.clientLeft + el.clientWidth / 2 - page.left) / page.width,
      (rect.top + el.clientTop + el.clientHeight / 2 - page.top) / page.height];
  });
  const anchor = await centre();
  await popup.keyboard.press('=');
  await waitForSwap();
  const after = await centre();
  assert.ok(after.every((value, index) => Math.abs(value - anchor[index]) < 0.01));
  // Simulate a collapsed page during a zoom. No invalid scroll offsets
  // should be passed to the browser, even if it would silently coerce them.
  await scroller.evaluate(el => {
    el.querySelector('canvas').style.display = 'none';
    const scroll = el.scrollBy.bind(el);
    el.scrollBy = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) el.dataset.invalidOffset = 'true';
      scroll(x, y);
    };
  });
  await popup.keyboard.press('0');
  await waitForSwap();
  assert.equal(await scroller.evaluate(el => {
    delete el.scrollBy;
    return el.dataset.invalidOffset || '';
  }), '');
  await popup.keyboard.press(']');
  await waitForText(viewer.locator('#file-title'), 'Practice sheet');
  await checkRenderedPage(viewer, 1);
  await popup.keyboard.press('[');
  await waitForText(viewer.locator('#file-title'), 'Lecture slides');
  await checkRenderedPage(viewer, 1);
  console.log('PASS atomic page swap, zoom centre, panning, page keys and PDF keys');
}

async function checkPreview(popup) {
  const history = popup.locator('#historyDialog');
  const settings = popup.locator('#settings');
  await popup.locator('#historyButton').click();
  await history.waitFor();
  await popup.locator('#historyEmpty').waitFor();
  assert.equal(await popup.locator('#historyDays').inputValue(), semester ? '180' : '0');
  await popup.locator('#historyDays').selectOption('30');
  if (semester) await popup.locator('#historyDelete').click();
  await popup.locator('#historyClose').click();
  await history.waitFor({ state: 'hidden' });
  await popup.locator('#destination').click();
  const mode = settings.locator('#renameMode');
  const sample = settings.locator('#sampleName');
  const skip = settings.locator('#skipSaved');
  await sample.waitFor();
  const originalSample = await sample.textContent();
  assert.equal(await skip.isEnabled(), true);
  await mode.selectOption('title');
  assert.notEqual(await sample.textContent(), originalSample);
  await skip.check();
  await settings.getByRole('button', { name: 'Save', exact: true }).click();
  await settings.waitFor({ state: 'hidden' });
  await popup.reload();
  await popup.locator('#destination').click();
  assert.equal(await mode.inputValue(), 'title');
  assert.equal(await skip.isChecked(), true);
  await settings.getByRole('button', { name: 'Cancel', exact: true }).click();
  console.log('PASS empty history, history retention, rename example, and skip preference');

  const lecture = popup.locator('.file').filter({ hasText: 'Lecture slides' });
  await lecture.locator('.preview-file').click();
  const viewer = popup.frameLocator('#previewFrame');
  if (supportsMenus) {
    assert.equal(await viewer.locator('html').evaluate(el => getComputedStyle(el).colorScheme), 'dark');
  }
  await waitForText(viewer.locator('#file-title'), 'Lecture slides');
  await checkRenderedPage(viewer, 1);
  assert.ok(await viewer.locator('body').evaluate(body => {
    body.querySelector('#file-context').textContent = 'Very long bilingual course name '.repeat(8);
    return body.scrollWidth <= body.clientWidth && body.querySelector('#viewport').scrollWidth <= body.clientWidth;
  }), 'the full toolbar and fitted PDF should stay within the viewer');
  if (pdfDefault) {
    await viewer.locator('#page-number').fill('2');
    await viewer.locator('#page-number').press('Enter');
    await checkRenderedPage(viewer, 2);
    await popup.keyboard.press('ArrowLeft');
    await checkRenderedPage(viewer, 1);
    await popup.keyboard.press('ArrowRight');
    await checkRenderedPage(viewer, 2);
    const level = viewer.locator('#zoom-level');
    const hasLevel = major > 1 || minor >= 14;
    const fitted = hasLevel && parseInt(await level.innerText(), 10);
    await popup.keyboard.press('=');
    await viewer.locator('#fit-width[aria-pressed="false"]').waitFor();
    if (hasLevel) {
      assert.ok(fitted > 0);
      await viewer.locator('#page-slot:not([aria-busy=true]) canvas').waitFor();
      assert.ok(parseInt(await level.innerText(), 10) > fitted);
      assert.equal(await viewer.locator('#fit-width').getAttribute('aria-label'), 'Fit width');
    }
    await popup.keyboard.press('-');
    await popup.keyboard.press('0');
    await viewer.locator('#fit-width[aria-pressed="true"]').waitFor();
    if (hasLevel) await waitForText(level, fitted + '%');
    await popup.keyboard.press('ArrowLeft');
    await checkRenderedPage(viewer, 1);
    if (readerKeys) await checkReaderKeys(popup, viewer);
    await viewer.locator('#select-file').uncheck();
    await popup.waitForFunction(() => !document.querySelector('.file input').checked, null, { polling: 100 });
  }
  await viewer.locator('#next-page').click();
  await checkRenderedPage(viewer, 2);
  await viewer.locator('#prev-page').click();
  await checkRenderedPage(viewer, 1);
  await viewer.locator('#next-file').click();
  await waitForText(viewer.locator('#file-title'), 'Practice sheet');
  await checkRenderedPage(viewer, 1);
  await viewer.locator('#prev-file').click();
  await waitForText(viewer.locator('#file-title'), 'Lecture slides');
  await checkRenderedPage(viewer, 1);
  if (pdfDefault) assert.equal(await viewer.locator('#select-file').isChecked(), false);
  if (major > 1 || minor > 15 || (minor === 15 && patch >= 1)) {
    assert.ok(await popup.evaluate(async () => {
      const key = 'preview:' + windowId;
      return !(await chrome.storage.session.get(key))[key];
    }), 'embedded previews stay out of shared storage even before close');
  }
  await viewer.locator('#close-preview').click();
  await popup.locator('#previewFrame').waitFor({ state: 'hidden' });
  console.log('PASS embedded PDF render, page and file navigation, and dismissal');
}

async function openCourseFiles(popup) {
  if (!hasCourseViews) return;
  await popup.locator('#viewAssignments[aria-pressed=true]').waitFor();
  await popup.getByText('No assignments on this page', { exact: true }).waitFor();
  const height = await popup.locator('body').evaluate(el => el.offsetHeight);
  assert.ok(await popup.locator('#courseFilters').isHidden());
  assert.equal(await popup.locator('#assignmentTotal').innerText(), '0');
  assert.equal(await popup.locator('#viewAssignments').getAttribute('data-priority'), '');
  assert.ok(await popup.locator('#download').isHidden());
  await popup.locator('#viewFiles').click();
  await popup.locator('#type').waitFor();
  assert.equal(await popup.locator('body').evaluate(el => el.offsetHeight), height);
}

async function checkDashboard(popup) {
  await openCourseFiles(popup);
  await waitForText(popup.locator('#course-code'), /^My courses$/);
  await waitForText(popup.locator('#section'), /^2 on this page$/);
  const summary = popup.locator('#summary');
  const group = popup.getByRole('button', { name: /^Offline fixtures\b/ });
  if (pdfDefault) {
    const type = popup.locator('#type');
    assert.equal(await type.inputValue(), 'PDF');
    await type.selectOption('all');
    await waitForText(group.locator('.formats'), /3 PDF · 1 DOCX/);
    if (major > 1 || minor >= 14) {
      assert.equal(await group.locator('.formats').getAttribute('title'), '3 PDF · 1 DOCX');
      assert.deepEqual(await group.locator('.format-chip').allTextContents(), ['3 PDF', '1 DOCX']);
      assert.equal(await popup.locator('.course-code-chip').first().innerText(), 'ZZTEST1202');
    }
    await type.selectOption('PDF');
  }
  else if (semester) await popup.locator('#type').selectOption('PDF');

  await waitForText(summary, /^4 of 4 selected$/);
  assert.equal(await group.getAttribute('aria-expanded'), 'false');
  if (splitPreview) {
    await popup.locator('#destination').click();
    assert.ok(await popup.locator('#sampleFolder').isHidden());
    assert.ok(await popup.locator('#folder-input').isHidden());
    assert.match(await popup.locator('#sampleTarget').innerText(), /^My courses\.zip \/ .+ \/ LECTURE NOTES$/);
    await popup.locator('#discard').click();
  }
  await popup.getByRole('checkbox', { name: 'Select all visible files' }).uncheck();
  if (splitPreview) {
    await popup.locator('#destination').click();
    assert.ok(await popup.locator('#sampleEmpty').isVisible());
    assert.ok(await popup.locator('#sampleName').isHidden());
    await popup.locator('#discard').click();
  }
  await waitForText(summary, /^0 of 4 selected$/);
  assert.equal(await popup.locator('#download').isDisabled(), true);
  await popup.getByRole('checkbox', { name: 'Select files in ' + savedFolder }).check();
  await waitForText(summary, /^3 of 4 selected$/);
  await waitForText(popup.locator('#folder-name'), courseZips ? /^Offline fixtures \/ LECTURE NOTES\.zip$/ :
    typedFolders ? /^Offline fixtures\.zip$/ : /^1 course folder$/);
  await popup.locator('#destination').click();
  await checkPath(popup.locator('#settings'),
    courseZips ? /^Downloads \/ Offline fixtures \/ LECTURE NOTES\.zip$/ :
    typedFolders ? /^Offline fixtures\.zip \/ Slides$/ : flat ? /^Offline fixtures$/ : semester ? /^Offline fixtures \/ Week or chapter$/ :
      supportsPreview ? /^Downloads \/ Offline fixtures \/ Week or chapter$/ : /^Downloads \/ Offline fixtures$/);
  await popup.locator('#settings').getByRole('button', { name: 'Cancel', exact: true }).click();
  await group.click();
  if (readerKeys) {
    await popup.locator('#refresh').click();
    await popup.locator('#refresh:enabled').waitFor();
    assert.equal(await group.getAttribute('aria-expanded'), 'true', 'rescan keeps expanded folders');
  }
  console.log('PASS dashboard course scan, saved folder, and selection scoped to one course');
}

async function checkLayout(popup) {
  await popup.setViewportSize({ width: 360, height: 320 });
  await popup.emulateMedia({ colorScheme: 'light' });
  const colors = () => popup.locator('html').evaluate(root => {
    const { backgroundColor, color } = getComputedStyle(root);
    return [backgroundColor, color];
  });
  const light = await colors();
  await popup.emulateMedia({ colorScheme: 'dark' });
  const dark = await colors();
  if (supportsMenus) {
    assert.deepEqual(light, dark, 'extension colors should stay dark under either OS preference');
    assert.equal(await popup.locator('html').evaluate(el => getComputedStyle(el).colorScheme), 'dark');
  } else {
    assert.notEqual(light[0], dark[0]);
    assert.notEqual(light[1], dark[1]);
  }

  const controls = ['#refresh', '#search', '#type', '#select-all', '#destination', '#download'];
  for (const selector of controls) {
    const bounds = await popup.locator(selector).boundingBox();
    assert.ok(bounds && bounds.x >= -1 && bounds.y >= -1 &&
      bounds.x + bounds.width <= 361 && bounds.y + bounds.height <= 321,
      selector + ' should fit within the narrow popup: ' + JSON.stringify(bounds));
  }

  const list = popup.locator('#list');
  assert.equal(await list.evaluate(el => el.clientHeight > 0 && el.scrollHeight > el.clientHeight), true);
  await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
  assert.ok(await list.evaluate(el => el.scrollTop) > 0);
  await popup.locator('#search').focus();
  await popup.keyboard.press('Tab');
  assert.equal(await popup.locator('#type').evaluate(el => el.matches(':focus-visible')), true);
  console.log('PASS 360 × 320 popup layout, list scrolling, keyboard focus and system color preferences');
}

async function checkStagingLock(worker) {
  // Exercise a real Chrome file lock in this temporary extension profile.
  const removed = await worker.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const file = await root.getFileHandle(archiveFile, { create: true });
    const writer = await file.createWritable();
    const unlock = new Promise((resolve, reject) => {
      setTimeout(() => writer.abort().then(resolve, reject), 120);
    });
    await Promise.all([removeArchiveFile(), unlock]);
    try {
      await root.getFileHandle(archiveFile);
      return false;
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
      return true;
    }
  });
  assert.ok(removed, 'staging ZIP should be removed after the writer unlocks');
  console.log('PASS temporary ZIP cleanup after a real Chrome file lock');
}

async function checkArchive(cdp, worker, openPopup, dashboard, pdf, tab) {
  // Save only fictional fixtures in a fresh directory for this browser run.
  const fs = require('node:fs');
  const directory = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'course-zip-'));
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  await dashboard.setViewportSize({ width: 464, height: 576 });
  await dashboard.locator('#destination').click();
  await dashboard.locator('#renameMode').selectOption('original');
  await dashboard.locator('#apply').click();
  await dashboard.locator('#select-all').check();
  await pauseArchive(worker);
  await dashboard.locator('#download').click();
  await dashboard.waitForFunction(() => job?.archiveKey, null, { polling: 100 });
  assert.equal(await dashboard.evaluate(() => job.archiveName), 'My courses.zip');
  await dashboard.close();
  const addresses = ['lab.pdf', 'practice.pdf', 'lecture.pdf', 'handbook.pdf'].map(name => origin + resource(name));
  const job = await serveArchive(cdp, worker, addresses, pdf);
  assert.equal(job.completed, 4);
  if (checksCleanup) {
    assert.equal(await worker.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      return root.getFileHandle(archiveFile).then(() => 'present', error => error.name);
    }), 'NotFoundError', 'no staging file should remain after a successful ZIP');
  }
  // CDP's download override can substitute the blob UUID for the requested name.
  const files = fs.readdirSync(directory);
  assert.equal(files.length, 1);
  assert.match(files[0], /^(My courses|[a-f0-9-]{36})\.zip$/i);
  const file = path.join(directory, files[0]);
  const entries = require('node:child_process').execFileSync('python', ['-c',
    'import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps(sorted(z.namelist())))', file]);
  const slides = courseZips ? 'LECTURE NOTES/' : typedFolders ? 'Slides/' : '';
  assert.deepEqual(JSON.parse(entries), ['Offline fixtures/' + slides + 'lab.pdf', 'Offline fixtures/' + slides + 'lecture.pdf',
    'Offline fixtures/' + slides + 'practice.pdf', 'ZZTEST1202 - Fixture Lab/' + slides + 'handbook.pdf']);
  const reopened = await openPopup('/my/courses.php');
  await reopened.locator('#refresh:enabled').waitFor();
  await openCourseFiles(reopened);
  await waitForText(reopened.locator('#status'), /^4 saved in ZIP$/);
  if (pdfDefault) {
    await waitForText(reopened.locator('#summary'), /^0 of 4 selected$/);
    await reopened.locator('#type').selectOption('all');
  }
  await waitForText(reopened.locator('#summary'), /^1 of 5 selected$/);
  await reopened.locator('#clear').click();
  await reopened.bringToFront();
  // Simulate removing the ZIP in Explorer, outside the browser.
  fs.unlinkSync(file);
  fs.rmdirSync(directory);
  await reopened.waitForFunction(() => document.querySelector('#summary').textContent === '4 of 5 selected',
    null, { polling: 150, timeout: 26000 });
  assert.ok(await reopened.locator('#progress-wrap').isHidden());
  if (readerKeys) await reopened.waitForFunction(async () => !(await chrome.storage.session.get('downloadJob')).downloadJob);
  assert.ok(await reopened.locator('#reveal').isHidden());
  assert.doesNotMatch(await reopened.locator('#list').innerText(), /saved/i);
  await reopened.locator('#historyButton').click();
  await reopened.locator('#historyList .unavailable').first().waitFor();
  await reopened.setViewportSize({ width: 360, height: 320 });
  const dialog = reopened.locator('#historyDialog');
  assert.ok(await dialog.evaluate(el => el.scrollHeight <= el.clientHeight + 1),
    'only the history results should scroll in a small window');
  await reopened.locator('#historyClear').click();
  assert.ok(await reopened.locator('#historyDelete').isVisible());
  assert.ok(await reopened.locator('#historyList').isHidden());
  await reopened.locator('#historyKeep').click();
  assert.ok(await reopened.locator('#historyList').isVisible());
  await reopened.setViewportSize({ width: 464, height: 576 });
  assert.equal(await reopened.locator('#historyList .unavailable').count(), 4);
  if (pdfDefault) {
    await reopened.locator('#historySearch').fill('handbook');
    await waitForText(reopened.locator('#historyCount'), /^1 result$/);
    assert.equal(await reopened.locator('#historyList li').count(), 1);
    await reopened.locator('#historyFilters [data-filter=failed]').click();
    await waitForText(reopened.locator('#historyCount'), /^0 results$/);
    await reopened.mouse.click(3, 3);
    await reopened.locator('#historyDialog').waitFor({ state: 'hidden' });
    await reopened.locator('#destination').click();
    await reopened.locator('#settingsClose').click();
    await reopened.locator('#settings').waitFor({ state: 'hidden' });
  }
  await tab.bringToFront(); // Rescan the course tab, not the popup used for visibility checks.
  await reopened.reload();
  await openCourseFiles(reopened);
  await reopened.locator('#refresh:enabled').waitFor();
  await waitForText(reopened.locator('#summary'), pdfDefault ? /^4 of 4 selected$/ : /^5 of 5 selected$/);
  await reopened.locator('#progress-wrap').waitFor({ state: 'hidden' });
  await reopened.close();
  console.log('PASS popup closed, flat multi-course ZIP, external deletion, automatic reselection and stale session on reopen');
}

async function run() {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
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
    const tab = context.pages()[0];
    let pdf;
    if (supportsPreview) {
      await tab.setContent('<h1>Fictional lecture</h1><h2 style="break-before: page">Second fixture page</h2>');
      pdf = await tab.pdf({ format: 'A6' });
    }

    const pdfRequests = [];
    // Match every HTTP(S) request so an unknown path or origin never hits a real site.
    await context.route(/^https?:\/\//, async route => {
      const url = new URL(route.request().url());
      const target = url.pathname + url.search;
      if (url.origin === origin && html.has(target)) {
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html.get(target) });
      }
      if (url.origin === origin && target === '/favicon.ico') return route.fulfill({ status: 204 });
      if (url.origin === origin && pdf && files.some(([, , name]) => name.endsWith('.pdf') && resource(name) === target)) {
        pdfRequests.push(target);
        return route.fulfill({ contentType: 'application/pdf', body: pdf });
      }
      return route.abort();
    });

    const cdp = await context.browser().newBrowserCDPSession();
    const { id } = await cdp.send('Extensions.loadUnpacked', { path: extension });
    const extensionUrl = 'chrome-extension://' + id + '/';
    const worker = context.serviceWorkers().find(item => item.url().startsWith(extensionUrl)) ||
      await context.waitForEvent('serviceworker', item => item.url().startsWith(extensionUrl));

    async function openPopup(target) {
      await tab.goto(origin + target);
      await tab.bringToFront();
      const opened = context.waitForEvent('page', page => page.url().startsWith(extensionUrl));
      await worker.evaluate(() => chrome.tabs.create({
        url: chrome.runtime.getURL('popup/popup.html'),
        active: false
      }));
      return opened;
    }

    console.log('Testing extension ' + version + ' at ' + extension);
    const popup = await openPopup(firstCourse);
    await checkMenus(popup);
    await checkFilters(popup);
    await checkFolders(popup);
    if (supportsPreview) {
      await checkPreview(popup);
      // Older releases probed the PDF in the worker and fetched it again
      // in the viewer. One request per open, including intentional revisits.
      const singlePass = readFileSync(path.join(extension, 'viewer/viewer.html'), 'utf8').includes('background/resources.js');
      const expected = ['lecture.pdf', 'practice.pdf', 'lecture.pdf'].map(resource);
      if (readerKeys) expected.push(resource('practice.pdf'), resource('lecture.pdf'));
      if (singlePass) assert.deepEqual(pdfRequests, expected);
      else assert.ok(expected.every(file => pdfRequests.includes(file)));
      console.log('PASS preview request counts', pdfRequests.length, 'for', expected.length, 'PDF opens');
    } else {
      console.log('SKIP history, rename, and PDF preview on versions before 1.4');
    }
    await popup.close();

    const dashboard = await openPopup('/my/courses.php');
    await checkDashboard(dashboard);
    await checkLayout(dashboard);
    if (checksCleanup) await checkStagingLock(worker);
    if (flat) await checkArchive(cdp, worker, openPopup, dashboard, pdf, tab);
    if (supportsMenus) {
      if (!flat) await dashboard.close();
      await checkLongMenu(await openPopup(manyTypes));
    }
    assert.deepEqual(errors, [], 'the browser should have no unhandled page errors');
  } finally {
    await context.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
