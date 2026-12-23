// A session AI Connect can talk through, backed by OpenRouter. Free models are capped at a price of zero. Paid models
// share one budget: once it is spent, no further request leaves.
import type { runConversation } from '@tensorpass/aiconnect';

type Session = Parameters<typeof runConversation>[0]['session'];
type Request = Parameters<Session['chat']>[0];
type Message = Request['messages'][number];

const URL_CHAT = 'https://openrouter.ai/api/v1/chat/completions';
const TIMEOUT_MS = 60_000;
// The free tier allows 20 requests a minute for the whole account, so every model shares one queue.
const SPACING_MS = 3_200;
const RETRY_WAITS_MS = [4_000, 12_000, 30_000];

// The provider failed, not the model: these cases are left out of the score and counted apart.
export class ProviderError extends Error {}

// Dollars. Requests already sent when the budget runs out still finish, so the total can pass it by a fraction of a cent.
export interface Budget {
  limit: number;
  spent: number;
}

interface WireAnswer {
  choices?: {
    finish_reason?: string;
    message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] };
  }[];
  usage?: { cost?: number };
  error?: { message?: string };
}

function plain(content: Message['content']): string {
  return typeof content === 'string'
    ? content
    : content.map((part) => ('text' in part ? String(part.text) : '')).join('\n');
}

function toWire(message: Message) {
  if (message.role === 'tool') {
    return { role: 'tool', tool_call_id: message.toolCallId, content: plain(message.content) };
  }
  if (message.role === 'assistant' && message.toolCalls?.length) {
    return {
      role: 'assistant',
      content: message.content,
      tool_calls: message.toolCalls.map(({ id, name, arguments: args }) => ({
        id, type: 'function', function: { name, arguments: JSON.stringify(args) },
      })),
    };
  }
  return { role: message.role, content: plain(message.content) };
}

// A model that writes broken JSON fails its case: AI Connect gives it a tool error for a value that is no object.
function parseArguments(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text || '{}') as Record<string, unknown>;
  } catch {
    return text as unknown as Record<string, unknown>;
  }
}

const isFree = (model: string) => model.endsWith(':free');

let nextStart = 0;
async function takeTurn() {
  const start = Math.max(Date.now(), nextStart);
  nextStart = start + SPACING_MS;
  await new Promise((resolve) => setTimeout(resolve, start - Date.now()));
}

async function post(key: string, body: { model: string; [field: string]: unknown }, budget: Budget): Promise<WireAnswer> {
  for (let attempt = 0; ; attempt += 1) {
    let problem: string;
    if (isFree(body.model)) {
      await takeTurn();
    } else if (budget.spent >= budget.limit) {
      throw new ProviderError(`the budget of $${budget.limit} is spent`);
    }
    try {
      const response = await fetch(URL_CHAT, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const answer = await response.json() as WireAnswer;
      if (response.ok && answer.choices?.[0]?.message) {
        return answer;
      }
      problem = `${response.status} ${answer.error?.message ?? 'no answer'}`;
      if (response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) {
        throw new ProviderError(problem);
      }
    } catch (error) {
      if (error instanceof ProviderError) {
        throw error;
      }
      problem = String(error);
    }
    const wait = RETRY_WAITS_MS[attempt];
    if (wait === undefined) {
      throw new ProviderError(problem);
    }
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

export function openRouterSession(model: string, key: string, budget: Budget): Session {
  if (!isFree(model) && budget.limit <= 0) {
    throw new Error(`${model} costs money. Give the run a budget with --budget`);
  }
  return {
    providerId: 'openrouter',
    model,
    async chat({ messages, tools, onText }) {
      const answer = await post(key, {
        model,
        temperature: 0,
        max_tokens: isFree(model) ? 4_000 : 1_500,
        messages: messages.map(toWire),
        tools: tools?.map(({ name, description, inputSchema }) => ({
          type: 'function', function: { name, description, parameters: inputSchema },
        })),
        ...(isFree(model) ? { provider: { max_price: { prompt: 0, completion: 0 } } } : {}),
        usage: { include: true },
      }, budget);
      budget.spent += answer.usage?.cost ?? 0;
      const { message, finish_reason: finish } = answer.choices![0]!;
      const content = message!.content ?? '';
      const toolCalls = message!.tool_calls?.map((call) => ({
        id: call.id, name: call.function.name, arguments: parseArguments(call.function.arguments),
      }));
      if (content) {
        onText?.(content);
      }
      return {
        message: { role: 'assistant', content, ...(toolCalls?.length ? { toolCalls } : {}) },
        finishReason: toolCalls?.length ? 'toolCalls' : finish === 'length' ? 'length' : 'stop',
        model,
      };
    },
  };
}
