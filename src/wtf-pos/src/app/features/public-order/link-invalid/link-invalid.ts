import { Component, inject, OnInit } from '@angular/core';
import { BrandService } from '@core/services/brand.service';
import { BrandLogoComponent } from '@shared/components/brand-logo/brand-logo';

/** Shown for any link that is unknown, expired, revoked or switched off. It never says which. */
@Component({
  selector: 'app-link-invalid',
  imports: [BrandLogoComponent],
  templateUrl: './link-invalid.html',
})
export class LinkInvalidComponent implements OnInit {
  private readonly brand = inject(BrandService);

  public ngOnInit(): void {
    // An unknown link has no shop, so it must not wear the colour of whichever shop this browser last signed in to.
    this.brand.suspendLook();
  }
}
