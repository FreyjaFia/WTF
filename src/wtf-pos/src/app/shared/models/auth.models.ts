export interface LoginDto {
  accessToken: string;
  expiresAt: Date;
  refreshToken: string;
}

export interface MeDto {
  firstName: string;
  lastName: string;
  imageUrl?: string | null;
}

export class LoginLockedError extends Error {
  public constructor(
    message: string,
    public readonly retryAfterSeconds: number,
    public readonly accountLocked: boolean,
  ) {
    super(message);
    this.name = 'LoginLockedError';
  }
}
