export interface BrandPalette {
  readonly brand: string;
  readonly brandHover: string;
  readonly brandInk: string;
  readonly brandInkHover: string;
  readonly brandOn: string;
  readonly brandTint: string;
  readonly brandTintInk: string;
  readonly focusRing: string;
  readonly accent: string | null;
  readonly accentOn: string | null;
}

export interface ColorCheck {
  readonly isValid: boolean;
  readonly problem: string | null;
  readonly suggestion: string | null;
}

export const WHITE = '#ffffff';
export const BLACK = '#000000';
export const LIGHTEST_SURFACE = '#ffffff';
export const DARKEST_SURFACE = '#f6efe2';

export const MIN_TEXT_CONTRAST = 4.5;
export const MIN_MARK_CONTRAST = 3.0;
export const MIN_BRAND_AGAINST_SURFACE = 1.4;

const HOVER_STEP = 0.08;
const TINT_LIGHTNESS = 0.94;
const TINT_MAX_SATURATION = 0.6;
const ADJUST_STEP = 0.01;
const MAX_ADJUST_STEPS = 100;

type Rgb = readonly [number, number, number];

export function isHexColor(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

export function checkColor(hex: string | null | undefined): ColorCheck {
  if (!isHexColor(hex)) {
    return { isValid: false, problem: 'Colour must look like #0f766e.', suggestion: null };
  }

  const normal = toHex(parse(hex));
  if (contrast(normal, LIGHTEST_SURFACE) < MIN_BRAND_AGAINST_SURFACE) {
    return { isValid: false, problem: 'That colour is too light to see on a white page.', suggestion: suggestColor(normal) };
  }

  return { isValid: true, problem: null, suggestion: null };
}

export function checkAccent(hex: string | null | undefined): ColorCheck {
  const basic = checkColor(hex);
  if (!basic.isValid) {
    return basic;
  }

  const normal = toHex(parse(hex as string));
  return contrast(normal, LIGHTEST_SURFACE) < MIN_MARK_CONTRAST
    ? {
        isValid: false,
        problem: 'That accent is too light to stand out on white.',
        suggestion: suggestColor(normal, MIN_MARK_CONTRAST),
      }
    : basic;
}

export function suggestColor(hex: string, target: number = MIN_TEXT_CONTRAST): string {
  const [h, s, startL] = toHsl(parse(hex));
  let l = startL;
  for (let step = 0; step < MAX_ADJUST_STEPS && contrast(fromHsl(h, s, l), LIGHTEST_SURFACE) < target; step++) {
    l -= ADJUST_STEP;
  }

  return fromHsl(h, s, l);
}

export function deriveBrandPalette(primary: string, accent: string | null = null): BrandPalette {
  const rgb = parse(primary);
  const brand = toHex(rgb);
  const [h, s, l] = toHsl(rgb);

  const on = contrast(brand, WHITE) >= contrast(brand, BLACK) ? WHITE : BLACK;
  const hover = fromHsl(h, s, l >= 0.2 ? l - HOVER_STEP : l + HOVER_STEP);
  const ink = adjustDarker(h, s, l, DARKEST_SURFACE);
  const [inkH, inkS, inkL] = toHsl(parse(ink));
  const inkHover = fromHsl(inkH, inkS, inkL - HOVER_STEP);
  const tint = fromHsl(h, Math.min(s, TINT_MAX_SATURATION), TINT_LIGHTNESS);
  const tintInk = adjustDarker(h, s, l, tint);

  let accentHex: string | null = null;
  let accentOn: string | null = null;
  if (isHexColor(accent)) {
    accentHex = toHex(parse(accent));
    accentOn = contrast(accentHex, WHITE) >= contrast(accentHex, BLACK) ? WHITE : BLACK;
  }

  return {
    brand,
    brandHover: hover,
    brandInk: ink,
    brandInkHover: inkHover,
    brandOn: on,
    brandTint: tint,
    brandTintInk: tintInk,
    focusRing: ink,
    accent: accentHex,
    accentOn,
  };
}

export function contrast(a: string, b: string): number {
  const la = luminance(parse(a));
  const lb = luminance(parse(b));
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function adjustDarker(h: number, s: number, l: number, background: string): string {
  let current = l;
  for (let step = 0; step < MAX_ADJUST_STEPS && contrast(fromHsl(h, s, current), background) < MIN_TEXT_CONTRAST; step++) {
    current -= ADJUST_STEP;
  }

  return fromHsl(h, s, Math.max(current, 0));
}

function parse(hex: string): Rgb {
  const packed = parseInt(hex.slice(1), 16);
  return [(packed >> 16) & 0xff, (packed >> 8) & 0xff, packed & 0xff];
}

function luminance(c: Rgb): number {
  return 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
}

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function toHsl(c: Rgb): readonly [number, number, number] {
  const r = c[0] / 255;
  const g = c[1] / 255;
  const b = c[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) {
    return [0, 0, l];
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) {
    h = (g - b) / d + (g < b ? 6 : 0);
  } else if (max === g) {
    h = (b - r) / d + 2;
  } else {
    h = (r - g) / d + 4;
  }

  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, lightness: number): string {
  const l = Math.min(1, Math.max(0, lightness));
  let r: number;
  let g: number;
  let b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hueToChannel(p, q, h + 1 / 3);
    g = hueToChannel(p, q, h);
    b = hueToChannel(p, q, h - 1 / 3);
  }

  return toHex([roundChannel(r), roundChannel(g), roundChannel(b)]);
}

function hueToChannel(p: number, q: number, hue: number): number {
  let t = hue;
  if (t < 0) {
    t += 1;
  }

  if (t > 1) {
    t -= 1;
  }

  if (t < 1 / 6) {
    return p + (q - p) * 6 * t;
  }

  if (t < 0.5) {
    return q;
  }

  if (t < 2 / 3) {
    return p + (q - p) * (2 / 3 - t) * 6;
  }

  return p;
}

function roundChannel(value: number): number {
  return Math.floor(value * 255 + 0.5);
}

function toHex(c: Rgb): string {
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}
