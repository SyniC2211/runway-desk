// The money maths. No I/O and no model in here, so every number the chat quotes can be tested.

export interface Cost {
  name: string;
  monthly: number;
}

export interface Finances {
  currency: string;
  cash: number;
  monthlyRevenue: number;
  monthlyGrowthPct: number;
  costs: Cost[];
}

export interface Changes {
  addCosts?: (Cost & { startMonth?: number })[];
  removeCosts?: string[];
  monthlyGrowthPct?: number;
  raise?: { amount: number; month: number };
}

export interface MonthRow {
  month: number;
  revenue: number;
  costs: number;
  cash: number;
}

export interface Projection {
  // Full months the company can pay for. Null when cash never runs out inside the horizon.
  runwayMonths: number | null;
  horizonMonths: number;
  firstProfitableMonth: number | null;
  lowestCash: { month: number; cash: number };
  months: MonthRow[];
}

export const HORIZON_MONTHS = 60;

export class UnknownCostError extends Error {}

const sum = (costs: Cost[]) => costs.reduce((total, cost) => total + cost.monthly, 0);

export function projectRunway(finances: Finances, changes: Changes = {}): Projection {
  const removed = new Set((changes.removeCosts ?? []).map((name) => name.trim().toLowerCase()));
  const known = new Set(finances.costs.map((cost) => cost.name.toLowerCase()));
  const unknown = [...removed].filter((name) => !known.has(name));
  if (unknown.length > 0) {
    // Ignoring a misspelt cost would return a confident, wrong runway.
    const names = finances.costs.map((cost) => cost.name).join(', ');
    throw new UnknownCostError(`No cost called ${unknown.join(', ')}. The costs are: ${names}.`);
  }

  const baseCosts = sum(finances.costs.filter((cost) => !removed.has(cost.name.toLowerCase())));
  const growth = 1 + (changes.monthlyGrowthPct ?? finances.monthlyGrowthPct) / 100;
  const months: MonthRow[] = [];
  let cash = finances.cash;
  let revenue = finances.monthlyRevenue;
  let runwayMonths: number | null = null;

  for (let month = 1; month <= HORIZON_MONTHS; month += 1) {
    const added = sum((changes.addCosts ?? []).filter((cost) => month >= (cost.startMonth ?? 1)));
    const costs = baseCosts + added;
    const raised = changes.raise?.month === month ? changes.raise.amount : 0;
    cash += revenue + raised - costs;
    months.push({ month, revenue: Math.round(revenue), costs: Math.round(costs), cash: Math.round(cash) });
    if (cash < 0) {
      runwayMonths = month - 1;
      break;
    }
    revenue *= growth;
  }

  const lowest = months.reduce((low, row) => (row.cash < low.cash ? row : low));
  return {
    runwayMonths,
    horizonMonths: HORIZON_MONTHS,
    firstProfitableMonth: months.find((row) => row.revenue >= row.costs)?.month ?? null,
    lowestCash: { month: lowest.month, cash: lowest.cash },
    months,
  };
}
