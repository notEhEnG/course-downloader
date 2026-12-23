'use strict';

importScripts('../course.js', '../sites.js', 'session.js', 'history.js', 'resources.js', 'archive.js');

// Chrome injects these scripts only on granted sites. Reconcile existing
// grants after updates too. File hosts never get their own content script.
async function syncPortalScripts() {
  if (!chrome.scripting?.getRegisteredContentScripts) return;
  const { origins = [] } = await chrome.permissions.getAll();
  const registered = await chrome.scripting.getRegisteredContentScripts();
  const prefix = 'course-preload-';
  const wanted = new Map();
  for (const origin of MoodleSites.optional) {
    if (!MoodleSites.permissions(origin).origins.every(pattern => origins.includes(pattern))) continue;
    const lesson = origin === MoodleSites.kolektif;
    const paths = lesson ? ['/path-player*', '/course-player*', '/course/*'] :
      ['/my/courses.php*', '/*/my/courses.php*'];
    const id = prefix + new URL(origin).hostname;
    wanted.set(id, { id, matches: paths.map(path => origin + path), runAt: 'document_end',
      js: lesson ? ['popup/learnworlds.js'] : ['popup/scanner.js', 'popup/preload.js'] });
  }
  const remove = [];
  for (const script of registered) {
    if (!script.id.startsWith(prefix)) continue;
    const next = wanted.get(script.id);
    if (next && next.runAt === script.runAt && next.js.join() === script.js?.join() &&
        next.matches.every(pattern => script.matches.includes(pattern)) && next.matches.length === script.matches.length) {
      wanted.delete(script.id);
    } else remove.push(script.id);
  }
  if (remove.length) await chrome.scripting.unregisterContentScripts({ ids: remove });
  if (wanted.size) await chrome.scripting.registerContentScripts([...wanted.values()]);
}

function refreshPortalScripts() {
  return enqueue(syncPortalScripts);
}
chrome.permissions.onAdded?.addListener(refreshPortalScripts);
chrome.permissions.onRemoved?.addListener(refreshPortalScripts);
chrome.runtime.onInstalled?.addListener(refreshPortalScripts);
chrome.runtime.onStartup?.addListener(refreshPortalScripts);

const JOB_KEY = 'downloadJob';
const RECOVERY_ALARM = DownloadSession.isPrivate ? 'private-download-recovery' : 'course-download-recovery';

// Keep progress polling responsive while the worker is active. A periodic
// alarm can wake a suspended worker even if its in-memory timers disappeared.
async function setRecoveryAlarm(enabled) {
  if (!chrome.alarms) return;
  try {
    if (enabled) await chrome.alarms.create(RECOVERY_ALARM, { periodInMinutes: 1 });
    else await chrome.alarms.clear(RECOVERY_ALARM);
  } catch {
    // Download events and reopening the popup also resume the queue.
  }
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
  const job = await DownloadSession.get(JOB_KEY);
  // Ignore any old spanning-mode record belonging to a different context.
  return job && !!job.incognito === DownloadSession.isPrivate ? job : null;
}

async function saveJob(job, updateBadge = true) {
  await DownloadSession.set(JOB_KEY, job);
  if (job.status !== 'running') await setRecoveryAlarm(false);
  const updates = [chrome.runtime.sendMessage({ type: 'JOB_PROGRESS', job })]; // Popup may be closed.
  if (updateBadge && !DownloadSession.isPrivate) {
    const running = job.status === 'running';
    const finished = job.completed + job.failed + (job.skipped || 0) + (job.packed || 0);
    const text = running ? finished + '/' + job.total : job.cancelled ? '' : job.failed ? '!' : '✓';
    const color = job.failed ? '#8b3543' : '#0077b6';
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
  const address = record.finalUrl || record.url;
  if (!address) return false;
  try {
    return MoodleSites.downloadTarget(new URL(address), job.origin || MoodleSites.primary);
  } catch {
    return false;
  }
}

function basename(filename) {
  return filename?.split(/[\\/]/).pop();
}

// Only clean up the just-completed handoff belonging to this active item.
async function discardRejectedFile(job, item, record) {
  if (job.status !== 'running' || item.status !== 'downloading' ||
      !Number.isInteger(item.downloadId) || record.id !== item.downloadId ||
      (record.byExtensionId && record.byExtensionId !== chrome.runtime.id)) return false;
  // An old completed entry may now point to a replacement at the same path.
  if (record.endTime && Date.now() - Date.parse(record.endTime) > 60000) return false;
  try {
    await chrome.downloads.removeFile(record.id);
  } catch { return false; }
  try { await chrome.downloads.erase({ id: record.id }); } catch { /* File already removed. */ }
  return true;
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
    const removed = await discardRejectedFile(job, item, record);
    await failItem(job, item, removed ? SESSION_ERROR : SESSION_ERROR + ' Check Downloads for an invalid file.');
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
  let history;
  if (job.skipSaved) {
    try {
      history = await DownloadHistory.read();
    } catch (error) {
      console.error('Course download history', error.name);
    }
  }
  for (const item of job.items) {
    if (!['queued', 'resolving'].includes(item.status)) continue;
    if (history?.entries?.length && !item.redownload) {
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
  // A fetch that takes 30 s to respond can end an MV3 worker. Give slow
  // recordings more time while keeping each probe below that limit.
  const video = item.fileType === 'MP4' || item.fileType === 'VIDEO';
  const timeout = setTimeout(() => controller.abort(), video ? 25000 : 18000);
  resolveDownloadTarget(item, controller.signal, job.origin || MoodleSites.primary)
    .then(target => ({ target }), error => ({ error }))
    .then(({ target, error }) => {
      clearTimeout(timeout);
      const timedOut = controller.signal.aborted && error?.name === 'AbortError';
      controller.abort(); // Chrome handles the actual binary download.
      enqueue(async () => {
        if (probe !== controller) return; // Cancelled or replaced while fetching.
        probe = null;
        // Cancellation clears probe above. Only retry the opening timeout,
        // never a rejected response or a handoff to Chrome. startItem saves
        // the retry flag and resolveDownloadTarget rechecks site access.
        if (timedOut && video && !item.retried) {
          item.retried = true;
          return startItem(job, item);
        }
        try {
          if (timedOut) throw new Error(video
            ? 'Video link timed out twice. Refresh the course and try again.'
            : 'Timed out opening resource.');
          if (error) throw error;
          if (/\.mp4$/i.test(target.fileName)) {
            item.fileType = 'MP4';
            item.isPdf = false;
          }
          const namedItem = { ...item, courseName: item.courseName || job.courseName };
          item.resolvedFilename = CourseFolder.rename(namedItem, target.fileName, job.renameMode || 'original');
          // Persist the handoff before invoking Chrome. If interrupted after
          // acceptance but before storing its ID, do not submit the file twice.
          item.status = 'downloading';
          await saveJob(job, false);
          item.downloadId = await chrome.downloads.download({
            url: target.url,
            filename: CourseFolder.path(job, item),
            conflictAction: 'uniquify',
            saveAs: false
          });
          item.bytesReceived = 0;
          item.totalBytes = null;
        } catch (err) {
          await failItem(job, item, err.name === 'AbortError' ? 'Download interrupted. Check browser downloads.' : err);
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
  if (job.archiveKey) return resumeArchive(job, id);
  const active = job.items.find(item => item.status === 'downloading');
  if (id != null && active?.downloadId !== id) return job;
  if (active) {
    if (active.downloadId == null) {
      await failItem(job, active, 'Download tracking unavailable. Check your browser downloads.');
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

// Chrome can finish between a user's click and the cancel call. The final
// download state takes precedence, including when cancel() rejects.
async function cancelAndInspect(id) {
  try { await chrome.downloads.cancel(id); } catch { /* Reconcile below. */ }
  try {
    const [record] = await chrome.downloads.search({ id });
    if (record?.state === 'in_progress') throw new Error('Download still running. Try cancelling again.');
    return record;
  } catch (error) {
    pollDownload(id);
    throw error;
  }
}

async function cancelJob(job) {
  stopPolling();
  if (job.archiveKey) return cancelArchive(job);
  probe?.abort();
  probe = null;
  for (const item of job.items) {
    if (item.status === 'downloading' && item.downloadId != null) {
      const record = await cancelAndInspect(item.downloadId);
      if (record?.state === 'complete') {
        await checkDownload(job, item, record);
        continue;
      }
    }
    if (['queued', 'resolving', 'downloading'].includes(item.status)) item.status = 'cancelled';
  }
  job.cancelled = job.items.some(item => item.status === 'cancelled');
  job.status = job.cancelled ? 'cancelled' : job.failed ? 'done_with_errors' : 'done';
  job.finishedAt = Date.now();
  await saveJob(job);
}

async function inspectResource(item) {
  const origin = MoodleSites.source(item?.url);
  if (!origin) return { error: 'Invalid course file link.' };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const target = await resolveDownloadTarget({ ...item, isPdf: false }, controller.signal, origin);
    return { fileType: target.fileName.split('.').pop().toUpperCase() };
  } catch (error) {
    return { error: error.name === 'AbortError' ? 'Timed out opening resource.' : error.message };
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

async function handleMessage(message, sender = {}) {
  if (DownloadSession.isPrivate) {
    if (message.type === 'GET_HISTORY') return { days: 0, entries: [] };
    if (message.type === 'SET_HISTORY' || message.type === 'CLEAR_HISTORY') {
      return { ok: false, error: 'History is unavailable in private windows.' };
    }
  }
  switch (message.type) {
    case 'GET_JOB_STATE': return { ok: true, job: await resumeJob() };
    case 'GET_HISTORY': return DownloadHistory.list();
    case 'SET_HISTORY': return DownloadHistory.setDays(message.days);
    case 'CLEAR_HISTORY': return DownloadHistory.clear();
    case 'MATCH_HISTORY': return DownloadSession.isPrivate || message.incognito ? { ids: [], days: 0 } : DownloadHistory.matches(message.items, message.track);
    case 'ZIP_EVENT': return archiveEvent(message, sender);
    case 'CHECK_FILE_TYPE': return inspectResource(message.item);
  }

  const job = await readJob();
  const running = job?.status === 'running';
  if (message.type === 'CANCEL_DOWNLOADS') {
    if (running) await cancelJob(job);
    return { ok: true, job };
  }

  if (running) return { ok: false, error: 'A download batch is already running.' };
  if (message.type === 'CLEAR_JOB_STATE') {
    // A different popup may have finished another batch in the meantime.
    if (message.startedAt != null && (message.startedAt !== job?.startedAt ||
        message.courseKey !== job.courseKey)) return { ok: true, job };
    await DownloadSession.remove(JOB_KEY);
    if (!DownloadSession.isPrivate) await chrome.action.setBadgeText({ text: '' });
    return { ok: true };
  }

  if (message.incognito && !DownloadSession.isPrivate) {
    return { ok: false, error: 'Reopen the extension in the private window.' };
  }
  if (!Array.isArray(message.items) || !message.items.length) {
    return { ok: false, error: 'No files selected.' };
  }
  if (!await MoodleSites.granted(message.origin) ||
      message.items.some(item => MoodleSites.source(item?.url) !== message.origin)) {
    return { ok: false, error: 'Select files from one enabled site.' };
  }
  if (message.origin === MoodleSites.kolektif) {
    const hosted = message.items.find(item => new URL(item.url).origin === MoodleSites.fileStore);
    if (hosted && !await MoodleSites.granted(message.origin, hosted.url)) {
      return { ok: false, error: 'Allow file access on Kolektif and rescan before downloading.' };
    }
  }
  const batch = {
    origin: message.origin,
    status: 'running',
    cancelled: false,
    courseName: message.courseName || 'Course',
    courseKey: message.courseKey || '',
    folderName: CourseFolder.segment(message.folderName, CourseFolder.parse(message.courseName).folder),
    renameMode: ['smart', 'title'].includes(message.renameMode) ? message.renameMode : 'original',
    skipSaved: Boolean(message.skipSaved),
    incognito: DownloadSession.isPrivate,
    total: message.items.length,
    completed: 0,
    failed: 0,
    skipped: 0,
    startedAt: Date.now(),
    items: message.items.map(({ id, title, section, url, isPdf, fileType, filename, courseFolder, courseName, revision, redownload }) => ({
      id, title, section, url, isPdf, fileType, filename, courseFolder, courseName,
      redownload: redownload === true,
      revision: typeof revision === 'string' && revision.length <= 100 ? revision : '', status: 'queued', error: ''
    }))
  };
  if (batch.incognito) batch.skipSaved = false;
  if (message.bundle && batch.total > 1) await startArchive(batch);
  else {
    await setRecoveryAlarm(true);
    await advance(batch);
  }
  return { ok: true, job: batch };
}

const messageTypes = new Set([
  'START_DOWNLOADS', 'GET_JOB_STATE', 'CANCEL_DOWNLOADS', 'CLEAR_JOB_STATE',
  'GET_HISTORY', 'SET_HISTORY', 'CLEAR_HISTORY', 'MATCH_HISTORY', 'CHECK_FILE_TYPE', 'ZIP_EVENT'
]);
// An extension page may be an iframe, a side panel or a tab. Check the
// sending document itself and restrict each page to its own commands.
function trustedSender(type, sender) {
  if (!sender || sender.id !== chrome.runtime.id || typeof sender.url !== 'string') return false;
  const path = type === 'ZIP_EVENT' ? archivePage : 'popup/popup.html';
  return sender.url.split(/[?#]/, 1)[0] === chrome.runtime.getURL(path);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Scripts already running in a tab can outlive a permission removal.
  // Derive the portal from Chrome's sender, never from message data.
  if (message?.type === 'ALLOW_COURSE_PRELOAD') {
    const url = MoodleSites.detect(sender?.url);
    if (!url || sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.tab ||
        sender.tab.incognito || !MoodleSites.optional.includes(url.origin) ||
        url.origin === MoodleSites.kolektif || !/\/my\/courses\.php$/.test(url.pathname)) return false;
    MoodleSites.granted(url.origin).then(sendResponse, () => sendResponse(false));
    return true;
  }
  if (!messageTypes.has(message?.type) || !trustedSender(message.type, sender)) return false;
  const reply = message.type === 'CHECK_FILE_TYPE'
    ? handleMessage(message)
    : enqueue(() => handleMessage(message, sender));
  reply.then(sendResponse, err => sendResponse({ ok: false, error: err.message }));
  return true;
});

chrome.alarms?.onAlarm.addListener(alarm => {
  if (alarm.name !== RECOVERY_ALARM) return;
  enqueue(async () => {
    const job = await readJob();
    if (job?.status !== 'running') return setRecoveryAlarm(false);
    await resumeJob();
  });
});

async function cleanIdleArchive() {
  const job = await readJob();
  if (job?.status !== 'running' || !job.archiveKey) await removeArchiveFile();
}

chrome.runtime.onStartup?.addListener(() => enqueue(async () => {
  if (!DownloadSession.isPrivate) await DownloadHistory.read();
  await cleanIdleArchive();
}));
// An update can leave a locked staging file from the previous version.
chrome.runtime.onInstalled?.addListener(() => enqueue(cleanIdleArchive));
chrome.windows?.onRemoved?.addListener(id => enqueue(() => {
  const key = 'preview:' + id;
  return DownloadSession.remove(key, key + ':expanded');
}));
chrome.downloads.onChanged.addListener(delta => {
  if (['complete', 'interrupted'].includes(delta.state?.current)) enqueue(() => resumeJob(delta.id));
});
chrome.downloads.onErased.addListener(id => enqueue(() => resumeJob(id)));
