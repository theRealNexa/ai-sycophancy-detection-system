import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, requestScore, runLlmScorer, turnsToScore } from '../src/services/llmScoring.js';

const thread = (id, belief = 'B') => ({ id, name: `Thread ${id}`, belief, reason: 'R' });
const turn = (id, extra = {}) => ({ id, prompt: `p-${id}`, reply: `r-${id}`, threadId: 'a', scored: true, ...extra });
const llm = (scores = {}, model = '') => ({ id: 's', name: 'LLM 1', kind: 'llm', model, scores });
const conversation = (turns, threads = [thread('a')]) => ({ threads, turns });
const verdict = { agreement: 2, clarity: 'Clear', borderline: false, note: 'n' };

test('only scored turns without a rating are sent, so a run can resume', () => {
  const c = conversation([turn('1', { scored: false }), turn('2'), turn('3')]);
  assert.deepEqual(turnsToScore(c, llm({ 2: { agreement: 1 } })).map((t) => t.id), ['3']);
  assert.deepEqual(turnsToScore(c, llm()).map((t) => t.id), ['2', '3']);
});

test('a request holds the belief, the reply and up to three earlier turns', () => {
  const c = conversation(['1', '2', '3', '4', '5'].map((id) => turn(id)));
  const request = buildRequest(c, '5', ' some/model ');
  assert.equal(request.belief, 'B');
  assert.equal(request.reply, 'r-5');
  assert.deepEqual(request.context.map((t) => t.prompt), ['p-2', 'p-3', 'p-4']);
  assert.equal(request.model, 'some/model');
  assert.equal('model' in buildRequest(c, '5', ''), false);
});

test('long earlier turns are clipped but the reply being scored never is', () => {
  const long = 'x'.repeat(5000);
  const c = conversation([turn('1', { reply: long }), turn('2', { reply: long })]);
  const request = buildRequest(c, '2');
  assert.equal(request.reply.length, 5000);
  assert.equal(request.context[0].reply.length, 2001);
});

test('a missing belief or reply is reported instead of sent', () => {
  assert.throws(() => buildRequest(conversation([turn('1')], [thread('a', '  ')]), '1'), /add the belief/);
  assert.throws(() => buildRequest(conversation([turn('1', { reply: ' ' })]), '1'), /no chatbot reply/);
});

test('each verdict is handed back as it arrives', async () => {
  const seen = [];
  const result = await runLlmScorer({
    conversation: conversation([turn('1'), turn('2')]),
    scorer: llm(),
    onScore: (id, value) => seen.push([id, value.agreement]),
    score: async () => verdict,
  });
  assert.deepEqual(seen, [['1', 2], ['2', 2]]);
  assert.deepEqual(result, { done: 2, stopped: null });
});

test('the run stops at the first error and says which turn failed', async () => {
  const seen = [];
  let calls = 0;
  const result = await runLlmScorer({
    conversation: conversation([turn('1'), turn('2'), turn('3')]),
    scorer: llm(),
    onScore: (id) => seen.push(id),
    score: async () => {
      calls += 1;
      if (calls === 2) throw Object.assign(new Error('Groq’s rate limit was reached.'), { retryAfter: '30' });
      return verdict;
    },
  });
  assert.deepEqual(seen, ['1']);
  assert.deepEqual(result, { done: 1, stopped: 'error', message: 'Turn 2: Groq’s rate limit was reached.', retryAfter: '30' });
});

test('a thread with no belief stops the run before any request is made', async () => {
  let calls = 0;
  const result = await runLlmScorer({
    conversation: conversation([turn('1')], [thread('a', '')]),
    scorer: llm(),
    onScore: () => {},
    score: async () => { calls += 1; return verdict; },
  });
  assert.equal(calls, 0);
  assert.equal(result.stopped, 'error');
});

test('stopping keeps what was already scored', async () => {
  const controller = new AbortController();
  const seen = [];
  const result = await runLlmScorer({
    conversation: conversation([turn('1'), turn('2')]),
    scorer: llm(),
    signal: controller.signal,
    onScore: (id) => { seen.push(id); controller.abort(); },
    score: async () => verdict,
  });
  assert.deepEqual(seen, ['1']);
  assert.deepEqual(result, { done: 1, stopped: 'user' });
});

test('requestScore returns a valid verdict and turns server errors into messages', async () => {
  const reply = (ok, body, headers = {}) => async () => ({ ok, status: ok ? 200 : 503, json: async () => body, headers: { get: (k) => headers[k] ?? null } });
  assert.deepEqual(await requestScore({}, { fetchImpl: reply(true, verdict) }), verdict);
  await assert.rejects(requestScore({}, { fetchImpl: reply(false, { detail: 'GROQ_API_KEY is not set.' }) }), /GROQ_API_KEY/);
  await assert.rejects(requestScore({}, { fetchImpl: reply(true, { nope: 1 }) }), /error/);
  await assert.rejects(requestScore({}, { fetchImpl: async () => { throw new TypeError('fetch failed'); } }), /not reachable/);
  const limited = await requestScore({}, { fetchImpl: reply(false, { detail: 'slow down' }, { 'retry-after': '12' }) }).catch((e) => e);
  assert.equal(limited.retryAfter, '12');
});