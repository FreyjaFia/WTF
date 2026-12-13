// Mirrors WTF.Calculations/Security/PasswordRules.cs. The owner's invite password: long enough, not the username, not the
// shop name and not one of the most common choices. No composition rules, because length matters more.
export const OWNER_PASSWORD_MIN_LENGTH = 12;

export const PASSWORD_MAX_LENGTH = 100;

export type PasswordProblem =
  | 'too-short'
  | 'too-long'
  | 'same-as-username'
  | 'contains-shop-name'
  | 'too-common';

export interface PasswordCheck {
  readonly isOk: boolean;
  readonly problems: readonly PasswordProblem[];
}

const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  'password1234',
  'password12345',
  '123456789012',
  '1234567890123',
  'qwertyuiop12',
  'qwertyuiopas',
  'iloveyou1234',
  'administrator',
  'welcome12345',
  'letmein12345',
  'changeme1234',
  'abcdefghijkl',
  '111111111111',
  '000000000000',
  'passwordpassword',
  '123123123123',
  'philippines1',
  'mahalkita123',
  'kapeng-barako',
]);

const SHOP_NAME_MIN_LENGTH = 4;

export function checkPassword(
  password: string | null | undefined,
  username: string | null | undefined,
  shopName: string | null | undefined,
): PasswordCheck {
  const value = password ?? '';
  const problems: PasswordProblem[] = [];

  if (value.length < OWNER_PASSWORD_MIN_LENGTH) {
    problems.push('too-short');
  }

  if (value.length > PASSWORD_MAX_LENGTH) {
    problems.push('too-long');
  }

  const lowered = value.toLowerCase();
  const user = (username ?? '').trim().toLowerCase();

  if (user.length > 0 && lowered === user) {
    problems.push('same-as-username');
  }

  const shop = squash(shopName);

  if (shop.length >= SHOP_NAME_MIN_LENGTH && squash(value).includes(shop)) {
    problems.push('contains-shop-name');
  }

  if (COMMON_PASSWORDS.has(lowered)) {
    problems.push('too-common');
  }

  return { isOk: problems.length === 0, problems };
}

export const PASSWORD_PROBLEM_LABELS: Readonly<Record<PasswordProblem, string>> = {
  'too-short': `At least ${OWNER_PASSWORD_MIN_LENGTH} characters`,
  'too-long': `At most ${PASSWORD_MAX_LENGTH} characters`,
  'same-as-username': 'Not the same as your username',
  'contains-shop-name': 'Does not contain the shop name',
  'too-common': 'Not a very common password',
};

function squash(text: string | null | undefined): string {
  return Array.from((text ?? '').toLowerCase())
    .filter((ch) => /[\p{L}\p{N}]/u.test(ch))
    .join('');
}
