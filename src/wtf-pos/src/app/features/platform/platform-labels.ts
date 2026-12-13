import { InviteState, PLATFORM_STATUS } from '@shared/models/platform.models';

export type PlatformTone = 'green' | 'blue' | 'amber' | 'red' | 'gray';

export function statusTone(status: number): PlatformTone {
  switch (status) {
    case PLATFORM_STATUS.Active:
      return 'green';
    case PLATFORM_STATUS.Trial:
      return 'blue';
    case PLATFORM_STATUS.Suspended:
      return 'amber';
    default:
      return 'gray';
  }
}

export function warningLabel(warning: string | null | undefined): string {
  switch (warning) {
    case 'soon':
      return 'Due soon';
    case 'lastDays':
      return 'Due in days';
    case 'grace':
      return 'Overdue, in grace';
    case 'locked':
      return 'Locked for payment';
    case 'none':
      return 'Paid up';
    default:
      return 'No plan';
  }
}

export function warningTone(warning: string | null | undefined): PlatformTone {
  switch (warning) {
    case 'none':
      return 'green';
    case 'soon':
    case 'lastDays':
      return 'amber';
    case 'grace':
    case 'locked':
      return 'red';
    default:
      return 'gray';
  }
}

export function invoiceTone(statusName: string): PlatformTone {
  switch (statusName.toLowerCase()) {
    case 'paid':
      return 'green';
    case 'void':
    case 'voided':
      return 'gray';
    default:
      return 'amber';
  }
}

export function inviteLink(token: string): string {
  return `${window.location.origin}/welcome/${encodeURIComponent(token)}`;
}

export function inviteStateLabel(state: InviteState, expiresAt: string | null, formatDate: (value: string) => string): string {
  switch (state) {
    case 'open':
      return expiresAt ? `Open until ${formatDate(expiresAt)}` : 'Open';
    case 'accepted':
      return 'Accepted';
    case 'expired':
      return 'Expired';
    case 'revoked':
      return 'Revoked';
    default:
      return 'No invite';
  }
}

export function inviteStateTone(state: InviteState): PlatformTone {
  switch (state) {
    case 'open':
      return 'blue';
    case 'accepted':
      return 'green';
    case 'expired':
      return 'amber';
    case 'revoked':
      return 'red';
    default:
      return 'gray';
  }
}
