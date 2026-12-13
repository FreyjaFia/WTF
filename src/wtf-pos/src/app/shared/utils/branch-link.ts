const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function branchIdFromSearch(search: string): string | null {
  const value = new URLSearchParams(search).get('wtfBranch');
  return value && GUID.test(value) ? value : null;
}

export function withoutBranchParam(path: string): string {
  const url = new URL(path, 'http://app.invalid');
  url.searchParams.delete('wtfBranch');
  return `${url.pathname}${url.search}${url.hash}`;
}
