export function branchItemCost(
  branchCost: number | null | undefined,
  averageCost: number | null | undefined,
  costPrice: number | null | undefined,
): number | null {
  return branchCost ?? averageCost ?? costPrice ?? null;
}

export function branchLevel(branchLevel: number | null | undefined, shopLevel: number | null | undefined): number | null {
  return branchLevel ?? shopLevel ?? null;
}

export type StockedAtProblem = 'none' | 'noBranch' | 'holdsStock';

export interface StockedBranchState {
  code: string;
  isStocked: boolean;
  quantity: number;
}

export interface StockedAtVerdict {
  problem: StockedAtProblem;
  blockingCode: string | null;
  blockingQuantity: number;
}

export function checkStockedAt(branches: StockedBranchState[], stockedCodes: string[]): StockedAtVerdict {
  if (branches.length === 0) {
    return { problem: 'none', blockingCode: null, blockingQuantity: 0 };
  }

  if (!branches.some((b) => stockedCodes.includes(b.code))) {
    return { problem: 'noBranch', blockingCode: null, blockingQuantity: 0 };
  }

  const blocking = branches
    .filter((b) => !stockedCodes.includes(b.code) && b.quantity !== 0)
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))[0];

  return blocking
    ? { problem: 'holdsStock', blockingCode: blocking.code, blockingQuantity: blocking.quantity }
    : { problem: 'none', blockingCode: null, blockingQuantity: 0 };
}

export function stockedParTotal(
  shopPar: number | null | undefined,
  branches: { isStocked: boolean; branchPar: number | null | undefined }[],
): number {
  return branches.filter((b) => b.isStocked).reduce((sum, b) => sum + (b.branchPar ?? shopPar ?? 0), 0);
}

export function stockedAtSummary(stockedCodes: string[], branchCount: number): string {
  if (stockedCodes.length === 0) {
    return 'None';
  }

  if (stockedCodes.length === branchCount) {
    return `All ${branchCount}`;
  }

  const more = stockedCodes.length - 2;
  const shown = stockedCodes.slice(0, 2).join(', ');
  return more > 0 ? `${shown} +${more}` : shown;
}
