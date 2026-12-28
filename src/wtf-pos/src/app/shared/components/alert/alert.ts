import { Component, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { IconComponent } from '@shared/components/icons/icon/icon';

export type AlertType = 'info' | 'success' | 'error' | 'warning';

const TOAST_TITLES: Record<AlertType, string> = {
  success: 'Success',
  error: 'Something went wrong',
  warning: 'Heads up',
  info: 'Notice',
};

@Component({
  selector: 'app-alert',
  imports: [IconComponent],
  templateUrl: './alert.html',
  styleUrl: './alert.css',
})
export class AlertComponent {
  private readonly destroyRef = inject(DestroyRef);

  readonly type = input<AlertType>('info');
  readonly message = input.required<string>();
  readonly actionLabel = input<string | null>(null);
  readonly action = input<(() => void) | null>(null);
  readonly dismissed = output<void>();

  protected isDismissing = signal(false);

  constructor() {
    effect(() => {
      this.message();
      const timer = setTimeout(() => {
        this.dismiss();
      }, 4000);
      this.destroyRef.onDestroy(() => clearTimeout(timer));
    });
  }

  protected get iconId(): string {
    return `icon-${this.type()}`;
  }

  protected get title(): string {
    return TOAST_TITLES[this.type()];
  }

  protected dismiss(): void {
    this.isDismissing.set(true);

    setTimeout(() => {
      this.dismissed.emit();
    }, 200);
  }

  protected onActionClick(): void {
    const action = this.action();
    if (action) {
      action();
    }
    this.dismiss();
  }
}
