import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { BrandService } from '@core/services/brand.service';

@Component({
  selector: 'app-brand-logo',
  templateUrl: './brand-logo.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex flex-none items-center justify-center' },
})
export class BrandLogoComponent {
  private readonly brand = inject(BrandService);

  public readonly size = input<number | null>(null);
  public readonly decorative = input(false);
  public readonly neutral = input(false);

  protected readonly logoUrl = computed(() => (this.neutral() ? null : this.brand.logoUrl()));
  protected readonly shopName = this.brand.shopName;
  protected readonly shopKnown = computed(() => !this.neutral() && this.brand.brand() !== null);
  protected readonly initials = computed(() => {
    const words = this.shopName()
      .split(/\s+/)
      .filter((word) => /^[\p{L}\p{N}]/u.test(word));
    const letters =
      words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...(words[0] ?? '')].slice(0, 2);
    return letters.join('').toUpperCase();
  });
}
