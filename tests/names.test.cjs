'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { rename, segment, parse, path, archiveLayout } = vm.runInNewContext(readFileSync('course.js', 'utf8') + '\nCourseFolder');
const item = { courseName: 'ABC1234-09 Example', section: 'Week 3', title: 'ABC1234_Week 3__Circuit analysis_v2.pdf' };

test('a ZIP includes one type directory and adds course directories for several courses', () => {
  const first = { courseFolder: 'Circuits', resolvedFilename: 'Lab.pdf' };
  const other = { ...first, courseFolder: 'Mechanics' };
  const one = archiveLayout([first, first], 'Dashboard');
  assert.equal(one.archiveName, 'Circuits.zip');
  assert.equal(path(one, first), 'Slides/Lab.pdf');
  const many = archiveLayout([first, other], 'Dashboard');
  assert.equal(many.archiveName, 'My courses.zip');
  assert.equal(path(many, first), 'Circuits/Slides/Lab.pdf');
  assert.equal(path(many, other), 'Mechanics/Slides/Lab.pdf');
  assert.equal(path({ folderName: 'Other' }, first), 'Circuits/Slides/Lab.pdf');
  assert.equal(archiveLayout([{}, {}], 'Custom').archiveName, 'Custom.zip');
});

test('a course extracted under Downloads and later separate downloads share the same folder', () => {
  const job = { folderName: 'TEST1234 - Design' };
  const archive = archiveLayout([{}, {}], job.folderName);
  const extracted = archive.archiveName.slice(0, -4);
  for (const [category, formats] of Object.entries({
    Slides: ['pdf', 'PPT', 'pptx', 'odp'], Videos: ['MP4'], Documents: ['doc', 'docx', 'odt', 'txt'],
    Spreadsheets: ['xls', 'xlsx', 'csv', 'ods'], Archives: ['zip', 'rar', '7z'], Other: ['unknown']
  })) {
    for (const ext of formats) {
      const resolvedFilename = 'Example.' + ext;
      const entry = { fileType: 'PDF', resolvedFilename };
      assert.equal(path(job, entry), job.folderName + '/' + category + '/' + resolvedFilename);
      assert.equal(extracted + '/' + path(archive, entry), path(job, entry));
    }
  }
  assert.equal(path(job, { courseFolder: 'Custom', resolvedFilename: 'Demo.mp4' }), 'Custom/Videos/Demo.mp4');
});

test('original mode preserves the resolved filename and extension', () => {
  assert.equal(rename(item, 'Test.pdf', 'original'), 'Test.pdf');
  assert.equal(rename(item, 'Test.pdf'), 'Test.pdf');
  assert.equal(rename(item, 'Test.pdf', 'unknown'), 'Test.pdf');
});

test('remove bidi and delete controls from original names, course names and custom folders', () => {
  const controls = '\x7f\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069';
  const name = 'A' + controls + 'B';
  assert.equal(segment(name, 'fallback'), 'AB');
  assert.equal(parse(name).folder, 'AB');
  for (const mode of ['original', 'title', 'smart', undefined]) {
    const resolvedFilename = rename({ title: name }, name + '.pdf', mode);
    assert.equal(resolvedFilename, 'AB.pdf');
    assert.equal(path({ folderName: name }, { resolvedFilename }), 'AB/Slides/AB.pdf');
  }
  assert.equal(rename({}, 'CO\u202eN.pdf', 'original'), '_CON.pdf');
  assert.equal(rename({}, name, 'original'), 'AB');
  assert.equal(rename({}, '你好.pdf', 'original'), '你好.pdf');
});

test('title and smart modes keep the actual document type and avoid duplicate prefixes', () => {
  assert.equal(rename(item, 'slides.pptx', 'smart'), 'ABC1234 - Week 03 - Circuit analysis v2.pptx');
  assert.equal(rename(item, 'slides.pptx', 'title'), 'ABC1234_Week 3__Circuit analysis_v2.pptx');
  assert.equal(rename({ title: 'Untitled resource' }, 'Example.pdf', 'smart'), 'Example.pdf');
  assert.equal(rename({ title: 'Notes_2', section: 'General' }, 'example.pdf', 'smart'), 'Notes 2.pdf');
});

test('renamed files cannot add folders, unsafe suffixes, device names or direction overrides', () => {
  assert.equal(rename({ title: 'CON' }, 'file.pdf', 'title'), '_CON.pdf');
  const name = rename({ title: '../../\\abc\u202exyz:*?' + 'x'.repeat(120) }, 'ok.pdf', 'smart');
  assert.ok(name.length <= 94 && name.endsWith('.pdf'));
  assert.doesNotMatch(name, /[\\/:*?\u202e]|^\./);
});
