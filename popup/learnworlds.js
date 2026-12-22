'use strict';

// Inject only into the current Kolektif page. Author-provided attachment links
// and visible download controls are the boundary, never the underlying viewer.
function scanLearnWorldsPage(expectedOrigin, locate = false, prepare = false) {
  if (location.origin !== expectedOrigin || expectedOrigin !== 'https://kolektif.org') return null;
  const selector = 'a[href],button,[role="button"],#unitAttachments [role="menuitem"]';
  // Keep only candidate elements in this document. Never cache signed URLs,
  // titles, or visibility decisions. A changed lesson uses a fresh query.
  if (prepare) {
    if (document.hidden || window !== window.top || chrome.extension.inIncognitoContext ||
        !/^\/(?:path-player|course-player|course\/[^/]+)(?:\/|$)/i.test(location.pathname)) return;
    const candidates = document.querySelectorAll(selector);
    const observer = new MutationObserver(discard);
    function discard() {
      observer.disconnect();
      window.removeEventListener('pagehide', discard);
      delete globalThis.lessonCandidates;
    }
    observer.observe(document.documentElement, { subtree: true, childList: true,
      attributes: true, attributeFilter: ['role', 'href', 'id'] });
    window.addEventListener('pagehide', discard);
    globalThis.lessonCandidates = () => {
      const fresh = !observer.takeRecords().length;
      discard();
      return fresh ? candidates : null;
    };
    return;
  }
  const page = new URL(location.href);
  const path = page.pathname;
  const player = document.querySelector('.slug-path-player, #unitAttachments, .unit-attachments-wrapper');
  if (!player && !/^\/(?:course\/[^/]+|path-player|course-player)(?:\/|$)/i.test(path)) {
    return { catalogue: true, items: [] };
  }
  const visible = node => {
    if (!node || node.closest('[hidden],[inert],[disabled],[aria-hidden="true"],[aria-disabled="true"],[data-locked="true"],.locked')) return false;
    if (node.checkVisibility && !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    return node.getClientRects().length > 0;
  };
  // Strip directional overrides from labels only. Keep actual request URLs intact.
  const clean = value => (value || '').replace(/[\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\x00-\x1f\s]+/g, ' ').trim();
  const text = node => clean(node?.innerText || node?.getAttribute('aria-label') || node?.title).slice(0, 220);
  const heading = selectors => text([...document.querySelectorAll(selectors)].find(visible));
  const courseName = heading('[data-course-title], .course-title, .course-name') ||
    heading('main h1, h1') || clean(document.title.split('|')[0]) || 'Kolektif';
  const unit = heading('[data-unit-title], .unit-title, .learning-activity-title, main h2') || 'Attachments';
  const courseId = page.searchParams.get('courseid') || page.searchParams.get('courseId') || '';
  const courseKey = page.origin + path + (/^[\w-]{1,120}$/.test(courseId) ? '?courseid=' + courseId :
    /^\/course\//i.test(path) ? '' : '#' + courseName);
  const attachmentArea = '#unitAttachments, .unit-attachments-wrapper, [data-unit-attachments], .unit-attachments';
  const paperclip = [...document.querySelectorAll('.unit-attachments-wrapper-icon, [aria-controls="unitAttachments"]')].find(visible);
  const links = new Map();
  let native;
  const suffix = /\.(pdf|docx?|pptx?|xlsx?|zip|rar|txt|csv|od[pts]|7z|mp4)$/i;
  for (const node of globalThis.lessonCandidates?.() || document.querySelectorAll(selector)) {
    const inMenu = node.closest(attachmentArea);
    if ((!inMenu && node.closest('nav,footer')) || node.closest('form,[contenteditable="true"]') || !visible(node)) continue;
    const label = text(node);
    const explicit = node.hasAttribute('download') ||
      /^(?:download|muat turun)(?:\s|$)/i.test(label) ||
      /^(?:download|muat turun)(?:\s|$)/i.test(node.getAttribute('aria-label') || node.title || '');
    if (!inMenu && !explicit) continue;
    if (node === paperclip || (paperclip && node.contains(paperclip))) continue;
    const href = node.getAttribute('href');
    if (node.tagName !== 'A' || !href || /^[#?]/.test(href.trim())) {
      if (label && (explicit || inMenu)) native ||= node;
      continue;
    }
    let url, leaf;
    try {
      url = new URL(href, page);
      leaf = decodeURIComponent(url.pathname.split('/').pop());
    } catch { continue; }
    if (url.protocol !== 'https:' || url.username || url.password) {
      if (inMenu && label) native ||= node;
      continue;
    }
    const filename = clean([node.download, leaf, label].find(value => value && suffix.test(value)));
    if (!filename || (!suffix.test(leaf) && !/\/(?:downloads?|attachments?)\//i.test(url.pathname))) {
      native ||= node;
      continue;
    }
    url.hash = '';
    const fileType = filename.match(suffix)[1].toUpperCase();
    const id = url.href;
    const title = label.replace(/^(?:download|muat turun)\s*/i, '').trim() || filename;
    if (!links.has(id)) links.set(id, {
      id, url: url.href, filename, title, section: unit, fileType, isPdf: fileType === 'PDF'
    });
  }

  // The learner, not the extension, opens menus and starts site-only actions.
  if (!links.size && !native) {
    native = [...document.querySelectorAll('#unitAttachments li, #unitAttachments [tabindex], #unitAttachments')]
      .find(node => visible(node) && text(node) && !node.querySelector('a[href]'));
  }
  const control = native || paperclip;
  if (locate) {
    if (!control) return false;
    control.scrollIntoView({ block: 'center', behavior: 'instant' });
    if (control.tabIndex >= 0) control.focus({ preventScroll: true });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      control.animate?.([{ outline: '3px solid #48cae4' }, { outline: '3px solid transparent' }], 1800);
    }
    return true;
  }
  return { courseName, courseKey, items: [...links.values()], paperclip: !!paperclip, native: !!native };
}

// Only a dynamically registered, granted lesson script prepares candidates.
if (globalThis.location?.origin === 'https://kolektif.org' && globalThis.chrome?.runtime?.id) {
  scanLearnWorldsPage(location.origin, false, true);
}
