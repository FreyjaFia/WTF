import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '@core/services';
import { BrandLogoComponent } from '@shared/components/brand-logo/brand-logo';
import { AppRoutes } from '@shared/constants/app-routes';

@Component({
  selector: 'app-not-found',
  imports: [BrandLogoComponent, RouterLink],
  templateUrl: './not-found.html',
})
export class NotFoundComponent {
  protected readonly isLoggedIn = inject(AuthService).isAuthenticated();
  protected readonly routes = AppRoutes;
}
