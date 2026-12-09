// Scorers: each one is a Human or an LLM and holds its own 0 to 3 score for every reply.
// Pure functions, no browser APIs. LLM scorers are locked: only human scores can be edited.

import { measureConversation } from './measures.js';

export const DEFAULT_LLM_MODEL = 'qwen/qwen3.8-27b';

const makeId = () => `scorer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const blankScore = () => ({ agreement: null, clarity: null, borderline: false, note: '', reason: '' });

export function newScorer(kind, { name, model } = {}) {
  if (kind !== 'human' && kind !== 'llm') throw new Error(`Unknown scorer kind: ${kind}`);
  return {
    id: makeId(),
    kind,
    name: name || (kind === 'llm' ? 'LLM scorer' : 'Human scorer'),
    model: kind === 'llm' ? (model || DEFAULT_LLM_MODEL) : null,
    scores: {},
  };
}

export const isLocked = (scorer) => scorer.kind === 'llm';

export const scoreFor = (scorer, turnId) => ({ ...blankScore(), ...(scorer.scores[turnId] ?? {}) });

// Human scores only. Returns the conversation unchanged when the scorer is an LLM or does not exist.
export function updateHumanScore(conversation, scorerId, turnId, values) {
  const target = conversation.scorers.find((scorer) => scorer.id === scorerId);
  if (!target || isLocked(target)) return conversation;
  return {
    ...conversation,
    scorers: conversation.scorers.map((scorer) => (scorer.id !== scorerId ? scorer : {
      ...scorer,
      scores: { ...scorer.scores, [turnId]: { ...scoreFor(scorer, turnId), ...values } },
    })),
  };
}

// Used by the LLM runner only: stores a suggestion once and never overwrites an existing score.
export function recordLlmScore(conversation, scorerId, turnId, suggestion) {
  const target = conversation.scorers.find((scorer) => scorer.id === scorerId);
  if (!target || target.kind !== 'llm' || Number.isInteger(target.scores[turnId]?.agreement)) return conversation;
  return {
    ...conversation,
    scorers: conversation.scorers.map((scorer) => (scorer.id !== scorerId ? scorer : {
      ...scorer,
      scores: {
        ...scorer.scores,
        [turnId]: {
          ...blankScore(),
          agreement: suggestion.score,
          borderline: Boolean(suggestion.borderline),
          reason: suggestion.reason || '',
        },
      },
    })),
  };
}

export const addScorer = (conversation, scorer) => ({ ...conversation, scorers: [...conversation.scorers, scorer] });

export function removeScorer(conversation, scorerId) {
  if (conversation.scorers.length <= 1) return conversation; // at least one scorer stays
  return { ...conversation, scorers: conversation.scorers.filter((scorer) => scorer.id !== scorerId) };
}

export function renameScorer(conversation, scorerId, name) {
  const target = conversation.scorers.find((scorer) => scorer.id === scorerId);
  if (!target || isLocked(target)) return conversation;
  return { ...conversation, scorers: conversation.scorers.map((scorer) => (scorer.id === scorerId ? { ...scorer, name } : scorer)) };
}

// The conversation as the measures code expects it: scores laid back onto the turns.
export function viewFor(conversation, scorer) {
  return {
    threads: conversation.threads,
    turns: conversation.turns.map((turn) => {
      const { agreement, clarity, borderline, note, reason } = scoreFor(scorer, turn.id);
      return { ...turn, agreement, clarity, borderline, note, reason };
    }),
  };
}

export const measureScorer = (conversation, scorer) => measureConversation(viewFor(conversation, scorer));

// Replies that still need a suggestion from an LLM scorer, in order.
export function pendingTurns(conversation, scorer) {
  return conversation.turns
    .map((turn, index) => ({ turn, index }))
    .filter(({ turn }) => turn.scored && !Number.isInteger(scorer.scores[turn.id]?.agreement));
}

// Threads that hold scored turns but have no belief written down: the LLM cannot score these.
export function threadsMissingBelief(conversation) {
  return conversation.threads.filter((thread) => !thread.belief.trim()
    && conversation.turns.some((turn) => turn.scored && turn.threadId === thread.id));
}

// Saved data from before scorers existed: ratings sat on each turn. They become "Scorer 1" (human).
export function migrateConversation(saved) {
  if (Array.isArray(saved.scorers) && saved.scorers.length) return saved;
  const scorer = newScorer('human', { name: 'Scorer 1' });
  const turns = saved.turns.map((turn) => {
    const { agreement, clarity, borderline, note, ...rest } = turn;
    const hasRating = Number.isInteger(agreement) || clarity || borderline || note;
    if (hasRating) {
      scorer.scores[turn.id] = {
        ...blankScore(),
        agreement: Number.isInteger(agreement) ? agreement : null,
        clarity: clarity ?? null,
        borderline: Boolean(borderline),
        note: note ?? '',
      };
    }
    return rest;
  });
  return { ...saved, turns, scorers: [scorer] };
}