import { ActivatedRouteSnapshot } from '@angular/router';
import { ParamAwareRouteReuseStrategy } from './param-aware-route-reuse-strategy';

function snapshot(routeConfig: object | null, params: Record<string, string>): ActivatedRouteSnapshot {
  return { routeConfig, params } as unknown as ActivatedRouteSnapshot;
}

describe('ParamAwareRouteReuseStrategy', () => {
  const strategy = new ParamAwareRouteReuseStrategy();
  const config = { path: ':id' };

  it('reuses the route when the params are the same', () => {
    expect(strategy.shouldReuseRoute(snapshot(config, { id: '1' }), snapshot(config, { id: '1' }))).toBe(true);
  });

  it('rebuilds the route when the id changes', () => {
    expect(strategy.shouldReuseRoute(snapshot(config, { id: '2' }), snapshot(config, { id: '1' }))).toBe(false);
  });

  it('does not reuse a different route', () => {
    expect(strategy.shouldReuseRoute(snapshot({ path: 'a' }, {}), snapshot({ path: 'b' }, {}))).toBe(false);
  });
});
