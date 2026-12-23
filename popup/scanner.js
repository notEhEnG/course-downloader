'use strict';

// Keep the existing UTM preference and isolate every other portal's switch.
function coursePreloadKey(origin) {
  return origin === 'https://elearning.utm.my' ? 'preloadCourses' : 'preloadCourses:' + new URL(origin).hostname;
}

// Called only after an explicit file check. Chrome isolates these hints
// from the page and from other tabs. Never write them to browser storage.
function rememberCheckedType(page, courseKey, id, revision, format) {
  if (location.href !== page || chrome.extension.inIncognitoContext ||
      !/^[A-Z0-9]{1,10}$/.test(format) || ['FILE', 'VIDEO'].includes(format)) return;
  if (!globalThis.courseTypeHints) {
    globalThis.courseTypeHints = new Map();
    window.addEventListener('pagehide', () => { delete globalThis.courseTypeHints; }, { once: true });
  }
  const hints = globalThis.courseTypeHints;
  hints.set(JSON.stringify([courseKey, id]), { revision, format });
  if (hints.size > 500) hints.delete(hints.keys().next().value);
}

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
    globalThis.courseManualScan?.discard();
    delete globalThis.courseTypeHints;
    globalThis.courseStatusRoots?.clear();
    return { login: true };
  }
  // Overlay types on a fresh result without changing a cached dashboard.
  function withTypes(payload) {
    if (payload && cooling()) payload = { ...payload, retryAfterMs: Math.ceil(globalThis.courseScanPauseUntil - clock()) };
    const hints = globalThis.courseTypeHints;
    if (!hints || !payload || options.preload) return payload;
    function restore(entry, prefix) {
      const items = entry.items.map(item => {
        if (!['FILE', 'VIDEO'].includes(item.fileType)) return item;
        const hint = hints.get(JSON.stringify([payload.courseKey, prefix + item.id]));
        if (!hint || hint.revision !== item.revision) return item;
        return { ...item, fileType: hint.format, isPdf: hint.format === 'PDF' };
      });
      return { ...entry, items };
    }
    if (!payload.courses) return restore(payload, '');
    return { ...payload, courses: payload.courses.map(c => restore(c, c.courseKey + '|')) };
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
      if (!/^(?:due(?: date)?|tarikh akhir):?$/i.test(text(label))) continue;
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
      if (key === 'submission status' || key === 'status serahan' || css) status = css || text(value);
      if (key === 'due date' || key === 'tarikh akhir') due = dateValue(value);
      if (key === 'extension due date' || key === 'tarikh lanjutan') extension = dateValue(value);
    }
    if (table?.querySelector('.submissionlocked') && !/^(?:submitted for grading|diserah untuk digredkan|submissionstatussubmitted)$/i.test(status)) status = '';
    const title = text(document.querySelector('.page-header-headings h1, #page-header h1, h1')) || 'Assignment';
    return { assignmentPage: true, single: true, assignments: [{ url, title, due: extension || due, status }], items: [] };
  }

  function readIndex(doc, page) {
    const rows = [];
    const root = doc.querySelector('#region-main') || doc;
    for (const link of root.querySelectorAll('tr a[href*="view.php?"]')) {
      const url = assignmentUrl(link.getAttribute('href'), page);
      const row = link.closest('tr');
      if (!url) continue;
      const index = link.closest('td,th')?.cellIndex;
      const statusCell = row.querySelector('[data-mdl-overview-item="submissionstatus"]');
      const dueCell = row.querySelector('[data-mdl-overview-item="duedate"]');
      const modern = statusCell || dueCell || row.hasAttribute('data-mdl-overview-cmid');
      const due = modern ? dueCell : row.cells[index + 1];
      const cell = modern ? statusCell : row.cells[index + 2];
      if (!cell && !due) continue;
      // Some themes wrap the status in a badge (usually excluded from file
      // labels), or supply a numeric sort key instead of a submission state.
      const value = cell?.getAttribute('data-mdl-overview-value')?.trim();
      const status = value && !/^\d+$/.test(value) ? value :
        text(cell) || text(cell?.querySelector('.badge'));
      rows.push({ url, title: text(link), due: dateValue(due), status });
    }
    return rows;
  }

  // Moodle may live at /, /26271/ or /moodle/. A module's index is not a dashboard.
  const dashboard = /^(\/(?:(?!(?:my|login|course|mod|grade|user|calendar|admin|blocks|message|report|badges|auth|enrol|local|tag|lib|theme|question|backup|files|filter|webservice)\/)[a-z0-9_-]+\/)?)(?:my(?:\/(?:courses\.php|index\.php)?)?|index\.php)?$/i.exec(current.pathname);

  function requestOptions(job, timeout) {
    const signal = AbortSignal.timeout(timeout);
    return {
      credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', referrerPolicy: 'no-referrer',
      priority: job && !job.scanId ? 'low' : 'auto',
      signal: job?.controller ? AbortSignal.any([signal, job.controller.signal]) : signal
    };
  }

  // Only endpoint capabilities belong to the document. No course IDs, rows
  // or student information. Private windows only share hints within a scan.
  function endpointHints(job, root) {
    if (!job.roots) {
      if (globalThis.chrome?.extension?.inIncognitoContext === false && globalThis.window?.addEventListener) {
        if (!globalThis.courseStatusRoots) {
          globalThis.courseStatusRoots = new Map();
          window.addEventListener('pagehide', () => { delete globalThis.courseStatusRoots; }, { once: true });
        }
        job.roots = globalThis.courseStatusRoots;
      } else job.roots = new Map();
    }
    if (!job.roots.has(root)) job.roots.set(root, {});
    return job.roots.get(root);
  }

  function signIn(job) {
    globalThis.courseStatusRoots?.clear();
    job.paused = 'login';
    return job.paused;
  }

  const clock = () => globalThis.performance?.now() ?? Date.now();
  const recoveryTimeout = 10000;

  // A deadline in this document's isolated world survives popup reopen and
  // Refresh. Store no course data and never schedule a background retry.
  const cooling = () => clock() < globalThis.courseScanPauseUntil;

  function pauseReads(job, retryAfter) {
    let delay = 60_000;
    if (retryAfter) {
      const requested = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 :
        Date.parse(retryAfter) - Date.now();
      if (Number.isFinite(requested)) delay = Math.max(delay, requested);
    }
    globalThis.courseScanPauseUntil = Math.max(globalThis.courseScanPauseUntil || 0, clock() + delay);
    job.paused ||= 'busy';
  }

  // Release both the delay and its abort listener, including on pagehide.
  function delay(ms, signal) {
    return new Promise(resolve => {
      let timer;
      function finish() {
        clearTimeout(timer);
        signal?.removeEventListener('abort', finish);
        resolve();
      }
      if (signal?.aborted) return resolve();
      signal?.addEventListener('abort', finish, { once: true });
      timer = setTimeout(finish, ms);
    });
  }

  async function untilPageHide(read) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    window.addEventListener('pagehide', abort, { once: true });
    try {
      const result = await read(controller);
      return controller.signal.aborted ? null : result;
    } finally {
      window.removeEventListener('pagehide', abort);
    }
  }

  // Course pages and both assignment indexes share a queue after a plain
  // 503. Only a visible manual dashboard may continue, never a preload.
  function scanRequest(job, url, timeout, redirect = 'manual') {
    async function send() {
      if (job.paused || cooling()) {
        job.paused ||= 'busy';
        return null;
      }
      if (job.authorize && !await job.authorize()) return null;
      if (job.controller?.signal.aborted || location.href !== current.href || job.paused) return null;
      const response = await fetch(url, { ...requestOptions(job, timeout), redirect });
      if (job.controller?.signal.aborted || location.href !== current.href) return null;
      if (response.status === 401 || response.status === 403) return response;
      const retryAfter = !response.ok && response.headers?.get('Retry-After');
      if (response.status === 503 || response.status === 429 || retryAfter) {
        job.congested = true;
        if (response.status === 503 && !retryAfter && !job.slowLane && !job.paused &&
            !options.preload && job.scanId && !document.hidden) {
          job.slowLane = Promise.resolve();
        } else {
          pauseReads(job, retryAfter);
        }
        return null;
      }
      return response;
    }
    if (!job.slowLane) return send();
    const queued = job.slowLane.then(async () => {
      if (job.paused || job.controller?.signal.aborted) return null;
      await delay(1000, job.controller?.signal);
      if (job.controller?.signal.aborted || location.href !== current.href) return null;
      if (document.hidden && !job.paused) pauseReads(job);
      return send();
    });
    job.slowLane = queued.catch(() => {});
    return queued;
  }

  // Never follow a supplied redirect. Only the two known Moodle list routes
  // may be requested, after checking the current origin and permission.
  async function readStatus(page, id, job, course) {
    const root = page.pathname.slice(0, page.pathname.lastIndexOf('/course/') + 1);
    const paths = {
      classic: 'mod/assign/index.php?id=' + id,
      modern: 'course/overview.php?id=' + id + '&expand[]=assign'
    };
    const hints = endpointHints(job, root);
    const modernFirst = hints.modern !== false && (hints.modernFirst || hints.classic === false);
    const order = modernFirst ? ['modern', 'classic'] : ['classic', 'modern'];
    const expected = new Set(lookup?.urls || course?.assignments.map(item => item.url));
    const matched = new Map();
    let readable = false;
    for (const route of order) {
      // Concurrent partial indexes share just the first fallback capability
      // check. Every course still gets its own rows when the route works.
      const fallback = readable && hints[route] === undefined;
      const key = root + route;
      if (fallback && job.probes?.has(key)) await job.probes.get(key);
      if (location.href !== current.href || job.controller?.signal.aborted || job.paused) break;
      if (readable && hints[route] === false) return [...matched.values()];
      let release;
      if (fallback && hints[route] === undefined && !job.probes?.has(key)) {
        job.probes ??= new Map();
        job.probes.set(key, new Promise(resolve => { release = resolve; }));
      }
      const started = clock();
      try {
        const url = new URL(current.origin + root + paths[route]);
        const response = await scanRequest(job, url, recoveryTimeout);
        if (!response) {
          if (course && job.slowLane) course.statusFailure = 'busy';
          break;
        }
        if (response.status === 401) signIn(job);
        if (job.paused === 'login' || job.controller?.signal.aborted) break;
        if (response.type === 'opaqueredirect' || response.status === 404) {
          // A redirect can be course-specific. Never suppress a route
          // which has previously served a valid response.
          hints[route] ??= false;
          if (readable) return [...matched.values()];
          continue;
        }
        if (!response.ok || response.url !== url.href) {
          job.congested = true;
          break;
        }
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        if (isLogin(doc)) signIn(job);
        if (job.paused === 'login' || job.controller?.signal.aborted || doc.querySelector('.errorcode, #notice .continuebutton')) break;
        const rows = readIndex(doc, url);
        readable = true;
        hints[route] = true;
        const initial = matched.size;
        // A populated index can still omit this course section's assignments.
        // Preserve the first status and fill only gaps from the other list.
        for (const row of rows) {
          if (expected.size && !expected.has(row.url)) continue;
          const previous = matched.get(row.url);
          if (!previous) matched.set(row.url, row);
          else if (!previous.status && row.status) {
            row.due ||= previous.due;
            matched.set(row.url, row);
          }
        }
        if (matched.size && (!expected.size || (matched.size === expected.size &&
            [...matched.values()].every(row => row.status)))) {
          // A complementary list must not override the first list's
          // verified statuses on the next course.
          if (!initial) hints.modernFirst = route === 'modern';
          return [...matched.values()];
        }
        if (route === order[1]) return [...matched.values()];
      } catch {
        job.congested = true;
        break;
      } finally {
        if (clock() - started > 2500) job.congested = true;
        if (release) {
          job.probes.delete(key);
          release();
        }
      }
    }
    if (course) course.statusFailure = job.paused || course.statusFailure || 'status';
    job.statusFailed = true;
    return job.paused === 'login' ? [] : [...matched.values()];
  }

  // Single-course indexes and dashboards without an installed preload script.
  // One isolated entry per document. No storage, cross-tab reuse or polling.
  async function manualRead(key, read, incomplete) {
    const job = { scanId };
    if (!options.manualCache || chrome.extension.inIncognitoContext) {
      if (!globalThis.window?.addEventListener || !globalThis.AbortController) return read(job);
      return untilPageHide(controller => read({ ...job, controller }));
    }
    const previous = globalThis.courseManualScan;
    if ((!options.refresh || cooling()) && previous?.key === key && performance.now() < previous.until) {
      if (previous.partial) {
        job.reuse = previous.partial;
      } else {
        const cached = previous.until !== Infinity;
        if (!cached && scanId) previous.job.join?.(scanId);
        const value = await previous.promise;
        return cached && value?.courses ? { ...value, cached: true } : value;
      }
    }
    previous?.discard();
    const slot = { key, job, until: Infinity, discard };
    function discard() {
      clearTimeout(slot.timer);
      window.removeEventListener('pagehide', discard);
      if (globalThis.courseManualScan === slot) delete globalThis.courseManualScan;
      job.controller.abort();
    }
    job.controller = new AbortController();
    globalThis.courseManualScan = slot;
    window.addEventListener('pagehide', discard);
    slot.promise = read(job);
    try {
      const data = await slot.promise;
      job.join = null;
      slot.partial = job.partial;
      if (!data || job.controller.signal.aborted || (!slot.partial && (job.statusFailed || data.courses?.some(c => c.unavailable)))) {
        discard();
      } else {
        const ttl = job.reuseTTL ?? (incomplete(data) ? 30_000 : 300_000);
        if (data.courses) data.checkedAt ??= Date.now();
        slot.until = performance.now() + ttl;
        slot.timer = setTimeout(discard, ttl);
      }
      return data;
    } catch (error) {
      discard();
      throw error;
    }
  }

  if (lookup) {
    if (current.href !== lookup.page || !/\/course\/(?:view|section)\.php$/.test(current.pathname) ||
        !/^[1-9]\d*$/.test(lookup.id)) return null;
    const keys = lookup.urls || [];
    const rows = await manualRead(JSON.stringify([current.pathname, current.search, lookup.id, keys]),
      job => readStatus(current, lookup.id, job),
      data => !data.length || keys.some(url => !data.some(row => row.url === url && row.status)));
    if (current.href !== location.href || !rows) return null;
    if (options.reportCooldown && cooling()) return { rows, retryAfterMs: globalThis.courseScanPauseUntil - clock() };
    return rows;
  }
  if (/\/mod\/assign\/view\.php$/.test(current.pathname)) return readAssignment();
  if (/\/mod\/assign\/index\.php$|\/course\/overview\.php$/.test(current.pathname)) {
    return { assignmentPage: true, assignments: readIndex(document, current), items: [] };
  }

  function readCourse(doc, page, folders = []) {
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

    // Moodle can serve the same icon as .../f/pdf or image=f%2Fpdf.
    // Decode only the icon name, never the resource URL or unrelated query values.
    function iconPath(src) {
      if (!src || /^data:/i.test(src)) return '';
      if (!/(?:^|\/)theme\/image\.php\?/i.test(src)) return src;
      try {
        const name = new URL(src, page).searchParams.get('image');
        return name ? '/' + name : '';
      } catch { return ''; }
    }

    function resourceType(link, activity) {
      const content = activity || link.closest('.activity-grid,.activitytitle.modtype_resource') || link;
      const title = text(link);
      const suffix = title.match(types);
      if (suffix) return suffix[1].toUpperCase();
      const details = content.querySelector('.resourcelinkdetails,.resourcedetails,.afterlink,.activitybadge,.badge');
      const hints = [text(details), mediaHint(link), mediaHint(activity), mediaHint(details), title].join(' ');
      const explicit = hints.match(/\b(pdf|docx?|pptx?|xlsx?|zip|rar|txt|csv|od[pts]|7z|mp4)\b/i);
      if (explicit) return explicit[1].toUpperCase();
      let video = /\b(video|mpeg|webm|mov|m4v|mkv|avi|ogv|quicktime)\b/i.test(hints);
      function imageType(image) {
        const hint = [iconPath(image.getAttribute('src')), iconPath(image.getAttribute('data-src')),
          image.alt, mediaHint(image)].join(' ');
        if (/\bmp4\b|\/f\/mp4_/i.test(hint)) return 'MP4';
        if (/\b(video|mpeg|quicktime)\b|\/f\/(?:video|mpeg|quicktime)_/i.test(hint)) video = true;
        if (/\bpdf\b|\/f\/pdf(?:_|-|\.)/i.test(hint)) return 'PDF';
        if (/powerpoint|presentation/i.test(hint)) return 'PPT';
        if (/word|\/f\/document/i.test(hint)) return 'DOC';
        if (/spreadsheet|excel/i.test(hint)) return 'XLS';
        if (/archive|zip/i.test(hint)) return 'ZIP';
      }
      const primary = content.querySelector('img.activityicon,img.iconlarge,.activityiconcontainer img');
      const format = primary && imageType(primary);
      if (format) return format;
      for (const image of content.querySelectorAll('img')) {
        if (image === primary) continue;
        const fallback = imageType(image);
        if (fallback) return fallback;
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

    const onCourse = /\/course\/(?:view|section)\.php$/.test(page.pathname);
    const assignments = new Map();
    const folderLinks = new Map();
    const folderPath = page.pathname.replace(/course\/(?:view|section)\.php$/, 'mod/folder/view.php');

    // Count only non-inline folders in this installation. Keep only the id.
    function addFolder(link, raw) {
      if (link.closest('nav,.activity-description')) return;
      let url;
      try { url = new URL(raw, page); } catch { return; }
      const id = url.searchParams.get('id');
      if (url.origin !== current.origin || url.username || url.password || url.pathname !== folderPath ||
          !/^[1-9]\d*$/.test(id)) return;
      const activity = link.closest('li.activity, .activity, .activity-item, [data-for="cmitem"], .modtype_folder');
      if (activity?.querySelector(
        '.foldertree a[href*="pluginfile.php" i], .fp-filename-icon a[href*="pluginfile.php" i], ' +
        'a.fp-filename-icon[href*="pluginfile.php" i], a[href*="pluginfile.php" i] .fp-filename-icon'
      )) return;
      const href = current.origin + folderPath + '?id=' + id;
      const title = text(link.querySelector('.instancename')) || text(link);
      folderLinks.set(href, { href, title: title.replace(/\s+Folder$/i, '') || 'Folder' });
    }

    // Hidden sections are still in the DOM. Filter the course index once per anchor.
    const root = doc.querySelector('#region-main') || doc.querySelector('main,[role="main"]') || doc;
    const selector = 'a[href*="resource/view.php"],a[href*="pluginfile.php" i]' +
      (onCourse ? ',a[href*="assign/view.php"],a[href*="mod/folder/view.php"]' : '');
    for (const link of root.querySelectorAll(selector)) {
      if (link.closest('#courseindex, #courseindex-content, [data-region="courseindex"]')) continue;
      const raw = link.getAttribute('href');
      if (raw.includes('resource/view.php') || /pluginfile\.php/i.test(raw)) add(link, raw);
      if (!onCourse) continue;
      if (raw.includes('mod/folder/view.php')) addFolder(link, raw);
      if (raw.includes('assign/view.php')) {
        const url = assignmentUrl(raw, page);
        if (!url || link.closest('nav,.description,.activity-description')) continue;
        const activity = link.closest('li.activity,[data-for="cmitem"],.activity,.activity-item');
        const title = text(link.querySelector('.instancename')) || text(link);
        if ((activity && title) || !assignments.has(url)) assignments.set(url, { url, title, due: activityDue(activity) });
      }
    }
    for (const node of root.querySelectorAll('video[src],video source[src]')) {
      add(node, node.getAttribute('src'), true);
    }
    if (!seen.size || /\/mod\/(?:resource|book|page)\/view\.php$/.test(page.pathname)) {
      for (const node of root.querySelectorAll('object[data],iframe[src],embed[src]')) {
        add(node, node.getAttribute('data') || node.getAttribute('src'), true);
      }
    }
    let assignmentCourseId = '';
    if (onCourse) {
      folders.push(...folderLinks.values());
      const id = page.pathname.endsWith('/view.php') ? page.searchParams.get('id') :
        doc.body?.className.match(/\bcourse-(\d+)\b/)?.[1];
      if (/^[1-9]\d*$/.test(id)) assignmentCourseId = id;
    }
    return { courseKey, courseName, items: [...seen.values()], assignments: [...assignments.values()], assignmentCourseId, folderCount: folders.length };
  }

  async function scanFolders(folders, payload, controller) {
    const job = { controller };
    const results = [];
    let next = 0;
    async function worker() {
      while (!controller.signal.aborted && !job.paused && next < folders.length && current.href === location.href) {
        const i = next++;
        const { href, title } = folders[i];
        try {
          const url = new URL(href);
          const response = await scanRequest(job, url, 10000, 'error');
          if (!response?.ok || response.url !== href) continue;
          const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
          if (isLogin(doc) || doc.querySelector('.errorcode, #notice .continuebutton')) continue;
          results[i] = readCourse(doc, url).items.map(item => ({ ...item, section: title }));
        } catch { /* Other folders may still be accessible. */ }
      }
    }
    await Promise.all([worker(), worker()]);
    if (location.href !== current.href) return null;
    const seen = new Set(payload.items.map(item => item.id));
    const initial = seen.size;
    for (const item of results.flat()) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      payload.items.push(item);
    }
    payload.folderAdded = seen.size - initial;
    payload.folderFailed = folders.length - results.filter(Boolean).length;
    if (job.paused === 'busy') payload.folderBusy = true;
    return payload;
  }

  if (!dashboard) {
    if (!/\/(?:course\/(?:view|section)|mod\/(?:resource|folder|page|book)\/view)\.php$/i.test(current.pathname)) {
      return { unsupported: true };
    }
    const folders = [];
    const payload = readCourse(document, current, folders);
    if (options.folderPage && /\/course\/(?:view|section)\.php$/.test(current.pathname)) {
      if (current.href !== options.folderPage) return null;
      return withTypes(await untilPageHide(controller => scanFolders(folders, payload, controller)));
    }
    return withTypes(payload);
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
  const signal = options.signal;
  if (options.preload && (document.hidden || signal?.aborted)) return null;
  // At document_end even a nonempty overview may still be filling in. Give
  // the visible roster one quiet interval, without waiting for window.load.
  function loading(scope, links) {
    return scope?.closest?.('[aria-busy="true"]') || links.some(link => link.closest('[aria-busy="true"]'));
  }
  const initialLinks = courseLinks(initial);
  if (initial && (options.preload || !initialLinks.length || loading(initial, initialLinks)) &&
      !emptyOverview(initial) && typeof MutationObserver !== 'undefined') {
    if (scanId) chrome.runtime.sendMessage({ type: 'COURSE_PROGRESS', scanId }).catch(() => {});
    const ready = await new Promise(resolve => {
      let settle;
      let previousLinks = [];
      function cancel() { finish(false); }
      function onVisibility() { if (document.hidden) cancel(); }
      function finish(ok) {
        observer.disconnect();
        signal?.removeEventListener('abort', cancel);
        if (options.preload) document.removeEventListener('visibilitychange', onVisibility);
        clearTimeout(limit);
        clearTimeout(settle);
        resolve(ok);
      }
      function check(scope, links) {
        if (!links.length && emptyOverview(scope)) return finish(true);
        // Animations do not restart the wait. A busy list may still show
        // the old courses, so it cannot satisfy the stability check.
        const hrefs = loading(scope, links) ? [] : links.map(link => link.href);
        if (hrefs.length === previousLinks.length && hrefs.every((href, i) => href === previousLinks[i])) return;
        previousLinks = hrefs;
        clearTimeout(settle);
        if (hrefs.length) settle = setTimeout(() => finish(true), options.preload ? 200 : 250);
      }
      const observer = new MutationObserver(() => {
        const scope = overviewScope();
        check(scope, courseLinks(scope));
      });
      // Slow dashboards can keep preparing in the background. Never start
      // speculative reads of a still-changing list when the deadline expires.
      const limit = setTimeout(() => finish(!options.preload), options.preload ? 15000 : 5000);
      signal?.addEventListener('abort', cancel, { once: true });
      if (options.preload) document.addEventListener('visibilitychange', onVisibility);
      observer.observe(document.documentElement, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'href', 'aria-busy']
      });
      if (options.preload) check(initial, initialLinks);
    });
    if (!ready || signal?.aborted) return null;
    if (isLogin(document)) {
      globalThis.courseStatusRoots?.clear();
      globalThis.courseDashboard?.discard();
      return { login: true };
    }
  }
  if (location.href !== current.href || (options.preload && document.hidden)) return null;
  const myCourses = document.querySelector('a[href*="/my/courses.php"]');
  const overview = new URL(myCourses?.href || current.origin + dashboard[1] + 'my/courses.php', current);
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
  const key = JSON.stringify([current.pathname, current.search, results.map(c => c.courseKey)]);
  if (cache && results.length && /\/my\/courses\.php$/.test(current.pathname)) {
    const settings = options.refresh && cooling() ? { ...options, refresh: false } : options;
    return withTypes(await cache.run(key, scanId, settings, scanCourses));
  }
  cache?.discard();
  if (!results.length) globalThis.courseManualScan?.discard();
  if (results.length && !options.preload) {
    return withTypes(await manualRead(key, scanCourses, data => data.courses.some(c => c.assignments?.some(a => !a.status))));
  }
  return withTypes(await scanCourses({ scanId }));

  async function scanCourses(job) {
    let next = 0;
    const ready = [];
    const pending = [];
    const deferred = [];
    const retries = [];
    // Reuse only same-document, same-roster successes. Never extend their
    // original deadline. A full refresh bypasses this path.
    const reuse = job.reuse;
    delete job.reuse;
    for (const course of results) {
      const old = reuse?.courses.get(course.courseKey);
      if (!old) pending.push(course);
      else {
        Object.assign(course, old);
        if (course.statusFailure) {
          delete course.statusFailure;
          course.assignments = old.assignments.map(item => ({ ...item }));
          deferred.push(course);
        } else ready.push(course);
      }
    }
    let checkingStatus = false;
    // Start two readers. Only a visible popup on a responsive portal
    // can borrow a third. A slow/error response retires that reader.
    const limit = 2;
    let successes = 0, fast = 0, extra, timedOut;
    const checking = new Set();
    const active = () => current.href === location.href && !job.controller?.signal.aborted;
    let retrying = false;
    let retryReaders = 0;
    const canRetry = () => job.scanId && !document.hidden && !job.paused && !job.slowLane;
    function boost() {
      if (!extra && fast >= 2 && next < pending.length && job.scanId && !document.hidden &&
          !job.paused && !job.congested && active()) extra = readNext(true);
    }

    function progress(course, checked = ready.length) {
      if (!job.scanId || !active() || checked === results.length) return;
      // Only stream assignment metadata. Return the complete file list once.
      const partial = course && { courseName: course.courseName, assignments: checking.has(course)
        ? course.assignments.map(({ url, title, due }) => ({ url, title, due }))
        : course.assignments };
      chrome.runtime.sendMessage({ type: 'COURSE_PROGRESS', scanId: job.scanId, course: partial,
        checking: checking.has(course), opened: ready.length + checking.size,
        checked, total: results.length, retrying }).catch(() => {});
    }
    if (ready.length) ready.forEach((course, i) => progress(course, i + 1));
    else progress();

    function discovered(course) {
      if (!course.assignmentCourseId || !course.assignments.length || checking.has(course)) return;
      checking.add(course);
      progress(course);
    }
    for (const course of deferred) discovered(course);

    // Distinguish a failed GET from a login, an access restriction or a
    // parser error. Never include a private URL or server text in the popup.
    async function readPage(course, url, timeout = 15000) {
      if (job.paused) return job.paused;
      let html;
      try {
        const response = await scanRequest(job, url, timeout);
        if (!response) return job.paused || (job.slowLane ? 'busy' : 'cancelled');
        if (response.type === 'opaqueredirect') return 'redirect';
        if (response.status === 401) return signIn(job);
        if (response.status === 403) return 'access';
        if ([408, 500, 502, 504].includes(response.status)) return 'server';
        if (!response.ok) return 'unavailable';
        const final = new URL(response.url);
        if (final.origin !== url.origin) return 'redirect';
        if (/\/login(?:\/|$)/i.test(final.pathname)) return signIn(job);
        if (final.pathname !== url.pathname || final.searchParams.get('id') !== url.searchParams.get('id')) {
          return 'redirect';
        }
        html = await response.text();
      } catch (err) {
        return err.name === 'TimeoutError' || err.name === 'AbortError' ? 'timeout' : 'network';
      }
      if (!active()) return 'cancelled';
      try {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        if (isLogin(doc)) return signIn(job);
        if (!html.trim() || doc.querySelector('.errorcode, #notice .continuebutton')) return 'unavailable';
        Object.assign(course, readCourse(doc, url));
        return null;
      } catch { return 'format'; }
    }

    async function complete(course, url) {
      if (!active()) return;
      if (course.assignmentCourseId && course.assignments.length) {
        const rows = await readStatus(url, course.assignmentCourseId, job, course);
        const byUrl = new Map(rows.map(row => [row.url, row]));
        for (const item of course.assignments) {
          const row = byUrl.get(item.url);
          if (row) {
            item.status = row.status;
            item.indexDue = row.due;
          }
        }
      }
      checking.delete(course);
      ready.push(course);
      progress(course);
    }

    async function readNext(borrowed = false) {
      while ((next < pending.length || deferred.length) && active()) {
        if (borrowed && job.congested) return;
        const needsPage = next < pending.length;
        const started = clock();
        const course = needsPage ? pending[next++] : deferred.shift();
        const url = new URL(course.courseKey, current);
        if (needsPage) {
          const failure = await readPage(course, url);
          if (!active()) return;
          const elapsed = clock() - started;
          if (failure || elapsed > 2500) job.congested = true;
          if (!failure) {
            successes++;
            discovered(course);
          } else {
            // At most one timeout gets a second chance after the first pass.
            if (!timedOut && failure === 'timeout' && canRetry()) {
              timedOut = { course, url };
              continue;
            }
            if (canRetry() && ['network', 'server'].includes(failure)) {
              retries.push({ course, failure, after: performance.now() + 250 });
              continue;
            }
            Object.assign(course, { unavailable: true, failure, items: [] });
          }
        }
        if (course.assignmentCourseId && course.assignments.length) {
          const remaining = pending.length - next;
          if (checkingStatus && remaining > 0 && remaining < limit) {
            deferred.push(course);
            continue;
          }
          checkingStatus = true;
        }
        await complete(course, url);
        // A fast course page can still be followed by a busy assignment list.
        if (needsPage && !course.unavailable && !course.statusFailure && clock() - started < 1200) {
          fast++;
          boost();
        }
      }
      // Start recovery as readers become idle. Do not wait for an unrelated
      // slow course, open extra slots, or retry a retry.
      if (borrowed || !retries.length || retryReaders >= 2) return;
      retryReaders++;
      try {
        while (retries.length && active()) {
          const { course, failure, after } = retries.shift();
          const url = new URL(course.courseKey, current);
          if (!retrying && canRetry()) {
            retrying = true;
            progress();
          }
          const wait = after - performance.now();
          if (wait > 0 && canRetry()) await delay(wait, job.controller?.signal);
          if (!active()) return;
          const issue = canRetry() ? await readPage(course, url, recoveryTimeout) : job.paused || failure;
          if (!issue) discovered(course);
          if (issue) Object.assign(course, { unavailable: true, failure: issue, items: [] });
          await complete(course, url);
        }
      } finally { retryReaders--; }
    }
    // Joining a preload replays both confirmed and in-flight courses.
    job.join = id => {
      job.scanId = id;
      if (!ready.length && !checking.size) progress();
      ready.forEach((course, i) => progress(course, i + 1));
      for (const course of checking) progress(course);
      boost();
    };
    await Promise.all(Array.from({ length: Math.min(results.length, limit) }, () => readNext()));
    if (extra) await extra;
    // A late third reader can enqueue a retry after both main readers finished.
    if (retries.length && active()) await readNext();
    if (!active()) return null;
    if (timedOut) {
      const { course, url } = timedOut;
      let issue = 'timeout';
      if (successes && canRetry()) {
        retrying = true;
        progress();
        issue = await readPage(course, url, recoveryTimeout);
        if (!active()) return null;
      }
      if (issue) Object.assign(course, { unavailable: true, failure: issue, items: [] });
      else discovered(course);
      await complete(course, url);
      if (!active()) return null;
    }
    const checkedAt = reuse?.checkedAt ?? Date.now();
    // Keep good rows only within the original tab cache window. Retry
    // partial scans on open and never prolong freshness through retries.
    if (job.slowLane && !job.paused) pauseReads(job);
    if (job.controller && job.paused !== 'login') {
      const usable = results.filter(c => !c.unavailable);
      const unknown = usable.some(c => c.assignments.some(a => !a.status));
      const now = performance.now();
      const until = Math.min(reuse?.until ?? Infinity, now + (unknown ? 30_000 : 300_000));
      if (reuse) job.reuseTTL = Math.max(0, until - now);
      if (usable.length && until > now && (usable.length < results.length || job.statusFailed)) {
        job.partial = { courses: new Map(usable.map(c => [c.courseKey, c])), checkedAt, until };
        job.reuseTTL = until - now;
      }
    }
    return {
      ...(reuse ? { checkedAt, reused: reuse.courses.size } : {}),
      courseKey: prefix + current.pathname, courseName: 'My courses', overviewUrl,
      courses: results, items: []
    };
  }
}
