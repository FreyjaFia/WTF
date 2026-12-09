import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { BranchService } from './branch.service';

@Injectable({ providedIn: 'root' })
export class RecordNavigationService {
  private readonly router = inject(Router);
  private readonly branchService = inject(BranchService);

  // The one way a bell row, a notification row or a push tap opens a page. When the record is in another branch the person may
  // use, the app switches to it and loads the page there; otherwise the router opens the page from wherever the person is.
  public open(path: string | null | undefined, branchId?: string | null): void {
    if (!path) {
      return;
    }

    if (this.branchService.switchForRecord(branchId, path)) {
      return;
    }

    void this.router.navigateByUrl(path);
  }
}
