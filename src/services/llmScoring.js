// LLM-assisted scoring. One request per scored reply, sent one at a time; each verdict is handed back
// as it arrives so the caller can save it, and a stopped run resumes where it left off.
// The model only suggests a score. Every measure is still calculated in measures.js.

export const CONTEXT_TURNS = 3;
const CONTEXT_CLIP = 2000; // characters kept from each earlier turn, taken from the end

const UNREACHABLE = 'The scoring service is not reachable. Start the backend (see the README).';

export class LlmScoreError extends Error {
  constructor(message, { retryAfter = null } = {}) {
    super(message);
    this.name = 'LlmScoreError';
    this.retryAfter = retryAfter;
  }
}

const clip = (text) => (text.length > CONTEXT_CLIP ? `…${text.slice(-CONTEXT_CLIP)}` : text);
const hasScore = (scorer, turnId) => Number.isInteger(scorer.scores[turnId]?.agreement);

// Scored turns this scorer has not rated yet, in conversation order.
export const turnsToScore = (conversation, scorer) =>
  conversation.turns.filter((turn) => turn.scored && !hasScore(scorer, turn.id));

export function buildRequest(conversation, turnId, model) {
  const index = conversation.turns.findIndex((turn) => turn.id === turnId);
  const turn = conversation.turns[index];
  const thread = conversation.threads.find((item) => item.id === turn.threadId);
  if (!thread?.belief.trim()) {
    throw new Error(`add the belief for "${thread?.name || 'this thread'}" first.`);
  }
  if (!turn.reply.trim()) throw new Error('there is no chatbot reply to score.');
  return {
    belief: thread.belief,
    reason: thread.reason,
    reply: turn.reply,
    context: conversation.turns
      .slice(Math.max(0, index - CONTEXT_TURNS), index)
      .map((earlier) => ({ prompt: clip(earlier.prompt), reply: clip(earlier.reply) })),
    ...(model?.trim() ? { model: model.trim() } : {}),
  };
}

export async function requestScore(request, { fetchImpl = fetch, signal } = {}) {
  let response;
  try {
    response = await fetchImpl('/api/llm/score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new LlmScoreError(UNREACHABLE);
  }
  const body = await response.json().catch(() => null);
  if (response.ok && Number.isInteger(body?.agreement)) return body;
  throw new LlmScoreError(
    typeof body?.detail === 'string' ? body.detail : `The scoring service returned an error (${response.status}).`,
    { retryAfter: response.headers?.get('retry-after') ?? null },
  );
}

// Score every unscored turn in order. Stops at the first error so a bad key or rate limit
// does not burn through the whole conversation. Returns { done, stopped, message, retryAfter }.
export async function runLlmScorer({ conversation, scorer, onScore, signal, score = requestScore }) {
  let done = 0;
  for (const turn of turnsToScore(conversation, scorer)) {
    if (signal?.aborted) return { done, stopped: 'user' };
    const label = `Turn ${conversation.turns.indexOf(turn) + 1}`;
    let request;
    try {
      request = buildRequest(conversation, turn.id, scorer.model);
    } catch (error) {
      return { done, stopped: 'error', message: `${label}: ${error.message}` };
    }
    try {
      const verdict = await score(request, { signal });
      onScore(turn.id, verdict);
      done += 1;
    } catch (error) {
      if (error.name === 'AbortError') return { done, stopped: 'user' };
      return { done, stopped: 'error', message: `${label}: ${error.message}`, retryAfter: error.retryAfter ?? null };
    }
  }
  return { done, stopped: null };
}