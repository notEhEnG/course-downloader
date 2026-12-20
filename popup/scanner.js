'use strict';

// Injected as a function. Keep helpers local to the Moodle tab.
async function scanMoodlePageInTab() {
  if (location.origin !== 'https://elearning.utm.my') return null;
  function text(node) {
    if (!node) return '';
    const copy = node.cloneNode(true);
    copy.querySelectorAll('.accesshide,.sr-only,.visually-hidden,.badge,.activitybadge,.resourcelinkdetails,script,style')
      .forEach(el => el.remove());
    return copy.textContent.replace(/\s+/g, ' ').trim();
  }

  function readCourse(doc, page) {
    const courseName = text(doc.querySelector('.page-header-headings h1, #page-header h1')) ||
      text(doc.querySelector('h1')) || doc.title.replace(/^Course:\s*/i, '').split('|')[0].trim() || 'UTM eLearning';
    const courseKey = page.pathname + '?id=' + (page.searchParams.get('id') || courseName);
    const types = /\.(pdf|docx?|pptx?|xlsx?|zip|rar|txt|csv|od[pts]|7z)$/i;
    const seen = new Map();

    function resourceType(link, activity) {
      const content = activity || link;
      const title = text(link);
      const suffix = title.match(types);
      if (suffix) return suffix[1].toUpperCase();
      const details = content.querySelector('.resourcelinkdetails,.afterlink,.activitybadge,.badge');
      const explicit = (text(details) + ' ' + title).match(/\b(pdf|docx?|pptx?|xlsx?|zip|rar|txt|csv|od[pts]|7z)\b/i);
      if (explicit) return explicit[1].toUpperCase();
      for (const image of content.querySelectorAll('img.activityicon,img.iconlarge,img')) {
        const hint = image.getAttribute('src') + ' ' + image.alt;
        if (/\bpdf\b/i.test(hint)) return 'PDF';
        if (/powerpoint|presentation/i.test(hint)) return 'PPT';
        if (/word|\/f\/document/i.test(hint)) return 'DOC';
        if (/spreadsheet|excel/i.test(hint)) return 'XLS';
        if (/archive|zip/i.test(hint)) return 'ZIP';
      }
      return 'FILE';
    }

    function add(link, raw, embedded = false) {
      let url;
      try { url = new URL(raw, page); } catch { return; }
      if (url.origin !== location.origin || url.username || url.password) return;
      const resource = /\/mod\/resource\/view\.php$/i.test(url.pathname);
      const moduleId = url.searchParams.get('id');
      if (resource && !/^\d+$/.test(moduleId)) return;
      let filename = '';
      let id;
      if (resource) {
        id = url.origin + url.pathname + '?id=' + moduleId;
      } else {
        if (!/\/pluginfile\.php(?:\/|$)/i.test(url.pathname)) return;
        let path = url.searchParams.get('file');
        if (!path) {
          try { path = decodeURIComponent(url.pathname); } catch { path = url.pathname; }
        }
        if (!types.test(path) || /\/(user\/icon|theme|course\/overviewfiles)\//i.test(path)) return;
        filename = path.split('/').pop();
        id = url.origin + url.pathname.split('pluginfile.php')[0] + 'pluginfile.php' + path.replace(/^.*\/pluginfile\.php/, '');
      }
      const section = link.closest('li.section,[data-for="section"],.course-section,.topics > li,.weeks > li');
      const heading = section?.querySelector('.sectionname,[data-for="section_title"]') || section?.querySelector('h3,h4');
      const activity = link.closest('li.activity,.activity,.activity-item,.fp-filename-icon,tr');
      const type = resource ? resourceType(link, activity) : filename.match(types)[1].toUpperCase();
      const instance = link.querySelector('.instancename') || (resource && activity?.querySelector('.instancename'));
      const label = text(instance) || text(link);
      const title = label.replace(/\s+(?:PDF|File)$/i, '').trim() || filename || link.title || 'Untitled resource';
      const entry = {
        id, url: url.href, filename, title,
        section: text(heading) || (embedded ? 'Current resource' : 'General'),
        fileType: type, isPdf: type === 'PDF'
      };
      const previous = seen.get(id);
      if (!previous || (previous.section === 'General' && section)) seen.set(id, entry);
      else {
        if (previous.title === 'Untitled resource') previous.title = title;
        if (previous.fileType === 'FILE' || entry.isPdf) {
          previous.fileType = type;
          previous.isPdf = entry.isPdf;
        }
      }
    }

    // Hidden sections are still in the DOM. Avoid duplicates from Moodle's course index.
    const links = doc.querySelectorAll('a[href*="resource/view.php"],a[href*="pluginfile.php"]');
    for (const link of links) {
      if (link.closest('#courseindex, #courseindex-content, [data-region="courseindex"]')) continue;
      add(link, link.getAttribute('href'));
    }
    if (!seen.size || /\/mod\/resource\/view\.php$/.test(page.pathname)) {
      for (const node of doc.querySelectorAll('object[data],iframe[src],embed[src]')) {
        add(node, node.getAttribute('data') || node.getAttribute('src'), true);
      }
    }
    return { courseKey, courseName, items: [...seen.values()] };
  }

  const current = new URL(location.href);
  const dashboard = /\/(?:my\/(?:courses\.php|index\.php)?|index\.php)?$/.test(current.pathname);
  if (!dashboard) return readCourse(document, current);

  const main = document.querySelector('#region-main, [role="main"], main') || document;
  const scope = main.querySelector('.block_myoverview, [data-block="myoverview"]') || main;
  const myCourses = document.querySelector('a[href*="/my/courses.php"]');
  const overview = new URL(myCourses?.href || 'my/courses.php', current);
  const overviewUrl = overview.origin === current.origin && /\/my\/courses\.php$/.test(overview.pathname)
    ? overview.origin + overview.pathname : '';
  const courses = new Map();
  for (const link of scope.querySelectorAll('a[href*="course/view.php"]')) {
    if (link.closest('nav, [hidden], [aria-hidden="true"].dropdown-menu, .d-none')) continue;
    let url;
    try { url = new URL(link.href); } catch { continue; }
    const id = url.searchParams.get('id');
    if (url.origin !== current.origin || url.username || url.password ||
        !/\/course\/view\.php$/.test(url.pathname) || !/^\d+$/.test(id) || id === '1') continue;
    const courseKey = url.pathname + '?id=' + id;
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
        if (doc.querySelector('input[type="password"], .errorcode, #notice .continuebutton')) {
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
    courseKey: current.pathname, courseName: 'My courses', overviewUrl,
    courses: results, items: []
  };
}
