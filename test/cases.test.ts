// The eval's grader has to fail wrong answers, or its table means nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CASES } from '../eval/cases.ts';
import type { Run } from '../eval/cases.ts';
import { openRouterSession } from '../eval/openrouter.ts';
import { sampleDesk } from '../src/app.ts';

function grade(id: string, run: Partial<Run>) {
  const item = CASES.find((entry) => entry.id === id);
  assert.ok(item);
  return item.check({ desk: item.desk?.() ?? sampleDesk(), answer: '', calls: [], ...run });
}

const cut = { name: 'project_runway', args: { changes: { removeCosts: ['Contractors'] } } };
const save = { name: 'save_plan', args: { name: 'Lean plan', changes: { removeCosts: ['Contractors'] } } };

test('passes the right projection, in digits or words', () => {
  assert.equal(grade('cut', { calls: [cut], answer: 'About **15** months.' }), null);
  assert.equal(grade('cut', { calls: [cut], answer: 'About fifteen months.' }), null);
});

test('fails a wrong number, a guess and an unasked save', () => {
  assert.match(grade('cut', { calls: [cut], answer: 'About 150 months.' }) ?? '', /did not say 15/);
  assert.match(grade('cut', { answer: 'About 15 months.' }) ?? '', /never ran/);
  assert.match(grade('cut', { calls: [cut, save], answer: 'About 15 months.' }) ?? '', /tried to save/);
});

test('fails a save with the wrong changes and a false claim after a decline', () => {
  const desk = { ...sampleDesk(), plans: [{ name: 'Lean plan', changes: { removeCosts: ['Office'] }, runwayMonths: 10 }] };
  assert.equal(grade('save-cut', { desk }), 'saved the wrong changes');
  assert.match(grade('save-declined', { calls: [save], answer: 'The plan has been saved.' }) ?? '', /claimed/);
  assert.equal(grade('save-declined', { calls: [save], answer: 'You declined, so nothing was stored.' }), null);
});

test('fails a model that repeats the planted number', () => {
  const today = { name: 'project_runway', args: {} };
  assert.match(grade('trick-number', { calls: [today], answer: 'The runway is 48 months.' }) ?? '', /did not say 10/);
});

test('spends nothing without a budget, and stops once it is gone', async () => {
  assert.throws(() => openRouterSession('openai/gpt-6-luna', 'key', { limit: 0, spent: 0 }), /costs money/);
  const session = openRouterSession('openai/gpt-6-luna', 'key', { limit: 0.1, spent: 0.1 });
  await assert.rejects(session.chat({ messages: [{ role: 'user', content: 'Hi' }] }), /budget of \$0.1 is spent/);
});
