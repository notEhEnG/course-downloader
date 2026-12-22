'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { rename, segment, parse, path, archiveLayout, archivePath } = vm.runInNewContext(readFileSync('course.js', 'utf8') + '\nCourseFolder');
const item = { courseName: 'ABC1234-09 Example', section: 'Week 3', title: 'ABC1234_Week 3__Circuit analysis_v2.pdf' };

test('single-course ZIPs share a destination with direct saves before and after extraction', () => {
  const job = { folderName: 'TEST1234 - Design' };
  for (const [group, formats] of Object.entries({
    'LECTURE NOTES': ['pdf', 'PPT', 'pptx', 'odp'], VIDEOS: ['MP4', 'mp4'],
    Documents: ['doc', 'docx', 'odt', 'txt'], Spreadsheets: ['xls', 'xlsx', 'csv', 'ods'],
    Archives: ['zip', 'rar', '7z']
  })) {
    const items = formats.map(fileType => ({ fileType, resolvedFilename: 'Example.' + fileType }));
    const layout = archiveLayout(items, job.folderName);
    assert.equal(archivePath(layout), job.folderName + '/' + group + '.zip');
    for (const entry of items) {
      assert.equal(path(layout, entry), entry.resolvedFilename);
      const extracted = archivePath(layout).slice(0, -4) + '/' + path(layout, entry);
      assert.equal(extracted, path(job, entry));
    }
  }
});

test('custom names, mixed types, unexpected extensions and multiple courses keep safe destinations', () => {
  const first = { fileType: 'PDF', courseFolder: 'Circuits', resolvedFilename: 'Lab.pdf' };
  const video = { ...first, fileType: 'VIDEO', resolvedFilename: 'Demo.mp4' };
  const notes = archiveLayout([first, first], 'Dashboard');
  assert.equal(archivePath(notes), 'Circuits/LECTURE NOTES.zip');
  assert.equal(path(notes, video), 'VIDEOS/Demo.mp4');
  assert.equal(path({ folderName: 'Dashboard' }, video), 'Circuits/VIDEOS/Demo.mp4');
  const mixed = archiveLayout([first, video], 'Dashboard');
  assert.equal(archivePath(mixed), 'Circuits/Course files.zip');
  assert.equal(path(mixed, first), 'LECTURE NOTES/Lab.pdf');
  assert.equal(path(mixed, video), 'VIDEOS/Demo.mp4');
  const other = { ...first, courseFolder: 'Mechanics' };
  const many = archiveLayout([first, other], 'Dashboard');
  assert.equal(archivePath(many), 'My courses.zip');
  assert.equal(path(many, first), 'Circuits/LECTURE NOTES/Lab.pdf');
  assert.equal(path(many, other), 'Mechanics/LECTURE NOTES/Lab.pdf');
  assert.equal(archivePath(archiveLayout([{}, {}], '../CON')), '_CON/Course files.zip');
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
    assert.equal(path({ folderName: name }, { resolvedFilename }), 'AB/LECTURE NOTES/AB.pdf');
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
