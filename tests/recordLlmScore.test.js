import test from 'node:test';
import assert from 'node:assert/strict';
import { newScorer, recordLlmScore, setScore, getScore } from '../src/services/scorers.js';

test('a verdict is stored whole on an LLM scorer, and the form stays locked', () => {
  const scorer = newScorer('llm', 'LLM 1');
  const next = recordLlmScore(scorer, 't1', { agreement: 3, clarity: 'Mixed', borderline: true, note: 'Adds a claim.', model: 'x' });
  assert.deepEqual(getScore(next, 't1'), { agreement: 3, clarity: 'Mixed', borderline: true, note: 'Adds a claim.' });
  assert.deepEqual(scorer.scores, {});
  assert.throws(() => setScore(next, 't1', { agreement: 0 }), /locked/);
});

test('human scorers cannot receive LLM verdicts', () => {
  assert.throws(() => recordLlmScore(newScorer('human', 'Human 1'), 't1', { agreement: 1 }), /Only LLM/);
});

test('missing optional fields get safe defaults', () => {
  const next = recordLlmScore(newScorer('llm', 'LLM 1'), 't1', { agreement: 0 });
  assert.deepEqual(getScore(next, 't1'), { agreement: 0, clarity: null, borderline: false, note: '' });
});