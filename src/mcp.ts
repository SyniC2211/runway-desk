import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { HORIZON_MONTHS, projectRunway, UnknownCostError } from './runway.ts';
import type { Changes, Finances, Projection } from './runway.ts';

export interface SavedPlan {
  name: string;
  changes: Changes;
  runwayMonths: number | null;
}

export interface Desk {
  finances: Finances;
  plans: SavedPlan[];
}

const MAX_PLANS = 20;
const money = z.number().min(0).max(1e10);
const month = z.number().int().min(1).max(HORIZON_MONTHS);

const changesSchema = z.strictObject({
  addCosts: z.array(z.strictObject({
    name: z.string().trim().min(1).max(60),
    monthly: money.describe('Cost per month, in the currency of the finances'),
    startMonth: month.optional().describe('First month it is paid. 1 is next month, the default'),
  })).max(20).optional(),
  removeCosts: z.array(z.string().trim().min(1).max(60)).max(20).optional()
    .describe('Names of existing costs to cut, as get_finances lists them'),
  monthlyGrowthPct: z.number().min(-100).max(100).optional()
    .describe('Replaces the revenue growth. 5 means 5% a month'),
  raise: z.strictObject({ amount: money, month }).optional().describe('One investment, received in that month'),
});

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });
const failure = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });

// The model needs the shape of the curve, not all 60 rows.
function summary({ months, ...rest }: Projection) {
  return { ...rest, months: months.filter((row) => row.month <= 12 || row.month % 6 === 0 || row === months.at(-1)) };
}

// A misspelt cost is the model's to correct, so it reads the message. Anything else is a bug and is thrown.
function readable<T>(run: () => T) {
  try {
    return run();
  } catch (error) {
    if (error instanceof UnknownCostError) {
      return failure(error.message);
    }
    throw error;
  }
}

export function createMcpServer(desk: Desk): McpServer {
  const server = new McpServer({ name: 'runway-desk', version: '1.0.0' });

  server.registerTool('get_finances', {
    title: 'Read the finances',
    description: 'The company\'s cash, revenue, growth and monthly costs, and the plans saved so far.',
    inputSchema: z.strictObject({}),
    annotations: { readOnlyHint: true },
  }, async () => text(desk));

  server.registerTool('project_runway', {
    title: 'Project the runway',
    description: 'Works out how many months the cash lasts, with optional changes. Saves nothing. '
      + 'With no changes it projects the company as it is today. '
      + `runwayMonths is null when cash lasts past ${HORIZON_MONTHS} months.`,
    inputSchema: z.strictObject({ changes: changesSchema.optional() }),
    annotations: { readOnlyHint: true },
  }, async ({ changes }) => readable(() => text(summary(projectRunway(desk.finances, changes)))));

  server.registerTool('save_plan', {
    title: 'Save a plan',
    description: 'Saves a named set of changes to the board on the page. Use it only when the visitor asks to save.',
    inputSchema: z.strictObject({ name: z.string().trim().min(1).max(60), changes: changesSchema }),
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async ({ name, changes }) => readable(() => {
    if (desk.plans.length >= MAX_PLANS) {
      return failure(`The board is full at ${MAX_PLANS} plans.`);
    }
    if (desk.plans.some((plan) => plan.name.toLowerCase() === name.toLowerCase())) {
      return failure(`A plan called ${name} exists already. Pick another name.`);
    }
    // The runway is worked out here again, so the board never shows a number the model made up.
    const plan = { name, changes, runwayMonths: projectRunway(desk.finances, changes).runwayMonths };
    desk.plans.push(plan);
    return text({ saved: plan });
  }));

  return server;
}
