import { describe, expect, it } from 'vitest';
import cases from './calculation-cases.json';
import { checkPassword, OWNER_PASSWORD_MIN_LENGTH, PASSWORD_PROBLEM_LABELS } from './password-rules';

describe('password rules (shared cases)', () => {
  for (const c of cases.passwordRules) {
    it(c.name, () => {
      const result = checkPassword(c.password, c.username, c.shopName);

      expect([...result.problems]).toEqual(c.expected);
      expect(result.isOk).toBe(c.expected.length === 0);
    });
  }

  it('treats a missing password as too short', () => {
    expect(checkPassword(null, null, null).problems).toEqual(['too-short']);
  });

  it('names the length in the label', () => {
    expect(PASSWORD_PROBLEM_LABELS['too-short']).toContain(String(OWNER_PASSWORD_MIN_LENGTH));
  });
});
