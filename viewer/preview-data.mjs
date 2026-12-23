export const MAX_PDF_BYTES = 32 * 1024 * 1024;

export function parsePageNumber(value, total) {
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 && number <= total ? number : null;
}

export function previewKey(windowId, embedded) {
  return 'preview:' + windowId + (embedded ? '' : ':expanded');
}

export function selectPreview(value, windowId) {
  if (!Number.isInteger(windowId) || value?.windowId !== windowId || !Array.isArray(value.items) ||
      !Number.isInteger(value.index) || !value.items[value.index]) return null;
  return value;
}

export function resolvedPreviewUrl(sites, original, address) {
  try {
    const url = new URL(address);
    return sites.downloadTarget(url, original.origin) ? url : null;
  } catch {
    return null;
  }
}

const headerDecoder = new TextDecoder();

function hasPdfHeader(bytes) {
  return headerDecoder.decode(bytes).includes('%PDF-');
}

export function loadingProgress(bytes) {
  const amount = bytes >= 1_000_000 ? (bytes / 1_000_000).toFixed(1) + ' MB' : Math.ceil(bytes / 1000) + ' KB';
  return 'Loading PDF… ' + amount;
}

export async function readPdfBytes(response, maxBytes = MAX_PDF_BYTES, onProgress) {
  const invalidPdf = 'This link did not return a PDF. Open the original to check your sign-in.';
  const tooLarge = 'This PDF is too large to preview. Open the original to view it.';
  const contentType = response.headers.get('content-type')?.toLowerCase();
  if (response.status === 401 || response.status === 403 || contentType?.includes('text/html')) {
    throw new Error(invalidPdf);
  }
  if (!response.ok) throw new Error('The site could not provide this PDF. Open the original to try again.');
  if (Number(response.headers.get('content-length')) > maxBytes) throw new Error(tooLarge);
  if (!response.body) throw new Error(invalidPdf);

  const reader = response.body.getReader();
  const chunks = [];
  const header = new Uint8Array(1024);
  let size = 0;
  let completed = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        completed = true;
        break;
      }
      if (size + value.byteLength > maxBytes) throw new Error(tooLarge);
      if (size < header.length) {
        header.set(value.subarray(0, header.length - size), size);
        if (size + value.byteLength >= header.length && !hasPdfHeader(header)) {
          throw new Error(invalidPdf);
        }
      }
      size += value.byteLength;
      chunks.push(value);
      onProgress?.(size);
    }
    if (!hasPdfHeader(header.subarray(0, size))) throw new Error(invalidPdf);
  } finally {
    if (!completed) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
