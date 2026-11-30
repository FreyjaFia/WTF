import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '@environments/environment.development';
import { AlertGroupDto } from '@shared/models';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { extractHttpErrorMessage } from './http-error-message';

@Injectable({ providedIn: 'root' })
export class AlertPreferenceService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/notifications/alerts`;

  public list(): Observable<AlertGroupDto[]> {
    return this.http
      .get<AlertGroupDto[]>(this.baseUrl)
      .pipe(catchError((error) => this.fail(error, 'Unable to load your alerts.')));
  }

  public setMuted(key: string, muted: boolean): Observable<AlertGroupDto[]> {
    return this.http
      .put<AlertGroupDto[]>(`${this.baseUrl}/${encodeURIComponent(key)}`, { muted })
      .pipe(catchError((error) => this.fail(error, 'Unable to save your alert choice.')));
  }

  private fail(error: unknown, fallback: string): Observable<never> {
    const message = extractHttpErrorMessage(error as never) || fallback;
    return throwError(() => new Error(message));
  }
}
