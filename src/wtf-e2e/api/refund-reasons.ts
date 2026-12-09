import { APIResponse } from '@playwright/test';
import { ApiClient } from '@api/client';

export interface RefundReasonRecord {
  readonly id: number;
  readonly name: string;
  readonly requiresNote: boolean;
  readonly appliesTo: number;
  readonly sortOrder: number;
  readonly isActive: boolean;
  readonly isSystem: boolean;
}

export const AppliesTo = { cancel: 1, refund: 2, both: 3 } as const;

export class RefundReasonsApi {
  public constructor(private readonly api: ApiClient) {}

  public async list(appliesTo?: number): Promise<readonly RefundReasonRecord[]> {
    const query = appliesTo ? `?appliesTo=${appliesTo}` : '';
    return this.api.json<readonly RefundReasonRecord[]>('admin', 'GET', `refund-reasons${query}`);
  }

  public async idByName(name: string): Promise<number> {
    const reason = (await this.list()).find((candidate) => candidate.name === name);
    if (!reason) {
      throw new Error(`No refund reason named "${name}"`);
    }

    return reason.id;
  }

  public async create(name: string, appliesTo: number = AppliesTo.both, requiresNote: boolean = false): Promise<RefundReasonRecord> {
    return this.api.json<RefundReasonRecord>('admin', 'POST', 'refund-reasons', { name, requiresNote, appliesTo, sortOrder: 50 });
  }

  public async createRaw(role: 'admin' | 'cashier' | 'viewer', body: Record<string, unknown>): Promise<APIResponse> {
    return this.api.call(role, 'POST', 'refund-reasons', { body });
  }
}
