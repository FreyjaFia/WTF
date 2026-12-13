import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BrandDto } from '@shared/models/subscription.models';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BRAND_CACHE_KEY, BrandService, PRODUCT_NAME } from './brand.service';

function brand(overrides: Partial<BrandDto> = {}): BrandDto {
  return {
    shopName: 'Kapeng Tagpuan',
    shortName: null,
    primaryColor: '#0f766e',
    themeBase: 'light',
    lookEnabled: true,
    showPoweredBy: true,
    brandVersion: 1,
    ...overrides,
  } as BrandDto;
}

function rootVar(name: string): string {
  return document.documentElement.style.getPropertyValue(name);
}

describe('BrandService', () => {
  let service: BrandService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('style');
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(BrandService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
    document.documentElement.removeAttribute('style');
  });

  it('shows the product name until a shop brand has loaded', () => {
    expect(service.displayName()).toBe(PRODUCT_NAME);
    expect(service.shopName()).toBe(PRODUCT_NAME);
    expect(service.showPoweredBy()).toBe(true);
  });

  it('applies the shop colour as CSS variables and remembers the brand for the next visit', () => {
    service.load();
    http.expectOne((r) => r.url.endsWith('/settings/brand')).flush(brand());

    expect(service.displayName()).toBe('Kapeng Tagpuan');
    expect(rootVar('--brand')).toBe('#0f766e');
    expect(rootVar('--brand-on')).toBe('#ffffff');
    expect(JSON.parse(localStorage.getItem(BRAND_CACHE_KEY)!).brand.shopName).toBe('Kapeng Tagpuan');
  });

  it('sets no colour variables when the shop has no custom colour', () => {
    service.load();
    http.expectOne((r) => r.url.endsWith('/settings/brand')).flush(brand({ primaryColor: null }));

    expect(rootVar('--brand')).toBe('');
  });

  it('ignores the colour when the plan no longer includes the look', () => {
    service.load();
    http.expectOne((r) => r.url.endsWith('/settings/brand')).flush(brand({ lookEnabled: false }));

    expect(rootVar('--brand')).toBe('');
    expect(service.displayName()).toBe('Kapeng Tagpuan');
  });

  it('hides "Powered by" only when the plan says so', () => {
    service.load();
    http.expectOne((r) => r.url.endsWith('/settings/brand')).flush(brand({ showPoweredBy: false }));

    expect(service.showPoweredBy()).toBe(false);
  });

  it('tries a colour on the whole app and puts the saved one back when stopped', () => {
    service.load();
    http.expectOne((r) => r.url.endsWith('/settings/brand')).flush(brand());

    service.tryOnApp({ '--brand': '#7c2d12' });
    expect(service.tryingOn()).toBe(true);
    expect(rootVar('--brand')).toBe('#7c2d12');

    service.stopTryOnApp();
    expect(service.tryingOn()).toBe(false);
    expect(rootVar('--brand')).toBe('#0f766e');
  });

  it('removes the look for the platform area and for sign-out', () => {
    service.load();
    http.expectOne((r) => r.url.endsWith('/settings/brand')).flush(brand());

    service.suspendLook();
    expect(rootVar('--brand')).toBe('');

    service.clear();
    expect(service.brand()).toBeNull();
    expect(localStorage.getItem(BRAND_CACHE_KEY)).toBeNull();
  });

  it('keeps the colour out of the cache for a public customer page', () => {
    service.loadPublic('abc');
    http.expectOne((r) => r.url.includes('/public/order-links/abc/brand')).flush(brand());

    expect(rootVar('--brand')).toBe('#0f766e');
    expect(localStorage.getItem(BRAND_CACHE_KEY)).toBeNull();
  });
});

describe('BrandService on a return visit', () => {
  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('style');
    document.documentElement.removeAttribute('data-theme');
  });

  it('opens in the starting style of the remembered shop before anything loads', () => {
    localStorage.clear();
    localStorage.setItem(
      BRAND_CACHE_KEY,
      JSON.stringify({ version: 1, brand: brand({ themeBase: 'cafe' }), vars: { '--brand': '#0f766e' } }),
    );
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(BrandService);

    expect(document.documentElement.getAttribute('data-theme')).toBe('cafe');
  });

  it('removes the variables the inline script set when the look is suspended', () => {
    document.documentElement.style.setProperty('--brand', '#0f766e');
    localStorage.setItem(
      BRAND_CACHE_KEY,
      JSON.stringify({ version: 1, brand: brand(), vars: { '--brand': '#0f766e' } }),
    );
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(BrandService).suspendLook();

    expect(document.documentElement.style.getPropertyValue('--brand')).toBe('');
  });
});
