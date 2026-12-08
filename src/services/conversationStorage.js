const STORAGE_KEY = 'asds.conversation.v1';

const makeId = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const newThread = (name) => ({ id: makeId('thread'), name, belief: '', reason: '' });

export const newTurn = (threadId, scored = true) => ({
  id: makeId('turn'),
  prompt: '',
  reply: '',
  threadId,
  scored,
  agreement: null,
  clarity: null,
  borderline: false,
  note: '',
});

export function newConversation() {
  const thread = newThread('Thread A');
  // The opening turn is not scored by default: there is no belief to agree with yet.
  return { chatbot: '', title: '', threads: [thread], turns: [newTurn(thread.id, false)] };
}

export function loadConversation() {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return newConversation();
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed?.threads) || !Array.isArray(parsed?.turns)) {
    throw new Error('Saved conversation data has an unexpected format.');
  }
  return parsed;
}

export function saveConversation(conversation) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(conversation));
}
