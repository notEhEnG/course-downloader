'use strict';

const $ = selector => document.querySelector(selector);
const list = $('#list');
const search = $('#search');
const type = $('#type');
const folder = $('#folder');
const folderInput = $('#folder-input');
const settings = $('#settings');
folderInput.maxLength = CourseFolder.limit;
const selected = new Set();
const collapsed = new Set();
let course = null;
let visible = [];
let rows = [];
let groups = [];
let job = null;
let error = '';
let pending = false;
let overviewUrl = '';
let site = null;
let historyDays = 0;
let savedIds = new Set();
let matchRequest = 0;
let windowId;
const previewDialog = $('#previewDialog');
const previewFrame = $('#previewFrame');
const renameMode = $('#renameMode');
const skipSaved = $('#skipSaved');
const showPicker = PortalPicker.mount($('#site-picker'), scan);
$('#reload-extension').onclick = () => chrome.runtime.reload();

function running() { return job?.status === 'running'; }
function thisCourse() { return job && course && job.courseKey === course.courseKey; }
function chosen() { return visible.filter(item => selected.has(item.id)); }

async function matchSaved() {
  const ticket = ++matchRequest;
  if (!course) return;
  const items = course.items.map(({ id, url }) => ({ id, url }));
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'MATCH_HISTORY', items });
    if (ticket !== matchRequest || !course) return;
    if (!Array.isArray(reply?.ids)) throw new Error();
    historyDays = reply.days;
    savedIds = new Set(reply.ids);
    if (settings.open) updateSkipHint();
    update();
  } catch {
    if (ticket !== matchRequest) return;
    savedIds.clear();
    historyDays = 0;
    update();
  }
}

async function preview(item) {
  const pdfs = visible.filter(file => file.isPdf);
  const index = pdfs.indexOf(item);
  if (index < 0 || previewDialog.open) return;
  const items = pdfs.map(({ url, title, section, courseName }) => {
    const info = CourseFolder.parse(courseName || course.courseName, course.origin === MoodleSites.primary);
    return { url, title, section, courseName: info.code || info.name, isPdf: true, fileType: 'PDF' };
  });
  try {
    await chrome.storage.session.set({ ['preview:' + windowId]: { items, index, windowId, surface: 'embedded' } });
    previewFrame.src = '../viewer/viewer.html?embedded=1';
    previewDialog.showModal();
    previewFrame.focus();
  } catch {
    error = 'Preview unavailable. Try a narrower search or reopen the extension.';
    update();
  }
}
previewDialog.onclose = () => {
  previewFrame.removeAttribute('src');
  chrome.storage.session.remove('preview:' + windowId);
};
window.addEventListener('message', event => {
  if (event.origin === location.origin && event.source === previewFrame.contentWindow &&
      event.data?.type === 'CLOSE_PREVIEW') previewDialog.close();
});

function remember() {
  // Store only the latest course's selection, for this browser session.
  chrome.storage.session.set({ picks: { courseKey: course.courseKey, ids: [...selected] } });
}

function changeSelection(items, checked) {
  for (const item of items) {
    if (checked) selected.add(item.id);
    else selected.delete(item.id);
  }
  remember();
  update();
}

function setExpanded(group, expanded) {
  if (expanded) collapsed.delete(group.section);
  else collapsed.add(group.section);
  group.button.setAttribute('aria-expanded', String(expanded));
  group.children.hidden = !expanded;
}

function makeGroup(section, items) {
  const el = $('#group').content.firstElementChild.cloneNode(true);
  const input = el.querySelector('input');
  const button = el.querySelector('button');
  const children = el.querySelector('.children');
  const count = el.querySelector('.count');
  const group = { section, items, input, button, children, count };
  groups.push(group);
  el.querySelector('.name').textContent = section;
  children.id = 'chapter-' + groups.length;
  button.setAttribute('aria-controls', children.id);
  input.setAttribute('aria-label', 'Select files in ' + section);
  input.onchange = () => changeSelection(items, input.checked);
  button.onclick = () => {
    setExpanded(group, children.hidden);
    update();
  };
  setExpanded(group, !collapsed.has(section) || !!search.value.trim());
  for (const item of items) children.append(makeFile(item));
  return el;
}

function makeFile(item) {
  const el = $('#file').content.firstElementChild.cloneNode(true);
  const input = el.querySelector('input');
  const badge = el.querySelector('.badge');
  const link = el.querySelector('a');
  el.querySelector('.chapter').textContent = item.section;
  el.querySelector('.chapter').hidden = item.section === item.title;
  el.querySelector('.name').textContent = item.title;
  input.setAttribute('aria-label', 'Select ' + item.title + ' in ' + item.section);
  input.onchange = () => changeSelection([item], input.checked);
  badge.textContent = item.fileType;
  badge.classList.toggle('pdf', item.isPdf);
  link.href = item.url;
  link.title = 'Open ' + item.title + ' in a new tab';
  link.setAttribute('aria-label', link.title);
  if (item.isPdf) {
    const button = el.querySelector('.preview-file');
    link.hidden = true;
    button.hidden = false;
    button.title = 'Preview ' + item.title;
    button.setAttribute('aria-label', button.title);
    button.onclick = () => preview(item);
  }
  rows.push({ item, input, result: el.querySelector('.result') });
  return el;
}

// Only rebuild on filter/scan changes. Progress and selections keep focus and scroll.
function renderList() {
  const query = search.value.trim().toLowerCase();
  visible = course.items.filter(item =>
    (type.value === 'all' || type.value === item.fileType) &&
    [item.title, item.filename, item.section, item.fileType, item.courseFolder || '', item.courseName || '']
      .some(s => s.toLowerCase().includes(query))
  );
  const sections = new Map();
  for (const item of visible) {
    const group = item.courseFolder || item.section;
    if (!sections.has(group)) sections.set(group, []);
    sections.get(group).push(item);
  }
  rows = [];
  groups = [];
  const fragment = document.createDocumentFragment();
  for (const [section, items] of sections) {
    fragment.append(!course.courses && items.length === 1 ? makeFile(items[0]) : makeGroup(section, items));
  }
  list.classList.toggle('overview', !!course.courses);
  if (course.courses && !query) {
    for (const entry of course.courses) {
      if (sections.has(entry.folderName)) continue;
      const note = document.createElement('p');
      note.className = 'skipped';
      const reason = entry.unavailable ? 'Unavailable' : entry.items.length ? 'No matching files' : 'No files found';
      note.textContent = entry.folderName + ' · ' + reason;
      fragment.append(note);
    }
  }
  list.replaceChildren(fragment);
  list.scrollTop = 0;
  list.hidden = !visible.length;
  $('#no-results').hidden = !!visible.length;
  update();
}

function statusLabel(entry) {
  switch (entry?.status) {
    case 'queued': return 'Queued';
    case 'resolving': return 'Checking link…';
    case 'downloading': return 'Downloading…';
    case 'skipped': return 'Skipped · already saved';
    case 'done': return 'Saved · ' + entry.resolvedFilename;
    case 'error': return entry.error || 'Download failed';
    case 'cancelled': return 'Cancelled';
    default: return '';
  }
}

function update() {
  const busy = running() || pending || scanning;
  $('#reload-extension').disabled = busy;
  const selection = chosen();
  const count = selection.length;
  const activeBatch = running() && thisCourse();
  const folders = new Set((activeBatch ? job.items : selection).map(i => i.courseFolder));
  const filtering = !!search.value.trim() || (type.value !== 'all' && type.value !== 'PDF');
  $('#summary').textContent = count + ' of ' + visible.length + ' selected';
  const master = $('#select-all');
  master.disabled = busy || !visible.length;
  master.checked = !!count && count === visible.length;
  master.indeterminate = count > 0 && count < visible.length;
  $('#clear').disabled = busy || !visible.length;
  $('#clear').textContent = count ? 'Clear' : 'Select all';
  $('#expand').hidden = !groups.length;
  $('#expand').textContent = groups.some(g => !g.children.hidden) ? 'Collapse all' : 'Expand all';
  $('#destination').disabled = busy;
  $('#refresh').disabled = busy || scanning;
  $('#refresh').classList.toggle('scanning', scanning);
  if (course) {
    const target = activeBatch ? job : course;
    $('#save-mode').textContent = target.organizeByFolder ? 'Save by week or chapter' : 'Save to Downloads';
    $('#folder-name').textContent = course.courses ? folders.size + ' course folder' + (folders.size === 1 ? '' : 's') : target.folderName;
    $('#destination').title = course.courses ? 'Review course folders and grouping' :
      'Downloads / ' + target.folderName + (target.organizeByFolder ? ' / Week or chapter' : '');
  }
  const entries = new Map(thisCourse() ? job.items.map(entry => [entry.id, entry]) : []);
  for (const { item, input, result } of rows) {
    input.checked = selected.has(item.id);
    input.disabled = busy;
    const entry = entries.get(item.id);
    result.textContent = statusLabel(entry) || (savedIds.has(item.id) ? 'Previously saved' : '');
    result.hidden = !result.textContent;
    result.dataset.state = entry?.status || (savedIds.has(item.id) ? 'saved' : '');
  }
  for (const group of groups) {
    const total = group.items.length;
    const checked = group.items.filter(item => selected.has(item.id)).length;
    group.input.disabled = busy;
    group.input.checked = checked === total;
    group.input.indeterminate = checked > 0 && checked < total;
    group.count.textContent = checked + ' / ' + total;
  }
  $('footer').hidden = !course && !running() && !error;
  $('#options').hidden = !course;
  $('#download').hidden = !course || running();
  $('#download').disabled = busy || !count;
  const noun = filtering ? (count === 1 ? 'match' : 'matches') : (count === 1 ? 'file' : 'files');
  const scope = course?.courses ? ' from ' + folders.size + (folders.size === 1 ? ' course' : ' courses') : '';
  const skip = historyDays && course?.skipSaved ? selection.filter(i => savedIds.has(i.id)).length : 0;
  $('#download span').textContent = skip ?
    (count === skip ? 'Recheck saved files' : 'Download ' + (count - skip) + ' new · skip ' + skip + ' saved') :
    count ? 'Download ' + count + ' ' + noun + scope : 'Select files to download';
  updateProgress();
}

function updateProgress() {
  const show = running() || thisCourse();
  $('#progress-wrap').hidden = !show && !error;
  $('#cancel').hidden = !running();
  $('#cancel').disabled = pending;
  $('#dismiss').hidden = running() && !error;
  $('#retry').hidden = !!error || !thisCourse() || running() || !job.failed;
  $('#reveal').hidden = !!error || !thisCourse() || !!course.courses || running() || !!job.failed ||
    !job.items.some(item => item.status === 'done' && item.downloadId != null);
  $('#retry').disabled = pending;
  $('#status').classList.toggle('error', !!error || !!(show && job.failed));
  $('#progress').hidden = !running() || !!error;
  $('#percent').hidden = true;
  if (error) {
    $('#status').textContent = error;
    return;
  }
  if (!show) return;
  const done = job.completed + job.failed + (job.skipped || 0);
  const active = job.items.find(i => i.status === 'downloading');
  const known = active?.totalBytes > 0;
  const fraction = known ? Math.min(1, (active.bytesReceived || 0) / active.totalBytes) : 0;
  const percent = Math.min(99, Math.floor(100 * (done + fraction) / job.total));
  $('#progress').max = 100;
  if (done || known) $('#progress').value = percent;
  else $('#progress').removeAttribute('value');
  $('#percent').hidden = !running() || (!done && !known);
  $('#percent').textContent = percent + '%';
  const other = thisCourse() ? '' : ' · another course';
  const prefix = job.status === 'cancelled' ? 'Cancelled · ' : '';
  $('#status').textContent = running() ?
    'Downloading ' + Math.min(done + 1, job.total) + ' of ' + job.total + other :
    prefix + job.completed + ' saved' + (job.skipped ? ' · ' + job.skipped + ' skipped' : '') +
      (job.failed ? ' · ' + job.failed + ' failed' : '');
}

async function command(message) {
  pending = true;
  error = '';
  update();
  try {
    const reply = await chrome.runtime.sendMessage(message);
    if (!reply?.ok) throw new Error(reply?.error || 'Could not contact the download worker.');
    job = reply.job || null;
  } catch (err) {
    error = err.message;
  } finally {
    pending = false;
    update();
  }
}

function showEmpty(title, detail) {
  course = null;
  visible = [];
  rows = [];
  groups = [];
  $('main').hidden = true;
  $('#empty').hidden = false;
  $('#empty-title').textContent = title;
  $('#empty-detail').textContent = detail;
  $('#reload-extension').hidden = !MoodleSites.needsReload;
  $('#site-picker').hidden = !!title;
  $('#empty-title').hidden = $('#empty-detail').hidden = !title;
  $('#open-utm').hidden = !overviewUrl;
  $('#open-utm').textContent = 'Open My courses';
  $('#course-code').textContent = site?.hostname || 'Moodle preview';
  $('#section').textContent = '';
  $('#course-name').textContent = 'Course Downloader';
  $('#course-name').title = '';
  update();
}

function setupTypes(includeOtherFiles) {
  const counts = new Map();
  for (const item of course.items) counts.set(item.fileType, (counts.get(item.fileType) || 0) + 1);
  const current = type.value;
  const showCounts = CSS.supports('appearance', 'base-select') && CSS.supports('selector(select::picker(select))');
  function choice(label, key, n) {
    const text = label + ' (' + n + ')';
    const option = new Option(text, key);
    // Keep a compact "PDFs (8)" label when closed and a separate count when open.
    if (showCounts) {
      option.setAttribute('aria-label', text);
      option.textContent = label;
      const suffix = document.createElement('span');
      suffix.textContent = ' (' + n + ')';
      option.append(suffix);
      option.dataset.count = n;
    }
    return option;
  }
  type.replaceChildren(choice('All files', 'all', course.items.length));
  const rank = key => key === 'PDF' ? 0 : key === 'FILE' ? 2 : 1;
  for (const [key, n] of [...counts].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))) {
    const label = key === 'PDF' ? 'PDFs' : key === 'FILE' ? 'Other' : key;
    type.add(choice(label, key, n));
  }
  type.value = counts.has(current) ? current : !includeOtherFiles && counts.has('PDF') ? 'PDF' : 'all';
}

async function prepareOverview(payload) {
  const prefs = await chrome.storage.local.get(payload.courses.map(c => 'folder:' + c.courseKey));
  const used = new Set();
  for (const entry of payload.courses) {
    const info = CourseFolder.parse(entry.courseName, site.origin === MoodleSites.primary);
    const base = prefs['folder:' + entry.courseKey]?.name || info.folder;
    let name = base;
    let suffix = 2;
    while (used.has(name.toLowerCase())) {
      name = CourseFolder.segment(base, 'Course', CourseFolder.limit - 12) + ' (' + suffix++ + ')';
    }
    used.add(name.toLowerCase());
    entry.folderName = name;
    for (const item of entry.items) {
      payload.items.push({ ...item, courseFolder: name, courseName: entry.courseName,
        id: entry.courseKey + '|' + item.id });
    }
  }
}

let scanning = false;
async function scan() {
  scanning = true;
  overviewUrl = '';
  site = null;
  update();
  try {
    if (MoodleSites.needsReload) {
      showEmpty('Reload to finish the update', 'Your browser is using an older extension configuration. Click Reload extension, then reopen the downloader on your course page.');
      return;
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    windowId = tab?.windowId;
    const url = MoodleSites.detect(tab?.url);
    if (!url) {
      await showPicker();
      showEmpty('', '');
      $('#portal').focus({ preventScroll: true });
      return;
    }
    if (!await MoodleSites.granted(url.origin)) {
      if (!MoodleSites.optional.includes(url.origin)) {
        site = url;
        showEmpty('Check site access', 'Allow access to ' + url.hostname + ' in the browser’s extension settings, then rescan.');
        return;
      }
      await showPicker(url.origin);
      showEmpty('', '');
      return;
    }
    site = url;
    if (/\/(?:my\/(?:courses\.php|index\.php)?|index\.php)?$/.test(url.pathname)) {
      $('#course-name').textContent = 'Checking courses for files…';
    }
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, func: scanMoodlePageInTab, args: [site.origin]
    });
    const payload = injection?.result;
    if (!payload) {
      showEmpty('Page changed', 'Open the downloader again on the course page you want to scan.');
      return;
    }
    if (payload?.login) {
      showEmpty('Sign in on the portal', 'After signing in, open a course or My courses and rescan. This extension never asks for your password or student ID.');
      return;
    }
    if (payload?.landing || payload?.unsupported) {
      overviewUrl = payload.overviewUrl || '';
      showEmpty('Open a Moodle course', 'Use My courses or open an individual course. Public recommendations and sign-in pages are skipped.');
      return;
    }
    if (payload?.courses) {
      overviewUrl = payload.overviewUrl;
      await prepareOverview(payload);
      if (!payload.items.length) {
        const failed = payload.courses.filter(c => c.unavailable).length;
        showEmpty(failed ? 'Could not read all courses' : 'No files found on this page',
          failed ? failed + ' unavailable. Check your login and rescan.' :
            'Open My courses, wait for your course cards to load, then rescan. Only courses on the current page are checked.');
        return;
      }
    }
    if (!payload?.items.length) {
      showEmpty('No course files found', 'Check that you’re signed in. If this course loads one chapter at a time, open it and rescan.');
      return;
    }
    const { picks } = await chrome.storage.session.get('picks');
    const preferenceKey = 'folder:' + payload.courseKey;
    const filterKey = site.origin === MoodleSites.primary ? 'includeOtherFiles' : 'includeOtherFiles:' + site.origin;
    const prefs = await chrome.storage.local.get({ organizeByFolder: true, renameMode: 'original',
      skipSaved: false, [filterKey]: false, [preferenceKey]: {} });
    if (course?.courseKey !== payload.courseKey) {
      collapsed.clear();
      search.value = '';
      type.replaceChildren();
    }
    const info = CourseFolder.parse(payload.courseName, site.origin === MoodleSites.primary);
    const custom = prefs[preferenceKey];
    course = { ...payload, origin: site.origin, filterKey, preferenceKey, defaultName: info.folder,
      renameMode: prefs.renameMode, skipSaved: prefs.skipSaved,
      folderName: custom.name || info.folder, organizeByFolder: custom.group ?? prefs.organizeByFolder };
    if (course.courses) {
      for (const entry of course.courses) collapsed.add(entry.folderName);
    }
    const saved = picks?.courseKey === course.courseKey ? new Set(picks.ids) : null;
    selected.clear();
    for (const item of course.items) {
      if (saved ? saved.has(item.id) : item.isPdf) selected.add(item.id);
    }
    setupTypes(prefs[filterKey]);
    $('#course-code').textContent = info.code || site.hostname;
    $('#section').textContent = info.section ? 'Section ' + info.section : '';
    $('#course-name').textContent = info.name;
    $('#course-name').title = course.courseName;
    search.placeholder = course.items.some(i => /^week\b/i.test(i.section)) ? 'Search files or weeks' : 'Search files or chapters';
    if (course.courses) {
      const total = course.courses.length;
      const unavailable = course.courses.filter(c => c.unavailable).length;
      $('#course-code').textContent = 'My courses';
      $('#section').textContent = total + ' on this page';
      $('#course-name').textContent = course.items.length + (course.items.length === 1 ? ' file found' : ' files found') +
        (unavailable ? ' · ' + unavailable + ' unavailable' : '');
      search.placeholder = 'Search courses or files';
    }
    $('#empty').hidden = true;
    $('main').hidden = false;
    savedIds.clear();
    renderList();
    await matchSaved();
  } catch (err) {
    showEmpty('Could not scan this page', 'Check site access and reload the course before rescanning.');
  } finally {
    scanning = false;
    update();
  }
}

search.oninput = renderList;
type.onchange = () => {
  chrome.storage.local.set({ [course.filterKey]: type.value !== 'PDF' });
  renderList();
};
$('#reset').onclick = () => {
  search.value = '';
  type.value = 'all';
  renderList();
  search.focus();
};
$('#select-all').onchange = event => changeSelection(visible, event.target.checked);
$('#clear').onclick = () => changeSelection(visible, !chosen().length);
$('#expand').onclick = () => {
  const expand = groups.every(g => g.children.hidden);
  for (const group of groups) setExpanded(group, expand);
  update();
};
function previewPath() {
  const sample = chosen()[0] || visible[0] || course.items[0];
  const ext = sample.fileType === 'FILE' ? '' : '.' + sample.fileType.toLowerCase();
  const original = sample.filename || sample.title + ext;
  $('#sampleName').textContent = renameMode.value === 'original' && !sample.filename ?
    'Original file name from Moodle' : CourseFolder.rename(
      { ...sample, courseName: sample.courseName || course.courseName }, original, renameMode.value);
  if (course.courses) {
    const folders = [...new Set(chosen().map(item => item.courseFolder))];
    $('#path').textContent = folders.length ? folders.map(name => 'Downloads / ' + name +
      (folder.checked ? ' / Week or chapter' : '')).join('\n') : 'No files selected';
    return;
  }
  const name = CourseFolder.segment(folderInput.value, '');
  folderInput.setCustomValidity(name ? '' : 'Enter a folder name.');
  const path = CourseFolder.path({ folderName: name || course.defaultName, organizeByFolder: folder.checked },
    { section: sample.section, resolvedFilename: '' });
  $('#path').textContent = 'Downloads / ' + path.slice(0, -1).split('/').join(' / ');
}

function updateSkipHint() {
  skipSaved.disabled = !historyDays;
  if (!historyDays) skipSaved.checked = false;
  $('#skipHint').textContent = historyDays ?
    'Checks this device’s history. Turn off to get a revised file at the same link.' :
    'Choose a time period in History to enable this option.';
}

$('#historyDialog').addEventListener('historychange', event => {
  historyDays = event.detail;
  if (!historyDays && course) course.skipSaved = false;
  matchSaved();
});
$('#destination').onclick = () => {
  $('.field-label').hidden = folderInput.hidden = folderInput.disabled = !!course.courses;
  folderInput.value = course.folderName;
  folder.checked = course.organizeByFolder;
  renameMode.value = course.renameMode;
  skipSaved.checked = course.skipSaved && !!historyDays;
  updateSkipHint();
  previewPath();
  settings.showModal();
  (course.courses ? folder : folderInput).focus();
};
$('#discard').onclick = () => settings.close();
$('#automatic').onclick = () => {
  folderInput.value = course.defaultName;
  previewPath();
};
folderInput.oninput = folder.onchange = renameMode.onchange = previewPath;
$('#folder-form').onsubmit = async event => {
  event.preventDefault();
  const name = CourseFolder.segment(folderInput.value, course.defaultName);
  const group = folder.checked;
  try {
    await chrome.storage.local.set({ renameMode: renameMode.value, skipSaved: skipSaved.checked, [course.preferenceKey]: {
      name: name === course.defaultName ? '' : name, group
    } });
    course.folderName = name;
    course.organizeByFolder = group;
    course.renameMode = renameMode.value;
    course.skipSaved = skipSaved.checked;
    settings.close();
    update();
  } catch {
    $('#path').textContent = 'Could not save the folder settings. Try again.';
  }
};
$('#reveal').onclick = async () => {
  const item = job.items.find(item => item.status === 'done' && item.downloadId != null);
  try {
    await chrome.downloads.show(item.downloadId);
  } catch {
    error = 'File unavailable. Check Chrome Downloads.';
    update();
  }
};
$('#refresh').onclick = scan;
$('#open-utm').onclick = () => chrome.tabs.create({ url: overviewUrl || 'https://elearning.utm.my/' });
$('#downloads').onclick = () => chrome.tabs.create({ url: 'chrome://downloads/' });
$('#dismiss').onclick = () => {
  if (error) { error = ''; update(); }
  else command({ type: 'CLEAR_JOB_STATE' });
};
$('#cancel').onclick = () => command({ type: 'CANCEL_DOWNLOADS' });
$('#download').onclick = () => command({
  type: 'START_DOWNLOADS', origin: course.origin, courseName: course.courseName, courseKey: course.courseKey,
  folderName: course.folderName, organizeByFolder: course.organizeByFolder, items: chosen(),
  renameMode: course.renameMode, skipSaved: course.skipSaved
});
$('#retry').onclick = () => {
  const failed = new Set(job.items.filter(i => i.status === 'error').map(i => i.id));
  const items = course.items.filter(i => failed.has(i.id));
  if (items.length !== failed.size) {
    error = 'Some links changed. Rescan and select the files again.';
    update();
    return;
  }
  command({ type: 'START_DOWNLOADS', origin: course.origin, courseName: course.courseName, courseKey: course.courseKey,
    folderName: job.folderName || course.folderName, organizeByFolder: job.organizeByFolder,
    renameMode: job.renameMode || 'original', skipSaved: false, items });
};
chrome.runtime.onMessage.addListener(message => {
  if (message?.type === 'JOB_PROGRESS') {
    job = message.job;
    update();
    if (!running()) {
      matchSaved();
      DownloadHistory.refresh();
    }
  }
});
command({ type: 'GET_JOB_STATE' });
scan();
