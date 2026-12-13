import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { SecretDialogComponent, SecretDialogData } from '@shared/components/secret-dialog/secret-dialog';

export interface PlatformSecret {
  title: string;
  username: string;
  password?: string | null;
  link?: string | null;
  validUntil?: string | null;
}

const INVITE_INTRO =
  'Send this link to the owner now (Viber or Messenger is fine). They open it on their phone and choose their own password. It is shown once.';

@Component({
  selector: 'app-platform-secret-dialog',
  imports: [SecretDialogComponent],
  template: `<app-secret-dialog [data]="data()" (closed)="closed.emit()" />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlatformSecretDialogComponent {
  public readonly secret = input.required<PlatformSecret>();
  public readonly closed = output<void>();

  protected readonly data = computed<SecretDialogData>(() => {
    const s = this.secret();

    return {
      title: s.title,
      intro: s.link ? INVITE_INTRO : undefined,
      username: s.username,
      password: s.password ?? null,
      link: s.link ?? null,
      validUntil: s.validUntil ?? null,
    };
  });
}
