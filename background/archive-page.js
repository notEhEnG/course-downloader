'use strict';

// A temporary file in the extension's private storage keeps large videos out
// of JS memory. Only its blob URL is handed to the browser's download manager.
let busy = false;

async function buildArchive(job, archiveFile) {
  const send = async (event, data = {}) => {
    const response = await chrome.runtime.sendMessage({ type: 'ZIP_EVENT', key: job.archiveKey, event, ...data });
    if (!response?.ok) throw new Error('ZIP session ended.');
    return response;
  };
  // Resolve up to three selected documents concurrently. Only the first
  // stream is consumed, preserving ZIP order, duplicate naming and progress.
  // Videos, archives and unknown formats run alone.
  const pending = [];
  function prepare(index, item, event = 'begin', openingTimeout = false) {
    const controller = new AbortController();
    const { signal } = controller;
    const prefetched = event === 'begin' && pending.length > 0;
    const ready = send(event, { index, openingTimeout }).then(async ({ granted }) => {
      signal.throwIfAborted();
      if (!granted) return { error: new Error('Site access removed. Enable this portal and try again.') };
      const timer = setTimeout(() => controller.abort(), 45000);
      try {
        const target = await resolveDownloadTarget(item, signal, job.origin, false, () => granted);
        signal.throwIfAborted();
        return { target };
      } catch (error) {
        const retryOpening = event === 'begin' && signal.aborted && error.name === 'AbortError' &&
          (item.fileType === 'MP4' || item.fileType === 'VIDEO');
        return { error, retryOpening };
      } finally {
        // Waiting for earlier entries is not a network stall.
        clearTimeout(timer);
      }
    }).catch(fatal => ({ fatal }));
    return { index, item, controller, ready, prefetched };
  }

  let output;
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(archiveFile, { create: true });
    output = await handle.createWritable();
    const zip = new ZipWriter(output);
    let packed = 0;
    const queued = [...job.items.entries()].filter(([, item]) => item.status === 'queued');
    let next = 0;
    while (next < queued.length || pending.length) {
      while (next < queued.length && pending.length < 3) {
        const [index, item] = queued[next];
        const documentFile = /^(PDF|DOCX?|PPTX?|XLSX?|OD[PTS]|TXT|CSV)$/.test(item.fileType);
        if (!documentFile && pending.length) break;
        pending.push(prepare(index, item));
        next++;
        if (!documentFile) break;
      }
      const { index, item, controller, ready, prefetched } = pending[0];
      const { target, error, fatal, retryOpening } = await ready;
      if (fatal) throw fatal;
      // No ZIP entry or transfer has started. Ask the worker for fresh
      // permission before reopening a timed-out video link once.
      if (retryOpening) {
        pending[0] = prepare(index, item, 'retry', true);
        continue;
      }
      let timer;
      let retry = false;
      const armTimeout = () => {
        clearTimeout(timer);
        timer = setTimeout(() => controller.abort(), 45000);
      };
      armTimeout();
      try {
        if (error) throw error;
        const response = target.response;
        if (!response.body || response.status === 206 || response.headers.get('content-length') === '0') {
          throw new Error('Incomplete or empty file. Try opening it on the course page.');
        }
        const mp4 = /\.mp4$/i.test(target.fileName);
        const total = response.headers.has('content-encoding') ? null : Number(response.headers.get('content-length')) || null;
        let received = 0;
        const progress = () => send('progress', { index, received, total, mp4 });
        await progress();
        const named = { ...item, courseName: item.courseName || job.courseName };
        named.resolvedFilename = CourseFolder.rename(named, target.fileName, job.renameMode);
        let last = performance.now();
        const path = await zip.add(CourseFolder.path(job, named), response.body, {
          signal: controller.signal,
          expectedBytes: total,
          async onChunk(bytes) {
            received += bytes;
            if (performance.now() - last < 600) return;
            armTimeout();
            last = performance.now();
            await progress();
          }
        });
        await send('packed', { index, path });
        packed++;
      } catch (error) {
        if (error.fatal || error.name === 'QuotaExceededError') throw error;
        // A queued response can expire before its first read. The writer has
        // rolled back the header. Re-check permission and resolve once afresh.
        if (prefetched && error.interruptedBeforeData && !controller.signal.aborted) {
          retry = true;
          continue;
        }
        const reason = controller.signal.aborted ? 'No response for 45 seconds. Try again.' :
          error.name === 'Error' ? error.message : 'File transfer interrupted. Try again.';
        await send('failed', { index, reason });
      } finally {
        clearTimeout(timer);
        controller.abort();
        if (retry) pending[0] = prepare(index, item, 'retry');
        else pending.shift();
      }
    }
    if (!packed) {
      await output.abort();
      await send('abort', { reason: 'No files could be added to the ZIP.' });
      return;
    }
    await send('finalizing');
    await zip.finish();
    output = null;
    const file = await handle.getFile();
    const url = URL.createObjectURL(new Blob([file], { type: 'application/zip' }));
    // Closing this document revokes the blob after the browser finishes saving.
    await send('ready', { url });
  } catch {
    for (const request of pending) request.controller.abort();
    if (output) await output.abort().catch(() => {});
    await send('abort', { reason: 'ZIP preparation failed. Check free space or choose separate files in Edit.' }).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'BUILD_ARCHIVE' || busy || sender?.id !== chrome.runtime.id ||
      sender.tab || sender.url !== new URL('service-worker.js', location.href).href) return false;
  busy = true;
  MoodleSites = createMoodleSites(message.rules);
  reply({ started: true });
  void buildArchive(message.job, message.archiveFile);
  return false;
});
