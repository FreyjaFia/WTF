import { BrandPalette, checkAccent, checkColor, deriveBrandPalette } from '@shared/calculations/brand-colors';

export type BrandCssVariables = Record<string, string>;

// The CSS custom properties a shop colour sets. They sit on <html> (or on one preview panel) and win over the style's own
// values; taking them off returns the style exactly as it was.
export function brandCssVariables(primary: string | null | undefined, accent: string | null | undefined): BrandCssVariables {
  if (!checkColor(primary).isValid) {
    return {};
  }

  const palette = deriveBrandPalette(primary as string, checkAccent(accent).isValid ? accent : null);
  return paletteVariables(palette);
}

export function paletteVariables(p: BrandPalette): BrandCssVariables {
  const vars: BrandCssVariables = {
    '--brand': p.brand,
    '--brand-hover': p.brandHover,
    '--brand-ink': p.brandInk,
    '--brand-ink-hover': p.brandInkHover,
    '--brand-on': p.brandOn,
    '--brand-tint': p.brandTint,
    '--brand-tint-ink': p.brandTintInk,
    '--focus-ring': p.focusRing,
    '--sidebar-active-bg': p.brandTint,
    '--color-primary': p.brand,
    '--color-primary-content': p.brandOn,
  };

  if (p.accent && p.accentOn) {
    vars['--brand-accent'] = p.accent;
    vars['--color-accent'] = p.accent;
    vars['--color-accent-content'] = p.accentOn;
  }

  return vars;
}
