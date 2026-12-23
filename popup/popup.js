'use strict';

// Only static controls use $. File and history rows are queried on their own nodes.
const controls = new Map();
function $(selector) {
  if (!controls.has(selector)) controls.set(selector, document.querySelector(selector));
  return controls.get(selector);
}
const list = $('#list');
const search = $('#search');
const type = $('#type');
const changesOnly = $('#changes-only');
const changedFile = item => newIds.has(item.id) || updatedIds.has(item.id);
let previewItems = [];
let embeddedPreview = null;
const folderInput = $('#folder-input');
const settings = $('#settings');
folderInput.maxLength = CourseFolder.limit;
const selected = new Set();
let rangeAnchor = null;
const collapsed = new Set();
let course = null;
let visible = [];
let rowBlocks = [];
const searchText = new WeakMap();

function indexFile(item) {
  // Keep derived text out of download messages and session storage.
  searchText.set(item, [item.title, item.filename, item.section, item.fileType,
    item.courseFolder, item.courseName].join(' ').toLowerCase());
}

function matchesTerms(item, terms) {
  const text = searchText.get(item);
  for (const term of terms) if (!text.includes(term)) return false;
  return true;
}
let groups = [];
let job = null;
let error = '';
let pending = false;
let overviewUrl = '';
let site = null;
let historyDays = 0;
let savedIds = new Set();
let savedDownloads = [];
let newIds = new Set();
let updatedIds = new Set();
const automaticFolds = new Set();
const redownload = new Set();
let matchRequest = 0;
let windowId;
const previewDialog = $('#previewDialog');
const previewFrame = $('#previewFrame');
const renameMode = $('#renameMode');
const skipSaved = $('#skipSaved');
const bundle = $('#bundle');
let privateWindow = false;
const assignments = assignmentPanel();
const attachmentNote = $('#attachment-note');
const allowFiles = $('#allow-files');
const locateFiles = $('#locate-files');
const showPicker = PortalPicker.mount($('#site-picker'), scan);
$('#reload-extension').onclick = () => chrome.runtime.reload();

function running() { return job?.status === 'running'; }
function thisCourse() { return job && course && job.courseKey === course.courseKey; }
function videoOnly(items) {
  return items.length > 0 && items.every(item => item.fileType === 'MP4' || item.fileType === 'VIDEO');
}

function bundleKey(items) {
  return videoOnly(items) ? 'bundleVideos' : 'bundle';
}

function chosen() { return visible.filter(item => selected.has(item.id)); }

function applyResolvedType(ids, format = 'MP4') {
  let changed = false;
  for (const item of course.items) {
    if (!ids.has(item.id) || !['FILE', 'VIDEO'].includes(item.fileType)) continue;
    item.fileType = format;
    item.isPdf = format === 'PDF';
    indexFile(item);
    changed = true;
  }
  // Keep the type menu current without building a hidden file list.
  if (changed) setupTypes(type.value, format);
  if (changed && !filesUnseen) {
    const top = list.scrollTop;
    renderList();
    list.scrollTop = top;
  }
}

// A finished batch is a session snapshot. It must not override current
// availability or keep a stale ZIP count and Show in folder button alive.
function reconcileBatch() {
  const ids = new Set(savedDownloads);
  if (thisCourse() && !running()) {
    const items = job.items.filter(item => {
      if (!['done', 'skipped'].includes(item.status)) return true;
      if (item.downloadId == null) return savedIds.has(item.id);
      if (DownloadHistory.unavailable.has(item.downloadId)) return false;
      ids.add(item.downloadId);
      return true;
    });
    if (items.length !== job.items.length) {
      if (!items.length) {
        void chrome.runtime.sendMessage({ type: 'CLEAR_JOB_STATE', startedAt: job.startedAt,
          courseKey: job.courseKey }).catch(() => {});
      }
      job = items.length ? { ...job, items, total: items.length,
        completed: items.filter(item => item.status === 'done').length,
        skipped: items.filter(item => item.status === 'skipped').length } : null;
    }
  }
  DownloadHistory.watch(ids, new Set(savedDownloads));
}

let missingTimer;
$('#historyDialog').addEventListener('downloadmissing', () => {
  // Batch multiple removals into one history check and leave unrelated picks alone.
  clearTimeout(missingTimer);
  missingTimer = setTimeout(() => {
    if (running()) return; // Completion already refreshes history.
    reconcileBatch();
    update();
    if (!scanning) matchSaved();
  }, 100);
});

async function matchSaved(track = false) {
  const ticket = ++matchRequest;
  if (!course || filesUnseen) return;
  const items = course.items.map(({ id, url, revision }) => ({ id, url, revision }));
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'MATCH_HISTORY', items, track, incognito: privateWindow });
    if (ticket !== matchRequest || !course) return;
    if (!Array.isArray(reply?.ids)) throw new Error();
    historyDays = reply.days;
    const previous = savedIds;
    savedIds = new Set(reply.ids);
    savedDownloads = reply.downloadIds || [];
    if (course.skipSaved) {
      for (const id of previous) {
        if (!savedIds.has(id)) {
          selected.add(id);
          redownload.delete(id);
        }
      }
    }
    reconcileBatch();
    updatedIds = new Set(reply.updatedIds);
    if (track || !historyDays) newIds = new Set(reply.newIds);
    for (const id of savedIds) {
      newIds.delete(id);
      if (course.skipSaved && (track || !redownload.has(id))) selected.delete(id);
    }
    applyResolvedType(new Set(reply.mp4Ids));
    if (!course.courses && !search.value.trim()) {
      for (const group of groups) {
        const saved = course.skipSaved && group.items.every(item => savedIds.has(item.id));
        if (track && saved && !group.children.hidden) {
          setExpanded(group, false);
          automaticFolds.add(group.section);
        } else if (!saved && automaticFolds.delete(group.section)) {
          setExpanded(group, true);
        }
      }
    }
    if (changesOnly.ariaPressed === 'true') renderList();
    if (settings.open) updateSkipHint();
    update();
  } catch {
    if (ticket !== matchRequest) return;
    savedIds.clear();
    newIds.clear();
    updatedIds.clear();
    historyDays = 0;
    error = 'History unavailable. Review your selection before downloading.';
    update();
  }
}

async function preview(item) {
  const pdfs = visible.filter(file => file.isPdf);
  const index = pdfs.indexOf(item);
  if (index < 0 || previewDialog.open) return;
  const items = pdfs.map(({ id, url, title, section, courseName }) => {
    const info = CourseFolder.parse(courseName || course.courseName, course.origin === MoodleSites.primary);
    return { id, url, title, section, courseName: info.code || info.name, isPdf: true, fileType: 'PDF',
      selected: selected.has(id), selectionDisabled: running() || scanning || pending };
  });
  try {
    embeddedPreview = { items, index, windowId, surface: 'embedded' };
    previewItems = pdfs;
    previewFrame.src = '../viewer/viewer.html?embedded=1';
    previewDialog.showModal();
    previewFrame.focus();
  } catch {
    clearPreview();
    error = 'Preview unavailable. Try a narrower search or reopen the extension.';
    update();
  }
}
// Embedded previews live only in the popup and its same-origin frame.
function clearPreview() {
  embeddedPreview = null;
  previewItems = [];
  previewFrame.removeAttribute('src');
}
previewDialog.onclose = clearPreview;
window.addEventListener('pagehide', clearPreview);
window.addEventListener('message', event => {
  if (!previewDialog.open || event.origin !== location.origin || event.source !== previewFrame.contentWindow) return;
  const message = event.data;
  if (message?.type === 'PREVIEW_READY' && embeddedPreview) {
    event.source.postMessage({ type: 'EMBEDDED_PREVIEW', context: embeddedPreview }, location.origin);
    return;
  }
  if (message?.type === 'CLOSE_PREVIEW') return previewDialog.close();
  if (message?.type !== 'PREVIEW_SELECTION' || typeof message.checked !== 'boolean' ||
      running() || scanning || pending) return;
  const item = previewItems.find(file => file.id === message.id);
  if (item && course?.items.includes(item)) changeSelection([item], message.checked, true);
});

function selectUnsaved() {
  redownload.clear();
  selected.clear();
  if (!course) return;
  for (const item of course.items) {
    if (!course.skipSaved || !savedIds.has(item.id)) selected.add(item.id);
  }
}

function changeSelection(items, checked, individual = false) {
  if (!individual) rangeAnchor = null;
  for (const item of items) {
    if (individual && checked && savedIds.has(item.id)) redownload.add(item.id);
    else redownload.delete(item.id);
    if (checked) selected.add(item.id);
    else selected.delete(item.id);
  }
  // Only selection changed. Leave status text, badges and unrelated inputs alone.
  for (const item of items) {
    const input = fileInputs.get(item);
    if (input) input.checked = checked;
  }
  update(true);
}

// Keep blocks in display order even when courses are opened out of order.
function* openRows() {
  for (const block of rowBlocks) {
    if (!block.children?.hidden) yield* block.rows;
  }
}

function setExpanded(group, expanded, remember = true) {
  if (remember) {
    automaticFolds.delete(group.section);
    if (expanded) collapsed.delete(group.section);
    else collapsed.add(group.section);
  }
  if (expanded && !group.rows.length) {
    const fragment = document.createDocumentFragment();
    for (const item of group.items) fragment.append(makeFile(item, group.rows));
    group.children.append(fragment);
  }
  group.button.setAttribute('aria-expanded', String(expanded));
  group.children.hidden = !expanded;
}

function folderHint(count) {
  return count + (count === 1 ? ' folder' : ' folders') + ' (open course to scan)';
}

function makeGroup(section, items, folderCount) {
  const el = $('#group').content.firstElementChild.cloneNode(true);
  const input = el.querySelector('input');
  const button = el.querySelector('button');
  const children = el.querySelector('.children');
  const count = el.querySelector('.count');
  const group = { el, section, items, input, button, children, count, rows: [], changes: el.querySelector('.changes') };
  groups.push(group);
  rowBlocks.push(group);
  const name = el.querySelector('.name');
  const info = course.courses && CourseFolder.parse(section, false);
  if (info?.code && info.name !== info.code) {
    const chip = document.createElement('span');
    chip.className = 'course-code-chip';
    chip.textContent = info.code;
    const title = document.createElement('span');
    title.textContent = info.section ? 'Section ' + info.section + ' · ' + info.name : info.name;
    name.append(chip, ' ', title);
  } else {
    name.textContent = section;
  }
  name.title = section;
  const summary = el.querySelector('.formats');
  if (course.courses && type.value === 'all') {
    const counts = new Map();
    for (const item of items) counts.set(item.fileType, (counts.get(item.fileType) || 0) + 1);
    const parts = [...counts].sort((a, b) => b[1] - a[1]).map(([key, count]) =>
      count + ' ' + (key === 'FILE' ? 'other' : key === 'VIDEO' ? 'video' : key));
    summary.title = parts.join(' · ');
    const shown = parts.slice(0, 3);
    if (parts.length > 3) shown.push('+' + (parts.length - 3));
    for (const label of shown) {
      const chip = document.createElement('span');
      chip.className = 'format-chip';
      chip.textContent = label;
      if (summary.childNodes.length) summary.append(' · ');
      summary.append(chip);
    }
  }
  if (folderCount) {
    const hint = folderHint(folderCount);
    summary.append(summary.childNodes.length ? ' · ' + hint : hint);
    summary.title = [summary.title, hint].filter(Boolean).join(' · ');
  }
  summary.hidden = !summary.textContent;
  children.id = 'chapter-' + groups.length;
  button.setAttribute('aria-controls', children.id);
  input.setAttribute('aria-label', 'Select files in ' + section);
  input.onchange = () => changeSelection(items, input.checked);
  button.onclick = () => {
    setExpanded(group, children.hidden);
    update();
  };
  setExpanded(group, !collapsed.has(section) || !!search.value.trim(), false);
  return el;
}

let fileInputs = new WeakMap();
const typeChecks = new WeakSet();

function makeFile(item, rows) {
  const el = $('#file').content.firstElementChild.cloneNode(true);
  const input = el.querySelector('input');
  fileInputs.set(item, input);
  const badge = el.querySelector('.badge');
  const link = el.querySelector('a');
  el.querySelector('.chapter').textContent = item.section;
  el.querySelector('.chapter').hidden = item.section === item.title;
  el.querySelector('.name').textContent = item.title;
  input.setAttribute('aria-label', 'Select ' + item.title + ' in ' + item.section);
  // Keep Shift-click on the label from extending the browser's text selection.
  el.querySelector('label').onmousedown = event => {
    if (event.button === 0 && event.shiftKey) event.preventDefault();
  };
  input.onclick = event => {
    let items = [item];
    if (event.shiftKey && rangeAnchor) {
      // DOM order can differ from scan order. Leave collapsed sections alone.
      const open = [...openRows()];
      const from = open.findIndex(row => row.item === rangeAnchor);
      const to = open.findIndex(row => row.item === item);
      if (from >= 0 && to >= 0) {
        items = open.slice(Math.min(from, to), Math.max(from, to) + 1).map(row => row.item);
      }
    }
    if (!event.shiftKey || items.length === 1) rangeAnchor = item;
    changeSelection(items, input.checked, true);
  };
  badge.textContent = item.fileType === 'FILE' ? 'Other' : item.fileType === 'VIDEO' ? 'Video' : item.fileType;
  badge.classList.toggle('pdf', item.isPdf);
  if (item.fileType === 'FILE' || item.fileType === 'VIDEO') {
    const check = document.createElement('button');
    check.className = 'badge check-type';
    check.title = 'Check the file type on Moodle';
    check.setAttribute('aria-label', 'Check file type for ' + item.title);
    check.textContent = badge.textContent + ' ?';
    function markChecking() {
      check.disabled = true;
      check.setAttribute('aria-busy', 'true');
      check.textContent = 'Checking…';
    }
    if (typeChecks.has(item)) markChecking();
    badge.replaceWith(check);
    check.onclick = async () => {
      if (running() || scanning || pending || typeChecks.has(item)) return;
      typeChecks.add(item);
      const current = course;
      markChecking();
      try {
        const reply = await chrome.runtime.sendMessage({ type: 'CHECK_FILE_TYPE', item });
        if (course !== current) return;
        if (!reply?.fileType) throw new Error(reply?.error || 'File type unavailable.');
        if (current.typeTarget && !privateWindow) {
          try {
            await chrome.scripting.executeScript({
              target: current.typeTarget, func: rememberCheckedType,
              args: [site.href, current.courseKey, item.id, item.revision, reply.fileType]
            });
          } catch { /* The tab may have closed. The current result is still usable. */ }
        }
        if (course === current) applyResolvedType(new Set([item.id]), reply.fileType);
      } catch (err) {
        if (course !== current) return;
        error = err.message;
      } finally {
        typeChecks.delete(item);
        if (course === current && (item.fileType === 'FILE' || item.fileType === 'VIDEO')) update();
      }
    };
  }
  const trusted = MoodleSites.source(item.url) === course.origin;
  if (trusted) link.href = item.url;
  else link.hidden = true;
  link.title = 'Open ' + item.title + ' in a new tab';
  link.setAttribute('aria-label', link.title);
  if (item.isPdf && trusted) {
    const button = el.querySelector('.preview-file');
    link.hidden = true;
    button.hidden = false;
    button.title = 'Preview ' + item.title;
    button.setAttribute('aria-label', button.title);
    button.onclick = () => preview(item);
  }
  rows.push({ item, input, result: el.querySelector('.result'), fresh: el.querySelector('.fresh'),
    badge: el.querySelector('.badge') });
  return el;
}

// Only rebuild on filter/scan changes. Progress and selections keep focus and scroll.
let searchTimer;
function cancelSearch() {
  clearTimeout(searchTimer);
  searchTimer = 0;
  list.inert = false;
}
function renderList() {
  cancelSearch();
  rangeAnchor = null;
  const query = search.value.trim().toLowerCase();
  const terms = query ? query.split(/\s+/) : [];
  const format = type.value;
  const changes = changesOnly.ariaPressed === 'true';
  visible = course.items.filter(item =>
    (format === 'all' || format === item.fileType) &&
    (!changes || changedFile(item)) && (!terms.length || matchesTerms(item, terms))
  );
  const sections = new Map();
  for (const item of visible) {
    const group = item.courseFolder || item.section;
    if (!sections.has(group)) sections.set(group, []);
    sections.get(group).push(item);
  }
  rowBlocks = [];
  fileInputs = new WeakMap();
  groups = [];
  const fragment = document.createDocumentFragment();
  const folderCounts = new Map(course.courses?.map(c => [c.folderName, c.folderCount]));
  for (const [section, items] of sections) {
    if (!course.courses && items.length === 1) {
      const rows = [];
      rowBlocks.push({ rows });
      fragment.append(makeFile(items[0], rows));
    } else {
      fragment.append(makeGroup(section, items, folderCounts.get(section)));
    }
  }
  list.classList.toggle('overview', !!course.courses);
  if (course.courses && !query) {
    for (const entry of course.courses) {
      if (sections.has(entry.folderName)) continue;
      const note = document.createElement('p');
      note.className = 'skipped';
      const reason = entry.unavailable ? 'Unavailable' : [
        entry.items.length && 'No matching files',
        entry.folderCount && folderHint(entry.folderCount)
      ].filter(Boolean).join(' · ') || 'No files found';
      note.textContent = entry.folderName + ' · ' + reason;
      fragment.append(note);
    }
  }
  list.replaceChildren(fragment);
  list.scrollTop = 0;
  $('.actions').hidden = !visible.length && changesOnly.ariaPressed !== 'true';
  const folderNotes = !query && course.courses?.some(c => c.folderCount);
  list.hidden = !visible.length && !folderNotes;
  $('#no-results').hidden = !!visible.length;
  if (!visible.length) {
    const triage = changesOnly.ariaPressed === 'true';
    $('#reset').textContent = query ? 'Clear search' : triage ? 'Clear change filter' : 'Show all files';
    const noPdfs = type.value === 'PDF' && !query && !triage;
    $('#no-results h2').textContent = noPdfs ? 'No PDFs found' : triage && !query ? 'No new or updated files' : 'No matches';
    $('#no-results p').hidden = !noPdfs;
  }
  update();
}

function statusLabel(entry) {
  switch (entry?.status) {
    case 'queued': return 'Queued';
    case 'resolving': return entry.retried ? 'Retrying link…' : 'Checking link…';
    case 'downloading': return 'Downloading…';
    case 'packed': return 'Added to ZIP';
    case 'skipped': return 'Skipped · already saved';
    case 'done': return (job.archiveName ? 'Saved in ZIP · ' : 'Saved · ') + entry.resolvedFilename;
    case 'error': return entry.error || 'Download failed';
    case 'cancelled': return 'Cancelled';
    default: return '';
  }
}

const retryCourses = $('#retryCourses');
const refreshButton = $('#refresh');
let cooldownTimer, cooldownEnd = 0;
function cooling() { return performance.now() < cooldownEnd; }

function showCooldown(ms = 0) {
  clearTimeout(cooldownTimer);
  cooldownEnd = performance.now() + ms;
  function tick() {
    const seconds = Math.max(0, Math.ceil((cooldownEnd - performance.now()) / 1000));
    const label = seconds ? 'Retry in ' + seconds + 's' : 'Retry';
    retryCourses.textContent = label;
    retryCourses.setAttribute('aria-label', seconds ? label : 'Retry incomplete course scan');
    refreshButton.title = seconds ? 'Server busy. ' + label : 'Rescan course';
    refreshButton.setAttribute('aria-label', refreshButton.title);
    if (seconds) cooldownTimer = setTimeout(tick, 1000);
    else if (ms) update();
  }
  tick();
  if (ms) update();
}
window.addEventListener('pagehide', () => clearTimeout(cooldownTimer));

function updateRows(busy) {
  const entries = new Map(thisCourse() ? job.items.map(entry => [entry.id, entry]) : []);
  list.classList.toggle('first-scan', !!course && !savedIds.size && newIds.size === course.items.length);
  for (const { item, input, result, fresh, badge } of openRows()) {
    input.checked = selected.has(item.id);
    input.disabled = busy;
    if (badge.matches('.check-type')) {
      if (!typeChecks.has(item) && badge.hasAttribute('aria-busy')) {
        badge.removeAttribute('aria-busy');
        badge.textContent = item.fileType === 'VIDEO' ? 'Video ?' : 'Other ?';
      }
      badge.disabled = busy || typeChecks.has(item);
    }
    const revised = updatedIds.has(item.id);
    const recent = newIds.has(item.id);
    const last = entries.get(item.id);
    if (!typeChecks.has(item) && last?.fileType === 'MP4' && ['FILE', 'VIDEO'].includes(item.fileType)) badge.textContent = 'MP4';
    const entry = !running() && (revised || recent) && ['done', 'skipped'].includes(last?.status) ? null : last;
    const flag = running() && entry ? '' : revised ? 'Updated' : recent ? 'Newly added' : '';
    fresh.hidden = !flag;
    fresh.dataset.kind = revised ? 'updated' : recent ? 'new' : '';
    fresh.textContent = flag;
    fresh.title = revised ? 'Moodle’s revision information changed.' :
      'First seen in this browser profile. The upload date may be earlier.';
    input.setAttribute('aria-description', flag || (savedIds.has(item.id) ? 'Previously saved' : ''));
    result.textContent = statusLabel(entry) || (savedIds.has(item.id) ? 'Previously saved' : '');
    result.hidden = !result.textContent;
    result.dataset.state = entry?.status || (savedIds.has(item.id) ? 'saved' : '');
  }
}

function update(selectionOnly = false) {
  const busy = running() || pending || scanning || !!searchTimer;
  const scanBlocked = busy || cooling();
  scanFolders.disabled = scanBlocked;
  retryCourses.disabled = scanBlocked;
  $('#reload-extension').disabled = busy;
  const selection = chosen();
  const count = selection.length;
  const zipSelection = count > 1 && course?.[bundleKey(selection)];
  const activeBatch = running() && thisCourse();
  const folders = new Set((activeBatch ? job.items : selection).map(i => i.courseFolder));
  const changeCount = visible.filter(changedFile).length;
  changesOnly.textContent = 'New & updated (' + changeCount + ')';
  changesOnly.hidden = !course || (!historyDays || !changeCount) && changesOnly.ariaPressed !== 'true';
  changesOnly.disabled = busy;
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
  refreshButton.disabled = scanBlocked;
  allowFiles.disabled = locateFiles.disabled = busy;
  refreshButton.classList.toggle('scanning', scanning);
  if (course) {
    const target = activeBatch ? job : course;
    const zipped = activeBatch ? !!job.archiveName : zipSelection;
    const videos = selection.filter(i => i.fileType === 'MP4' || i.fileType === 'VIDEO').length;
    $('#save-mode').textContent = zipped ? 'One ZIP in Downloads' +
      (videos && !activeBatch ? ' · ' + videos + (videos === 1 ? ' video' : ' videos') : '') :
      videoOnly(activeBatch ? job.items : selection) ? 'Save to VIDEOS in each course folder' : 'Save to Downloads';
    const archive = zipped && (activeBatch ? job : CourseFolder.archiveLayout(selection, course.folderName));
    const destination = archive && CourseFolder.archivePath(archive, ' / ');
    $('#folder-name').textContent = destination || (!course.courses ? target.folderName :
      folders.size ? folders.size + ' course folder' + (folders.size === 1 ? '' : 's') : 'One folder per course');
    $('#destination').title = destination ? 'Downloads / ' + destination :
      course.courses ? 'Review course folders' : 'Downloads / ' + target.folderName;
  }
  if (!selectionOnly) updateRows(busy);
  for (const group of groups) {
    const total = group.items.length;
    let checked = 0, added = 0, revised = 0, saved = true;
    for (const item of group.items) {
      if (selected.has(item.id)) checked++;
      if (newIds.has(item.id)) added++;
      if (updatedIds.has(item.id)) revised++;
      if (!savedIds.has(item.id)) saved = false;
    }
    group.el.classList.toggle('has-selection', checked > 0);
    group.input.disabled = busy;
    group.input.checked = checked === total;
    group.input.indeterminate = checked > 0 && checked < total;
    const groupCount = checked + ' / ' + total;
    if (group.count.textContent !== groupCount) group.count.textContent = groupCount;
    if (selectionOnly) continue;
    group.changes.hidden = (!added && !revised && !saved) || !group.children.hidden;
    group.changes.textContent = saved ? 'Saved' : revised && added ? (revised + added) + ' changes' :
      revised ? revised + ' updated' : added + ' new';
  }
  $('footer').hidden = !visible.length && !running() && !thisCourse() && !error;
  $('#options').hidden = !visible.length;
  $('#download').hidden = !visible.length || running();
  $('#download').disabled = busy || !count;
  const noun = selection.every(item => item.isPdf) ? (count === 1 ? 'PDF' : 'PDFs') : (count === 1 ? 'file' : 'files');
  const scope = course?.courses ? ' from ' + folders.size + (folders.size === 1 ? ' course' : ' courses') : '';
  const skip = historyDays && course?.skipSaved ?
    selection.filter(i => savedIds.has(i.id) && !redownload.has(i.id)).length : 0;
  $('#download span').textContent = skip ?
    (count === skip ? 'Recheck saved files' : 'Download ' + (count - skip) + ' · skip ' + skip + ' saved') :
    zipSelection ? 'Download ZIP · ' + count + ' files' + scope :
    count ? 'Download ' + count + ' ' + noun + (count > 1 ? scope : '') :
    visible.length && visible.every(item => savedIds.has(item.id)) ? 'All files saved' : 'Select files to download';
  updateProgress();
}

function activeFileLabel(item) {
  const title = (item?.title || item?.filename || '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(title);
  return chars.length > 48 ? chars.slice(0, 47).join('') + '…' : title;
}

function updateProgress() {
  const active = running() && !error ? job.items.find(item => item.status === 'downloading') : null;
  const current = active && thisCourse() ? activeFileLabel(active) : '';
  const label = $('#active-file');
  if (label.textContent !== current) label.textContent = current;
  label.hidden = !current;
  $('#status').removeAttribute('title');
  const show = running() || thisCourse();
  $('#progress-wrap').hidden = !show && !error;
  $('#cancel').hidden = !running();
  $('#cancel').disabled = pending;
  $('#dismiss').hidden = running() && !error;
  $('#retry').hidden = !!error || !thisCourse() || running() || !job.failed;
  $('#reveal').hidden = !!error || !thisCourse() || (!!course.courses && !job.archiveName) || running() ||
    !job.items.some(item => item.status === 'done' && item.downloadId != null);
  $('#retry').disabled = pending;
  if (!$('#retry').hidden) {
    $('#retry').title = 'Retry only the ' + job.failed + ' failed ' + (job.failed === 1 ? 'file' : 'files') +
      ' from the last attempt.';
  }
  $('#status').classList.toggle('error', !!error || !!(show && !running() && job.failed));
  $('#progress').hidden = !running() || !!error;
  $('#percent').hidden = true;
  if (error) {
    $('#status').textContent = error;
    return;
  }
  if (!show) return;
  const done = job.completed + job.failed + (job.skipped || 0) + (job.packed || 0);
  const known = active?.totalBytes > 0;
  const fraction = known ? Math.min(1, (active.bytesReceived || 0) / active.totalBytes) : 0;
  const percent = Math.min(99, Math.floor(100 * (done + fraction) / job.total));
  $('#progress').max = 100;
  if (done || known) $('#progress').value = percent;
  else $('#progress').removeAttribute('value');
  $('#percent').hidden = !running() || (!done && !known);
  $('#percent').textContent = percent + '%';
  const other = thisCourse() ? '' : ' · another course';
  const prefix = job.status === 'cancelled' ? 'Cancelled · ' : job.failed ? 'Last attempt · ' : '';
  const counts = Math.min(done + 1, job.total) + ' of ' + job.total;
  const activity = job.phase === 'saving' ? 'Saving ZIP…' :
    job.phase === 'finalizing' ? 'Finishing ZIP…' :
    job.archiveName ? 'Preparing ZIP · ' + counts : 'Downloading ' + counts;
  const amount = bytes => (bytes / 1_000_000).toFixed(1).replace(/\.0$/, '');
  const bytes = active?.bytesReceived >= 100_000 ?
    ' (' + amount(active.bytesReceived) + (known ? ' / ' + amount(active.totalBytes) : '') + ' MB)' : '';
  $('#status').textContent = running() ?
    activity + bytes + other : job.archiveError ||
    prefix + job.completed + (job.archiveName && job.completed ? ' saved in ZIP' : ' saved') +
      (job.skipped ? ' · ' + job.skipped + ' skipped' : '') + (job.failed ? ' · ' + job.failed + ' failed' : '');
  $('#status').title = [current, current && bytes.trim(), job.archiveName].filter(Boolean).join(' · ');
}

async function command(message) {
  pending = true;
  error = '';
  update();
  try {
    const reply = await chrome.runtime.sendMessage(message);
    if (!reply?.ok) throw new Error(reply?.error || 'Could not contact the download worker.');
    job = reply.job || null;
    if (!running() && !scanning) reconcileBatch();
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
  rowBlocks = [];
  fileInputs = new WeakMap();
  groups = [];
  $('main').hidden = true;
  $('#empty').hidden = false;
  $('#empty-title').textContent = title;
  $('#empty-detail').textContent = detail;
  $('#reload-extension').hidden = !MoodleSites.needsReload;
  $('#site-picker').hidden = !!title;
  $('#empty-title').hidden = $('#empty-detail').hidden = !title;
  $('#open-utm').hidden = !overviewUrl || overviewUrl === site?.origin + site?.pathname;
  $('#open-utm').textContent = 'Open My courses';
  $('#course-code').textContent = site?.hostname || 'Course files';
  $('#section').textContent = '';
  $('#course-name').textContent = 'Course Downloader';
  $('#course-name').title = '';
  update();
}

function folderFilter(payload, preferred) {
  if (!payload.folderAdded || preferred === 'all') return preferred;
  // scanFolders appends only unique new files, in folder order.
  const added = new Set(payload.items.slice(-payload.folderAdded).map(item => item.fileType));
  if (added.has(preferred)) return preferred;
  return added.size === 1 ? added.values().next().value : 'all';
}

function setupTypes(preferred = 'PDF', fallback = 'all') {
  const counts = new Map([['PDF', 0]]);
  for (const item of course.items) counts.set(item.fileType, (counts.get(item.fileType) || 0) + 1);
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
    const label = key === 'PDF' ? 'PDFs' : key === 'FILE' ? 'Other' : key === 'VIDEO' ? 'Video' : key;
    type.add(choice(label, key, n));
  }
  type.value = preferred === 'all' || counts.has(preferred) ? preferred : fallback;
}

// Only a deliberately customized folder needs a cross-session identifier.
// Existing plain keys migrate when the course is next opened outside private mode.
const privateFolders = new Map();
async function scanPreferences(entries) {
  const defaults = { renameMode: 'original', skipSaved: true, bundle: true, bundleVideos: false };
  if (!privateWindow && site?.origin !== MoodleSites.kolektif) defaults[coursePreloadKey(site.origin)] = true;
  if (privateWindow) {
    const prefs = await chrome.storage.local.get(defaults);
    return { prefs, folders: entries.map(entry => ({ name: privateFolders.get(entry.courseKey) })) };
  }
  const keys = await Promise.all(entries.map(async entry =>
    'folder:v2:' + await CourseFolder.sha256(entry.courseKey)));
  const legacy = entries.map(entry => 'folder:' + entry.courseKey);
  const prefs = { ...defaults, ...await chrome.storage.local.get([...Object.keys(defaults), ...keys, ...legacy]) };
  const migrate = {};
  const results = keys.map((key, index) => {
    const name = prefs[key]?.name || prefs[legacy[index]]?.name;
    if (name && !prefs[key]) migrate[key] = { name };
    return { key, name };
  });
  const obsolete = legacy.filter(key => Object.hasOwn(prefs, key));
  if (obsolete.length) {
    try {
      if (Object.keys(migrate).length) await chrome.storage.local.set(migrate);
      await chrome.storage.local.remove(obsolete);
    } catch { /* Keep using the existing setting if storage is full. */ }
  }
  return { prefs, folders: results };
}

function prepareOverview(payload, prefs) {
  const used = new Set();
  for (const [index, entry] of payload.courses.entries()) {
    const info = CourseFolder.parse(entry.courseName, site.origin === MoodleSites.primary);
    const base = prefs[index].name || info.folder;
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

// File storage is a separate, user-initiated grant. Keep first-party links
// available if the learner declines access to the shared host.
async function prepareLearnWorlds(payload, tabId) {
  if (payload.catalogue) {
    showEmpty('Open a Kolektif lesson', 'Sign in, open your course and expand the paperclip menu. Then rescan.');
    return false;
  }
  const approved = payload.items.filter(item => MoodleSites.source(item.url) === MoodleSites.kolektif);
  const hosted = approved.find(item => new URL(item.url).origin === MoodleSites.fileStore);
  const ask = hosted && !await MoodleSites.granted(MoodleSites.kolektif, hosted.url);
  const manual = payload.native || approved.length < payload.items.length;
  payload.items = ask ? approved.filter(item => new URL(item.url).origin === MoodleSites.kolektif) : approved;
  const canLocate = payload.native || payload.paperclip;
  allowFiles.hidden = !ask;
  allowFiles.dataset.locate = String(!!canLocate);
  locateFiles.hidden = !!ask || !canLocate || (!!payload.items.length && !manual);
  attachmentNote.hidden = !ask && !manual && locateFiles.hidden;
  $('#attachment-text').textContent = ask ? 'Some attachments need access to lwfiles.mycourse.app.' :
    manual ? 'Some files use the lesson’s own controls.' : 'Expand the paperclip menu to see files.';
  locateFiles.onclick = async () => {
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId }, func: scanLearnWorldsPage, args: [MoodleSites.kolektif, true]
      });
      if (result?.result === true) return window.close();
    } catch { /* The tab may have changed. */ }
    $('#attachment-text').textContent = 'Lesson changed. Rescan to refresh.';
  };
  if (payload.items.length) return true;
  showEmpty(ask ? 'Review file access' : manual ? 'Download in Kolektif' : 'No open attachments',
    ask ? 'Allow the shared host to list these files, or use the lesson directly.' :
      manual ? 'Use the download controls in the lesson. Only direct file links can be listed here.' :
        'Open a lesson with downloadable files and rescan. View-only material stays in the player.');
  return false;
}

allowFiles.onclick = async () => {
  if (site?.origin !== MoodleSites.kolektif || allowFiles.hidden || allowFiles.disabled) return;
  allowFiles.disabled = true;
  try {
    const granted = await chrome.permissions.request({ origins: [MoodleSites.fileStore + '/*'] });
    if (site?.origin !== MoodleSites.kolektif || allowFiles.hidden) return;
    if (granted) return await scan();
    locateFiles.hidden = allowFiles.dataset.locate !== 'true';
    $('#attachment-text').textContent = 'File access declined. You can still use the lesson.';
  } catch {
    $('#attachment-text').textContent = 'Check site permissions, then rescan.';
  } finally { allowFiles.disabled = false; }
};

let scanning = false;
let filesUnseen = false;
let retainedPicks;

function restorePicks() {
  if (!retainedPicks) return;
  for (const item of course.items) {
    if (retainedPicks.get(item.id) === false) selected.delete(item.id);
    if (retainedPicks.get(item.id) && savedIds.has(item.id)) {
      selected.add(item.id);
      redownload.add(item.id);
    }
  }
  retainedPicks = null;
}

// Looking at deadlines alone shouldn't consume the 'Newly added' indicators.
$('#viewFiles').addEventListener('click', async () => {
  if (!course?.courses || scanning) return;
  const key = assignments.selectedCourse();
  const folder = key && course.courses.find(c => c.courseKey === key)?.folderName;
  if (filesUnseen) {
    filesUnseen = false;
    scanning = true;
    try {
      renderList();
      await matchSaved(true);
      restorePicks();
    } finally { scanning = false; update(); }
  }
  if (!folder || !document.querySelector('#assignmentBoard').hidden) return;
  const match = groups.find(group => group.section === folder);
  if (match) {
    setExpanded(match, true);
    match.button.scrollIntoView({ block: 'nearest' });
    update();
  }
});

const preload = $('#preloadCourses');
const settingsPreload = $('#settingsPreload');
preload.onchange = async () => {
  preload.disabled = true;
  try {
    await chrome.storage.local.set({ [coursePreloadKey(site.origin)]: preload.checked });
  } catch {
    preload.checked = !preload.checked;
    $('#boardTime').removeAttribute('title');
    delete $('#boardTime').dataset.freshness;
    $('#boardTime').textContent = 'Could not save preference.';
  } finally { preload.disabled = false; }
};

async function scanTab(tab, url, learnWorlds, refresh, folderPage) {
  const target = { tabId: tab.id };
  if (learnWorlds) {
    const [result] = await chrome.scripting.executeScript({ target, func: scanLearnWorldsPage, args: [url.origin] });
    return result?.result;
  }
  const scanId = crypto.randomUUID();
  let started = false;
  function onProgress(message, sender) {
    if (message?.type !== 'COURSE_PROGRESS' || message.scanId !== scanId ||
        sender.id !== chrome.runtime.id || sender.tab?.id !== tab.id ||
        sender.frameId !== 0 || sender.url !== url.href) return;
    // Only the scanner knows if this is a dashboard. Module indexes never
    // enter the loading view, even when the script takes a while to start.
    if (!started) document.body.classList.add('checking-courses');
    assignments.progress(message, url, !started);
    started = true;
  }
  chrome.runtime.onMessage.addListener(onProgress);
  try {
    const [result] = await chrome.scripting.executeScript({
      target, func: scanMoodlePageInTab,
      args: [url.origin, null, scanId, { refresh, folderPage, manualCache: !tab.incognito }]
    });
    if (result?.result?.courses) document.body.classList.add('checking-courses');
    else if (started) assignments.clear();
    if (result?.result && result.documentId && !tab.incognito) {
      result.result.typeTarget = { tabId: tab.id, documentIds: [result.documentId] };
    }
    return result?.result;
  } finally {
    chrome.runtime.onMessage.removeListener(onProgress);
  }
}

const folderNotice = $('#folder-notice');
const folderStatus = $('#folder-status');
const scanFolders = $('#scan-folders');
scanFolders.onclick = () => scan(false, site.href);

async function scan(refresh = false, folderPage = '', retry = false) {
  cancelSearch();
  const keep = (folderPage || retry) && course;
  retainedPicks = keep && !filesUnseen ? new Map(course.items.map(item => [item.id, selected.has(item.id)])) :
    retry ? retainedPicks : null;
  scanning = true;
  showCooldown();
  folderNotice.hidden = !folderPage;
  if (folderPage) folderStatus.textContent = 'Checking folders…';
  $('#preloadOption').hidden = true;
  delete $('#boardTime').dataset.freshness;
  $('#boardTime').textContent = 'Device time · Select an assignment to open Moodle.';
  $('#boardTime').removeAttribute('title');
  filesUnseen = false;
  assignments.clear();
  attachmentNote.hidden = allowFiles.hidden = locateFiles.hidden = true;
  overviewUrl = '';
  site = null;
  update();
  try {
    if (MoodleSites.needsReload) {
      showEmpty('Reload to finish the update', 'Reload once, then reopen the extension on your course page.');
      return;
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    windowId = tab?.windowId;
    privateWindow = Boolean(chrome.extension?.inIncognitoContext || tab?.incognito);
    $('#historyButton').hidden = privateWindow;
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
    const learnWorlds = site.origin === MoodleSites.kolektif;
    if (folderPage && url.href !== folderPage) {
      folderNotice.hidden = true;
      showEmpty('Page changed', 'Rescan the current course to check its folders.');
      return;
    }
    const payload = await scanTab(tab, url, learnWorlds, refresh === true, folderPage);
    if (payload?.retryAfterMs) showCooldown(payload.retryAfterMs);
    folderNotice.hidden = true;
    if (payload?.folderCount) {
      folderNotice.hidden = false;
      scanFolders.hidden = !!folderPage && !payload.folderFailed;
      scanFolders.textContent = folderPage ? 'Retry' : 'Scan folders';
      const n = payload.folderCount;
      const added = payload.folderAdded;
      folderStatus.textContent = folderPage
        ? (added ? added + (added === 1 ? ' file added' : ' files added') : 'No additional files') +
          (payload.folderBusy ? ' · Server busy. Wait before retrying' :
            payload.folderFailed ? ' · ' + payload.folderFailed + (payload.folderFailed === 1 ? ' folder unavailable' : ' folders unavailable') : '')
        : n + (n === 1 ? ' folder found' : ' folders found');
    }
    if (payload?.checkedAt && !privateWindow) {
      const time = new Date(payload.checkedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      $('#boardTime').dataset.freshness = payload.reused ? 'reused' : payload.cached ? 'cached' : 'checked';
      $('#boardTime').textContent = (payload.reused ? 'Oldest check ' : payload.cached ? 'Cached ' : 'Checked ') + time + ' · Local time';
      if (payload.reused) $('#boardTime').title = 'Reusing earlier results from ' + time + '. Refresh to check Moodle now.';
      else if (payload.cached) $('#boardTime').title = 'Last checked at ' + time + '. Refresh to check Moodle now.';
    }
    if (!payload) {
      showEmpty('Page changed', 'Open the downloader again on the course page you want to scan.');
      return;
    }
    if (learnWorlds && !await prepareLearnWorlds(payload, tab.id)) return;
    if (payload?.login) {
      showEmpty('Sign in on the portal', 'After signing in, open a course or My courses and rescan. This extension never asks for your password or student ID.');
      return;
    }
    if (payload?.landing || payload?.unsupported) {
      overviewUrl = payload.overviewUrl || '';
      showEmpty('Open a Moodle course', 'Use My courses or open an individual course. Public recommendations and sign-in pages are skipped.');
      return;
    }
    if (!learnWorlds) {
      if (payload.assignmentPage) {
        showEmpty(payload.assignments.length ? 'Assignment status' : 'No assignment status found',
          payload.assignments.length ? 'Open Assignments above to see submission status and dates.' :
            'Open the current submission in Moodle to check its status.');
      }
      void assignments.show(payload, tab, site, refresh === true, showCooldown).catch(() => assignments.clear());
      if (payload.assignmentPage) return;
    }
    // Include dashboard preferences even when there are no downloadable files.
    const { prefs, folders } = payload.courses || payload.items.length
      ? await scanPreferences(payload.courses || [payload]) : {};
    if (prefs && !learnWorlds && !privateWindow) {
      preload.checked = prefs[coursePreloadKey(site.origin)];
      if (payload.courses && /\/my\/courses\.php$/.test(site.pathname)) $('#preloadOption').hidden = false;
    }
    if (payload.courses) {
      overviewUrl = payload.overviewUrl;
      prepareOverview(payload, folders);
      if (!payload.items.length) {
        const failed = payload.courses.filter(c => c.unavailable).length;
        const folders = payload.courses.filter(c => c.folderCount);
        showEmpty(failed ? 'Could not read all courses' : folders.length ? 'Files may be inside folders' : payload.courses.length
          ? 'No downloadable files found in these courses' : 'No courses on this page',
          failed ? failed + ' unavailable. See Assignments for details and retry.' : payload.courses.length
            ? 'Open an individual course to check for folders or additional sections.'
            : 'Check your Moodle filters or wait for the course cards, then rescan.');
        for (const entry of folders) {
          const note = document.createElement('span');
          note.className = 'folder-count';
          note.textContent = entry.folderName + ' · ' + folderHint(entry.folderCount);
          $('#empty-detail').append(note);
        }
        return;
      }
    }
    if (!payload?.items.length) {
      if (payload.folderCount) {
        showEmpty('No course files found', folderPage ? 'No supported files were available in these folders.' : 'Select Scan folders to look inside the linked folders.');
        return;
      }
      showEmpty('No course files found', 'Check that you’re signed in. If this course loads one chapter at a time, open it and rescan.');
      return;
    }
    const custom = payload.courses ? {} : folders[0];
    if (course?.courseKey !== payload.courseKey) {
      retainedPicks = null;
      collapsed.clear();
      automaticFolds.clear();
      search.value = '';
    }
    const info = CourseFolder.parse(payload.courseName, site.origin === MoodleSites.primary);
    const knownFolders = new Set(course?.courseKey === payload.courseKey ? course.courses?.map(c => c.folderName) : []);
    course = { ...payload, origin: site.origin, preferenceKey: custom.key, defaultName: info.folder,
      renameMode: prefs.renameMode, skipSaved: prefs.skipSaved, bundle: prefs.bundle, bundleVideos: prefs.bundleVideos,
      folderName: custom.name || info.folder };
    for (const item of course.items) indexFile(item);
    if (course.courses) {
      for (const entry of course.courses) if (!knownFolders.has(entry.folderName)) collapsed.add(entry.folderName);
    }
    savedIds.clear();
    savedDownloads = [];
    changesOnly.ariaPressed = 'false';
    selectUnsaved();
    setupTypes(folderFilter(payload, keep ? type.value : 'PDF'));
    $('#course-code').textContent = info.code || site.hostname;
    $('#section').textContent = info.section ? 'Section ' + info.section : '';
    $('#course-name').textContent = info.name;
    $('#course-name').title = course.courseName;
    search.placeholder = course.items.some(i => /^week\b/i.test(i.section)) ? 'Search files or weeks' : 'Search files or chapters';
    if (learnWorlds) {
      $('#course-code').textContent = info.code || 'Kolektif';
      $('#section').textContent = 'LearnWorlds';
      search.placeholder = 'Search lesson files';
    }
    if (course.courses) {
      assignments.sync();
      search.placeholder = 'Search courses or files';
    }
    $('#empty').hidden = true;
    $('main').hidden = false;
    newIds.clear();
    updatedIds.clear();
    filesUnseen = !!course.courses && document.body.classList.contains('assignment-view');
    if (filesUnseen) {
      rowBlocks = [];
      groups = [];
      visible = [];
      list.replaceChildren();
      return;
    }
    renderList();
    await matchSaved(true);
    restorePicks();
  } catch (err) {
    folderNotice.hidden = true;
    assignments.clear();
    showEmpty('Could not scan this page', 'Check site access and reload the course before rescanning.');
  } finally {
    scanning = false;
    if (folderPage && site?.href !== folderPage) folderNotice.hidden = true;
    document.body.classList.remove('checking-courses');
    assignments.sync();
    update();
  }
}

document.addEventListener('keydown', event => {
  if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
      !$('#courseViews').hidden && !document.querySelector('dialog[open]') && ['1', '2'].includes(event.key)) {
    event.preventDefault();
    const button = $(event.key === '1' ? '#viewAssignments' : '#viewFiles');
    button.focus();
    button.click();
    return;
  }
  if (!course || document.body.classList.contains('checking-courses') || document.body.classList.contains('assignment-view') || event.isComposing || event.altKey || document.querySelector('dialog[open]')) return;
  if (event.key === 'Escape' && event.target === search && search.value) {
    event.preventDefault();
    clearFileSearch();
    return;
  }
  const shortcut = (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'f';
  const slash = event.key === '/' && !event.ctrlKey && !event.metaKey &&
    !event.target.closest('input:not([type=checkbox]),textarea,select,[contenteditable]');
  if (!shortcut && !slash) return;
  event.preventDefault();
  search.focus();
  search.select();
});
function clearFileSearch() {
  search.value = '';
  renderList();
  search.focus();
}
$('#clear-search').onclick = clearFileSearch;
search.oninput = () => {
  if (course.items.length < 100) return renderList();
  clearTimeout(searchTimer);
  // Block clicks on previous matches until typing pauses.
  list.inert = true;
  $('#download').disabled = $('#select-all').disabled = $('#clear').disabled = true;
  searchTimer = setTimeout(renderList, 60);
};
type.onchange = renderList;
changesOnly.onclick = () => {
  changesOnly.ariaPressed = String(changesOnly.ariaPressed !== 'true');
  renderList();
};
$('#reset').onclick = () => {
  // A failed text search must not silently expand PDFs to videos and other files.
  if (search.value.trim()) return clearFileSearch();
  if (changesOnly.ariaPressed === 'true') changesOnly.ariaPressed = 'false';
  else type.value = 'all';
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
  const selection = chosen();
  const name = CourseFolder.segment(folderInput.value, '');
  const archive = bundle.checked && selection.length > 1 &&
    CourseFolder.archiveLayout(selection, name || course.defaultName);
  if (!course.courses) folderInput.setCustomValidity(name ? '' : 'Enter a folder name.');
  $('#settingsError').textContent = '';
  $('.sample').hidden = !selection.length;
  $('#sampleEmpty').hidden = !!selection.length;
  const path = $('#path');
  if (!selection.length) {
    path.setAttribute('aria-label', 'No files selected');
    return;
  }
  const sample = selection[0];
  const ext = ['FILE', 'VIDEO'].includes(sample.fileType) ? '' : '.' + sample.fileType.toLowerCase();
  const original = sample.filename || sample.title + ext;
  $('#sampleName').textContent = renameMode.value === 'original' && !sample.filename ?
    'Original file name' : CourseFolder.rename(
      { ...sample, courseName: sample.courseName || course.courseName }, original, renameMode.value);
  const folder = course.courses ? sample.courseFolder : name || course.defaultName;
  const category = sample.fileType === 'FILE' ? 'By file type' : CourseFolder.category(sample.fileType);
  // Multi-course archives contain the course folder. Single-course ones sit inside it.
  const outer = archive ? archive.archiveFolder : folder;
  const target = archive ? archive.archiveName : category;
  const inside = [];
  if (archive && !outer) inside.push(folder);
  if (archive && category !== archive.archiveCategory) inside.push(category);
  $('#sampleFolder').hidden = !outer;
  $('#sampleFolder span').textContent = outer || '';
  $('#sampleMode').textContent = archive ? 'Inside ZIP' : 'File preview';
  $('#sampleTarget').classList.toggle('archive', !!archive);
  $('#sampleTarget span').textContent = [target, ...inside].join(' / ');
  path.setAttribute('aria-label', ['Downloads', outer, target, ...inside].filter(Boolean).join(' / '));
}

function updateSkipHint() {
  skipSaved.disabled = !historyDays;
  if (!historyDays) skipSaved.checked = false;
  $('#skipHint').textContent = privateWindow ? 'History is off in private windows.' : historyDays ?
    (skipSaved.checked ? 'Select a saved file to download it again.' : 'Saved files are included.') :
    'Turn on History to skip saved files.';
}

$('#historyDialog').addEventListener('historychange', event => {
  const wasOff = !historyDays;
  historyDays = event.detail.days;
  if (wasOff && historyDays && course) course.skipSaved = true;
  if (event.detail.cleared) {
    ++matchRequest;
    savedIds.clear();
    savedDownloads = [];
    reconcileBatch();
    newIds.clear();
    updatedIds.clear();
    selectUnsaved();
    changesOnly.ariaPressed = 'false';
    if (course && !filesUnseen) renderList();
    else update();
    return;
  }
  matchSaved(wasOff).then(() => DownloadHistory.refresh());
});
$('#destination').onclick = () => {
  $('.field-label').hidden = folderInput.hidden = folderInput.disabled = !!course.courses;
  $('#preloadSetting').hidden = privateWindow || course.origin === MoodleSites.kolektif;
  settingsPreload.checked = preload.checked;
  folderInput.value = course.folderName;
  const key = bundleKey(chosen());
  $('#bundleLabel').textContent = key === 'bundleVideos' ? 'Save videos as one ZIP' : 'Save multiple files as one ZIP';
  $('#bundleHint').textContent = key === 'bundleVideos' ?
    'Applies when only videos are selected.' : 'For documents and mixed selections.';
  bundle.checked = course[key];
  renameMode.value = course.renameMode;
  skipSaved.checked = course.skipSaved && !!historyDays;
  updateSkipHint();
  previewPath();
  settings.showModal();
  // Start at the first setting when focusing the folder would scroll past the switches.
  const body = settings.querySelector('.settings-body');
  body.scrollTop = 0;
  const field = course.courses ? renameMode : folderInput;
  (field.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom ? bundle : field).focus();
};
$('#discard').onclick = () => settings.close();
$('#automatic').onclick = () => {
  folderInput.value = course.defaultName;
  previewPath();
};
skipSaved.onchange = updateSkipHint;
folderInput.oninput = renameMode.onchange = bundle.onchange = previewPath;
$('#folder-form').onsubmit = async event => {
  event.preventDefault();
  const name = CourseFolder.segment(folderInput.value, course.defaultName);
  try {
    const key = bundleKey(chosen());
    await chrome.storage.local.set({ renameMode: renameMode.value, [key]: bundle.checked,
      ...($('#preloadSetting').hidden || settingsPreload.checked === preload.checked ? {} : { [coursePreloadKey(course.origin)]: settingsPreload.checked }),
      ...(historyDays ? { skipSaved: skipSaved.checked } : {}) });
    if (!$('#preloadSetting').hidden) preload.checked = settingsPreload.checked;
    const custom = !course.courses && name !== course.defaultName;
    if (privateWindow) {
      if (custom) privateFolders.set(course.courseKey, name);
      else privateFolders.delete(course.courseKey);
    } else if (custom) {
      await chrome.storage.local.set({ [course.preferenceKey]: { name } });
    } else if (course.preferenceKey) {
      await chrome.storage.local.remove(course.preferenceKey);
    }
    course.folderName = name;
    course.renameMode = renameMode.value;
    course[key] = bundle.checked;
    if (historyDays && course.skipSaved !== skipSaved.checked) {
      course.skipSaved = skipSaved.checked;
      for (const id of savedIds) {
        if (course.skipSaved) selected.delete(id);
        else selected.add(id);
      }
      redownload.clear();
    }
    settings.close();
    update();
  } catch {
    $('#settingsError').textContent = 'Could not save the folder settings. Try again.';
  }
};
$('#reveal').onclick = async () => {
  const item = job?.items.find(item => item.status === 'done' && item.downloadId != null);
  if (!item) return;
  try {
    await DownloadHistory.showFile(item.downloadId);
  } catch {
    error = 'File unavailable. Check your browser downloads.';
    update();
  }
};
$('#refresh').onclick = () => scan(true);
$('#retryCourses').onclick = () => scan(false, '', true);
$('#open-utm').onclick = () => {
  if (overviewUrl) chrome.tabs.create({ url: overviewUrl });
};
$('#downloads').onclick = () => chrome.tabs.create({ url: 'chrome://downloads/' });
$('#dismiss').onclick = () => {
  if (error) { error = ''; update(); }
  else command({ type: 'CLEAR_JOB_STATE' });
};
$('#cancel').onclick = () => command({ type: 'CANCEL_DOWNLOADS' });
$('#download').onclick = () => {
  const items = chosen().map(item => ({ ...item, redownload: redownload.has(item.id) }));
  startDownloads(items, !!historyDays && course.skipSaved);
};

function startDownloads(items, skipSaved) {
  command({
    type: 'START_DOWNLOADS', origin: course.origin, courseName: course.courseName, courseKey: course.courseKey,
    folderName: course.folderName, items, renameMode: course.renameMode, skipSaved,
    bundle: course[bundleKey(items)], incognito: privateWindow
  });
}
$('#retry').onclick = () => {
  const failed = new Set(job.items.filter(i => i.status === 'error').map(i => i.id));
  const items = course.items.filter(i => failed.has(i.id));
  if (items.length !== failed.size) {
    error = 'Some links changed. Rescan and select the files again.';
    update();
    return;
  }
  startDownloads(items, false);
};
// Progress messages carry a full snapshot. Check row state without touching
// the DOM, including transitions that leave the completed count unchanged.
function bytesOnly(previous, next) {
  if (previous?.status !== 'running' || next?.status !== 'running' ||
      previous.startedAt !== next.startedAt || previous.courseKey !== next.courseKey ||
      previous.phase !== next.phase || previous.archiveName !== next.archiveName ||
      previous.folderName !== next.folderName || previous.items.length !== next.items.length) return false;
  let changed = false;
  for (let i = 0; i < next.items.length; i++) {
    const a = previous.items[i], b = next.items[i];
    if (a.id !== b.id || a.status !== b.status || a.fileType !== b.fileType ||
        a.resolvedFilename !== b.resolvedFilename || a.error !== b.error) return false;
    if (a.bytesReceived !== b.bytesReceived || a.totalBytes !== b.totalBytes) changed = true;
  }
  return changed;
}

chrome.runtime.onMessage.addListener(message => {
  if (message?.type === 'JOB_PROGRESS') {
    const progressOnly = bytesOnly(job, message.job);
    job = message.job;
    if (progressOnly) return updateProgress();
    update();
    if (!running()) {
      if (thisCourse()) {
        if (!job.cancelled) selectUnsaved();
        if (!job.cancelled && course.skipSaved && historyDays) {
          for (const item of job.items) {
            if (item.status === 'done' || item.status === 'skipped') selected.delete(item.id);
          }
        }
        applyResolvedType(new Set(job.items.filter(item => item.fileType === 'MP4').map(item => item.id)));
      }
      if (!scanning) matchSaved();
      DownloadHistory.refresh();
    }
  }
});
command({ type: 'GET_JOB_STATE' });
scan();
