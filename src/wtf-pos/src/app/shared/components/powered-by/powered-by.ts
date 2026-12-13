import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { BrandService, PRODUCT_NAME } from '@core/services/brand.service';

@Component({
  selector: 'app-powered-by',
  template: `
    @if (brand.showPoweredBy()) {
      <p class="text-xs text-gray-500" data-testid="powered-by">Powered by {{ product }} POS</p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PoweredByComponent {
  protected readonly brand = inject(BrandService);
  protected readonly product = PRODUCT_NAME;
}
