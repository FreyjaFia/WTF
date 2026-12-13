import { describe, expect, it } from 'vitest';
import cases from './calculation-cases.json';
import {
  canSkipOnboardingStep,
  daysToFirstOrder,
  evaluateOnboarding,
  filterOnboardingRows,
  isOnboardingStuck,
  onboardingPercent,
} from './onboarding-rules';

describe('onboarding progress (shared cases)', () => {
  for (const c of cases.onboardingProgress) {
    it(c.name, () => {
      const result = evaluateOnboarding(c.facts);
      const states = Object.fromEntries(result.steps.map((s) => [s.key, s.state]));

      expect(result.percent).toBe(c.expectedPercent);
      expect(result.isComplete).toBe(c.expectedComplete);
      expect(states).toEqual(c.expectedStates);
      expect(onboardingPercent(result.steps)).toBe(c.expectedPercent);
    });
  }
});

describe('onboarding stuck (shared cases)', () => {
  for (const c of cases.onboardingStuck) {
    it(c.name, () => {
      expect(isOnboardingStuck(c.createdAt, c.firstOrderAt, new Date(c.now))).toBe(c.expected);
    });
  }
});

describe('onboarding rules', () => {
  it('only lets the optional and staff steps be skipped', () => {
    expect(['menu', 'staff', 'logo', 'branches'].every(canSkipOnboardingStep)).toBe(true);
    expect(canSkipOnboardingStep('shop-details')).toBe(false);
    expect(canSkipOnboardingStep('first-order')).toBe(false);
  });

  it('counts days to the first order to one decimal and never below zero', () => {
    expect(daysToFirstOrder('2027-01-01T00:00:00Z', null)).toBeNull();
    expect(daysToFirstOrder('2027-01-01T00:00:00Z', '2027-01-03T12:00:00Z')).toBe(2.5);
    expect(daysToFirstOrder('2027-01-03T00:00:00Z', '2027-01-01T00:00:00Z')).toBe(0);
  });

  it('is complete when no step is required', () => {
    expect(onboardingPercent([{ required: false, state: 'todo' }])).toBe(100);
  });
});

describe('onboarding list filter', () => {
  const rows = [
    { name: 'Kape Kalye', slug: 'kape-kalye', ownerUsername: 'ana.reyes', status: 1, stuck: true, inviteState: 'open' },
    { name: 'Brew Bros', slug: 'brew-bros', ownerUsername: null, status: 2, stuck: false, inviteState: 'accepted' },
  ];
  const none = { query: '', stuckOnly: false, inviteStates: [], statuses: [] };

  it('keeps every row without filters', () => {
    expect(filterOnboardingRows(rows, none)).toHaveLength(2);
  });

  it('filters by stuck, invite state, status and search (owner username too)', () => {
    expect(filterOnboardingRows(rows, { ...none, stuckOnly: true }).map((r) => r.slug)).toEqual(['kape-kalye']);
    expect(filterOnboardingRows(rows, { ...none, inviteStates: ['accepted'] }).map((r) => r.slug)).toEqual(['brew-bros']);
    expect(filterOnboardingRows(rows, { ...none, statuses: [1] }).map((r) => r.slug)).toEqual(['kape-kalye']);
    expect(filterOnboardingRows(rows, { ...none, query: 'ANA' }).map((r) => r.slug)).toEqual(['kape-kalye']);
  });
});
