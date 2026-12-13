export interface PlatformTenantDto {
  id: string;
  name: string;
  slug: string;
  status: number;
  statusName: string;
  createdAt: string;
  userCount: number;
  orderCount: number;
  lastOrderAt: string | null;
  planName?: string | null;
  periodEnd?: string | null;
  warning?: string | null;
}

export interface PlatformTenantUserDto {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  role: string;
  isActive: boolean;
}

export interface CreateTenantRequest {
  name: string;
  slug: string;
  ownerFirstName: string;
  ownerLastName: string;
  ownerUsername: string;
  isTrial: boolean;
  planCode: string;
  sendInvite?: boolean;
}

export interface CreatedTenantDto {
  tenant: PlatformTenantDto;
  ownerUsername: string;
  temporaryPassword: string;
  inviteToken?: string | null;
  inviteExpiresAt?: string | null;
}

export interface PasswordResetDto {
  username: string;
  temporaryPassword: string;
}

export interface ImpersonationDto {
  accessToken: string;
  expiresAt: string;
  username: string;
  tenantName: string;
  readOnly: boolean;
}

export interface ImpersonationInfo {
  expiresAt: string;
  username: string;
  tenantName: string;
  readOnly: boolean;
}

export interface DeletionPreviewDto {
  tenantId: string;
  slug: string;
  status: number;
  rowCounts: Record<string, number>;
}

export interface PlatformAuditLogDto {
  id: string;
  username: string | null;
  action: string;
  tenantId: string | null;
  details: string | null;
  ipAddress: string | null;
  timestamp: string;
}

export const PLATFORM_STATUS = {
  Trial: 1,
  Active: 2,
  Suspended: 3,
  Cancelled: 4,
} as const;

export type InviteState = 'none' | 'open' | 'accepted' | 'expired' | 'revoked';

export interface PlatformInviteDto {
  token: string;
  expiresAt: string;
  username: string;
}

export interface PlatformOnboardingRowDto {
  tenantId: string;
  name: string;
  slug: string;
  planName: string | null;
  status: number;
  statusName: string;
  createdAt: string;
  percent: number;
  wizardCompleted: boolean;
  starterMenu: 'none' | 'blank' | 'coffee';
  shopDetails: boolean;
  menu: boolean;
  staff: boolean;
  firstOrder: boolean;
  firstOrderAt: string | null;
  daysToFirstOrder: number | null;
  daysSinceCreated: number;
  stuck: boolean;
  inviteState: InviteState;
  inviteExpiresAt: string | null;
  ownerUsername: string | null;
}
