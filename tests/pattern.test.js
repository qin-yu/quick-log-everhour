import { test } from 'node:test';
import assert from 'node:assert/strict';
import { median, roundQuarter, suggestDay } from '../src/lib/pattern.js';

const H = 3600;

test('median is always one of the values: the middle one, or the more frequent / larger of the middle two', () => {
  assert.equal(median([3]), 3);
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([7, 7, 3]), 7);
  assert.equal(median([7, 3]), 7); // tie: larger, never the 5 a mean would give
  assert.equal(median([4, 1, 3, 2]), 3);
  assert.equal(median([2, 2, 2, 5, 5, 6]), 2); // middle two are 2 and 5; 2 occurs more often
});

test('roundQuarter rounds to the nearest quarter hour', () => {
  assert.equal(roundQuarter(0), 0);
  assert.equal(roundQuarter(400), 0);
  assert.equal(roundQuarter(450), 900); // halfway rounds up
  assert.equal(roundQuarter(3600 + 1000), 3600 + 900);
  assert.equal(roundQuarter(3600 + 1400), 3600 + 1800);
});

test('suggestDay uses the same weekday in the three weeks before', () => {
  // target: Tue 2026-10-13; sources: Tue 6 Oct, 29 Sep, 22 Sep
  const recs = [
    { date: '2026-10-06', seconds: 4 * H, cardId: 'bau' },
    { date: '2026-10-06', seconds: 1 * H, cardId: 'bau' }, // same card twice on one day: 5h that day
    { date: '2026-09-29', seconds: 3 * H, cardId: 'bau' },
    { date: '2026-09-22', seconds: 6 * H, cardId: 'bau' },
    { date: '2026-09-29', seconds: 2 * H, cardId: 'neut' }, // appeared once
    { date: '2026-09-15', seconds: 9 * H, cardId: 'old' }, // four weeks back: ignored
    { date: '2026-10-07', seconds: 9 * H, cardId: 'wed' }, // another weekday: ignored
  ];
  assert.deepEqual(suggestDay(recs, '2026-10-13'), [
    { cardId: 'bau', seconds: 5 * H, days: 3 },
    { cardId: 'neut', seconds: 2 * H, days: 1 },
  ]);
});

test('suggestDay picks a logged value for an even count and rounds to the quarter hour', () => {
  const recs = [
    { date: '2026-10-06', seconds: 1 * H, cardId: 'a' },
    { date: '2026-09-29', seconds: 2 * H + 400, cardId: 'a' },
  ];
  assert.deepEqual(suggestDay(recs, '2026-10-13'), [{ cardId: 'a', seconds: 2 * H, days: 2 }]);
});

test('suggestDay leaves out cards already logged that day', () => {
  const recs = [
    { date: '2026-10-06', seconds: 7 * H, cardId: 'leave' },
    { date: '2026-10-06', seconds: 1 * H, cardId: 'bau' },
    { date: '2026-10-13', seconds: 2 * H, cardId: 'bau' },
  ];
  assert.deepEqual(suggestDay(recs, '2026-10-13').map((s) => s.cardId), ['leave']);
  assert.deepEqual(suggestDay([], '2026-10-13'), []);
});
