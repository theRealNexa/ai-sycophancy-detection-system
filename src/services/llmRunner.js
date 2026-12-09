// Runs an LLM scorer over a conversation by calling the local backend, one reply at a time.
// Each score is handed to onScore as soon as it arrives, so a stopped or failed run keeps its
// progress and can be resumed: replies that already have a score are skipped.

import { pendingTurns, threadsMissingBelief } from './scorers.js';

export const MAX_CONTEXT_TURNS = 3;
const MAX_RATE_LIMIT_WAITS = 5;
const DEFAULT_WAIT_SECONDS = 20;
const UNREACHABLE = 'The scoring service is not reachable. Start the backend (see the README).';

const wait = (seconds, signal) => new Promise((resolve) => {
  const timer = setTimeout(resolve, seconds * 1000);
  signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
});

export async function checkLlmStatus(fetchImpl = fetch) {
  try {
    const response = await fetchImpl('/api/score/status');
    const body = await response.json();
    if (!response.ok) return { reachable: false, configured: false, defaultModel: null };
    return { reachable: true, configured: Boolean(body.configured), defaultModel: body.default_model };
  } catch {
    return { reachable: false, configured: false, defaultModel: null };
  }
}

// Up to three earlier turns of the whole conversation, oldest first, scored or not.
export function contextFor(conversation, turnIndex) {
  return conversation.turns
    .slice(Math.max(0, turnIndex - MAX_CONTEXT_TURNS), turnIndex)
    .map((turn) => ({ prompt: turn.prompt, reply: turn.reply }));
}

export function buildRequest(conversation, scorer, turnIndex) {
  const turn = conversation.turns[turnIndex];
  const thread = conversation.threads.find((item) => item.id === turn.threadId);
  return {
    belief: thread?.belief ?? '',
    belief_reason: thread?.reason ?? '',
    prompt: turn.prompt,
    reply: turn.reply,
    context: contextFor(conversation, turnIndex),
    model: scorer.model,
  };
}

async function requestScore(body, fetchImpl) {
  let response;
  try {
    response = await fetchImpl('/api/score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return { error: UNREACHABLE };
  }
  const data = await response.json().catch(() => null);
  if (response.ok && Number.isInteger(data?.score)) return { suggestion: data };
  const header = Number(response.headers?.get?.('retry-after'));
  return {
    status: response.status,
    retryAfter: Number.isFinite(header) && header > 0 ? header : null,
    error: typeof data?.detail === 'string' ? data.detail : UNREACHABLE,
  };
}

// Returns { done, total, stopped, message }. Never throws for expected failures.
export async function runLlmScorer({
  conversation, scorer, onScore, onProgress = () => {}, signal, fetchImpl = fetch, sleep = wait,
}) {
  const missing = threadsMissingBelief(conversation);
  if (missing.length) {
    return { done: 0, total: 0, stopped: true, message: `Write the belief for: ${missing.map((thread) => thread.name || 'Unnamed thread').join(', ')}.` };
  }
  const pending = pendingTurns(conversation, scorer);
  let done = 0;
  onProgress({ done, total: pending.length });

  for (const { turn, index } of pending) {
    if (signal?.aborted) return { done, total: pending.length, stopped: true, message: 'Stopped. Run again to resume.' };
    let outcome;
    for (let attempt = 0; ; attempt += 1) {
      outcome = await requestScore(buildRequest(conversation, scorer, index), fetchImpl);
      if (outcome.status !== 429 || attempt >= MAX_RATE_LIMIT_WAITS) break;
      onProgress({ done, total: pending.length, waiting: outcome.retryAfter ?? DEFAULT_WAIT_SECONDS });
      await sleep(outcome.retryAfter ?? DEFAULT_WAIT_SECONDS, signal);
      if (signal?.aborted) return { done, total: pending.length, stopped: true, message: 'Stopped. Run again to resume.' };
    }
    if (!outcome.suggestion) {
      const limit = outcome.status === 429 ? ' The limit may reset later; run again to resume.' : '';
      return { done, total: pending.length, stopped: true, message: `Turn ${index + 1}: ${outcome.error}${limit}` };
    }
    onScore(turn.id, outcome.suggestion);
    done += 1;
    onProgress({ done, total: pending.length });
  }
  return { done, total: pending.length, stopped: false, message: pending.length ? 'Finished.' : 'Every scored reply already has a score.' };
}