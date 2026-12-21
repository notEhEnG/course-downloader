'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

function controls() {
  const nodes = new Map();
  const timers = new Map();
  const env = {
    CourseFolder: {}, assignmentPanel: () => ({}), PortalPicker: { mount() {} },
    document: {
      addEventListener() {},
      querySelector(key) {
        if (!nodes.has(key)) nodes.set(key, { addEventListener() {} });
        return nodes.get(key);
      }
    },
    window: { addEventListener() {} },
    chrome: { runtime: { onMessage: { addListener() {} } } },
    setTimeout(fn, delay) { timers.set(fn, delay); return fn; },
    clearTimeout(timer) { timers.delete(timer); }
  };
  const src = readFileSync(join(__dirname, '../popup/popup.js'), 'utf8');
  return runInNewContext(src.slice(0, src.lastIndexOf("command({ type: 'GET_JOB_STATE'")) +
    '\nlet renders = 0; renderList = () => { cancelSearch(); renders++; }; setupTypes = () => {};' +
    '\n({ folderFilter, folderHint, activeFileLabel, search, list, applyResolvedType, get renders() {return renders;},' +
    ' setFiles(items, hidden) { course = { items }; filesUnseen = hidden; }, timers })', { ...env, timers });
}

test('folder filter uses only appended files and keeps a matching choice', () => {
  const { folderFilter, folderHint } = controls();
  const pick = (value, ...types) => folderFilter({
    items: ['PDF', ...types].map(fileType => ({ fileType })), folderAdded: types.length
  }, value);
  assert.equal(pick('PDF'), 'PDF');
  assert.equal(pick('PDF', 'DOCX', 'DOCX'), 'DOCX');
  assert.equal(pick('PDF', 'PPTX', 'ZIP'), 'all');
  assert.equal(pick('all', 'PPTX'), 'all');
  assert.equal(pick('ZIP', 'PPTX', 'ZIP'), 'ZIP');
  assert.equal(folderHint(1), '1 folder (open course to scan)');
  assert.equal(folderHint(2), '2 folders (open course to scan)');
});

test('large searches restart a single 60ms timer, block stale actions and release on render', () => {
  const ui = controls();
  ui.setFiles(Array(99));
  ui.search.oninput();
  assert.equal(ui.renders, 1);
  ui.setFiles(Array(100));
  ui.search.oninput();
  ui.search.oninput();
  assert.equal(ui.renders, 1);
  assert.equal(ui.list.inert, true);
  assert.deepEqual([...ui.timers.values()], [60]);
  [...ui.timers.keys()][0]();
  assert.equal(ui.list.inert, false);
  assert.equal(ui.renders, 2);
});

test('type resolution updates the data but does not render unseen dashboard files', () => {
  const ui = controls();
  for (const hidden of [true, false]) {
    const item = { id: '1', fileType: 'FILE' };
    ui.setFiles([item], hidden);
    ui.applyResolvedType(new Set(['1']), 'PDF');
    assert.equal(item.isPdf, true);
    assert.equal(ui.renders, hidden ? 0 : 1);
  }
});

test('active file label is short, whitespace-normalized and safe for Unicode', () => {
  const { activeFileLabel } = controls();
  assert.equal(activeFileLabel(), '');
  assert.equal(activeFileLabel({ filename: 'Lab.pdf' }), 'Lab.pdf');
  assert.equal(activeFileLabel({ title: '  Weekly\n  notes  ' }), 'Weekly notes');
  assert.equal(activeFileLabel({ title: '📚'.repeat(60) }), '📚'.repeat(47) + '…');
});
