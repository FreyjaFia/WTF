import { ActivatedRouteSnapshot, BaseRouteReuseStrategy } from '@angular/router';

export class ParamAwareRouteReuseStrategy extends BaseRouteReuseStrategy {
  // Angular reuses a component when only its route params change, and most detail pages read the id once on load.
  // Rebuilding the component for a different id makes every detail page show the new record.
  public override shouldReuseRoute(future: ActivatedRouteSnapshot, curr: ActivatedRouteSnapshot): boolean {
    return super.shouldReuseRoute(future, curr) && sameParams(future.params, curr.params);
  }
}

function sameParams(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}
