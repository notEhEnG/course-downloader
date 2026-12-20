'use strict';

// Injected as a function. Keep helpers local to the Moodle tab.
async function scanMoodlePageInTab(expectedOrigin) {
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
    return { login: true };
  }
  function text(node) {
    if (!node) return '';
    const copy = node.cloneNode(true);
    copy.querySelectorAll('.accesshide,.sr-only,.visually-hidden,.badge,.activitybadge,.resourcelinkdetails,script,style')
      .forEach(el => el.remove());
    return copy.textContent.replace(/\s+/g, ' ').trim();
  }

  function readCourse(doc, page) {
    const courseName = text(doc.querySelector('.page-header-headings h1, #page-header h1')) ||
      text(doc.querySelector('h1')) || doc.title.replace(/^Course:\s*/i, '').split('|')[0].trim() || page.hostname;
    const courseKey = prefix + page.pathname + '?id=' + (page.searchParams.get('id') || courseName);
    const types = /\.(pdf|docx?|pptx?|xlsx?|zip|rar|txt|csv|od[pts]|7z|mp4)$/i;
    const seen = new Map();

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
        id = url.origin + url.pathname.split('pluginfile.php')[0] + 'pluginfile.php' + path.replace(/^.*\/pluginfile\.php/, '');
      }
      const section = link.closest('li.section,[data-for="section"],.course-section,.topics > li,.weeks > li,section[id^="section-"]');
      const heading = section?.querySelector('.sectionname,[data-for="section_title"],.section-title') || section?.querySelector('h2,h3,h4');
      const activity = link.closest('li.activity,.activity,.activity-item,[data-for="cmitem"],.fp-filename-icon,tr');
      if (!type) type = resourceType(link, activity);
      const instance = link.querySelector('.instancename') || (resource && activity?.querySelector('.instancename'));
      const label = text(instance) || text(link);
      const title = label.replace(/\s+(?:PDF|File)$/i, '').trim() || filename || link.title || 'Untitled resource';
      const entry = {
        id, url: url.href, filename, title,
        section: text(heading) || (embedded ? 'Current resource' : 'General'),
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
    const links = root.querySelectorAll('a[href*="resource/view.php"],a[href*="pluginfile.php"]');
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
    return { courseKey, courseName, items: [...seen.values()] };
  }

  const dashboard = /\/(?:my\/(?:courses\.php|index\.php)?|index\.php)?$/.test(current.pathname);
  if (!dashboard) {
    if (!/\/(?:course\/(?:view|section)|mod\/(?:resource|folder|page)\/view)\.php$/i.test(current.pathname)) {
      return { unsupported: true };
    }
    return readCourse(document, current);
  }

  // Moodle may render the overview and its cards asynchronously. Re-query
  // the block after each update instead of holding a replaced DOM node.
  const personal = /\/my\/(?:courses\.php|index\.php)?$/.test(current.pathname);
  const linkSelector = 'a[href*="course/view.php"]';
  function overviewScope() {
    const block = document.querySelector('.block_myoverview,[data-block="myoverview"],[data-region="myoverview"]');
    if (block) return block;
    // A public catalog or list of recommendations is not an enrolment list.
    if (!/\/my\/courses\.php$/.test(current.pathname)) return null;
    return document.querySelector('#region-main, [role="main"], main') || document;
  }
  function courseLinks() {
    const scope = overviewScope();
    if (!scope) return [];
    return [...scope.querySelectorAll(linkSelector)].filter(link =>
      !link.closest('nav, [hidden], [aria-hidden="true"].dropdown-menu, .d-none'));
  }
  if ((personal || overviewScope()) && !courseLinks().length && typeof MutationObserver !== 'undefined') {
    await new Promise(resolve => {
      let settle;
      function finish() {
        observer.disconnect();
        clearTimeout(limit);
        clearTimeout(settle);
        resolve();
      }
      const observer = new MutationObserver(() => {
        if (!courseLinks().length) return;
        clearTimeout(settle);
        settle = setTimeout(finish, 250);
      });
      const limit = setTimeout(finish, 5000);
      observer.observe(document.documentElement, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'href']
      });
    });
  }
  if (location.href !== current.href) return null;
  const myCourses = document.querySelector('a[href*="/my/courses.php"]');
  const overview = new URL(myCourses?.href || (/\/my\//.test(current.pathname) ? 'courses.php' : 'my/courses.php'), current);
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
    const courseKey = prefix + url.pathname + '?id=' + id;
    const courseName = link.title || text(link) || link.getAttribute('aria-label') || '';
    if (!courses.has(courseKey) || courseName.length > courses.get(courseKey).courseName.length) {
      courses.set(courseKey, { courseKey, courseName });
    }
  }

  // Read only links on this dashboard, using the tab's Moodle session. The
  // detached documents are never inserted into either the tab or the popup.
  const results = [...courses.values()];
  let next = 0;
  async function readNext() {
    while (next < results.length) {
      const candidate = results[next++];
      try {
        const url = new URL(candidate.courseKey, current);
        const response = await fetch(url, {
          credentials: 'same-origin', mode: 'same-origin', signal: AbortSignal.timeout(15000)
        });
        if (!response.ok || new URL(response.url).pathname !== url.pathname ||
            new URL(response.url).searchParams.get('id') !== url.searchParams.get('id')) {
          throw new Error('Course unavailable');
        }
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        if (isLogin(doc) || doc.querySelector('.errorcode, #notice .continuebutton')) {
          throw new Error('Course unavailable');
        }
        Object.assign(candidate, readCourse(doc, url));
      } catch {
        candidate.unavailable = true;
        candidate.items = [];
      }
    }
  }
  await Promise.all([readNext(), readNext()]);
  return {
    courseKey: prefix + current.pathname, courseName: 'My courses', overviewUrl,
    courses: results, items: []
  };
}
