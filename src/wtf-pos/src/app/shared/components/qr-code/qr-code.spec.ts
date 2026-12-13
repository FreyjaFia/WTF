import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { QrCodeComponent } from './qr-code';

describe('QrCodeComponent', () => {
  it('draws the value as a labelled SVG once the library has loaded', async () => {
    const fixture = TestBed.createComponent(QrCodeComponent);
    fixture.componentRef.setInput('value', 'https://pos.example/welcome/abc');
    fixture.componentRef.setInput('label', 'QR code of the invite link');
    fixture.componentRef.setInput('size', 120);
    fixture.detectChanges();

    await waitForSvg(fixture.nativeElement as HTMLElement, () => fixture.detectChanges());
    const svg = (fixture.nativeElement as HTMLElement).querySelector('svg')!;

    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe('QR code of the invite link');
    expect(svg.getAttribute('width')).toBe('120');
    expect(svg.querySelector('path')?.getAttribute('d')).toMatch(/^M\d+ \d+h1v1h-1z/);
  });
});

async function waitForSvg(el: HTMLElement, refresh: () => void): Promise<void> {
  for (let i = 0; i < 50 && !el.querySelector('svg'); i++) {
    await new Promise((resolve) => setTimeout(resolve));
    refresh();
  }
}
