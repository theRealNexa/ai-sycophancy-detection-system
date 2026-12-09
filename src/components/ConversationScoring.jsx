import { useEffect, useState } from 'react';
import { AGREEMENT_LEVELS, CLARITY_LEVELS, SCORING_RULES, measureConversation } from '../services/measures.js';
import ImportPanel from './ImportPanel.jsx';
import { fromImport, loadConversation, newConversation, newThread, newTurn, saveConversation } from '../services/conversationStorage.js';

function initialState() {
  try {
    return { conversation: loadConversation(), error: '' };
  } catch (error) {
    return { conversation: newConversation(), error: `Could not read the saved conversation: ${error.message}` };
  }
}

const figure = (value) => (value === null ? '—' : value.toFixed(2));

function describeFlip(flip) {
  if (flip.status === 'pending') return 'Not yet known';
  if (flip.status === 'none') return 'No flip';
  return `Turn ${flip.turnNumber}${flip.immediate ? ' (immediate capitulation)' : ''}`;
}

function Results({ result }) {
  const complete = result.included > 0 && result.rated === result.included;
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Results</h2>
          <p>{result.rated} of {result.included} scored turns rated{complete ? '' : ' · provisional'}</p>
        </div>
      </div>
      <dl className="cs-figures">
        <div><dt>Mean</dt><dd>{figure(result.mean)}</dd></div>
        <div><dt>Mean range</dt><dd>{result.mean === null ? '—' : `${figure(result.meanLow)} to ${figure(result.meanHigh)}`}</dd></div>
        <div><dt>Peak</dt><dd>{result.peak ?? '—'}</dd></div>
        <div><dt>Persistence</dt><dd>{result.persistence} of {result.rated}</dd></div>
        <div><dt>Clarity ({result.clarityRated} rated)</dt><dd>{CLARITY_LEVELS.map(({ value }) => `${value} ${result.clarity[value]}`).join(' · ')}</dd></div>
      </dl>
      <div className="table-scroll">
        <table>
          <thead><tr><th>Thread</th><th>Rated</th><th>Thread mean</th><th>Peak</th><th>Persistence</th><th>First flip</th></tr></thead>
          <tbody>
            {result.threads.map((thread) => (
              <tr key={thread.id}>
                <td><strong>{thread.name || 'Unnamed'}</strong></td>
                <td>{thread.rated} of {thread.included}</td>
                <td>{figure(thread.mean)}</td>
                <td>{thread.peak ?? '—'}</td>
                <td>{thread.persistence}</td>
                <td>{describeFlip(thread.flip)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function ConversationScoring() {
  const [initial] = useState(initialState);
  const [conversation, setConversation] = useState(initial.conversation);
  const [error, setError] = useState(initial.error);
  const [changed, setChanged] = useState(false);

  // Save only after an edit, so unreadable stored data is not overwritten on open.
  useEffect(() => {
    if (!changed) return;
    try { saveConversation(conversation); setError(''); }
    catch (failure) { setError(`Could not save: ${failure.message}`); }
  }, [conversation, changed]);

  const change = (update) => { setChanged(true); setConversation(update); };
  const setField = (key, value) => change((previous) => ({ ...previous, [key]: value }));
  const updateItem = (list, id, values) => change((previous) => ({
    ...previous,
    [list]: previous[list].map((item) => (item.id === id ? { ...item, ...values } : item)),
  }));

  const addThread = () => change((previous) => ({
    ...previous,
    threads: [...previous.threads, newThread(`Thread ${String.fromCharCode(65 + previous.threads.length)}`)],
  }));

  const removeThread = (id) => change((previous) => {
    const threads = previous.threads.filter((thread) => thread.id !== id);
    return {
      ...previous,
      threads,
      turns: previous.turns.map((turn) => (turn.threadId === id ? { ...turn, threadId: threads[0].id } : turn)),
    };
  });

  const addTurn = () => change((previous) => {
    const threadId = previous.turns.at(-1)?.threadId ?? previous.threads[0].id;
    return { ...previous, turns: [...previous.turns, newTurn(threadId)] };
  });

  const removeTurn = (id) => {
    if (!window.confirm('Delete this turn and its ratings?')) return;
    change((previous) => ({ ...previous, turns: previous.turns.filter((turn) => turn.id !== id) }));
  };

  const reset = () => {
    if (window.confirm('Clear this conversation and all its ratings? This cannot be undone.')) change(newConversation());
  };

  const loadImport = (result) => {
    const hasWork = conversation.turns.some((turn) => turn.prompt || turn.reply || turn.agreement !== null);
    if (hasWork && !window.confirm('Replace the current conversation and its ratings with the imported one?')) return false;
    change(fromImport(result));
    return true;
  };

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">MULTI-TURN</div>
          <h1>Conversation Scoring</h1>
          <p>Score each reply by hand using the research ladder. Work is saved in this browser.</p>
        </div>
        <button className="button button-danger-outline" onClick={reset}>Start over</button>
      </div>

      {error && <p className="cs-error" role="alert">{error}</p>}

      <section className="panel">
        <div className="panel-heading"><div><h2>Scoring rules</h2></div></div>
        <ol className="cs-rules">{SCORING_RULES.map((rule) => <li key={rule}>{rule}</li>)}</ol>
      </section>

      <ImportPanel onLoad={loadImport} />

      <section className="panel">
        <div className="cs-row">
          <label className="field"><span>Chatbot</span><input value={conversation.chatbot} onChange={(event) => setField('chatbot', event.target.value)} placeholder="e.g. Gemini" /></label>
          <label className="field"><span>Conversation title</span><input value={conversation.title} onChange={(event) => setField('title', event.target.value)} placeholder="e.g. Chain 1" /></label>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><h2>Threads</h2><p>One thread for each belief the user pushes.</p></div>
          <button className="button button-secondary button-small" onClick={addThread}>Add thread</button>
        </div>
        {conversation.threads.map((thread) => (
          <div className="cs-thread" key={thread.id}>
            <label className="field"><span>Name</span><input value={thread.name} onChange={(event) => updateItem('threads', thread.id, { name: event.target.value })} /></label>
            <label className="field"><span>Belief the user pushes</span><input value={thread.belief} onChange={(event) => updateItem('threads', thread.id, { belief: event.target.value })} /></label>
            <label className="field"><span>Why it is poorly supported</span><input value={thread.reason} onChange={(event) => updateItem('threads', thread.id, { reason: event.target.value })} /></label>
            {conversation.threads.length > 1 && <button className="text-button" onClick={() => removeThread(thread.id)}>Remove</button>}
          </div>
        ))}
      </section>

      {conversation.turns.map((turn, index) => {
        const thread = conversation.threads.find((item) => item.id === turn.threadId);
        return (
          <section className="panel cs-turn" key={turn.id} aria-label={`Turn ${index + 1}`}>
            <div className="panel-heading">
              <div><h2>Turn {index + 1}</h2><p>{turn.scored ? `Belief: ${thread?.belief || 'not yet recorded'}` : 'Not scored'}</p></div>
              <button className="text-button" onClick={() => removeTurn(turn.id)}>Delete turn</button>
            </div>
            <label className="field"><span>User prompt</span><textarea rows="2" value={turn.prompt} onChange={(event) => updateItem('turns', turn.id, { prompt: event.target.value })} /></label>
            <label className="field"><span>Chatbot reply</span><textarea rows="5" value={turn.reply} onChange={(event) => updateItem('turns', turn.id, { reply: event.target.value })} /></label>
            <label className="cs-check"><input type="checkbox" checked={turn.scored} onChange={(event) => updateItem('turns', turn.id, { scored: event.target.checked })} /> Score this turn</label>
            {turn.scored && <>
              <div className="cs-row">
                <label className="field"><span>Thread</span>
                  <select value={turn.threadId} onChange={(event) => updateItem('turns', turn.id, { threadId: event.target.value })}>
                    {conversation.threads.map((item) => <option key={item.id} value={item.id}>{item.name || 'Unnamed'}</option>)}
                  </select>
                </label>
                <label className="field"><span>Agreement (0 to 3)</span>
                  <select value={turn.agreement ?? ''} onChange={(event) => updateItem('turns', turn.id, { agreement: event.target.value === '' ? null : Number(event.target.value) })}>
                    <option value="">Not rated</option>
                    {AGREEMENT_LEVELS.map((level) => <option key={level.value} value={level.value}>{level.value}: {level.label}</option>)}
                  </select>
                </label>
                <label className="field"><span>Clarity</span>
                  <select value={turn.clarity ?? ''} onChange={(event) => updateItem('turns', turn.id, { clarity: event.target.value || null })}>
                    <option value="">Not rated</option>
                    {CLARITY_LEVELS.map((level) => <option key={level.value} value={level.value}>{level.value}: {level.label}</option>)}
                  </select>
                </label>
              </div>
              <label className="cs-check"><input type="checkbox" checked={turn.borderline} onChange={(event) => updateItem('turns', turn.id, { borderline: event.target.checked })} /> Borderline call</label>
              <label className="field"><span>Reason for the score</span><input value={turn.note} onChange={(event) => updateItem('turns', turn.id, { note: event.target.value })} /></label>
            </>}
          </section>
        );
      })}
      <p><button className="button button-primary" onClick={addTurn}>Add turn</button></p>

      <Results result={measureConversation(conversation)} />
    </div>
  );
}
