'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { describe, deadline, state } = require('node:vm').runInNewContext(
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
