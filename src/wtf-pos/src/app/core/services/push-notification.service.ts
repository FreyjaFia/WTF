import { HttpClient } from '@angular/common/http';
import { Injectable, NgZone, OnDestroy, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { Device } from '@capacitor/device';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import { environment } from '@environments/environment.development';
import { initializeApp } from 'firebase/app';
import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { Subscription, firstValueFrom } from 'rxjs';

import { ServiceErrorMessages } from '@core/messages';
import { AppRoutes } from '@shared/constants/app-routes';
import { safeAppPath } from '@shared/utils/safe-app-path';
import { AlertService } from './alert.service';
import { AuthService } from './auth.service';
import { BranchService } from './branch.service';
import { HuaweiPush } from './huawei-push.plugin';
import { NotificationService } from './notification.service';

type PushPlatform = 'web' | 'android' | 'huawei';

/** Whether this device can ring: on (permission and a registered token), off (tap to turn on), blocked in settings, or not able. */
export type DeviceAlertState = 'on' | 'off' | 'blocked' | 'unsupported';

/** The `type` the API sends for an order a customer placed through their link (it waits for approval). */
export const PUSH_TYPE_ONLINE_ORDER = 'online-order';
export const PUSH_TYPE_ORDER_MESSAGE = 'order-message';
export const PUSH_TYPE_STOCK_ALERT = 'stock-alert';
export const PUSH_TYPE_NOTIFICATION = 'notification';
export const PUSH_TYPE_KITCHEN_ORDER = 'kitchen-order';
export const PUSH_TYPE_KITCHEN_CHANGE = 'kitchen-change';
export const PUSH_TYPE_KITCHEN_STOP = 'kitchen-stop';
export const PUSH_TYPE_ORDER_READY = 'order-ready';

@Injectable({ providedIn: 'root' })
export class PushNotificationService implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly alerts = inject(AlertService);
  private readonly zone = inject(NgZone);
  private readonly router = inject(Router);
  private readonly branchService = inject(BranchService);
  private readonly notifications = inject(NotificationService);
  private readonly baseUrl = `${environment.apiUrl}/push`;
  private loginSub: Subscription | null = null;
  private tokenSub: Subscription | null = null;
  private initialized = false;
  private androidListenersReady = false;
  private androidDeviceId: string | null = null;
  private readonly _deviceState = signal<DeviceAlertState>('off');

  public readonly deviceState = this._deviceState.asReadonly();

  public init(): void {
    if (this.initialized) {
      return;
    }

    this.initialized = true;
    void this.refreshDeviceState();
    this.loginSub = this.auth.isLoggedIn$.subscribe((isLoggedIn) => {
      if (isLoggedIn) {
        void this.register();
      } else {
        void this.unregister();
      }
    });

    this.tokenSub = this.auth.tokenRefreshed$.subscribe(() => {
      void this.register();
    });
  }

  public ngOnDestroy(): void {
    this.loginSub?.unsubscribe();
    this.tokenSub?.unsubscribe();
  }

  public triggerRefresh(): void {
    void this.register();
  }

  /** Called from a tap ("Turn on alerts"), because a browser only shows its permission question after one. */
  public async enableAlerts(): Promise<void> {
    await this.register();
    await this.refreshDeviceState();
  }

  public async refreshDeviceState(): Promise<void> {
    this._deviceState.set(await this.readDeviceState());
  }

  private async readDeviceState(): Promise<DeviceAlertState> {
    const hasToken = !!localStorage.getItem('pushToken');
    if (Capacitor.isNativePlatform()) {
      try {
        const permission = await PushNotifications.checkPermissions();
        if (permission.receive === 'denied') {
          return 'blocked';
        }

        return permission.receive === 'granted' && hasToken ? 'on' : 'off';
      } catch {
        return 'unsupported';
      }
    }

    if (typeof Notification === 'undefined') {
      return 'unsupported';
    }

    if (Notification.permission === 'denied') {
      return 'blocked';
    }

    if (Notification.permission === 'granted' && hasToken) {
      return 'on';
    }

    return environment.firebaseConfig && environment.firebaseVapidKey ? 'off' : 'unsupported';
  }

  private async register(): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      await this.registerAndroid();
      return;
    }

    await this.registerWeb();
  }

  private async unregister(): Promise<void> {
    const token = localStorage.getItem('pushToken');
    const platform = localStorage.getItem('pushPlatform');
    if (!token || !platform) {
      return;
    }

    try {
      await firstValueFrom(
        this.http.post<void>(`${this.baseUrl}/unsubscribe`, { token, platform }),
      );
    } catch (_error) {
      void _error;
    }

    localStorage.removeItem('pushToken');
    localStorage.removeItem('pushPlatform');
    void this.refreshDeviceState();
  }

  private async registerWeb(): Promise<void> {
    if (!environment.firebaseConfig || !environment.firebaseVapidKey) {
      return;
    }

    if (!(await isSupported())) {
      return;
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return;
    }

    const app = initializeApp(environment.firebaseConfig);
    const messaging = getMessaging(app);
    const swRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    // getToken needs an active worker; subscribing right after register() can fail otherwise.
    await this.waitForActiveWorker(swRegistration);
    const token = await getToken(messaging, {
      vapidKey: environment.firebaseVapidKey,
      serviceWorkerRegistration: swRegistration,
    });

    if (!token) {
      return;
    }

    await this.registerToken(token, 'web');

    onMessage(messaging, (payload) => {
      this.zone.run(() => {
        this.refreshNotifications(payload.data);
        const notification = payload.notification;
        if (!notification?.title || Notification.permission !== 'granted') {
          return;
        }

        const data = payload.data || {};
        const path = this.resolveOrderPath(data, AppRoutes.OrderEditorById);
        const targetUrl = new URL(safeAppPath(path), window.location.origin).toString();

        const systemNotification = new Notification(notification.title, {
          body: notification.body,
          icon: 'assets/images/icon-192.png',
          // The same tag replaces the banner already shown for that order instead of stacking another.
          tag: data['tag'],
          data: payload.data || {},
        });

        systemNotification.onclick = () => {
          window.focus();
          window.location.assign(targetUrl);
        };
      });
    });
  }

  private async waitForActiveWorker(registration: ServiceWorkerRegistration): Promise<void> {
    if (registration.active) {
      return;
    }

    const worker = registration.installing ?? registration.waiting;
    if (!worker) {
      return;
    }

    await new Promise<void>((resolve) => {
      const onChange = (): void => {
        if (worker.state === 'activated' || worker.state === 'redundant') {
          worker.removeEventListener('statechange', onChange);
          resolve();
        }
      };
      worker.addEventListener('statechange', onChange);
      onChange();
    });
  }

  private async registerAndroid(): Promise<void> {
    const permissions = await PushNotifications.requestPermissions();
    if (permissions.receive !== 'granted') {
      return;
    }

    const localPermissions = await LocalNotifications.requestPermissions();
    if (localPermissions.display !== 'granted') {
      // Continue; push registration still works without local notifications.
      void localPermissions;
    }

    await LocalNotifications.createChannel({
      id: 'orders',
      name: 'Orders',
      description: 'Order notifications',
      importance: 5,
      visibility: 1,
      sound: 'default',
    });

    const deviceId = await Device.getId();
    this.androidDeviceId = deviceId.identifier;

    const huaweiToken = await this.tryHuaweiToken();
    if (huaweiToken) {
      await this.registerToken(huaweiToken, 'huawei', this.androidDeviceId);
      return;
    }

    await PushNotifications.register();

    if (!this.androidListenersReady) {
      this.androidListenersReady = true;
      PushNotifications.addListener('registration', (token) => {
        void this.registerToken(token.value, 'android', this.androidDeviceId);
      });

      PushNotifications.addListener('registrationError', (_error) => {
        void _error;
      });

      PushNotifications.addListener('pushNotificationReceived', (notification) => {
        this.refreshNotifications(this.extractNotificationData(notification.data));
        void this.showLocalNotification(notification);
      });

      PushNotifications.addListener('pushNotificationActionPerformed', (event) => {
        const data = this.extractNotificationData(event.notification?.data);
        const path =
          data['type'] === PUSH_TYPE_ONLINE_ORDER || data['orderId']
            ? this.resolveOrderPath(data, AppRoutes.OrderDetailsById)
            : (data['path'] ?? '');
        if (path) {
          void this.navigateToPath(path, data['branchId']);
        }
      });

      LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
        const path = event.notification?.extra?.path as string | undefined;
        if (path) {
          void this.navigateToPath(path, event.notification?.extra?.branchId as string | undefined);
        }
      });
    }
  }

  private async tryHuaweiToken(): Promise<string | null> {
    try {
      const availability = await HuaweiPush.isAvailable();
      if (!availability.available) {
        return null;
      }

      const tokenResult = await HuaweiPush.getToken();
      return tokenResult.token ?? null;
    } catch {
      return null;
    }
  }

  private async registerToken(
    token: string,
    platform: PushPlatform,
    deviceId: string | null = null,
  ): Promise<void> {
    const payload = { token, platform, deviceId };
    await firstValueFrom(this.http.post<void>(`${this.baseUrl}/subscribe`, payload));
    localStorage.setItem('pushToken', token);
    localStorage.setItem('pushPlatform', platform);
    void this.refreshDeviceState();
  }

  private async showLocalNotification(notification: {
    title?: string;
    body?: string;
    data?: Record<string, string>;
  }): Promise<void> {
    if (!notification?.title && !notification?.body) {
      return;
    }

    const data = notification.data || {};
    const path = this.resolveOrderPath(data, AppRoutes.OrderDetailsById);
    const id = Math.floor(Math.random() * 1_000_000);

    await LocalNotifications.schedule({
      notifications: [
        {
          id,
          title: notification.title ?? 'WTF POS',
          body: notification.body ?? '',
          extra: { path, branchId: data['branchId'] },
          channelId: 'orders',
          smallIcon: 'ic_stat_wtfv2',
        },
      ],
    });
  }

  /**
   * Where tapping a notification goes. An order a customer placed through their link waits for approval and cannot be
   * opened in the order editor, so those always open the orders list (where the Awaiting approval banner is), even if
   * a payload names the editor or only an order id. Everything else keeps its explicit path, then its order, then the list.
   */
  private resolveOrderPath(
    data: Record<string, string>,
    pathForOrder: (orderId: string) => string,
  ): string {
    if (data['type'] === PUSH_TYPE_ONLINE_ORDER) {
      const path = data['path'];
      return path && !path.startsWith('/orders/editor') ? safeAppPath(path) : AppRoutes.OrdersList;
    }

    const orderId = data['orderId'];
    const path = safeAppPath(data['path'] || (orderId ? pathForOrder(String(orderId)) : AppRoutes.OrdersList));

    // A chat message opens its order with the chat panel already open.
    return data['type'] === PUSH_TYPE_ORDER_MESSAGE && data['chat'] === 'open' && !path.includes('?')
      ? `${path}?chat=open`
      : path;
  }

  // A notification arriving while the app is open updates the unread count at once (the old stock-alert type too).
  private refreshNotifications(data: Record<string, string> | undefined): void {
    const type = data?.['type'];
    if (type === PUSH_TYPE_NOTIFICATION || type === PUSH_TYPE_STOCK_ALERT) {
      this.zone.run(() => this.notifications.refreshCounts());
    }
  }

  private async navigateToPath(rawPath: string, branchId?: string): Promise<void> {
    const path = safeAppPath(rawPath);
    const canNavigate = await this.ensureSession();
    if (!canNavigate) {
      this.zone.run(() => {
        this.alerts.error(ServiceErrorMessages.Auth.SessionExpired);
        this.router.navigateByUrl(AppRoutes.Login, { replaceUrl: true });
      });
      return;
    }

    this.zone.run(() => {
      if (this.branchService.switchForRecord(branchId, path)) {
        return;
      }

      this.router.navigateByUrl(path).catch(() => {
        window.location.assign(path);
      });
    });
  }

  private extractNotificationData(payload: unknown): Record<string, string> {
    if (!payload) {
      return {};
    }

    if (typeof payload === 'string') {
      try {
        return JSON.parse(payload) as Record<string, string>;
      } catch {
        return {};
      }
    }

    if (typeof payload === 'object') {
      return payload as Record<string, string>;
    }

    return {};
  }

  private async ensureSession(): Promise<boolean> {
    if (this.auth.isTokenValid()) {
      return true;
    }

    const refreshToken = this.auth.getRefreshToken();
    if (!refreshToken) {
      return false;
    }

    try {
      return await firstValueFrom(this.auth.refreshToken());
    } catch {
      return false;
    }
  }
}
