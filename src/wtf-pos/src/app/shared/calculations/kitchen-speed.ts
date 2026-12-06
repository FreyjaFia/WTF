/**
 * Kitchen speed averages. Counterparts of `KitchenSpeedRules.CombineAverages` and `KitchenSpeedRules.OverTargetPercent`
 * in the API's `WTF.Calculations` project; both run the same cases in `calculation-cases.json`.
 */

export interface AverageWithCount {
  average: number | null | undefined;
  count: number;
}

/** Rows averaged together weigh each by its known count, never the average of averages; null when nothing is known. */
export function combineAverages(parts: readonly AverageWithCount[]): number | null {
  let total = 0;
  let count = 0;
  for (const part of parts) {
    if (part.average != null && part.count > 0) {
      total += part.average * part.count;
      count += part.count;
    }
  }

  return count === 0 ? null : total / count;
}

/** The share of orders slower than the target, 0 to 100 rounded to two decimals; 0 when no order has a known time. */
export function overTargetPercent(over: number, known: number): number {
  return known > 0 ? Math.round((over * 10000) / known) / 100 : 0;
}
