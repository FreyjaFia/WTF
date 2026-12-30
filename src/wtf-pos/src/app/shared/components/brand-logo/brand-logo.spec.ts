import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrandService } from '@core/services/brand.service';
import { describe, expect, it } from 'vitest';
import { BrandLogoComponent } from './brand-logo';

function setup(shop: { shopName: string; logoUrl: string | null } | null, neutral = false): ComponentFixture<BrandLogoComponent> {
  const brand = signal(shop);
  TestBed.configureTestingModule({
    providers: [
      {
        provide: BrandService,
        useValue: {
          brand,
          shopName: () => shop?.shopName ?? 'WTF',
          logoUrl: () => shop?.logoUrl ?? null,
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(BrandLogoComponent);
  fixture.componentRef.setInput('neutral', neutral);
  fixture.detectChanges();
  return fixture;
}

describe('BrandLogoComponent', () => {
  it('shows the uploaded logo with the shop name as its text', () => {
    const fixture = setup({ shopName: 'Hiraya Roasters', logoUrl: 'https://example.test/logo.png' });
    const img = fixture.nativeElement.querySelector('img') as HTMLImageElement;

    expect(img.src).toBe('https://example.test/logo.png');
    expect(img.alt).toContain('Hiraya Roasters');
  });

  it('draws initials (no box) from the first two words when there is no logo', () => {
    const fixture = setup({ shopName: 'Kapeng Tagpuan Quezon City', logoUrl: null });

    expect(fixture.nativeElement.textContent).toContain('KT');
    expect(fixture.nativeElement.querySelector('img')).toBeNull();
  });

  it('skips leading symbols when picking initials', () => {
    const fixture = setup({ shopName: '& Sons Bakery', logoUrl: null });

    expect(fixture.nativeElement.textContent).toContain('SB');
  });

  it('uses two letters for a one-word name and draws no box', () => {
    const fixture = setup({ shopName: 'WTF', logoUrl: null });

    expect(fixture.nativeElement.textContent).toContain('WT');
    expect(fixture.nativeElement.querySelector('rect')).toBeNull();
  });

  it('never wears a shop mark when it is neutral', () => {
    const fixture = setup({ shopName: 'Kapeng Tagpuan', logoUrl: 'https://example.test/logo.png' }, true);

    expect(fixture.nativeElement.querySelector('img[src="https://example.test/logo.png"]')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('KT');
  });
});
