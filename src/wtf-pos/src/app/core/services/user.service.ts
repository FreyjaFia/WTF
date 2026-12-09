import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { HttpErrorMessages, ServiceErrorMessages } from '@core/messages';
import { ConnectivityService } from '@core/services';
import { environment } from '@environments/environment.development';
import {
  CreateUserDto,
  GetUsersQuery,
  PagedResultDto,
  UpdateUserDto,
  UserDto,
} from '@shared/models';
import { Observable, catchError, throwError } from 'rxjs';
import { extractHttpErrorMessage } from './http-error-message';

@Injectable({ providedIn: 'root' })
export class UserService {
  private static readonly MSG_NETWORK_UNAVAILABLE = HttpErrorMessages.NetworkUnavailable;
  private static readonly MSG_USER_NOT_FOUND = ServiceErrorMessages.User.UserNotFound;
  private static readonly MSG_USER_OR_IMAGE_NOT_FOUND =
    ServiceErrorMessages.User.UserOrImageNotFound;
  private static readonly MSG_INVALID_FILE = HttpErrorMessages.InvalidFile;
  private static readonly MSG_FETCH_USERS_FAILED = ServiceErrorMessages.User.FetchUsersFailed;
  private static readonly MSG_FETCH_USER_FAILED = ServiceErrorMessages.User.FetchUserFailed;
  private static readonly MSG_CREATE_USER_FAILED = ServiceErrorMessages.User.CreateUserFailed;
  private static readonly MSG_UPDATE_USER_FAILED = ServiceErrorMessages.User.UpdateUserFailed;
  private static readonly MSG_DELETE_USER_FAILED = ServiceErrorMessages.User.DeleteUserFailed;
  private static readonly MSG_RESTORE_USER_FAILED = ServiceErrorMessages.User.RestoreUserFailed;
  private static readonly MSG_UNLOCK_USER_FAILED = ServiceErrorMessages.User.UnlockUserFailed;
  private static readonly MSG_UPLOAD_IMAGE_FAILED = ServiceErrorMessages.User.UploadImageFailed;
  private static readonly MSG_DELETE_IMAGE_FAILED = ServiceErrorMessages.User.DeleteImageFailed;

  private readonly baseUrl = `${environment.apiUrl}/users`;

  private readonly http = inject(HttpClient);
  private readonly connectivity = inject(ConnectivityService);

  public getUsers(query?: GetUsersQuery): Observable<UserDto[]> {
    let params = new HttpParams();

    if (query) {
      Object.entries(query).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          params = params.set(key, String(value));
        }
      });
    }

    return this.http.get<UserDto[]>(this.baseUrl, { params }).pipe(
      catchError((error: HttpErrorResponse) => {
        console.error('Error fetching users:', error);
        return throwError(
          () => new Error(this.getErrorMessage(error, UserService.MSG_FETCH_USERS_FAILED)),
        );
      }),
    );
  }

  public getUsersPaged(query: {
    searchTerm?: string | null;
    isActive?: boolean | null;
    isLocked?: boolean | null;
    roleIds?: number[];
    sortBy?: string;
    sortDirection?: string;
    page: number;
    pageSize: number;
  }): Observable<PagedResultDto<UserDto>> {
    let params = new HttpParams().set('page', String(query.page)).set('pageSize', String(query.pageSize));

    if (query.searchTerm?.trim()) {
      params = params.set('searchTerm', query.searchTerm.trim());
    }

    if (query.isActive !== undefined && query.isActive !== null) {
      params = params.set('isActive', String(query.isActive));
    }

    if (query.isLocked !== undefined && query.isLocked !== null) {
      params = params.set('isLocked', String(query.isLocked));
    }

    query.roleIds?.forEach((roleId) => {
      params = params.append('roleIds', String(roleId));
    });

    if (query.sortBy) {
      params = params.set('sortBy', query.sortBy).set('sortDirection', query.sortDirection ?? 'asc');
    }

    return this.http.get<PagedResultDto<UserDto>>(`${this.baseUrl}/paged`, { params }).pipe(
      catchError((error: HttpErrorResponse) => {
        console.error('Error fetching users:', error);
        return throwError(
          () => new Error(this.getErrorMessage(error, UserService.MSG_FETCH_USERS_FAILED)),
        );
      }),
    );
  }

  public getUserById(id: string): Observable<UserDto> {
    return this.http.get<UserDto>(`${this.baseUrl}/${id}`).pipe(
      catchError((error: HttpErrorResponse) => {
        console.error('Error fetching user:', error);
        return throwError(
          () =>
            new Error(
              this.getErrorMessage(error, UserService.MSG_FETCH_USER_FAILED, {
                notFound: UserService.MSG_USER_NOT_FOUND,
              }),
            ),
        );
      }),
    );
  }

  public createUser(dto: CreateUserDto): Observable<UserDto> {
    return this.http.post<UserDto>(this.baseUrl, dto).pipe(
      catchError((error: HttpErrorResponse) => {
        console.error('Error creating user:', error);
        return throwError(
          () => new Error(this.getErrorMessage(error, UserService.MSG_CREATE_USER_FAILED)),
        );
      }),
    );
  }

  public updateUser(dto: UpdateUserDto): Observable<UserDto> {
    return this.http.put<UserDto>(`${this.baseUrl}/${dto.id}`, dto).pipe(
      catchError((error: HttpErrorResponse) => {
        console.error('Error updating user:', error);
        return throwError(
          () =>
            new Error(
              this.getErrorMessage(error, UserService.MSG_UPDATE_USER_FAILED, {
                notFound: UserService.MSG_USER_NOT_FOUND,
                forbidden: HttpErrorMessages.NotAuthorized,
              }),
            ),
        );
      }),
    );
  }

  public deleteUser(id: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`).pipe(
      catchError((error: HttpErrorResponse) => {
        console.error('Error deleting user:', error);
        return throwError(
          () =>
            new Error(
              this.getErrorMessage(error, UserService.MSG_DELETE_USER_FAILED, {
                notFound: UserService.MSG_USER_NOT_FOUND,
                forbidden: HttpErrorMessages.NotAuthorized,
              }),
            ),
        );
      }),
    );
  }

  public restoreUser(id: string): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/${id}/restore`, {}).pipe(
      catchError((error: HttpErrorResponse) => {
        console.error('Error restoring user:', error);
        return throwError(
          () =>
            new Error(
              this.getErrorMessage(error, UserService.MSG_RESTORE_USER_FAILED, {
                notFound: UserService.MSG_USER_NOT_FOUND,
                forbidden: HttpErrorMessages.NotAuthorized,
              }),
            ),
        );
      }),
    );
  }

  public unlockUser(id: string): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/${id}/unlock`, {}).pipe(
      catchError((error: HttpErrorResponse) => {
        console.error('Error unlocking user:', error);
        return throwError(
          () =>
            new Error(
              this.getErrorMessage(error, UserService.MSG_UNLOCK_USER_FAILED, {
                notFound: UserService.MSG_USER_NOT_FOUND,
                forbidden: HttpErrorMessages.NotAuthorized,
              }),
            ),
        );
      }),
    );
  }

  public uploadUserImage(id: string, file: File): Observable<UserDto> {
    const formData = new FormData();
    formData.append('file', file);

    return this.http.post<UserDto>(`${this.baseUrl}/${id}/images`, formData).pipe(
      catchError((error: HttpErrorResponse) => {
        console.error('Error uploading user image:', error);

        let errorMessage: string = UserService.MSG_UPLOAD_IMAGE_FAILED;

        if (error.status === 400) {
          errorMessage = extractHttpErrorMessage(error) || UserService.MSG_INVALID_FILE;
        } else if (error.status === 404) {
          errorMessage = UserService.MSG_USER_NOT_FOUND;
        } else if (error.status === 403) {
          errorMessage = HttpErrorMessages.NotAuthorized;
        } else if (error.status === 0) {
          this.connectivity.checkNow();
          errorMessage = UserService.MSG_NETWORK_UNAVAILABLE;
        } else {
          errorMessage = extractHttpErrorMessage(error) || errorMessage;
        }

        return throwError(() => new Error(errorMessage));
      }),
    );
  }

  public deleteUserImage(id: string): Observable<UserDto> {
    return this.http.delete<UserDto>(`${this.baseUrl}/${id}/images`).pipe(
      catchError((error: HttpErrorResponse) => {
        console.error('Error deleting user image:', error);

        let errorMessage: string = UserService.MSG_DELETE_IMAGE_FAILED;

        if (error.status === 404) {
          errorMessage = UserService.MSG_USER_OR_IMAGE_NOT_FOUND;
        } else if (error.status === 403) {
          errorMessage = HttpErrorMessages.NotAuthorized;
        } else if (error.status === 0) {
          this.connectivity.checkNow();
          errorMessage = UserService.MSG_NETWORK_UNAVAILABLE;
        } else {
          errorMessage = extractHttpErrorMessage(error) || errorMessage;
        }

        return throwError(() => new Error(errorMessage));
      }),
    );
  }

  private getErrorMessage(
    error: HttpErrorResponse,
    fallback: string,
    options?: { notFound?: string; forbidden?: string },
  ): string {
    if (error.status === 0) {
      this.connectivity.checkNow();
      return UserService.MSG_NETWORK_UNAVAILABLE;
    }

    const serverMessage = extractHttpErrorMessage(error);
    if (serverMessage) {
      return serverMessage;
    }

    if (error.status === 404 && options?.notFound) {
      return options.notFound;
    }
    if (error.status === 403 && options?.forbidden) {
      return options.forbidden;
    }

    return fallback;
  }
}
