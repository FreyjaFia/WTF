import { DatePipe } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { QrCodeComponent } from '@shared/components/qr-code/qr-code';

export interface SecretDialogData {
  title: string;
  intro?: string;
  username?: string | null;
  password?: string | null;
  passwordLabel?: string;
  link?: string | null;
  validUntil?: string | null;
}

const DEFAULT_INTRO =
  'Give this to the owner now. It is shown once, and they must choose a new password when they sign in.';

// Shows a one-time secret (a temporary password or an invite link) once, with Copy and, for links, a QR code.
@Component({
  selector: 'app-secret-dialog',
  imports: [DatePipe, QrCodeComponent],
  template: `
    <div
      class="app-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="secret-dialog-title"
      (keydown.escape)="closed.emit()"
    >
      <div class="app-dialog mx-4 max-h-[90dvh] w-full max-w-md animate-[modal-pop_0.2s_ease-out] overflow-y-auto rounded-2xl bg-surface p-6 shadow-2xl">
        <h2 id="secret-dialog-title" class="mb-2 text-base font-semibold">{{ data().title }}</h2>
        <p class="mb-3 text-sm text-gray-600">{{ intro() }}</p>
        <dl class="rounded-lg bg-gray-50 p-3 text-sm">
          @if (data().username) {
            <dt class="text-gray-500">Username</dt>
            <dd class="mb-2 font-mono" data-testid="secret-username">{{ data().username }}</dd>
          }
          @if (data().password) {
            <dt class="text-gray-500">{{ data().passwordLabel ?? 'One-time password' }}</dt>
            <dd class="font-mono" data-testid="secret-password">{{ data().password }}</dd>
          }
          @if (data().link; as link) {
            <dt class="text-gray-500">Invite link</dt>
            <dd class="font-mono text-xs break-all" data-testid="secret-link">{{ link }}</dd>
          }
        </dl>
        @if (data().link; as link) {
          <div class="mt-3 flex justify-center">
            <app-qr-code [value]="link" [size]="176" label="QR code of the invite link" />
          </div>
        }
        @if (data().validUntil; as until) {
          <p class="mt-3 text-xs text-gray-500" data-testid="secret-valid-until">
            Shown once, valid until {{ until | date: 'MMM d, y, h:mm a' }}.
          </p>
        }
        <div class="mt-4 flex justify-end gap-2">
          <button type="button" class="app-btn app-btn-secondary app-btn-md" data-testid="secret-copy" (click)="copy()">
            {{ copied() ? 'Copied' : 'Copy' }}
          </button>
          <button #doneButton type="button" class="app-btn app-btn-primary app-btn-md" (click)="closed.emit()">Done</button>
        </div>
      </div>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SecretDialogComponent implements AfterViewInit {
  public readonly data = input.required<SecretDialogData>();
  public readonly closed = output<void>();

  private readonly doneButton = viewChild<ElementRef<HTMLButtonElement>>('doneButton');

  protected readonly copied = signal(false);
  protected readonly intro = computed(() => this.data().intro ?? DEFAULT_INTRO);

  public ngAfterViewInit(): void {
    this.doneButton()?.nativeElement.focus();
  }

  protected copy(): void {
    const d = this.data();
    const lines: string[] = [];

    if (d.link) {
      lines.push(d.link);
    }

    if (d.username) {
      lines.push(`Username: ${d.username}`);
    }

    if (d.password) {
      lines.push(`${d.passwordLabel ?? 'One-time password'}: ${d.password}`);
    }

    navigator.clipboard
      ?.writeText(lines.join('\n'))
      .then(() => this.copied.set(true))
      .catch(() => undefined);
  }
}
