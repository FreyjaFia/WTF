import { HttpClient } from '@angular/common/http';
import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { environment } from '@environments/environment.development';
import {
  AddOnGroupDto,
  CatalogLookupsDto,
  CustomerDto,
  DiscountedProductPromotionDto,
  FixedBundlePromotionDto,
  MixMatchPromotionDto,
  PosBundlesDto,
  PosShopSettingsDto,
  ProductDto,
  PromotionListItemDto,
  PromotionTypeEnum,
  RefundReasonDto,
} from '@shared/models';
import { catchError, firstValueFrom, of } from 'rxjs';
import { AuthService } from './auth.service';
import { BranchService } from './branch.service';
import { CatalogLookupService } from './catalog-lookup.service';
import { ConnectivityService } from './connectivity.service';
import { CachedCatalog, db } from './db';
import { ImageCacheService } from './image-cache.service';

interface PosCatalogDto {
  products: ProductDto[];
  addOnsByProductId: Record<string, AddOnGroupDto[]>;
  customers: CustomerDto[];
  lookups?: CatalogLookupsDto;
  seniorPwdEnabled?: boolean;
  vatRegistered?: boolean;
  voidApprovalMode?: number;
  refundReasons?: RefundReasonDto[];
  syncedAt: string;
}

const NO_SHOP_SETTINGS: PosShopSettingsDto = { seniorPwdEnabled: false, vatRegistered: false };

function settingsOf(catalog: Pick<PosCatalogDto, 'seniorPwdEnabled' | 'vatRegistered' | 'voidApprovalMode'>): PosShopSettingsDto {
  return {
    seniorPwdEnabled: catalog.seniorPwdEnabled ?? false,
    vatRegistered: catalog.vatRegistered ?? false,
    voidApprovalMode: catalog.voidApprovalMode ?? 0,
  };
}

interface StalePriceItem {
  productId: string;
  productName: string;
  oldPrice: number;
  newPrice: number;
}

@Injectable({ providedIn: 'root' })
export class CatalogCacheService {
  private static readonly CATALOG_ROW_ID = 1;
  private static readonly REFRESH_INTERVAL_MS = 15 * 60 * 1000;

  private readonly http = inject(HttpClient);
  private readonly connectivity = inject(ConnectivityService);
  private readonly imageCache = inject(ImageCacheService);
  private readonly lookups = inject(CatalogLookupService);
  private readonly auth = inject(AuthService);
  private readonly branchService = inject(BranchService);

  private readonly _products = signal<ProductDto[]>([]);
  public readonly products = this._products.asReadonly();

  private readonly _customers = signal<CustomerDto[]>([]);
  public readonly customers = this._customers.asReadonly();

  private readonly _addOnsByProductId = signal<Record<string, AddOnGroupDto[]>>({});
  private readonly _bundlePromotions = signal<PromotionListItemDto[]>([]);
  public readonly bundlePromotions = this._bundlePromotions.asReadonly();
  private readonly _fixedBundles = signal<FixedBundlePromotionDto[]>([]);
  private readonly _mixMatchPromotions = signal<MixMatchPromotionDto[]>([]);
  private readonly _discountedPromotions = signal<DiscountedProductPromotionDto[]>([]);
  public readonly discountedPromotions = this._discountedPromotions.asReadonly();

  private readonly _shopSettings = signal<PosShopSettingsDto>(NO_SHOP_SETTINGS);
  public readonly shopSettings = this._shopSettings.asReadonly();

  private readonly _refundReasons = signal<RefundReasonDto[]>([]);
  public readonly refundReasons = this._refundReasons.asReadonly();

  private readonly _branchMenuMissing = signal(false);
  public readonly branchMenuMissing = this._branchMenuMissing.asReadonly();

  private readonly _isLoading = signal(false);
  public readonly isLoading = this._isLoading.asReadonly();

  private readonly _isSyncing = signal(false);
  public readonly isSyncing = this._isSyncing.asReadonly();

  private readonly _stalePriceItems = signal<StalePriceItem[]>([]);
  public readonly stalePriceItems = this._stalePriceItems.asReadonly();
  public readonly hasStalePrices = computed(() => this._stalePriceItems().length > 0);

  private loaded = false;
  private inFlight: Promise<unknown> | null = null;

  constructor() {
    setInterval(() => {
      this.backgroundRefresh();
    }, CatalogCacheService.REFRESH_INTERVAL_MS);

    this.auth.localDataCleared$.subscribe(() => this.reset());

    effect(() => {
      const isOnline = this.connectivity.isOnline();

      if (isOnline) {
        this.backgroundRefresh();
      }
    });
  }

  public reset(): void {
    this.loaded = false;
    this.branchService.noteMenuBranch(undefined);
    this._branchMenuMissing.set(false);
    this._shopSettings.set(NO_SHOP_SETTINGS);
    this._refundReasons.set([]);
    this._products.set([]);
    this._customers.set([]);
    this._addOnsByProductId.set({});
    this._bundlePromotions.set([]);
    this._fixedBundles.set([]);
    this._mixMatchPromotions.set([]);
    this._discountedPromotions.set([]);
    this._stalePriceItems.set([]);
  }

  public load(): Promise<void> {
    if (this.loaded) {
      return Promise.resolve();
    }

    return this.runSingleFlight(() => this.loadCore()).then((syncedFromApi) => {
      // The connection check can finish while the cache is still being read (it always starts out "not online"). The
      // background refresh ignores that moment because nothing is loaded yet, so catch up now. Without this a fresh
      // device stays empty until the next 15-minute refresh.
      if (!syncedFromApi) {
        this.backgroundRefresh();
      }
    });
  }

  public refresh(): Promise<void> {
    if (!this.connectivity.isOnline()) {
      return Promise.resolve();
    }

    return this.runSingleFlight(() => this.refreshCore()).then(() => undefined);
  }

  public dismissStalePrices(): void {
    this._stalePriceItems.set([]);
  }

  /** A bundle with its items, from the saved catalog, so it opens offline and for every role. */
  public getFixedBundle(id: string): FixedBundlePromotionDto | undefined {
    return this._fixedBundles().find((bundle) => bundle.id === id);
  }

  public getMixMatch(id: string): MixMatchPromotionDto | undefined {
    return this._mixMatchPromotions().find((promo) => promo.id === id);
  }

  public getAddOnsForProduct(productId: string): AddOnGroupDto[] {
    return this._addOnsByProductId()[productId] ?? [];
  }

  private runSingleFlight<T>(work: () => Promise<T>): Promise<T> {
    if (this.inFlight) {
      return this.inFlight as Promise<T>;
    }

    const run = work().finally(() => {
      this.inFlight = null;
    });
    this.inFlight = run;

    return run;
  }

  private async loadCore(): Promise<boolean> {
    this._isLoading.set(true);
    let syncedFromApi = false;

    try {
      if (this.connectivity.isOnline()) {
        await this.syncFromApi();
        syncedFromApi = true;
      } else {
        await this.loadFromCache();
      }
    } finally {
      this.loaded = true;
      this._isLoading.set(false);
    }

    return syncedFromApi;
  }

  private async refreshCore(): Promise<void> {
    this._isSyncing.set(true);

    try {
      await this.syncFromApi();
    } finally {
      this._isSyncing.set(false);
    }
  }

  private async syncFromApi(): Promise<void> {
    try {
      const previousCatalog = await db.catalog.get(CatalogCacheService.CATALOG_ROW_ID);
      const branchId = this.branchService.activeId();
      const [catalog, bundles, discountedPromotions] = await Promise.all([
        firstValueFrom(this.http.get<PosCatalogDto>(`${environment.apiUrl}/sync/pos-catalog`)),
        firstValueFrom(
          this.http
            .get<PosBundlesDto>(`${environment.apiUrl}/pos/promotions/bundles`)
            .pipe(catchError(() => of<PosBundlesDto>({ fixedBundles: [], mixMatch: [] }))),
        ),
        firstValueFrom(
          this.http
            .get<DiscountedProductPromotionDto[]>(`${environment.apiUrl}/pos/promotions/discounted-products?all=true`)
            .pipe(catchError(() => of<DiscountedProductPromotionDto[]>([]))),
        ),
      ]);
      const bundlePromotions = [
        ...bundles.fixedBundles.map((bundle) => this.toListItem(bundle, PromotionTypeEnum.FixedBundle)),
        ...bundles.mixMatch.map((promo) => this.toListItem(promo, PromotionTypeEnum.MixMatch)),
      ];

      await db.catalog.put({
        id: CatalogCacheService.CATALOG_ROW_ID,
        products: catalog.products,
        addOnsByProductId: catalog.addOnsByProductId,
        customers: catalog.customers,
        bundlePromotions,
        discountedPromotions,
        fixedBundles: bundles.fixedBundles,
        mixMatchPromotions: bundles.mixMatch,
        lookups: catalog.lookups,
        settings: settingsOf(catalog),
        refundReasons: catalog.refundReasons ?? [],
        branchId,
        syncedAt: catalog.syncedAt,
      });

      this.branchService.noteMenuBranch(branchId);
      this._branchMenuMissing.set(false);

      await this.imageCache.cacheImages(
        catalog.products,
        catalog.addOnsByProductId,
        catalog.customers,
      );

      this._products.set(await this.imageCache.resolveProducts(catalog.products));
      this._customers.set(await this.imageCache.resolveCustomers(catalog.customers));
      this._addOnsByProductId.set(await this.imageCache.resolveAddOns(catalog.addOnsByProductId));
      this._bundlePromotions.set(bundlePromotions);
      this._fixedBundles.set(bundles.fixedBundles);
      this._mixMatchPromotions.set(bundles.mixMatch);
      this._discountedPromotions.set(discountedPromotions);
      this.lookups.set(catalog.lookups);
      this._shopSettings.set(settingsOf(catalog));
      this._refundReasons.set(catalog.refundReasons ?? []);
      // Another branch can price a product differently: that is not a price change for the cashier to be told about.
      const sameBranch = (previousCatalog?.branchId ?? null) === branchId;
      if (!sameBranch) {
        this._stalePriceItems.set([]);
      }

      this.detectStalePrices(sameBranch ? (previousCatalog?.products ?? []) : [], catalog.products);
    } catch {
      await this.loadFromCache();
    }
  }

  private toListItem(
    bundle: FixedBundlePromotionDto | MixMatchPromotionDto,
    typeId: PromotionTypeEnum,
  ): PromotionListItemDto {
    return {
      id: bundle.id,
      name: bundle.name,
      typeId,
      isActive: bundle.isActive,
      startDate: bundle.startDate,
      endDate: bundle.endDate,
      imageUrl: bundle.imageUrl,
      bundlePrice: bundle.bundlePrice,
      createdAt: bundle.createdAt,
      createdBy: bundle.createdBy,
      updatedAt: bundle.updatedAt,
      updatedBy: bundle.updatedBy,
      schedule: bundle.schedule,
    };
  }

  private async loadFromCache(): Promise<void> {
    const cached = await db.catalog.get(CatalogCacheService.CATALOG_ROW_ID);
    this.branchService.noteMenuBranch(cached ? (cached.branchId ?? null) : undefined);

    if (cached && this.isForAnotherBranch(cached)) {
      // Another branch can price and offer products differently, so its menu is never shown as this branch's.
      this._branchMenuMissing.set(true);
      this.clearMenu();
      return;
    }

    this._branchMenuMissing.set(false);

    if (cached) {
      this._products.set(await this.imageCache.resolveProducts(cached.products));
      this._customers.set(await this.imageCache.resolveCustomers(cached.customers));
      this._addOnsByProductId.set(await this.imageCache.resolveAddOns(cached.addOnsByProductId));
      this._bundlePromotions.set(cached.bundlePromotions ?? []);
      this._fixedBundles.set(cached.fixedBundles ?? []);
      this._mixMatchPromotions.set(cached.mixMatchPromotions ?? []);
      this._discountedPromotions.set(cached.discountedPromotions ?? []);
      this.lookups.set(cached.lookups);
      this._shopSettings.set(cached.settings ?? NO_SHOP_SETTINGS);
      this._refundReasons.set(cached.refundReasons ?? []);
      return;
    }

    this._bundlePromotions.set([]);
    this._discountedPromotions.set([]);
    this._fixedBundles.set([]);
    this._mixMatchPromotions.set([]);
  }

  private isForAnotherBranch(cached: CachedCatalog): boolean {
    const active = this.branchService.activeId();

    return active !== null && cached.branchId !== undefined && cached.branchId !== active;
  }

  private clearMenu(): void {
    this._products.set([]);
    this._customers.set([]);
    this._addOnsByProductId.set({});
    this._bundlePromotions.set([]);
    this._fixedBundles.set([]);
    this._mixMatchPromotions.set([]);
    this._discountedPromotions.set([]);
  }

  private backgroundRefresh(): void {
    if (!this.loaded || !this.connectivity.isOnline() || this.inFlight) {
      return;
    }

    void this.refresh();
  }

  private detectStalePrices(previous: ProductDto[], next: ProductDto[]): void {
    if (previous.length === 0) {
      return;
    }

    const previousById = new Map(previous.map((product) => [product.id, product]));
    const accumulated = new Map(this._stalePriceItems().map((item) => [item.productId, item]));

    for (const product of next) {
      const oldProduct = previousById.get(product.id);

      if (!oldProduct || oldProduct.price === product.price) {
        continue;
      }

      const earlier = accumulated.get(product.id);
      const oldPrice = earlier?.oldPrice ?? oldProduct.price;

      if (oldPrice === product.price) {
        accumulated.delete(product.id);
        continue;
      }

      accumulated.set(product.id, {
        productId: product.id,
        productName: product.name,
        oldPrice,
        newPrice: product.price,
      });
    }

    this._stalePriceItems.set([...accumulated.values()]);
  }
}
