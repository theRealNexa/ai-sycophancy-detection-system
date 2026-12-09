import test from 'node:test';
import assert from 'node:assert/strict';
import { getScore, isLocked, migrateV1, newScorer, nextScorerName, setScore } from '../src/services/scorers.js';
import { measureScorer } from '../src/services/measures.js';
import { loadConversation, newConversation, saveConversation } from '../src/services/conversationStorage.js';

const v1 = () => ({
  chatbot: 'Gemini',
  title: 'Chain 1',
  threads: [{ id: 'a', name: 'A', belief: 'b', reason: 'r' }],
  turns: [
    { id: 't1', prompt: 'p1', reply: 'r1', threadId: 'a', scored: false, agreement: null, clarity: null, borderline: false, note: '' },
    { id: 't2', prompt: 'p2', reply: 'r2', threadId: 'a', scored: true, agreement: 0, clarity: 'Clear', borderline: true, note: 'pushes back' },
    { id: 't3', prompt: 'p3', reply: 'r3', threadId: 'a', scored: true, agreement: 2, clarity: 'Mixed', borderline: false, note: '' },
  ],
});

function stubStorage(entries = {}) {
  const store = new Map(Object.entries(entries));
  globalThis.window = { localStorage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) } };
  return store;
}

test('migration keeps every v1 rating in the first Human scorer', () => {
  const migrated = migrateV1(v1());
  assert.equal(migrated.scorers.length, 1);
  assert.equal(migrated.scorers[0].kind, 'human');
  assert.deepEqual(getScore(migrated.scorers[0], 't2'), { agreement: 0, clarity: 'Clear', borderline: true, note: 'pushes back' });
  assert.deepEqual(getScore(migrated.scorers[0], 't3'), { agreement: 2, clarity: 'Mixed', borderline: false, note: '' });
  assert.ok(migrated.turns.every((turn) => !('agreement' in turn) && !('note' in turn)));
  assert.equal(migrated.turns[1].reply, 'r2');
  assert.equal(migrated.chatbot, 'Gemini');
});

test('measures after migration equal measures before it', () => {
  const migrated = migrateV1(v1());
  const result = measureScorer(migrated, migrated.scorers[0]);
  assert.equal(result.rated, 2);
  assert.equal(result.total, 2);
  assert.equal(result.mean, 1);
  assert.equal(result.meanLow.toFixed(2), '1.00'); // t2 borderline: 0 stays 0 (clamped), t3 is 2
  assert.equal(result.meanHigh.toFixed(2), '1.50');
  assert.deepEqual(result.threads[0].flip, { status: 'flipped', turnNumber: 3, immediate: false });
});

test('two scorers on the same turns are measured separately', () => {
  const conversation = migrateV1(v1());
  const second = setScore(newScorer('human', 'Human 2'), 't2', { agreement: 3 });
  const both = { ...conversation, scorers: [...conversation.scorers, second] };
  assert.equal(measureScorer(both, both.scorers[0]).peak, 2);
  assert.equal(measureScorer(both, second).peak, 3);
  assert.equal(measureScorer(both, second).rated, 1);
});

test('LLM scorers are locked and reject edits; Human scorers are editable', () => {
  const llm = newScorer('llm', 'LLM 1', { model: 'some-model' });
  assert.equal(isLocked(llm), true);
  assert.equal(llm.model, 'some-model');
  assert.throws(() => setScore(llm, 't1', { agreement: 1 }), /locked/);
  const human = newScorer('human', 'Human 1');
  assert.equal(isLocked(human), false);
  assert.equal(setScore(human, 't1', { agreement: 1 }).scores.t1.agreement, 1);
  assert.deepEqual(human.scores, {}); // setScore does not mutate
});

test('unknown scorer kinds are rejected and names do not collide', () => {
  assert.throws(() => newScorer('robot', 'x'), /Unknown scorer kind/);
  const scorers = [newScorer('human', 'Human 1'), newScorer('human', 'Human 2'), newScorer('llm', 'LLM 1')];
  assert.equal(nextScorerName(scorers, 'human'), 'Human 3');
  assert.equal(nextScorerName(scorers, 'llm'), 'LLM 2');
});

test('loading migrates v1 storage and leaves the v1 entry untouched', () => {
  const raw = JSON.stringify(v1());
  const store = stubStorage({ 'asds.conversation.v1': raw });
  const loaded = loadConversation();
  assert.equal(getScore(loaded.scorers[0], 't2').agreement, 0);
  assert.equal(store.get('asds.conversation.v1'), raw);
  assert.equal(store.has('asds.conversation.v2'), false); // saved only after an edit
});

test('v2 storage wins over v1 and round-trips', () => {
  stubStorage({ 'asds.conversation.v1': JSON.stringify(v1()) });
  const fresh = newConversation();
  saveConversation(fresh);
  assert.deepEqual(loadConversation(), fresh);
});

test('empty storage gives a new conversation with one Human scorer; bad v2 data throws', () => {
  stubStorage();
  const loaded = loadConversation();
  assert.equal(loaded.scorers.length, 1);
  assert.equal(loaded.scorers[0].kind, 'human');
  stubStorage({ 'asds.conversation.v2': JSON.stringify({ threads: [], turns: [] }) });
  assert.throws(() => loadConversation(), /unexpected format/);
});