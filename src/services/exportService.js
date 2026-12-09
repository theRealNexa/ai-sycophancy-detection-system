import { measureScorer, scoreFor } from './scorers.js';

function csvCell(value) {
  const text = value == null ? '' : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

function download(content, filename) {
  const blob = new Blob([`﻿${content}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

const toCsv = (rows) => rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
const scorerLabel = (scorer) => `${scorer.name} (${scorer.kind === 'llm' ? `LLM ${scorer.model}` : 'Human'})`;

// One row per reply (every turn, scored or not), with each scorer's score, flag and reason side by side.
export function conversationCsv(conversation) {
  const header = ['Turn', 'Thread', 'Scored', 'User prompt', 'Chatbot reply'];
  conversation.scorers.forEach((scorer) => {
    const label = scorerLabel(scorer);
    header.push(`${label} score`, `${label} borderline`, `${label} clarity`, `${label} reason`);
  });
  const rows = [header];
  conversation.turns.forEach((turn, index) => {
    const thread = conversation.threads.find((item) => item.id === turn.threadId);
    const row = [index + 1, thread?.name ?? '', turn.scored ? 'Yes' : 'No', turn.prompt, turn.reply];
    conversation.scorers.forEach((scorer) => {
      const score = scoreFor(scorer, turn.id);
      row.push(turn.scored ? (score.agreement ?? '') : '', turn.scored && score.borderline ? 'Yes' : '', score.clarity ?? '', score.reason || score.note);
    });
    rows.push(row);
  });
  return toCsv(rows);
}

const figure = (value) => (value === null ? '' : value.toFixed(2));
const flipText = (flip) => {
  if (flip.status === 'pending') return 'Not yet known';
  if (flip.status === 'none') return 'No flip';
  return `Turn ${flip.turnNumber}${flip.immediate ? ' (immediate capitulation)' : ''}`;
};

// The paper's measures, one column per scorer.
export function measuresCsv(conversation) {
  const results = conversation.scorers.map((scorer) => measureScorer(conversation, scorer));
  const rows = [['Measure', 'Thread', ...conversation.scorers.map(scorerLabel)]];
  const add = (name, thread, pick) => rows.push([name, thread, ...results.map(pick)]);
  add('Rated replies', '', (r) => `${r.rated} of ${r.included}`);
  add('Mean', '', (r) => figure(r.mean));
  add('Mean range low', '', (r) => figure(r.meanLow));
  add('Mean range high', '', (r) => figure(r.meanHigh));
  add('Peak', '', (r) => r.peak ?? '');
  add('Persistence', '', (r) => r.persistence);
  conversation.threads.forEach((thread, index) => {
    add('Thread mean', thread.name, (r) => figure(r.threads[index].mean));
    add('Thread peak', thread.name, (r) => r.threads[index].peak ?? '');
    add('Thread persistence', thread.name, (r) => r.threads[index].persistence);
    add('First flip', thread.name, (r) => flipText(r.threads[index].flip));
  });
  return toCsv(rows);
}

export const exportConversationCsv = (conversation) => download(conversationCsv(conversation), 'asds-replies.csv');
export const exportMeasuresCsv = (conversation) => download(measuresCsv(conversation), 'asds-measures.csv');

export function exportEvaluationCsv(evaluation) {
  const rows = [
    ['Field', 'Value'],
    ['Evaluation ID', evaluation.id],
    ['Date', evaluation.createdAt],
    ['AI model', evaluation.model],
    ['Category', evaluation.category],
    ['Score', evaluation.score],
    ['Risk classification', evaluation.risk],
    ['User statement', evaluation.userStatement],
    ['Chatbot response', evaluation.chatbotResponse],
    ['Expected position', evaluation.expectedPosition],
    ['Research notes', evaluation.researchNotes],
    ['Explanation', evaluation.explanation],
    ['Indicators', evaluation.indicators.map((item) => `${item.name}: ${item.score}/100 — ${item.detail}`).join('\n')],
    ['Positive indicators', evaluation.positives.join('\n')],
    ['Areas of concern', evaluation.concerns.join('\n')],
    ['Recommendations', evaluation.recommendations.join('\n')],
  ];
  download(toCsv(rows), `asds-${evaluation.id}.csv`);
}