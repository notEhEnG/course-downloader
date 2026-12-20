'use strict';

// Shared by the toolbar and MV3 worker. A folder is always one path segment.
const CourseFolder = (() => {
  const limit = 80;

  function segment(raw, fallback, length = limit) {
    const name = String(raw || '')
      .replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[.\s]+/, '')
      .slice(0, length)
      .replace(/[.\s\uD800-\uDBFF]+$/, '') || fallback;
    return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? '_' + name : name;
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

  function path(job, item) {
    // Let a batch that started on 1.1 finish in its original location.
    const folderName = item.courseFolder || job.folderName;
    if (!folderName && !job.organizeByFolder) return item.resolvedFilename;
    const parts = folderName ? [segment(folderName, 'UTM eLearning')] :
      ['UTM_eLearning', segment(job.courseName, 'UTM_eLearning', 60)];
    const section = segment(item.section, '', 50);
    if (job.organizeByFolder && section && !/^general$/i.test(section) &&
        section.toLowerCase() !== parts.at(-1).toLowerCase()) parts.push(section);
    return [...parts, item.resolvedFilename].join('/');
  }

  // Rename only the stem. The resolver determines the actual file type.
  function rename(item, original, mode) {
    const suffix = original.match(/\.[a-z0-9]{1,8}$/i)?.[0];
    if (!suffix || !['title', 'smart'].includes(mode)) return original;
    const stem = original.slice(0, -suffix.length);
    const title = item.title?.trim().replace(/(?:\.(?:pdf|docx?|pptx?|xlsx?|zip|rar|txt|csv|od[pts]|7z|mp4))+$/i, '');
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
    return segment(name.replace(/[\u202a-\u202e\u2066-\u2069]/g, ''), 'Document', 90) + suffix;
  }

  return { parse, segment, path, rename, limit };
})();
