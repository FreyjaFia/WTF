import { Component, computed, input, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog';
import { VoidManagerApproval } from '@shared/models';

@Component({
  selector: 'app-manager-approval-dialog',
  imports: [ReactiveFormsModule, ConfirmDialogComponent],
  templateUrl: './manager-approval-dialog.html',
  host: { class: 'contents' },
})
export class ManagerApprovalDialogComponent {
  public readonly actionLabel = input('Approve');
  public readonly orderNumberText = input.required<string>();
  public readonly isBusy = input(false);
  public readonly errorMessage = input<string | null>(null);

  public readonly approved = output<VoidManagerApproval>();
  public readonly cancelled = output<void>();

  protected readonly submitted = signal(false);
  protected readonly form = new FormGroup({
    username: new FormControl<string>('', { nonNullable: true, validators: [Validators.required] }),
    password: new FormControl<string>('', { nonNullable: true, validators: [Validators.required] }),
  });
  protected readonly usernameError = computed(() =>
    this.submitted() && this.form.controls.username.invalid ? 'Enter the manager name.' : null,
  );
  protected readonly passwordError = computed(() =>
    this.submitted() && this.form.controls.password.invalid ? 'Enter the manager password.' : null,
  );

  protected submit(): void {
    if (this.isBusy()) {
      return;
    }

    this.submitted.set(true);
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      return;
    }

    const { username, password } = this.form.getRawValue();
    this.approved.emit({ username: username.trim(), password });
    this.form.controls.password.reset('');
    this.submitted.set(false);
  }
}
