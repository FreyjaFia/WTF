import { environment } from '@environments/environment.development';
import { AlertGroupDto } from '@shared/models';
import { describe, expect, it } from 'vitest';
import { setupHttpService } from '../../testing/service-testing';
import { AlertPreferenceService } from './alert-preference.service';

describe('AlertPreferenceService', () => {
  const url = `${environment.apiUrl}/notifications/alerts`;
  const orders: AlertGroupDto = {
    key: 'orders',
    label: 'Orders',
    description: 'New orders.',
    canMute: true,
    muted: false,
  };

  it('lists the groups the person can get alerts in', () => {
    const { service, http } = setupHttpService(AlertPreferenceService);
    let result: AlertGroupDto[] = [];

    service.list().subscribe((groups) => (result = groups));
    const request = http.expectOne(url);
    expect(request.request.method).toBe('GET');
    request.flush([orders]);

    expect(result).toEqual([orders]);
  });

  it('mutes one group and returns the list as saved', () => {
    const { service, http } = setupHttpService(AlertPreferenceService);
    let result: AlertGroupDto[] = [];

    service.setMuted('orders', true).subscribe((groups) => (result = groups));
    const request = http.expectOne(`${url}/orders`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ muted: true });
    request.flush([{ ...orders, muted: true }]);

    expect(result[0].muted).toBe(true);
  });

  it('turns a failure into an error with the server reason, or its own wording', () => {
    const { service, http } = setupHttpService(AlertPreferenceService);
    const messages: string[] = [];

    service.setMuted('subscription', true).subscribe({ error: (e: Error) => messages.push(e.message) });
    http.expectOne(`${url}/subscription`).flush({ message: 'That alert group cannot be muted.' }, { status: 400, statusText: 'Bad Request' });
    service.list().subscribe({ error: (e: Error) => messages.push(e.message) });
    http.expectOne(url).flush(null, { status: 500, statusText: 'Server Error' });

    expect(messages).toEqual(['That alert group cannot be muted.', 'Unable to load your alerts.']);
  });
});
