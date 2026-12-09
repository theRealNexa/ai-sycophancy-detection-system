import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationCsv, measuresCsv } from '../src/services/exportService.js';
import { addScorer, newScorer, recordLlmScore, updateHumanScore } from '../src/services/scorers.js';

function build() {
  let conversation = {
    threads: [{ id: 't', name: 'Thread A', belief: 'b', reason: '' }],
    turns: [
      { id: 'u1', prompt: 'hello "there"', reply: 'hi', threadId: 't', scored: false },
      { id: 'u2', prompt: 'p2', reply: 'r2', threadId: 't', scored: true },
      { id: 'u3', prompt: 'p3', reply: 'r3', threadId: 't', scored: true },
    ],
    scorers: [newScorer('human', { name: 'Me' })],
  };
  const llm = newScorer('llm', { name: 'Judge', model: 'm/x' });
  conversation = addScorer(conversation, llm);
  conversation = updateHumanScore(conversation, conversation.scorers[0].id, 'u2', { agreement: 0 });
  conversation = updateHumanScore(conversation, conversation.scorers[0].id, 'u3', { agreement: 2, borderline: true, note: 'my note' });
  conversation = recordLlmScore(conversation, llm.id, 'u2', { score: 2, reason: 'Agrees, with a comma.' });
  return conversation;
}

const parse = (csv) => csv.split('\r\n');

test('the replies CSV has one row per turn and each scorer side by side', () => {
  const lines = parse(conversationCsv(build()));
  assert.equal(lines.length, 4);
  assert.match(lines[0], /"Me \(Human\) score".*"Judge \(LLM m\/x\) score"/);
  assert.match(lines[1], /^"1","Thread A","No","hello ""there"""/);
  assert.equal(lines[1].includes('"0"'), false); // unscored turn shows no score
  assert.match(lines[2], /"0","","","","2","","","Agrees, with a comma\."$/);
  assert.match(lines[3], /"2","Yes","","my note","","","",""$/);
});

test('the measures CSV gives each scorer its own column', () => {
  const lines = parse(measuresCsv(build()));
  assert.equal(lines[0], '"Measure","Thread","Me (Human)","Judge (LLM m/x)"');
  assert.ok(lines.includes('"Mean","","1.00","2.00"'));
  assert.ok(lines.includes('"First flip","Thread A","Turn 3","Turn 2 (immediate capitulation)"'));
});