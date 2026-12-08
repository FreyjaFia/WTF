import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, RouteReuseStrategy } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import {
  authInterceptor,
  branchInterceptor,
  subscriptionInterceptor,
  timezoneInterceptor,
  utcDateInterceptor,
} from '@core/interceptors';

import { ParamAwareRouteReuseStrategy } from '@core/services/param-aware-route-reuse-strategy';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    { provide: RouteReuseStrategy, useClass: ParamAwareRouteReuseStrategy },
    provideHttpClient(withInterceptors([timezoneInterceptor, utcDateInterceptor, authInterceptor, branchInterceptor, subscriptionInterceptor])),
    provideServiceWorker('ngsw-worker.js', { enabled: !isDevMode() }),
  ],
};
