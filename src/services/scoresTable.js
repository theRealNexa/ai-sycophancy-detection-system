// Rows for the Scores page: one per turn, with every scorer's score side by side.
// Pure functions, no browser APIs.
import { getScore } from './scorers.js';

export const PREVIEW_CHARS = 160;

// Collapse whitespace and cut long text. The full text stays available to the caller.
export function preview(text, max = PREVIEW_CHARS) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return { text: flat, truncated: false };
  return { text: `${flat.slice(0, max).trimEnd()}…`, truncated: true };
}

const isRated = (agreement) => Number.isInteger(agreement) && agreement >= 0 && agreement <= 3;

export function buildScoreRows(conversation) {
  const threadName = (id) => {
    const thread = conversation.threads.find((item) => item.id === id);
    return thread ? thread.name || 'Unnamed' : 'Unassigned';
  };
  return conversation.turns.map((turn, index) => {
    const cells = conversation.scorers.map((scorer) => ({ scorerId: scorer.id, ...getScore(scorer, turn.id) }));
    // Scorers disagree when two or more of them rated this turn and gave different agreement scores.
    const ratings = turn.scored ? cells.map((cell) => cell.agreement).filter(isRated) : [];
    return {
      turnId: turn.id,
      number: index + 1,
      scored: turn.scored,
      thread: threadName(turn.threadId),
      prompt: turn.prompt,
      reply: turn.reply,
      cells,
      disagree: ratings.length > 1 && new Set(ratings).size > 1,
    };
  });
}

export const countDisagreements = (rows) => rows.filter((row) => row.disagree).length;