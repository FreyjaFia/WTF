// Letters and digits that cannot be mistaken for each other when read aloud or typed from a screen.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const FIRST_PASSWORD_LENGTH = 12;

export function generateFirstPassword(length = FIRST_PASSWORD_LENGTH): string {
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);

  return Array.from(bytes, (value) => ALPHABET[value % ALPHABET.length]).join('');
}
