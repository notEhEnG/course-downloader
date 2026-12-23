'use strict';

// Moodle's grading status is independent of submission. Only allow known
// submission states to produce reminders, never a missing or ambiguous row.
const AssignmentStatus = (() => {
  function state(value = '') {
    switch (value.trim().toLowerCase().replace(/\.$/, '')) {
      // mod_assign strings in Moodle's ms language pack.
      case 'diserah untuk digredkan':
      case 'submitted for grading': case 'submissionstatussubmitted': return 'Submitted';
      case 'draf (tidak diserah)':
      case 'draft (not submitted)': case 'submissionstatusdraft': return 'Draft';
      case 'dibuka semula':
      case 'reopened': case 'submissionstatusreopened': return 'Reopened';
      case 'tiada serahan': case 'tiada percubaan':
      case 'tiada serahan telah dilakukan untuk tugasan ini':
      case 'no submission': case 'no attempt': case 'submissionstatusnew':
      case 'no submissions have been made yet':
      case 'nothing submitted for this assignment':
      case 'nothing has been submitted for this assignment': return 'Not submitted';
      default: return 'Check in Moodle';
    }
  }

  const months = [
    'january januari jan', 'february februari feb', 'march mac mar', 'april apr',
    'may mei', 'june jun', 'july julai jul', 'august ogos aug ogo',
    'september sept sep', 'october oktober oct okt', 'november nov', 'december disember dec dis'
  ].map(names => names.split(' '));

  // Overview timestamps are absolute. Older Moodle prints a profile-local
  // date. Support unambiguous English and Malay months and validate before converting.
  // Keep date-only values for display. Without a time Moodle cannot tell us
  // whether the 48-hour window has started or the deadline has passed.
  const dateFields = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' };
  const dayFormat = new Intl.DateTimeFormat('en-GB', dateFields);
  const deadlineFormat = new Intl.DateTimeFormat('en-GB', { ...dateFields, hour: '2-digit', minute: '2-digit' });

  function localDate(value) {
    const dateText = value.replace(/^(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?|Isn(?:in)?|Sel(?:asa)?|Rab(?:u)?|Kha(?:mis)?|Jum(?:aat)?|Sab(?:tu)?|Aha(?:d)?|Ahd)\.?,? /i, '');
    const match = /^(?:(\d{1,2}) ([a-z]+)\.?|([a-z]+)\.? (\d{1,2}),?) (\d{4})(?:,? (?:pada )?(\d{1,2}):(\d{2})(?:\s*([ap](?:m|\.m\.)|pg|ptg))?)?$/i.exec(dateText);
    if (!match) return null;
    const [, dayFirst, monthLast, monthFirst, dayLast, year, hour, minute, period] = match;
    const day = Number(dayFirst || dayLast);
    const name = (monthLast || monthFirst).toLowerCase();
    const month = months.findIndex(names => names.includes(name));
    if (month < 0 || (period && (+hour < 1 || +hour > 12))) return null;
    const hours = period ? hour % 12 + (/^(?:pm|p\.m\.|ptg)$/i.test(period) ? 12 : 0) : Number(hour ?? 0);
    const minutes = Number(minute ?? 0);
    const date = new Date(+year, month, day, hours, minutes);
    if (date.getFullYear() !== +year || date.getMonth() !== month || date.getDate() !== day ||
        date.getHours() !== hours || date.getMinutes() !== minutes) return null;
    if (hour === undefined) return { day: dayFormat.format(date) };
    return { timestamp: +date };
  }

  function deadline(value = '') {
    value = String(value ?? '').trim().replace(/\s+/g, ' ');
    if (/^\d{10}$/.test(value)) return Number(value) * 1000;
    if (/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) {
      const day = new Date(value.slice(0, 10));
      if (Number.isFinite(+day) && day.toISOString().startsWith(value.slice(0, 10))) return Date.parse(value);
    }
    return localDate(value)?.timestamp ?? NaN;
  }

  function dateOnly(value) {
    return localDate(String(value ?? '').trim().replace(/\s+/g, ' '))?.day;
  }

  function describe(item, now, checking = false) {
    const status = checking ? 'Checking' : state(item.status);
    const due = deadline(item.due);
    const remaining = due - now;
    const pending = ['Not submitted', 'Reopened', 'Draft'].includes(status);
    const soon = pending && remaining > 0 && remaining <= 48 * 3600000;
    const past = pending && remaining <= 0;
    const group = checking ? 'checking' : !pending ? (status === 'Submitted' ? 'submitted' : 'unknown') :
      soon ? 'soon' : past ? 'past' : Number.isFinite(due) ? 'upcoming' : 'undated';
    const old = past && -remaining > 14 * 86400000;
    const near = group === 'upcoming' && remaining <= 7 * 86400000;
    const rank = ['soon', 'past', 'upcoming', 'undated', 'checking', 'unknown', 'submitted'].indexOf(group);
    // A precise future deadline is still useful when Moodle doesn't expose
    // submission status. Keep it separate from pending counts and alerts.
    const unconfirmed = group === 'unknown' && remaining > 0;
    let timing = '';
    if (soon || (unconfirmed && remaining <= 48 * 3600000)) {
      const minutes = Math.ceil(remaining / 60000);
      const hours = Math.floor(minutes / 60);
      const duration = [hours && hours + 'h', minutes % 60 && minutes % 60 + 'm'].filter(Boolean).join(' ');
      timing = unconfirmed ? 'Due in ' + duration : duration + ' left';
    } else if (group === 'upcoming' || unconfirmed) {
      const duration = Math.floor(remaining / 86400000) + ' days';
      timing = unconfirmed ? 'Due in ' + duration : duration + ' left';
    } else if (past) {
      const days = Math.floor(-remaining / 86400000);
      timing = days ? days + (days === 1 ? ' day' : ' days') + ' overdue' : 'Past due';
    }
    const day = Number.isFinite(due) ? undefined : dateOnly(item.due);
    return { ...item, status, due, day, soon, near, past, old, pending, rank, timing, group };
  }
  function compare(a, b) {
    if (a.rank !== b.rank) return a.rank - b.rank;
    const left = Number.isFinite(a.due) ? a.due : Infinity;
    const right = Number.isFinite(b.due) ? b.due : Infinity;
    if (a.past && b.past) return right - left;
    return left === right ? 0 : left - right;
  }

  function format(due, day) {
    if (day) return 'Due ' + day + ' · Check time in Moodle';
    return Number.isFinite(due) ? 'Due ' + deadlineFormat.format(due) : 'Check date in Moodle';
  }
  // Order entire sections, never pairs of items with different cutoffs.
  function groupRows(rows, dashboard = false) {
    const groups = new Map();
    for (const row of [...rows].sort(compare)) {
      if (!groups.has(row.group)) groups.set(row.group, []);
      groups.get(row.group).push(row);
    }
    const past = groups.get('past');
    if (dashboard && groups.has('upcoming') && past?.every(row => row.old)) {
      const order = ['soon', 'upcoming', 'past', 'undated', 'checking', 'unknown', 'submitted'];
      return new Map(order.filter(key => groups.has(key)).map(key => [key, groups.get(key)]));
    }
    return groups;
  }

  function pendingHeading(groups) {
    return [['soon', 'due soon'], ['upcoming', 'upcoming'], ['past', 'past due'], ['undated', 'time unconfirmed']]
      .filter(([key]) => groups.has(key))
      .map(([key, label]) => groups.get(key).length + ' ' + label).join(' · ');
  }

  function coursePriorities(rows) {
    const result = new Map();
    for (const row of rows) {
      if (!row.course) continue;
      if (row.soon) result.set(row.course, 'soon');
      else if (row.past && !result.has(row.course)) result.set(row.course, 'past');
    }
    return result;
  }

  return { describe, deadline, state, format, compare, dateOnly, groupRows, pendingHeading, coursePriorities };
})();

function assignmentPanel() {
  const button = document.querySelector('#assignments');
  const dialog = document.querySelector('#assignmentDialog');
  const list = document.querySelector('#assignmentList');
  const summary = document.querySelector('#assignmentSummary');
  const nav = document.querySelector('#courseViews');
  const board = document.querySelector('#assignmentBoard');
  const tasks = document.querySelector('#viewAssignments');
  const files = document.querySelector('#viewFiles');
  const total = document.querySelector('#assignmentTotal');
  const fileTotal = document.querySelector('#fileTotal');
  const scanBar = document.querySelector('#courseScan');
  const waitingFiles = document.querySelector('#waitingFiles');
  const filters = document.querySelector('#courseFilters');
  const courseCode = document.querySelector('#course-code');
  const courseHeading = document.querySelector('#course-name');
  const courseSection = document.querySelector('#section');
  const courseWarning = document.querySelector('#courseWarning');
  const boardNote = document.querySelector('#boardNote');
  const courseChips = new Map();
  let currentCourse = null;
  let currentRows = [];
  const streaming = new Map();
  const icons = new Map(Array.from(document.querySelector('#assignmentIcons').content.children,
    svg => [svg.dataset.icon, svg]));
  const icon = name => icons.get(name).cloneNode(true);
  // Reuse the clock outline so pending and submitted icons have the same footprint.
  const pendingIcon = icon('clock');
  pendingIcon.dataset.icon = 'pending';
  pendingIcon.querySelector('path').remove();
  const sections = {
    soon: ['Due soon', 'clock'], past: ['Past due', 'late'], upcoming: ['Upcoming', 'date'],
    undated: ['Time unconfirmed', 'question'], unknown: ['Check in Moodle', 'question'],
    submitted: ['Submitted', 'check'], checking: ['Checking submissions', 'clock']
  };
  let dashboard;
  let lastPage;
  let fileView = false;
  let heading = '';
  let generation = 0;
  let timer;
  let pendingPaint;

  function sync() {
    if (nav.hidden) return;
    tasks.ariaPressed = String(!fileView);
    files.ariaPressed = String(fileView);
    board.hidden = fileView;
    waitingFiles.hidden = !fileView || !document.body.classList.contains('checking-courses');
    document.body.classList.toggle('assignment-view', !fileView);
    if (!dashboard) return;
    const count = dashboard.courses.reduce((sum, course) => sum + course.items.length, 0);
    courseCode.textContent = 'My courses';
    courseSection.textContent = dashboard.courses.length + ' on this page';
    const title = courseHeading;
    const missing = dashboard.courses.filter(course => course.unavailable).length;
    const fileHeading = count + (count === 1 ? ' file found' : ' files found') +
      (missing ? ' · ' + missing + ' unavailable' : '');
    const next = fileView ? fileHeading : heading;
    if (next !== title.textContent) title.textContent = next;
    title.title = title.textContent;
    fileTotal.textContent = count;
  }

  tasks.onclick = () => { fileView = false; sync(); };
  files.onclick = () => { fileView = true; sync(); };

  function clear() {
    generation++;
    clearInterval(timer);
    cancelAnimationFrame(pendingPaint);
    dashboard = null;
    currentCourse = null;
    currentRows = [];
    streaming.clear();
    courseChips.clear();
    filters.hidden = true;
    filters.replaceChildren();
    nav.hidden = board.hidden = button.hidden = scanBar.hidden = waitingFiles.hidden = true;
    document.body.classList.remove('assignment-view');
    dialog.close();
    dialog.querySelector('.assignment-note').before(list);
    list.replaceChildren();
    list.removeAttribute('aria-busy');
    list.scrollTop = 0;
  }

  function message(title, detail) {
    const empty = document.createElement('div');
    empty.className = 'assignment-empty';
    const lead = document.createElement('strong');
    lead.textContent = title;
    empty.append(icon('date'), lead, detail);
    list.replaceChildren(empty);
  }

  function selectPage(site) {
    if (lastPage !== site.href) fileView = false;
    lastPage = site.href;
  }

  function showIssues(courses) {
    const warning = courseWarning;
    const problems = courses.filter(c => c.unavailable || c.statusFailure);
    warning.hidden = !problems.length;
    const details = warning.querySelector('details');
    details.open = false;
    const list = warning.querySelector('ul');
    list.replaceChildren();
    if (!problems.length) return;

    const labels = {
      access: 'Access denied', login: 'Sign in again', busy: 'Server busy. Wait before retrying',
      server: 'Server error', timeout: 'Timed out', network: 'Connection interrupted',
      redirect: 'Course redirected', format: 'Unreadable page', status: 'Status unavailable',
      unavailable: 'Course unavailable'
    };
    const reasons = new Set();
    for (const course of problems) {
      const code = course.failure || course.statusFailure;
      const reason = Object.hasOwn(labels, code) ? code : 'unavailable';
      reasons.add(reason);
      const entry = document.createElement('li');
      const name = document.createElement('strong');
      name.textContent = course.courseName;
      name.title = course.courseName;
      entry.append(name, labels[reason]);
      list.append(entry);
    }
    const count = problems.length;
    const what = problems.every(c => c.unavailable) ? ' unavailable' : ' incomplete';
    const common = reasons.has('login') ? 'login' : reasons.has('busy') ? 'busy' :
      reasons.size === 1 ? [...reasons][0] : null;
    warning.querySelector('summary').textContent = count + (count === 1 ? ' course' : ' courses') +
      what + (common && common !== 'unavailable' ? ' · ' + labels[common] : '');
  }

  function startDashboard(payload) {
    streaming.clear();
    dashboard = payload;
    cancelAnimationFrame(pendingPaint);
    list.removeAttribute('aria-busy');
    scanBar.hidden = true;
    setTotal(0, 0, 0);
    showIssues(payload.courses);
    nav.hidden = false;
    boardNote.before(list);
    heading = 'Checking assignments…';
    sync();
  }

  function setTotal(count, soon, past, pending = 0) {
    const priority = soon ? 'soon' : past ? 'past' : '';
    tasks.dataset.priority = priority;
    total.textContent = pending || count;
    if (priority) total.prepend(icon(soon ? 'clock' : 'late'));
    const description = [pending && pending + ' pending', count + ' total',
      soon && soon + ' due soon', past && past + ' past due'].filter(Boolean).join(', ');
    tasks.title = 'Assignments, ' + description;
    tasks.setAttribute('aria-label', tasks.title);
  }

  // Course identities live only for the current scan. Different sections can
  // have the same code, so filter by the course object rather than its label.
  function buildFilters(items) {
    const counts = new Map();
    for (const { course } of items) counts.set(course, (counts.get(course) || 0) + 1);
    if (counts.size < 2) return;
    const choices = [[null, items.length], ...counts];
    const labels = new Set();
    for (const [course, count] of choices) {
      const chip = document.createElement('button');
      const code = course?.code;
      const repeated = code && choices.some(([other]) => other !== course && other?.code === code);
      const base = !course ? 'All' : repeated && course.section ? code + '-' + course.section : code || course.name;
      let label = base;
      for (let n = 2; labels.has(label); n++) label = base + ' (' + n + ')';
      labels.add(label);
      if (course && label !== (code || course.name)) {
        course.displayCode = code ? label : '';
        course.label = code && course.name !== code ? label + ' · ' + course.name : label;
      }
      const caption = document.createElement('span');
      caption.textContent = label;
      chip.append(caption, ' (' + count + ')');
      chip.title = (course?.label || 'All courses') + ' · ' + count + (count === 1 ? ' assignment' : ' assignments');
      if (course) courseChips.set(course, { chip, label: chip.title });
      chip.setAttribute('aria-label', chip.title);
      chip.setAttribute('aria-controls', list.id);
      chip.ariaPressed = String(!course);
      chip.tabIndex = course ? -1 : 0;
      chip.onclick = () => {
        for (const option of filters.children) {
          option.ariaPressed = String(option === chip);
          option.tabIndex = option === chip ? 0 : -1;
        }
        chip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        if (course === currentCourse) return;
        currentCourse = course;
        // Keep the heading and tab counts global, including overdue work in other courses.
        if (list.getAttribute('aria-busy') !== 'true') renderList(true);
      };
      filters.append(chip);
    }
    filters.hidden = false;
    filters.scrollLeft = 0;
  }

  function updateFilterEdges() {
    const left = filters.scrollLeft;
    filters.classList.toggle('fade-left', left > 1);
    filters.classList.toggle('fade-right', left + filters.clientWidth < filters.scrollWidth - 1);
  }

  filters.addEventListener('scroll', updateFilterEdges, { passive: true });
  new ResizeObserver(updateFilterEdges).observe(filters);

  // Horizontal trackpad gestures work natively. Let a mouse wheel move
  // along the same row without intercepting zoom or scrolling at the ends.
  filters.addEventListener('wheel', event => {
    if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY) return;
    const before = filters.scrollLeft;
    filters.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? filters.clientWidth : 1);
    if (before !== filters.scrollLeft) event.preventDefault();
  }, { passive: false });

  filters.onkeydown = event => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const buttons = [...filters.children];
    const index = buttons.indexOf(event.target);
    if (index < 0) return;
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    const chip = buttons[(next + buttons.length) % buttons.length];
    chip.focus({ preventScroll: true });
    chip.click();
  };

  function card(row) {
    const link = document.createElement('a');
    link.href = row.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = row.group;
    link.classList.toggle('near', row.near);
    const title = document.createElement('strong');
    title.textContent = row.title || 'Assignment';
    title.title = title.textContent;
    const status = row.status;
    const state = document.createElement('span');
    state.className = 'assignment-state';
    state.classList.toggle('incomplete', status === 'Draft' || status === 'Reopened');
    state.append(row.pending ? pendingIcon.cloneNode(true) : icon(sections[row.group][1]), status);
    const date = document.createElement('small');
    const due = AssignmentStatus.format(row.due, row.day);
    date.append(icon('date'), due);
    if (row.course) {
      const course = document.createElement('span');
      course.className = 'assignment-course';
      course.title = row.course.label;
      if (row.course.code) {
        const code = document.createElement('span');
        code.className = 'assignment-code';
        code.textContent = row.course.displayCode || row.course.code;
        course.append(code);
      }
      if (row.course.name && row.course.name !== row.course.code) {
        const name = document.createElement('span');
        name.className = 'assignment-name';
        name.textContent = row.course.code ? row.course.name : row.course.label;
        course.append(name);
      }
      link.append(course);
    }
    const open = document.createElement('span');
    open.className = 'assignment-open';
    open.append(icon('arrow'));
    link.append(title, open);
    const meta = document.createElement('div');
    meta.className = 'assignment-meta';
    meta.append(state, date);
    link.append(meta);
    if (row.timing) {
      const remaining = document.createElement('span');
      remaining.className = 'time-left';
      remaining.append(icon(row.past ? 'late' : 'clock'), row.timing);
      link.append(remaining);
    }
    link.setAttribute('aria-label', [row.course?.label, title.textContent, status, row.timing, due,
      'Open in Moodle in a new tab'].filter(Boolean).join(', '));
    return link;
  }

  function render(items, loading) {
    const now = Date.now();
    const rows = items.map(item => AssignmentStatus.describe(item, now));
    const groups = AssignmentStatus.groupRows(rows, true);
    const soon = groups.get('soon')?.length || 0;
    const past = groups.get('past')?.length || 0;
    const submitted = groups.get('submitted')?.length || 0;
    const unknown = groups.get('unknown')?.length || 0;
    const pending = rows.length - submitted - unknown;
    const incomplete = dashboard?.courses.some(course => course.unavailable);
    const next = groups.get('upcoming')?.[0].timing;
    heading = loading ? 'Checking assignments…' : pending ? AssignmentStatus.pendingHeading(groups) :
      unknown ? unknown + ' to check in Moodle' : incomplete ? 'Partial results' : 'All submitted';
    button.hidden = !!dashboard;
    if (dashboard) {
      setTotal(rows.length, soon, past, pending);
      const priorities = AssignmentStatus.coursePriorities(rows);
      for (const [course, { chip, label }] of courseChips) {
        const priority = priorities.get(course);
        chip.dataset.priority = priority || '';
        chip.title = priority ? label + ' · ' + sections[priority][0] : label;
        chip.setAttribute('aria-label', chip.title);
      }
      // Priority dots can change the scrollable width without resizing the strip.
      if (courseChips.size) updateFilterEdges();
    }
    button.classList.toggle('urgent', !!soon);
    button.classList.toggle('overdue', !soon && !!past);
    document.querySelector('#assignmentCount').textContent = '(' + rows.length + ')';
    document.querySelector('#assignmentHint').textContent = loading ? 'Checking…' : soon ? soon + ' due soon' :
      past ? past + ' past due' : submitted === rows.length ? 'All submitted' :
        next ? 'Next · ' + next : pending ? pending + ' pending' : 'Check status';
    summary.textContent = loading ? 'Checking Moodle…' : [
      soon && soon + ' due within 48 hours',
      past && past + ' past due',
      pending > soon + past && (pending - soon - past) + ' pending',
      unknown && unknown + ' unconfirmed',
      submitted && submitted + ' submitted'
    ].filter(Boolean).join(' · ');
    sync();
    list.setAttribute('aria-busy', String(loading));
    if (loading) {
      message('Checking submission status…', 'Waiting for Moodle.');
      return;
    }
    currentRows = rows;
    renderList(false, groups);
  }

  function renderList(resetScroll, groups) {
    if (currentCourse || !groups) {
      const visible = currentCourse ? currentRows.filter(row => row.course === currentCourse) : currentRows;
      groups = AssignmentStatus.groupRows(visible, true);
    }
    // One list serves both the course dialog and the inline dashboard.
    // Keep expanded groups, scroll position and keyboard focus across countdown updates.
    const open = new Map([...list.querySelectorAll('details')].map(el => [el.dataset.group, el.open]));
    const focused = document.activeElement;
    const top = resetScroll ? 0 : list.scrollTop;
    const fragment = document.createDocumentFragment();
    let target;
    for (const [key, entries] of groups) {
      const [label, symbol] = sections[key];
      const group = document.createElement('details');
      group.dataset.group = key;
      group.open = open.get(key) ?? (key !== 'submitted');
      const toggle = document.createElement('summary');
      const count = document.createElement('span');
      count.textContent = entries.length;
      toggle.append(icon(symbol), label, count, icon('chevron'));
      if (focused?.tagName === 'SUMMARY' && focused.parentElement.dataset.group === key) target = toggle;
      group.append(toggle);
      for (const row of entries) {
        const link = card(row);
        if (row.url === focused?.href) target = link;
        group.append(link);
      }
      fragment.append(group);
    }
    list.replaceChildren(fragment);
    list.scrollTop = top;
    target?.focus({ preventScroll: true });
  }

  function applyStatus(item, status, due) {
    item.status = status;
    // A blank or theme-specific index date must not erase the course deadline.
    if (Number.isFinite(AssignmentStatus.deadline(due)) ||
        (AssignmentStatus.dateOnly(due) && !Number.isFinite(AssignmentStatus.deadline(item.due)))) {
      item.due = due;
    }
  }

  function collect(courses, site) {
    const items = new Map();
    for (const course of courses) {
      if (!course.assignments?.length) continue;
      const info = CourseFolder.parse(course.courseName, site.origin === MoodleSites.primary);
      const name = [info.code, info.name !== info.code && info.name].filter(Boolean).join(' · ');
      const subject = course.courseName ? { ...info, label: name, key: course.courseKey } : null;
      for (const item of course.assignments) {
        const url = MoodleSites.detect(item.url);
        if (url?.origin !== site.origin || !/\/mod\/assign\/view\.php$/.test(url.pathname) ||
            !/^\?id=[1-9]\d*$/.test(url.search)) continue;
        const entry = { ...item, course: subject };
        if (item.indexDue) applyStatus(entry, item.status, item.indexDue);
        items.set(item.url, entry);
      }
    }
    return items;
  }

  // A partial scan never declares all work submitted. The final result
  // rebuilds the filters in portal order, even if progress messages were lost.
  function progress({ checked, total: courseCount, course, retrying, checking, opened }, site, firstMessage) {
    if (firstMessage) {
      courseHeading.title = '';
      nav.hidden = board.hidden = false;
      courseWarning.hidden = true;
      boardNote.before(list);
      list.setAttribute('aria-busy', 'true');
      selectPage(site);
      courseCode.textContent = 'My courses';
      courseHeading.textContent = 'Checking courses';
      courseSection.textContent = '';
      total.replaceChildren();
      fileTotal.replaceChildren();
      tasks.removeAttribute('aria-label');
      tasks.removeAttribute('title');
      delete tasks.dataset.priority;
      // Joining a preload can deliver usable rows in the first message.
      if (!course?.assignments?.length) message('Finding assignments', 'Deadlines will appear as courses are checked.');
      sync();
    }
    if (courseCount) {
      const count = Math.max(checked, firstMessage ? 0 : scanBar.value);
      courseSection.textContent = !count && opened ?
        opened + ' of ' + courseCount + ' opened' : count + ' of ' + courseCount + ' checked';
      if (retrying) courseHeading.textContent = 'Retrying missing courses';
      scanBar.max = courseCount;
      scanBar.value = count;
      scanBar.hidden = false;
      if (course?.assignments?.length) {
        const now = Date.now();
        const items = collect([course], site);
        const first = !currentRows.length;
        for (const item of items.values()) {
          // A late discovery must never downgrade a completed status.
          if (checking && streaming.has(item.url)) continue;
          streaming.set(item.url, AssignmentStatus.describe(item, now, checking));
        }
        currentRows = [...streaming.values()];
        // Show the first result immediately. Coalesce subsequent responses.
        if (first) renderList(false);
        else {
          cancelAnimationFrame(pendingPaint);
          pendingPaint = requestAnimationFrame(() => renderList(false));
        }
      }
    }
  }

  async function show(payload, tab, site, refreshScan = false, onCooldown) {
    const token = generation;
    if (payload.courses) {
      selectPage(site);
      startDashboard(payload);
    } else lastPage = null;
    const courses = payload.courses || [payload];
    const items = collect(courses, site);
    if (!items.size) {
      if (dashboard) {
        const partial = courses.some(c => c.unavailable);
        heading = partial ? 'Partial results' : 'Assignment overview';
        message(partial ? 'Some courses could not be checked' : courses.length ? 'No assignments on this page' : 'No courses on this page',
          partial ? 'Expand the notice above for details.' : courses.length ? 'Open Course files to browse your materials.' :
            'Change your Moodle filters or wait for course cards, then rescan.');
        sync();
      }
      return;
    }
    if (payload.single) {
      const item = items.values().next().value;
      courseHeading.textContent = item.title;
      const refresh = () => {
        const row = AssignmentStatus.describe(item, Date.now());
        document.querySelector('#empty-title').textContent = row.status + (row.timing ? ' · ' + row.timing : '');
        document.querySelector('#empty-detail').textContent = AssignmentStatus.format(row.due, row.day) +
          (Number.isFinite(row.due) ? ' (device time)' : '');
      };
      refresh();
      timer = setInterval(refresh, 60000);
      return;
    }
    if (dashboard) buildFilters([...items.values()]);
    if (payload.assignmentCourseId) {
      render([...items.values()], true);
      try {
        const [result] = await chrome.scripting.executeScript({
          target: { tabId: tab.id }, func: scanMoodlePageInTab,
          args: [site.origin, { page: site.href, id: payload.assignmentCourseId, urls: [...items.keys()] },
            null, { manualCache: !tab.incognito, refresh: refreshScan, reportCooldown: true }]
        });
        if (token !== generation) return;
        const response = result?.result;
        if (response?.retryAfterMs) onCooldown?.(response.retryAfterMs);
        for (const row of response?.rows || response || []) {
          const item = items.get(row.url);
          if (item) applyStatus(item, row.status, row.due);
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
      const changed = rows.some(item => {
        const before = AssignmentStatus.describe(item, last);
        const after = AssignmentStatus.describe(item, now);
        return before.timing !== after.timing || before.near !== after.near || before.old !== after.old;
      });
      if (changed) render(rows, false);
      last = now;
    }, 60000);
  }

  button.onclick = () => dialog.showModal();
  document.querySelector('#assignmentClose').onclick = () => dialog.close();
  return { clear, show, sync, progress, selectedCourse: () => currentCourse?.key };
}
