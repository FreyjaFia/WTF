import { describe, expect, it } from 'vitest';
import { branchIdFromSearch, withoutBranchParam } from './branch-link';

describe('branchIdFromSearch', () => {
  it('reads only a guid', () => {
    expect(branchIdFromSearch('?wtfBranch=123e4567-e89b-12d3-a456-426614174000')).toBe('123e4567-e89b-12d3-a456-426614174000');
    expect(branchIdFromSearch('?wtfBranch=all')).toBeNull();
    expect(branchIdFromSearch('?wtfBranch=<script>')).toBeNull();
    expect(branchIdFromSearch('?other=1')).toBeNull();
  });
});

describe('withoutBranchParam', () => {
  it('drops only the branch parameter', () => {
    expect(withoutBranchParam('/inventory/transfers?focus=7&wtfBranch=abc')).toBe('/inventory/transfers?focus=7');
    expect(withoutBranchParam('/orders/list?wtfBranch=abc')).toBe('/orders/list');
  });
});
