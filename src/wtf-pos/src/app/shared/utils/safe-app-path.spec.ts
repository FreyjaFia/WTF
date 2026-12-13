import { safeAppPath } from './safe-app-path';

describe('safeAppPath', () => {
  it('keeps app paths with query and hash', () => {
    expect(safeAppPath('/orders/details/abc?chat=open#x')).toBe('/orders/details/abc?chat=open#x');
  });

  it('falls back for other sites and odd input', () => {
    for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', 'orders/list', '', '/a\nb', undefined, 5]) {
      expect(safeAppPath(bad)).toBe('/orders/list');
    }
  });

  it('uses the given fallback', () => {
    expect(safeAppPath('//x', '/notifications')).toBe('/notifications');
  });
});
