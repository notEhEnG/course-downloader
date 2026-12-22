'use strict';

// The worker owns the download ID and history. Only the offscreen page writes
// the temporary archive. Its messages must belong to this specific batch.
const archivePage = 'background/archive.html';
const archiveFile = 'course-downloader-staging.zip';

async function archivePageOpen() {
  if (!chrome.offscreen) return false;
  if (chrome.offscreen.hasDocument) return chrome.offscreen.hasDocument();
  return (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length > 0;
}

async function removeArchiveFile() {
  // Closing the offscreen document can return before Chrome releases the
  // writer. Await retries in the worker queue so none can delete the next ZIP.
  const delays = [50, 150, 400, 800, 1600];
  for (let attempt = 0; ; attempt++) {
    try {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(archiveFile);
      return;
    } catch (error) {
      if (error.name === 'NotFoundError') return;
      if (error.name !== 'NoModificationAllowedError' || attempt === delays.length) {
        console.error('Temporary ZIP cleanup', error.name);
        return;
      }
      await new Promise(resolve => setTimeout(resolve, delays[attempt]));
    }
  }
}

async function releaseArchive() {
  stopPolling();
  try {
    if (await archivePageOpen()) await chrome.offscreen.closeDocument();
  } catch (error) {
    console.error('ZIP document cleanup', error.name);
  }
  await removeArchiveFile();
}

async function finishArchive(job, outcome, detail = '') {
  const saved = [];
  const failed = [];
  for (const item of job.items) {
    if (item.status === 'skipped' || item.status === 'error') continue;
    if (outcome === 'saved' && item.status === 'packed') {
      item.status = 'done';
      item.downloadId = job.archiveId;
      saved.push(item);
    } else if (outcome === 'cancelled') {
      item.status = 'cancelled';
    } else {
      item.status = 'error';
      item.error = detail || 'ZIP was not saved. Try again or choose separate files.';
      job.failed++;
      failed.push(item);
    }
  }
  job.completed = saved.length;
  job.packed = 0;
  job.cancelled = outcome === 'cancelled';
  job.status = job.cancelled ? 'cancelled' : job.failed ? 'done_with_errors' : 'done';
  job.archiveError = detail;
  job.finishedAt = Date.now();
  try {
    if (saved.length) await DownloadHistory.recordBatch(job, saved);
    if (failed.length) await DownloadHistory.recordBatch(job, failed, 'failed');
  } catch (error) { console.error('ZIP history', error.name); }
  await releaseArchive();
  await saveJob(job);
  return job;
}

async function startArchive(job) {
  if (!chrome.offscreen?.createDocument) {
    throw new Error('ZIP needs a newer browser. Turn off ZIP in Edit to save separate files.');
  }
  if (job.skipSaved) {
    const check = job.items.filter(item => !item.redownload);
    const saved = new Set((await DownloadHistory.matches(check)).ids);
    for (const item of job.items) {
      if (item.redownload || !saved.has(item.id)) continue;
      item.status = 'skipped';
      job.skipped++;
    }
  }
  const remaining = job.items.filter(item => item.status === 'queued');
  if (!remaining.length) {
    job.status = 'done';
    job.finishedAt = Date.now();
    await saveJob(job);
    return;
  }
  Object.assign(job, CourseFolder.archiveLayout(remaining, job.folderName));
  job.archiveKey = crypto.randomUUID();
  job.packed = 0;
  job.phase = 'collecting';
  await saveJob(job);
  await setRecoveryAlarm(true);
  try {
    if (await archivePageOpen()) await releaseArchive();
    await chrome.offscreen.createDocument({
      url: archivePage, reasons: ['BLOBS'],
      justification: 'Stream selected course files into one temporary ZIP and keep it available until the browser saves it.'
    });
    const { host_permissions, optional_host_permissions } = chrome.runtime.getManifest();
    const reply = await chrome.runtime.sendMessage({
      type: 'BUILD_ARCHIVE', job, archiveFile, rules: { host_permissions, optional_host_permissions }
    });
    if (!reply?.started) throw new Error('ZIP did not start');
  } catch {
    await finishArchive(job, 'failed', 'Cannot prepare a ZIP. Try separate files in Edit.');
  }
}

async function resumeArchive(job, id) {
  if (id != null && id !== job.archiveId) return job;
  if (job.archiveId == null) {
    if (!await archivePageOpen()) return finishArchive(job, 'failed', 'ZIP preparation was interrupted.');
    return job;
  }
  const [record] = await chrome.downloads.search({ id: job.archiveId });
  if (record?.state === 'in_progress') {
    pollDownload(job.archiveId);
    return job;
  }
  if (record?.state === 'complete' && record.exists !== false &&
      (!record.byExtensionId || record.byExtensionId === chrome.runtime.id)) {
    job.archiveName = basename(record.filename) || job.archiveName;
    return finishArchive(job, 'saved');
  }
  if (record?.error === 'USER_CANCELED') return finishArchive(job, 'cancelled');
  return finishArchive(job, 'failed', 'ZIP save interrupted. Check browser downloads and retry.');
}

async function cancelArchive(job) {
  if (job.archiveId != null) {
    const record = await cancelAndInspect(job.archiveId);
    if (record?.state === 'complete') return resumeArchive(job, job.archiveId);
  }
  return finishArchive(job, 'cancelled');
}

async function archiveEvent(message, sender) {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL(archivePage)) return { ok: false };
  const job = await readJob();
  if (job?.status !== 'running' || !job.archiveKey || job.archiveKey !== message.key || job.archiveId != null) {
    return { ok: false };
  }
  const item = job.items[message.index];
  switch (message.event) {
    case 'begin':
      if (item?.status !== 'queued') return { ok: false };
      item.status = 'resolving';
      await saveJob(job, false);
      return { ok: true, granted: await MoodleSites.granted(job.origin, item.url) };
    case 'retry': {
      const opening = message.openingTimeout === true && item?.status === 'resolving' &&
        ['VIDEO', 'MP4'].includes(item.fileType) && (item.bytesReceived ?? 0) === 0;
      const dropped = !message.openingTimeout && item?.status === 'downloading' && item.bytesReceived === 0;
      if ((!opening && !dropped) || item.retried) return { ok: false };
      item.retried = true;
      item.status = 'resolving';
      await saveJob(job, false);
      return { ok: true, granted: await MoodleSites.granted(job.origin, item.url) };
    }
    case 'progress':
      if (!item || !['resolving', 'downloading'].includes(item.status)) return { ok: false };
      item.status = 'downloading';
      item.bytesReceived = message.received;
      item.totalBytes = message.total;
      if (message.mp4) { item.fileType = 'MP4'; item.isPdf = false; }
      await saveJob(job, false);
      break;
    case 'packed':
      if (!item || !['resolving', 'downloading'].includes(item.status)) return { ok: false };
      item.status = 'packed';
      item.resolvedFilename = basename(message.path);
      job.packed++;
      await saveJob(job);
      break;
    case 'failed':
      if (!item || !['resolving', 'downloading'].includes(item.status)) return { ok: false };
      await failItem(job, item, new Error(message.reason));
      await saveJob(job);
      break;
    case 'finalizing':
      if (!job.packed) return { ok: false };
      job.phase = 'finalizing';
      await saveJob(job, false);
      break;
    case 'ready':
      if (job.phase !== 'finalizing' || !message.url?.startsWith('blob:' + chrome.runtime.getURL(''))) {
        return { ok: false };
      }
      try {
        job.phase = 'saving';
        job.archiveId = await chrome.downloads.download({
          url: message.url, filename: CourseFolder.archivePath(job), conflictAction: 'uniquify', saveAs: false
        });
        await saveJob(job, false);
        pollDownload(job.archiveId);
      } catch {
        await finishArchive(job, 'failed', 'Unable to save the ZIP. Check disk space and retry.');
      }
      break;
    case 'abort':
      await finishArchive(job, 'failed', message.reason);
      break;
    default: return { ok: false };
  }
  return { ok: true };
}
