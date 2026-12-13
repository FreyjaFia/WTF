import { Component, input, output } from '@angular/core';
import { BrandLogoComponent } from '@shared/components/brand-logo/brand-logo';

@Component({
  selector: 'app-shop-unavailable',
  imports: [BrandLogoComponent],
  templateUrl: './shop-unavailable.html',
})
export class ShopUnavailableComponent {
  public readonly shopName = input.required<string>();
  public readonly phone = input<string | null>(null);
  public readonly retry = output<void>();

  protected tryAgain(): void {
    this.retry.emit();
  }
}
