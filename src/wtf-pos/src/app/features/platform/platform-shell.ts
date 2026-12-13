import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { BrandService, PlatformService } from '@core/services';
import { IconComponent } from '@shared/components/icons/icon/icon';
import { ThemeSwitcherComponent } from '@shared/components/theme-switcher/theme-switcher';
import { AppRoutes } from '@shared/constants/app-routes';

interface PlatformNavItem {
  label: string;
  icon: string;
  link: string;
}

@Component({
  selector: 'app-platform-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, ThemeSwitcherComponent],
  templateUrl: './platform-shell.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlatformShellComponent {
  private readonly platform = inject(PlatformService);
  private readonly router = inject(Router);
  private readonly brand = inject(BrandService);

  protected readonly nav: PlatformNavItem[] = [
    { label: 'Overview', icon: 'icon-dashboard', link: AppRoutes.PlatformOverview },
    { label: 'Shops', icon: 'icon-coffee', link: AppRoutes.PlatformShops },
    { label: 'Onboarding', icon: 'icon-assignment-turned-in', link: AppRoutes.PlatformOnboarding },
    { label: 'Plans', icon: 'icon-tag', link: AppRoutes.PlatformPlans },
    { label: 'Logs', icon: 'icon-audit-logs', link: AppRoutes.PlatformLog },
  ];

  constructor() {
    this.brand.suspendLook();
  }

  protected signOut(): void {
    this.platform.logout();
    this.router.navigateByUrl(AppRoutes.PlatformLogin, { replaceUrl: true });
  }
}
