import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '@environments/environment.development';
import {
  PagedResultDto,
  VoidRequestBody,
  VoidRequestDto,
  VoidRequestFilter,
} from '@shared/models';
import { Observable, throwError } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { extractHttpErrorMessage } from './http-error-message';
import { pagedParams } from './paged-params';

@Injectable({ providedIn: 'root' })
export class VoidRequestService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/orders`;

  public create(orderId: string, body: VoidRequestBody): Observable<VoidRequestDto> {
    return this.http
      .post<VoidRequestDto>(`${this.baseUrl}/${orderId}/void-requests`, {
        reasonId: body.reasonId ?? null,
        note: body.note ?? null,
        notReturnedLineIds: body.notReturnedLineIds ?? [],
      })
      .pipe(catchError((error) => this.fail(error, 'The request could not be sent.')));
  }

  public getRequests(filter: VoidRequestFilter = {}): Observable<PagedResultDto<VoidRequestDto>> {
    return this.http
      .get<PagedResultDto<VoidRequestDto>>(`${this.baseUrl}/void-requests`, {
        params: pagedParams({ ...filter }),
      })
      .pipe(catchError((error) => this.fail(error, 'Unable to fetch the void requests.')));
  }

  public getRequest(id: string): Observable<VoidRequestDto> {
    return this.http
      .get<VoidRequestDto>(`${this.baseUrl}/void-requests/${id}`)
      .pipe(catchError((error) => this.fail(error, 'Unable to open the request.')));
  }

  public getCount(branchId?: string | null): Observable<number> {
    return this.http
      .get<{ count: number }>(`${this.baseUrl}/void-requests/count`, {
        params: pagedParams({ branchId }),
      })
      .pipe(
        map((result) => result.count),
        catchError((error) => this.fail(error, 'Unable to count the void requests.')),
      );
  }

  public approve(id: string): Observable<VoidRequestDto> {
    return this.http
      .post<VoidRequestDto>(`${this.baseUrl}/void-requests/${id}/approve`, {})
      .pipe(catchError((error) => this.fail(error, 'The request could not be approved.')));
  }

  public reject(id: string, decisionNote: string): Observable<VoidRequestDto> {
    return this.http
      .post<VoidRequestDto>(`${this.baseUrl}/void-requests/${id}/reject`, { decisionNote })
      .pipe(catchError((error) => this.fail(error, 'The request could not be rejected.')));
  }

  public cancel(id: string): Observable<VoidRequestDto> {
    return this.http
      .post<VoidRequestDto>(`${this.baseUrl}/void-requests/${id}/cancel`, {})
      .pipe(catchError((error) => this.fail(error, 'The request could not be cancelled.')));
  }

  private fail(error: HttpErrorResponse, fallback: string): Observable<never> {
    console.error(fallback, error);
    return throwError(() => new Error(extractHttpErrorMessage(error) ?? fallback));
  }
}
