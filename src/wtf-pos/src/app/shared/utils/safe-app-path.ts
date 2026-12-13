const PATH_BASE = 'https://app.invalid';

export function safeAppPath(raw: unknown, fallback = '/orders/list'): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) {
    return fallback;
  }

  // A single leading slash only: "//host" and "/\host" are read by browsers as another site.
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\') || /[\u0000-\u001f\\]/.test(raw)) {
    return fallback;
  }

  try {
    const url = new URL(raw, PATH_BASE);
    if (url.origin !== PATH_BASE) {
      return fallback;
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
