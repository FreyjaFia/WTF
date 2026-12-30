import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ThemeService } from '@core/services/theme.service';
import { BrandCssVariables, brandCssVariables } from '@core/theme';
import { environment } from '@environments/environment.development';
import { BrandDto, PublicBrandDto, ShopBrand } from '@shared/models/subscription.models';
import { Observable, tap } from 'rxjs';

export const PRODUCT_NAME = 'WTF';
export const DEFAULT_SHOP_NAME = PRODUCT_NAME;
export const BRAND_CACHE_KEY = 'wtf-brand-cache';

export interface BrandLookRequest {
  primaryColor: string | null;
  themeBase: string;
  loginHeadline: string | null;
  footerText: string | null;
}

interface BrandCache {
  version: 1;
  brand: ShopBrand;
  vars: BrandCssVariables;
}

@Injectable({ providedIn: 'root' })
export class BrandService {
  private readonly http = inject(HttpClient);
  private readonly title = inject(Title);
  private readonly theme = inject(ThemeService);

  private readonly cached = this.readCache();
  private readonly _brand = signal<ShopBrand | null>(this.cached?.brand ?? null);
  private readonly _tryingOn = signal(false);
  // The inline script in index.html already set the cached variables, so they are ours to remove too.
  private appliedVariables: string[] = Object.keys(this.cached?.vars ?? {});

  public readonly brand = this._brand.asReadonly();
  public readonly tryingOn = this._tryingOn.asReadonly();
  public readonly displayName = computed(
    () => this._brand()?.shortName || this._brand()?.shopName || DEFAULT_SHOP_NAME,
  );
  public readonly shopName = computed(() => this._brand()?.shopName || PRODUCT_NAME);
  public readonly logoUrl = computed(() => this._brand()?.logoUrl ?? null);
  public readonly monogramOnly = computed(() => this._brand() !== null && !this._brand()?.logoUrl);
  public readonly showPoweredBy = computed(() => this._brand()?.showPoweredBy !== false);

  public constructor() {
    const remembered = this.cached?.brand.themeBase;
    if (remembered === 'light' || remembered === 'cafe') {
      this.theme.setDefaultIfUnset(remembered);
    }
  }

  public load(): void {
    this.http.get<BrandDto>(`${environment.apiUrl}/settings/brand`).subscribe({
      next: (brand) => this.apply(brand, true),
      error: () => undefined,
    });
  }

  public getForEdit(): Observable<BrandDto> {
    return this.http.get<BrandDto>(`${environment.apiUrl}/settings/brand`);
  }

  public save(brand: BrandDto): Observable<BrandDto> {
    return this.http
      .put<BrandDto>(`${environment.apiUrl}/settings/brand`, brand)
      .pipe(tap((saved) => this.apply(saved, true)));
  }

  public saveLook(look: BrandLookRequest): Observable<BrandDto> {
    return this.http
      .put<BrandDto>(`${environment.apiUrl}/settings/brand/look`, look)
      .pipe(tap((saved) => this.apply(saved, true)));
  }

  public getWhiteLabelStatus(): Observable<{ poweredByHidden: boolean }> {
    return this.http.get<{ poweredByHidden: boolean }>(`${environment.apiUrl}/settings/brand/white-label`);
  }

  public uploadLogo(file: File): Observable<BrandDto> {
    const form = new FormData();
    form.append('file', file);

    return this.http
      .post<BrandDto>(`${environment.apiUrl}/settings/brand/logo`, form)
      .pipe(tap((saved) => this.apply(saved, true)));
  }

  public removeLogo(): Observable<BrandDto> {
    return this.http
      .delete<BrandDto>(`${environment.apiUrl}/settings/brand/logo`)
      .pipe(tap((saved) => this.apply(saved, true)));
  }

  public loadPublic(token: string): void {
    this.http
      .get<PublicBrandDto>(`${environment.apiUrl}/public/order-links/${encodeURIComponent(token)}/brand`)
      .subscribe({
        next: (brand) => this.apply(brand, false),
        error: () => undefined,
      });
  }

  public tryOnApp(variables: BrandCssVariables): void {
    this.removeVariables();
    this.setVariables(variables);
    this._tryingOn.set(true);
  }

  public stopTryOnApp(): void {
    if (!this._tryingOn()) {
      return;
    }

    this._tryingOn.set(false);
    this.removeVariables();
    const current = this._brand();
    if (current) {
      this.setVariables(this.variablesFor(current));
    }
  }

  public suspendLook(): void {
    this._tryingOn.set(false);
    this.removeVariables();
  }

  public clear(): void {
    this._tryingOn.set(false);
    this.removeVariables();
    this._brand.set(null);
    try {
      localStorage.removeItem(BRAND_CACHE_KEY);
    } catch {
      // Storage can be blocked; nothing to clear then.
    }
  }

  private apply(brand: ShopBrand, remember: boolean): void {
    this._brand.set(brand);
    const label = environment.environmentLabel ? ` ${environment.environmentLabel}` : '';
    this.title.setTitle(`${brand.shopName} POS${label}`);

    if (this._tryingOn()) {
      return;
    }

    const vars = this.variablesFor(brand);
    this.removeVariables();
    this.setVariables(vars);

    if (brand.themeBase === 'light' || brand.themeBase === 'cafe') {
      this.theme.setDefaultIfUnset(brand.themeBase);
    }

    if (remember) {
      this.writeCache({ version: 1, brand, vars });
    }
  }

  private variablesFor(brand: ShopBrand): BrandCssVariables {
    return brand.lookEnabled === false ? {} : brandCssVariables(brand.primaryColor, brand.accentColor);
  }

  private setVariables(vars: BrandCssVariables): void {
    const style = document.documentElement.style;
    for (const [name, value] of Object.entries(vars)) {
      style.setProperty(name, value);
    }

    this.appliedVariables = Object.keys(vars);
  }

  private removeVariables(): void {
    const style = document.documentElement.style;
    for (const name of this.appliedVariables) {
      style.removeProperty(name);
    }

    this.appliedVariables = [];
  }

  private readCache(): BrandCache | null {
    try {
      const parsed = JSON.parse(localStorage.getItem(BRAND_CACHE_KEY) ?? 'null') as BrandCache | null;
      return parsed?.version === 1 ? parsed : null;
    } catch {
      return null;
    }
  }

  private writeCache(cache: BrandCache): void {
    try {
      localStorage.setItem(BRAND_CACHE_KEY, JSON.stringify(cache));
    } catch {
      // Storage can be blocked; the brand then loads from the server each visit.
    }
  }
}
