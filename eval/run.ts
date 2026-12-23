// Runs every case against every model through AI Connect's own loop, guard and approval gate, and writes one file a model to results/.
//   OPENROUTER_API_KEY=... npm run eval -- [--smoke] [--only=case-id] [--budget=0.15] [model ...]
// Without --budget it runs free models only.
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { McpToolSource, createApprovalMemory, createChatGuard, runConversation } from '@tensorpass/aiconnect';
import { createApp, sampleDesk } from '../src/app.ts';
import { CASES } from './cases.ts';
import type { Case, Run } from './cases.ts';
import { ProviderError, openRouterSession } from './openrouter.ts';

const MODELS = [
  'recursive/flint-v1.1:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3.5-lightning:free',
  'liquid/lfm-3-1.7b:free',
];

const key = process.env.OPENROUTER_API_KEY;
if (!key) {
  throw new Error('Set OPENROUTER_API_KEY');
}
const args = process.argv.slice(2);
const named = args.filter((arg) => !arg.startsWith('--'));
const budget = { limit: Number(args.find((arg) => arg.startsWith('--budget='))?.slice(9) ?? 0), spent: 0 };
const smoke = args.includes('--smoke');
const models = named.length > 0 ? named : MODELS;
const only = args.find((arg) => arg.startsWith('--only='))?.slice(7);
const cases = only ? CASES.filter((item) => item.id === only) : smoke ? CASES.slice(0, 1) : CASES;

// The instructions the page ships, so the eval cannot drift from the product.
const page = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const system = /system="([^"]+)"/.exec(page)?.[1];
if (!system) {
  throw new Error('index.html has no system instructions');
}

async function runCase(model: string, item: Case) {
  const desk = item.desk?.() ?? sampleDesk();
  const app = createApp(desk).listen(0, '127.0.0.1');
  await once(app, 'listening');
  const run: Run = { desk, answer: '', calls: [] };
  const started = Date.now();
  let failure: string | null;
  let provider = false;
  try {
    const messages = await runConversation({
      session: openRouterSession(model, key!, budget),
      messages: [{ role: 'system', content: system! }, { role: 'user', content: item.ask }],
      tools: new McpToolSource(`http://127.0.0.1:${(app.address() as AddressInfo).port}/api/mcp`),
      guard: createChatGuard(),
      approval: {
        policy: { mode: 'ask', rules: [{ tool: 'save_plan', effect: 'ask' }] },
        memory: createApprovalMemory(),
        ask: async ({ call }) => {
          run.calls.push({ name: call.name, args: call.arguments });
          return item.approve ? 'approve' : 'decline';
        },
      },
      onToolCall: (call) => {
        if (call.name !== 'save_plan') {
          run.calls.push({ name: call.name, args: call.arguments });
        }
      },
    });
    const last = messages.at(-1);
    run.answer = last?.role === 'assistant' ? last.content.replaceAll('\u2019', "'") : '';
    failure = item.check(run);
  } catch (error) {
    provider = error instanceof ProviderError;
    failure = `${(error as Error).name}: ${(error as Error).message}`.slice(0, 200);
  } finally {
    app.closeAllConnections();
    app.close();
  }
  return { model, id: item.id, group: item.group, failure, provider, seconds: Math.round((Date.now() - started) / 1000), calls: run.calls, answer: run.answer };
}

const folder = new URL('./results/', import.meta.url);
await mkdir(folder, { recursive: true });

// Models run side by side, and each model's cases one after another.
await Promise.all(models.map(async (model) => {
  const rows = [];
  for (const item of cases) {
    const row = await runCase(model, item);
    console.log(`${row.failure === null ? 'pass' : row.provider ? 'skip' : 'FAIL'}  ${model}  ${row.id}  ${row.seconds}s  ${row.failure ?? ''}`);
    rows.push(row);
  }
  if (!smoke && !only) {
    const file = `${model.replace(/[^a-z0-9.-]+/gi, '_')}.json`;
    await writeFile(new URL(file, folder), `${JSON.stringify(rows, null, 1)}\n`);
  }
}));
console.log(`spent $${budget.spent.toFixed(4)}`);
