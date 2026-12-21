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
    const past = pending && remaining <= 0;
    const rank = soon ? 0 : status === 'Submitted' ? 4 : past ? 2 : pending ? 1 : 3;
    let timing = '';
    if (soon) {
      const minutes = Math.ceil(remaining / 60000);
      const hours = Math.floor(minutes / 60);
      timing = 'Due in ' + [hours && hours + 'h', minutes % 60 && minutes % 60 + 'm'].filter(Boolean).join(' ');
    } else if (past) timing = 'Past due';
    return { ...item, status, due, soon, past, rank, timing };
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
    const past = rows.filter(row => row.past).length;
    const unknown = rows.filter(row => row.status === 'Check in Moodle').length;
    const pending = rows.length - submitted - unknown - past - soon;
    button.hidden = false;
    button.classList.toggle('urgent', !!soon);
    document.querySelector('#assignmentCount').textContent = '(' + rows.length + ')';
    document.querySelector('#assignmentHint').textContent = loading ? 'Checking…' : soon ? soon + ' due soon' :
      past ? past + ' past due' : submitted === rows.length ? 'All submitted' :
        pending ? pending + ' pending' : 'Check status';
    summary.textContent = loading ? 'Checking Moodle…' : [
      soon && soon + ' due within 48 hours',
      past && past + ' past due',
      pending && pending + ' pending',
      unknown && unknown + ' to check',
      submitted && submitted + ' submitted'
    ].filter(Boolean).join(' · ');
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
      const state = document.createElement('span');
      state.className = 'assignment-state';
      const status = loading && row.status === 'Check in Moodle' ? 'Checking…' : row.status;
      state.textContent = [row.timing, status].filter(Boolean).join(' · ');
      link.classList.toggle('past', row.past);
      const date = document.createElement('small');
      date.textContent = AssignmentStatus.format(row.due);
      const arrow = document.querySelector('#assignmentArrow').content.cloneNode(true);
      if (row.course) {
        const course = document.createElement('small');
        course.textContent = row.course;
        link.append(course);
      }
      link.append(title, arrow);
      if (row.status !== 'Submitted') link.append(state);
      link.append(date);
      link.setAttribute('aria-label', [row.course, title.textContent, state.textContent,
        date.textContent, 'Open in Moodle in a new tab'].filter(Boolean).join(', '));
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
        document.querySelector('#empty-title').textContent = row.status + (row.timing ? ' · ' + row.timing : '');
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
    // Refresh the countdown only when its displayed value changes.
    let last = Date.now();
    timer = setInterval(() => {
      const now = Date.now();
      if (rows.some(item => AssignmentStatus.describe(item, now).timing !==
        AssignmentStatus.describe(item, last).timing)) render(rows, false);
      last = now;
    }, 60000);
  }

  button.onclick = () => dialog.showModal();
  document.querySelector('#assignmentClose').onclick = () => dialog.close();
  return { clear, show };
}
