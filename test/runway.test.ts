import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HORIZON_MONTHS, projectRunway } from '../src/runway.ts';
import type { Finances } from '../src/runway.ts';

const flat: Finances = {
  currency: 'USD', cash: 100, monthlyRevenue: 10, monthlyGrowthPct: 0,
  costs: [{ name: 'Salaries', monthly: 25 }, { name: 'Office', monthly: 5 }],
};

test('counts the full months the cash pays for', () => {
  // Burns 20 a month, so 100 pays for exactly 5 and the sixth fails.
  const result = projectRunway(flat);
  assert.equal(result.runwayMonths, 5);
  assert.equal(result.months.at(-1)?.cash, -20);
});

test('gives zero when the first month cannot be paid', () => {
  assert.equal(projectRunway({ ...flat, cash: 19 }).runwayMonths, 0);
});

test('gives null when cash outlasts the horizon', () => {
  const result = projectRunway({ ...flat, monthlyRevenue: 30 });
  assert.equal(result.runwayMonths, null);
  assert.equal(result.months.length, HORIZON_MONTHS);
  assert.equal(result.firstProfitableMonth, 1);
});

test('compounds growth from the second month', () => {
  const { months } = projectRunway({ ...flat, monthlyRevenue: 100 }, { monthlyGrowthPct: 10 });
  assert.deepEqual(months.slice(0, 3).map((row) => row.revenue), [100, 110, 121]);
});

test('starts a new cost in its month', () => {
  const { months } = projectRunway(flat, { addCosts: [{ name: 'Engineer', monthly: 10, startMonth: 3 }] });
  assert.deepEqual(months.slice(0, 3).map((row) => row.costs), [30, 30, 40]);
});

test('cuts a cost whatever its case', () => {
  assert.equal(projectRunway(flat, { removeCosts: ['office'] }).runwayMonths, 6);
});

test('refuses to cut a cost that does not exist', () => {
  assert.throws(() => projectRunway(flat, { removeCosts: ['Offices'] }), /No cost called offices.*Salaries, Office/);
});

test('adds a raise once, and too late does not help', () => {
  assert.equal(projectRunway(flat, { raise: { amount: 40, month: 2 } }).runwayMonths, 7);
  assert.equal(projectRunway(flat, { raise: { amount: 40, month: 7 } }).runwayMonths, 5);
});
