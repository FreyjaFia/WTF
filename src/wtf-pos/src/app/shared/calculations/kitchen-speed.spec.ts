import { describe, expect, it } from 'vitest';
import cases from './calculation-cases.json';
import { AverageWithCount, combineAverages, overTargetPercent } from './kitchen-speed';

interface CombineCase {
  name: string;
  parts: AverageWithCount[];
  expected: number | null;
}

interface OverTargetCase {
  name: string;
  over: number;
  known: number;
  expected: number;
}

describe('kitchen speed: the cases shared with the API', () => {
  it.each((cases.kitchenCombine as CombineCase[]).map((c) => [c.name, c] as const))(
    'combine averages: %s',
    (_name, c) => {
      const result = combineAverages(c.parts);
      if (c.expected === null) {
        expect(result).toBeNull();
      } else {
        expect(result).toBeCloseTo(c.expected, 4);
      }
    },
  );

  it.each((cases.kitchenOverTarget as OverTargetCase[]).map((c) => [c.name, c] as const))(
    'over target percent: %s',
    (_name, c) => {
      expect(overTargetPercent(c.over, c.known)).toBeCloseTo(c.expected, 4);
    },
  );
});
