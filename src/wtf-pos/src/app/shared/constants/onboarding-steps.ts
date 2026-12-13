import { OnboardingStepKey } from '@shared/calculations/onboarding-rules';
import { AppRoutes } from './app-routes';

export interface OnboardingStepInfo {
  readonly label: string;
  readonly hint: string;
  readonly doneHint: string;
  readonly icon: string;
  readonly action: string;
  readonly route: string;
}

// Labels, hints and links for each Getting started row live here only; the API sends keys and states.
export const ONBOARDING_STEPS: Readonly<Record<OnboardingStepKey, OnboardingStepInfo>> = {
  'shop-details': {
    label: 'Add your shop details',
    hint: 'Your phone and address go on receipts.',
    doneHint: 'Phone and address saved.',
    icon: 'icon-storefront',
    action: 'Add details',
    route: AppRoutes.ManagementShopBranding,
  },
  menu: {
    label: 'Set up your menu',
    hint: 'Add products, or publish the starter menu.',
    doneHint: 'Your menu is ready to sell.',
    icon: 'icon-coffee',
    action: 'Open products',
    route: AppRoutes.ManagementProducts,
  },
  staff: {
    label: 'Add your staff',
    hint: 'Give your cashier their own sign-in.',
    doneHint: 'Your team can sign in.',
    icon: 'icon-people',
    action: 'Add staff',
    route: AppRoutes.ManagementUsers,
  },
  'first-order': {
    label: 'Take your first order',
    hint: 'Ring up a sale on New Order.',
    doneHint: 'Your first order is in.',
    icon: 'icon-cart',
    action: 'New order',
    route: AppRoutes.OrdersEditor,
  },
  logo: {
    label: 'Add your logo',
    hint: 'Optional. It shows on receipts and the customer page.',
    doneHint: 'Logo saved.',
    icon: 'icon-palette',
    action: 'Add logo',
    route: AppRoutes.ManagementShopBranding,
  },
  branches: {
    label: 'Add another branch',
    hint: 'Optional. Run more than one location.',
    doneHint: 'Your branches are set up.',
    icon: 'icon-setup',
    action: 'Open branches',
    route: AppRoutes.ManagementBranches,
  },
};

export const ONBOARDING_STEP_STATE_LABELS = {
  todo: 'To do',
  done: 'Done',
  skipped: 'Skipped',
} as const;
