import type { BadgeVariant } from '@shared/components/badge/badge';
import { orderNumberLabel } from '@shared/utils/order-number';
import { orderStatusLabel, orderStatusVariant } from '@shared/utils/order-status';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import {
  AlertService,
  AuthService,
  BranchService,
  CatalogCacheService,
  ConversationInboxService,
  InventoryService,
  KitchenService,
  OrderService,
  VoidRequestService,
  PromotionService,
  SignalRService,
} from '@core/services';
import {
  AvatarComponent,
  BadgeComponent,
  IconComponent,
  LineBreakdownComponent,
  OrderChatDrawerComponent,
  OrderReceiptComponent,
  PullToRefreshComponent,
  ReceiptData,
  RefundOrderDialogComponent,
  RejectOrderDialogComponent,
} from '@shared/components';
import { SeniorPwdSummaryComponent } from '@shared/components/senior-pwd-summary/senior-pwd-summary';
import {
  CartAddOnDto,
  CartBundleItemDto,
  CartItemDto,
  DiscountedProductItemDto,
  DiscountedProductPromotionDto,
  FulfillmentTypeEnum,
  HeldRejectStockOutcome,
  KitchenStateEnum,
  OrderDto,
  OrderRefundDto,
  OrderStockMovementDto,
  OrderSourceEnum,
  OrderStatusEnum,
  PaymentMethodEnum,
  PromotionTypeEnum,
  SYSTEM_CATALOG_IDS,
  VoidApprovalError,
  VoidOrderRequest,
  VoidRequestDto,
  VoidRequestStatus,
} from '@shared/models';
import {
  addOnsTotal,
  breakdownOfCartItem,
  findBestDiscount,
  formatPromoLabel,
  isBundleLine,
  LineBreakdown,
  lineTotal,
  promoDiscount,
  savedLineTotal,
  addMoney,
  sumAmounts,
  isCoveredLine,
  lineNetTotal,
  subtractMoney,
} from '@shared/calculations';
import { currentUserId } from '@core/services/tenant-context';
import { AppRoutes } from '@shared/constants/app-routes';
import { AddOnLabelsPipe } from '@shared/pipes';

@Component({
  selector: 'app-order-details',
  imports: [
    CommonModule,
    IconComponent,
    LineBreakdownComponent,
    AddOnLabelsPipe,
    SeniorPwdSummaryComponent,
    BadgeComponent,
    AvatarComponent,
    PullToRefreshComponent,
    OrderReceiptComponent,
    RefundOrderDialogComponent,
    RejectOrderDialogComponent,
    OrderChatDrawerComponent,
  ],
  templateUrl: './order-details.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderDetails implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly orderService = inject(OrderService);
  private readonly catalogCache = inject(CatalogCacheService);
  private readonly alertService = inject(AlertService);
  private readonly authService = inject(AuthService);
  private readonly promotionService = inject(PromotionService);
  private readonly inbox = inject(ConversationInboxService);
  private readonly inventoryService = inject(InventoryService);
  private readonly signalR = inject(SignalRService);
  private readonly kitchenService = inject(KitchenService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly branchService = inject(BranchService);
  private readonly voidRequestService = inject(VoidRequestService);

  protected readonly showChat = signal(false);
  /** Messages from the customer that no staff member has read yet, for the badge on the Chat button. */
  protected readonly chatUnread = computed(() => {
    const id = this.order()?.id;
    return id ? this.inbox.unreadFor(id) : 0;
  });

  protected readonly order = signal<OrderDto | null>(null);
  protected readonly isMarkingServed = signal(false);
  protected readonly productImageById = signal<Record<string, string | null>>({});
  protected readonly isLoading = signal(false);
  protected readonly isRefreshing = signal(false);
  protected readonly isDownloadingReceipt = signal(false);
  protected readonly isRefunding = signal(false);
  protected readonly showRefundModal = signal(false);
  protected readonly approvalRequired = signal(false);
  protected readonly approvalError = signal<string | null>(null);
  protected readonly isCancellingRequest = signal(false);
  protected readonly defaultNotReturnedLineIds = signal<string[]>([]);
  protected readonly stockMovements = signal<OrderStockMovementDto[]>([]);

  protected readonly showStockMovements = signal(false);

  protected readonly refundLines = computed(() =>
    this.stockLines().map((item) => ({
      id: item.id,
      name: item.productName,
      quantity: item.quantity,
    })),
  );

  protected readonly refundPaymentLabel = computed(() => {
    const method = this.order()?.paymentMethod;
    return method ? PaymentMethodEnum[method] : null;
  });

  protected readonly itemCount = computed(() => {
    const current = this.order();
    if (!current) {
      return 0;
    }

    const nonBundleCount = current.items
      .filter((item) => !item.bundlePromotionId)
      .reduce((sum, item) => sum + item.quantity, 0);
    const bundleCount = (current.bundlePromotions ?? []).reduce(
      (sum, bundle) => sum + bundle.quantity,
      0,
    );
    return nonBundleCount + bundleCount;
  });

  /** Placed by the customer through their ordering link (not by staff at the POS). */
  protected readonly isOnlineOrder = computed(
    () => this.order()?.source === OrderSourceEnum.CustomerLink,
  );
  protected readonly isAwaitingApproval = computed(
    () => this.order()?.status === OrderStatusEnum.PendingApproval,
  );
  /** An offline order held because its prices or the menu changed before it synced. Admins approve or reject it. */
  protected readonly isHeldForReview = computed(
    () => this.order()?.status === OrderStatusEnum.PendingReview,
  );
  protected readonly canReviewHeld = computed(
    () => this.isHeldForReview() && this.authService.canOverrideOrders(),
  );
  protected readonly reviewReasons = computed(() => {
    const details = this.order()?.reviewDetails ?? [];
    if (details.length > 0) {
      return details.filter((reason) => reason.severity === 'Hold').map((reason) => reason.text);
    }

    return (this.order()?.reviewReasons ?? '')
      .split('\n')
      .filter((reason) => reason.trim().length > 0);
  });
  protected readonly reviewNotes = computed(() =>
    (this.order()?.reviewDetails ?? []).filter((reason) => reason.severity === 'Note'),
  );
  protected readonly stockAfterRejecting = signal<HeldRejectStockOutcome>('none');
  protected readonly idFixes = signal<Record<string, { idNumber: string; customerName: string }>>(
    {},
  );
  protected readonly personsMissingId = computed(() =>
    this.canReviewHeld()
      ? (this.order()?.seniorPwdPersons ?? []).filter(
          (person) => !person.idNumber?.trim() || !person.customerName?.trim(),
        )
      : [],
  );
  protected readonly canDecide = computed(
    () => (this.isAwaitingApproval() && this.authService.canWriteOrders()) || this.canReviewHeld(),
  );
  protected readonly isDeciding = signal(false);
  protected readonly showRejectDialog = signal(false);
  protected readonly isDelivery = computed(
    () => this.order()?.fulfillmentType === FulfillmentTypeEnum.Delivery,
  );

  protected readonly canRefund = computed(
    () => this.order()?.status === OrderStatusEnum.Completed && this.authService.canWriteOrders(),
  );
  protected readonly pendingVoidRequest = computed(() => {
    const request = this.order()?.openVoidRequest;
    return request && request.status === VoidRequestStatus.Open ? request : null;
  });
  protected readonly currentUserId = currentUserId();
  protected readonly canReviewVoidRequest = computed(() => this.authService.canApproveVoids());
  protected readonly canOverride = computed(
    () => this.canRefund() && this.authService.canOverrideOrders(),
  );
  protected readonly isCompleted = computed(
    () => this.order()?.status === OrderStatusEnum.Completed,
  );
  protected readonly isRefunded = computed(() => this.order()?.status === OrderStatusEnum.Refunded);
  protected readonly isCancelled = computed(
    () => this.order()?.status === OrderStatusEnum.Cancelled,
  );
  protected readonly paymentTipsAmount = computed(() => this.order()?.tips ?? 0);
  protected readonly paymentChangeAmount = computed(() => this.order()?.changeAmount ?? 0);
  protected readonly paymentOrderTotal = computed(() => this.order()?.totalAmount ?? 0);
  protected readonly paymentAmountPaid = computed(() => {
    const current = this.order();
    if (!current) {
      return 0;
    }

    if (current.amountReceived !== null && current.amountReceived !== undefined) {
      return current.amountReceived;
    }

    return addMoney(this.paymentOrderTotal(), this.paymentTipsAmount());
  });
  protected readonly paymentTotalPaid = computed(() =>
    subtractMoney(this.paymentAmountPaid(), this.paymentChangeAmount()),
  );
  protected readonly discountedProductPromotions = signal<DiscountedProductPromotionDto[]>([]);
  protected readonly detailItems = computed<CartItemDto[]>(() => {
    const order = this.order();
    if (!order) {
      return [];
    }

    return this.mapOrderItemsToCartItems(order);
  });

  protected readonly seniorPwdPersons = computed(() => this.order()?.seniorPwdPersons ?? []);

  protected readonly paymentTotalDiscount = computed(() =>
    sumAmounts(this.detailItems().map((item) => item.promoDiscount ?? 0)),
  );

  protected refundGivenBack(refund: OrderRefundDto): number {
    return addMoney(refund.amount ?? 0, refund.tipsAmount ?? 0);
  }

  protected orderNumberText(order: OrderDto): string {
    return orderNumberLabel(order.orderNumber, order.branchCode, this.branchService.isMultiBranch());
  }

  protected readonly receiptData = computed<ReceiptData | null>(() => {
    const order = this.order();
    if (!order) {
      return null;
    }

    return {
      orderNumber: order.orderNumber,
      orderLabel: this.branchService.isMultiBranch() && order.branchCode ? orderNumberLabel(order.orderNumber, order.branchCode, true) : null,
      customerName: order.customerName || 'Walk-in customer',
      date: new Date(this.getOrderDate(order) || Date.now()).toLocaleString('en-PH', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }),
      status: order.status,
      items: this.detailItems(),
      specialInstructions: order.specialInstructions ?? null,
      totalAmount: order.totalAmount,
      paymentMethod: order.paymentMethod ?? null,
      amountReceived: order.amountReceived ?? null,
      changeAmount: order.changeAmount ?? null,
      tips: order.tips ?? null,
      seniorPwdPersons: order.seniorPwdPersons ?? null,
    };
  });

  // Only lines whose product took stock matter when refunding; an order without any skips the question.
  private readonly stockLines = computed(() => {
    const ids = new Set(this.order()?.stockLineIds ?? []);
    return (this.order()?.items ?? []).filter((item) => ids.has(item.id));
  });

  public ngOnInit(): void {
    // A notification or the envelope sends staff here with ?chat=open. The parameter is cleared once used, so the same
    // link works again the next time.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      if (params.get('chat') === 'open') {
        this.showChat.set(true);
        void this.router.navigate([], {
          queryParams: { chat: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      }
    });

    // Another cashier or the customer's link changed this order: show it as it is now, without a spinner.
    this.signalR.startStaffOrdersHub();
    this.destroyRef.onDestroy(() => this.signalR.stopStaffOrdersHub());
    this.signalR.orderChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((orderId) => {
      if (orderId === this.order()?.id) {
        this.loadOrder(true);
      }
    });

    this.loadCatalogImages();
    this.loadOrder();
    this.loadDiscountedProductPromotions();
  }

  protected canChat(): boolean {
    return this.authService.canReadChat();
  }

  protected openChat(): void {
    this.showChat.set(true);
  }

  protected closeChat(): void {
    this.showChat.set(false);
  }

  protected backToOrders(): void {
    this.router.navigateByUrl(AppRoutes.OrdersList);
  }

  protected filledIdFixes(): { discountId: string; idNumber: string; customerName: string }[] {
    return Object.entries(this.idFixes())
      .filter(([, fix]) => fix.idNumber.trim() && fix.customerName.trim())
      .map(([discountId, fix]) => ({
        discountId,
        idNumber: fix.idNumber.trim(),
        customerName: fix.customerName.trim(),
      }));
  }

  protected refresh(): void {
    this.isRefreshing.set(true);
    this.loadOrder();
  }

  protected async downloadOrderImage(receipt: OrderReceiptComponent): Promise<void> {
    this.isDownloadingReceipt.set(true);
    try {
      await receipt.generate();
    } finally {
      this.isDownloadingReceipt.set(false);
    }
  }

  protected openOverrideEditor(): void {
    const current = this.order();
    if (!current || !this.canOverride()) {
      return;
    }

    this.router.navigate([AppRoutes.OrderEditorById(current.id)], {
      queryParams: { override: 1 },
    });
  }

  protected openRefundModal(): void {
    if (!this.canRefund()) {
      return;
    }

    this.approvalRequired.set(false);
    this.approvalError.set(null);
    this.defaultNotReturnedLineIds.set([...this.defaultNotReturnedLines()]);
    this.showRefundModal.set(true);
  }

  protected dismissRefundModal(): void {
    this.showRefundModal.set(false);
  }

  protected voidRequestSent(request: VoidRequestDto): void {
    this.showRefundModal.set(false);
    this.order.update((current) => (current ? { ...current, openVoidRequest: request } : current));
    this.alertService.success('Request sent. A manager will see it under Needs attention.');
  }

  protected cancelVoidRequest(): void {
    const pending = this.pendingVoidRequest();
    if (!pending || this.isCancellingRequest()) {
      return;
    }

    this.isCancellingRequest.set(true);
    this.voidRequestService.cancel(pending.id).subscribe({
      next: () => {
        this.isCancellingRequest.set(false);
        this.order.update((current) => (current ? { ...current, openVoidRequest: null } : current));
        this.alertService.success('Request cancelled.');
      },
      error: (err: Error) => {
        this.isCancellingRequest.set(false);
        this.alertService.error(err.message);
      },
    });
  }

  protected reviewVoidRequest(): void {
    const pending = this.pendingVoidRequest();
    if (pending) {
      void this.router.navigate([AppRoutes.OrdersVoidRequests], { queryParams: { request: pending.id } });
    }
  }

  protected toggleStockMovements(): void {
    this.showStockMovements.update((open) => !open);
  }

  protected confirmRefund(request: VoidOrderRequest): void {
    const current = this.order();
    if (!current || !this.canRefund()) {
      return;
    }

    this.approvalError.set(null);
    this.isRefunding.set(true);
    this.orderService.voidOrder(current.id, request).subscribe({
      next: (updated) => {
        this.isRefunding.set(false);
        this.showRefundModal.set(false);
        this.order.set(updated);
        this.loadStockMovements(updated.id);
        this.alertService.success('Order has been refunded');
      },
      error: (err: Error) => {
        this.isRefunding.set(false);
        if (err instanceof VoidApprovalError) {
          this.showApprovalProblem(err);
          return;
        }

        this.alertService.error(err.message || this.alertService.getUpdateErrorMessage('order'));
      },
    });
  }

  private showApprovalProblem(err: VoidApprovalError): void {
    if (err.code === 'approval_required') {
      this.approvalRequired.set(true);
      this.alertService.error(err.message);
      return;
    }

    this.approvalError.set(err.message);
  }

  protected getStatusVariant(status?: OrderStatusEnum | null): BadgeVariant {
    return orderStatusVariant(status);
  }

  protected getStatusLabel(status?: OrderStatusEnum | null): string {
    return orderStatusLabel(status);
  }

  // --- orders waiting for approval ---

  protected approveOrder(): void {
    const current = this.order();
    if (!current || this.isDeciding() || !this.canDecide()) {
      return;
    }

    const held = this.isHeldForReview();
    this.isDeciding.set(true);
    const request$ = held
      ? this.orderService.approveHeldOrder(current.id, this.filledIdFixes())
      : this.orderService.approveOrder(current.id);
    request$.subscribe({
      next: (updated) => {
        this.isDeciding.set(false);
        this.order.set(updated);
        this.alertService.success(
          `Order #${current.orderNumber} ${held ? 'approved' : 'accepted'}.`,
        );
      },
      error: (err) => {
        this.isDeciding.set(false);
        this.alertService.error(err.message);
        // Someone else may have answered it already: show what the order really is now.
        this.refresh();
      },
    });
  }

  protected setIdFix(personId: string, field: 'idNumber' | 'customerName', value: string): void {
    const person = this.personsMissingId().find((p) => p.id === personId);
    this.idFixes.update((fixes) => ({
      ...fixes,
      [personId]: {
        idNumber: fixes[personId]?.idNumber ?? person?.idNumber ?? '',
        customerName: fixes[personId]?.customerName ?? person?.customerName ?? '',
        [field]: value,
      },
    }));
  }

  protected idFixValue(personId: string, field: 'idNumber' | 'customerName'): string {
    const person = this.personsMissingId().find((p) => p.id === personId);
    return this.idFixes()[personId]?.[field] ?? person?.[field] ?? '';
  }

  protected setStockAfterRejecting(value: string): void {
    this.stockAfterRejecting.set(value === 'waste' ? 'waste' : 'none');
  }

  protected askRejectOrder(): void {
    if (!this.isDeciding() && this.canDecide()) {
      this.showRejectDialog.set(true);
    }
  }

  protected cancelRejectOrder(): void {
    if (!this.isDeciding()) {
      this.showRejectDialog.set(false);
    }
  }

  protected confirmRejectOrder(reason: string): void {
    const current = this.order();
    if (!current || this.isDeciding() || !this.canDecide()) {
      return;
    }

    this.isDeciding.set(true);
    const request$ = this.isHeldForReview()
      ? this.orderService.rejectHeldOrder(current.id, reason, this.stockAfterRejecting())
      : this.orderService.rejectOrder(current.id, reason);
    request$.subscribe({
      next: (updated) => {
        this.isDeciding.set(false);
        this.showRejectDialog.set(false);
        this.order.set(updated);
        this.alertService.success(`Order #${current.orderNumber} rejected.`);
      },
      error: (err) => {
        this.isDeciding.set(false);
        this.showRejectDialog.set(false);
        this.alertService.error(err.message);
        this.refresh();
      },
    });
  }

  protected getPaymentMethodLabel(method?: PaymentMethodEnum | null): string {
    if (method === PaymentMethodEnum.Cash) {
      return 'Cash';
    }

    if (method === PaymentMethodEnum.GCash) {
      return 'GCash';
    }

    return 'N/A';
  }

  protected getOrderDate(order: OrderDto): string {
    return order.createdAt || order.updatedAt || '';
  }

  protected getOrderItemTotal(item: OrderDto['items'][number]): number {
    return savedLineTotal(item);
  }

  protected isCovered(item: CartItemDto): boolean {
    return isCoveredLine(item);
  }

  protected getItemTotal(item: CartItemDto): number {
    return isBundleLine(item) ? lineTotal(item) : breakdownOfCartItem(item).total;
  }

  protected getItemNetTotal(item: CartItemDto): number {
    return lineNetTotal(this.getItemTotal(item), item.seniorPwdReduction ?? 0);
  }

  protected getBreakdown(item: CartItemDto): LineBreakdown {
    return breakdownOfCartItem(item);
  }

  protected getBundleChildTotalQuantity(
    bundleLine: CartItemDto,
    bundleItem: CartBundleItemDto,
  ): number {
    if (bundleLine.bundlePromotionTypeId === PromotionTypeEnum.MixMatch) {
      return Math.max(1, bundleItem.qty);
    }

    return Math.max(1, bundleLine.qty) * Math.max(1, bundleItem.qty);
  }

  protected getBundleChildDisplayRows(
    bundleLine: CartItemDto,
    bundleItem: CartBundleItemDto,
  ): number[] {
    const total = Math.max(1, bundleItem.qty);
    return Array.from({ length: total }, (_, index) => index);
  }

  protected getSortedBundleItems(item: CartItemDto): CartBundleItemDto[] {
    return [...(item.bundleItems ?? [])].sort((a, b) =>
      this.normalizeSortLabel(a.name).localeCompare(this.normalizeSortLabel(b.name)),
    );
  }

  protected getProductImage(productId: string): string | null {
    return this.productImageById()[productId] ?? null;
  }

  private async loadCatalogImages(): Promise<void> {
    await this.catalogCache.load();
    const map: Record<string, string | null> = {};
    for (const product of this.catalogCache.products()) {
      map[product.id] = product.imageUrl ?? null;
    }
    this.productImageById.set(map);
  }

  private loadDiscountedProductPromotions(): void {
    this.promotionService.getActiveDiscountedProductPromotions().subscribe({
      next: (promos) => this.discountedProductPromotions.set(promos),
      error: () => this.discountedProductPromotions.set([]),
    });
  }

  private mapOrderItemsToCartItems(order: OrderDto): CartItemDto[] {
    const toAddOns = (item: OrderDto['items'][number]): CartAddOnDto[] => {
      const expanded: CartAddOnDto[] = [];
      for (const addOn of item.addOns) {
        const addOnType = this.getAddOnTypeForOwner(item.productId, addOn.productId);

        for (let i = 0; i < addOn.quantity; i++) {
          expanded.push({
            addOnId: addOn.productId,
            name: addOn.productName,
            price: addOn.price ?? 0,
            addOnType,
          });
        }
      }

      return expanded;
    };

    const bundleMetaByPromotionId = new Map(
      (order.bundlePromotions ?? []).map((bundle) => [bundle.promotionId, bundle]),
    );
    const groupedBundleItems = new Map<
      string,
      {
        productId: string;
        productName: string;
        qty: number;
        price: number;
        addOns: CartAddOnDto[];
        specialInstructions?: string | null;
      }[]
    >();
    const regularItems: CartItemDto[] = [];

    // A limited promotion marks the lines it covers, so the other lines of a waiting order are not guessed.
    const hasReservedDiscount = order.items.some((line) => !!line.discountPromotionId);

    for (const item of order.items) {
      if (item.bundlePromotionId) {
        const current = groupedBundleItems.get(item.bundlePromotionId) ?? [];
        current.push({
          productId: item.productId,
          productName: item.productName,
          qty: item.quantity,
          price: item.price ?? 0,
          addOns: toAddOns(item),
          specialInstructions: item.specialInstructions ?? null,
        });
        groupedBundleItems.set(item.bundlePromotionId, current);
        continue;
      }

      const cartItem: CartItemDto = {
        productId: item.productId,
        name: item.productName,
        price: item.price ?? 0,
        qty: item.quantity,
        imageUrl: this.getProductImage(item.productId),
        addOns: toAddOns(item),
        specialInstructions: item.specialInstructions ?? null,
      };
      const personIndex = item.seniorPwdPersonId
        ? (order.seniorPwdPersons ?? []).findIndex((person) => person.id === item.seniorPwdPersonId)
        : -1;
      if (personIndex >= 0) {
        cartItem.seniorPwdPersonIndex = personIndex;
        cartItem.seniorPwdReduction = sumAmounts([
          item.seniorPwdVatExempt ?? 0,
          item.seniorPwdDiscount ?? 0,
        ]);
      }
      if (item.originalPrice != null) {
        // The promotion was captured with the line, so show exactly what was applied.
        const discount = promoDiscount(item.originalPrice, cartItem.price, cartItem.qty);
        cartItem.originalPrice = item.originalPrice;
        cartItem.promoLabel = item.promoLabel ?? null;
        cartItem.promoDiscount = discount > 0 ? discount : null;
      } else if (
        !this.isFinalized(order.status) &&
        (!hasReservedDiscount || !!item.discountPromotionId)
      ) {
        // A waiting order has no stored prices yet, so show the promotion it will get from the promotions active today.
        // A finished order with no stored promotion (saved before promotions were recorded) shows none: guessing from
        // today's promotions would invent a discount that was never given.
        const promo = this.getBestDiscountedPromo(cartItem);
        if (promo) {
          const discount = promoDiscount(cartItem.price, promo.price, promo.quantity);
          cartItem.originalPrice = cartItem.price;
          cartItem.promoLabel = formatPromoLabel(
            promo.rule,
            cartItem.price,
            addOnsTotal(cartItem.addOns),
          );
          cartItem.promoDiscount = discount > 0 ? discount : null;
        }
      }
      regularItems.push(cartItem);
    }

    const bundleLines: CartItemDto[] = [];
    for (const [promotionId, items] of groupedBundleItems.entries()) {
      const bundleMeta = bundleMetaByPromotionId.get(promotionId);
      const bundleType =
        this.catalogCache.bundlePromotions().find((promo) => promo.id === promotionId)?.typeId ??
        null;
      const bundleQty = Math.max(1, bundleMeta?.quantity ?? 1);
      const bundleItems: CartBundleItemDto[] = items
        .map((bundleItem) => ({
          productId: bundleItem.productId,
          name: bundleItem.productName,
          price: bundleItem.price,
          qty:
            bundleType === PromotionTypeEnum.MixMatch
              ? Math.max(1, bundleItem.qty)
              : Math.max(1, Math.round(bundleItem.qty / bundleQty)),
          imageUrl: this.getProductImage(bundleItem.productId),
          addOns: bundleItem.addOns.length > 0 ? bundleItem.addOns : undefined,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      bundleLines.push({
        productId: promotionId,
        name: bundleMeta?.promotionName ?? 'Bundle',
        price: bundleMeta?.unitPrice ?? 0,
        qty: bundleQty,
        imageUrl: null,
        specialInstructions:
          items.find((x) => (x.specialInstructions ?? '').trim().length > 0)?.specialInstructions ??
          null,
        bundlePromotionId: promotionId,
        bundlePromotionName: bundleMeta?.promotionName ?? 'Bundle',
        bundlePromotionTypeId: bundleType,
        bundleItems,
      });
    }

    return [...regularItems, ...bundleLines];
  }

  /** Completed, cancelled and refunded orders have their prices (and any promotion) stored with them. */
  private isFinalized(status: OrderStatusEnum | undefined): boolean {
    return (
      status === OrderStatusEnum.Completed ||
      status === OrderStatusEnum.Cancelled ||
      status === OrderStatusEnum.Refunded
    );
  }

  private getBestDiscountedPromo(
    item: CartItemDto,
  ): { rule: DiscountedProductItemDto; price: number; quantity: number } | null {
    if (item.bundleItems?.length || item.bundlePromotionId) {
      return null;
    }

    const rules = this.discountedProductPromotions()
      .flatMap((promo) =>
        promo.items.map((entry) => ({
          ...entry,
          maxPerOrder: promo.schedule?.maxPerOrder ?? null,
        })),
      )
      .filter((entry) => entry.productId === item.productId);
    if (rules.length === 0) {
      return null;
    }

    const best = findBestDiscount(
      item.price,
      (item.addOns ?? []).map((addOn) => addOn.addOnId),
      rules,
      Math.max(1, item.qty),
    );
    return best ? { rule: best.rule, price: best.price, quantity: best.quantity } : null;
  }

  private getAddOnTypeForOwner(ownerProductId: string, addOnProductId: string): number | undefined {
    const groups = this.catalogCache.getAddOnsForProduct(ownerProductId);

    for (const group of groups) {
      if (group.options.some((option) => option.id === addOnProductId)) {
        return group.type;
      }
    }

    return undefined;
  }

  private normalizeSortLabel(value: string): string {
    return value
      .replace(/^\s*\d+\s*x\s+/i, '')
      .trim()
      .toLowerCase();
  }

  protected canReadStock(): boolean {
    return this.authService.canReadStockMovements();
  }

  // A made drink cannot go back on the shelf, so only retail goods default to returned.
  private defaultNotReturnedLines(): ReadonlySet<string> {
    const retailIds = new Set(
      this.catalogCache
        .products()
        .filter((product) => product.subCategory === SYSTEM_CATALOG_IDS.retailSubCategory)
        .map((product) => product.id),
    );
    const items = this.stockLines();
    return new Set(items.filter((item) => !retailIds.has(item.productId)).map((item) => item.id));
  }

  private loadStockMovements(orderId: string): void {
    if (!this.canReadStock()) {
      return;
    }

    this.inventoryService.getOrderStockMovements(orderId).subscribe({
      next: (movements) => this.stockMovements.set(movements),
      error: () => this.stockMovements.set([]),
    });
  }

  protected kitchenChipLabel(order: OrderDto): string | null {
    switch (order.kitchenStatus) {
      case KitchenStateEnum.New:
        return order.status === OrderStatusEnum.Refunded ? null : 'Kitchen: new';
      case KitchenStateEnum.Preparing:
        return 'Kitchen: making';
      case KitchenStateEnum.Ready:
        return 'Kitchen: ready';
      case KitchenStateEnum.Served:
        return 'Served';
      default:
        return null;
    }
  }

  protected canMarkServed(order: OrderDto): boolean {
    return (
      order.status !== OrderStatusEnum.Refunded &&
      order.kitchenStatus != null &&
      order.kitchenStatus < KitchenStateEnum.Served &&
      this.authService.canUpdateKitchen()
    );
  }

  protected markServed(order: OrderDto): void {
    if (order.kitchenStatus == null) {
      return;
    }

    this.isMarkingServed.set(true);
    this.kitchenService
      .move(order.id, { to: KitchenStateEnum.Served, from: order.kitchenStatus })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isMarkingServed.set(false);
          this.loadOrder(true);
        },
        error: (err: Error) => {
          this.isMarkingServed.set(false);
          this.alertService.error(err.message);
        },
      });
  }

  private loadOrder(silent = false): void {
    const orderId = this.route.snapshot.paramMap.get('id');
    if (!orderId) {
      this.alertService.error('Order not found.');
      this.router.navigateByUrl(AppRoutes.OrdersList);
      return;
    }

    if (!silent) {
      this.isLoading.set(true);
    }
    this.orderService.getOrder(orderId).subscribe({
      next: (order) => {
        if (this.branchService.switchForRecord(order.branchId)) {
          return;
        }

        this.order.set(order);
        this.isLoading.set(false);
        this.isRefreshing.set(false);
        this.loadStockMovements(order.id);
      },
      error: (err: Error) => {
        if (silent) {
          return;
        }
        this.alertService.error(err.message || this.alertService.getLoadErrorMessage('order'));
        this.isLoading.set(false);
        this.isRefreshing.set(false);
      },
    });
  }
}
