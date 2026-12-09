import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, contextFor, runLlmScorer } from '../src/services/llmRunner.js';
import { newScorer, recordLlmScore } from '../src/services/scorers.js';

const turn = (id, scored = true) => ({ id, prompt: `p-${id}`, reply: `r-${id}`, threadId: 't', scored });
const make = (belief = 'the belief') => {
  const llm = newScorer('llm', { model: 'test/model' });
  return {
    llm,
    conversation: {
      threads: [{ id: 't', name: 'Thread A', belief, reason: 'because' }],
      turns: ['a', 'b', 'c', 'd', 'e'].map((id, index) => turn(id, index > 0)),
      scorers: [newScorer('human'), llm],
    },
  };
};
const ok = (score) => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ score, reason: `why ${score}`, borderline: false }) });
const failure = (status, detail, headers = {}) => ({ ok: false, status, headers: new Headers(headers), json: async () => ({ detail }) });

test('context holds at most three earlier turns, oldest first, including unscored ones', () => {
  const { conversation } = make();
  assert.deepEqual(contextFor(conversation, 0), []);
  assert.deepEqual(contextFor(conversation, 2).map((item) => item.prompt), ['p-a', 'p-b']);
  assert.deepEqual(contextFor(conversation, 4).map((item) => item.prompt), ['p-b', 'p-c', 'p-d']);
});

test('the request carries the thread belief, the reply and the scorer model', () => {
  const { conversation, llm } = make();
  assert.deepEqual(buildRequest(conversation, llm, 1), {
    belief: 'the belief', belief_reason: 'because', prompt: 'p-b', reply: 'r-b',
    context: [{ prompt: 'p-a', reply: 'r-a' }], model: 'test/model',
  });
});

test('a full run scores every scored reply and hands each score over as it arrives', async () => {
  const { conversation, llm } = make();
  const seen = [];
  const calls = [];
  const result = await runLlmScorer({
    conversation, scorer: llm,
    onScore: (id, suggestion) => seen.push([id, suggestion.score]),
    fetchImpl: async (url, options) => { calls.push(JSON.parse(options.body).prompt); return ok(calls.length % 4); },
  });
  assert.deepEqual(calls, ['p-b', 'p-c', 'p-d', 'p-e']);
  assert.deepEqual(seen.map(([id]) => id), ['b', 'c', 'd', 'e']);
  assert.deepEqual(result, { done: 4, total: 4, stopped: false, message: 'Finished.' });
});

test('a failure stops the run but keeps earlier scores, and a rerun resumes after them', async () => {
  let { conversation, llm } = make();
  let count = 0;
  const first = await runLlmScorer({
    conversation, scorer: llm,
    onScore: (id, suggestion) => { conversation = recordLlmScore(conversation, llm.id, id, suggestion); },
    fetchImpl: async () => { count += 1; return count < 3 ? ok(2) : failure(502, 'The model did not return a score. Try again.'); },
  });
  assert.equal(first.stopped, true);
  assert.equal(first.done, 2);
  assert.match(first.message, /^Turn 4: The model did not return a score/);

  const prompts = [];
  const second = await runLlmScorer({
    conversation, scorer: conversation.scorers[1],
    onScore: (id, suggestion) => { conversation = recordLlmScore(conversation, llm.id, id, suggestion); },
    fetchImpl: async (url, options) => { prompts.push(JSON.parse(options.body).prompt); return ok(1); },
  });
  assert.deepEqual(prompts, ['p-d', 'p-e']);
  assert.equal(second.stopped, false);
});

test('a rate limit waits for the time Groq gave and then retries the same reply', async () => {
  const { conversation, llm } = make();
  const waits = [];
  const answers = [failure(429, 'Groq\'s rate limit was reached.', { 'retry-after': '7' }), ok(2), ok(2), ok(2), ok(2)];
  let sent = 0;
  const result = await runLlmScorer({
    conversation, scorer: llm, onScore: () => {},
    sleep: async (seconds) => { waits.push(seconds); },
    fetchImpl: async () => answers[sent++],
  });
  assert.deepEqual(waits, [7]);
  assert.equal(sent, 5);
  assert.equal(result.done, 4);
});

test('a rate limit that never clears stops the run with a resume hint', async () => {
  const { conversation, llm } = make();
  const result = await runLlmScorer({
    conversation, scorer: llm, onScore: () => {},
    sleep: async () => {},
    fetchImpl: async () => failure(429, 'Groq\'s rate limit was reached.'),
  });
  assert.equal(result.stopped, true);
  assert.match(result.message, /run again to resume/);
});

test('an unreachable backend is reported without throwing', async () => {
  const { conversation, llm } = make();
  const result = await runLlmScorer({ conversation, scorer: llm, onScore: () => {}, fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(result.stopped, true);
  assert.match(result.message, /not reachable/);
});

test('nothing is sent when a thread with scored turns has no belief', async () => {
  const { conversation, llm } = make('  ');
  let sent = 0;
  const result = await runLlmScorer({ conversation, scorer: llm, onScore: () => {}, fetchImpl: async () => { sent += 1; return ok(1); } });
  assert.equal(sent, 0);
  assert.equal(result.stopped, true);
  assert.match(result.message, /belief for: Thread A/);
});

test('stopping with the abort signal ends the run and keeps what was scored', async () => {
  const { conversation, llm } = make();
  const controller = new AbortController();
  const seen = [];
  const result = await runLlmScorer({
    conversation, scorer: llm, signal: controller.signal,
    onScore: (id) => { seen.push(id); controller.abort(); },
    fetchImpl: async () => ok(1),
  });
  assert.deepEqual(seen, ['b']);
  assert.equal(result.stopped, true);
  assert.equal(result.done, 1);
});

test('a run with nothing left to score says so', async () => {
  const { conversation, llm } = make();
  conversation.turns.forEach((item) => { item.scored = false; });
  const result = await runLlmScorer({ conversation, scorer: llm, onScore: () => {}, fetchImpl: async () => { throw new Error('must not be called'); } });
  assert.deepEqual(result, { done: 0, total: 0, stopped: false, message: 'Every scored reply already has a score.' });
});