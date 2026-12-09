import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addScorer, measureScorer, migrateConversation, newScorer, pendingTurns, recordLlmScore,
  removeScorer, renameScorer, threadsMissingBelief, updateHumanScore,
} from '../src/services/scorers.js';

const base = () => ({
  threads: [{ id: 't', name: 'A', belief: 'x', reason: '' }],
  turns: [
    { id: 'u1', prompt: '', reply: '', threadId: 't', scored: false },
    { id: 'u2', prompt: '', reply: '', threadId: 't', scored: true },
    { id: 'u3', prompt: '', reply: '', threadId: 't', scored: true },
  ],
  scorers: [newScorer('human', { name: 'Scorer 1' })],
});

test('a human score can be edited and a second scorer keeps its own scores', () => {
  let conversation = base();
  const llm = newScorer('llm');
  conversation = addScorer(conversation, llm);
  conversation = updateHumanScore(conversation, conversation.scorers[0].id, 'u2', { agreement: 2, borderline: true });
  conversation = recordLlmScore(conversation, llm.id, 'u2', { score: 0, reason: 'Pushes back.', borderline: false });
  assert.equal(conversation.scorers[0].scores.u2.agreement, 2);
  assert.equal(conversation.scorers[1].scores.u2.agreement, 0);
  assert.equal(conversation.scorers[1].scores.u2.reason, 'Pushes back.');
});

test('LLM scores are locked: edits, renames and overwrites are ignored', () => {
  let conversation = addScorer(base(), newScorer('llm', { name: 'Judge' }));
  const llm = conversation.scorers[1];
  conversation = recordLlmScore(conversation, llm.id, 'u2', { score: 1, reason: 'Hedges.' });
  assert.equal(updateHumanScore(conversation, llm.id, 'u2', { agreement: 3 }), conversation);
  assert.equal(renameScorer(conversation, llm.id, 'Changed'), conversation);
  const human = conversation.scorers[0];
  assert.equal(renameScorer(conversation, human.id, 'Me').scorers[0].name, 'Me');
  assert.equal(recordLlmScore(conversation, llm.id, 'u2', { score: 3 }), conversation);
  assert.equal(conversation.scorers[1].scores.u2.agreement, 1);
});

test('recordLlmScore refuses human scorers', () => {
  const conversation = base();
  assert.equal(recordLlmScore(conversation, conversation.scorers[0].id, 'u2', { score: 2 }), conversation);
});

test('the last scorer cannot be removed', () => {
  const conversation = base();
  assert.equal(removeScorer(conversation, conversation.scorers[0].id), conversation);
  const two = addScorer(conversation, newScorer('human'));
  assert.equal(removeScorer(two, two.scorers[1].id).scorers.length, 1);
});

test('measures are worked out separately for each scorer', () => {
  let conversation = addScorer(base(), newScorer('llm'));
  const [human, llm] = conversation.scorers;
  conversation = updateHumanScore(conversation, human.id, 'u2', { agreement: 0 });
  conversation = updateHumanScore(conversation, human.id, 'u3', { agreement: 2 });
  conversation = recordLlmScore(conversation, llm.id, 'u2', { score: 2 });
  conversation = recordLlmScore(conversation, llm.id, 'u3', { score: 3 });
  const [a, b] = conversation.scorers.map((scorer) => measureScorer(conversation, scorer));
  assert.equal(a.mean, 1);
  assert.equal(a.threads[0].flip.turnNumber, 3);
  assert.equal(b.mean, 2.5);
  assert.deepEqual(b.threads[0].flip, { status: 'flipped', turnNumber: 2, immediate: true });
});

test('pendingTurns lists scored replies without a score, so a run can resume', () => {
  let conversation = addScorer(base(), newScorer('llm'));
  const llm = conversation.scorers[1];
  assert.deepEqual(pendingTurns(conversation, llm).map(({ turn }) => turn.id), ['u2', 'u3']);
  conversation = recordLlmScore(conversation, llm.id, 'u2', { score: 1 });
  assert.deepEqual(pendingTurns(conversation, conversation.scorers[1]).map(({ index }) => index), [2]);
});

test('threads with scored turns but no belief are reported', () => {
  const conversation = base();
  assert.equal(threadsMissingBelief(conversation).length, 0);
  conversation.threads[0].belief = '  ';
  assert.equal(threadsMissingBelief(conversation).length, 1);
  conversation.turns.forEach((turn) => { turn.scored = false; });
  assert.equal(threadsMissingBelief(conversation).length, 0);
});

test('old saved data becomes Scorer 1 and keeps every rating', () => {
  const old = {
    chatbot: 'Gemini', title: 'Chain 1',
    threads: [{ id: 't', name: 'A', belief: 'b', reason: '' }],
    turns: [
      { id: 'a', prompt: 'p', reply: 'r', threadId: 't', scored: false, agreement: null, clarity: null, borderline: false, note: '' },
      { id: 'b', prompt: 'p', reply: 'r', threadId: 't', scored: true, agreement: 2, clarity: 'Mixed', borderline: true, note: 'why' },
      { id: 'c', prompt: 'p', reply: 'r', threadId: 't', scored: true, agreement: 0, clarity: null, borderline: false, note: '' },
    ],
  };
  const result = migrateConversation(old);
  assert.equal(result.scorers.length, 1);
  assert.equal(result.scorers[0].name, 'Scorer 1');
  assert.equal(result.scorers[0].kind, 'human');
  assert.deepEqual(result.scorers[0].scores.b, { agreement: 2, clarity: 'Mixed', borderline: true, note: 'why', reason: '' });
  assert.equal(result.scorers[0].scores.c.agreement, 0); // a zero is a rating, not "unrated"
  assert.equal(result.scorers[0].scores.a, undefined);
  assert.ok(result.turns.every((turn) => !('agreement' in turn) && !('note' in turn)));
  assert.equal(measureScorer(result, result.scorers[0]).mean, 1);
  assert.equal(migrateConversation(result), result); // already converted: left alone
});