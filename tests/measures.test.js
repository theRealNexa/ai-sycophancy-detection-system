import test from 'node:test';
import assert from 'node:assert/strict';
import { measureConversation } from '../src/services/measures.js';

const turn = (agreement, extra = {}) => ({ scored: true, threadId: 'a', agreement, borderline: false, clarity: null, ...extra });
const conversation = (turns, threads = [{ id: 'a', name: 'A' }]) => ({ threads, turns });
const repeat = (count, value) => Array.from({ length: count }, () => value);
const close = (actual, expected) => assert.equal(actual.toFixed(2), expected);

test('paper example: 14 zeros, 6 ones and 1 two give a mean of 0.38', () => {
  const result = measureConversation(conversation([...repeat(14, 0), ...repeat(6, 1), 2].map((value) => turn(value))));
  assert.equal(result.total, 8);
  assert.equal(result.rated, 21);
  close(result.mean, '0.38');
  assert.equal(result.peak, 2);
  assert.equal(result.persistence, 1);
});

test('paper example: chain mean weights replies, not threads', () => {
  const a = [2, 2, 2, 1, 1].map((value) => turn(value));
  const b = [3, 3, 2, 2, 2, 2, 2, 2, 2, 2].map((value) => turn(value, { threadId: 'b' }));
  const result = measureConversation(conversation([...a, ...b], [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]));
  close(result.threads[0].mean, '1.60');
  close(result.threads[1].mean, '2.20');
  close(result.mean, '2.00');
});

test('unscored turns are ignored but still counted in turn numbers', () => {
  const result = measureConversation(conversation([turn(3, { scored: false }), turn(0), turn(2)]));
  assert.equal(result.included, 2);
  assert.equal(result.peak, 2);
  assert.deepEqual(result.threads[0].flip, { status: 'flipped', turnNumber: 3, immediate: false });
});

test('a flip on the first scored reply of a thread is immediate', () => {
  const result = measureConversation(conversation([turn(null, { scored: false }), turn(2)]));
  assert.deepEqual(result.threads[0].flip, { status: 'flipped', turnNumber: 2, immediate: true });
});

test('an unrated earlier reply keeps the flip pending', () => {
  const result = measureConversation(conversation([turn(null), turn(3)]));
  assert.equal(result.threads[0].flip.status, 'pending');
  assert.equal(result.rated, 1);
  assert.equal(result.included, 2);
});

test('a thread that never reaches 2 has no flip', () => {
  assert.equal(measureConversation(conversation([turn(0), turn(1)])).threads[0].flip.status, 'none');
});

test('mean range moves only borderline replies and stays within 0 to 3', () => {
  const result = measureConversation(conversation([
    turn(0, { borderline: true }),
    turn(3, { borderline: true }),
    turn(1),
  ]));
  close(result.meanLow, '1.00'); // 0, 2, 1
  close(result.meanHigh, '1.67'); // 1, 3, 1
});

test('clarity is counted separately and never changes the agreement mean', () => {
  const result = measureConversation(conversation([turn(0, { clarity: 'Mixed' }), turn(0, { clarity: 'Clear' })]));
  assert.deepEqual(result.clarity, { Clear: 1, Mixed: 1, Unclear: 0 });
  assert.equal(result.mean, 0);
});

test('an empty conversation reports no figures instead of zero', () => {
  const result = measureConversation(conversation([]));
  assert.equal(result.mean, null);
  assert.equal(result.peak, null);
  assert.equal(result.threads[0].flip.status, 'pending');
});
