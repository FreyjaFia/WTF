import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { BranchService } from './branch.service';
import { RecordNavigationService } from './record-navigation.service';

describe('RecordNavigationService', () => {
  function setup(switches: boolean) {
    const switchForRecord = vi.fn().mockReturnValue(switches);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: BranchService, useValue: { switchForRecord } }],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    return { service: TestBed.inject(RecordNavigationService), switchForRecord, navigate };
  }

  it('opens the page through the router when no branch switch is needed', () => {
    const { service, switchForRecord, navigate } = setup(false);

    service.open('/orders/details/o1', 'b-1');

    expect(switchForRecord).toHaveBeenCalledWith('b-1', '/orders/details/o1');
    expect(navigate).toHaveBeenCalledWith('/orders/details/o1');
  });

  it('leaves the opening to the branch switch when it takes over', () => {
    const { service, navigate } = setup(true);

    service.open('/kitchen', 'b-2');

    expect(navigate).not.toHaveBeenCalled();
  });

  it('does nothing without a path', () => {
    const { service, switchForRecord, navigate } = setup(false);

    service.open(null, 'b-2');

    expect(switchForRecord).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
