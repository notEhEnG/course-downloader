'use strict';

importScripts('../course.js', '../sites.js');

const JOB_KEY = 'downloadJob';
const SESSION_ERROR = 'Check your Moodle login. Files on another site are not supported.';
const DOCUMENT_EXT = /\.(pdf|docx?|pptx?|xlsx?|zip|rar|txt|csv|od[pts]|7z)$/i;
const MIME_EXT = {
  'application/pdf': 'pdf',
  'application/x-pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'application/x-7z-compressed': '7z',
  'application/x-rar-compressed': 'rar',
  'application/vnd.rar': 'rar',
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/vnd.oasis.opendocument.presentation': 'odp',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods',
  'text/plain': 'txt',
  'text/csv': 'csv'
};

function parseContentDispositionFilename(header) {
  const encoded = header.match(/filename\*\s*=\s*UTF-8'[^']*'([^;\r\n]+)/i);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1].trim());
    } catch {
      // Try the legacy filename field instead.
    }
  }
  const plain = header.match(/filename\s*=\s*(?:"([^"]+)"|([^;\r\n]+))/i);
  return (plain?.[1] || plain?.[2] || '').trim();
}

function filenameFromUrl(url) {
  const file = url.searchParams.get('file');
  const last = (file || url.pathname).split('/').pop();
  if (!last || /\.php$/i.test(last)) return '';
  try {
    return file ? last : decodeURIComponent(last);
  } catch {
    return last;
  }
}

function chooseFilename(response, url, mime, item) {
  const header = parseContentDispositionFilename(response.headers.get('content-disposition') || '');
  const path = filenameFromUrl(url);
  const name = header || (DOCUMENT_EXT.test(path) ? path : '') || item.filename || item.title || 'Document';
  const namedExt = [header, path, item.filename, item.title, '.' + item.fileType]
    .find(value => value && DOCUMENT_EXT.test(value))?.split('.').pop().toLowerCase();
  let ext = MIME_EXT[mime] || namedExt || (item.isPdf ? 'pdf' : '');
  // Moodle may serve zipped Office documents as archives and CSVs as plain text.
  if (ext === 'zip' && /^(docx|pptx|xlsx|od[pts])$/.test(namedExt)) ext = namedExt;
  if (namedExt === 'csv' && (ext === 'txt' || ext === 'xls')) ext = 'csv';
  if (!ext || (item.isPdf && ext !== 'pdf')) {
    throw new Error(item.isPdf ? 'This resource did not return a PDF.' : 'Unsupported file type.');
  }
  // Reserve space for the extension even with long Moodle filenames.
  return CourseFolder.segment(name.replace(DOCUMENT_EXT, ''), 'Document', 90) + '.' + ext;
}

function isPluginFile(url) {
  return /\/pluginfile\.php(?:\/|$)/i.test(url.pathname);
}

function extractEmbeddedFileUrl(html, base) {
  // Service workers have no DOMParser. Prefer Moodle's embedded resource or
  // fallback link over arbitrary links, theme assets and profile images.
  const workaround = html.match(/<[^>]*\bclass\s*=\s*["'][^"']*\bresourceworkaround\b[^"']*["'][^>]*>[\s\S]*?<a\b[^>]*>/i);
  const embeds = html.match(/<(?:object|iframe|embed)\b[^>]*>/gi) || [];
  const links = html.match(/<a\b[^>]*>/gi) || [];
  for (const tag of [...embeds, workaround?.[0] || '', ...links]) {
    const src = tag.match(/\s(?:data|src|href)\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!src) continue;
    try {
      const url = new URL(src.replace(/&(?:amp|#38|#x26);/gi, '&'), base);
      if (!MoodleSites.allowed(url, base.origin) || !isPluginFile(url)) continue;
      if (/\/(user\/icon|theme|course\/overviewfiles)\//i.test(url.searchParams.get('file') || url.pathname)) continue;
      if (DOCUMENT_EXT.test(filenameFromUrl(url))) return url;
    } catch {
      // Skip malformed resource links.
    }
  }
  throw new Error('No downloadable file found in this Moodle resource.');
}

async function resolveDownloadTarget(item, signal, origin) {
  let url = new URL(item.url);
  const resource = /\/mod\/resource\/view\.php$/i.test(url.pathname);
  if (!MoodleSites.allowed(url, origin) || (!resource && !isPluginFile(url))) throw new Error('Invalid Moodle resource link.');
  if (!await MoodleSites.granted(origin)) throw new Error('Site access removed. Enable this portal to download.');
  if (resource) url.searchParams.set('redirect', '1');

  // Probe direct and embedded files too. Expired sessions can return login
  // HTML with HTTP 200 even for a URL ending in .pdf.
  for (let step = 0; step < 2; step++) {
    let response;
    try {
      response = await fetch(url.href, { credentials: 'include', redirect: 'follow', signal });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new Error('Cannot reach this file. Check your login, connection and portal permissions.');
    }
    const target = new URL(response.url);
    if (!MoodleSites.downloadTarget(target, origin) || /\/login(?:\/|$)/i.test(target.pathname)) throw new Error(SESSION_ERROR);
    if (!response.ok) throw new Error('HTTP ' + response.status + ' while opening resource.');
    const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (mime !== 'text/html' && mime !== 'application/xhtml+xml') {
      if (!MIME_EXT[mime] && !/^(application\/(?:octet-stream|force-download|x-download|download|binary)|binary\/octet-stream)$/.test(mime)) {
        throw new Error('The server did not return a document.');
      }
      return { url: target.href, fileName: chooseFilename(response, target, mime, item) };
    }
    if (target.origin !== origin) throw new Error(SESSION_ERROR);
    const html = await response.text();
    const loginForm = /<form\b[^>]*\/login\/index\.php|<input\b[^>]*type\s*=\s*["']password/i.test(html);
    const resourceWrapper = /<(?:object|iframe|embed)\b[^>]*pluginfile\.php|\bresourceworkaround\b/i.test(html);
    if (/<body\b[^>]*\bid=["']page-login-index/i.test(html) || (loginForm && !resourceWrapper)) {
      throw new Error(SESSION_ERROR);
    }
    if (!resource || step > 0) break;
    url = extractEmbeddedFileUrl(html, target);
  }
  throw new Error('Moodle returned a web page instead of a file.');
}

// Serialise session writes from popup commands and Chrome download events.
// Network probes run outside the queue so cancellation can interrupt them.
let queue = Promise.resolve();
let probe = null;

function enqueue(task) {
  const result = queue.then(task);
  queue = result.catch(error => console.error('Course download worker', error.name));
  return result;
}

async function readJob() {
  return (await chrome.storage.session.get(JOB_KEY))[JOB_KEY] || null;
}

async function saveJob(job) {
  await chrome.storage.session.set({ [JOB_KEY]: job });
  const running = job.status === 'running';
  const text = running ? (job.completed + job.failed) + '/' + job.total :
    job.cancelled ? '' : job.failed ? '!' : '✓';
  const color = running ? '#0F8A9C' : job.failed ? '#B45309' : '#15803D';
  await Promise.allSettled([
    chrome.action.setBadgeText({ text }),
    chrome.action.setBadgeBackgroundColor({ color }),
    chrome.runtime.sendMessage({ type: 'JOB_PROGRESS', job }) // Popup may be closed.
  ]);
}

function failItem(job, item, error) {
  item.status = 'error';
  item.error = error.message || String(error);
  job.failed++;
}

// A download ID means Chrome accepted the request, not that a file was saved.
// Query immediately for very small files and again when Chrome wakes the worker.
async function checkDownload(job, item) {
  const [record] = await chrome.downloads.search({ id: item.downloadId });
  if (record?.state === 'in_progress') return;
  if (record?.state !== 'complete') {
    failItem(job, item, record?.error || 'Download interrupted or removed.');
  } else if (/html/i.test(record.mime) || (record.finalUrl && !MoodleSites.downloadTarget(new URL(record.finalUrl), job.origin || MoodleSites.primary))) {
    failItem(job, item, SESSION_ERROR);
  } else {
    item.status = 'done';
    item.resolvedFilename = record.filename?.split(/[\\/]/).pop() || item.resolvedFilename;
    job.completed++;
  }
}

async function advance(job) {
  const item = job.items.find(entry => ['queued', 'resolving'].includes(entry.status));
  if (!item) {
    job.status = job.failed ? 'done_with_errors' : 'done';
    job.finishedAt = Date.now();
    await saveJob(job);
    return;
  }

  item.status = 'resolving';
  await saveJob(job);
  const controller = new AbortController();
  probe = controller;
  const timeout = setTimeout(() => controller.abort(), 18000);
  resolveDownloadTarget(item, controller.signal, job.origin || MoodleSites.primary)
    .then(target => ({ target }), error => ({ error }))
    .then(({ target, error }) => {
      clearTimeout(timeout);
      controller.abort(); // Stop fetching the binary. Chrome handles the actual download.
      enqueue(async () => {
        if (probe !== controller) return; // Cancelled or replaced while fetching.
        probe = null;
        try {
          if (error) throw error;
          item.resolvedFilename = target.fileName;
          item.downloadId = await chrome.downloads.download({
            url: target.url,
            filename: CourseFolder.path(job, item),
            conflictAction: 'uniquify',
            saveAs: false
          });
          item.status = 'downloading';
        } catch (err) {
          failItem(job, item, err.name === 'AbortError' ? 'Timed out opening resource.' : err);
          await advance(job);
          return;
        }
        await saveJob(job);
        await checkDownload(job, item);
        if (item.status !== 'downloading') await advance(job);
      });
    });
}

async function resumeJob(id) {
  const job = await readJob();
  if (job?.status !== 'running' || probe) return job;
  const active = job.items.find(item => item.status === 'downloading');
  if (id != null && active?.downloadId !== id) return job;
  if (active) {
    if (active.downloadId == null) {
      failItem(job, active, 'Download tracking unavailable. Check Chrome Downloads.');
    } else {
      await checkDownload(job, active);
      if (active.status === 'downloading') return job;
    }
  }
  await advance(job);
  return job;
}

async function cancelJob(job) {
  probe?.abort();
  probe = null;
  for (const item of job.items) {
    if (item.status === 'downloading' && item.downloadId != null) {
      await chrome.downloads.cancel(item.downloadId);
      const [record] = await chrome.downloads.search({ id: item.downloadId });
      if (record?.state === 'complete') {
        await checkDownload(job, item);
        continue;
      }
    }
    if (['queued', 'resolving', 'downloading'].includes(item.status)) item.status = 'cancelled';
  }
  job.cancelled = true;
  job.status = 'cancelled';
  job.finishedAt = Date.now();
  await saveJob(job);
}

async function handleMessage(message) {
  if (message.type === 'GET_JOB_STATE') return { ok: true, job: await resumeJob() };

  const job = await readJob();
  const running = job?.status === 'running';
  if (message.type === 'CANCEL_DOWNLOADS') {
    if (running) await cancelJob(job);
    return { ok: true, job };
  }

  if (running) return { ok: false, error: 'A download batch is already running.' };
  if (message.type === 'CLEAR_JOB_STATE') {
    await chrome.storage.session.remove(JOB_KEY);
    await chrome.action.setBadgeText({ text: '' });
    return { ok: true };
  }

  if (!Array.isArray(message.items) || !message.items.length) {
    return { ok: false, error: 'No files selected.' };
  }
  if (!await MoodleSites.granted(message.origin) ||
      message.items.some(item => !MoodleSites.allowed(new URL(item.url), message.origin))) {
    return { ok: false, error: 'Select files from one enabled Moodle site.' };
  }
  const batch = {
    origin: message.origin,
    status: 'running',
    cancelled: false,
    courseName: message.courseName || 'Course',
    courseKey: message.courseKey || '',
    folderName: CourseFolder.segment(message.folderName, CourseFolder.parse(message.courseName).folder),
    organizeByFolder: Boolean(message.organizeByFolder),
    total: message.items.length,
    completed: 0,
    failed: 0,
    startedAt: Date.now(),
    items: message.items.map(({ id, title, section, url, isPdf, fileType, filename, courseFolder }) => ({
      id, title, section, url, isPdf, fileType, filename, courseFolder, status: 'queued', error: ''
    }))
  };
  await advance(batch);
  return { ok: true, job: batch };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!['START_DOWNLOADS', 'GET_JOB_STATE', 'CANCEL_DOWNLOADS', 'CLEAR_JOB_STATE'].includes(message?.type)) {
    return false;
  }
  enqueue(() => handleMessage(message)).then(sendResponse, err => sendResponse({ ok: false, error: err.message }));
  return true;
});

chrome.downloads.onChanged.addListener(delta => {
  if (['complete', 'interrupted'].includes(delta.state?.current)) enqueue(() => resumeJob(delta.id));
});
chrome.downloads.onErased.addListener(id => enqueue(() => resumeJob(id)));
