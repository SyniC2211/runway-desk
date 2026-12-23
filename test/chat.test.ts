// The whole path a question takes, except the model: AI Connect's conversation loop, its approval gate, HTTP and the
// MCP server are real. The model is a script, so each case is repeatable and needs no account.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, test } from 'node:test';
import { McpToolSource, createApprovalMemory, runConversation } from '@tensorpass/aiconnect';
import { createApp, sampleDesk } from '../src/app.ts';

type Conversation = Parameters<typeof runConversation>[0];
type Session = Conversation['session'];
type Approval = NonNullable<Conversation['approval']>;
type Answer = Awaited<ReturnType<Approval['ask']>>;

let desk = sampleDesk();
let app: ReturnType<typeof createApp>;
let endpoint = '';

beforeEach(async () => {
  desk = sampleDesk();
  app = createApp(desk).listen(0, '127.0.0.1');
  await once(app, 'listening');
  endpoint = `http://127.0.0.1:${(app.address() as AddressInfo).port}/api/mcp`;
});

afterEach(() => {
  app.closeAllConnections();
  app.close();
});

// Asks for one tool call, then answers in text.
function scriptedModel(name: string, args: Record<string, unknown>): Session {
  let step = 0;
  return {
    providerId: 'scripted',
    model: 'scripted',
    async chat() {
      step += 1;
      return step === 1
        ? {
          message: { role: 'assistant', content: '', toolCalls: [{ id: 'call-1', name, arguments: args }] },
          finishReason: 'toolCalls',
          model: 'scripted',
        }
        : { message: { role: 'assistant', content: 'Done.' }, finishReason: 'stop', model: 'scripted' };
    },
  };
}

async function converse(name: string, args: Record<string, unknown>, answer: Answer = 'decline') {
  const cards: string[] = [];
  const messages = await runConversation({
    session: scriptedModel(name, args),
    messages: [{ role: 'user', content: 'Go' }],
    tools: new McpToolSource(endpoint),
    approval: {
      policy: { mode: 'ask', rules: [{ tool: 'save_plan', effect: 'ask' }] },
      memory: createApprovalMemory(),
      ask: async (request) => {
        cards.push(request.call.name);
        return answer;
      },
    },
  });
  const result = messages.find((message) => message.role === 'tool');
  assert.ok(result, 'the model read a tool result');
  return { cards, result: String(result.content) };
}

const LEAN = { name: 'Lean plan', changes: { removeCosts: ['Contractors'] } };

test('a projection runs with no approval card and saves nothing', async () => {
  const { cards, result } = await converse('project_runway', { changes: LEAN.changes });
  assert.deepEqual(cards, []);
  assert.equal(typeof JSON.parse(result).lowestCash.cash, 'number');
  assert.deepEqual(desk.plans, []);
});

test('a declined save never reaches the board', async () => {
  const { cards } = await converse('save_plan', LEAN, 'decline');
  assert.deepEqual(cards, ['save_plan']);
  assert.deepEqual(desk.plans, []);
});

test('an approved save runs once, with a runway the server worked out', async () => {
  const { cards, result } = await converse('save_plan', LEAN, 'approve');
  assert.deepEqual(cards, ['save_plan']);
  assert.equal(desk.plans.length, 1);
  assert.deepEqual(JSON.parse(result).saved, desk.plans[0]);
});

test('the server rejects bad arguments even after approval', async () => {
  const bad = [
    { name: 'Negative', changes: { addCosts: [{ name: 'Refund', monthly: -5000 }] } },
    { name: 'Invented field', changes: {}, runwayMonths: 99 },
    { name: ' ', changes: {} },
    { name: 'Typo', changes: { removeCosts: ['Contractor'] } },
  ];
  for (const args of bad) {
    const { result } = await converse('save_plan', args, 'approve');
    assert.match(result, /error|No cost called/i);
  }
  assert.deepEqual(desk.plans, []);
});

test('a second plan with the same name is refused', async () => {
  await converse('save_plan', LEAN, 'approve');
  const { result } = await converse('save_plan', { ...LEAN, name: 'lean plan' }, 'approve');
  assert.match(result, /exists already/);
  assert.equal(desk.plans.length, 1);
});

test('another site cannot call the server', async () => {
  const response = await fetch(endpoint, { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' });
  assert.equal(response.status, 403);
});
