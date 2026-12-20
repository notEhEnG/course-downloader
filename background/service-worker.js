'use strict';

importScripts('../course.js', '../sites.js', 'history.js');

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

async function resolveDownloadTarget(item, signal, origin, preview = false) {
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
      if (preview && MIME_EXT[mime] !== 'pdf' && (MIME_EXT[mime] ||
          !/\.pdf$/i.test(parseContentDispositionFilename(response.headers.get('content-disposition') || '') || filenameFromUrl(target)))) {
        throw new Error('This resource did not return a PDF.');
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

// Serialise session and history writes from popup commands and download events.
// Network probes run outside the queue so cancellation can interrupt them.
let queue = Promise.resolve();
let probe = null;
let pollTimer = null;

function enqueue(task) {
  const result = queue.then(task);
  queue = result.catch(error => console.error('Course download worker', error.name));
  return result;
}

async function readJob() {
  return (await chrome.storage.session.get(JOB_KEY))[JOB_KEY] || null;
}

async function saveJob(job, updateBadge = true) {
  await chrome.storage.session.set({ [JOB_KEY]: job });
  const updates = [chrome.runtime.sendMessage({ type: 'JOB_PROGRESS', job })]; // Popup may be closed.
  if (updateBadge) {
    const running = job.status === 'running';
    const finished = job.completed + job.failed + (job.skipped || 0);
    const text = running ? finished + '/' + job.total : job.cancelled ? '' : job.failed ? '!' : '✓';
    const color = running ? '#0F8A9C' : job.failed ? '#B45309' : '#15803D';
    updates.push(chrome.action.setBadgeText({ text }), chrome.action.setBadgeBackgroundColor({ color }));
  }
  await Promise.allSettled(updates);
}

async function recordOutcome(job, item, status) {
  try {
    await DownloadHistory.record(job, item, status);
  } catch (error) {
    // Local history must not stop a download batch.
    console.error('Course download history', error.name);
  }
}

async function failItem(job, item, error) {
  item.status = 'error';
  item.error = error.message || String(error);
  job.failed++;
  await recordOutcome(job, item, 'failed');
}

function allowedFinalUrl(record, job) {
  if (!record.finalUrl) return true;
  try {
    return MoodleSites.downloadTarget(new URL(record.finalUrl), job.origin || MoodleSites.primary);
  } catch {
    return false;
  }
}

function basename(filename) {
  return filename?.split(/[\\/]/).pop();
}

// A Chrome download ID means the request was accepted. Its record determines the outcome.
async function checkDownload(job, item, record) {
  if (record?.state === 'in_progress') {
    const bytesReceived = record.bytesReceived ?? item.bytesReceived ?? 0;
    const totalBytes = record.totalBytes > 0 ? record.totalBytes : null;
    const changed = item.bytesReceived !== bytesReceived || item.totalBytes !== totalBytes;
    item.bytesReceived = bytesReceived;
    item.totalBytes = totalBytes;
    return changed;
  }
  if (record?.state !== 'complete' || record.exists === false) {
    await failItem(job, item, record?.error || 'Download interrupted or removed.');
  } else if (/html/i.test(record.mime) || !allowedFinalUrl(record, job)) {
    await failItem(job, item, SESSION_ERROR);
  } else {
    item.status = 'done';
    item.resolvedFilename = basename(record.filename) || item.resolvedFilename;
    job.completed++;
    await recordOutcome(job, item, 'saved');
  }
  return true;
}

function stopPolling() {
  clearTimeout(pollTimer);
  pollTimer = null;
}

function pollDownload(id) {
  if (pollTimer !== null) return;
  // Chrome does not send change events for bytesReceived.
  pollTimer = setTimeout(() => {
    pollTimer = null;
    enqueue(() => resumeJob(id));
  }, 1000);
}

async function advance(job) {
  stopPolling();
  let history = [];
  if (job.skipSaved) {
    try {
      history = (await DownloadHistory.read()).entries;
    } catch (error) {
      console.error('Course download history', error.name);
    }
  }
  for (const item of job.items) {
    if (!['queued', 'resolving'].includes(item.status)) continue;
    if (history.length) {
      const saved = await DownloadHistory.verifiedDownload(item, history);
      if (saved) {
        item.status = 'skipped';
        item.downloadId = saved.id;
        item.resolvedFilename = basename(saved.filename) || item.filename;
        job.skipped = (job.skipped || 0) + 1;
        await saveJob(job);
        continue;
      }
    }

    return startItem(job, item);
  }
  job.status = job.failed ? 'done_with_errors' : 'done';
  job.finishedAt = Date.now();
  await saveJob(job);
}

async function startItem(job, item) {
  item.status = 'resolving';
  await saveJob(job);
  const controller = new AbortController();
  probe = controller;
  const timeout = setTimeout(() => controller.abort(), 18000);
  resolveDownloadTarget(item, controller.signal, job.origin || MoodleSites.primary)
    .then(target => ({ target }), error => ({ error }))
    .then(({ target, error }) => {
      clearTimeout(timeout);
      controller.abort(); // Chrome handles the actual binary download.
      enqueue(async () => {
        if (probe !== controller) return; // Cancelled or replaced while fetching.
        probe = null;
        try {
          if (error) throw error;
          const namedItem = { ...item, courseName: item.courseName || job.courseName };
          item.resolvedFilename = CourseFolder.rename(namedItem, target.fileName, job.renameMode || 'original');
          item.downloadId = await chrome.downloads.download({
            url: target.url,
            filename: CourseFolder.path(job, item),
            conflictAction: 'uniquify',
            saveAs: false
          });
          item.status = 'downloading';
          item.bytesReceived = 0;
          item.totalBytes = null;
        } catch (err) {
          await failItem(job, item, err.name === 'AbortError' ? 'Timed out opening resource.' : err);
          await advance(job);
          return;
        }
        await saveJob(job);
        await resumeJob(item.downloadId);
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
      await failItem(job, active, 'Download tracking unavailable. Check Chrome Downloads.');
    } else {
      let record;
      try {
        [record] = await chrome.downloads.search({ id: active.downloadId });
      } catch (error) {
        pollDownload(active.downloadId);
        throw error;
      }
      const changed = await checkDownload(job, active, record);
      if (active.status === 'downloading') {
        if (changed) await saveJob(job, false);
        pollDownload(active.downloadId);
        return job;
      }
    }
  }
  await advance(job);
  return job;
}

async function cancelJob(job) {
  stopPolling();
  probe?.abort();
  probe = null;
  for (const item of job.items) {
    if (item.status === 'downloading' && item.downloadId != null) {
      try {
        await chrome.downloads.cancel(item.downloadId);
      } catch (error) {
        pollDownload(item.downloadId);
        throw error;
      }
      try {
        const [record] = await chrome.downloads.search({ id: item.downloadId });
        if (record?.state === 'complete') {
          await checkDownload(job, item, record);
          continue;
        }
      } catch (error) {
        console.error('Course download cancellation', error.name);
      }
    }
    if (['queued', 'resolving', 'downloading'].includes(item.status)) item.status = 'cancelled';
  }
  job.cancelled = true;
  job.status = 'cancelled';
  job.finishedAt = Date.now();
  await saveJob(job);
}

async function resolvePreview(item) {
  const url = MoodleSites.detect(item?.url);
  if (!url) return { error: 'Invalid Moodle resource link.' };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const target = await resolveDownloadTarget({ ...item, isPdf: true }, controller.signal, url.origin, true);
    return { url: target.url };
  } catch (error) {
    return { error: error.name === 'AbortError' ? 'Timed out opening resource.' : error.message };
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

async function handleMessage(message) {
  switch (message.type) {
    case 'GET_JOB_STATE': return { ok: true, job: await resumeJob() };
    case 'GET_HISTORY': return DownloadHistory.list();
    case 'SET_HISTORY': return DownloadHistory.setDays(message.days);
    case 'CLEAR_HISTORY': return DownloadHistory.clear();
    case 'MATCH_HISTORY': return DownloadHistory.matches(message.items);
    case 'RESOLVE_PREVIEW': return resolvePreview(message.item);
  }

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
      message.items.some(item => MoodleSites.detect(item?.url)?.origin !== message.origin)) {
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
    renameMode: ['smart', 'title'].includes(message.renameMode) ? message.renameMode : 'original',
    skipSaved: Boolean(message.skipSaved),
    total: message.items.length,
    completed: 0,
    failed: 0,
    skipped: 0,
    startedAt: Date.now(),
    items: message.items.map(({ id, title, section, url, isPdf, fileType, filename, courseFolder, courseName }) => ({
      id, title, section, url, isPdf, fileType, filename, courseFolder, courseName, status: 'queued', error: ''
    }))
  };
  await advance(batch);
  return { ok: true, job: batch };
}

const messageTypes = new Set([
  'START_DOWNLOADS', 'GET_JOB_STATE', 'CANCEL_DOWNLOADS', 'CLEAR_JOB_STATE',
  'GET_HISTORY', 'SET_HISTORY', 'CLEAR_HISTORY', 'MATCH_HISTORY', 'RESOLVE_PREVIEW'
]);
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!messageTypes.has(message?.type)) return false;
  const reply = message.type === 'RESOLVE_PREVIEW'
    ? handleMessage(message)
    : enqueue(() => handleMessage(message));
  reply.then(sendResponse, err => sendResponse({ ok: false, error: err.message }));
  return true;
});

chrome.runtime.onStartup?.addListener(() => enqueue(() => DownloadHistory.read()));
chrome.windows?.onRemoved?.addListener(id => enqueue(() => {
  const key = 'preview:' + id;
  return chrome.storage.session.remove([key, key + ':expanded']);
}));
chrome.downloads.onChanged.addListener(delta => {
  if (['complete', 'interrupted'].includes(delta.state?.current)) enqueue(() => resumeJob(delta.id));
});
chrome.downloads.onErased.addListener(id => enqueue(() => resumeJob(id)));
