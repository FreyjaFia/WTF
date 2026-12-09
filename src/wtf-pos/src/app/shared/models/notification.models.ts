export type NotificationSeverity = 'Info' | 'Warning' | 'Critical';

export interface NotificationDto {
  id: string;
  kind: string;
  severity: NotificationSeverity;
  title: string;
  body: string;
  path: string | null;
  subjectId: string | null;
  createdAt: string;
  isRead: boolean;
  reminderCount: number;
  branchId?: string | null;
}

export interface NotificationCountsDto {
  unreadCount: number;
  unreadByKind: Record<string, number>;
}

export interface NotificationListDto extends NotificationCountsDto {
  items: NotificationDto[];
  totalCount: number;
}

export const NotificationKinds = {
  StockAlert: 'StockAlert',
  WasteReview: 'WasteReview',
  Subscription: 'Subscription',
  HeldOrderReview: 'HeldOrderReview',
  OrderCreated: 'OrderCreated',
  VoidRequested: 'VoidRequested',
  VoidDecided: 'VoidDecided',
  OnlineOrder: 'OnlineOrder',
  OrderStatus: 'OrderStatus',
  OrderReady: 'OrderReady',
  OrderMessage: 'OrderMessage',
  KitchenTicket: 'KitchenTicket',
  KitchenChange: 'KitchenChange',
  KitchenStop: 'KitchenStop',
} as const;

export const NOTIFICATION_KIND_LABELS: Record<string, string> = {
  StockAlert: 'Stock',
  WasteReview: 'Waste',
  Subscription: 'Subscription',
  HeldOrderReview: 'Held orders',
  OrderCreated: 'New orders',
  VoidRequested: 'Void requests',
  VoidDecided: 'Void decisions',
  OnlineOrder: 'Online orders',
  OrderStatus: 'Order updates',
  OrderReady: 'Ready',
  OrderMessage: 'Chat',
  KitchenTicket: 'Kitchen',
  KitchenChange: 'Ticket changes',
  KitchenStop: 'Stop making',
};

export interface AlertGroupDto {
  key: string;
  label: string;
  description: string;
  canMute: boolean;
  muted: boolean;
}
