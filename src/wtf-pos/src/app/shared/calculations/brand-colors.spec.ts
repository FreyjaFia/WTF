import { describe, expect, it } from 'vitest';
import {
  BrandPalette,
  checkAccent,
  checkColor,
  ColorCheck,
  contrast,
  DARKEST_SURFACE,
  deriveBrandPalette,
  MIN_MARK_CONTRAST,
  MIN_TEXT_CONTRAST,
} from './brand-colors';
import { normalizeWebsite } from './brand-rules';
import cases from './calculation-cases.json';

interface PaletteCase {
  name: string;
  primary: string;
  accent: string | null;
  expected: BrandPalette;
}

interface CheckCase {
  name: string;
  value: string;
  expected: ColorCheck;
}

interface WebsiteCase {
  name: string;
  value: string;
  expected: { ok: boolean; value: string | null };
}

describe('brand colours: the cases shared with the API', () => {
  it.each((cases.brandPalette as PaletteCase[]).map((c) => [c.name, c] as const))('palette: %s', (_name, c) => {
    expect(deriveBrandPalette(c.primary, c.accent)).toEqual(c.expected);
  });

  it.each((cases.brandPalette as PaletteCase[]).map((c) => [c.name, c] as const))(
    'palette never drops below the limits: %s',
    (_name, c) => {
      const p = deriveBrandPalette(c.primary, c.accent);
      expect(contrast(p.brand, p.brandOn)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(contrast(p.brandInk, DARKEST_SURFACE)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(contrast(p.brandTintInk, p.brandTint)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(contrast(p.focusRing, DARKEST_SURFACE)).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST);
    },
  );

  it.each((cases.colorCheck as CheckCase[]).map((c) => [c.name, c] as const))('colour check: %s', (_name, c) => {
    expect(checkColor(c.value)).toEqual(c.expected);
  });

  it.each((cases.accentCheck as CheckCase[]).map((c) => [c.name, c] as const))('accent check: %s', (_name, c) => {
    expect(checkAccent(c.value)).toEqual(c.expected);
  });

  it.each((cases.websiteUrl as WebsiteCase[]).map((c) => [c.name, c] as const))('website: %s', (_name, c) => {
    expect(normalizeWebsite(c.value)).toEqual(c.expected);
  });

  it('a suggested colour is always valid', () => {
    for (const bad of ['#fde68a', '#e5e7eb', '#fafafa']) {
      const check = checkColor(bad);
      expect(check.suggestion).not.toBeNull();
      expect(checkColor(check.suggestion).isValid).toBe(true);
    }
  });
});
