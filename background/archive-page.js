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
  let output;
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(archiveFile, { create: true });
    output = await handle.createWritable();
    const zip = new ZipWriter(output);
    let packed = 0;
    for (const [index, item] of job.items.entries()) {
      if (item.status !== 'queued') continue;
      const { granted } = await send('begin', { index });
      const controller = new AbortController();
      let timer;
      const armTimeout = () => {
        clearTimeout(timer);
        timer = setTimeout(() => controller.abort(), 45000);
      };
      armTimeout();
      try {
        const target = await resolveDownloadTarget(item, controller.signal, job.origin, false, () => granted);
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
        const reason = controller.signal.aborted ? 'No response for 45 seconds. Try again.' :
          error.name === 'Error' ? error.message : 'File transfer interrupted. Try again.';
        await send('failed', { index, reason });
      } finally {
        clearTimeout(timer);
        controller.abort();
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
