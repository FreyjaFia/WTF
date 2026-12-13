import { describe, expect, it } from 'vitest';
import { branchItemCost, branchLevel, checkStockedAt, stockedAtSummary, stockedParTotal } from './branch-stock';
import cases from './calculation-cases.json';

interface BranchItemCostCase {
  name: string;
  branchCost: number | null;
  averageCost: number | null;
  costPrice: number | null;
  expected: number | null;
}

interface BranchLevelCase {
  name: string;
  branchLevel: number | null;
  shopLevel: number | null;
  expected: number | null;
}

describe('branch cost: the cases shared with the API', () => {
  it.each((cases.branchItemCost as BranchItemCostCase[]).map((c) => [c.name, c] as const))('%s', (_name, c) => {
    expect(branchItemCost(c.branchCost, c.averageCost, c.costPrice)).toBe(c.expected);
  });
});

describe('branch stock levels: the cases shared with the API', () => {
  it.each((cases.branchLevel as BranchLevelCase[]).map((c) => [c.name, c] as const))('%s', (_name, c) => {
    expect(branchLevel(c.branchLevel, c.shopLevel)).toBe(c.expected);
  });
});

interface StockedAtCheckCase {
  name: string;
  branches: { code: string; quantity: number }[];
  stockedCodes: string[];
  expected: string;
  blockingCode?: string;
  blockingQuantity?: number;
}

interface StockedParTotalCase {
  name: string;
  shopPar: number | null;
  branches: { isStocked: boolean; branchPar: number | null }[];
  expected: number;
}

interface StockedAtSummaryCase {
  name: string;
  codes: string[];
  branchCount: number;
  expected: string;
}

describe('stocked at: the cases shared with the API', () => {
  it.each((cases.stockedAtCheck as StockedAtCheckCase[]).map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const verdict = checkStockedAt(
      c.branches.map((b) => ({ code: b.code, isStocked: true, quantity: b.quantity })),
      c.stockedCodes,
    );

    expect(verdict.problem.toLowerCase()).toBe(c.expected.toLowerCase());
    expect(verdict.blockingCode).toBe(c.blockingCode ?? null);
    expect(verdict.blockingQuantity).toBe(c.blockingQuantity ?? 0);
  });

  it.each((cases.stockedParTotal as StockedParTotalCase[]).map((c) => [c.name, c] as const))('par total: %s', (_name, c) => {
    expect(stockedParTotal(c.shopPar, c.branches)).toBe(c.expected);
  });

  it.each((cases.stockedAtSummary as StockedAtSummaryCase[]).map((c) => [c.name, c] as const))('summary: %s', (_name, c) => {
    expect(stockedAtSummary(c.codes, c.branchCount)).toBe(c.expected);
  });
});
