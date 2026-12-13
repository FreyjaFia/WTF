import { Component, input, output } from '@angular/core';

export interface BranchPickerRow {
  branchId: string;
  name: string;
  code: string;
  isMain: boolean;
  locked: boolean;
}

export type BranchPickerMode = 'all' | 'some';

@Component({
  selector: 'app-branch-picker',
  templateUrl: './branch-picker.html',
})
export class BranchPickerComponent {
  public readonly rows = input.required<BranchPickerRow[]>();
  public readonly mode = input<BranchPickerMode>('all');
  public readonly selected = input<ReadonlySet<string>>(new Set());
  public readonly disabled = input(false);
  public readonly canPickAll = input(true);
  public readonly legend = input('Branches');
  public readonly allLabel = input('Every branch');
  public readonly someLabel = input('Only the branches I pick');
  public readonly checkLabel = input('Branch');
  public readonly testIdPrefix = input('branch-picker');
  public readonly summary = input('');
  public readonly emptyMessage = input('');
  public readonly showEmpty = input(false);
  public readonly note = input<(row: BranchPickerRow) => string | null>(() => null);

  public readonly modeChange = output<BranchPickerMode>();
  public readonly toggled = output<string>();
}
