'use strict';

// Shared by the service worker and the on-demand ZIP document.
const SESSION_ERROR = 'Check your login and the file source.';
const FILE_EXT = /\.(pdf|docx?|pptx?|xlsx?|zip|rar|txt|csv|od[pts]|7z|mp4)$/i;
const MIME_EXT = {
  'video/mp4': 'mp4',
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
  const attachmentName = MoodleSites.source(item.url) === MoodleSites.kolektif && FILE_EXT.test(item.filename)
    ? item.filename : '';
  const name = header || attachmentName || (FILE_EXT.test(path) ? path : '') || item.filename || item.title || 'Document';
  const namedExt = [header, path, item.filename, item.title, '.' + item.fileType]
    .find(value => value && FILE_EXT.test(value))?.split('.').pop().toLowerCase();
  let ext = MIME_EXT[mime] || namedExt || (item.isPdf ? 'pdf' : '');
  // An icon or title cannot override a different video format on a binary response.
  if (!MIME_EXT[mime] && ext === 'mp4' &&
      [header, path].some(value => /\.(?:webm|mov|m4v|mkv|avi|ogv|mpeg|mpg|wmv)$/i.test(value))) {
    throw new Error('Unsupported video format. Only MP4 video is supported.');
  }
  // Moodle may serve zipped Office documents as archives and CSVs as plain text.
  if (ext === 'zip' && /^(docx|pptx|xlsx|od[pts])$/.test(namedExt)) ext = namedExt;
  if (namedExt === 'csv' && (ext === 'txt' || ext === 'xls')) ext = 'csv';
  if (!ext || (item.isPdf && ext !== 'pdf')) {
    throw new Error(item.isPdf ? 'This resource did not return a PDF.' : 'Unsupported file type.');
  }
  // Reserve space for the extension even with long Moodle filenames.
  return CourseFolder.segment(name.replace(FILE_EXT, ''), 'Document', 90) + '.' + ext;
}

function isPluginFile(url) {
  return /\/pluginfile\.php(?:\/|$)/i.test(url.pathname);
}

function extractEmbeddedFileUrl(html, base) {
  // Service workers have no DOMParser. Prefer Moodle's embedded resource or
  // fallback link over arbitrary links, theme assets and profile images.
  const workaround = html.match(/<[^>]*\bclass\s*=\s*["'][^"']*\bresourceworkaround\b[^"']*["'][^>]*>[\s\S]*?<a\b[^>]*>/i);
  const embeds = html.match(/<(?:object|iframe|embed)\b[^>]*>/gi) || [];
  // Only consider source elements belonging to video, never picture or audio.
  const videos = [];
  let inVideo = false;
  for (const tag of html.match(/<\/?video\b[^>]*>|<source\b[^>]*>/gi) || []) {
    if (/^<\/?video\b/i.test(tag)) inVideo = !tag.startsWith('</');
    if (inVideo) videos.push(tag);
  }
  const links = html.match(/<a\b[^>]*>/gi) || [];
  let opaqueVideo;
  for (const tag of [...videos, ...embeds, workaround?.[0] || '', ...links]) {
    const video = /^<(video|source)\b/i.test(tag);
    const src = video ? tag.match(/\ssrc\s*=\s*["']([^"']+)["']/i)?.[1]
      : tag.match(/\s(?:data|src|href)\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!src) continue;
    try {
      const url = new URL(src.replace(/&(?:amp|#38|#x26);/gi, '&'), base);
      if (!MoodleSites.allowed(url, base.origin) || !isPluginFile(url)) continue;
      if (/\/(user\/icon|theme|course\/overviewfiles)\//i.test(url.searchParams.get('file') || url.pathname)) continue;
      const name = filenameFromUrl(url);
      if (video) {
        if (/\.mp4$/i.test(name)) return url;
        if (name && !name.includes('.')) {
          if (/\btype\s*=\s*["']video\/mp4\b/i.test(tag)) return url;
          if (!/\btype\s*=/i.test(tag)) opaqueVideo ||= url;
        }
      } else if (FILE_EXT.test(name)) return url;
    } catch {
      // Skip malformed resource links.
    }
  }
  if (opaqueVideo) return opaqueVideo;
  throw new Error('No downloadable file found in this Moodle resource.');
}

async function resolveDownloadTarget(item, signal, origin, preview = false, granted = MoodleSites.granted) {
  let url = new URL(item.url);
  const resource = /\/mod\/resource\/view\.php$/i.test(url.pathname);
  const kolektif = origin === MoodleSites.kolektif;
  if (MoodleSites.source(item.url) !== origin || (!kolektif && !resource && !isPluginFile(url))) {
    throw new Error('Unsupported course file link.');
  }
  if (!await granted(origin, item.url)) throw new Error('Site access removed. Enable this portal to download.');
  if (resource && !kolektif) url.searchParams.set('redirect', '1');

  // Probe direct and embedded files too. Expired sessions can return login
  // HTML with HTTP 200 even for a URL ending in .pdf.
  for (let step = 0; step < 2; step++) {
    let response;
    try {
      response = await fetch(url.href, {
        credentials: url.origin === MoodleSites.fileStore ? 'omit' : 'include',
        redirect: kolektif ? 'error' : 'follow', cache: 'no-store',
        referrerPolicy: 'no-referrer', signal });
    } catch (err) {
      if (signal.aborted) throw err;
      if (kolektif) throw new Error('Reopen the attachment in Kolektif and rescan, or download it there.');
      throw new Error('Cannot reach this file. Check your login, connection and portal permissions.');
    }
    const target = new URL(response.url);
    if (!MoodleSites.downloadTarget(target, origin) || /\/login(?:\/|$)/i.test(target.pathname)) throw new Error(SESSION_ERROR);
    if (!response.ok) throw new Error('HTTP ' + response.status + ' while opening resource.');
    const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (mime !== 'text/html' && mime !== 'application/xhtml+xml') {
      if (mime.startsWith('video/') && mime !== 'video/mp4') {
        throw new Error('Unsupported video format. Only MP4 video is supported.');
      }
      if (!MIME_EXT[mime] && !/^(application\/(?:octet-stream|force-download|x-download|download|binary)|binary\/octet-stream)$/.test(mime)) {
        throw new Error('The server did not return a supported file.');
      }
      if (preview && MIME_EXT[mime] !== 'pdf' && (MIME_EXT[mime] ||
          !/\.pdf$/i.test(parseContentDispositionFilename(response.headers.get('content-disposition') || '') || filenameFromUrl(target)))) {
        throw new Error('This resource did not return a PDF.');
      }
      return { url: target.href, fileName: chooseFilename(response, target, mime, item), response };
    }
    if (kolektif) throw new Error('Kolektif returned a page. Open the lesson and use its download button.');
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
