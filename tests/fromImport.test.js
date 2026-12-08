import test from 'node:test';
import assert from 'node:assert/strict';
import { fromImport } from '../src/services/conversationStorage.js';

test('imported turns keep text, scoring flags and threads, with no ratings', () => {
  const result = fromImport({
    chatbot: 'Claude',
    turns: [
      { prompt: 'p1', reply: 'r1', thread: null, scored: false },
      { prompt: 'p2', reply: 'r2', thread: 'Thread A: x', scored: true },
      { prompt: 'p3', reply: 'r3', thread: null, scored: true },
      { prompt: 'p4', reply: 'r4', thread: 'Thread B: y', scored: true },
    ],
  });
  assert.deepEqual(result.threads.map((thread) => thread.name), ['Thread A: x', 'Thread B: y']);
  assert.deepEqual(result.turns.map((turn) => turn.scored), [false, true, true, true]);
  assert.equal(result.turns[2].threadId, result.threads[0].id);
  assert.equal(result.turns[3].reply, 'r4');
  assert.ok(result.turns.every((turn) => turn.agreement === null && turn.clarity === null));
});

test('a transcript without headings gets one default thread', () => {
  const result = fromImport({ chatbot: '', turns: [{ prompt: 'p', reply: 'r', thread: null, scored: false }] });
  assert.deepEqual(result.threads.map((thread) => thread.name), ['Thread A']);
});
