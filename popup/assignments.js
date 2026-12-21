'use strict';

// Moodle's grading status is independent of submission. Only allow known
// submission states to produce reminders, never a missing or ambiguous row.
const AssignmentStatus = (() => {
  function state(value = '') {
    switch (value.trim().toLowerCase().replace(/\.$/, '')) {
      case 'submitted for grading': case 'submissionstatussubmitted': return 'Submitted';
      case 'draft (not submitted)': case 'submissionstatusdraft': return 'Draft';
      case 'reopened': case 'submissionstatusreopened': return 'Reopened';
      case 'no submission': case 'no attempt': case 'submissionstatusnew':
      case 'no submissions have been made yet':
      case 'nothing submitted for this assignment':
      case 'nothing has been submitted for this assignment': return 'Not submitted';
      default: return 'Check in Moodle';
    }
  }

  // Overview timestamps are absolute. Older Moodle prints a profile-local
  // date. Support unambiguous English months and validate before converting.
  function deadline(value = '') {
    if (/^\d{10}$/.test(value)) return Number(value) * 1000;
    if (/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) {
      const day = new Date(value.slice(0, 10));
      if (Number.isFinite(+day) && day.toISOString().startsWith(value.slice(0, 10))) return Date.parse(value);
    }
    const match = /^(?:(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+)?(\d{1,2}) ([a-z]+) (\d{4}),? (\d{1,2}):(\d{2})(?:\s*([ap]m))?$/i.exec(value);
    if (!match) return NaN;
    const month = 'january february march april may june july august september october november december'.split(' ').indexOf(match[2].toLowerCase());
    const [, day, , year, hour, minute, period] = match;
    if (month < 0 || (period && (+hour < 1 || +hour > 12))) return NaN;
    const hours = period ? hour % 12 + (/pm/i.test(period) ? 12 : 0) : +hour;
    const date = new Date(+year, month, +day, hours, +minute);
    return date.getMonth() === month && date.getDate() === +day && date.getHours() === hours &&
      date.getMinutes() === +minute ? +date : NaN;
  }

  function describe(item, now) {
    const status = state(item.status);
    const due = deadline(item.due);
    const remaining = due - now;
    const pending = ['Not submitted', 'Reopened', 'Draft'].includes(status);
    const soon = pending && remaining > 0 && remaining <= 48 * 3600000;
    const rank = soon ? 0 : status === 'Submitted' ? 3 : remaining <= 0 ? 2 : 1;
    return { ...item, status, due, soon, rank };
  }
  function format(due) {
    return Number.isFinite(due) ? 'Due ' + new Date(due).toLocaleString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    }) : 'Check date in Moodle';
  }
  return { describe, deadline, state, format };
})();

function assignmentPanel() {
  const button = document.querySelector('#assignments');
  const dialog = document.querySelector('#assignmentDialog');
  const list = document.querySelector('#assignmentList');
  const summary = document.querySelector('#assignmentSummary');
  let generation = 0;
  let timer;

  function clear() {
    generation++;
    clearInterval(timer);
    button.hidden = true;
    dialog.close();
    list.replaceChildren();
  }

  function render(items, loading) {
    const now = Date.now();
    const rows = items.map(item => AssignmentStatus.describe(item, now))
      .sort((a, b) => a.rank - b.rank || (a.due || Infinity) - (b.due || Infinity));
    const soon = rows.filter(row => row.soon).length;
    const submitted = rows.filter(row => row.status === 'Submitted').length;
    const unknown = rows.some(row => row.status === 'Check in Moodle');
    button.hidden = false;
    button.classList.toggle('urgent', !!soon);
    document.querySelector('#assignmentCount').textContent = rows.length;
    document.querySelector('#assignmentHint').textContent = loading ? 'Checking…' : soon ? soon + ' due soon' :
      submitted === rows.length ? 'All submitted' : unknown ? 'Check status' : 'View dates';
    summary.textContent = loading ? 'Checking Moodle…' : soon ? soon + ' due within 48 hours' :
      submitted === rows.length ? 'All submitted' : unknown ? 'Some statuses need checking in Moodle' : 'No pending work due within 48 hours';
    const previous = list.querySelector('details');
    const done = document.createElement('details');
    done.open = previous?.open ?? (submitted === rows.length);
    const label = document.createElement('summary');
    label.textContent = 'Submitted (' + submitted + ')';
    done.append(label);
    const focus = document.activeElement?.href;
    const summaryFocus = document.activeElement === previous?.firstElementChild;
    list.replaceChildren();
    let target;
    for (const row of rows) {
      const link = document.createElement('a');
      link.href = row.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      if (link.href === focus) target = link;
      link.classList.toggle('soon', row.soon);
      const title = document.createElement('strong');
      title.textContent = row.title || 'Assignment';
      const meta = document.createElement('span');
      const date = AssignmentStatus.format(row.due);
      const status = loading && row.status === 'Check in Moodle' ? 'Checking…' : row.status;
      meta.textContent = status + ' · ' + date;
      if (row.course) {
        const course = document.createElement('small');
        course.textContent = row.course;
        link.append(course);
      }
      link.append(title, meta);
      (row.status === 'Submitted' ? done : list).append(link);
    }
    if (submitted) list.append(done);
    if (summaryFocus) label.focus({ preventScroll: true });
    target?.focus({ preventScroll: true });
  }

  async function show(payload, tab, site) {
    const token = generation;
    const courses = payload.courses || [payload];
    const items = new Map();
    const ids = new Set();
    for (const course of courses) {
      for (const item of course.assignments || []) {
        const url = MoodleSites.detect(item.url);
        if (url?.origin !== site.origin || !/\/mod\/assign\/view\.php$/.test(url.pathname) ||
            !/^\?id=[1-9]\d*$/.test(url.search)) continue;
        if (course.assignmentCourseId) ids.add(course.assignmentCourseId);
        items.set(item.url, { ...item, course: payload.courses ? course.courseName : '' });
      }
    }
    if (!items.size) return;
    if (payload.single) {
      const item = items.values().next().value;
      document.querySelector('#course-name').textContent = item.title;
      const refresh = () => {
        const row = AssignmentStatus.describe(item, Date.now());
        document.querySelector('#empty-title').textContent = row.status + (row.soon ? ' · Due within 48 hours' : '');
        document.querySelector('#empty-detail').textContent = AssignmentStatus.format(row.due) +
          (Number.isFinite(row.due) ? ' (device time)' : '');
      };
      refresh();
      timer = setInterval(refresh, 60000);
      return;
    }
    if (ids.size) {
      render([...items.values()], true);
      try {
        const [result] = await chrome.scripting.executeScript({
          target: { tabId: tab.id }, func: scanMoodlePageInTab,
          args: [site.origin, { page: site.href, ids: [...ids] }]
        });
        if (token !== generation) return;
        for (const row of result?.result || []) {
          const item = items.get(row.url);
          if (!item) continue;
          item.status = row.status;
          item.due = row.due;
        }
      } catch { /* Session expired, unsupported overview or tab changed. Stay quiet. */ }
    }
    if (token !== generation) return;
    const rows = [...items.values()];
    render(rows, false);
    // Update only when a deadline crosses a boundary, preserving keyboard focus.
    let last = Date.now();
    timer = setInterval(() => {
      const now = Date.now();
      if (rows.some(item => AssignmentStatus.describe(item, now).soon !==
        AssignmentStatus.describe(item, last).soon)) render(rows, false);
      last = now;
    }, 60000);
  }

  button.onclick = () => dialog.showModal();
  document.querySelector('#assignmentClose').onclick = () => dialog.close();
  return { clear, show };
}
