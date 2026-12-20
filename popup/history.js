'use strict';

// Only this extension's records are listed. Never enumerate browser downloads.
const DownloadHistory = (() => {
  const get = id => document.getElementById(id);
  const dialog = get('historyDialog');
  const days = get('historyDays');
  const filters = get('historyFilters');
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

  function showError(message) {
    notice.textContent = message;
    notice.hidden = !message;
  }

  function row(entry) {
    const li = document.createElement('li');
    const details = document.createElement('div');
    const title = document.createElement('strong');
    const meta = document.createElement('span');
    const label = document.createElement('span');
    const saved = entry.status === 'saved';
    title.textContent = entry.filename || entry.title || 'Resource';
    const course = CourseFolder.parse(entry.courseName, false);
    meta.textContent = [course.code || entry.courseName, date.format(entry.time)].filter(Boolean).join(' · ');
    meta.title = entry.courseName || '';
    details.append(title, meta);
    label.className = 'history-result ' + (saved ? 'saved' : 'failed');
    label.textContent = saved ? 'Saved' : 'Failed';
    li.append(details, label);
    if (saved && Number.isInteger(entry.downloadId)) {
      const show = document.createElement('button');
      show.title = 'Show in folder';
      show.setAttribute('aria-label', 'Show ' + title.textContent + ' in folder');
      show.className = 'icon';
      show.append(document.querySelector('#destination svg').cloneNode(true));
      show.onclick = async () => {
        try {
          const [file] = await chrome.downloads.search({ id: entry.downloadId });
          if (!file?.exists || file.state !== 'complete') throw new Error();
          await chrome.downloads.show(entry.downloadId);
          showError('');
        } catch {
          showError('File unavailable. Check your browser downloads.');
        }
      };
      li.append(show);
    }
    return li;
  }

  function render() {
    days.value = String(period);
    filters.hidden = !entries.length;
    get('historyClear').hidden = !entries.length || !confirm.hidden;
    const visible = entries.filter(entry => filter === 'all' || entry.status === filter);
    for (const button of filters.children) {
      button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
    }
    list.replaceChildren(...visible.map(row));
    list.hidden = !visible.length;
    empty.hidden = !list.hidden;
    empty.textContent = !period ? 'History is off. Choose a time period above to remember downloads and skip saved files.' :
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
      entries = result.entries;
      if (!entries.length) filter = 'all';
      render();
      if (saving) dialog.dispatchEvent(new CustomEvent('historychange', { detail: period }));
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
    get('confirmText').textContent = (clear ? 'Clear this extension’s history?' :
      nextDays ? 'Delete records older than ' + nextDays + ' days?' : 'Turn history off and clear all records?') +
      ' Saved files and browser downloads will stay untouched.';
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
    if (value < period && entries.length) ask(value);
    else load({ type: 'SET_HISTORY', days: value });
  };
  get('historyClear').onclick = () => ask();
  get('historyKeep').onclick = () => {
    confirm.hidden = true;
    days.disabled = get('historyClear').hidden = false;
    days.focus();
  };
  for (const button of filters.children) {
    button.onclick = () => { filter = button.dataset.filter; render(); list.scrollTop = 0; };
  }
  get('historyClose').onclick = () => dialog.close();
  dialog.oncancel = event => { if (saving) event.preventDefault(); };
  get('historyButton').onclick = () => {
    filter = 'all';
    entries = [];
    list.replaceChildren();
    filters.hidden = list.hidden = get('historyClear').hidden = confirm.hidden = true;
    empty.hidden = false;
    empty.textContent = 'Checking this device…';
    dialog.showModal();
    load();
  };
  return { refresh() { if (dialog.open && confirm.hidden) load(); } };
})();
