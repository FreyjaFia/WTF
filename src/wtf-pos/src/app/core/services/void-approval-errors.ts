import { HttpErrorResponse } from '@angular/common/http';
import { VoidApprovalError } from '@shared/models';
import { extractHttpErrorMessage } from './http-error-message';

function lockedMessage(retryAfterSeconds: number | null): string {
  if (retryAfterSeconds === null) {
    return 'This manager name is locked after too many wrong passwords. Try again later.';
  }

  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `This manager name is locked after too many wrong passwords. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

const CODES = ['approval_required', 'approval_invalid', 'locked'] as const;

export const VoidApprovalErrors = {
  from(error: HttpErrorResponse): VoidApprovalError | null {
    const payload = error.error as { code?: unknown; retryAfterSeconds?: unknown } | null;
    const code = typeof payload?.code === 'string' ? payload.code : null;
    if (!code || !(CODES as readonly string[]).includes(code)) {
      return null;
    }

    const retry = typeof payload?.retryAfterSeconds === 'number' ? payload.retryAfterSeconds : null;
    const message =
      extractHttpErrorMessage(error) ??
      (code === 'locked'
        ? lockedMessage(retry)
        : code === 'approval_required'
          ? 'A manager needs to approve this first.'
          : 'The manager name or password is wrong, or they cannot approve this.');
    return new VoidApprovalError(message, code as (typeof CODES)[number], retry);
  },
};
