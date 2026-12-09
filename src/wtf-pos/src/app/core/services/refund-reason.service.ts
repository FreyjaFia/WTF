import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { HttpErrorMessages } from '@core/messages';
import { ConnectivityService } from '@core/services/connectivity.service';
import { environment } from '@environments/environment.development';
import { RefundAppliesTo, RefundReasonDto, SaveRefundReasonDto } from '@shared/models';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { extractHttpErrorMessage } from './http-error-message';

@Injectable({ providedIn: 'root' })
export class RefundReasonService {
  private readonly http = inject(HttpClient);
  private readonly connectivity = inject(ConnectivityService);
  private readonly baseUrl = `${environment.apiUrl}/refund-reasons`;

  public getReasons(
    includeInactive = false,
    appliesTo?: RefundAppliesTo.Cancel | RefundAppliesTo.Refund,
  ): Observable<RefundReasonDto[]> {
    let params = new HttpParams().set('includeInactive', String(includeInactive));
    if (appliesTo) {
      params = params.set('appliesTo', String(appliesTo));
    }

    return this.http
      .get<RefundReasonDto[]>(this.baseUrl, { params })
      .pipe(catchError((error) => this.handleError(error, 'Unable to fetch the refund reasons.')));
  }

  public createReason(dto: SaveRefundReasonDto): Observable<RefundReasonDto> {
    return this.http
      .post<RefundReasonDto>(this.baseUrl, dto)
      .pipe(catchError((error) => this.handleError(error, 'Unable to add the refund reason.')));
  }

  public updateReason(id: number, dto: SaveRefundReasonDto): Observable<RefundReasonDto> {
    return this.http
      .put<RefundReasonDto>(`${this.baseUrl}/${id}`, dto)
      .pipe(catchError((error) => this.handleError(error, 'Unable to save the refund reason.')));
  }

  public deactivateReason(id: number): Observable<RefundReasonDto> {
    return this.http
      .post<RefundReasonDto>(`${this.baseUrl}/${id}/deactivate`, {})
      .pipe(catchError((error) => this.handleError(error, 'Unable to turn off the refund reason.')));
  }

  public restoreReason(id: number): Observable<RefundReasonDto> {
    return this.http
      .post<RefundReasonDto>(`${this.baseUrl}/${id}/restore`, {})
      .pipe(catchError((error) => this.handleError(error, 'Unable to restore the refund reason.')));
  }

  private handleError(error: HttpErrorResponse, fallback: string): Observable<never> {
    const serverMessage = extractHttpErrorMessage(error);
    if (error.status === 0) {
      this.connectivity.checkNow();
    }

    const message =
      error.status === 0 ? HttpErrorMessages.NetworkUnavailable : serverMessage || fallback;
    return throwError(() => new Error(message));
  }
}
