// Mirrors WTF.Calculations/Onboarding/OnboardingRules.cs. The API is the authority for a shop's progress; this copy lets the
// screens and specs agree with it on the same sample cases.
export type OnboardingStepKey = 'shop-details' | 'menu' | 'staff' | 'first-order' | 'logo' | 'branches';

export type OnboardingStepState = 'todo' | 'done' | 'skipped';

export interface OnboardingFacts {
  readonly shopDetailsFilled: boolean;
  readonly activeProductCount: number;
  readonly staffCount: number;
  readonly completedOrderCount: number;
  readonly hasLogo: boolean;
  readonly planAllowsBranches: boolean;
  readonly branchCount: number;
  readonly skippedSteps: readonly string[];
}

export interface OnboardingStepProgress {
  readonly key: OnboardingStepKey;
  readonly required: boolean;
  readonly state: OnboardingStepState;
}

export interface OnboardingProgress {
  readonly steps: readonly OnboardingStepProgress[];
  readonly percent: number;
  readonly isComplete: boolean;
}

export const ONBOARDING_STUCK_AFTER_DAYS = 7;

const SKIPPABLE_STEPS: readonly OnboardingStepKey[] = ['menu', 'staff', 'logo', 'branches'];

const DAY_MS = 24 * 60 * 60 * 1000;

export function canSkipOnboardingStep(key: string): boolean {
  return (SKIPPABLE_STEPS as readonly string[]).includes(key);
}

export function evaluateOnboarding(facts: OnboardingFacts): OnboardingProgress {
  const steps: OnboardingStepProgress[] = [
    step('shop-details', true, facts.shopDetailsFilled, facts),
    step('menu', true, facts.activeProductCount >= 1, facts),
    step('staff', true, facts.staffCount >= 1, facts),
    step('first-order', true, facts.completedOrderCount >= 1, facts),
    step('logo', false, facts.hasLogo, facts),
  ];

  // A shop that cannot have a second branch is never shown the row.
  if (facts.planAllowsBranches) {
    steps.push(step('branches', false, facts.branchCount >= 2, facts));
  }

  const required = steps.filter((s) => s.required);
  const finished = required.filter((s) => s.state !== 'todo').length;
  const percent = required.length === 0 ? 100 : Math.round((finished * 100) / required.length);

  return { steps, percent, isComplete: finished === required.length };
}

export function onboardingPercent(steps: readonly { required: boolean; state: OnboardingStepState }[]): number {
  const required = steps.filter((s) => s.required);

  if (required.length === 0) {
    return 100;
  }

  return Math.round((required.filter((s) => s.state !== 'todo').length * 100) / required.length);
}

export function isOnboardingStuck(createdAt: string | Date, firstOrderAt: string | Date | null, now: Date): boolean {
  return firstOrderAt === null && (now.getTime() - toTime(createdAt)) / DAY_MS >= ONBOARDING_STUCK_AFTER_DAYS;
}

export function daysToFirstOrder(createdAt: string | Date, firstOrderAt: string | Date | null): number | null {
  if (firstOrderAt === null) {
    return null;
  }

  const days = Math.max(0, (toTime(firstOrderAt) - toTime(createdAt)) / DAY_MS);

  return Math.round(days * 10) / 10;
}

function step(key: OnboardingStepKey, required: boolean, done: boolean, facts: OnboardingFacts): OnboardingStepProgress {
  let state: OnboardingStepState = 'todo';

  if (done) {
    state = 'done';
  } else if (canSkipOnboardingStep(key) && facts.skippedSteps.includes(key)) {
    state = 'skipped';
  }

  return { key, required, state };
}

function toTime(value: string | Date): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

export interface OnboardingRowFilter {
  readonly query: string;
  readonly stuckOnly: boolean;
  readonly inviteStates: readonly string[];
  readonly statuses: readonly number[];
}

export interface OnboardingListRow {
  readonly name: string;
  readonly slug: string;
  readonly ownerUsername: string | null;
  readonly status: number;
  readonly stuck: boolean;
  readonly inviteState: string;
}

export function filterOnboardingRows<T extends OnboardingListRow>(rows: readonly T[], filter: OnboardingRowFilter): T[] {
  const needle = filter.query.trim().toLowerCase();

  return rows.filter((row) => {
    if (filter.stuckOnly && !row.stuck) {
      return false;
    }

    if (filter.inviteStates.length > 0 && !filter.inviteStates.includes(row.inviteState)) {
      return false;
    }

    if (filter.statuses.length > 0 && !filter.statuses.includes(row.status)) {
      return false;
    }

    return (
      !needle ||
      row.name.toLowerCase().includes(needle) ||
      row.slug.toLowerCase().includes(needle) ||
      (row.ownerUsername ?? '').toLowerCase().includes(needle)
    );
  });
}
