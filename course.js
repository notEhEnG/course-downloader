'use strict';

// Shared by the toolbar and MV3 worker. A folder is always one path segment.
const CourseFolder = (() => {
  const limit = 80;

  const extension = String.raw`\.(pdf|docx?|pptx?|xlsx?|zip|rar|txt|csv|od[pts]|7z|mp4)`;
  const FILE_EXT = new RegExp(extension + '$', 'i');
  const titleExtensions = new RegExp('(?:' + extension + ')+$', 'i');
  const RESERVED_RE = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;
  const stripBidi = value => value.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');

  let encoder;
  async function sha256(value) {
    encoder ??= new TextEncoder();
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function segment(raw, fallback, length = limit) {
    const name = stripBidi(String(raw || '')).replace(/\x7f/g, '')
      .replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[.\s]+/, '')
      .slice(0, length)
      .replace(/[.\s\uD800-\uDBFF]+$/, '') || fallback;
    return RESERVED_RE.test(name) ? '_' + name : name;
  }

  function parse(heading, bilingual = true) {
    const text = String(heading || '').replace(/\s+/g, ' ').trim().replace(/^Course:\s*/i, '');
    // The number after the course code identifies the class section.
    const match = text.match(/^([a-z]{2,8}\s*\d{3,5}[a-z]?)(?:\s*[-–—]\s*(\d{1,3}[a-z]?))?(?=\s|:|[-–—]|$)/i);
    const code = match ? match[1].replace(/\s/g, '').toUpperCase() : '';
    const section = match?.[2] || '';
    const title = text.slice(match?.[0].length || 0).replace(/^[\s:–—-]+/, '');
    // UTM usually places the English translation last. Balance nested
    // parentheses and keep short qualifiers like (II) with the title.
    let english = title;
    if (bilingual && title.endsWith(')')) {
      let depth = 0;
      for (let i = title.length - 1; i >= 0; i--) {
        if (title[i] === ')') depth++;
        if (title[i] === '(' && --depth === 0) {
          const candidate = title.slice(i + 1, -1).trim();
          if (i === 0 || /[a-z]{5,}|\b[a-z]+\s+[a-z]+/i.test(candidate)) english = candidate;
          break;
        }
      }
    }
    const name = english || code || 'Course';
    const folder = segment(code && english ? code + ' - ' + english : name, 'Course');
    return { code, section, name, folder };
  }

  // Save a course ZIP beside subsequent downloads even before extraction.
  // Decide after skipping saved files, using only the remaining courses.
  function archiveLayout(items, folderName) {
    const folder = items[0]?.courseFolder || folderName;
    if (items.some(item => (item.courseFolder || folderName) !== folder)) {
      return { archiveName: 'My courses.zip' };
    }
    const group = category(items[0]?.fileType);
    const archiveCategory = group !== 'Other' && items.every(item => category(item.fileType) === group) ? group : '';
    return {
      archiveFolder: segment(folder, 'Course'),
      archiveName: (archiveCategory || 'Course files') + '.zip',
      archiveCategory
    };
  }

  function archivePath({ archiveFolder, archiveName }, separator = '/') {
    return archiveFolder ? archiveFolder + separator + archiveName : archiveName;
  }

  function category(type) {
    switch (type?.toUpperCase()) {
      case 'PDF': case 'PPT': case 'PPTX': case 'ODP': return 'LECTURE NOTES';
      case 'MP4': case 'VIDEO': return 'VIDEOS';
      case 'XLS': case 'XLSX': case 'CSV': case 'ODS': return 'Spreadsheets';
      case 'ZIP': case 'RAR': case '7Z': return 'Archives';
      case 'DOC': case 'DOCX': case 'ODT': case 'TXT': return 'Documents';
      default: return 'Other';
    }
  }

  function path(job, item) {
    // Use the resolved extension, never a guess from the course page.
    const filename = item.resolvedFilename;
    const group = category(filename.split('.').pop());
    // Extracting LECTURE NOTES.zip already supplies the category folder.
    if (job.archiveCategory === group) return filename;
    const relative = group + '/' + filename;
    if (job.archiveFolder) return relative;
    const folder = segment(item.courseFolder || job.folderName, parse(job.courseName).folder);
    return folder + '/' + relative;
  }

  // Rename only the stem. The resolver determines the actual file type.
  function rename(item, original, mode) {
    const suffix = original.match(/\.[a-z0-9]{1,8}$/i)?.[0];
    if (!suffix) return segment(original, 'Document', 90);
    const stem = original.slice(0, -suffix.length);
    if (!['title', 'smart'].includes(mode)) return segment(stem, 'Document', 90) + suffix;
    const title = item.title?.trim().replace(titleExtensions, '');
    let name = title && !/^untitled resource$/i.test(title) ? title : stem;
    if (mode === 'smart') {
      const { code } = parse(item.courseName);
      const unit = item.section?.trim().match(/^(week|chapter|topic|module)\s*[-_ ]?(\d{1,3})\b/i);
      name = name.replace(/_+|[-–—]{2,}/g, ' ').replace(/\s+/g, ' ').trim();
      if (code && name.toUpperCase().startsWith(code) && !/[\da-z]/i.test(name[code.length] || '')) {
        name = name.slice(code.length).replace(/^[\s:–—-]+/, '');
      }
      let section = '';
      if (unit) {
        const kind = unit[1].toLowerCase();
        section = kind[0].toUpperCase() + kind.slice(1) + ' ' + unit[2].padStart(2, '0');
        const repeated = new RegExp('^' + kind + '[ -]*0*' + Number(unit[2]) + '\\b[\\s:–—-]*', 'i');
        name = name.replace(repeated, '');
      }
      name = [code, section, name].filter(Boolean).join(' - ');
    }
    return segment(name, 'Document', 90) + suffix;
  }

  return { parse, segment, path, category, archiveLayout, archivePath, rename, limit,
    FILE_EXT, RESERVED_RE, stripBidi, sha256 };
})();
