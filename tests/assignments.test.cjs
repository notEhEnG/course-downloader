'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { describe, deadline, state, compare, format } = require('node:vm').runInNewContext(
  readFileSync(join(__dirname, '../popup/assignments.js'), 'utf8') + '\nAssignmentStatus');
const now = Date.UTC(2026, 10, 8);
const at = hours => new Date(now + 3600000 * hours).toISOString();

test('only confirmed pending submissions inside the next 48 hours count', () => {
  for (const status of ['No submission', 'Draft (not submitted)', 'Reopened', 'submissionstatusdraft',
    'No submissions have been made yet', 'Nothing has been submitted for this assignment']) {
    for (const hours of [-12, 0, 0.5, 48, 48.01]) {
      assert.equal(describe({ status, due: at(hours) }, now).soon, hours > 0 && hours <= 48);
    }
  }
  for (const status of ['Submitted for grading', 'submissionstatussubmitted', 'Not graded', 'Graded',
    'Submitted late', 'Not submitted?', '0', '', undefined]) {
    assert.equal(describe({ status, due: at(12) }, now).soon, false);
  }
  assert.equal(state('Submitted for grading'), 'Submitted');
  assert.equal(state('Not graded'), 'Check in Moodle');
});

test('Moodle English midnight, 24h clock and absolute deadlines are distinct from ambiguous dates', () => {
  assert.equal(deadline('Tuesday, 10 November 2026, 12:00 AM'), +new Date(2026, 10, 10, 0));
  assert.equal(deadline('10 November 2026, 12:00 PM'), +new Date(2026, 10, 10, 12));
  assert.equal(deadline('10 November 2026, 23:59'), +new Date(2026, 10, 10, 23, 59));
  assert.equal(deadline(String(now / 1000)), now);
  assert.equal(deadline('2026-11-08T08:00:00+08:00'), now);
  for (const value of ['-', '11/10/26', '31 February 2026, 8:00 PM', '2 November 2026, 25:00',
    '10 November 2026, 00:15 AM', 'tomorrow', '2026-02-30T01:00Z']) {
    assert.ok(Number.isNaN(deadline(value)), value);
    assert.equal(describe({ status: 'Reopened', due: value }, now).soon, false);
  }
});

test('English short months parse exactly, without accepting partial or invented names', () => {
  const names = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  for (const [index, name] of names.entries()) {
    assert.equal(deadline('10 ' + name + ' 2026, 11:54 PM'), +new Date(2026, index, 10, 23, 54));
  }
  assert.equal(deadline('Tue, 10 NOV 2026, 12:00 AM'), +new Date(2026, 10, 10, 0));
  for (const name of ['Ju', 'Novem', 'Decx', 'Mars']) assert.ok(Number.isNaN(deadline('10 ' + name + ' 2026, 08:00')));
});

test('equal or missing deadlines keep Moodle order, known dates sort first within each rank', () => {
  const unknown = { rank: 1, due: NaN };
  const other = { rank: 1, due: NaN };
  const early = { rank: 1, due: 0 };
  const late = { rank: 1, due: 1000 };
  assert.equal(compare(unknown, other), 0);
  assert.equal(compare(early, early), 0);
  assert.ok(compare(unknown, late) > 0);
  assert.ok(compare(early, unknown) < 0);
  assert.ok(compare(early, late) < 0);
  assert.ok(compare(unknown, { rank: 2, due: 1 }) < 0);
});

test('past deadlines are explicit only for confirmed pending work, with no due-soon alert', () => {
  for (const status of ['No submission', 'Draft (not submitted)', 'Reopened']) {
    const past = describe({ status, due: at(-24) }, now);
    assert.equal(past.timing, 'Past due');
    assert.equal(past.soon, false);
    assert.equal(describe({ status, due: at(2.5) }, now).timing, 'Due in 2h 30m');
    assert.equal(describe({ status, due: at(0.25) }, now).timing, 'Due in 15m');
    assert.equal(describe({ status, due: at(48) }, now).timing, 'Due in 48h');
  }
  for (const status of ['Submitted for grading', 'Not graded', '']) {
    assert.equal(describe({ status, due: at(-24) }, now).timing, '');
  }
});

test('US and international Moodle dates support Sept, dotted abbreviations and whitespace', () => {
  const expected = +new Date(2026, 11, 25, 23, 59);
  for (const value of [' Friday, December 25, 2026, 11:59 PM ', '25 Dec. 2026, 11:59 p.m.',
    'Fri., Dec.  25, 2026, 23:59', 'December 25 2026 23:59']) {
    assert.equal(deadline(value), expected, value);
  }
  assert.equal(deadline('25 Sept. 2026, 12:00 a.m.'), +new Date(2026, 8, 25));
  assert.equal(deadline(' \t' + at(0) + ' '), now);
  for (const value of ['Sept 31, 2026, 10:00', 'Dec. 25, 2026 11:59 p.m.x', 'Dec 25 2026, 24:00']) {
    assert.ok(Number.isNaN(deadline(value)));
  }
});

test('a date without the time is displayed without inventing a deadline or reminder', () => {
  const row = describe({ status: 'No submission', due: '25 Sept 2026' }, now);
  assert.ok(Number.isNaN(row.due));
  assert.equal(row.soon, false);
  assert.equal(row.past, false);
  assert.equal(format(row.due, row.day), 'Due 25 Sep 2026 · Check time in Moodle');
});
