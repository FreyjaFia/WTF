import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService, PlanStore } from '@core/services';
import { GettingStartedCardComponent } from '@shared/components/getting-started-card/getting-started-card';
import { AppRoutes } from '@shared/constants/app-routes';

interface ShopCard {
  id: 'branding' | 'look' | 'plan';
  label: string;
  description: string;
  route: string;
}

@Component({
  selector: 'app-shop',
  imports: [RouterLink, GettingStartedCardComponent],
  templateUrl: './shop.html',
  host: { class: 'flex-1 min-h-0' },
})
export class ShopComponent {
  private readonly authService = inject(AuthService);
  private readonly planStore = inject(PlanStore);

  protected readonly cards = computed<ShopCard[]>(() => {
    const cards: ShopCard[] = [];

    if (this.authService.canManageBrand()) {
      cards.push({
        id: 'branding',
        label: 'Branding',
        description: 'Name, logo, contact details and receipt text.',
        route: AppRoutes.ManagementShopBranding,
      });
    }

    if (this.authService.canManageBrand() && this.planStore.hasFeature('branding')) {
      cards.push({
        id: 'look',
        label: 'Brand look',
        description: 'Your colour, starting style and the words on the login page.',
        route: AppRoutes.ManagementShopLook,
      });
    }

    if (this.authService.canManageSubscription()) {
      cards.push({
        id: 'plan',
        label: 'Plan & billing',
        description: 'Your plan status, when it ends, and your invoices.',
        route: AppRoutes.ManagementShopPlan,
      });
    }

    return cards;
  });
}
