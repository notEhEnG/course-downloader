import { AnnotationMode, getDocument, GlobalWorkerOptions } from './pdfjs/pdf.min.mjs';
import { loadingProgress, parsePageNumber, previewKey, readPdfBytes, resolvedPreviewUrl, selectPreview } from './preview-data.mjs';

const asset = path => new URL('./pdfjs/' + path, import.meta.url).href;
GlobalWorkerOptions.workerSrc = asset('pdf.worker.min.mjs');
const embedded = window.parent !== window && new URLSearchParams(location.search).get('embedded') === '1';
const byId = id => document.getElementById(id);
const ui = {
  close: byId('close-preview'),
  expand: byId('expand-preview'),
  original: byId('open-original'),
  context: byId('file-context'),
  title: byId('file-title'),
  files: byId('file-controls'),
  fileNavigation: byId('file-navigation'),
  selectLabel: byId('select-label'),
  selectFile: byId('select-file'),
  fileNumber: byId('file-indicator'),
  prevFile: byId('prev-file'),
  nextFile: byId('next-file'),
  viewport: byId('viewport'),
  status: byId('viewer-status'),
  error: byId('viewer-error'),
  slot: byId('page-slot'),
  pages: byId('page-controls'),
  pageNumber: byId('page-number'),
  pageCount: byId('page-indicator'),
  prevPage: byId('prev-page'),
  nextPage: byId('next-page'),
  zoomOut: byId('zoom-out'),
  zoomIn: byId('zoom-in'),
  zoomLevel: byId('zoom-level'),
  fitWidth: byId('fit-width')
};
const MAX_CANVAS_EDGE = 8192;
const MAX_CANVAS_PIXELS = 8_000_000;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 4;

let windowId;
let preview = null;
let fileIndex = 0;
let pdf = null;
let pageNumber = 1;
let zoom = null;
let renderedScale = 1;
let load = null;
let renderTask = null;
let renderRevision = 0;

function notify(message, error = false) {
  ui.status.hidden = !message || error;
  ui.error.hidden = !message || !error;
  (error ? ui.error : ui.status).textContent = message;
}

function updatePageControls() {
  ui.pages.hidden = !pdf;
  ui.zoomLevel.textContent = ui.slot.firstElementChild ? Math.round(renderedScale * 100) + '%' : '';
  if (!pdf) return;
  if (document.activeElement !== ui.pageNumber) ui.pageNumber.value = pageNumber;
  ui.pageNumber.style.width = Math.max(4.5, String(pdf.numPages).length + 1.5) + 'ch';
  ui.pageCount.textContent = '/ ' + pdf.numPages;
  ui.prevPage.disabled = pageNumber <= 1;
  ui.nextPage.disabled = pageNumber >= pdf.numPages;
  ui.zoomOut.disabled = renderedScale <= MIN_ZOOM;
  ui.zoomIn.disabled = renderedScale >= MAX_ZOOM;
  ui.fitWidth.setAttribute('aria-pressed', String(zoom === null));
}

function cancelRender() {
  renderRevision += 1;
  renderTask?.cancel();
  renderTask = null;
}

function cancelFile() {
  cancelRender();
  load?.controller.abort();
  load?.task?.destroy().catch(() => {});
  load = null;
  pdf = null;
  ui.slot.replaceChildren();
  ui.slot.removeAttribute('aria-busy');
  ui.slot.hidden = true;
  ui.viewport.scrollTo(0, 0);
  updatePageControls();
}

// Anchor the point on the paper under the viewport centre, accounting for
// centred narrow pages, padding and scrollbars. The canvas stays mounted
// during rendering so panning while zooming also affects this anchor.
function swapCanvas(canvas, resetScroll) {
  const previous = resetScroll ? null : ui.slot.firstElementChild?.getBoundingClientRect();
  const canAnchor = previous?.width > 0 && previous.height > 0;
  let x, y, centreX, centreY;
  if (canAnchor) {
    const bounds = ui.viewport.getBoundingClientRect();
    centreX = bounds.left + ui.viewport.clientLeft + ui.viewport.clientWidth / 2;
    centreY = bounds.top + ui.viewport.clientTop + ui.viewport.clientHeight / 2;
    x = (centreX - previous.left) / previous.width;
    y = (centreY - previous.top) / previous.height;
  }
  ui.slot.replaceChildren(canvas);
  ui.slot.hidden = false;
  if (!canAnchor) {
    ui.viewport.scrollTo(0, 0);
  } else {
    const page = canvas.getBoundingClientRect();
    if (!page.width || !page.height) return;
    ui.viewport.scrollBy(page.left + x * page.width - centreX, page.top + y * page.height - centreY);
  }
}

async function renderPage() {
  cancelRender();
  if (!pdf) return;
  const revision = renderRevision;
  const number = pageNumber;
  ui.slot.setAttribute('aria-busy', 'true');
  try {
    const page = await pdf.getPage(number);
    if (revision !== renderRevision) return;
    const original = page.getViewport({ scale: 1 });
    const width = Math.max(1, ui.viewport.clientWidth - 24);
    const targetScale = zoom ?? Math.min(MAX_ZOOM, width / original.width);
    const scale = Math.min(targetScale, MAX_CANVAS_EDGE / Math.max(original.width, original.height));
    const viewport = page.getViewport({ scale });
    const pixels = Math.min(window.devicePixelRatio || 1,
      MAX_CANVAS_EDGE / Math.max(viewport.width, viewport.height),
      Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height)));
    const canvas = document.createElement('canvas');
    canvas.id = 'page-canvas';
    canvas.dataset.page = number;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Page ' + number + ' of ' + pdf.numPages);
    canvas.width = Math.max(1, Math.floor(viewport.width * pixels));
    canvas.height = Math.max(1, Math.floor(viewport.height * pixels));
    canvas.style.width = viewport.width + 'px';
    canvas.style.height = viewport.height + 'px';
    renderTask = page.render({
      canvas,
      viewport,
      transform: [pixels, 0, 0, pixels, 0, 0],
      annotationMode: AnnotationMode.DISABLE
    });
    await renderTask.promise;
    if (revision !== renderRevision) return;
    renderTask = null;
    renderedScale = scale;
    swapCanvas(canvas, ui.slot.firstElementChild?.dataset.page !== String(number));
    // PDF.js already has the bytes. Warm only the next page, with no canvas.
    if (number < pdf.numPages) {
      requestIdleCallback(() => {
        if (revision === renderRevision && pdf) pdf.getPage(number + 1).catch(() => {});
      });
    }
    updatePageControls();
    notify('');
  } catch {
    if (revision !== renderRevision) return;
    renderTask = null;
    ui.slot.replaceChildren();
    ui.slot.hidden = true;
    updatePageControls();
    notify('This page could not be rendered. Try another page or open the original.', true);
  } finally {
    if (revision === renderRevision) ui.slot.removeAttribute('aria-busy');
  }
}

function setDetails(item, original) {
  const title = String(item?.title || 'PDF preview');
  ui.title.textContent = title;
  ui.title.title = title;
  ui.context.textContent = [item?.courseName, item?.section].filter(Boolean).join(' / ');
  ui.context.title = ui.context.textContent;
  ui.context.hidden = !ui.context.textContent;
  ui.fileNavigation.hidden = !preview || preview.items.length < 2;
  ui.selectLabel.hidden = !embedded || !original || typeof item?.id !== 'string' || typeof item.selected !== 'boolean';
  ui.selectFile.checked = item?.selected === true;
  ui.selectFile.disabled = item?.selectionDisabled === true;
  ui.files.hidden = ui.fileNavigation.hidden && ui.selectLabel.hidden;
  ui.prevFile.disabled = fileIndex <= 0;
  ui.nextFile.disabled = !preview || fileIndex >= preview.items.length - 1;
  ui.fileNumber.value = preview ? 'PDF ' + (fileIndex + 1) + ' / ' + preview.items.length : '';
  ui.expand.hidden = !embedded || !original;
  ui.original.hidden = !original;
  if (original) ui.original.href = original.href;
  else ui.original.removeAttribute('href');
  document.title = title === 'PDF preview' ? title : title + ' · PDF preview';
}

async function showFile(startPage = 1) {
  cancelFile();
  pageNumber = 1;
  zoom = null;
  renderedScale = 1;
  const item = preview?.items[fileIndex];
  const origin = MoodleSites.source(item?.url);
  const original = origin ? new URL(item.url) : null;
  setDetails(item, original);
  if (!item) {
    notify(embedded ? 'Choose a PDF from the course list to preview it.' : 'Open a PDF from the course list and choose Open in side panel.');
    return;
  }
  if (!original) {
    notify('This PDF link is not supported.', true);
    return;
  }

  const current = { controller: new AbortController(), task: null };
  load = current;
  const timer = setTimeout(() => current.controller.abort(), 30_000);
  notify('Loading PDF…');
  try {
    // Resolve in this viewer so the validated response stream stays usable.
    // Changing files aborts both the Moodle lookup and the PDF transfer.
    const { response } = await resolveDownloadTarget(
      { ...item, isPdf: true }, current.controller.signal, origin, true);
    if (current !== load) return;
    if (!resolvedPreviewUrl(MoodleSites, { origin }, response.url)) {
      throw new Error('The file link could not be opened.');
    }
    // Keep the live region quiet on fast transfers and avoid per-chunk DOM writes.
    let lastUpdate = performance.now();
    const bytes = await readPdfBytes(response, undefined, size => {
      const now = performance.now();
      if (current !== load || now - lastUpdate < 500) return;
      lastUpdate = now;
      notify(loadingProgress(size));
    });
    if (current !== load) return;
    clearTimeout(timer);
    notify('Preparing PDF…');
    current.task = getDocument({
      data: bytes,
      cMapUrl: asset('cmaps/'),
      standardFontDataUrl: asset('standard_fonts/'),
      iccUrl: asset('iccs/'),
      wasmUrl: asset('wasm/'),
      maxImageSize: 24_000_000,
      canvasMaxAreaInBytes: 32_000_000,
      isEvalSupported: false,
      useWasm: false,
      useWorkerFetch: false,
      enableXfa: false
    });
    const loadedPdf = await current.task.promise;
    if (current !== load) return;
    pdf = loadedPdf;
    if (Number.isInteger(startPage) && startPage > 0 && startPage <= pdf.numPages) pageNumber = startPage;
    updatePageControls();
    await renderPage();
  } catch (error) {
    if (current !== load) return;
    const detail = error?.name === 'PasswordException'
      ? 'This PDF needs a password. Open the original to unlock it.'
      : 'This PDF could not be read. Open the original to view it.';
    const timedOut = current.controller.signal.aborted;
    current.controller.abort();
    notify(timedOut
      ? 'The PDF took too long to load. Open the original to try again.'
      : current.task ? detail : error?.message || detail, true);
  } finally {
    clearTimeout(timer);
  }
}

function setPreview(value) {
  preview = selectPreview(value, windowId);
  fileIndex = preview?.index ?? 0;
  void showFile(preview?.page);
}

function changeFile(delta) {
  const index = fileIndex + delta;
  if (!preview?.items[index]) return;
  fileIndex = index;
  void showFile();
}

function goToPage(number) {
  if (!pdf || number === pageNumber || !Number.isInteger(number) || number < 1 || number > pdf.numPages) return;
  pageNumber = number;
  updatePageControls();
  if (ui.slot.hidden) notify('Rendering page ' + number + '…');
  void renderPage();
}

function changeZoom(factor) {
  if (!pdf) return;
  zoom = factor ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (zoom ?? renderedScale) * factor)) : null;
  updatePageControls();
  void renderPage();
}

function closePreview() {
  window.parent.postMessage({ type: 'CLOSE_PREVIEW' }, location.origin);
}

function expandPreview() {
  if (!preview || !embedded) return;
  // Selection belongs only to the open picker, never the independent side panel.
  const items = preview.items.map(({ id, selected, selectionDisabled, ...file }) => file);
  const context = { ...preview, items, index: fileIndex, page: pageNumber, surface: 'expanded' };
  const saved = DownloadSession.set(previewKey(windowId, false), context);
  const openTab = async () => {
    await saved;
    await chrome.tabs.create({ windowId, url: chrome.runtime.getURL('viewer/viewer.html') });
  };
  const reportFailure = () => notify('Could not open the larger preview. Try again or open the original.', true);
  // The side panel call must happen synchronously in the click handler.
  try {
    if (chrome.sidePanel?.open) {
      Promise.all([saved, chrome.sidePanel.open({ windowId })]).catch(() => openTab().catch(reportFailure));
    } else {
      void openTab().catch(reportFailure);
    }
  } catch {
    void openTab().catch(reportFailure);
  }
}

ui.close.hidden = !embedded;
ui.close.addEventListener('click', closePreview);
ui.selectFile.addEventListener('change', () => {
  const item = preview?.items[fileIndex];
  if (!embedded || !item || ui.selectLabel.hidden || ui.selectFile.disabled) return;
  item.selected = ui.selectFile.checked;
  window.parent.postMessage({ type: 'PREVIEW_SELECTION', id: item.id, checked: item.selected }, location.origin);
});

ui.pageNumber.addEventListener('focus', () => ui.pageNumber.select());
ui.pageNumber.addEventListener('input', () => ui.pageNumber.setCustomValidity(''));
ui.pageNumber.addEventListener('blur', () => {
  ui.pageNumber.setCustomValidity('');
  ui.pageNumber.value = pageNumber;
});
ui.pageNumber.addEventListener('keydown', event => {
  if (event.isComposing || !pdf || !['Enter', 'Escape'].includes(event.key)) return;
  event.preventDefault();
  const target = parsePageNumber(ui.pageNumber.value, pdf.numPages);
  if (event.key === 'Enter' && !target) {
    ui.pageNumber.setCustomValidity('Enter a page from 1 to ' + pdf.numPages + '.');
    ui.pageNumber.reportValidity();
    ui.pageNumber.select();
    return;
  }
  ui.viewport.focus({ preventScroll: true });
  if (event.key === 'Enter') goToPage(target);
});

window.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  if (embedded && event.key === 'Escape') {
    event.preventDefault();
    closePreview();
    return;
  }
  if (event.target === ui.pageNumber || event.target.isContentEditable) return;
  if (event.key === '[' || event.key === ']') {
    if (ui.fileNavigation.hidden) return;
    event.preventDefault();
    changeFile(event.key === '[' ? -1 : 1);
    return;
  }
  if (!pdf) return;
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowRight': {
      const direction = event.key === 'ArrowLeft' ? -1 : 1;
      if (zoom !== null && ui.viewport.scrollWidth > ui.viewport.clientWidth) {
        ui.viewport.scrollBy(60 * direction, 0);
      } else goToPage(pageNumber + direction);
      break;
    }
    case 'PageUp': goToPage(pageNumber - 1); break;
    case 'PageDown': goToPage(pageNumber + 1); break;
    case 'Home': goToPage(1); break;
    case 'End': goToPage(pdf.numPages); break;
    case '+': case '=': changeZoom(1.2); break;
    case '-': changeZoom(1 / 1.2); break;
    case '0': changeZoom(null); break;
    default: return;
  }
  event.preventDefault();
});
ui.expand.addEventListener('click', expandPreview);
ui.prevFile.addEventListener('click', () => changeFile(-1));
ui.nextFile.addEventListener('click', () => changeFile(1));
ui.prevPage.addEventListener('click', () => goToPage(pageNumber - 1));
ui.nextPage.addEventListener('click', () => goToPage(pageNumber + 1));
ui.zoomOut.addEventListener('click', () => changeZoom(1 / 1.2));
ui.zoomIn.addEventListener('click', () => changeZoom(1.2));
ui.fitWidth.addEventListener('click', () => changeZoom(null));

let viewportWidth = 0;
const resize = new ResizeObserver(() => {
  const width = ui.viewport.clientWidth;
  if (width === viewportWidth) return;
  viewportWidth = width;
  if (pdf && zoom === null) void renderPage();
});
resize.observe(ui.viewport);

try {
  ({ id: windowId } = await chrome.windows.getCurrent());
  let stop;
  if (embedded) {
    const receive = event => {
      if (event.source !== window.parent || event.origin !== location.origin ||
          event.data?.type !== 'EMBEDDED_PREVIEW') return;
      setPreview(event.data.context);
    };
    window.addEventListener('message', receive);
    stop = () => window.removeEventListener('message', receive);
    window.parent.postMessage({ type: 'PREVIEW_READY' }, location.origin);
  } else {
    const key = previewKey(windowId, false);
    let changed = false;
    stop = DownloadSession.watchPreview(key, value => {
      changed = true;
      setPreview(value);
    });
    const saved = await DownloadSession.get(key);
    if (!changed) setPreview(saved);
  }
  window.addEventListener('pagehide', () => {
    stop();
    resize.disconnect();
    cancelFile();
  }, { once: true });
} catch {
  notify('The preview session is unavailable. Open the PDF from the course list again.', true);
}
