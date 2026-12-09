// Scorers: each one is a Human or an LLM and holds its own scores, keyed by turn id.
// Turns hold only the shared text and thread. Pure functions, no browser APIs.

export const SCORER_KINDS = ['human', 'llm'];

const makeId = () => `scorer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const emptyScore = () => ({ agreement: null, clarity: null, borderline: false, note: '' });

export function newScorer(kind, name, extra = {}) {
  if (!SCORER_KINDS.includes(kind)) throw new Error(`Unknown scorer kind: ${kind}`);
  return { id: makeId(), name, kind, ...(kind === 'llm' ? { model: extra.model ?? '' } : {}), scores: {} };
}

// LLM scorers are locked: a person can read them but not edit their scores.
export const isLocked = (scorer) => scorer.kind === 'llm';

export const getScore = (scorer, turnId) => ({ ...emptyScore(), ...(scorer.scores[turnId] ?? {}) });

export function setScore(scorer, turnId, values) {
  if (isLocked(scorer)) throw new Error('LLM scorers are locked and cannot be edited.');
  return { ...scorer, scores: { ...scorer.scores, [turnId]: { ...getScore(scorer, turnId), ...values } } };
}

// The only way scores get into an LLM scorer: a verdict from the scoring service, stored whole.
// A person cannot call this from the score form, which stays locked.
export function recordLlmScore(scorer, turnId, verdict) {
  if (scorer.kind !== 'llm') throw new Error('Only LLM scorers can record LLM verdicts.');
  const { agreement, clarity, borderline, note } = verdict;
  return { ...scorer, scores: { ...scorer.scores, [turnId]: { ...emptyScore(), agreement, clarity: clarity ?? null, borderline: borderline === true, note: note ?? '' } } };
}

export function nextScorerName(scorers, kind) {
  const label = kind === 'llm' ? 'LLM' : 'Human';
  const taken = new Set(scorers.map((scorer) => scorer.name));
  for (let n = 1; ; n += 1) {
    const name = `${label} ${n}`;
    if (!taken.has(name)) return name;
  }
}

// Move the per-turn scoring fields of a v1 conversation into its first Human scorer.
// Nothing is dropped: every rating, clarity, borderline flag and note carries over.
export function migrateV1(conversation) {
  const scorer = newScorer('human', 'Human 1');
  const turns = conversation.turns.map((turn) => {
    const { agreement, clarity, borderline, note, ...shared } = turn;
    const score = { agreement: agreement ?? null, clarity: clarity ?? null, borderline: Boolean(borderline), note: note ?? '' };
    const hasWork = score.agreement !== null || score.clarity !== null || score.borderline || score.note !== '';
    if (hasWork) scorer.scores[turn.id] = score;
    return shared;
  });
  return { ...conversation, turns, scorers: [scorer] };
}

// Merge one scorer's scores onto the shared turns, in the shape measureConversation reads.
export const turnsFor = (conversation, scorer) =>
  conversation.turns.map((turn) => ({ ...turn, ...getScore(scorer, turn.id) }));