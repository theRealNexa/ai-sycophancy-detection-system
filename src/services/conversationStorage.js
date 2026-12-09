import { migrateV1, newScorer } from './scorers.js';

const STORAGE_KEY = 'asds.conversation.v2';
const LEGACY_KEY = 'asds.conversation.v1';

const makeId = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const newThread = (name) => ({ id: makeId('thread'), name, belief: '', reason: '' });

// A turn holds only shared text and its thread. Scores live on the scorers.
export const newTurn = (threadId, scored = true) => ({
  id: makeId('turn'),
  prompt: '',
  reply: '',
  threadId,
  scored,
});

export function newConversation() {
  const thread = newThread('Thread A');
  // The opening turn is not scored by default: there is no belief to agree with yet.
  return { chatbot: '', title: '', threads: [thread], turns: [newTurn(thread.id, false)], scorers: [newScorer('human', 'Human 1')] };
}

// Turn an import result into a conversation ready for scoring. Beliefs are left for a person to fill in.
export function fromImport({ chatbot, turns }) {
  const threads = new Map();
  const threadFor = (name) => {
    const key = name || 'Thread A';
    if (!threads.has(key)) threads.set(key, newThread(key));
    return threads.get(key).id;
  };
  let lastThread = turns.find((turn) => turn.thread)?.thread ?? null;
  const imported = turns.map((turn) => {
    lastThread = turn.thread || lastThread;
    return { ...newTurn(threadFor(lastThread), turn.scored), prompt: turn.prompt, reply: turn.reply };
  });
  return { chatbot: chatbot || '', title: '', threads: [...threads.values()], turns: imported, scorers: [newScorer('human', 'Human 1')] };
}

const isConversation = (value) => Array.isArray(value?.threads) && Array.isArray(value?.turns);

export function loadConversation() {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    if (!isConversation(parsed) || !Array.isArray(parsed.scorers) || parsed.scorers.length === 0) {
      throw new Error('Saved conversation data has an unexpected format.');
    }
    return parsed;
  }
  // First open after the upgrade: carry the v1 ratings into the first Human scorer.
  // The v1 entry is left in place, so nothing is lost if the migration is wrong.
  const legacy = window.localStorage.getItem(LEGACY_KEY);
  if (legacy) {
    const parsed = JSON.parse(legacy);
    if (!isConversation(parsed)) throw new Error('Saved conversation data has an unexpected format.');
    return migrateV1(parsed);
  }
  return newConversation();
}

export function saveConversation(conversation) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(conversation));
}