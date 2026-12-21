'use strict';

// Injected as a function. Keep helpers local to the Moodle tab.
async function scanMoodlePageInTab(expectedOrigin, lookup = null, scanId = null, options = {}) {
  if (location.origin !== expectedOrigin || location.protocol !== 'https:') return null;
  const current = new URL(location.href);
  // Retain existing UTM preferences and separate keys on every other server.
  const prefix = current.origin === 'https://elearning.utm.my' ? '' : current.origin;
  function isLogin(doc) {
    if (doc.querySelector('#page-login-index, #page-login-signup')) return true;
    // A guest course can include a login widget beside its public resources.
    return !!doc.querySelector('form input[type="password"]') &&
      !doc.querySelector('.course-content, .block_myoverview, [data-for="section"], .course-section, .resourceworkaround');
  }
  if (/\/login(?:\/|$)/i.test(current.pathname) || isLogin(document)) {
    globalThis.courseDashboard?.discard();
    return { login: true };
  }
  // Strip directional overrides from labels only. Keep actual request URLs intact.
  const clean = value => (value || '').replace(/[\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\x00-\x1f\s]+/g, ' ').trim();
  const ignored = '.accesshide,.sr-only,.visually-hidden,.badge,.activitybadge,.resourcelinkdetails,script,style';
  // Work entirely on the live or detached DOM without cloning activities or their images.
  function content(node) {
    if (!node.firstElementChild) return node.textContent;
    let value = '';
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === Node.TEXT_NODE) value += c.nodeValue;
      else if (c.nodeType === Node.ELEMENT_NODE && !c.matches(ignored)) value += content(c);
    }
    return value;
  }
  function text(node) {
    return node ? clean(content(node)) : '';
  }

  // Assignment views can count towards completion. Only read an individual
  // status table on a page the student has already opened.
  function assignmentUrl(raw, page) {
    let link;
    try { link = new URL(raw, page); } catch { return null; }
    const id = link.searchParams.get('id');
    const root = page.pathname.split(/\/(?:course\/(?:view|section|overview)|mod\/assign\/(?:index|view))\.php$/)[0];
    if (link.origin !== current.origin || link.username || link.password ||
        link.pathname !== root + '/mod/assign/view.php' || !/^[1-9]\d*$/.test(id) ||
        link.searchParams.has('action') || link.searchParams.has('userid')) return null;
    return link.origin + link.pathname + '?id=' + id;
  }

  function dateValue(node) {
    if (!node) return '';
    return node.getAttribute('data-mdl-overview-value') || node.querySelector('time[datetime]')?.dateTime || text(node);
  }

  function activityDue(container) {
    const labels = container?.querySelectorAll('[data-region="activity-dates"] strong, .activity-dates strong, [data-region="activity-dates"] .date-item-label') || [];
    for (const label of labels) {
      if (!/^due(?: date)?:?$/i.test(text(label))) continue;
      // Some themes put Opened and Due on the same line.
      let value = '';
      for (let n = label.nextSibling; n && !n.matches?.('strong,br'); n = n.nextSibling) {
        const time = n.matches?.('time[datetime]') ? n : n.querySelector?.('time[datetime]');
        if (time?.dateTime) return time.dateTime;
        value += n.textContent;
      }
      return clean(value);
    }
    return '';
  }

  function readAssignment() {
    const url = assignmentUrl(current, current);
    if (!url || current.searchParams.has('attemptnumber')) return { unsupported: true };
    const root = document.querySelector('#region-main') || document;
    const table = root.querySelector('table.submissionstatustable, .submissionstatustable table');
    let status = '', due = activityDue(root), extension = '';
    for (const row of table?.querySelectorAll('tr') || []) {
      const [label, value] = row.cells;
      if (!value || row.closest('table') !== table) continue;
      const key = text(label).replace(/:$/, '').toLowerCase();
      const css = [...value.classList].find(name => /^submissionstatus(submitted|draft|reopened|new)$/.test(name));
      if (key === 'submission status' || css) status = css || text(value);
      if (key === 'due date') due = dateValue(value);
      if (key === 'extension due date') extension = dateValue(value);
    }
    if (table?.querySelector('.submissionlocked') && !/^(?:submitted for grading|submissionstatussubmitted)$/i.test(status)) status = '';
    const title = text(document.querySelector('.page-header-headings h1, #page-header h1, h1')) || 'Assignment';
    return { assignmentPage: true, single: true, assignments: [{ url, title, due: extension || due, status }], items: [] };
  }

  function readIndex(doc, page) {
    const rows = [];
    const root = doc.querySelector('#region-main') || doc;
    for (const link of root.querySelectorAll('tr a[href*="assign/view.php"],tr a[href^="view.php?"]')) {
      const url = assignmentUrl(link.getAttribute('href'), page);
      const row = link.closest('tr');
      if (!url) continue;
      const index = link.closest('td')?.cellIndex;
      const modern = row.hasAttribute('data-mdl-overview-cmid');
      const due = modern ? row.querySelector('[data-mdl-overview-item="duedate"]') : row.cells[index + 1];
      const cell = modern ? row.querySelector('[data-mdl-overview-item="submissionstatus"]') : row.cells[index + 2];
      if (!cell || !due) continue;
      const status = cell.getAttribute('data-mdl-overview-value') || text(cell);
      rows.push({ url, title: text(link), due: dateValue(due), status });
    }
    return rows;
  }

  const dashboard = /\/(?:my(?:\/(?:courses\.php|index\.php)?)?|index\.php)?$/.exec(current.pathname);

  function requestOptions(job, timeout) {
    const signal = AbortSignal.timeout(timeout);
    return {
      credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', referrerPolicy: 'no-referrer',
      priority: job && !job.scanId ? 'low' : 'auto',
      signal: job?.controller ? AbortSignal.any([signal, job.controller.signal]) : signal
    };
  }

  // Never follow index redirects. Try the newer overview endpoint ourselves.
  async function readStatus(page, id, job) {
    const root = page.pathname.slice(0, page.pathname.lastIndexOf('/course/') + 1);
    for (const suffix of ['mod/assign/index.php?id=' + id, 'course/overview.php?id=' + id + '&expand[]=assign']) {
      if (location.href !== current.href || job?.controller?.signal.aborted) break;
      try {
        const url = new URL(current.origin + root + suffix);
        const response = await fetch(url, { ...requestOptions(job, 5000), redirect: 'manual' });
        if (response.type === 'opaqueredirect') continue;
        if (!response.ok || response.url !== url.href) break;
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        if (isLogin(doc)) break;
        const rows = readIndex(doc, url);
        if (rows.length) return rows;
        break;
      } catch { break; }
    }
    if (job) job.statusFailed = true;
    return [];
  }

  if (lookup) {
    if (current.href !== lookup.page || !/\/course\/(?:view|section)\.php$/.test(current.pathname) ||
        !/^[1-9]\d*$/.test(lookup.id)) return null;
    const rows = await readStatus(current, lookup.id);
    return current.href === location.href ? rows : null;
  }
  if (/\/mod\/assign\/view\.php$/.test(current.pathname)) return readAssignment();
  if (/\/mod\/assign\/index\.php$|\/course\/overview\.php$/.test(current.pathname)) {
    return { assignmentPage: true, assignments: readIndex(document, current), items: [] };
  }

  function readCourse(doc, page) {
    const courseName = text(doc.querySelector('.page-header-headings h1, #page-header h1')) ||
      text(doc.querySelector('h1')) || clean(doc.title).replace(/^Course:\s*/i, '').split('|')[0].trim() || page.hostname;
    const courseKey = prefix + page.pathname + '?id=' + (page.searchParams.get('id') || courseName);
    const types = /\.(pdf|docx?|pptx?|xlsx?|zip|rar|txt|csv|od[pts]|7z|mp4)$/i;
    const seen = new Map();
    const headings = new Map();

    // Only explicit, resource-scoped metadata is evidence of a revision.
    function revisionOf(link, activity) {
      for (const node of [link, activity]) {
        if (!node) continue;
        for (const name of ['data-timemodified', 'data-time-modified', 'data-lastmodified',
          'data-last-modified', 'data-revision', 'data-file-revision', 'data-resource-revision']) {
          const value = node.getAttribute(name)?.trim();
          if (value && /^[\w.:+ -]{1,100}$/.test(value)) return value;
        }
      }
      // Some courses publish Moodle's optional "Modified" detail as text
      // instead of a machine-readable timestamp. Ignore relative dates.
      const details = (activity || link).querySelector('.resourcelinkdetails,.resourcedetails');
      if (details) {
        const stamp = text(details).match(/\b(?:last\s+)?modified\s*:?\s*([\d\w .,/:+-]{4,75})/i)?.[1]?.trim();
        if (stamp && /\d/.test(stamp) && !/\b(today|yesterday|ago)\b/i.test(stamp)) return stamp.replace(/,/g, '');
      }
      return '';
    }

    function mediaHint(node) {
      if (!node) return '';
      return ['type', 'data-type', 'data-mimetype', 'data-mime-type', 'data-filetype', 'data-file-type', 'title']
        .map(name => node.getAttribute(name)).join(' ');
    }

    function resourceType(link, activity) {
      const content = activity || link;
      const title = text(link);
      const suffix = title.match(types);
      if (suffix) return suffix[1].toUpperCase();
      const details = content.querySelector('.resourcelinkdetails,.resourcedetails,.afterlink,.activitybadge,.badge');
      const hints = [text(details), mediaHint(link), mediaHint(activity), mediaHint(details), title].join(' ');
      const explicit = hints.match(/\b(pdf|docx?|pptx?|xlsx?|zip|rar|txt|csv|od[pts]|7z|mp4)\b/i);
      if (explicit) return explicit[1].toUpperCase();
      let video = /\b(video|mpeg|webm|mov|m4v|mkv|avi|ogv|quicktime)\b/i.test(hints);
      for (const image of content.querySelectorAll('img.activityicon,img.iconlarge,img')) {
        const hint = [image.getAttribute('src'), image.alt, mediaHint(image)].join(' ');
        if (/\bmp4\b|\/f\/mp4_/i.test(hint)) return 'MP4';
        if (/\b(video|mpeg|quicktime)\b|\/f\/(?:video|mpeg|quicktime)_/i.test(hint)) video = true;
        if (/\bpdf\b|\/f\/pdf(?:_|-|\.)/i.test(hint)) return 'PDF';
        if (/powerpoint|presentation/i.test(hint)) return 'PPT';
        if (/word|\/f\/document/i.test(hint)) return 'DOC';
        if (/spreadsheet|excel/i.test(hint)) return 'XLS';
        if (/archive|zip/i.test(hint)) return 'ZIP';
      }
      return video ? 'VIDEO' : 'FILE';
    }

    function add(link, raw, embedded = false) {
      let url;
      try { url = new URL(raw, page); } catch { return; }
      if (url.origin !== location.origin || url.username || url.password) return;
      const resource = /\/mod\/resource\/view\.php$/i.test(url.pathname);
      const video = link.tagName === 'VIDEO' || link.tagName === 'SOURCE';
      const moduleId = url.searchParams.get('id');
      if (resource && !/^\d+$/.test(moduleId)) return;
      let filename = '';
      let type;
      let id;
      if (resource) {
        id = url.origin + url.pathname + '?id=' + moduleId;
        if (video) type = /\bvideo\/mp4\b/i.test(mediaHint(link)) ? 'MP4' : 'VIDEO';
      } else {
        if (!/\/pluginfile\.php(?:\/|$)/i.test(url.pathname)) return;
        let path = url.searchParams.get('file');
        if (!path) {
          try { path = decodeURIComponent(url.pathname); } catch { path = url.pathname; }
        }
        if (/\/(user\/icon|theme|course\/overviewfiles)\//i.test(path)) return;
        filename = path.split('/').pop();
        type = filename.match(types)?.[1].toUpperCase();
        if (!type && filename && !filename.includes('.')) {
          if (/\bvideo\/mp4\b/i.test(mediaHint(link))) type = 'MP4';
          else if (video) type = 'VIDEO';
        }
        if (!type || (video && !['VIDEO', 'MP4'].includes(type))) return;
        const prefix = url.pathname.split(/\/pluginfile\.php(?:\/|$)/i)[0];
        id = url.origin + prefix + '/pluginfile.php' + path.replace(/^.*?\/pluginfile\.php(?=\/|$)/i, '');
        filename = clean(filename);
      }
      const section = link.closest('li.section,[data-for="section"],.course-section,.topics > li,.weeks > li,section[id^="section-"]');
      if (section && !headings.has(section)) {
        const heading = section.querySelector('.sectionname,[data-for="section_title"],.section-title') || section.querySelector('h2,h3,h4');
        headings.set(section, text(heading));
      }
      const activity = link.closest('li.activity,.activity,.activity-item,[data-for="cmitem"],.fp-filename-icon,tr');
      if (!type) type = resourceType(link, activity);
      const instance = link.querySelector('.instancename') || (resource && activity?.querySelector('.instancename'));
      const label = text(instance) || text(link);
      const title = label.replace(/\s+(?:PDF|File)$/i, '').trim() || filename || clean(link.title) || 'Untitled resource';
      const entry = {
        id, url: url.href, filename, title,
        section: headings.get(section) || (embedded ? 'Current resource' : 'General'),
        fileType: type, isPdf: type === 'PDF', revision: revisionOf(link, activity)
      };
      const previous = seen.get(id);
      if (!previous || (previous.section === 'General' && section)) {
        entry.revision ||= previous?.revision || '';
        seen.set(id, entry);
      } else {
        previous.revision ||= entry.revision;
        if (previous.title === 'Untitled resource') previous.title = title;
        if (previous.fileType === 'FILE' || (previous.fileType === 'VIDEO' && type === 'MP4') || entry.isPdf) {
          previous.fileType = type;
          previous.isPdf = entry.isPdf;
        }
      }
    }

    // Hidden sections are still in the DOM. Avoid duplicates from Moodle's course index.
    const root = doc.querySelector('#region-main') || doc.querySelector('main,[role="main"]') || doc;
    const links = root.querySelectorAll('a[href*="resource/view.php"],a[href*="pluginfile.php" i]');
    for (const link of links) {
      if (link.closest('#courseindex, #courseindex-content, [data-region="courseindex"]')) continue;
      add(link, link.getAttribute('href'));
    }
    for (const node of root.querySelectorAll('video[src],video source[src]')) {
      add(node, node.getAttribute('src'), true);
    }
    if (!seen.size || /\/mod\/resource\/view\.php$/.test(page.pathname)) {
      for (const node of root.querySelectorAll('object[data],iframe[src],embed[src]')) {
        add(node, node.getAttribute('data') || node.getAttribute('src'), true);
      }
    }
    const assignments = new Map();
    let assignmentCourseId = '';
    if (/\/course\/(?:view|section)\.php$/.test(page.pathname)) {
      const id = page.pathname.endsWith('/view.php') ? page.searchParams.get('id') :
        doc.body?.className.match(/\bcourse-(\d+)\b/)?.[1];
      if (/^[1-9]\d*$/.test(id)) assignmentCourseId = id;
      for (const link of root.querySelectorAll('a[href*="assign/view.php"]')) {
        const url = assignmentUrl(link.getAttribute('href'), page);
        if (!url || link.closest('nav,#courseindex,[data-region="courseindex"],.description,.activity-description')) continue;
        const activity = link.closest('li.activity,[data-for="cmitem"],.activity,.activity-item');
        const title = text(link.querySelector('.instancename')) || text(link);
        if ((activity && title) || !assignments.has(url)) assignments.set(url, { url, title, due: activityDue(activity) });
      }
    }
    return { courseKey, courseName, items: [...seen.values()], assignments: [...assignments.values()], assignmentCourseId };
  }

  if (!dashboard) {
    if (!/\/(?:course\/(?:view|section)|mod\/(?:resource|folder|page)\/view)\.php$/i.test(current.pathname)) {
      return { unsupported: true };
    }
    return readCourse(document, current);
  }

  // Moodle may render the overview and its cards asynchronously. Re-query
  // the block after each update instead of holding a replaced DOM node.
  const linkSelector = 'a[href*="course/view.php"]';
  function overviewScope() {
    const block = document.querySelector('.block_myoverview,[data-block="myoverview"],[data-region="myoverview"]');
    if (block) return block;
    // A public catalog or list of recommendations is not an enrolment list.
    if (!/\/my\/courses\.php$/.test(current.pathname)) return null;
    return document.querySelector('#region-main, [role="main"], main') || document;
  }
  function emptyOverview(scope) {
    const empty = scope?.querySelector('[data-region="empty-message"], .empty-placeholder-image-lg');
    return !!empty && !empty.closest('[hidden], .d-none, [aria-busy="true"]');
  }
  function courseLinks(scope = overviewScope()) {
    if (!scope) return [];
    return [...scope.querySelectorAll(linkSelector)].filter(link =>
      !link.closest('nav, [hidden], [aria-hidden="true"].dropdown-menu, .d-none'));
  }
  const initial = overviewScope();
  if (initial && !courseLinks(initial).length && !emptyOverview(initial) && typeof MutationObserver !== 'undefined') {
    await new Promise(resolve => {
      let settle;
      let previousLinks = [];
      function finish() {
        observer.disconnect();
        clearTimeout(limit);
        clearTimeout(settle);
        resolve();
      }
      const observer = new MutationObserver(() => {
        // Page animations must not keep restarting the wait for course cards.
        const scope = overviewScope();
        const hrefs = courseLinks(scope).map(link => link.href);
        if (!hrefs.length && emptyOverview(scope)) return finish();
        if (hrefs.length === previousLinks.length && hrefs.every((href, i) => href === previousLinks[i])) return;
        previousLinks = hrefs;
        clearTimeout(settle);
        if (!hrefs.length) return;
        settle = setTimeout(finish, 250);
      });
      const limit = setTimeout(finish, 5000);
      observer.observe(document.documentElement, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'href', 'aria-busy']
      });
    });
  }
  if (location.href !== current.href) return null;
  const myCourses = document.querySelector('a[href*="/my/courses.php"]');
  const overview = new URL(myCourses?.href || current.origin + current.pathname.slice(0, dashboard.index + 1) + 'my/courses.php', current);
  const overviewUrl = overview.origin === current.origin && /\/my\/courses\.php$/.test(overview.pathname)
    ? overview.origin + overview.pathname : '';
  const courses = new Map();
  if (!overviewScope()) return { overviewUrl, landing: true };
  for (const link of courseLinks()) {
    let url;
    try { url = new URL(link.href); } catch { continue; }
    const id = url.searchParams.get('id');
    if (url.origin !== current.origin || url.username || url.password ||
        !/\/course\/view\.php$/.test(url.pathname) || !/^\d+$/.test(id) || id === '1') continue;
    if (options.preload && url.pathname !== current.pathname.replace(/my\/courses\.php$/, 'course/view.php')) return null;
    const courseKey = prefix + url.pathname + '?id=' + id;
    const courseName = clean(link.title) || text(link) || clean(link.getAttribute('aria-label'));
    if (!courses.has(courseKey) || courseName.length > courses.get(courseKey).courseName.length) {
      courses.set(courseKey, { courseKey, courseName });
    }
  }

  const results = [...courses.values()];
  const cache = globalThis.courseDashboard;
  if (options.preload && (!cache || !results.length || results.length > 12)) return null;
  if (cache && results.length && /\/my\/courses\.php$/.test(current.pathname)) {
    // Ignore decorative changes to card titles and in-page anchors.
    const key = JSON.stringify([current.pathname, current.search, results.map(c => c.courseKey)]);
    return cache.run(key, scanId, options, scanCourses);
  }
  cache?.discard();
  return scanCourses({ scanId });

  async function scanCourses(job) {
    const queue = results.map(course => ({ course }));
    let next = 0;
    const ready = [];
    const active = () => current.href === location.href && !job.controller?.signal.aborted;
    function progress(course, checked = ready.length) {
      if (!job.scanId || !active() || checked === results.length) return;
      // Only stream assignment metadata. Return the complete file list once.
      const partial = course && { courseName: course.courseName, assignments: course.assignments };
      chrome.runtime.sendMessage({ type: 'COURSE_PROGRESS', scanId: job.scanId, course: partial,
        checked, total: results.length }).catch(() => {});
    }
    progress();

    async function readPage(course, url) {
      try {
        const response = await fetch(url, requestOptions(job, 15000));
        if (!response.ok || new URL(response.url).pathname !== url.pathname ||
            new URL(response.url).searchParams.get('id') !== url.searchParams.get('id')) {
          throw new Error('Course unavailable');
        }
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        if (isLogin(doc) || doc.querySelector('.errorcode, #notice .continuebutton')) {
          throw new Error('Course unavailable');
        }
        Object.assign(course, readCourse(doc, url));
      } catch {
        course.unavailable = true;
        course.items = [];
      }
    }

    async function readNext() {
      while (next < queue.length && active()) {
        const { course, status } = queue[next++];
        const url = new URL(course.courseKey, current);
        if (status) {
          const rows = await readStatus(url, course.assignmentCourseId, job);
          const byUrl = new Map(rows.map(row => [row.url, row]));
          for (const item of course.assignments) {
            const row = byUrl.get(item.url);
            if (row) {
              item.status = row.status;
              item.indexDue = row.due;
            }
          }
        } else {
          await readPage(course, url);
          if (course.assignmentCourseId && course.assignments.length) {
            queue.push({ course, status: true });
            continue;
          }
        }
        ready.push(course);
        progress(course);
      }
    }
    // Two low-priority readers while idle. Opening the popup joins the same
    // queue, replays completed courses and raises the cap to four readers.
    let extra;
    job.join = id => {
      job.scanId = id;
      if (!ready.length) progress();
      ready.forEach((course, i) => progress(course, i + 1));
      if (!extra && options.preload) extra = Promise.all([readNext(), readNext()]);
    };
    const limit = options.preload ? 2 : 4;
    await Promise.all(Array.from({ length: Math.min(results.length, limit) }, readNext));
    if (extra) await extra;
    if (!active()) return null;
    return {
      courseKey: prefix + current.pathname, courseName: 'My courses', overviewUrl,
      courses: results, items: []
    };
  }
}
