'use strict';

// Only this extension's records are listed. Never enumerate browser downloads.
const DownloadHistory = (() => {
  const get = id => document.getElementById(id);
  const dialog = get('historyDialog');
  const days = get('historyDays');
  const filters = get('historyFilters');
  const statusButtons = filters.querySelectorAll('button');
  const searchField = get('historySearchField');
  const search = get('historySearch');
  const list = get('historyList');
  const empty = get('historyEmpty');
  const notice = get('historyError');
  const confirm = get('historyConfirm');
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  let entries = [];
  let period = 0;
  let filter = 'all';
  let saving = false;
  let revision = 0;
  let trackedCount = 0;
  let shown = 0;
  const more = get('historyMore');
  const usage = get('historyUsage');
  const hasRecords = () => entries.length > 0 || trackedCount > 0;

  async function measure() {
    const ticket = revision;
    usage.hidden = true;
    if (!period) return;
    try {
      const bytes = await chrome.storage.local.getBytesInUse('downloadHistory');
      if (ticket !== revision) return;
      const size = bytes < 1_000 ? bytes + ' B' : bytes < 1_000_000 ?
        (bytes / 1_000).toFixed(1) + ' KB' : (bytes / 1_000_000).toFixed(2) + ' MB';
      usage.textContent = entries.length + ' of 1,000 results · ' + size;
      get('historyCapacity').value = entries.length;
      usage.hidden = false;
    } catch { /* Measuring space should never prevent access to history. */ }
  }

  function showError(message) {
    notice.textContent = message;
    notice.hidden = !message;
  }

  // Chrome can return cached existence before its disk check finishes.
  // Watch only IDs from this popup's results, last batch and visible history.
  const watched = new Set();
  const unavailable = new Set();
  const historyRows = new Map();
  function missing(id) {
    if (unavailable.has(id) || !(watched.has(id) || historyRows.has(id))) return;
    unavailable.add(id);
    for (const row of historyRows.get(id) || []) markUnavailable(row);
    if (watched.has(id)) dialog.dispatchEvent(new CustomEvent('downloadmissing', { detail: id }));
  }

  function markUnavailable(row) {
    const label = row.querySelector('.history-result');
    label.textContent = 'Unavailable';
    label.className = 'history-result unavailable';
    row.querySelector('button')?.remove();
  }

  async function showFile(id) {
    const [file] = await chrome.downloads.search({ id });
    if (file?.id !== id || !file.exists || file.state !== 'complete' ||
        (file.byExtensionId && file.byExtensionId !== chrome.runtime.id)) {
      missing(id);
      throw new Error('File unavailable.');
    }
    await chrome.downloads.show(id);
  }

  async function check(id) {
    try {
      const [file] = await chrome.downloads.search({ id });
      if (file?.id !== id || file.state !== 'complete' || file.exists === false ||
          (file.byExtensionId && file.byExtensionId !== chrome.runtime.id)) missing(id);
    } catch { /* An API error does not establish that the file was removed. */ }
  }

  // Keep disk probes bounded, including the initial render of a history page.
  // Queue displayed history before other watched IDs. A shared ZIP needs just one check.
  const queue = new Set();
  let draining = false, stopped = false;
  let batchTimer;
  function scheduleCheck(id) {
    if (stopped || unavailable.has(id)) return;
    queue.add(id);
    if (!document.hidden && !draining) {
      draining = true;
      batchTimer = setTimeout(drain, 0);
    }
  }
  async function drain() {
    if (document.hidden || stopped) {
      draining = false;
      return;
    }
    const batch = [];
    for (const id of queue) {
      if (!unavailable.has(id) && (watched.has(id) || historyRows.has(id))) batch.push(id);
      else queue.delete(id);
      if (batch.length === 4) break;
    }
    await Promise.all(batch.map(check));
    for (const id of batch) queue.delete(id);
    if (queue.size && !stopped) batchTimer = setTimeout(drain, 250);
    else draining = false;
  }

  function watch(ids, verified) {
    watched.clear();
    for (const id of ids) {
      if (!Number.isInteger(id) || id < 0 || watched.has(id)) continue;
      watched.add(id);
      if (!verified.has(id)) scheduleCheck(id);
    }
  }

  chrome.downloads.onChanged.addListener(change => {
    if (change.exists?.current === false) missing(change.id);
  });
  chrome.downloads.onErased.addListener(missing);
  // Browser disk checks are throttled to once per 10 seconds.
  function poll() {
    if (document.hidden || stopped || (!watched.size && !historyRows.size)) return;
    for (const id of historyRows.keys()) scheduleCheck(id);
    for (const id of watched) scheduleCheck(id);
  }
  const pollTimer = setInterval(poll, 11000);
  document.addEventListener('visibilitychange', poll);
  window.addEventListener('pagehide', () => {
    stopped = true;
    clearInterval(pollTimer);
    clearTimeout(batchTimer);
    queue.clear();
    document.removeEventListener('visibilitychange', poll);
  }, { once: true });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    if (!saving) ++revision;
    historyRows.clear();
    search.value = '';
  });

  function row(entry, previousIds) {
    const li = document.createElement('li');
    const details = document.createElement('div');
    const title = document.createElement('strong');
    const meta = document.createElement('span');
    const label = document.createElement('span');
    const saved = entry.status === 'saved';
    title.textContent = entry.filename || entry.title || 'Resource';
    const course = CourseFolder.parse(entry.courseName, false);
    meta.textContent = [course.code || entry.courseName, entry.archiveName ? 'ZIP' : '', date.format(entry.time)].filter(Boolean).join(' · ');
    meta.title = [entry.courseName, entry.archiveName].filter(Boolean).join(' · ');
    details.append(title, meta);
    label.className = 'history-result ' + (saved ? 'saved' : 'failed');
    label.textContent = saved ? 'Saved' : 'Failed';
    li.append(details, label);
    if (saved && Number.isInteger(entry.downloadId)) {
      const show = document.createElement('button');
      show.title = entry.archiveName ? 'Show ' + entry.archiveName + ' in folder' : 'Show in folder';
      show.setAttribute('aria-label', 'Show ' + title.textContent + ' in folder');
      show.className = 'icon';
      show.append(document.querySelector('#destination svg').cloneNode(true));
      show.onclick = async () => {
        try {
          await showFile(entry.downloadId);
          showError('');
        } catch {
          showError('File unavailable. Check your browser downloads.');
        }
      };
      li.append(show);
      const id = entry.downloadId;
      if (!historyRows.has(id)) {
        historyRows.set(id, []);
        if (!previousIds.has(id)) scheduleCheck(id);
      }
      historyRows.get(id).push(li);
      if (unavailable.has(id)) markUnavailable(li);
    }
    return li;
  }

  function render(append = false) {
    days.value = String(period);
    searchField.hidden = filters.hidden = !entries.length;
    get('historyClear').hidden = !hasRecords() || !confirm.hidden;
    // Filter retained records before paging. The query never leaves this dialog.
    const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const visible = entries.filter(entry => {
      if (filter !== 'all' && entry.status !== filter) return false;
      if (!terms.length) return true;
      for (const term of terms) if (!entry.searchText.includes(term)) return false;
      return true;
    });
    get('historyCount').hidden = !terms.length && filter === 'all';
    get('historyCount').textContent = visible.length + (visible.length === 1 ? ' result' : ' results');
    for (const button of statusButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
    }
    const previousIds = new Set(historyRows.keys());
    if (!append) {
      historyRows.clear();
      shown = 0;
      list.replaceChildren();
      list.scrollTop = 0;
    }
    const page = visible.slice(shown, shown + 30);
    list.append(...page.map(entry => row(entry, previousIds)));
    shown += page.length;
    more.hidden = shown >= visible.length;
    if (append) list.children[shown - page.length]?.scrollIntoView({ block: 'start' });
    list.hidden = !visible.length;
    empty.hidden = !list.hidden;
    empty.textContent = !period ? 'History is off. Choose a time period to enable it.' :
      terms.length ? 'No matches. Try another search or filter.' :
      entries.length ? 'No ' + filter + ' files.' : 'Your next downloads will appear here.';
  }

  async function load(message = { type: 'GET_HISTORY' }) {
    if (saving) return;
    const ticket = ++revision;
    saving = message.type !== 'GET_HISTORY';
    get('historyClose').disabled = saving;
    days.disabled = get('historyClear').disabled = true;
    confirm.hidden = true;
    showError('');
    try {
      const result = await chrome.runtime.sendMessage(message);
      if (ticket !== revision) return;
      if (!Array.isArray(result?.entries)) throw new Error();
      period = result.days;
      entries = result.entries.map(entry => ({
        ...entry,
        searchText: [entry.courseName, entry.title, entry.filename, entry.archiveName].join(' ').toLowerCase()
      }));
      trackedCount = result.trackedCount || 0;
      if (!entries.length) {
        filter = 'all';
        search.value = '';
      }
      render();
      if (saving) {
        dialog.dispatchEvent(new CustomEvent('historychange', {
          detail: { days: period, cleared: message.type === 'CLEAR_HISTORY' || !period }
        }));
      }
      measure();
    } catch {
      days.value = String(period);
      showError('Could not access local history. Reopen the extension and try again.');
    } finally {
      if (ticket === revision) saving = days.disabled = get('historyClear').disabled = get('historyClose').disabled = false;
    }
  }

  function ask(nextDays) {
    const clear = nextDays === undefined;
    days.value = String(period);
    get('confirmText').textContent = (clear ? 'Clear history and forget previously seen links?' :
      nextDays ? 'Delete records older than ' + nextDays + ' days?' : 'Turn history off and clear all records?') +
      ' Your files and browser downloads stay intact.';
    get('historyDelete').textContent = clear ? 'Clear history' : nextDays ? 'Change period' : 'Turn off';
    get('historyDelete').onclick = () => {
      load(clear ? { type: 'CLEAR_HISTORY' } : { type: 'SET_HISTORY', days: nextDays });
      get('historyClose').focus();
    };
    confirm.hidden = false;
    days.disabled = get('historyClear').hidden = true;
    get('historyKeep').focus();
  }

  days.onchange = () => {
    const value = Number(days.value);
    if (value < period && hasRecords()) ask(value);
    else load({ type: 'SET_HISTORY', days: value });
  };
  get('historyClear').onclick = () => ask();
  get('clear-history-search').onclick = () => {
    search.value = '';
    render();
    search.focus();
  };
  search.oninput = () => render();
  more.onclick = () => render(true);
  get('historyKeep').onclick = () => {
    confirm.hidden = true;
    days.disabled = get('historyClear').hidden = false;
    days.focus();
  };
  for (const button of statusButtons) {
    button.onclick = () => { filter = button.dataset.filter; render(); list.scrollTop = 0; };
  }
  const settingsDialog = get('settings');
  get('settingsClose').onclick = () => settingsDialog.close();
  get('historyClose').onclick = () => dialog.close();

  // Older Chromium builds ignore closedby. Only a full click outside the
  // bounds should dismiss, never a click on padding or a drag from inside.
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    for (const modal of document.querySelectorAll('dialog[closedby="any"]')) {
      let startedOutside = false;
      const outside = event => {
        if (event.target !== modal) return false;
        const { left, right, top, bottom } = modal.getBoundingClientRect();
        return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
      };
      modal.addEventListener('pointerdown', event => { startedOutside = outside(event); });
      modal.addEventListener('click', event => {
        if (startedOutside && outside(event) && !(modal === dialog && saving)) modal.close();
        startedOutside = false;
      });
    }
  }
  dialog.oncancel = event => { if (saving) event.preventDefault(); };
  get('historyButton').onclick = () => {
    filter = 'all';
    entries = [];
    list.replaceChildren();
    search.value = '';
    searchField.hidden = filters.hidden = list.hidden = more.hidden = usage.hidden = get('historyClear').hidden = confirm.hidden = true;
    empty.hidden = false;
    empty.textContent = 'Checking this device…';
    dialog.showModal();
    load();
  };
  return { watch, unavailable, showFile, refresh() { if (dialog.open && confirm.hidden && !saving) load(); } };
})();
