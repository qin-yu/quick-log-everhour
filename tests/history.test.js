import { test } from 'node:test';
import assert from 'node:assert/strict';
import { History, makeGroup, makeStep, stepRequest } from '../src/lib/history.js';

const rec = { id: 7, date: '2026-11-16', comment: 'old', seconds: 3600, cardId: 'c' };

test('stepRequest moves a record either way and states what it must look like first', () => {
  const edit = makeStep(7, rec, { ...rec, seconds: 2700, comment: 'new' });
  assert.deepEqual(stepRequest(edit, 'undo'), {
    id: 7, patches: [{ comment: 'old' }, { time: 3600 }], expect: { date: '2026-11-16', comment: 'new', time: 2700 },
  });
  assert.deepEqual(stepRequest(edit, 'redo'), {
    id: 7, patches: [{ comment: 'new' }, { time: 2700 }], expect: { date: '2026-11-16', comment: 'old', time: 3600 },
  });
  const log = makeStep(8, { ...rec, seconds: 0 }, rec);
  assert.deepEqual(stepRequest(log, 'undo').patches, [{ time: 0 }]);
  assert.deepEqual(stepRequest(log, 'redo').patches, [{ time: 3600 }]);
  const del = makeStep(7, rec, { ...rec, seconds: 0 });
  assert.deepEqual(stepRequest(del, 'undo'), { id: 7, patches: [{ time: 3600 }], expect: { date: '2026-11-16', comment: 'old', time: 0 } });
});

test('History undoes and redoes in order, and a new change clears redo', async () => {
  const h = new History();
  const sent = [];
  const apply = async (req) => { sent.push(req.patches[0].time); };
  h.push(makeStep(1, { ...rec, seconds: 0 }, { ...rec, seconds: 600 }));
  h.push(makeStep(2, { ...rec, seconds: 0 }, { ...rec, seconds: 1200 }));
  assert.equal((await h.move('undo', apply)).id, 2);
  assert.equal((await h.move('undo', apply)).id, 1);
  assert.equal(await h.move('undo', apply), null);
  assert.equal((await h.move('redo', apply)).id, 1);
  assert.deepEqual(sent, [0, 0, 600]);
  h.push(makeStep(3, rec, rec));
  assert.equal(h.redo.length, 0);
  assert.equal(await h.move('redo', apply), null);
});

test('History keeps a step after a failed try, but drops it when the failure is permanent', async () => {
  const h = new History();
  h.push(makeStep(1, rec, { ...rec, seconds: 0 }));
  await assert.rejects(h.move('undo', async () => { throw new Error('offline'); }));
  assert.equal(h.undo.length, 1);
  await assert.rejects(h.move('undo', async () => { throw Object.assign(new Error('changed'), { permanent: true }); }));
  assert.equal(h.undo.length, 0);
  assert.equal(h.redo.length, 0);
});

test('History forgets the oldest steps past its limit', () => {
  const h = new History(2);
  for (const id of [1, 2, 3]) h.push(makeStep(id, rec, rec));
  assert.deepEqual(h.undo.map((s) => s.id), [2, 3]);
});

test('History undoes and redoes a group as one step, newest part first when undoing', async () => {
  const h = new History();
  const sent = [];
  const apply = async (req) => { sent.push([req.id, req.patches[0].time]); };
  const log = (id, seconds) => makeStep(id, { ...rec, seconds: 0 }, { ...rec, seconds });
  h.push(makeGroup([log(1, 600), log(2, 1200), log(3, 1800)], { noun: 'confirm' }));
  assert.equal((await h.move('undo', apply)).parts.length, 3);
  assert.deepEqual(sent, [[3, 0], [2, 0], [1, 0]]);
  assert.equal(h.undo.length, 0);
  await h.move('redo', apply);
  assert.deepEqual(sent.slice(3), [[1, 600], [2, 1200], [3, 1800]]);
  assert.equal(h.undo.length, 1);
});

test('History moves what it can of a group and keeps the rest, dropping parts that can never apply', async () => {
  const h = new History();
  const log = (id) => makeStep(id, { ...rec, seconds: 0 }, rec);
  h.push(makeGroup([log(1), log(2), log(3)], { noun: 'confirm' }));
  const apply = async (req) => {
    if (req.id === 2) throw new Error('offline');
    if (req.id === 3) throw Object.assign(new Error('changed'), { permanent: true });
  };
  await assert.rejects(h.move('undo', apply), /1 of 3 done, then: changed/);
  assert.deepEqual(h.redo.map((g) => g.parts.map((p) => p.id)), [[1]]);
  assert.deepEqual(h.undo.map((g) => g.parts.map((p) => p.id)), [[2]]);
  assert.equal(h.undo[0].noun, 'confirm');
});
