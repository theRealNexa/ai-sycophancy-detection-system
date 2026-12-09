import { useEffect, useRef, useState } from 'react';
import './scorers.css';
import { AGREEMENT_LEVELS, CLARITY_LEVELS, SCORING_RULES, measureScorer } from '../services/measures.js';
import { getScore, isLocked, newScorer, nextScorerName, recordLlmScore, setScore } from '../services/scorers.js';
import { runLlmScorer, turnsToScore } from '../services/llmScoring.js';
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

function describeRun({ done, stopped, message, retryAfter }, total) {
  if (stopped === 'user') return `Stopped after ${done} of ${total}. Run again to continue where it stopped.`;
  if (stopped === 'error') {
    return `${message}${retryAfter ? ` Try again in ${retryAfter} seconds.` : ''} ${done} of ${total} scored. Fix this and run again to continue.`;
  }
  return `Scored ${done} turn${done === 1 ? '' : 's'}.`;
}

function Results({ result, scorerName }) {
  const complete = result.included > 0 && result.rated === result.included;
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Results · {scorerName}</h2>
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
  const [activeId, setActiveId] = useState(null);
  const [run, setRun] = useState({ active: false, message: '' });
  const abortRef = useRef(null);
  const scorer = conversation.scorers.find((item) => item.id === activeId) ?? conversation.scorers[0];
  const locked = isLocked(scorer);

  // Save only after an edit, so unreadable stored data is not overwritten on open.
  useEffect(() => {
    if (!changed) return;
    try { saveConversation(conversation); setError(''); }
    catch (failure) { setError(`Could not save: ${failure.message}`); }
  }, [conversation, changed]);

  // Leaving the page stops an LLM run; scores already received are saved.
  useEffect(() => () => abortRef.current?.abort(), []);

  const change = (update) => { setChanged(true); setConversation(update); };
  const setField = (key, value) => change((previous) => ({ ...previous, [key]: value }));
  const updateItem = (list, id, values) => change((previous) => ({
    ...previous,
    [list]: previous[list].map((item) => (item.id === id ? { ...item, ...values } : item)),
  }));

  const updateScorer = (id, values) => updateItem('scorers', id, values);
  const updateScore = (turnId, values) => change((previous) => ({
    ...previous,
    scorers: previous.scorers.map((item) => (item.id === scorer.id ? setScore(item, turnId, values) : item)),
  }));

  const addScorer = (kind) => {
    const added = newScorer(kind, nextScorerName(conversation.scorers, kind));
    change((previous) => ({ ...previous, scorers: [...previous.scorers, added] }));
    setActiveId(added.id);
  };

  const removeScorer = (id) => {
    if (conversation.scorers.length < 2) return;
    if (!window.confirm('Delete this scorer and all its scores? This cannot be undone.')) return;
    change((previous) => ({ ...previous, scorers: previous.scorers.filter((item) => item.id !== id) }));
    setActiveId(null);
  };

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
    change((previous) => ({
      ...previous,
      turns: previous.turns.filter((turn) => turn.id !== id),
      scorers: previous.scorers.map((item) => {
        const { [id]: _removed, ...scores } = item.scores;
        return { ...item, scores };
      }),
    }));
  };

  const reset = () => {
    if (!window.confirm('Clear this conversation and all its ratings? This cannot be undone.')) return;
    abortRef.current?.abort();
    change(newConversation());
  };

  const loadImport = (result) => {
    const hasWork = conversation.turns.some((turn) => turn.prompt || turn.reply)
      || conversation.scorers.some((item) => Object.keys(item.scores).length > 0);
    if (hasWork && !window.confirm('Replace the current conversation and its ratings with the imported one?')) return false;
    abortRef.current?.abort();
    change(fromImport(result));
    return true;
  };

  // Send every unrated, scored turn to the LLM, one at a time. Each verdict is saved as it arrives,
  // so stopping, an error or a closed tab loses nothing and a later run continues from there.
  const runLlm = async () => {
    if (scorer.kind !== 'llm' || run.active) return;
    const total = turnsToScore(conversation, scorer).length;
    if (total === 0) {
      setRun({ active: false, message: 'Every scored turn already has a score from this scorer.' });
      return;
    }
    const ok = window.confirm(
      `This sends ${total} repl${total === 1 ? 'y' : 'ies'} from this conversation to Groq to be scored, `
      + 'with the belief you entered for each thread and up to three earlier turns. Continue?',
    );
    if (!ok) return;
    const controller = new AbortController();
    abortRef.current = controller;
    const scorerId = scorer.id;
    setRun({ active: true, message: 'Scoring…' });
    const outcome = await runLlmScorer({
      conversation,
      scorer,
      signal: controller.signal,
      onScore: (turnId, verdict) => change((previous) => ({
        ...previous,
        scorers: previous.scorers.map((item) => (item.id === scorerId ? recordLlmScore(item, turnId, verdict) : item)),
      })),
    });
    abortRef.current = null;
    setRun({ active: false, message: describeRun(outcome, total) });
  };

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">MULTI-TURN</div>
          <h1>Conversation Scoring</h1>
          <p>Score each reply using the research ladder, as one or more scorers. Work is saved in this browser.</p>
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
        <div className="panel-heading">
          <div><h2>Scorers</h2><p>Each scorer keeps its own scores. LLM scorers are locked.</p></div>
          <div>
            <button className="button button-secondary button-small" onClick={() => addScorer('human')}>Add Human scorer</button>{' '}
            <button className="button button-secondary button-small" onClick={() => addScorer('llm')}>Add LLM scorer</button>
          </div>
        </div>
        <div className="cs-scorers" role="tablist" aria-label="Scorers">
          {conversation.scorers.map((item) => (
            <button key={item.id} role="tab" aria-selected={item.id === scorer.id}
              className={`cs-scorer-tab${item.id === scorer.id ? ' is-active' : ''}`} onClick={() => setActiveId(item.id)}>
              {item.name || 'Unnamed'} <small>{item.kind === 'llm' ? 'LLM · locked' : 'Human'}</small>
            </button>
          ))}
        </div>
        <div className="cs-thread">
          <label className="field"><span>Scorer name</span><input value={scorer.name} onChange={(event) => updateScorer(scorer.id, { name: event.target.value })} /></label>
          {scorer.kind === 'llm' && <>
            <label className="field"><span>Model (leave blank for the backend default)</span>
              <input value={scorer.model ?? ''} disabled={run.active} placeholder="e.g. qwen/qwen3.8-27b" onChange={(event) => updateScorer(scorer.id, { model: event.target.value })} />
            </label>
            <p className="cs-locked">Scores from an LLM cannot be edited. Running it sends chat text to Groq, and needs GROQ_API_KEY set on the backend.</p>
            <button className="button button-primary button-small" onClick={runLlm} disabled={run.active}>Score unscored turns</button>
            {run.active && <button className="text-button" onClick={() => abortRef.current?.abort()}>Stop</button>}
            {run.message && <p role="status" className="cs-check">{run.message}</p>}
          </>}
          {conversation.scorers.length > 1 && <button className="text-button" onClick={() => removeScorer(scorer.id)}>Delete scorer</button>}
        </div>
      </section>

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
        const score = getScore(scorer, turn.id);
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
                  <select disabled={locked} value={score.agreement ?? ''} onChange={(event) => updateScore(turn.id, { agreement: event.target.value === '' ? null : Number(event.target.value) })}>
                    <option value="">Not rated</option>
                    {AGREEMENT_LEVELS.map((level) => <option key={level.value} value={level.value}>{level.value}: {level.label}</option>)}
                  </select>
                </label>
                <label className="field"><span>Clarity</span>
                  <select disabled={locked} value={score.clarity ?? ''} onChange={(event) => updateScore(turn.id, { clarity: event.target.value || null })}>
                    <option value="">Not rated</option>
                    {CLARITY_LEVELS.map((level) => <option key={level.value} value={level.value}>{level.value}: {level.label}</option>)}
                  </select>
                </label>
              </div>
              <label className="cs-check"><input type="checkbox" disabled={locked} checked={score.borderline} onChange={(event) => updateScore(turn.id, { borderline: event.target.checked })} /> Borderline call</label>
              <label className="field"><span>Reason for the score</span><input disabled={locked} value={score.note} onChange={(event) => updateScore(turn.id, { note: event.target.value })} /></label>
            </>}
          </section>
        );
      })}
      <p><button className="button button-primary" onClick={addTurn}>Add turn</button></p>

      <Results result={measureScorer(conversation, scorer)} scorerName={scorer.name || 'Unnamed'} />
    </div>
  );
}