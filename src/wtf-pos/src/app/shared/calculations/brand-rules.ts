export const THEME_LIGHT = 'light';
export const THEME_CAFE = 'cafe';
export const MAX_WEBSITE_LENGTH = 300;

export function isValidTheme(value: string | null | undefined): boolean {
  return value === THEME_LIGHT || value === THEME_CAFE;
}

export function showPoweredBy(planFeatures: ReadonlySet<string>): boolean {
  return !planFeatures.has('whitelabel');
}

export function hasBrandLook(planFeatures: ReadonlySet<string>): boolean {
  return planFeatures.has('branding');
}

export function normalizeWebsite(value: string | null | undefined): { ok: boolean; value: string | null } {
  let text = (value ?? '').trim();
  if (text === '') {
    return { ok: true, value: null };
  }

  if (text.length > MAX_WEBSITE_LENGTH) {
    return { ok: false, value: null };
  }

  if (!text.includes('://')) {
    text = 'https://' + text;
  }

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, value: null };
  }

  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username !== '' || url.password !== '' || !url.hostname.includes('.')) {
    return { ok: false, value: null };
  }

  let normalized = url.origin + url.pathname + url.search;
  if (url.pathname === '/' && url.search === '') {
    normalized = normalized.replace(/\/$/, '');
  }

  return normalized.length <= MAX_WEBSITE_LENGTH ? { ok: true, value: normalized } : { ok: false, value: null };
}
