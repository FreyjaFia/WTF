import { APIRequestContext, APIResponse, expect } from '@playwright/test';
import { API_ORIGIN } from '@data/env';
import { PlatformApi } from '@api/platform';
import { ShopProduct, ShopSession } from '@api/shop-session';
import { ROLE_IDS } from '@data/users';
import { TestShop, openShop } from '@utils/tenants';
import { unique, uniqueUsername } from '@utils/unique';

export const VOID_APPROVAL = { off: 0, refunds: 1, refundsAndCancels: 2 } as const;

export interface ShopPerson {
  readonly id: string;
  readonly username: string;
  readonly password: string;
  readonly session: ShopSession;
}

export interface VoidRequestRecord {
  readonly id: string;
  readonly orderId: string;
  readonly status: number;
  readonly kind: number;
  readonly requestedBy: string;
  readonly decidedBy: string | null;
  readonly decisionNote: string | null;
}

interface BrandBody {
  readonly [key: string]: unknown;
}

// A shop of its own for one test: the approval mode belongs to the shop, so a test that switches it on cannot share the
// seeded shop without making every refund test there ask for a manager.
export class ApprovalShop {
  private constructor(
    public readonly shop: TestShop,
    private readonly request: APIRequestContext,
  ) {}

  public static async open(
    request: APIRequestContext,
    platform: PlatformApi,
    mode: number = VOID_APPROVAL.refunds,
  ): Promise<ApprovalShop> {
    const created = new ApprovalShop(await openShop(request, platform), request);
    await created.setMode(mode);
    return created;
  }

  public get owner(): ShopSession {
    return this.shop.owner;
  }

  public async setMode(mode: number, expiryMinutes: number = 720): Promise<void> {
    const brand = await this.owner.json<BrandBody>('GET', 'settings/brand');
    await this.owner.json<unknown>('PUT', 'settings/brand', { ...brand, voidApprovalMode: mode, voidRequestExpiryMinutes: expiryMinutes });
  }

  public async person(roleId: number, firstName: string = unique('Person')): Promise<ShopPerson> {
    const username = uniqueUsername();
    const password = `Pw-${unique('e2e').replace(/\s/g, '')}Aa1!`;
    const created = await this.owner.json<{ id: string }>('POST', 'users', { firstName, lastName: 'Reyes', username, password, roleId });
    return { id: created.id, username, password, session: await ShopSession.signIn(this.request, username, password) };
  }

  public async cashier(firstName?: string): Promise<ShopPerson> {
    return this.person(ROLE_IDS.Cashier, firstName);
  }

  public async manager(firstName?: string): Promise<ShopPerson> {
    return this.person(ROLE_IDS.Admin, firstName);
  }

  public async product(price: number = 120): Promise<ShopProduct> {
    return this.owner.createProduct(unique('Spanish Latte'), price);
  }

  public async completedOrder(by: ShopSession, price: number = 120): Promise<{ id: string; orderNumber: number }> {
    const drink = await this.product(price);
    return by.createOrder(drink.id);
  }

  public async place(by: ShopSession, productId: string, headers?: Record<string, string>): Promise<{ id: string; orderNumber: number }> {
    const response = await this.request.fetch(`${API_ORIGIN}/api/orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${by.accessToken}`, 'X-TimeZone': 'Asia/Manila', ...headers },
      data: {
        customerId: null,
        items: [{ productId, quantity: 1, addOns: [], specialInstructions: null, bundlePromotionId: null }],
        bundlePromotions: [],
        status: 2,
        paymentMethod: 1,
        amountReceived: 100000,
        tips: null,
      },
    });
    const text = await response.text();
    expect(response.ok(), `place order -> ${response.status()} ${text}`).toBeTruthy();
    return JSON.parse(text);
  }

  public async reasonId(name: string = 'Wrong order made'): Promise<number> {
    const reasons = await this.owner.json<{ id: number; name: string }[]>('GET', 'refund-reasons');
    return reasons.find((reason) => reason.name === name)!.id;
  }

  public async ask(by: ShopSession, orderId: string, note: string = 'Customer left before it was made'): Promise<VoidRequestRecord> {
    return by.json<VoidRequestRecord>('POST', `orders/${orderId}/void-requests`, { reasonId: await this.reasonId(), note, notReturnedLineIds: [] });
  }

  public async voidWith(by: ShopSession, orderId: string, body: Record<string, unknown>): Promise<APIResponse> {
    return by.call('PATCH', `orders/${orderId}/void`, { reasonId: await this.reasonId(), note: 'Wrong drink', notReturnedLineIds: [], ...body });
  }
}
