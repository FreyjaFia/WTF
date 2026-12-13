import { ChangeDetectionStrategy, Component, effect, input, signal } from '@angular/core';

interface QrPicture {
  path: string;
  modules: number;
}

const QUIET_ZONE = 2;

// The QR library is loaded on first use, so screens without a code never download it.
async function drawQr(value: string): Promise<QrPicture> {
  const { default: qrcode } = await import('qrcode-generator');
  const qr = qrcode(0, 'M');

  qr.addData(value);
  qr.make();

  const count = qr.getModuleCount();
  const parts: string[] = [];

  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) {
        parts.push(`M${col + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`);
      }
    }
  }

  return { path: parts.join(''), modules: count + QUIET_ZONE * 2 };
}

@Component({
  selector: 'app-qr-code',
  template: `
    @if (picture(); as qr) {
      <svg
        role="img"
        data-testid="qr-code"
        [attr.aria-label]="label()"
        [attr.width]="size()"
        [attr.height]="size()"
        [attr.viewBox]="'0 0 ' + qr.modules + ' ' + qr.modules"
        shape-rendering="crispEdges"
        class="rounded-lg bg-white"
      >
        <rect width="100%" height="100%" fill="#ffffff" />
        <path [attr.d]="qr.path" fill="#000000" />
      </svg>
    } @else {
      <div
        class="animate-pulse rounded-lg bg-gray-100"
        [style.width.px]="size()"
        [style.height.px]="size()"
        aria-hidden="true"
      ></div>
    }
  `,
  host: { class: 'inline-block' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QrCodeComponent {
  public readonly value = input.required<string>();
  public readonly size = input(176);
  public readonly label = input('QR code');

  protected readonly picture = signal<QrPicture | null>(null);

  constructor() {
    effect(() => {
      const value = this.value();

      this.picture.set(null);

      if (!value) {
        return;
      }

      drawQr(value)
        .then((qr) => {
          if (this.value() === value) {
            this.picture.set(qr);
          }
        })
        .catch(() => this.picture.set(null));
    });
  }
}
