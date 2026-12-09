import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '@environments/environment.development';
import { VoidRequestDto } from '@shared/models';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoidRequestService } from './void-request.service';

describe('VoidRequestService', () => {
  const base = `${environment.apiUrl}/orders`;
  let http: HttpTestingController;
  let service: VoidRequestService;

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(VoidRequestService);
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('sends a request for an order with its reason, note and lines', () => {
    service.create('o1', { reasonId: 2, note: 'x', notReturnedLineIds: ['l1'] }).subscribe();

    const req = http.expectOne(`${base}/o1/void-requests`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ reasonId: 2, note: 'x', notReturnedLineIds: ['l1'] });
    req.flush({ id: 'r1' } as VoidRequestDto);
  });

  it('lists requests with the status and paging in the query', () => {
    service.getRequests({ status: 0, page: 1, pageSize: 200 }).subscribe();

    const req = http.expectOne((r) => r.url === `${base}/void-requests`);
    expect(req.request.params.get('status')).toBe('0');
    expect(req.request.params.get('pageSize')).toBe('200');
    req.flush({ items: [], page: 1, pageSize: 200, totalCount: 0 });
  });

  it('reads the count as a plain number', () => {
    let count = -1;
    service.getCount().subscribe((value) => (count = value));

    http.expectOne((r) => r.url === `${base}/void-requests/count`).flush({ count: 4 });
    expect(count).toBe(4);
  });

  it('approves, rejects with a note and cancels', () => {
    service.approve('r1').subscribe();
    expect(http.expectOne(`${base}/void-requests/r1/approve`).request.method).toBe('POST');

    service.reject('r1', 'No').subscribe();
    const reject = http.expectOne(`${base}/void-requests/r1/reject`);
    expect(reject.request.body).toEqual({ decisionNote: 'No' });

    service.cancel('r1').subscribe();
    expect(http.expectOne(`${base}/void-requests/r1/cancel`).request.method).toBe('POST');
  });

  it('turns a server message into the error', () => {
    let message = '';
    service.approve('r1').subscribe({ error: (err: Error) => (message = err.message) });

    http
      .expectOne(`${base}/void-requests/r1/approve`)
      .flush({ message: 'This order changed. Ask again.' }, { status: 409, statusText: 'Conflict' });
    expect(message).toBe('This order changed. Ask again.');
  });
});
