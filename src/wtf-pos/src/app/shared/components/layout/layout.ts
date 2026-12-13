import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { BrandService, BranchService, OnboardingService, SubscriptionService } from '@core/services';
import { DockComponent } from '@shared/components/dock/dock';
import { HeaderComponent } from '@shared/components/header/header';
import { OfflineBannerComponent } from '@shared/components/offline-banner/offline-banner';
import { SubscriptionBannerComponent } from '@shared/components/subscription-banner/subscription-banner';
import { SidebarComponent } from '@shared/components/sidebar/sidebar';

@Component({
  selector: 'app-layout',
  imports: [RouterOutlet, DockComponent, HeaderComponent, OfflineBannerComponent, SidebarComponent, SubscriptionBannerComponent],
  templateUrl: './layout.html',
})
export class LayoutComponent implements AfterViewInit, OnDestroy {
  @ViewChild('sidebarHost') private readonly sidebarHost?: ElementRef<HTMLElement>;

  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly subscription = inject(SubscriptionService);
  protected readonly brand = inject(BrandService);
  private readonly branches = inject(BranchService);
  private readonly onboarding = inject(OnboardingService);
  private resizeObserver?: ResizeObserver;
  private mediaQuery?: MediaQueryList;
  private readonly onMediaChange = () => this.updateSidebarWidth();
  private firstRunTimer: ReturnType<typeof setTimeout> | null = null;

  public ngAfterViewInit(): void {
    this.subscription.start();
    this.brand.load();
    this.branches.loadMine();

    if (typeof window === 'undefined') {
      return;
    }

    this.mediaQuery = window.matchMedia('(min-width: 599px)');
    this.mediaQuery.addEventListener?.('change', this.onMediaChange);

    if (this.sidebarHost?.nativeElement) {
      this.resizeObserver = new ResizeObserver(() => this.updateSidebarWidth());
      this.resizeObserver.observe(this.sidebarHost.nativeElement);
    }

    this.updateSidebarWidth();

    // After the shell has painted, never before: the wizard check must not hold up the first screen.
    this.firstRunTimer = setTimeout(() => {
      this.firstRunTimer = null;
      void this.onboarding.openWizardOnFirstRun();
    });
  }

  public ngOnDestroy(): void {
    if (this.firstRunTimer !== null) {
      clearTimeout(this.firstRunTimer);
    }

    this.resizeObserver?.disconnect();
    this.mediaQuery?.removeEventListener?.('change', this.onMediaChange);
  }

  private updateSidebarWidth(): void {
    const target = this.host.nativeElement;
    const root = target.ownerDocument?.documentElement;

    if (!this.mediaQuery?.matches) {
      target.style.setProperty('--sidebar-width', '0px');
      root?.style.setProperty('--sidebar-width', '0px');
      return;
    }

    const sidebarEl = this.sidebarHost?.nativeElement;
    const width = sidebarEl ? Math.round(sidebarEl.getBoundingClientRect().width) : 0;
    target.style.setProperty('--sidebar-width', `${width}px`);
    root?.style.setProperty('--sidebar-width', `${width}px`);
  }
}
