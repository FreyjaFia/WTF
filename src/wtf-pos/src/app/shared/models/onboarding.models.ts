import { OnboardingStepKey, OnboardingStepState } from '@shared/calculations/onboarding-rules';

export type StarterMenuChoice = 'blank' | 'coffee';

export type StarterMenuState = 'none' | StarterMenuChoice;

export interface OnboardingStepDto {
  key: OnboardingStepKey;
  required: boolean;
  state: OnboardingStepState;
}

export interface StarterPreviewDto {
  categoryCount: number;
  productCount: number;
  sampleNames: string[];
}

export interface OnboardingDto {
  visible: boolean;
  wizardCompleted: boolean;
  dismissed: boolean;
  percent: number;
  isComplete: boolean;
  starterMenu: StarterMenuState;
  hiddenProductCount: number;
  starterPreview: StarterPreviewDto;
  steps: OnboardingStepDto[];
}

export interface InvitePageDto {
  shopName: string;
  ownerFirstName: string;
  username: string;
  expiresAt: string;
  logoUrl: string | null;
  primaryColor: string;
  supportContact: string | null;
}

export interface AcceptInviteRequest {
  password: string;
}
