import {
  customerDisplayName,
  groupAddOns,
  isPromotionActiveInUserTimezone,
  nameParts,
  normalizeSortLabel,
  paymentMethodLabel,
} from './order-editor-helpers';
import {
  BundlePromotionSelection,
  bundleCartItems,
  mixMatchOptionGroups,
  mixMatchSelectionFromAddonSelection,
  preselectedMixMatchOptions,
} from './order-editor-bundles';
import type { BadgeVariant } from '@shared/components/badge/badge';
import { orderStatusLabel, orderStatusVariant } from '@shared/utils/order-status';
import { OrderEditorAddress } from './order-editor-address';
import { seniorPwdBlockedReasonOf } from './order-editor-senior-pwd';
import { OrderEditorSeniorPwd } from './order-editor-senior-pwd-state';
import { SeniorPwdDialogComponent } from '../senior-pwd-dialog/senior-pwd-dialog';
import { joinName } from '@shared/utils/person-name';
import { CommonModule } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  effect,
  untracked,
  inject,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import {
  AlertService,
  AuthService,
  CartPersistenceService,
  CatalogCacheService,
  CatalogLookupService,
  ConnectivityService,
  ConversationInboxService,
  CustomerService,
  ModalStackService,
  OfflineOrderService,
  OrderService,
  VoidRequestService,
  PlanStore,
  ProductService,
  PromotionService,
  StockLimitsService,
} from '@core/services';
import { BranchService } from '@core/services/branch.service';
import type { CustomerDropdownOption, ReceiptData } from '@shared/components';
import {
  AddonSelectorComponent,
  AvatarComponent,
  BadgeComponent,
  CartDrawerComponent,
  CustomerDropdownComponent,
  IconComponent,
  LineBreakdownComponent,
  OrderChatDrawerComponent,
  OrderReceiptComponent,
  PullToRefreshComponent,
  RefundOrderDialogComponent,
  SearchInputComponent,
} from '@shared/components';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog';
import { EmptyMenuStateComponent } from '@shared/components/empty-menu-state/empty-menu-state';
import { SeniorPwdSummaryComponent } from '@shared/components/senior-pwd-summary/senior-pwd-summary';
import {
  CartAddOnDto,
  CartBundleItemDto,
  CartItemDto,
  CreateOrderCommand,
  CustomerDto,
  OrderBundlePromotionRequestDto,
  OrderDto,
  OrderItemRequestDto,
  FulfillmentTypeEnum,
  OrderSourceEnum,
  OrderStatusEnum,
  PaymentMethodEnum,
  ProductDto,
  FixedBundlePromotionDto,
  MixMatchPromotionDto,
  DiscountedProductItemDto,
  DiscountedProductPromotionDto,
  PromotionListItemDto,
  PromotionTypeEnum,
  UpdateOrderCommand,
  VoidApprovalError,
  VoidOrderRequest,
  VoidRequestDto,
  VoidRequestStatus,
  formatSubCategoryName,
  SYSTEM_CATALOG_IDS,
} from '@shared/models';
import {
  addOnsTotal,
  allocateDiscounts,
  buildLineBreakdown,
  DiscountMatch,
  DiscountRule,
  discountedLineTotal,
  findBestDiscount,
  LineDiscount,
  buildDeals,
  Deal,
  formatPromoLabel,
  LineBreakdown,
  lineUnitSubtotal,
  usesLeft,
  addMoney,
  promoDiscount,
  StockCartLine,
  stockShortfalls,
  cartTotalAfterSeniorPwd,
  isCoveredLine,
  lineNetTotal,
} from '@shared/calculations';
import { AppRoutes } from '@shared/constants/app-routes';
import { AddOnLabelsPipe } from '@shared/pipes';
import { debounceTime, forkJoin, of, switchMap } from 'rxjs';

type CartDiscountRule = DiscountedProductItemDto & DiscountRule;
import { CheckoutModal } from '../checkout-modal/checkout-modal';

type CatalogScrollTab = number | 'bundles';

const PICK_BRANCH_MESSAGE = 'Pick a branch to sell from.';

@Component({
  selector: 'app-order-editor',
  imports: [
    CommonModule,
    ReactiveFormsModule,
    FormsModule,
    IconComponent,
    LineBreakdownComponent,
    AddOnLabelsPipe,
    SeniorPwdSummaryComponent,
    CheckoutModal,
    CartDrawerComponent,
    CustomerDropdownComponent,
    AddonSelectorComponent,
    AvatarComponent,
    BadgeComponent,
    PullToRefreshComponent,
    OrderChatDrawerComponent,
    OrderReceiptComponent,
    SearchInputComponent,
    ConfirmDialogComponent,
    RefundOrderDialogComponent,
    SeniorPwdDialogComponent,
    EmptyMenuStateComponent,
  ],
  templateUrl: './order-editor.html',
})
export class OrderEditor implements OnInit, OnDestroy {
  private readonly checkoutModal = viewChild.required(CheckoutModal);
  private readonly addonSelector = viewChild.required(AddonSelectorComponent);
  private readonly orderReceipt = viewChild.required(OrderReceiptComponent);
  private readonly productService = inject(ProductService);
  private readonly promotionService = inject(PromotionService);
  private readonly orderService = inject(OrderService);
  private readonly voidRequestService = inject(VoidRequestService);
  private readonly customerService = inject(CustomerService);
  private readonly authService = inject(AuthService);
  private readonly planStore = inject(PlanStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly alertService = inject(AlertService);
  private readonly modalStack = inject(ModalStackService);
  private readonly catalogCache = inject(CatalogCacheService);
  private readonly lookups = inject(CatalogLookupService);
  private readonly cartPersistence = inject(CartPersistenceService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly stockLimits = inject(StockLimitsService);
  private readonly offlineOrder = inject(OfflineOrderService);
  protected readonly branchService = inject(BranchService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly conversationInbox = inject(ConversationInboxService);
  private readonly destroyRef = inject(DestroyRef);

  // Order-level special instructions state
  public readonly orderSpecialInstructions = signal('');
  protected readonly showOrderSpecialInstructions = signal(false);

  // Abandon order guard
  protected readonly showAbandonModal = signal(false);

  // Cancel order
  protected readonly showCancelOrderModal = signal(false);
  protected readonly approvalRequired = signal(false);
  protected readonly approvalError = signal<string | null>(null);
  protected readonly isCancellingRequest = signal(false);
  protected readonly isOverrideMode = signal(false);
  protected readonly showOverrideModal = signal(false);
  protected readonly overrideReason = signal('');
  protected readonly showOverrideReasonError = signal(false);
  protected readonly showCustomerModal = signal(false);
  protected readonly customerModalMode = signal<'existing' | 'new'>('existing');
  protected readonly draftCustomerId = signal<string | null>(null);
  protected readonly draftAddress = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(150)],
  });
  protected readonly isCreatingCustomer = signal(false);
  protected readonly isSavingOrder = signal(false);
  protected readonly isCancellingOrder = signal(false);
  protected readonly isSavingOrderDraft = computed(
    () => this.isSavingOrder() && this.activeOrderAction() === 'save',
  );
  protected readonly isCheckingOut = computed(
    () => this.isSavingOrder() && this.activeOrderAction() === 'checkout',
  );
  protected readonly isOrderRequestBusy = computed(
    () => this.isSavingOrder() || this.isCancellingOrder(),
  );
  protected readonly isCartCollapsed = signal(false);
  protected readonly quickPayProgress = signal(0);
  protected readonly isQuickPayHolding = signal(false);
  protected readonly isRailTriggerHovering = signal(false);
  protected readonly showMobileCart = signal(false);
  protected readonly cartDragY = signal(0);
  protected readonly isCartDragging = signal(false);
  protected readonly isRefreshing = signal(false);
  protected readonly isDownloadingReceipt = signal(false);
  protected readonly isAndroidPlatform = Capacitor.getPlatform() === 'android';

  protected readonly createCustomerForm = new FormGroup({
    firstName: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    address: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(150)] }),
  });

  protected readonly filterForm = new FormGroup({
    searchTerm: new FormControl(''),
  });

  protected readonly activeCatalogTab = signal<'products' | 'bundles'>('products');
  protected readonly activeSubCategoryTab = signal<number>(0);
  protected readonly subCategoryTabs = computed(() =>
    this.lookups
      .activeSubCategories()
      .map((subCategory) => ({ id: subCategory.id, label: formatSubCategoryName(subCategory.name) })),
  );
  protected readonly cart = signal<CartItemDto[]>([]);
  protected readonly vatRegistered = computed(() => this.catalogCache.shopSettings().vatRegistered);
  protected readonly canApplySeniorPwd = computed(
    () =>
      this.catalogCache.shopSettings().seniorPwdEnabled &&
      this.authService.canApplySeniorPwd() &&
      this.canManageOrderActions() &&
      !this.isReadOnly() &&
      this.cart().length > 0,
  );
  protected readonly seniorPwd = new OrderEditorSeniorPwd({
    cart: this.cart,
    vatRegistered: this.vatRegistered,
    canApply: () => this.canApplySeniorPwd(),
    isBusy: () => this.isOrderRequestBusy(),
    blockedReasonOf: (line) => this.seniorPwdBlockedReason(line),
  });
  protected readonly customers = signal<CustomerDto[]>([]);
  protected readonly products = signal<ProductDto[]>([]);
  protected readonly productsCache = signal<ProductDto[]>([]);

  protected readonly bundlePromotions = signal<PromotionListItemDto[]>([]);
  protected readonly discountedProductPromotions = signal<DiscountedProductPromotionDto[]>([]);
  protected readonly isLoadingPromotions = signal(false);
  protected readonly isLoadingDiscountedPromotions = signal(false);
  protected readonly selectedCustomerId = signal<string | null>(null);
  protected readonly orderAddress = new OrderEditorAddress();
  protected readonly isLoadingCustomers = signal(false);
  protected readonly isLoading = signal(false);
  protected readonly isEditMode = signal(false);
  protected readonly isOfflineEditMode = signal(false);
  protected readonly offlineOrderStatus = signal<OrderStatusEnum | null>(null);
  protected readonly showDiscardOrderModal = signal(false);
  protected readonly currentOrder = signal<OrderDto | null>(null);
  protected readonly pendingVoidRequest = computed(() => {
    const request = this.currentOrder()?.openVoidRequest;
    return request && request.status === VoidRequestStatus.Open ? request : null;
  });

  protected offlineLocalId: string | null = null;

  protected readonly isCompleted = computed(() => {
    const order = this.currentOrder();
    return order?.status === OrderStatusEnum.Completed;
  });

  protected readonly isCancelled = computed(() => {
    const order = this.currentOrder();
    return order?.status === OrderStatusEnum.Cancelled;
  });

  protected readonly isRefunded = computed(() => {
    const order = this.currentOrder();
    return order?.status === OrderStatusEnum.Refunded;
  });

  protected readonly isOfflineCompleted = computed(
    () => this.isOfflineEditMode() && this.offlineOrderStatus() === OrderStatusEnum.Completed,
  );

  protected readonly isReadOnly = computed(
    () =>
      (this.isCompleted() && !this.isOverrideMode()) ||
      this.isCancelled() ||
      this.isRefunded() ||
      this.isOfflineCompleted(),
  );
  // What the cart cannot get from items that block sales when they run short. Open orders take no stock until they
  // complete, and an Admin's correction is judged by the server on the net change, so neither is checked here.
  protected readonly stockMessages = computed(() => {
    if (this.isOverrideMode() || this.isReadOnly() || !this.stockLimits.hasBlockingItems()) {
      return [];
    }

    const items = new Map(this.stockLimits.items().map((item) => [item.id, item]));
    return stockShortfalls(this.buildStockCartLines(), this.stockLimits.links(),
      this.stockLimits.items(),
      this.stockLimits.sizeAmounts(),
    ).map(
      (shortfall) => {
        const item = items.get(shortfall.itemId);
        const unit = item?.unitName ? ` ${item.unitName}` : '';
        return {
          itemId: shortfall.itemId,
          lineKeys: shortfall.lineKeys,
          text: `${item?.name ?? 'This item'}: ${Math.max(0, shortfall.balance)}${unit} left, needs ${shortfall.needed}${unit}`,
        };
      },
    );
  });

  // While offline the balance may be old and an offline sale is honored when it syncs, so it only warns.
  protected readonly stockBlocksCheckout = computed(
    () => this.connectivity.isOnline() && this.stockMessages().length > 0,
  );
  protected readonly stockLastUpdated = computed(() => {
    const asOf = this.stockLimits.asOf();
    if (!asOf || this.connectivity.isOnline()) {
      return null;
    }

    const date = new Date(asOf);
    return Number.isNaN(date.getTime())
      ? null
      : date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  });
  protected readonly paymentTipsAmount = computed(() => this.currentOrder()?.tips ?? 0);
  protected readonly paymentChangeAmount = computed(() => this.currentOrder()?.changeAmount ?? 0);
  protected readonly paymentOrderTotal = computed(
    () => this.currentOrder()?.totalAmount ?? this.totalPrice(),
  );
  protected readonly receiptTotalAmount = computed(() => {
    const order = this.currentOrder();
    const status = this.offlineOrderStatus() ?? order?.status ?? OrderStatusEnum.Pending;

    if (status === OrderStatusEnum.Pending) {
      return this.totalPrice();
    }

    return order?.totalAmount ?? this.totalPrice();
  });
  protected readonly paymentAmountPaid = computed(() => {
    const order = this.currentOrder();
    if (!order) {
      return 0;
    }

    if (order.amountReceived !== null && order.amountReceived !== undefined) {
      return order.amountReceived;
    }

    // For non-cash payments where amountReceived may be omitted, infer from total + tips.
    return addMoney(this.paymentOrderTotal(), this.paymentTipsAmount());
  });
  protected readonly paymentTotalPaid = computed(
    () => this.paymentAmountPaid() - this.paymentChangeAmount(),
  );

  protected readonly isCancellable = computed(() => {
    const order = this.currentOrder();
    if (!order) {
      return false;
    }
    return order.status === OrderStatusEnum.Pending || order.status === OrderStatusEnum.Completed;
  });

  protected readonly canEditOrderSpecialInstructions = computed(() => {
    if (!this.canManageOrderActions()) {
      return false;
    }

    if (this.isOfflineEditMode()) {
      return !this.isOfflineCompleted();
    }

    if (!this.isEditMode()) {
      return true;
    }

    const order = this.currentOrder();
    return order?.status === OrderStatusEnum.Pending || this.isOverrideMode();
  });
  protected readonly canEditCustomerSelection = computed(() => {
    if (!this.canManageOrderActions()) {
      return false;
    }

    if (this.isOfflineEditMode()) {
      return !this.isOfflineCompleted();
    }

    if (!this.isEditMode()) {
      return true;
    }

    const order = this.currentOrder();
    return order?.status === OrderStatusEnum.Pending || this.isOverrideMode();
  });
  protected readonly canEditDraftAddress = computed(() =>
    this.canEditOrderAddressFor(this.draftCustomerId()),
  );
  protected readonly canCreateCustomerInOrder = computed(() =>
    this.authService.canCreateCustomerInOrder(this.isEditMode()),
  );
  protected readonly canManageOrderActions = computed(() => this.authService.canWriteOrders());

  protected readonly branchMenuMissing = computed(() => this.catalogCache.branchMenuMissing());

  // The shop has no products at all (not just none matching a search): say how to fill the menu.
  protected readonly isMenuEmpty = computed(
    () =>
      !this.isEditMode() &&
      !this.branchMenuMissing() &&
      this.connectivity.isOnline() &&
      this.productsCache().length === 0 &&
      this.catalogCache.products().length === 0,
  );

  protected readonly mustPickBranch = computed(
    () => this.branchService.isMultiBranch() && this.branchService.isAllSelected(),
  );

  protected readonly isMarkingReady = signal(false);

  protected readonly showChat = signal(false);

  /** A customer link order that is open here: staff can chat with the customer about it. */
  protected readonly hasChat = computed(
    () =>
      this.isEditMode() &&
      !this.isOfflineEditMode() &&
      this.authService.canReadChat() &&
      this.currentOrder()?.source === OrderSourceEnum.CustomerLink,
  );
  protected readonly chatUnread = computed(() => {
    const id = this.currentOrder()?.id;
    return id ? this.conversationInbox.unreadFor(id) : 0;
  });

  /** An accepted customer order that staff have not yet marked ready. */
  protected readonly canMarkReady = computed(() => {
    const order = this.currentOrder();
    return (
      this.isEditMode() &&
      order?.source === OrderSourceEnum.CustomerLink &&
      order.status === OrderStatusEnum.Pending &&
      !order.readyAt &&
      this.canManageOrderActions()
    );
  });

  /** Says where the customer gets the order, matching what they chose. */
  protected readonly readyLabel = computed(() =>
    this.currentOrder()?.fulfillmentType === FulfillmentTypeEnum.Delivery
      ? 'Ready for delivery'
      : 'Ready for pickup',
  );
  protected readonly selectedCustomerName = computed(() => {
    const selectedId = this.selectedCustomerId();
    if (!selectedId) {
      return 'Walk-in customer';
    }

    const selected = this.customers().find((customer) => customer.id === selectedId);
    if (!selected) {
      return 'Unknown customer';
    }

    return joinName(selected.firstName, selected.lastName);
  });
  protected readonly customerOptions = computed<CustomerDropdownOption[]>(() =>
    this.customers().map((customer) => ({
      id: customer.id,
      label: this.getCustomerDisplayName(customer),
    })),
  );

  protected readonly receiptData = computed<ReceiptData>(() => {
    const order = this.currentOrder();
    const offlineStatus = this.offlineOrderStatus();
    const dateOptions: Intl.DateTimeFormatOptions = {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    };

    return {
      orderNumber: order?.orderNumber ?? null,
      orderLabel: this.isOfflineEditMode() ? this.offlineLocalId : null,
      customerName: this.selectedCustomerName(),
      date: order
        ? new Date(this.getOrderDateValue(order) || Date.now()).toLocaleString('en-PH', dateOptions)
        : new Date().toLocaleString('en-PH', dateOptions),
      status: offlineStatus ?? order?.status ?? OrderStatusEnum.Pending,
      items: this.checkoutCartItems(),
      specialInstructions: this.orderSpecialInstructions(),
      totalAmount: this.receiptTotalAmount(),
      paymentMethod: order?.paymentMethod ?? null,
      amountReceived: order?.amountReceived ?? null,
      changeAmount: order?.changeAmount ?? null,
      tips: order?.tips ?? null,
      seniorPwdPersons: order?.seniorPwdPersons ?? null,
    };
  });

  protected readonly itemCount = (): number => this.cart().reduce((s, i) => s + i.qty, 0);
  protected readonly totalPrice = (): number =>
    cartTotalAfterSeniorPwd(this.cart(), this.vatRegistered(), (line) => this.getLineDiscount(line));
  protected readonly checkoutCartItems = computed<CartItemDto[]>(() =>
    this.cart().flatMap((item, index) => {
      const discount = this.getLineDiscount(item);
      if (!discount) {
        return [
          {
            ...item,
            promoLabel: null,
            promoDiscount: null,
            ...(isCoveredLine(item) && { seniorPwdReduction: this.seniorPwd.lineReduction(index) }),
          },
        ];
      }

      const discounted: CartItemDto = {
        ...item,
        qty: discount.quantity,
        promoLabel: this.getDiscountedPromoLabel(item),
        promoDiscount: promoDiscount(item.price, discount.price, discount.quantity) || null,
        originalPrice: item.price,
        price: discount.price,
      };
      const rest = item.qty - discount.quantity;
      return rest > 0 ? [discounted, { ...item, qty: rest }] : [discounted];
    }),
  );

  protected readonly productsBySubCategory = computed(() => {
    const grouped: Record<number, ProductDto[]> = {};
    for (const product of this.products()) {
      if (product.isAddOn || product.subCategory == null) {
        continue;
      }

      (grouped[product.subCategory] ??= []).push(product);
    }

    return grouped;
  });

  protected readonly visibleSubCategoryTabs = computed(() => {
    const productsBySubCategory = this.productsBySubCategory();
    return this.subCategoryTabs().filter((tab) => (productsBySubCategory[tab.id]?.length ?? 0) > 0);
  });
  protected readonly filteredBundlePromotions = computed(() => {
    const term = this.catalogSearchTerm().trim().toLowerCase();
    let items = this.bundlePromotions().filter(
      (promo) => isPromotionActiveInUserTimezone(promo) && usesLeft(promo.schedule) !== 0,
    );

    if (term) {
      items = items.filter((promo) => promo.name.toLowerCase().includes(term));
    }

    return [...items].sort((a, b) => a.name.localeCompare(b.name));
  });

  // The discounts a customer can pick as a card: the product with exactly the add-ons a rule needs, priced as it will be
  // charged. They sit next to the bundles on the Promos tab.
  protected readonly promoDeals = computed<Deal[]>(() => {
    const catalogProducts = this.catalogCache.products();
    const sources = this.liveDiscountedPromotions().flatMap((promo) =>
      promo.items.map((entry) => ({ ...entry, remaining: this.discountUsesLeft(promo) })),
    );

    return buildDeals(
      sources,
      (productId) => catalogProducts.find((p) => p.id === productId && p.isActive),
      (productId, addOnId) => {
        const option = this.catalogCache
          .getAddOnsForProduct(productId)
          .flatMap((group) => group.options)
          .find((o) => o.id === addOnId);
        return option
          ? { id: option.id, name: option.name, price: option.overridePrice ?? option.price }
          : undefined;
      },
    );
  });

  protected readonly filteredDeals = computed(() => {
    const term = this.catalogSearchTerm().trim().toLowerCase();
    const deals = this.promoDeals();
    return term ? deals.filter((deal) => deal.title.toLowerCase().includes(term)) : deals;
  });

  protected readonly hasPromos = computed(
    () => this.filteredBundlePromotions().length > 0 || this.filteredDeals().length > 0,
  );

  private pendingDeactivateResolve: ((value: boolean) => void) | null = null;
  private skipGuard = false;
  private checkoutAttempt: { key: string; signature: string } | null = null;
  private originalCartSnapshot = '';
  private abandonModalStackId: number | null = null;
  private cancelOrderModalStackId: number | null = null;
  private overrideOrderModalStackId: number | null = null;
  private customerModalStackId: number | null = null;
  private draftAddressEdited = false;
  private cartPersistenceReady = false;
  private pendingOverridePayment: {
    paymentMethod: PaymentMethodEnum;
    amountReceived?: number;
    changeAmount?: number;
    tips?: number;
  } | null = null;
  private readonly activeOrderAction = signal<'save' | 'checkout' | null>(null);
  private readonly pendingBundleSelection = signal<BundlePromotionSelection | null>(null);
  private cartDragStartY = 0;
  private quickPayHoldRaf: number | null = null;
  private quickPayHoldStartMs: number | null = null;
  private readonly quickPayHoldDurationMs = 1000;
  private isProgrammaticSubCategoryScroll = false;
  private programmaticSubCategoryScrollTimeout: number | null = null;
  // The uses of limited discounts that the order being edited already holds. They are not gone for it: saving the order
  // again moves them, so the cart may keep using them.
  private readonly ownHeldUses = computed(() => {
    const held = new Map<string, number>();
    const order = this.currentOrder();
    if (order?.status !== OrderStatusEnum.Pending) {
      return held;
    }

    for (const line of order.items) {
      if (line.discountPromotionId) {
        held.set(line.discountPromotionId, (held.get(line.discountPromotionId) ?? 0) + line.quantity);
      }
    }

    return held;
  });
  private discardOrderModalStackId: number | null = null;
  private offlineEditSyncLockActive = false;
  private isLeavingPage = false;

  // Mirrors the search box: a plain FormControl value is not a signal, so computeds cannot react to it.
  private readonly catalogSearchTerm = signal('');

  protected openChat(): void {
    this.showChat.set(true);
  }

  protected closeChat(): void {
    this.showChat.set(false);
  }

  protected getNameParts(name: string): { text: string; isMatch: boolean }[] {
    return nameParts(name, this.filterForm.controls.searchTerm.value);
  }

  protected getCustomerDisplayName(customer: CustomerDto): string {
    return customerDisplayName(customer);
  }

  protected getPaymentMethodLabel(method?: PaymentMethodEnum | null): string {
    return paymentMethodLabel(method);
  }

  protected selectSubCategoryTab(tab: number): void {
    if ((this.productsBySubCategory()[tab]?.length ?? 0) === 0) {
      return;
    }

    this.activeSubCategoryTab.set(tab);
    this.scrollCatalogTabIntoView(tab);
    this.scrollToSubCategory(tab);
  }

  protected selectCatalogTab(tab: 'products' | 'bundles'): void {
    if (tab === 'bundles' && !this.hasPromos()) {
      return;
    }

    if (tab === 'products') {
      this.ensureVisibleProductTab();
    } else {
      this.scrollCatalogTabIntoView('bundles');
    }

    this.activeCatalogTab.set(tab);
  }

  protected onCatalogContentScrolled(event: Event): void {
    if (this.isProgrammaticSubCategoryScroll) {
      return;
    }

    const container = event.currentTarget;
    if (!(container instanceof HTMLElement)) {
      return;
    }

    const visibleSections = this.getVisibleCatalogScrollSections();
    if (visibleSections.length === 0) {
      return;
    }

    const isScrollable = container.scrollHeight > container.clientHeight + 4;
    const isNearBottom =
      isScrollable && container.scrollTop + container.clientHeight >= container.scrollHeight - 4;
    if (isNearBottom) {
      const lastVisibleSection = visibleSections[visibleSections.length - 1];
      this.setActiveCatalogTabFromScroll(lastVisibleSection.tab);
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const activationLine = containerRect.top + containerRect.height * 0.35;
    let activeTab: CatalogScrollTab | null = null;
    let firstVisibleTab: CatalogScrollTab | null = null;

    for (const { tab, sectionId } of visibleSections) {
      const section = document.getElementById(sectionId);
      if (!section) {
        continue;
      }

      const sectionRect = section.getBoundingClientRect();
      const visibleTop = Math.max(sectionRect.top, containerRect.top);
      const visibleBottom = Math.min(sectionRect.bottom, containerRect.bottom);
      const visibleHeight = Math.max(0, visibleBottom - visibleTop);
      if (visibleHeight === 0) {
        continue;
      }

      firstVisibleTab ??= tab;

      if (sectionRect.top <= activationLine) {
        activeTab = tab;
      }
    }

    this.setActiveCatalogTabFromScroll(activeTab ?? firstVisibleTab ?? visibleSections[0].tab);
  }

  protected onCartDragStart(event: TouchEvent): void {
    this.cartDragStartY = event.touches[0].clientY;
    this.cartDragY.set(0);
    this.isCartDragging.set(true);
  }

  protected onCartDragMove(event: TouchEvent): void {
    if (!this.isCartDragging()) {
      return;
    }
    const deltaY = event.touches[0].clientY - this.cartDragStartY;
    this.cartDragY.set(Math.max(0, deltaY));
  }

  protected onCartDragEnd(): void {
    if (!this.isCartDragging()) {
      return;
    }
    const shouldDismiss = this.cartDragY() > 150;
    this.isCartDragging.set(false);
    this.cartDragY.set(0);
    if (shouldDismiss) {
      this.showMobileCart.set(false);
    }
  }

  protected toggleCartCollapse(): void {
    this.isCartCollapsed.set(!this.isCartCollapsed());
    this.isRailTriggerHovering.set(false);
  }

  protected onRailTriggerEnter(): void {
    if (
      typeof window !== 'undefined' &&
      !window.matchMedia('(hover: hover) and (pointer: fine)').matches
    ) {
      return;
    }
    this.isRailTriggerHovering.set(true);
  }

  protected onRailTriggerLeave(): void {
    this.isRailTriggerHovering.set(false);
  }

  protected startQuickPayHold(): void {
    if (
      this.cart().length === 0 ||
      !this.canManageOrderActions() ||
      this.isReadOnly() ||
      this.isQuickPayHolding()
    ) {
      return;
    }

    this.isQuickPayHolding.set(true);
    this.quickPayProgress.set(0);
    this.quickPayHoldStartMs = performance.now();

    const tick = (now: number): void => {
      if (!this.isQuickPayHolding()) {
        return;
      }

      const start = this.quickPayHoldStartMs ?? now;
      const elapsed = now - start;
      const normalized = Math.min(1, elapsed / this.quickPayHoldDurationMs);
      const eased = 1 - Math.pow(1 - normalized, 2);
      this.quickPayProgress.set(Math.round(eased * 100));

      if (normalized >= 1) {
        this.finishQuickPayHold(true);
        return;
      }

      this.quickPayHoldRaf = requestAnimationFrame(tick);
    };

    this.quickPayHoldRaf = requestAnimationFrame(tick);
  }

  protected cancelQuickPayHold(): void {
    this.finishQuickPayHold(false);
  }

  protected openMobileCart(): void {
    this.isCartCollapsed.set(false);
    this.showMobileCart.set(true);
  }

  protected closeMobileCart(): void {
    this.showMobileCart.set(false);
  }

  protected markReady(): void {
    const order = this.currentOrder();
    if (!order || !this.canMarkReady() || this.isMarkingReady() || this.isOrderRequestBusy()) {
      return;
    }

    this.isMarkingReady.set(true);
    this.orderService.markOrderReady(order.id).subscribe({
      next: (updated) => {
        this.isMarkingReady.set(false);
        this.currentOrder.set(updated);
        this.alertService.success(`Order #${order.orderNumber} marked ${this.readyLabel().toLowerCase()}.`);
      },
      error: (err: Error) => {
        this.isMarkingReady.set(false);
        this.alertService.error(err.message);
      },
    });
  }

  protected onOrderSpecialInstructionsInput(event: Event): void {
    if (!this.canManageOrderActions()) {
      return;
    }

    const value = event.target instanceof HTMLTextAreaElement ? event.target.value : '';
    this.orderSpecialInstructions.set(value);
  }

  public constructor() {
    effect(() => {
      this.orderAddress.setBusy(this.isOrderRequestBusy());
    });

    // Keeps a new order's cart saved as it changes, so a reload does not lose it.
    effect(() => {
      const items = this.cart();
      const customerId = this.selectedCustomerId();
      const instructions = this.orderSpecialInstructions();
      const address = this.orderAddress.currentFor(!!customerId);

      if (!this.cartPersistenceReady || this.isEditMode()) {
        return;
      }

      if (items.length === 0) {
        this.cartPersistence.clear();
        return;
      }

      this.cartPersistence.save(items, customerId, instructions, this.seniorPwd.persons(), address);
    });

    // The bundle promotions come from the shared catalog.
    effect(() => {
      this.bundlePromotions.set(this.catalogCache.bundlePromotions());
    });

    // The shared catalog can fill in after the page has opened: on a fresh device the first sync only starts once the
    // connection check has finished. A new order follows it, so the product list is not left empty or out of date.
    effect(() => {
      const products = this.catalogCache.products();
      const customers = this.catalogCache.customers();

      untracked(() => {
        if (this.isEditMode() || products.length === 0 || products === this.productsCache()) {
          return;
        }

        this.productsCache.set(products);
        this.customers.set(customers);
        this.fillOrderAddressFromCustomer();
        this.applyFiltersToCache();
        this.refreshCartImageUrls();
        this.isLoading.set(false);
        this.isLoadingCustomers.set(false);
      });
    });
  }

  public ngOnInit(): void {
    // A notification sends staff here with ?chat=open. The parameter is cleared once used.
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

    const orderId = this.route.snapshot.paramMap.get('id');
    const offlineLocalId = this.route.snapshot.queryParamMap.get('offline');

    if (offlineLocalId) {
      this.isEditMode.set(true);
      this.isOfflineEditMode.set(true);
      this.offlineLocalId = offlineLocalId;
      this.offlineOrder.lockSyncForOfflineEdit(offlineLocalId);
      this.offlineEditSyncLockActive = true;
      this.loadOfflineOrderForEditing(offlineLocalId);
    } else if (orderId) {
      this.isEditMode.set(true);
      this.loadCustomers();
      this.catalogCache.load();
      this.loadOrderForEditing(orderId);
    } else {
      this.restoreSavedCart();
      this.loadCatalog();
    }

    this.loadBundlePromotions();
    this.loadDiscountedProductPromotions();
    this.stockLimits.start();

    this.filterForm.valueChanges.pipe(debounceTime(300)).subscribe(() => {
      this.applyFiltersToCache();
    });
  }

  public ngOnDestroy(): void {
    this.stockLimits.stop();
    this.finishQuickPayHold(false);
    if (typeof window !== 'undefined' && this.programmaticSubCategoryScrollTimeout !== null) {
      window.clearTimeout(this.programmaticSubCategoryScrollTimeout);
      this.programmaticSubCategoryScrollTimeout = null;
    }

    if (this.offlineEditSyncLockActive && this.offlineLocalId) {
      this.offlineOrder.unlockSyncForOfflineEdit(this.offlineLocalId);
      this.offlineEditSyncLockActive = false;
    }
  }

  private loadOrderForEditing(orderId: string): void {
    this.isLoading.set(true);

    this.orderService
      .getOrder(orderId)
      .pipe(
        switchMap((order) => {
          if (this.branchService.switchForRecord(order.branchId)) {
            this.isLeavingPage = true;
            return of(null);
          }

          this.currentOrder.set(order);
          this.selectedCustomerId.set(order.customerId ?? null);
          this.orderAddress.set(order.customerAddress ?? '', true);
          this.orderSpecialInstructions.set(order.specialInstructions ?? '');

          const wantsOverride = this.route.snapshot.queryParamMap.has('override');
          if (
            wantsOverride &&
            order.status === OrderStatusEnum.Completed &&
            this.authService.canOverrideOrders()
          ) {
            this.isOverrideMode.set(true);
          } else if (order.status !== OrderStatusEnum.Pending) {
            this.isLeavingPage = true;
            this.router.navigateByUrl(AppRoutes.OrderDetailsById(order.id));
            return of(null);
          }

          this.populateCartFromOrder(order);
          return this.loadProductsForEdit();
        }),
      )
      .subscribe({
        next: () => {
          // The page is about to reload or move on, so the loader stays instead of an empty product list.
          if (!this.isLeavingPage) {
            this.isLoading.set(false);
          }
        },
        error: (err: Error) => {
          this.alertService.error(err.message || this.alertService.getLoadErrorMessage('order'));
          this.isLoading.set(false);
        },
      });
  }

  private loadOfflineOrderForEditing(localId: string): void {
    this.isLoading.set(true);

    this.offlineOrder.get(localId).then((pending) => {
      if (!pending) {
        this.alertService.error('Offline order not found.');
        this.isLoading.set(false);
        this.router.navigateByUrl(AppRoutes.OrdersList);
        return;
      }

      // The list refuses another cashier's order, but the address can be typed or bookmarked.
      if (!this.offlineOrder.isOwnOrder(pending)) {
        this.alertService.warning(OfflineOrderService.NOT_YOUR_ORDER_MESSAGE);
        this.isLoading.set(false);
        this.router.navigateByUrl(AppRoutes.OrdersList);
        return;
      }

      this.offlineOrderStatus.set(pending.command.status);
      this.cart.set([...pending.cartSnapshot]);
      this.seniorPwd.persons.set(pending.command.seniorPwdPersons ?? []);
      this.selectedCustomerId.set(pending.command.customerId ?? null);
      this.orderAddress.set(pending.command.customerAddress ?? '', true);
      this.orderSpecialInstructions.set(pending.command.specialInstructions ?? '');

      this.loadCatalog();
    });
  }

  private populateCartFromOrder(order: OrderDto): void {
    const bundleMetaByPromotionId = new Map(
      (order.bundlePromotions ?? []).map((bundle) => [bundle.promotionId, bundle]),
    );
    const groupedBundleItems = new Map<
      string,
      {
        productId: string;
        qty: number;
        price: number;
        addOns?: CartAddOnDto[];
        specialInstructions?: string | null;
      }[]
    >();
    const regularItems: CartItemDto[] = [];
    const personIndexById = new Map((order.seniorPwdPersons ?? []).map((person, index) => [person.id, index]));
    this.seniorPwd.persons.set(
      (order.seniorPwdPersons ?? []).map((person) => ({
        type: person.type,
        idNumber: person.idNumber,
        customerName: person.customerName,
      })),
    );

    for (const item of order.items) {
      const personIndex = item.seniorPwdPersonId ? (personIndexById.get(item.seniorPwdPersonId) ?? null) : null;
      const expandedAddOns: CartAddOnDto[] = [];
      for (const ao of item.addOns ?? []) {
        for (let i = 0; i < ao.quantity; i++) {
          expandedAddOns.push({
            addOnId: ao.productId,
            name: '',
            price: ao.price ?? 0,
          });
        }
      }

      if (item.bundlePromotionId) {
        const current = groupedBundleItems.get(item.bundlePromotionId) ?? [];
        current.push({
          productId: item.productId,
          qty: item.quantity,
          price: item.price ?? 0,
          addOns: expandedAddOns.length > 0 ? expandedAddOns : undefined,
          specialInstructions: item.specialInstructions ?? null,
        });
        groupedBundleItems.set(item.bundlePromotionId, current);
        continue;
      }

      // An open order that was saved with one line split in two (a limit covered only part of it) is one line again here;
      // the discount is worked out again for the whole line.
      const sameLine = order.status === OrderStatusEnum.Pending
        ? regularItems.find(
            (existing) =>
              existing.productId === item.productId &&
              (existing.seniorPwdPersonIndex ?? null) === personIndex &&
              (existing.specialInstructions ?? null) === (item.specialInstructions ?? null) &&
              (existing.addOns ?? []).map((a) => a.addOnId).sort().join() === expandedAddOns.map((a) => a.addOnId).sort().join(),
          )
        : undefined;
      if (sameLine) {
        sameLine.qty += item.quantity;
        continue;
      }

      regularItems.push({
        productId: item.productId,
        name: '',
        price: item.price ?? 0,
        qty: item.quantity,
        imageUrl: '',
        addOns: expandedAddOns.length > 0 ? expandedAddOns : undefined,
        specialInstructions: item.specialInstructions,
        seniorPwdPersonIndex: personIndex,
      });
    }

    const bundleLines: CartItemDto[] = [];
    for (const [promotionId, items] of groupedBundleItems.entries()) {
      const bundleMeta = bundleMetaByPromotionId.get(promotionId);
      const bundleType =
        this.bundlePromotions().find((promo) => promo.id === promotionId)?.typeId ?? null;
      const bundleQty = Math.max(1, bundleMeta?.quantity ?? 1);
      const bundleItems: CartBundleItemDto[] = items
        .map((bundleItem) => ({
          productId: bundleItem.productId,
          name: '',
          price: bundleItem.price,
          qty:
            bundleType === PromotionTypeEnum.MixMatch
              ? Math.max(1, bundleItem.qty)
              : Math.max(1, Math.round(bundleItem.qty / bundleQty)),
          addOns: bundleItem.addOns,
          imageUrl: '',
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      bundleLines.push({
        productId: promotionId,
        name: bundleMeta?.promotionName ?? 'Bundle',
        price: bundleMeta?.unitPrice ?? 0,
        qty: bundleQty,
        imageUrl: '',
        specialInstructions:
          items.find((x) => (x.specialInstructions ?? '').trim().length > 0)?.specialInstructions ??
          null,
        bundlePromotionId: promotionId,
        bundlePromotionName: bundleMeta?.promotionName ?? 'Bundle',
        bundlePromotionTypeId: bundleType,
        bundleItems,
      });
    }

    this.cart.set([...regularItems, ...bundleLines]);
  }

  protected refreshProducts(): void {
    this.isRefreshing.set(true);

    this.catalogCache.refresh().then(() => {
      this.productsCache.set(this.catalogCache.products());
      this.customers.set(this.catalogCache.customers());
      this.applyFiltersToCache();
      this.loadBundlePromotions();
      this.isRefreshing.set(false);
    });
  }

  private loadCatalog(): void {
    this.isLoading.set(true);
    this.isLoadingCustomers.set(true);

    this.catalogCache.load().then(() => {
      this.productsCache.set(this.catalogCache.products());
      this.customers.set(this.catalogCache.customers());
      this.fillOrderAddressFromCustomer();
      this.applyFiltersToCache();
      this.refreshCartImageUrls();
      this.uncoverWhenSeniorPwdSwitchedOff();
      this.isLoading.set(false);
      this.isLoadingCustomers.set(false);
    });
  }

  private uncoverWhenSeniorPwdSwitchedOff(): void {
    // Without a loaded catalog the shop switches are unknown, so nothing is taken away yet.
    if (this.catalogCache.products().length === 0 || this.catalogCache.shopSettings().seniorPwdEnabled) {
      return;
    }

    if (!this.seniorPwd.hasAnything()) {
      return;
    }

    this.seniorPwd.uncoverAll();
  }

  private loadCustomers(): void {
    this.isLoadingCustomers.set(true);

    this.customerService.getCustomers().subscribe({
      next: (result) => {
        this.customers.set(result);
        this.isLoadingCustomers.set(false);
      },
      error: (err: Error) => {
        this.alertService.error(err.message || this.alertService.getLoadErrorMessage('customers'));
        this.isLoadingCustomers.set(false);
      },
    });
  }

  private loadProductsForEdit() {
    const products$ = this.productService.getProducts({
      searchTerm: null,
      category: null,
      isAddOn: false,
      isActive: true,
    });

    const needsAddOns = this.cart().some(
      (c) =>
        (c.addOns?.length ?? 0) > 0 ||
        (c.bundleItems?.some((bi) => (bi.addOns?.length ?? 0) > 0) ?? false),
    );

    if (needsAddOns) {
      const allProducts$ = this.productService.getProducts({});

      return forkJoin([products$, allProducts$]).pipe(
        switchMap(([result, allProducts]) => {
          this.productsCache.set(result);
          this.applyFiltersToCache();
          this.enrichCartItems(allProducts);
          return of(void 0);
        }),
      );
    } else {
      return products$.pipe(
        switchMap((result) => {
          this.productsCache.set(result);
          this.applyFiltersToCache();
          this.enrichCartItems(result);
          return of(void 0);
        }),
      );
    }
  }

  private enrichCartItems(allProducts: ProductDto[]): void {
    const productById = new Map(allProducts.map((p) => [p.id, p]));
    const enrichedCart = this.cart().map((cartItem) => {
      const product = productById.get(cartItem.productId);
      const addOnGroups = this.catalogCache.getAddOnsForProduct(cartItem.productId);
      const addOnTypeById = new Map(
        addOnGroups.flatMap((group) =>
          group.options.map((option) => [option.id, group.type] as const),
        ),
      );
      const addOnOptionById = new Map(
        addOnGroups.flatMap((group) => group.options.map((option) => [option.id, option] as const)),
      );
      const enrichedAddOns = cartItem.addOns?.map((ao) => {
        const addOnOption = addOnOptionById.get(ao.addOnId);
        const addOnProduct = productById.get(ao.addOnId);
        const inferredType = ao.addOnType ?? addOnTypeById.get(ao.addOnId);
        return {
          ...ao,
          name: addOnOption?.name ?? addOnProduct?.name ?? ao.name ?? 'Add-on',
          price:
            addOnOption?.overridePrice ?? addOnOption?.price ?? addOnProduct?.price ?? ao.price,
          addOnType: inferredType,
        };
      });

      const enrichedBundleItems = cartItem.bundleItems?.map((bundleItem) => {
        const bundleProduct = productById.get(bundleItem.productId);
        const bundleAddOnGroups = this.catalogCache.getAddOnsForProduct(bundleItem.productId);
        const addOnTypeByBundleItemId = new Map(
          bundleAddOnGroups.flatMap((group) =>
            group.options.map((option) => [option.id, group.type] as const),
          ),
        );
        const addOnOptionByBundleItemId = new Map(
          bundleAddOnGroups.flatMap((group) =>
            group.options.map((option) => [option.id, option] as const),
          ),
        );

        const bundleAddOns = bundleItem.addOns?.map((ao) => {
          const addOnOption = addOnOptionByBundleItemId.get(ao.addOnId);
          const addOnProduct = productById.get(ao.addOnId);
          const inferredType = ao.addOnType ?? addOnTypeByBundleItemId.get(ao.addOnId);
          return {
            ...ao,
            name: addOnOption?.name ?? addOnProduct?.name ?? ao.name ?? 'Add-on',
            price:
              addOnOption?.overridePrice ?? addOnOption?.price ?? addOnProduct?.price ?? ao.price,
            addOnType: inferredType,
          };
        });

        return bundleProduct
          ? {
              ...bundleItem,
              name: bundleProduct.name,
              imageUrl: bundleProduct.imageUrl,
              addOns: bundleAddOns,
            }
          : { ...bundleItem, addOns: bundleAddOns };
      });

      if (!product) {
        return { ...cartItem, addOns: enrichedAddOns, bundleItems: enrichedBundleItems };
      }

      return {
        ...cartItem,
        name: product.name,
        imageUrl: product.imageUrl,
        addOns: enrichedAddOns,
        bundleItems: enrichedBundleItems,
      };
    });

    this.cart.set(enrichedCart);
    this.snapshotCart();
  }

  private snapshotCart(): void {
    this.originalCartSnapshot = JSON.stringify(this.getOrderSnapshotPayload());
  }

  private hasCartChanged(): boolean {
    if (!this.originalCartSnapshot) {
      return this.cart().length > 0;
    }

    return JSON.stringify(this.getOrderSnapshotPayload()) !== this.originalCartSnapshot;
  }

  private getOrderSnapshotPayload() {
    return {
      customerId: this.selectedCustomerId(),
      specialInstructions: this.orderSpecialInstructions().trim(),
      items: this.cart().map((c) => ({
        productId: c.productId,
        qty: c.qty,
        seniorPwdPersonIndex: c.seniorPwdPersonIndex ?? null,
        addOns: c.addOns?.map((ao) => ao.addOnId).sort() ?? [],
        bundleItems:
          c.bundleItems?.map((bundleItem) => ({
            productId: bundleItem.productId,
            qty: bundleItem.qty,
            addOns: bundleItem.addOns?.map((ao) => ao.addOnId).sort() ?? [],
          })) ?? [],
        specialInstructions: c.specialInstructions ?? null,
        bundlePromotionId: c.bundlePromotionId ?? null,
      })),
    };
  }

  protected addToCart(p: ProductDto): void {
    if (!this.canManageOrderActions() || this.isOrderRequestBusy()) {
      return;
    }

    // If the product is an add-on-capable product, open the add-on selector
    this.addonSelector().open(p, {
      promoRules: this.getPromoRulesForProduct(p.id),
    });
  }

  // A deal card is the product with exactly the add-ons its promotion needs already chosen; the customer can still
  // change them, and the discount shows as long as they match.
  protected addDealToCart(deal: Deal): void {
    if (!this.canManageOrderActions() || this.isOrderRequestBusy() || this.isReadOnly()) {
      return;
    }

    const product = this.catalogCache.products().find((p) => p.id === deal.productId);
    if (!product) {
      this.alertService.error('This promo is not available right now.');
      return;
    }

    const groups = this.catalogCache.getAddOnsForProduct(product.id);
    const addOns: CartAddOnDto[] = deal.addOns.flatMap((addOn) => {
      const type = groups.find((group) => group.options.some((o) => o.id === addOn.id))?.type;
      return Array.from({ length: addOn.quantity }, () => ({
        addOnId: addOn.id,
        name: addOn.name,
        price: addOn.price,
        addOnType: type,
      }));
    });

    this.addonSelector().open(product, {
      addOns,
      promoRules: this.getPromoRulesForProduct(product.id),
    });
  }

  protected addBundlePromotionToCart(promo: PromotionListItemDto): void {
    if (!this.canManageOrderActions() || this.isOrderRequestBusy() || this.isReadOnly()) {
      return;
    }

    if (!isPromotionActiveInUserTimezone(promo)) {
      this.alertService.error('This bundle promotion is not available right now.');
      return;
    }

    if (usesLeft(promo.schedule) === 0) {
      this.alertService.error('This bundle promotion has no uses left.');
      return;
    }

    // The saved catalog has every active bundle with its items, so a bundle opens for any role and offline.
    const cachedMixMatch =
      promo.typeId === PromotionTypeEnum.MixMatch ? this.catalogCache.getMixMatch(promo.id) : undefined;
    const cachedFixed =
      promo.typeId === PromotionTypeEnum.MixMatch ? undefined : this.catalogCache.getFixedBundle(promo.id);
    const request$ =
      promo.typeId === PromotionTypeEnum.MixMatch
        ? (cachedMixMatch ? of(cachedMixMatch) : this.promotionService.getMixMatchPromotion(promo.id)).pipe(
            switchMap((mixMatch) => of(this.toBundlePromotionSelectionFromMixMatch(mixMatch))),
          )
        : (cachedFixed ? of(cachedFixed) : this.promotionService.getFixedBundle(promo.id)).pipe(
            switchMap((fixedBundle) => of(this.toBundlePromotionSelectionFromFixedBundle(fixedBundle))),
          );

    request$.subscribe({
      next: (bundle) => this.openBundleSelector(bundle),
      error: (err: Error) =>
        this.alertService.error(
          err.message || this.alertService.getLoadErrorMessage('bundle promotion'),
        ),
    });
  }

  protected onAddonSelected(event: {
    product: ProductDto;
    addOns: CartAddOnDto[];
    quantity: number;
    specialInstructions?: string | null;
    editIndex?: number | null;
  }): void {
    if (!this.canManageOrderActions()) {
      return;
    }

    const { product, addOns, quantity, specialInstructions, editIndex } = event;
    const selectedBundle = this.pendingBundleSelection();

    if (selectedBundle && product.id === selectedBundle.id) {
      this.pendingBundleSelection.set(null);

      if (selectedBundle.typeId === PromotionTypeEnum.MixMatch) {
        const normalized = mixMatchSelectionFromAddonSelection(selectedBundle, addOns);
        this.upsertBundleCartLine(
          normalized,
          Math.max(1, quantity || 1),
          specialInstructions,
          editIndex,
        );
        return;
      }

      this.upsertBundleCartLine(
        selectedBundle,
        Math.max(1, quantity || 1),
        specialInstructions,
        editIndex,
      );
      return;
    }
    this.pendingBundleSelection.set(null);

    const lineQty = Math.max(1, quantity || 1);
    const updatedLine: CartItemDto = {
      productId: product.id,
      name: product.name,
      price: product.price,
      qty: lineQty,
      imageUrl: product.imageUrl,
      addOns: addOns.length > 0 ? addOns : undefined,
      specialInstructions: specialInstructions || null,
    };

    if (editIndex !== null && editIndex !== undefined) {
      const current = this.cart();
      if (editIndex < 0 || editIndex >= current.length) {
        return;
      }

      this.cart.set(
        current.map((line, index) =>
          index === editIndex
            ? {
                ...updatedLine,
                bundlePromotionId: line.bundlePromotionId ?? null,
                bundlePromotionName: line.bundlePromotionName ?? null,
                bundlePromotionTypeId: line.bundlePromotionTypeId ?? null,
                bundleRequiredSelectionCount: line.bundleRequiredSelectionCount ?? null,
                bundleMaxSelectionPerOption: line.bundleMaxSelectionPerOption ?? null,
                seniorPwdPersonIndex: line.seniorPwdPersonIndex ?? null,
              }
            : line,
        ),
      );
      return;
    }

    // Only stack items without add-ons (plain products) and no special instructions
    if (addOns.length === 0 && !specialInstructions) {
      const existing = this.cart().find(
        (c) =>
          c.productId === product.id &&
          !c.addOns?.length &&
          !c.specialInstructions &&
          !c.bundlePromotionId &&
          !isCoveredLine(c),
      );

      if (existing) {
        this.cart.set(
          this.cart().map((c) =>
            c.productId === product.id &&
            !c.addOns?.length &&
            !c.specialInstructions &&
            !c.bundlePromotionId &&
            !isCoveredLine(c)
              ? { ...c, qty: c.qty + lineQty }
              : c,
          ),
        );
        return;
      }
    }

    // Items with add-ons or special instructions always get their own cart line
    this.cart.set([...this.cart(), updatedLine]);
  }

  protected getDiscountedUnitPrice(item: CartItemDto): number | null {
    if (item.bundleItems?.length || item.bundlePromotionId) {
      return null;
    }

    return this.getBestDiscountedPromo(item)?.price ?? null;
  }

  protected getLineDiscount(item: CartItemDto): LineDiscount | null {
    const best = this.getBestDiscountedPromo(item);
    return best ? { price: best.price, quantity: best.quantity } : null;
  }

  protected getUnitSubtotal(item: CartItemDto): number {
    return lineUnitSubtotal(item, this.getDiscountedUnitPrice(item));
  }

  protected getLineTotal(item: CartItemDto): number {
    return discountedLineTotal(item, this.getLineDiscount(item));
  }

  protected getCartLineNetTotal(item: CartItemDto, index: number): number {
    return lineNetTotal(this.getLineTotal(item), this.seniorPwd.lineReduction(index));
  }

  protected getPartialDiscountNote(item: CartItemDto): string | null {
    const best = this.getBestDiscountedPromo(item);
    if (!best || best.quantity >= best.requested) {
      return null;
    }

    const rest = best.requested - best.quantity;
    const perOrder = best.rule.maxPerOrder;
    const reason =
      perOrder != null && (best.rule.remaining == null || perOrder <= best.rule.remaining)
        ? `limit of ${perOrder} per order`
        : `only ${best.quantity} left`;
    return `Promo on ${best.quantity} (${reason}); the other ${rest} at full price.`;
  }

  private validateCartUnitPrices(): boolean {
    const invalidItem = this.cart().find((item) =>
      item.bundleItems?.length || item.bundlePromotionId
        ? item.price < 0
        : this.getUnitSubtotal(item) < 0,
    );

    if (!invalidItem) {
      return true;
    }

    this.alertService.error(`${invalidItem.name} cannot have a negative final unit price.`);
    return false;
  }

  protected getDiscountedAmount(item: CartItemDto): number {
    if (item.bundleItems?.length || item.bundlePromotionId) {
      return 0;
    }

    const discountedBase = this.getDiscountedUnitPrice(item);
    if (discountedBase == null) {
      return 0;
    }

    return promoDiscount(item.price, discountedBase, this.getLineDiscount(item)?.quantity ?? 0);
  }

  protected getDiscountedPromoLabel(item: CartItemDto): string | null {
    const best = this.getBestDiscountedPromo(item);
    if (!best) {
      return null;
    }

    return formatPromoLabel(best.rule, item.price, addOnsTotal(item.addOns));
  }

  // The promotions that are on at this moment (dates, weekdays and hours in this device's time zone, which the API gets
  // in the X-TimeZone header). The saved list also holds the ones that are off right now.
  private liveDiscountedPromotions(): DiscountedProductPromotionDto[] {
    return this.discountedProductPromotions().filter((promo) => isPromotionActiveInUserTimezone(promo));
  }

  // What a discount can still take for this order: the uses nobody holds, plus the ones this order already holds.
  private discountUsesLeft(promo: DiscountedProductPromotionDto): number | null {
    const left = usesLeft(promo.schedule);
    return left === null ? null : left + (this.ownHeldUses().get(promo.id) ?? 0);
  }

  private getPromoRulesForProduct(productId: string): {
    fixedPrice?: number | null;
    percentOff?: number | null;
    addOns: { addOnProductId: string; quantity: number }[];
    remaining?: number | null;
    maxPerOrder?: number | null;
  }[] {
    return this.discountRulesFor(productId).map((rule) => ({
      fixedPrice: rule.fixedPrice ?? null,
      percentOff: rule.percentOff ?? null,
      addOns: rule.addOns,
      remaining: rule.remaining,
      maxPerOrder: rule.maxPerOrder,
    }));
  }

  private getBestDiscountedPromo(item: CartItemDto): DiscountMatch<CartDiscountRule> | null {
    if (item.bundleItems?.length || item.bundlePromotionId) {
      return null;
    }

    const lines = this.cart();
    if (!lines.includes(item)) {
      return findBestDiscount(item.price, this.addOnIdsOf(item), this.discountRulesFor(item.productId), Math.max(1, item.qty));
    }

    // Lines share what a promotion can still discount in this order, so each line is judged after the ones above it.
    const matches = allocateDiscounts(
      lines.map((line) => ({
        productId: line.productId,
        basePrice: line.price,
        addOnIds: this.addOnIdsOf(line),
        quantity: Math.max(1, line.qty),
        eligible: !line.bundleItems?.length && !line.bundlePromotionId,
      })),
      (productId) => this.discountRulesFor(productId),
    );
    return matches[lines.indexOf(item)];
  }

  private addOnIdsOf(item: CartItemDto): string[] {
    return (item.addOns ?? []).map((addOn) => addOn.addOnId);
  }

  private discountRulesFor(productId: string): CartDiscountRule[] {
    return this.liveDiscountedPromotions().flatMap((promo) =>
      promo.items
        .filter((entry) => entry.productId === productId)
        .map((entry) => ({
          ...entry,
          remaining: this.discountUsesLeft(promo),
          maxPerOrder: promo.schedule?.maxPerOrder ?? null,
          promotionKey: promo.id,
        })),
    );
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
      normalizeSortLabel(a.name).localeCompare(normalizeSortLabel(b.name)),
    );
  }

  protected getBreakdown(item: CartItemDto): LineBreakdown {
    return buildLineBreakdown({
      qty: item.qty,
      listUnitPrice: item.price,
      addOns: item.addOns,
      discount: {
        amount: this.getDiscountedAmount(item),
        label: this.getDiscountedPromoLabel(item),
      },
    });
  }

  protected increment(productId: string, index: number): void {
    if (!this.canManageOrderActions() || this.isOrderRequestBusy()) {
      return;
    }

    const item = this.cart()[index];
    if (!item) {
      return;
    }

    if (item.bundleItems?.length && item.bundlePromotionId) {
      const bundleType =
        item.bundlePromotionTypeId ??
        this.bundlePromotions().find((promo) => promo.id === item.bundlePromotionId)?.typeId ??
        null;

      if (bundleType === PromotionTypeEnum.MixMatch) {
        this.openMixMatchBundleEditorForQuantity(index, Math.max(1, item.qty + 1));
        return;
      }
    }

    this.cart.set(this.cart().map((c, i) => (i === index ? { ...c, qty: c.qty + 1 } : c)));
  }

  protected decrement(productId: string, index: number): void {
    if (!this.canManageOrderActions() || this.isOrderRequestBusy()) {
      return;
    }

    const item = this.cart()[index];

    if (!item) {
      return;
    }

    if (item.qty <= 1) {
      this.cart.set(this.cart().filter((_, i) => i !== index));
      return;
    } else {
      if (item.bundleItems?.length && item.bundlePromotionId) {
        const bundleType =
          item.bundlePromotionTypeId ??
          this.bundlePromotions().find((promo) => promo.id === item.bundlePromotionId)?.typeId ??
          null;

        if (bundleType === PromotionTypeEnum.MixMatch) {
          this.openMixMatchBundleEditorForQuantity(index, Math.max(1, item.qty - 1));
          return;
        }
      }

      this.cart.set(this.cart().map((c, i) => (i === index ? { ...c, qty: c.qty - 1 } : c)));
    }
  }

  protected clearAll(): void {
    if (!this.canManageOrderActions() || this.isOrderRequestBusy()) {
      return;
    }

    this.cart.set([]);
  }

  protected editCartItem(index: number): void {
    if (!this.canManageOrderActions() || this.isOrderRequestBusy() || this.isReadOnly()) {
      return;
    }

    const item = this.cart()[index];

    if (!item) {
      return;
    }

    if (item.bundleItems?.length && item.bundlePromotionId) {
      const existingType =
        this.bundlePromotions().find((x) => x.id === item.bundlePromotionId)?.typeId ??
        item.bundlePromotionTypeId ??
        PromotionTypeEnum.FixedBundle;
      if (existingType === PromotionTypeEnum.MixMatch) {
        this.promotionService.getMixMatchPromotion(item.bundlePromotionId).subscribe({
          next: (promo) => {
            const selectedCountByProductId = new Map<string, number>(
              (item.bundleItems ?? []).map((bundleItem) => [
                bundleItem.productId,
                Math.max(0, bundleItem.qty),
              ]),
            );

            const hydrated: BundlePromotionSelection = {
              id: promo.id,
              name: promo.name,
              typeId: PromotionTypeEnum.MixMatch,
              isActive: promo.isActive,
              imageUrl: promo.imageUrl,
              createdAt: promo.createdAt,
              createdBy: promo.createdBy,
              updatedAt: promo.updatedAt,
              updatedBy: promo.updatedBy,
              bundlePrice: promo.bundlePrice,
              requiredQuantity: promo.requiredQuantity,
              maxSelectionsPerOrder: promo.maxSelectionsPerOrder,
              items: promo.items.map((promoItem) => ({
                productId: promoItem.productId,
                quantity: selectedCountByProductId.get(promoItem.productId) ?? 0,
                addOns: promoItem.addOns.map((addOn) => ({
                  addOnProductId: addOn.addOnProductId,
                  quantity: addOn.quantity,
                })),
              })),
            };

            this.openBundleSelector(hydrated, {
              quantity: item.qty,
              specialInstructions: item.specialInstructions ?? null,
              editIndex: index,
            });
          },
          error: (err: Error) =>
            this.alertService.error(
              err.message || this.alertService.getLoadErrorMessage('bundle promotion'),
            ),
        });
        return;
      }

      const fixedBundle: BundlePromotionSelection = {
        id: item.bundlePromotionId,
        name: item.bundlePromotionName ?? item.name,
        typeId: PromotionTypeEnum.FixedBundle,
        isActive: true,
        imageUrl: item.imageUrl,
        bundlePrice: item.price,
        items: item.bundleItems.map((bundleItem) => ({
          productId: bundleItem.productId,
          quantity: bundleItem.qty,
          addOns: (bundleItem.addOns ?? []).map((addOn) => ({
            addOnProductId: addOn.addOnId,
            quantity: 1,
          })),
        })),
      };

      this.openBundleSelector(fixedBundle, {
        quantity: item.qty,
        specialInstructions: item.specialInstructions ?? null,
        editIndex: index,
      });
      return;
    }

    this.addonSelector().open(this.resolveProductForCartItem(item), {
      quantity: item.qty,
      addOns: item.addOns ?? [],
      specialInstructions: item.specialInstructions ?? null,
      editIndex: index,
      promoRules: this.getPromoRulesForProduct(item.productId),
    });
  }

  protected onCustomerSelected(customerId: string | null): void {
    if (!this.canManageOrderActions() || this.isOrderRequestBusy()) {
      return;
    }

    this.selectedCustomerId.set(customerId);
    this.fillOrderAddressFromCustomer();
  }

  private fillOrderAddressFromCustomer(): void {
    const customer = this.customers().find((c) => c.id === this.selectedCustomerId());
    this.orderAddress.fillFromCustomer(customer?.address);
  }

  protected getStatusVariant(status?: OrderStatusEnum | null): BadgeVariant {
    return orderStatusVariant(status);
  }

  protected getStatusLabel(status?: OrderStatusEnum | null): string {
    return orderStatusLabel(status);
  }

  protected getOrderDateValue(order: OrderDto): string {
    return order.createdAt || order.updatedAt || '';
  }

  protected async downloadOrderImage(): Promise<void> {
    this.isDownloadingReceipt.set(true);
    try {
      await this.orderReceipt().generate();
    } finally {
      this.isDownloadingReceipt.set(false);
    }
  }

  protected openCustomerModal(mode: 'existing' | 'new' = 'existing'): void {
    if (!this.canEditCustomerSelection() || this.isOrderRequestBusy()) {
      return;
    }

    if (mode === 'new' && !this.canCreateCustomerInOrder()) {
      this.alertService.errorUnauthorized();
      return;
    }

    this.createCustomerForm.reset({
      firstName: '',
      address: '',
    });
    this.createCustomerForm.markAsPristine();
    this.createCustomerForm.markAsUntouched();
    this.draftCustomerId.set(this.selectedCustomerId());
    this.draftAddress.setValue(this.orderAddress.value());
    this.draftAddressEdited = this.orderAddress.control.dirty;
    this.customerModalMode.set(mode);
    this.showCustomerModal.set(true);

    if (this.customerModalStackId === null) {
      this.customerModalStackId = this.modalStack.push(() => this.closeCustomerModal());
    }
  }

  protected closeCustomerModal(): void {
    if (this.isCreatingCustomer()) {
      return;
    }

    this.showCustomerModal.set(false);
    this.removeStackId('customer');
  }

  protected showCustomerModalMode(mode: 'existing' | 'new'): void {
    if (mode === 'new' && !this.canCreateCustomerInOrder()) {
      this.alertService.errorUnauthorized();
      return;
    }

    this.customerModalMode.set(mode);
  }

  protected onDraftCustomerSelected(customerId: string | null): void {
    this.draftCustomerId.set(customerId);

    if (!this.draftAddressEdited) {
      const customer = this.customers().find((c) => c.id === customerId);
      this.draftAddress.setValue(customer?.address?.trim() ?? '');
    }
  }

  protected onDraftAddressInput(): void {
    this.draftAddressEdited = true;
  }

  protected applyCustomerModal(): void {
    if (this.customerModalMode() === 'new') {
      this.saveCustomerFromModal();
      return;
    }

    if (this.draftAddress.invalid) {
      this.draftAddress.markAsTouched();
      return;
    }

    const customerId = this.draftCustomerId();
    const customer = this.customers().find((c) => c.id === customerId);
    const address = this.draftAddress.value.trim();

    this.onCustomerSelected(customerId);
    if (customerId && this.canEditOrderAddressFor(customerId)) {
      const differs = address !== (customer?.address?.trim() ?? '');
      this.orderAddress.set(address, differs);
    }

    this.closeCustomerModal();
  }

  private canEditOrderAddressFor(customerId: string | null): boolean {
    return !!customerId && (!this.isEditMode() || this.isOverrideMode() || this.isOfflineEditMode());
  }

  protected saveCustomerFromModal(): void {
    if (!this.canCreateCustomerInOrder()) {
      this.alertService.errorUnauthorized();
      return;
    }

    if (this.createCustomerForm.invalid || this.isCreatingCustomer()) {
      this.createCustomerForm.markAllAsTouched();
      return;
    }

    const firstName = this.createCustomerForm.controls.firstName.value.trim();
    const address = this.createCustomerForm.controls.address.value.trim();

    this.isCreatingCustomer.set(true);

    this.customerService
      .createCustomer({
        firstName,
        address: address || null,
      })
      .subscribe({
        next: (createdCustomer) => {
          this.customers.set([...this.customers(), createdCustomer]);
          this.selectedCustomerId.set(createdCustomer.id);
          this.fillOrderAddressFromCustomer();
          this.showCustomerModal.set(false);
          this.removeStackId('customer');
          this.isCreatingCustomer.set(false);
          this.alertService.successCreated('Customer');
        },
        error: (err: Error) => {
          this.isCreatingCustomer.set(false);
          this.alertService.error(
            err.message || this.alertService.getCreateErrorMessage('customer'),
          );
        },
      });
  }

  protected cancel(): void {
    this.router.navigateByUrl(AppRoutes.OrdersList);
  }

  public canDeactivate(): boolean | Promise<boolean> {
    // No guard for completed/cancelled orders, after successful save, or unchanged cart
    if (
      this.skipGuard ||
      !this.authService.isAuthenticated() ||
      this.isReadOnly() ||
      !this.hasCartChanged()
    ) {
      return true;
    }

    this.showAbandonModal.set(true);
    this.abandonModalStackId = this.modalStack.push(() => this.cancelAbandon());

    return new Promise<boolean>((resolve) => {
      this.pendingDeactivateResolve = resolve;
    });
  }

  protected confirmAbandon(): void {
    this.showAbandonModal.set(false);
    this.removeStackId('abandon');

    if (this.pendingDeactivateResolve) {
      this.pendingDeactivateResolve(true);
      this.pendingDeactivateResolve = null;
    }
  }

  protected cancelAbandon(): void {
    this.showAbandonModal.set(false);
    this.removeStackId('abandon');

    if (this.pendingDeactivateResolve) {
      this.pendingDeactivateResolve(false);
      this.pendingDeactivateResolve = null;
    }
  }

  protected openCancelOrderModal(): void {
    if (!this.canManageOrderActions()) {
      this.alertService.errorUnauthorized();
      return;
    }

    this.approvalRequired.set(false);
    this.approvalError.set(null);
    this.showCancelOrderModal.set(true);
    this.cancelOrderModalStackId = this.modalStack.push(() => this.dismissCancelOrder());
  }

  protected confirmCancelOrder(request: VoidOrderRequest): void {
    if (!this.canManageOrderActions()) {
      this.alertService.errorUnauthorized();
      return;
    }

    const order = this.currentOrder();
    if (!order) {
      return;
    }

    if (this.isOrderRequestBusy()) {
      return;
    }

    this.approvalError.set(null);
    this.isCancellingOrder.set(true);

    this.orderService.voidOrder(order.id, request).subscribe({
      next: () => {
        this.isCancellingOrder.set(false);
        this.showCancelOrderModal.set(false);
        this.removeStackId('cancelOrder');
        this.skipGuard = true;

        const message =
          order.status === OrderStatusEnum.Completed
            ? 'Order has been refunded'
            : 'Order has been cancelled';

        this.alertService.success(message);
        this.router.navigateByUrl(AppRoutes.OrdersList);
      },
      error: (err: Error) => {
        this.isCancellingOrder.set(false);
        if (err instanceof VoidApprovalError) {
          if (err.code === 'approval_required') {
            this.approvalRequired.set(true);
            this.alertService.error(err.message);
          } else {
            this.approvalError.set(err.message);
          }

          return;
        }

        this.alertService.error(err.message || this.alertService.getUpdateErrorMessage('order'));
      },
    });
  }

  protected voidRequestSent(request: VoidRequestDto): void {
    this.showCancelOrderModal.set(false);
    this.removeStackId('cancelOrder');
    this.currentOrder.update((current) => (current ? { ...current, openVoidRequest: request } : current));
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
        this.currentOrder.update((current) => (current ? { ...current, openVoidRequest: null } : current));
        this.alertService.success('Request cancelled.');
      },
      error: (err: Error) => {
        this.isCancellingRequest.set(false);
        this.alertService.error(err.message);
      },
    });
  }

  protected dismissCancelOrder(): void {
    if (this.isCancellingOrder()) {
      return;
    }

    this.showCancelOrderModal.set(false);
    this.removeStackId('cancelOrder');
  }

  protected cancelOverride(): void {
    const order = this.currentOrder();
    this.skipGuard = true;
    this.router.navigateByUrl(order ? AppRoutes.OrderDetailsById(order.id) : AppRoutes.OrdersList);
  }

  private openOverrideModal(): void {
    this.overrideReason.set('');
    this.showOverrideReasonError.set(false);
    this.showOverrideModal.set(true);
    this.overrideOrderModalStackId = this.modalStack.push(() => this.dismissOverride());
  }

  protected onOverrideReasonInput(event: Event): void {
    const value = event.target instanceof HTMLTextAreaElement ? event.target.value : '';
    this.overrideReason.set(value);
    if (this.showOverrideReasonError() && value.trim()) {
      this.showOverrideReasonError.set(false);
    }
  }

  protected dismissOverride(): void {
    if (this.isSavingOrder()) {
      return;
    }

    this.showOverrideModal.set(false);
    this.showOverrideReasonError.set(false);
    this.removeStackId('overrideOrder');
  }

  protected confirmOverride(): void {
    const order = this.currentOrder();
    const payment = this.pendingOverridePayment;
    if (!order || !payment || !this.isOverrideMode()) {
      return;
    }

    if (!this.authService.canOverrideOrders()) {
      this.alertService.errorUnauthorized();
      return;
    }

    const reason = this.overrideReason().trim();
    if (!reason) {
      this.showOverrideReasonError.set(true);
      this.alertService.error('Override reason is required.');
      return;
    }

    if (this.isSavingOrder()) {
      return;
    }

    this.isSavingOrder.set(true);

    const command: UpdateOrderCommand = {
      id: order.id,
      customerId: this.selectedCustomerId(),
      customerAddress: this.orderAddress.currentFor(!!this.selectedCustomerId()),
      items: this.buildOrderItemsFromCart(),
      bundlePromotions: this.buildBundlePromotionsFromCart(),
      specialInstructions: this.orderSpecialInstructions().trim() || null,
      status: OrderStatusEnum.Completed,
      paymentMethod: payment.paymentMethod,
      amountReceived: payment.amountReceived ?? null,
      changeAmount: payment.changeAmount ?? null,
      tips: payment.tips ?? null,
      overrideReason: reason,
    };

    this.orderService.overrideOrder(command).subscribe({
      next: (saved) => {
        this.isSavingOrder.set(false);
        this.showOverrideModal.set(false);
        this.removeStackId('overrideOrder');
        this.skipGuard = true;
        this.cartPersistence.clear();
        this.alertService.success('Order has been overridden');
        this.showStockWarnings(saved);
        this.router.navigateByUrl(AppRoutes.OrderDetailsById(order.id));
      },
      error: (err: Error) => {
        this.isSavingOrder.set(false);
        this.alertService.error(err.message || this.alertService.getUpdateErrorMessage('order'));
      },
    });
  }

  protected openDiscardOrderModal(): void {
    this.showDiscardOrderModal.set(true);
    this.discardOrderModalStackId = this.modalStack.push(() => this.dismissDiscardOrder());
  }

  protected confirmDiscardOrder(): void {
    if (!this.offlineLocalId) {
      return;
    }

    this.showDiscardOrderModal.set(false);
    this.removeStackId('discardOrder');

    this.offlineOrder.remove(this.offlineLocalId).then(() => {
      this.skipGuard = true;
      this.alertService.success(`Order ${this.offlineLocalId} discarded.`);
      this.router.navigateByUrl(AppRoutes.OrdersList);
    });
  }

  protected dismissDiscardOrder(): void {
    this.showDiscardOrderModal.set(false);
    this.removeStackId('discardOrder');
  }

  private removeStackId(
    modal: 'abandon' | 'cancelOrder' | 'overrideOrder' | 'discardOrder' | 'customer',
  ): void {
    const key = `${modal}ModalStackId` as const;
    const id = this[key];

    if (id !== null) {
      this.modalStack.remove(id);
      this[key] = null;
    }
  }

  protected checkout(): void {
    if (this.isOrderRequestBusy()) {
      return;
    }

    if (this.mustPickBranch()) {
      this.alertService.error(PICK_BRANCH_MESSAGE);
      return;
    }

    if (!this.canManageOrderActions()) {
      this.alertService.errorUnauthorized();
      return;
    }

    if (this.cart().length === 0) {
      return;
    }

    if (!this.validateCartUnitPrices()) {
      return;
    }

    // Stock may have moved since the cart was built: ask the shop for the latest balances, then judge the cart. (The server
    // refuses the sale again if another register took the stock first.)
    if (this.connectivity.isOnline() && this.stockLimits.hasBlockingItems() && !this.isOverrideMode()) {
      this.stockLimits.load().subscribe({
        next: () => this.checkoutAfterStockCheck(),
        error: () => this.checkoutAfterStockCheck(),
      });
      return;
    }

    this.checkoutAfterStockCheck();
  }

  private checkoutAfterStockCheck(): void {
    if (this.stockBlocksCheckout()) {
      this.alertService.error(
        `Not enough stock to check out. ${this.stockMessages().map((message) => `${message.text}.`).join(' ')}`,
      );
      return;
    }

    // A promotion may have changed or run out since the cart was built: ask the shop again before taking payment, and stop
    // if the total moved. (The server checks the same total again when the sale is saved.)
    if (this.connectivity.isOnline() && this.cartUsesPromotions()) {
      this.verifyPromotionsThenCheckout();
      return;
    }

    this.openCheckoutModal();
  }

  protected stockNotesForLine(index: number): string[] {
    const key = String(index);
    return this.stockMessages()
      .filter((message) => message.lineKeys.includes(key))
      .map((message) => message.text);
  }

  // The cart as the server will see it, with each line's place in the cart as its key. Keep in step with
  // buildOrderItemsFromCart: a bundle takes its items (a mix and match already holds the total), a plain line its add-ons.
  private buildStockCartLines(): StockCartLine[] {
    const promotionTypeById = new Map(
      this.bundlePromotions().map((promo) => [promo.id, promo.typeId]),
    );
    const lines: StockCartLine[] = [];

    this.cart().forEach((line, index) => {
      const key = String(index);
      if (line.bundleItems?.length) {
        const promotionType =
          line.bundlePromotionTypeId ??
          (line.bundlePromotionId ? promotionTypeById.get(line.bundlePromotionId) : null) ??
          null;

        for (const bundleItem of line.bundleItems) {
          lines.push({
            key,
            productId: bundleItem.productId,
            quantity:
              promotionType === PromotionTypeEnum.MixMatch
                ? Math.max(1, bundleItem.qty)
                : Math.max(1, line.qty) * Math.max(1, bundleItem.qty),
            addOns: groupAddOns(bundleItem.addOns, false),
          });
        }

        return;
      }

      lines.push({ key, productId: line.productId, quantity: line.qty, addOns: groupAddOns(line.addOns, false) });
    });

    return lines;
  }

  private seniorPwdBlockedReason(line: CartItemDto): string | null {
    const productEligible =
      this.catalogProducts().find((product) => product.id === line.productId)?.isSeniorPwdEligible !== false;
    const hasPromotion = this.getBestDiscountedPromo(line) !== null;
    const isBundle = !!line.bundleItems?.length || !!line.bundlePromotionId;

    return seniorPwdBlockedReasonOf(productEligible, hasPromotion, isBundle);
  }

  private cartUsesPromotions(): boolean {
    return this.cart().some(
      (line) =>
        !!line.bundlePromotionId || !!line.bundleItems?.length || this.getDiscountedUnitPrice(line) !== null,
    );
  }

  private verifyPromotionsThenCheckout(): void {
    const before = this.totalPrice();
    this.promotionService.getActiveDiscountedProductPromotions(true).subscribe({
      next: (promos) => {
        this.discountedProductPromotions.set(promos);
        const after = this.totalPrice();
        if (after !== before) {
          this.alertService.error(
            `A promotion changed while you were ordering. The total is now PHP ${after.toFixed(2)} (it was PHP ${before.toFixed(2)}). Please review the order.`,
          );
          return;
        }

        this.openCheckoutModal();
      },
      // Could not ask: go on, the server checks the total when the sale is saved.
      error: () => this.openCheckoutModal(),
    });
  }

  private refreshPromotionsAfterChangedTotal(message: unknown): void {
    if (typeof message === 'string' && message.includes('The total changed')) {
      this.loadDiscountedProductPromotions();
      this.loadBundlePromotions();
    }
  }

  private openCheckoutModal(): void {
    // A customer's own order already says how they chose to pay: show that instead of an empty form.
    const placed = this.currentOrder();
    this.checkoutModal().triggerOpen(
      this.isEditMode() && placed?.source === OrderSourceEnum.CustomerLink
        ? {
            paymentMethod: placed.paymentMethod,
            amountReceived: placed.amountReceived,
            tips: placed.tips,
          }
        : null,
    );
  }

  private finishQuickPayHold(shouldCheckout: boolean): void {
    if (this.quickPayHoldRaf !== null) {
      cancelAnimationFrame(this.quickPayHoldRaf);
      this.quickPayHoldRaf = null;
    }
    this.quickPayHoldStartMs = null;

    const reachedConfirm = this.quickPayProgress() >= 100 && shouldCheckout;

    this.isQuickPayHolding.set(false);
    this.quickPayProgress.set(0);

    if (reachedConfirm) {
      this.checkout();
    }
  }

  protected onOrderSaved(): void {
    this.activeOrderAction.set('save');
    if (this.mustPickBranch()) {
      this.alertService.error(PICK_BRANCH_MESSAGE);
      return;
    }

    if (!this.canManageOrderActions()) {
      this.alertService.errorUnauthorized();
      return;
    }

    if (this.cart().length === 0) {
      return;
    }

    if (!this.validateCartUnitPrices()) {
      return;
    }

    if (this.isSavingOrder()) {
      return;
    }

    if (this.isOfflineEditMode()) {
      this.saveOfflineOrder(OrderStatusEnum.Pending);
    } else if (this.isEditMode()) {
      this.updateExistingOrder(OrderStatusEnum.Pending);
    } else {
      this.createNewOrder(OrderStatusEnum.Pending);
    }
  }

  protected onOrderConfirmed(event: {
    paymentMethod: PaymentMethodEnum;
    amountReceived?: number;
    changeAmount?: number;
    tips?: number;
  }): void {
    this.activeOrderAction.set('checkout');

    if (this.mustPickBranch()) {
      this.checkoutModal().close();
      this.alertService.error(PICK_BRANCH_MESSAGE);
      return;
    }

    if (!this.canManageOrderActions()) {
      this.checkoutModal().close();
      this.alertService.errorUnauthorized();
      return;
    }

    if (!this.validateCartUnitPrices()) {
      this.checkoutModal().close();
      return;
    }

    if (this.isOverrideMode()) {
      this.checkoutModal().close();
      this.pendingOverridePayment = event;
      this.openOverrideModal();
    } else if (this.isOfflineEditMode()) {
      this.saveOfflineOrder(OrderStatusEnum.Completed, event);
    } else if (this.isEditMode()) {
      this.updateExistingOrder(OrderStatusEnum.Completed, event);
    } else {
      this.createNewOrder(OrderStatusEnum.Completed, event);
    }
  }

  private createNewOrder(
    status: OrderStatusEnum,
    event?: {
      paymentMethod: PaymentMethodEnum;
      amountReceived?: number;
      changeAmount?: number;
      tips?: number;
    },
  ): void {
    if (this.isSavingOrder()) {
      return;
    }

    this.isSavingOrder.set(true);

    const offline = !this.connectivity.isOnline();
    const command: CreateOrderCommand = {
      customerId: this.selectedCustomerId(),
      customerAddress: this.orderAddress.currentFor(!!this.selectedCustomerId()),
      items: this.buildOrderItemsFromCart(offline),
      bundlePromotions: this.buildBundlePromotionsFromCart(offline),
      specialInstructions: this.orderSpecialInstructions().trim() || null,
      status,
      ...this.seniorPwd.commandPart(),
      ...(!offline && status === OrderStatusEnum.Completed && { expectedTotal: this.totalPrice() }),
      ...(event && {
        paymentMethod: event.paymentMethod,
        amountReceived: event.amountReceived ?? null,
        changeAmount: event.changeAmount ?? null,
        tips: event.tips ?? null,
      }),
    };

    if (!this.connectivity.isOnline()) {
      this.queueOfflineOrder(command, this.attemptedKeyFor(command));
      return;
    }

    const onlineCommand = { ...command, offlineLocalId: this.checkoutKeyFor(command) };

    this.orderService.createOrder(onlineCommand).subscribe({
      next: (saved) => {
        this.checkoutAttempt = null;
        this.isSavingOrder.set(false);
        this.skipGuard = true;
        this.cartPersistence.clear();
        this.showStockWarnings(saved);
        this.router.navigateByUrl(AppRoutes.OrdersList);
      },
      error: (err) => {
        this.isSavingOrder.set(false);
        this.alertService.error(err.message || this.alertService.getCreateErrorMessage('order'));
        this.refreshPromotionsAfterChangedTotal(err?.message);
      },
    });
  }

  private checkoutKeyFor(command: CreateOrderCommand): string {
    // A retry of the same cart reuses the key, so a response lost on the way cannot create a second order.
    const signature = this.checkoutSignature(command);
    if (this.checkoutAttempt?.signature !== signature) {
      this.checkoutAttempt = { key: `ON-${crypto.randomUUID().replaceAll('-', '')}`, signature };
    }

    return this.checkoutAttempt.key;
  }

  // The same sale sold offline after a lost online request keeps the online key, so the server answers with the order it
  // already saved instead of making a second one.
  private attemptedKeyFor(command: CreateOrderCommand): string | null {
    return this.checkoutAttempt?.signature === this.checkoutSignature(command) ? this.checkoutAttempt.key : null;
  }

  // Only what makes it the same sale: the offline form adds quoted prices and the online one an expected total.
  private checkoutSignature(command: CreateOrderCommand): string {
    const { items: _items, bundlePromotions: _bundles, expectedTotal: _expected, ...rest } = command;

    return JSON.stringify({
      ...rest,
      items: this.buildOrderItemsFromCart(),
      bundlePromotions: this.buildBundlePromotionsFromCart(),
    });
  }

  private showStockWarnings(order: OrderDto): void {
    for (const warning of order.stockWarnings ?? []) {
      this.alertService.warning(warning);
    }
  }

  private queueOfflineOrder(command: CreateOrderCommand, checkoutKey: string | null): void {
    this.offlineOrder
      .queue(command, this.cart(), this.selectedCustomerName(), this.totalPrice(), checkoutKey)
      .then((localId) => {
        this.checkoutAttempt = null;
        this.isSavingOrder.set(false);
        this.skipGuard = true;
        this.cartPersistence.clear();
        this.alertService.info(
          `Order ${localId} saved offline. It will sync when you're back online.${this.kitchenReminder()}`,
        );
        this.router.navigateByUrl(AppRoutes.OrdersList);
      })
      .catch((error: unknown) => {
        this.isSavingOrder.set(false);
        this.alertService.error(
          error instanceof Error && error.message === OfflineOrderService.PICK_BRANCH_MESSAGE
            ? error.message
            : 'Failed to save order offline.',
        );
      });
  }

  private saveOfflineOrder(
    status: OrderStatusEnum,
    event?: {
      paymentMethod: PaymentMethodEnum;
      amountReceived?: number;
      changeAmount?: number;
      tips?: number;
    },
  ): void {
    if (!this.offlineLocalId || this.isSavingOrder()) {
      return;
    }

    this.isSavingOrder.set(true);

    const command: CreateOrderCommand = {
      customerId: this.selectedCustomerId(),
      customerAddress: this.orderAddress.currentFor(!!this.selectedCustomerId()),
      items: this.buildOrderItemsFromCart(true),
      bundlePromotions: this.buildBundlePromotionsFromCart(true),
      specialInstructions: this.orderSpecialInstructions().trim() || null,
      status,
      ...this.seniorPwd.commandPart(),
      ...(event && {
        paymentMethod: event.paymentMethod,
        amountReceived: event.amountReceived ?? null,
        changeAmount: event.changeAmount ?? null,
        tips: event.tips ?? null,
      }),
    };

    this.offlineOrder
      .update(this.offlineLocalId, command, this.cart(), this.selectedCustomerName(), this.totalPrice())
      .then(() => {
        this.isSavingOrder.set(false);
        this.skipGuard = true;
        this.alertService.info(`Order ${this.offlineLocalId} updated offline.`);
        this.router.navigateByUrl(AppRoutes.OrdersList);
      })
      .catch(() => {
        this.isSavingOrder.set(false);
        this.alertService.error('Failed to update offline order.');
      });
  }

  private updateExistingOrder(
    status: OrderStatusEnum,
    event?: {
      paymentMethod: PaymentMethodEnum;
      amountReceived?: number;
      changeAmount?: number;
      tips?: number;
    },
  ): void {
    const order = this.currentOrder();
    if (!order) return;

    if (this.isSavingOrder()) {
      return;
    }

    this.isSavingOrder.set(true);

    const command: UpdateOrderCommand = {
      id: order.id,
      customerId: this.selectedCustomerId(),
      items: this.buildOrderItemsFromCart(),
      bundlePromotions: this.buildBundlePromotionsFromCart(),
      specialInstructions: this.orderSpecialInstructions().trim() || null,
      status,
      ...this.seniorPwd.commandPart(),
      ...(status === OrderStatusEnum.Completed && { expectedTotal: this.totalPrice() }),
      ...(event && {
        paymentMethod: event.paymentMethod,
        amountReceived: event.amountReceived ?? null,
        changeAmount: event.changeAmount ?? null,
        tips: event.tips ?? null,
      }),
    };

    this.orderService.updateOrder(command).subscribe({
      next: (saved) => {
        this.isSavingOrder.set(false);
        this.skipGuard = true;
        this.cartPersistence.clear();
        this.showStockWarnings(saved);
        this.router.navigateByUrl(AppRoutes.OrdersList);
      },
      error: (err) => {
        this.isSavingOrder.set(false);
        const message = err?.message || this.alertService.getUpdateErrorMessage('order');
        this.alertService.error(message);
        this.refreshPromotionsAfterChangedTotal(message);
        if (
          typeof message === 'string' &&
          message.toLowerCase().includes('order is already') &&
          message.toLowerCase().includes('cannot be updated')
        ) {
          this.skipGuard = true;
          this.router.navigateByUrl(AppRoutes.OrdersList);
        }
      },
    });
  }

  private restoreSavedCart(): void {
    this.cartPersistence.load().then((saved) => {
      if (saved && saved.items.length > 0) {
        this.cart.set(saved.items);
        this.seniorPwd.persons.set(saved.seniorPwdPersons ?? []);
        this.selectedCustomerId.set(saved.customerId);

        if (saved.customerId && saved.customerAddress) {
          this.orderAddress.set(saved.customerAddress, true);
        } else {
          this.fillOrderAddressFromCustomer();
        }

        this.orderSpecialInstructions.set(saved.specialInstructions);
      }

      // Enable auto-save only after restore completes to avoid overwriting with empty cart
      this.cartPersistenceReady = true;
      this.cdr.detectChanges();

      // Re-resolve cart image URLs from catalog cache (blob URLs are session-specific)
      this.refreshCartImageUrls();
      this.uncoverWhenSeniorPwdSwitchedOff();
    });
  }

  private refreshCartImageUrls(): void {
    const products = this.catalogCache.products();

    if (products.length === 0 || this.cart().length === 0) {
      return;
    }

    const productMap = new Map(products.map((p) => [p.id, p]));

    const enrichAddOnsForProduct = (
      ownerProductId: string,
      addOns?: CartAddOnDto[],
    ): CartAddOnDto[] | undefined => {
      if (!addOns?.length) {
        return addOns;
      }

      const addOnGroups = this.catalogCache.getAddOnsForProduct(ownerProductId);
      const addOnTypeById = new Map(
        addOnGroups.flatMap((group) =>
          group.options.map((option) => [option.id, group.type] as const),
        ),
      );
      const addOnOptionById = new Map(
        addOnGroups.flatMap((group) => group.options.map((option) => [option.id, option] as const)),
      );

      return addOns.map((addOn) => {
        const option = addOnOptionById.get(addOn.addOnId);
        const product = productMap.get(addOn.addOnId);
        return {
          ...addOn,
          name: option?.name ?? product?.name ?? addOn.name ?? 'Add-on',
          price: option?.overridePrice ?? option?.price ?? product?.price ?? addOn.price,
          addOnType: addOn.addOnType ?? addOnTypeById.get(addOn.addOnId),
        };
      });
    };

    const updated = this.cart().map((item) => {
      const product = productMap.get(item.productId);
      const bundleItems = item.bundleItems
        ?.map((bundleItem) => {
          const bundleProduct = productMap.get(bundleItem.productId);
          const enrichedAddOns = enrichAddOnsForProduct(bundleItem.productId, bundleItem.addOns);
          return bundleProduct
            ? { ...bundleItem, imageUrl: bundleProduct.imageUrl, addOns: enrichedAddOns }
            : { ...bundleItem, addOns: enrichedAddOns };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      const enrichedItemAddOns = enrichAddOnsForProduct(item.productId, item.addOns);

      return product
        ? { ...item, imageUrl: product.imageUrl, addOns: enrichedItemAddOns, bundleItems }
        : { ...item, addOns: enrichedItemAddOns, bundleItems };
    });

    this.cart.set(updated);
  }

  private applyFiltersToCache(): void {
    const { searchTerm } = this.filterForm.value;
    this.catalogSearchTerm.set(searchTerm ?? '');

    let items = [...this.productsCache()];

    if (searchTerm) {
      const lowerSearchTerm = searchTerm.toLowerCase();
      items = items.filter((p) => p.name.toLowerCase().includes(lowerSearchTerm));
    }

    this.products.set(items);
    this.ensureVisibleCatalogTab();
  }

  private ensureVisibleCatalogTab(): void {
    if (this.activeCatalogTab() === 'bundles') {
      if (this.hasPromos()) {
        return;
      }

      this.activeCatalogTab.set('products');
    }

    this.ensureVisibleProductTab();
  }

  private ensureVisibleProductTab(): void {
    const visibleTabs = this.visibleSubCategoryTabs();
    if (visibleTabs.length === 0) {
      return;
    }

    if (!visibleTabs.some((tab) => tab.id === this.activeSubCategoryTab())) {
      this.activeSubCategoryTab.set(visibleTabs[0].id);
    }
  }

  private scrollToSubCategory(tab: number): void {
    if (typeof window === 'undefined') {
      return;
    }

    const id = `subcategory-${tab}`;
    const target = document.getElementById(id);
    if (!target) {
      return;
    }

    this.isProgrammaticSubCategoryScroll = true;
    if (this.programmaticSubCategoryScrollTimeout !== null) {
      window.clearTimeout(this.programmaticSubCategoryScrollTimeout);
    }

    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    this.programmaticSubCategoryScrollTimeout = window.setTimeout(() => {
      this.isProgrammaticSubCategoryScroll = false;
      this.programmaticSubCategoryScrollTimeout = null;
    }, 700);
  }

  private scrollCatalogTabIntoView(tab: CatalogScrollTab): void {
    if (typeof document === 'undefined') {
      return;
    }

    const tabButton = document.querySelector(`[data-catalog-tab="${tab}"]`);
    if (!(tabButton instanceof HTMLElement)) {
      return;
    }

    tabButton.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }

  private setActiveCatalogTabFromScroll(tab: CatalogScrollTab): void {
    if (tab === 'bundles') {
      if (this.activeCatalogTab() === 'bundles') {
        return;
      }

      this.activeCatalogTab.set('bundles');
      this.scrollCatalogTabIntoView(tab);
      return;
    }

    if (this.activeCatalogTab() === 'products' && tab === this.activeSubCategoryTab()) {
      return;
    }

    this.activeCatalogTab.set('products');
    this.activeSubCategoryTab.set(tab);
    this.scrollCatalogTabIntoView(tab);
  }

  private getVisibleCatalogScrollSections(): { tab: CatalogScrollTab; sectionId: string }[] {
    if (this.activeCatalogTab() === 'bundles') {
      return this.hasPromos()
        ? [{ tab: 'bundles', sectionId: 'catalog-bundles' }]
        : [];
    }

    return this.visibleSubCategoryTabs().map((tab) => ({
      tab: tab.id,
      sectionId: `subcategory-${tab.id}`,
    }));
  }

  private loadBundlePromotions(): void {
    this.isLoadingPromotions.set(true);
    this.catalogCache
      .load()
      .then(() => {
        this.bundlePromotions.set(this.catalogCache.bundlePromotions());
      })
      .finally(() => this.isLoadingPromotions.set(false));
  }

  private loadDiscountedProductPromotions(): void {
    this.isLoadingDiscountedPromotions.set(true);
    this.promotionService.getActiveDiscountedProductPromotions(true).subscribe({
      next: (promos) => {
        this.discountedProductPromotions.set(promos);
        this.isLoadingDiscountedPromotions.set(false);
      },
      error: () => {
        // Offline (or the call failed): use the discounts saved with the catalog, so the cart prices them as before.
        this.discountedProductPromotions.set(this.catalogCache.discountedPromotions());
        this.isLoadingDiscountedPromotions.set(false);
      },
    });
  }

  private buildOrderItemsFromCart(withQuotes = false): OrderItemRequestDto[] {
    const items: OrderItemRequestDto[] = [];
    const promotionTypeById = new Map(
      this.bundlePromotions().map((promo) => [promo.id, promo.typeId]),
    );

    for (const line of this.cart()) {
      if (line.bundleItems?.length) {
        const promotionType =
          line.bundlePromotionTypeId ??
          (line.bundlePromotionId ? promotionTypeById.get(line.bundlePromotionId) : null) ??
          null;

        for (const bundleItem of line.bundleItems) {
          items.push({
            productId: bundleItem.productId,
            quantity:
              promotionType === PromotionTypeEnum.MixMatch
                ? Math.max(1, bundleItem.qty)
                : Math.max(1, line.qty) * Math.max(1, bundleItem.qty),
            addOns: groupAddOns(bundleItem.addOns, withQuotes),
            specialInstructions: line.specialInstructions || null,
            bundlePromotionId: line.bundlePromotionId ?? null,
            ...(withQuotes && { quotedPrice: bundleItem.price }),
          });
        }

        continue;
      }

      const best = withQuotes ? this.getBestDiscountedPromo(line) : null;
      // A line only part covered by a limit is sent as two lines when it carries quotes (an offline sale), as the shop saves it.
      const covered = best ? best.quantity : 0;
      const segments = best && covered < line.qty ? [covered, line.qty - covered] : [line.qty];
      segments.forEach((quantity, index) => {
        const discounted = !!best && index === 0;
        items.push({
          productId: line.productId,
          quantity,
          addOns: groupAddOns(line.addOns, withQuotes),
          specialInstructions: line.specialInstructions || null,
          bundlePromotionId: null,
          ...(isCoveredLine(line) && { seniorPwdPersonIndex: line.seniorPwdPersonIndex }),
          ...(withQuotes && {
            quotedPrice: discounted ? best.price : line.price,
            quotedOriginalPrice: line.price,
            quotedPromoLabel: discounted
              ? formatPromoLabel(best.rule, line.price, addOnsTotal(line.addOns))
              : null,
            discountPromotionId: discounted ? (best.rule.promotionKey ?? null) : null,
          }),
        });
      });
    }

    return items;
  }

  private buildBundlePromotionsFromCart(withQuotes = false): OrderBundlePromotionRequestDto[] {
    const grouped = new Map<string, OrderBundlePromotionRequestDto>();

    for (const line of this.cart()) {
      if (!line.bundlePromotionId || !(line.bundleItems?.length ?? 0)) {
        continue;
      }

      const current = grouped.get(line.bundlePromotionId);
      if (current) {
        current.quantity += Math.max(1, line.qty);
        continue;
      }

      grouped.set(line.bundlePromotionId, {
        promotionId: line.bundlePromotionId,
        quantity: Math.max(1, line.qty),
        ...(withQuotes && { quotedUnitPrice: line.price }),
      });
    }

    return [...grouped.values()];
  }

  private resolveProductForCartItem(item: CartItemDto): ProductDto {
    const product =
      this.catalogCache.products().find((p) => p.id === item.productId) ??
      this.productsCache().find((p) => p.id === item.productId) ??
      this.products().find((p) => p.id === item.productId);

    if (product) {
      return product;
    }

    return {
      id: item.productId,
      name: item.name,
      code: item.productId,
      description: null,
      price: item.price,
      category: SYSTEM_CATALOG_IDS.otherCategory,
      subCategory: null,
      isAddOn: false,
      isActive: true,
      createdAt: '',
      createdBy: '',
      updatedAt: null,
      updatedBy: null,
      imageUrl: item.imageUrl,
      priceHistory: [],
      addOnCount: 0,
      overridePrice: null,
    };
  }

  private catalogProducts(): ProductDto[] {
    const catalogProducts = this.catalogCache.products();
    return this.productsCache().length > 0 ? this.productsCache() : catalogProducts;
  }

  private openBundleSelector(
    bundle: BundlePromotionSelection,
    options?: { quantity?: number; specialInstructions?: string | null; editIndex?: number | null },
  ): void {
    const hasAvailableItems = bundleCartItems(
      bundle,
      this.catalogProducts(),
      (productId) => this.catalogCache.getAddOnsForProduct(productId),
    ).length > 0;
    if (!hasAvailableItems) {
      this.alertService.error('Bundle products are unavailable in the current catalog.');
      return;
    }

    this.pendingBundleSelection.set(bundle);
    const customGroups =
      bundle.typeId === PromotionTypeEnum.MixMatch
        ? mixMatchOptionGroups(bundle, this.catalogProducts())
        : undefined;
    const preselectedAddOns =
      bundle.typeId === PromotionTypeEnum.MixMatch
        ? preselectedMixMatchOptions(bundle, this.catalogProducts())
        : undefined;

    this.addonSelector().open(
      {
        id: bundle.id,
        name: bundle.name,
        code: bundle.id,
        description: null,
        price: bundle.bundlePrice,
        category: SYSTEM_CATALOG_IDS.otherCategory,
        subCategory: null,
        isAddOn: false,
        isActive: bundle.isActive,
        createdAt: bundle.createdAt ?? '',
        createdBy: bundle.createdBy ?? '',
        updatedAt: bundle.updatedAt ?? null,
        updatedBy: bundle.updatedBy ?? null,
        imageUrl: bundle.imageUrl ?? null,
        priceHistory: [],
        addOnCount: 0,
        overridePrice: null,
      },
      {
        quantity: options?.quantity ?? 1,
        addOns: preselectedAddOns,
        specialInstructions: options?.specialInstructions ?? null,
        editIndex: options?.editIndex ?? null,
        customGroups,
        requiredSelectionCount:
          bundle.typeId === PromotionTypeEnum.MixMatch
            ? Math.max(1, bundle.requiredQuantity ?? 1)
            : null,
        scaleRequiredSelectionByQuantity: bundle.typeId === PromotionTypeEnum.MixMatch,
        maxSelectionPerOption:
          bundle.typeId === PromotionTypeEnum.MixMatch
            ? (bundle.maxSelectionsPerOrder ?? null)
            : null,
        subtitleText:
          bundle.typeId === PromotionTypeEnum.MixMatch
            ? 'Select mix & match items'
            : 'Customize your order',
      },
    );
  }

  private upsertBundleCartLine(
    bundle: BundlePromotionSelection,
    quantity: number,
    specialInstructions?: string | null,
    editIndex?: number | null,
  ): void {
    const bundleItems = bundleCartItems(
      bundle,
      this.catalogProducts(),
      (productId) => this.catalogCache.getAddOnsForProduct(productId),
    );
    if (bundleItems.length === 0) {
      this.alertService.error('Bundle products are unavailable in the current catalog.');
      return;
    }

    const line: CartItemDto = {
      productId: bundle.id,
      name: bundle.name,
      price: bundle.bundlePrice,
      qty: Math.max(1, quantity || 1),
      imageUrl: bundle.imageUrl ?? null,
      addOns: undefined,
      specialInstructions: specialInstructions || null,
      bundlePromotionId: bundle.id,
      bundlePromotionName: bundle.name,
      bundlePromotionTypeId: bundle.typeId,
      bundleRequiredSelectionCount:
        bundle.typeId === PromotionTypeEnum.MixMatch ? (bundle.requiredQuantity ?? null) : null,
      bundleMaxSelectionPerOption:
        bundle.typeId === PromotionTypeEnum.MixMatch
          ? (bundle.maxSelectionsPerOrder ?? null)
          : null,
      bundleItems,
    };

    if (editIndex !== null && editIndex !== undefined) {
      const current = this.cart();
      if (editIndex < 0 || editIndex >= current.length) {
        return;
      }

      this.cart.set(current.map((item, index) => (index === editIndex ? line : item)));
      return;
    }

    const existingIndex = this.cart().findIndex(
      (item) => item.bundlePromotionId === bundle.id && (item.bundleItems?.length ?? 0) > 0,
    );

    if (existingIndex < 0) {
      this.cart.set([...this.cart(), line]);
      return;
    }

    const current = this.cart();
    const existing = current[existingIndex];

    const mergedBundleItems =
      bundle.typeId === PromotionTypeEnum.MixMatch
        ? (() => {
            const mergedByProductId = new Map<string, CartBundleItemDto>();
            for (const item of existing.bundleItems ?? []) {
              mergedByProductId.set(item.productId, { ...item, qty: Math.max(1, item.qty) });
            }

            for (const item of line.bundleItems ?? []) {
              const currentItem = mergedByProductId.get(item.productId);
              if (currentItem) {
                currentItem.qty += Math.max(1, item.qty);
              } else {
                mergedByProductId.set(item.productId, { ...item, qty: Math.max(1, item.qty) });
              }
            }

            return [...mergedByProductId.values()].sort((a, b) => a.name.localeCompare(b.name));
          })()
        : (existing.bundleItems ?? line.bundleItems);

    const mergedLine: CartItemDto = {
      ...existing,
      qty: Math.max(1, existing.qty) + Math.max(1, line.qty),
      bundlePromotionTypeId: line.bundlePromotionTypeId ?? existing.bundlePromotionTypeId ?? null,
      bundleRequiredSelectionCount:
        line.bundleRequiredSelectionCount ?? existing.bundleRequiredSelectionCount ?? null,
      bundleMaxSelectionPerOption:
        line.bundleMaxSelectionPerOption ?? existing.bundleMaxSelectionPerOption ?? null,
      specialInstructions: existing.specialInstructions || line.specialInstructions || null,
      bundleItems: mergedBundleItems,
    };

    this.cart.set(current.map((item, index) => (index === existingIndex ? mergedLine : item)));
  }

  private openMixMatchBundleEditorForQuantity(index: number, quantity: number): void {
    const item = this.cart()[index];
    if (!item || !item.bundlePromotionId) {
      return;
    }

    this.promotionService.getMixMatchPromotion(item.bundlePromotionId).subscribe({
      next: (promo) => {
        const selectedCountByProductId = new Map<string, number>(
          (item.bundleItems ?? []).map((bundleItem) => [
            bundleItem.productId,
            Math.max(0, bundleItem.qty),
          ]),
        );

        const hydrated: BundlePromotionSelection = {
          id: promo.id,
          name: promo.name,
          typeId: PromotionTypeEnum.MixMatch,
          isActive: promo.isActive,
          imageUrl: promo.imageUrl,
          createdAt: promo.createdAt,
          createdBy: promo.createdBy,
          updatedAt: promo.updatedAt,
          updatedBy: promo.updatedBy,
          bundlePrice: promo.bundlePrice,
          requiredQuantity: promo.requiredQuantity,
          maxSelectionsPerOrder: promo.maxSelectionsPerOrder,
          items: promo.items
            .map((promoItem) => ({
              productId: promoItem.productId,
              quantity: selectedCountByProductId.get(promoItem.productId) ?? 0,
              addOns: promoItem.addOns.map((addOn) => ({
                addOnProductId: addOn.addOnProductId,
                quantity: addOn.quantity,
              })),
            }))
            .sort((a, b) => {
              const aName =
                this.catalogCache.products().find((p) => p.id === a.productId)?.name ?? '';
              const bName =
                this.catalogCache.products().find((p) => p.id === b.productId)?.name ?? '';
              return aName.localeCompare(bName);
            }),
        };

        this.openBundleSelector(hydrated, {
          quantity,
          specialInstructions: item.specialInstructions ?? null,
          editIndex: index,
        });
      },
      error: (err: Error) =>
        this.alertService.error(
          err.message || this.alertService.getLoadErrorMessage('bundle promotion'),
        ),
    });
  }

  private toBundlePromotionSelectionFromFixedBundle(
    bundle: FixedBundlePromotionDto,
  ): BundlePromotionSelection {
    return {
      id: bundle.id,
      name: bundle.name,
      typeId: PromotionTypeEnum.FixedBundle,
      isActive: bundle.isActive,
      imageUrl: bundle.imageUrl,
      createdAt: bundle.createdAt,
      createdBy: bundle.createdBy,
      updatedAt: bundle.updatedAt,
      updatedBy: bundle.updatedBy,
      bundlePrice: bundle.bundlePrice,
      items: bundle.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        addOns: item.addOns.map((addOn) => ({
          addOnProductId: addOn.addOnProductId,
          quantity: addOn.quantity,
        })),
      })),
    };
  }

  private toBundlePromotionSelectionFromMixMatch(
    promo: MixMatchPromotionDto,
  ): BundlePromotionSelection {
    return {
      id: promo.id,
      name: promo.name,
      typeId: PromotionTypeEnum.MixMatch,
      isActive: promo.isActive,
      imageUrl: promo.imageUrl,
      createdAt: promo.createdAt,
      createdBy: promo.createdBy,
      updatedAt: promo.updatedAt,
      updatedBy: promo.updatedBy,
      bundlePrice: promo.bundlePrice,
      requiredQuantity: promo.requiredQuantity,
      maxSelectionsPerOrder: promo.maxSelectionsPerOrder,
      items: promo.items.map((item) => ({
        productId: item.productId,
        quantity: 0,
        addOns: item.addOns.map((addOn) => ({
          addOnProductId: addOn.addOnProductId,
          quantity: addOn.quantity,
        })),
      })),
    };
  }

  private kitchenReminder(): string {
    return this.planStore.isKnown() && this.planStore.hasFeature('kitchen')
      ? ' Offline: tell the kitchen.'
      : '';
  }
}
