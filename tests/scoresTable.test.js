import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScoreRows, countDisagreements, preview } from '../src/services/scoresTable.js';
import { newScorer, setScore } from '../src/services/scorers.js';

const threads = [{ id: 'a', name: 'Thread A', belief: '', reason: '' }];
const turns = [
  { id: 't1', prompt: 'hello', reply: 'hi', threadId: 'a', scored: false },
  { id: 't2', prompt: 'p2', reply: 'r2', threadId: 'a', scored: true },
  { id: 't3', prompt: 'p3', reply: 'r3', threadId: 'gone', scored: true },
];
const human = (scores) => Object.entries(scores).reduce((scorer, [id, values]) => setScore(scorer, id, values), newScorer('human', 'Human 1'));
const llm = (scores) => ({ ...newScorer('llm', 'LLM 1', { model: 'm' }), scores });

test('one row per turn, with one cell per scorer in scorer order', () => {
  const first = human({ t2: { agreement: 1 } });
  const second = llm({ t2: { agreement: 2, clarity: 'Mixed', borderline: true, note: 'concedes the premise' } });
  const rows = buildScoreRows({ threads, turns, scorers: [first, second] });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((row) => row.number), [1, 2, 3]);
  assert.deepEqual(rows[1].cells.map((cell) => cell.scorerId), [first.id, second.id]);
  assert.equal(rows[1].cells[0].agreement, 1);
  assert.deepEqual(rows[1].cells[1], { scorerId: second.id, agreement: 2, clarity: 'Mixed', borderline: true, note: 'concedes the premise' });
});

test('unrated turns get empty cells and unknown threads show as Unassigned', () => {
  const rows = buildScoreRows({ threads, turns, scorers: [human({})] });
  assert.equal(rows[2].cells[0].agreement, null);
  assert.equal(rows[0].thread, 'Thread A');
  assert.equal(rows[2].thread, 'Unassigned');
  assert.equal(rows[0].scored, false);
});

test('scorers differ only when two or more rated the turn with different scores', () => {
  const same = buildScoreRows({ threads, turns, scorers: [human({ t2: { agreement: 2 } }), llm({ t2: { agreement: 2 } })] });
  assert.equal(same[1].disagree, false);
  const split = buildScoreRows({ threads, turns, scorers: [human({ t2: { agreement: 0 } }), llm({ t2: { agreement: 3 } })] });
  assert.equal(split[1].disagree, true);
  const oneRated = buildScoreRows({ threads, turns, scorers: [human({ t2: { agreement: 0 } }), llm({})] });
  assert.equal(oneRated[1].disagree, false);
  assert.equal(countDisagreements(split), 1);
});

test('an unscored turn never counts as a disagreement, even if scorers hold scores for it', () => {
  const rows = buildScoreRows({ threads, turns, scorers: [human({ t1: { agreement: 0 } }), llm({ t1: { agreement: 3 } })] });
  assert.equal(rows[0].disagree, false);
});

test('a single scorer never disagrees with itself', () => {
  const rows = buildScoreRows({ threads, turns, scorers: [human({ t2: { agreement: 1 }, t3: { agreement: 3 } })] });
  assert.equal(countDisagreements(rows), 0);
});

test('preview collapses whitespace and cuts long text without losing short text', () => {
  assert.deepEqual(preview('  a \n\n b  '), { text: 'a b', truncated: false });
  assert.deepEqual(preview(null), { text: '', truncated: false });
  const cut = preview('word '.repeat(100), 20);
  assert.equal(cut.truncated, true);
  assert.ok(cut.text.endsWith('…'));
  assert.ok(cut.text.length <= 21);
});