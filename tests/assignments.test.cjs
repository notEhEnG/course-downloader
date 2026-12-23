'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { describe, deadline, state, compare, format, groupRows, pendingHeading, coursePriorities } = require('node:vm').runInNewContext(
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
    assert.equal(past.timing, '1 day overdue');
    assert.equal(past.soon, false);
    assert.equal(describe({ status, due: at(2.5) }, now).timing, '2h 30m left');
    assert.equal(describe({ status, due: at(0.25) }, now).timing, '15m left');
    assert.equal(describe({ status, due: at(48) }, now).timing, '48h left');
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
  assert.match(format(row.due, row.day), /^Due Fri, 25 Sept? 2026 · Check time in Moodle$/);
});

test('dashboard groups pending work by time and keeps unconfirmed and submitted work quiet', () => {
  const task = (hours, status = 'No submission') => describe({ status, due: at(hours) }, now);
  const rows = [
    task(-80), task(200, 'Draft (not submitted)'), task(7), task(-30, 'Submitted for grading'),
    task(6, 'Not graded'), task(0.5, 'Reopened'), task(-3), describe({status: 'No submission'}, now)
  ].sort(compare);
  assert.deepEqual(rows.map(row => row.group), [
    'soon', 'soon', 'past', 'past', 'upcoming', 'undated', 'unknown', 'submitted'
  ]);
  assert.deepEqual(rows.map(row => row.timing), [
    '30m left', '7h left', 'Past due', '3 days overdue', '8 days left', '', 'Due in 6h', ''
  ]);
  assert.equal(task(48).group, 'soon');
  assert.equal(task(48.01).group, 'upcoming');
  assert.equal(task(0).group, 'past');
});

test('unconfirmed dates count down neutrally without creating alerts or pending totals', () => {
  const course = {};
  for (const [hours, expected] of [[0, ''], [-12, ''], [0.5, 'Due in 30m'], [48, 'Due in 48h'], [192, 'Due in 8 days']]) {
    const row = describe({ course, due: at(hours) }, now);
    assert.equal(row.group, 'unknown');
    assert.equal(row.timing, expected);
    assert.ok(!row.pending && !row.soon && !row.past && !row.near);
    assert.equal(pendingHeading(groupRows([row])), '');
    assert.equal(coursePriorities([row]).size, 0);
  }
  assert.equal(describe({ due: '10 Nov 2026' }, now).timing, '');
  assert.equal(describe({ status: 'Submitted for grading', due: at(60) }, now).timing, '');
});

test('timed assignments show the weekday, including midnight', () => {
  assert.equal(format(deadline('31 December 2026, 12:00 AM')), 'Due Thu, 31 Dec 2026, 00:00');
  assert.equal(format(NaN), 'Check date in Moodle');
});

test('the seven-day highlight only applies to pending upcoming work, without changing its order', () => {
  const pending = hours => describe({ status: 'No submission', due: at(hours) }, now);
  for (const hours of [-1, 0, 48, 48.01, 168, 168.01, 816]) {
    assert.equal(pending(hours).near, hours > 48 && hours <= 168);
  }
  const rows = [pending(816), pending(168), pending(72)].sort(compare);
  assert.deepEqual(rows.map(row => row.timing), ['3 days left', '7 days left', '34 days left']);
  assert.ok(rows.every(row => row.group === 'upcoming' && !row.soon));
  for (const status of ['Submitted for grading', 'Not graded', '']) {
    assert.equal(describe({ status, due: at(72) }, now).near, false);
  }
});

test('dashboard moves only an entirely old past-due group below upcoming work', () => {
  const task = hours => describe({ status: 'No submission', due: at(hours) }, now);
  const future = task(24 * 9), soon = task(2), old = task(-24 * 41), recent = task(-24 * 14);
  const order = rows => [...groupRows(rows, true).keys()];
  assert.deepEqual(order([future, old, soon]), ['soon', 'upcoming', 'past']);
  assert.deepEqual(order([old, future, recent, soon]), ['soon', 'past', 'upcoming']);
  assert.deepEqual(order([task(-336.01), future]), ['upcoming', 'past']);
  assert.deepEqual(order([old, soon]), ['soon', 'past']);
  assert.deepEqual([...groupRows([future, old]).keys()], ['past', 'upcoming']);
  assert.equal(pendingHeading(groupRows([old, ...Array(6).fill(future)], true)), '6 upcoming · 1 past due');
  assert.equal(pendingHeading(groupRows([future, recent, soon], true)), '1 due soon · 1 upcoming · 1 past due');
});

test('Malay weekdays, exact month names, abbreviations, AM/PM and date-only values', () => {
  const all = 'Januari Februari Mac April Mei Jun Julai Ogos September Oktober November Disember'.split(' ');
  const short = 'Jan Feb Mac Apr Mei Jun Jul Ogo Sep Okt Nov Dis'.split(' ');
  for (let i = 0; i < all.length; i++) {
    assert.equal(deadline('Isnin, 12 ' + all[i] + ' 2027, 11:05 PM'), +new Date(2027, i, 12, 23, 5));
    assert.equal(deadline('12 ' + short[i] + '. 2027, 00:00'), +new Date(2027, i, 12));
  }
  assert.equal(deadline('Jumaat, 14 Ogos 2026 pada 5:33 PTG'), +new Date(2026, 7, 14, 17, 33));
  assert.equal(deadline('Ahad, 1 Dis 2024, 12:00 PG'), +new Date(2024, 11, 1));
  for (const bad of ['1 Janxx 2027, 12:00', '31 Feb 2027, 12:00', '12 Mei 2027', '10 Okt 2027, 13:00 PTG']) {
    assert.ok(Number.isNaN(deadline(bad)));
  }
});

test('Malay submission status is exact and priority follows the most urgent confirmed work', () => {
  const a = {}, b = {}, c = {};
  const task = (course, status, h) => describe({ course, status, due: at(h) }, now);
  const rows = [task(a, 'Tiada percubaan', -1), task(a, 'Draf (tidak diserah)', 1),
    task(a, 'Dibuka semula', -2), task(b, 'Tiada serahan', -1),
    task(c, 'Diserah untuk digredkan', 2), task(c, 'Digredkan', -1)];
  assert.deepEqual(rows.map(r => r.status), ['Not submitted', 'Draft', 'Reopened', 'Not submitted', 'Submitted', 'Check in Moodle']);
  assert.equal(state('Tiada serahan telah dilakukan untuk tugasan ini.'), 'Not submitted');
  assert.equal(state('Tiada serahan?'), 'Check in Moodle');
  const priority = coursePriorities(rows);
  assert.equal(priority.get(a), 'soon');
  assert.equal(priority.get(b), 'past');
  assert.ok(!priority.has(c));
});

test('in-flight assignments show no unconfirmed label, alerts or countdown until checked', () => {
  for (const hours of [-4, 1, 84]) {
    const row = describe({ due: at(hours), status: 'No submission' }, now, true);
    assert.equal(row.status, 'Checking');
    assert.equal(row.group, 'checking');
    assert.equal(row.timing, '');
    assert.ok(!row.pending && !row.past && !row.soon && !row.near);
    assert.equal(row.due, Date.parse(at(hours)));
  }
});
