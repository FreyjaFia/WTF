import { CommonModule, Location } from '@angular/common';
import { Component, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  AlertService,
  AuthService,
  ModalStackService,
  RoleService,
  UserService,
} from '@core/services';
import { AvatarComponent, IconComponent, PageTitleComponent } from '@shared/components';
import { UserBranchAccessComponent } from '@shared/components/user-branch-access/user-branch-access';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog';
import { CreateUserDto, UpdateUserDto, UserRoleEnum } from '@shared/models';
import { OWNER_PASSWORD_MIN_LENGTH } from '@shared/calculations/password-rules';
import { AppRoutes } from '@shared/constants/app-routes';
import { PermissionKey } from '@shared/permissions';
import { userRoleLabel } from '@shared/utils/user-role-label';
import { jwtDecode } from 'jwt-decode';
import { of, switchMap } from 'rxjs';

interface UserRoleOption {
  label: string;
  value: number;
  description?: string | null;
}

// Same minimum the API enforces when you change your own password.
const PROFILE_PASSWORD_MIN_LENGTH = 8;

@Component({
  selector: 'app-user-editor',
  imports: [
    CommonModule,
    UserBranchAccessComponent,
    ReactiveFormsModule,
    IconComponent,
    AvatarComponent,
    ConfirmDialogComponent,
    PageTitleComponent,
  ],
  templateUrl: './user-editor.html',
  host: {
    class: 'block h-full',
  },
})
export class UserEditorComponent implements OnInit {
  private readonly userService = inject(UserService);
  private readonly roleService = inject(RoleService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly alertService = inject(AlertService);
  private readonly authService = inject(AuthService);
  private readonly location = inject(Location);
  private readonly modalStack = inject(ModalStackService);

  private readonly branchAccess = viewChild(UserBranchAccessComponent);

  // UI state signals
  protected readonly isEditMode = signal(false);
  protected readonly canEditBranchAccess = (): boolean => this.isEditMode() && this.authService.canManageBranches();
  protected readonly isProfileMode = signal(false);
  protected readonly isLoading = signal(false);
  protected readonly isSaving = signal(false);
  protected readonly showCurrentPassword = signal(false);
  protected readonly showPassword = signal(false);
  protected readonly showConfirmPassword = signal(false);
  protected readonly recommendedPasswordLength = OWNER_PASSWORD_MIN_LENGTH;
  protected readonly userFullNameLabel = signal('');
  protected readonly lastUpdatedAt = signal<string | null>(null);
  protected currentUserRoleLabel = 'Unknown';
  private readonly allUserRoleOptions: UserRoleOption[] = [
    { label: 'Owner', value: UserRoleEnum.Owner },
    { label: 'Admin', value: UserRoleEnum.Admin },
    { label: 'Cashier', value: UserRoleEnum.Cashier },
    { label: 'Admin Viewer', value: UserRoleEnum.AdminViewer },
    { label: 'Item Manager', value: UserRoleEnum.ItemManager },
    { label: 'Stock Manager', value: UserRoleEnum.StockManager },
    { label: 'Kitchen', value: UserRoleEnum.Kitchen },
  ];
  protected readonly userRoleOptions = signal<UserRoleOption[]>([...this.allUserRoleOptions]);
  protected readonly isOwnAccount = signal(false);

  // Image upload signals
  protected readonly isUploading = signal(false);
  protected readonly isDeletingImage = signal(false);
  protected readonly isBusy = computed(
    () => this.isSaving() || this.isUploading() || this.isDeletingImage(),
  );
  protected readonly isDragging = signal(false);
  protected readonly selectedFile = signal<File | null>(null);
  protected readonly imagePreview = signal<string | null>(null);
  protected readonly currentImageUrl = signal<string | null>(null);

  // Form group
  protected readonly userForm = new FormGroup(
    {
      firstName: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.maxLength(100)],
      }),
      lastName: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.maxLength(100)],
      }),
      username: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.maxLength(100)],
      }),
      roleId: new FormControl<number | null>(null),
      // Only used on the profile page, where changing your own password requires the current one.
      currentPassword: new FormControl('', {
        nonNullable: false,
        validators: [Validators.maxLength(100)],
      }),
      password: new FormControl('', {
        nonNullable: false,
        validators: [Validators.maxLength(100)],
      }),
      confirmPassword: new FormControl('', {
        nonNullable: false,
        validators: [Validators.maxLength(100)],
      }),
    },
    { validators: [(control) => this.passwordRulesValidator(control)] },
  );

  // Unsaved changes guard
  protected readonly showDiscardModal = signal(false);
  protected readonly isLocked = signal(false);
  protected readonly showUnlockModal = signal(false);
  protected readonly isUnlocking = signal(false);
  private pendingDeactivateResolve: ((value: boolean) => void) | null = null;
  private skipGuard = false;
  private modalStackId: number | null = null;

  protected userId: string | null = null;

  public ngOnInit(): void {
    if (!this.authService.isOwner()) {
      this.userRoleOptions.set(
        this.allUserRoleOptions.filter((role) => role.value !== UserRoleEnum.Owner),
      );
    }

    const isProfile = this.route.snapshot.data['isProfile'] === true;
    this.isProfileMode.set(isProfile);

    if (!isProfile) {
      this.loadRoleOptions();
    }

    if (isProfile) {
      const currentUserId = this.getCurrentUserIdFromToken();

      if (!currentUserId) {
        this.alertService.error('Unable to load profile. Please sign in again.');
        this.router.navigateByUrl(AppRoutes.Login, { replaceUrl: true });
        return;
      }

      this.isEditMode.set(true);
      this.userId = currentUserId;
      this.currentUserRoleLabel = this.authService.getCurrentRoleLabel();
      this.applyPasswordValidators();
      this.applyRoleValidators();
      this.loadUser(currentUserId);
      return;
    }

    const id = this.route.snapshot.paramMap.get('id');

    if (id) {
      this.isEditMode.set(true);
      this.userId = id;
      this.isOwnAccount.set(id === this.getCurrentUserIdFromToken());
      this.applyPasswordValidators();
      this.applyRoleValidators();
      this.loadUser(id);
    } else {
      this.applyPasswordValidators();
      this.applyRoleValidators();
    }
  }

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files[0]) {
      const file = input.files[0];
      // Validate file type
      const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
      if (!allowedTypes.includes(file.type)) {
        this.alertService.errorInvalidImageType();
        return;
      }
      // Validate file size (5MB max)
      if (file.size > 5 * 1024 * 1024) {
        this.alertService.errorFileTooLarge();
        return;
      }
      this.selectedFile.set(file);
      const reader = new FileReader();
      reader.onload = (e) => {
        this.imagePreview.set(e.target?.result as string);
      };
      reader.readAsDataURL(file);
    }
  }

  protected removeImage(): void {
    this.selectedFile.set(null);
    this.imagePreview.set(null);
    // Reset file input
    const fileInput = document.getElementById('userImage') as HTMLInputElement;
    if (fileInput) {
      fileInput.value = '';
    }
  }

  protected removeCurrentImage(): void {
    if (!this.userId || !this.currentImageUrl() || this.isDeletingImage()) {
      return;
    }

    this.isDeletingImage.set(true);
    this.userService.deleteUserImage(this.userId).subscribe({
      next: (updatedUser) => {
        this.currentImageUrl.set(updatedUser.imageUrl || null);
        this.isDeletingImage.set(false);
        this.alertService.successDeleted('Image');
      },
      error: (err) => {
        this.alertService.error(err.message || this.alertService.getDeleteErrorMessage('image'));
        this.isDeletingImage.set(false);
      },
    });
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(true);
  }

  protected onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
  }

  protected onFileDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
    const file = event.dataTransfer?.files[0];
    if (!file) {
      return;
    }
    // Validate file type
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      this.alertService.errorInvalidImageType();
      return;
    }
    // Validate file size (5MB max)
    if (file.size > 5 * 1024 * 1024) {
      this.alertService.errorFileTooLarge();
      return;
    }
    this.selectedFile.set(file);
    const reader = new FileReader();
    reader.onload = (e) => {
      this.imagePreview.set(e.target?.result as string);
    };
    reader.readAsDataURL(file);
  }

  protected uploadImage(userId?: string): void {
    const file = this.selectedFile();
    const id = userId || this.userId;
    if (!file || !id) {
      return;
    }
    this.isUploading.set(true);
    this.userService.uploadUserImage(id, file).subscribe({
      next: (user) => {
        this.currentImageUrl.set(user.imageUrl || null);
        this.isUploading.set(false);
        this.selectedFile.set(null);
        this.imagePreview.set(null);
        this.alertService.successUploaded();
      },
      error: (err) => {
        this.alertService.error(err.message);
        this.isUploading.set(false);
      },
    });
  }

  private loadUser(id: string): void {
    this.isLoading.set(true);

    this.userService.getUserById(id).subscribe({
      next: (user) => {
        if (
          !this.authService.isOwner() &&
          !this.isProfileMode() &&
          user.roleId === UserRoleEnum.Owner
        ) {
          this.alertService.errorUnauthorized();
          this.router.navigateByUrl(AppRoutes.ManagementUsers);
          this.isLoading.set(false);
          return;
        }

        this.userForm.patchValue({
          firstName: user.firstName,
          lastName: user.lastName,
          username: user.username,
          roleId: user.roleId,
        });
        this.userFullNameLabel.set(`${user.firstName} ${user.lastName}`.trim());
        this.currentImageUrl.set(user.imageUrl || null);
        this.lastUpdatedAt.set(user.updatedAt || user.createdAt);
        this.isLocked.set(user.isLocked === true);
        this.isLoading.set(false);
      },
      error: (err) => {
        this.alertService.error(err.message);
        this.isLoading.set(false);
      },
    });
  }

  protected saveUser(): void {
    if (this.isBusy()) {
      return;
    }

    if (this.isProfileMode()) {
      this.saveProfile();
      return;
    }

    if (this.userForm.invalid) {
      this.userForm.markAllAsTouched();
      return;
    }

    if (
      !this.isProfileMode() &&
      !this.authService.isOwner() &&
      this.userForm.controls.roleId.value === UserRoleEnum.Owner
    ) {
      this.alertService.errorUnauthorized();
      return;
    }

    this.isSaving.set(true);

    if (this.isEditMode()) {
      const dto: UpdateUserDto = {
        id: this.userId!,
        firstName: this.userForm.controls.firstName.value!,
        lastName: this.userForm.controls.lastName.value!,
        username: this.userForm.controls.username.value!,
        password: this.userForm.controls.password.value || undefined,
        roleId: this.userForm.controls.roleId.value!,
      };

      this.userService.updateUser(dto).subscribe({
        next: () => {
          // If there's a file selected, upload it after updating the user
          if (this.selectedFile()) {
            this.uploadImageAndNavigate();
          } else {
            this.isSaving.set(false);
            this.skipGuard = true;
            this.alertService.successUpdated('User');
            this.navigateToDetails(this.userId!);
          }
        },
        error: (err) => {
          this.alertService.error(err.message);
          this.isSaving.set(false);
        },
      });
    } else {
      const dto: CreateUserDto = {
        firstName: this.userForm.controls.firstName.value!,
        lastName: this.userForm.controls.lastName.value!,
        username: this.userForm.controls.username.value!,
        password: this.userForm.controls.password.value!,
        roleId: this.userForm.controls.roleId.value!,
      };

      this.userService.createUser(dto).subscribe({
        next: (createdUser) => {
          // If there's a file selected, upload it after creating the user
          if (this.selectedFile()) {
            this.uploadImageAndNavigate(createdUser.id);
          } else {
            this.isSaving.set(false);
            this.skipGuard = true;
            this.alertService.successCreated('User');
            this.navigateToDetails(createdUser.id);
          }
        },
        error: (err) => {
          this.alertService.error(err.message);
          this.isSaving.set(false);
        },
      });
    }
  }

  private saveProfile(): void {
    if (this.userForm.invalid) {
      this.userForm.markAllAsTouched();
      return;
    }

    const password = (this.userForm.controls.password.value || '').trim();
    const hasPasswordUpdate = password.length > 0;
    const hasImageUpdate = !!this.selectedFile();

    if (!hasPasswordUpdate && !hasImageUpdate) {
      this.alertService.errorNothingToUpdate();
      return;
    }

    this.isSaving.set(true);

    const currentPassword = this.userForm.controls.currentPassword.value || '';
    const updatePassword$ = hasPasswordUpdate
      ? this.authService.updateMe(password, currentPassword)
      : of(void 0);

    updatePassword$
      .pipe(
        switchMap(() => {
          const file = this.selectedFile();
          if (!file) {
            return of(null);
          }

          this.isUploading.set(true);
          return this.authService.uploadMeImage(file);
        }),
      )
      .subscribe({
        next: (updated) => {
          if (updated?.imageUrl) {
            this.currentImageUrl.set(updated.imageUrl);
          }

          this.isUploading.set(false);
          this.isSaving.set(false);
          this.selectedFile.set(null);
          this.imagePreview.set(null);
          this.userForm.controls.currentPassword.setValue(null);
          this.userForm.controls.password.setValue(null);
          this.userForm.controls.confirmPassword.setValue(null);
          this.userForm.markAsPristine();
          this.skipGuard = true;
          this.authService.notifyMeUpdated();
          this.alertService.successUpdated('Profile');
          this.goBack();
        },
        error: (err) => {
          this.alertService.error(
            err.message || this.alertService.getUpdateErrorMessage('profile'),
          );
          this.isUploading.set(false);
          this.isSaving.set(false);
        },
      });
  }

  protected uploadImageAndNavigate(userId?: string): void {
    if (this.isProfileMode()) {
      this.isSaving.set(false);
      return;
    }

    const file = this.selectedFile();
    const id = userId || this.userId;
    if (!file || !id) {
      this.isSaving.set(false);
      return;
    }
    this.isUploading.set(true);
    this.userService.uploadUserImage(id, file).subscribe({
      next: (updatedUser) => {
        this.currentImageUrl.set(updatedUser.imageUrl || null);
        this.isUploading.set(false);
        this.selectedFile.set(null);
        this.imagePreview.set(null);
        this.isSaving.set(false);
        this.skipGuard = true;
        if (userId) {
          this.alertService.successCreated('User');
          this.navigateToDetails(userId);
        } else if (this.userId) {
          this.alertService.successUpdated('User');
          this.navigateToDetails(this.userId);
        }
      },
      error: (err) => {
        this.alertService.error(err.message || this.alertService.getUploadErrorMessage('image'));
        this.isUploading.set(false);
        this.isSaving.set(false);
      },
    });
  }

  protected goBack(): void {
    if (this.isProfileMode()) {
      this.location.back();
      return;
    }

    if (this.isEditMode() && this.userId) {
      this.router.navigateByUrl(AppRoutes.ManagementUserDetailsById(this.userId));
    } else {
      this.router.navigateByUrl(AppRoutes.ManagementUsers);
    }
  }

  private navigateToDetails(userId: string) {
    this.router.navigateByUrl(AppRoutes.ManagementUserDetailsById(userId));
  }

  protected hasError(control: string): boolean {
    const ctrl = this.userForm.get(control);
    const touched = !!ctrl && (ctrl.dirty || ctrl.touched);
    const hasControlError = !!ctrl && ctrl.invalid && touched;

    if (
      control === 'confirmPassword' &&
      touched &&
      (this.userForm.errors?.['passwordMismatch'] ||
        this.userForm.errors?.['confirmPasswordRequired'])
    ) {
      return true;
    }

    if (control === 'password' && touched && this.userForm.errors?.['passwordRequired']) {
      return true;
    }

    if (control === 'password' && touched && this.userForm.errors?.['passwordTooShort']) {
      return true;
    }

    if (
      control === 'currentPassword' &&
      touched &&
      this.userForm.errors?.['currentPasswordRequired']
    ) {
      return true;
    }

    return hasControlError;
  }

  protected getErrorMessage(control: string): string | null {
    if (!this.hasError(control)) {
      return null;
    }

    if (control === 'confirmPassword' && this.userForm.errors?.['passwordMismatch']) {
      return 'Passwords do not match.';
    }
    if (control === 'confirmPassword' && this.userForm.errors?.['confirmPasswordRequired']) {
      return 'Please re-enter your password.';
    }
    if (control === 'password' && this.userForm.errors?.['passwordRequired']) {
      return 'Password is required when confirm password is set.';
    }
    if (control === 'password' && this.userForm.errors?.['passwordTooShort']) {
      return `Password must be at least ${PROFILE_PASSWORD_MIN_LENGTH} characters.`;
    }
    if (control === 'currentPassword' && this.userForm.errors?.['currentPasswordRequired']) {
      return 'Enter your current password to change it.';
    }

    const ctrl = this.userForm.get(control);
    if (!ctrl || !ctrl.errors) {
      return null;
    }
    if (ctrl.errors['required']) {
      return 'This field is required.';
    }
    if (ctrl.errors['maxlength']) {
      return `Maximum length is ${ctrl.errors['maxlength'].requiredLength}.`;
    }
    return null;
  }

  public canDeactivate(): boolean | Promise<boolean> {
    if (this.skipGuard || (!this.userForm.dirty && !this.branchAccess()?.isDirty())) {
      return true;
    }

    this.showDiscardModal.set(true);
    this.modalStackId = this.modalStack.push(() => this.cancelDiscard());
    return new Promise((resolve) => {
      this.pendingDeactivateResolve = resolve;
    });
  }

  protected cancelDiscard(): void {
    this.removeFromStack();
    this.showDiscardModal.set(false);
    if (this.pendingDeactivateResolve) {
      this.pendingDeactivateResolve(false);
      this.pendingDeactivateResolve = null;
    }
  }

  protected confirmDiscard(): void {
    this.removeFromStack();
    this.showDiscardModal.set(false);

    if (this.pendingDeactivateResolve) {
      this.pendingDeactivateResolve(true);
      this.pendingDeactivateResolve = null;
    }
  }

  protected canUnlock(): boolean {
    return this.isEditMode() && !this.isProfileMode() && this.isLocked() && this.authService.canWriteUsers();
  }

  protected openUnlockModal(): void {
    if (!this.canUnlock()) {
      return;
    }

    this.showUnlockModal.set(true);
    this.modalStackId = this.modalStack.push(() => this.cancelUnlock());
  }

  protected cancelUnlock(): void {
    if (this.isUnlocking()) {
      return;
    }

    this.removeFromStack();
    this.showUnlockModal.set(false);
  }

  protected confirmUnlock(): void {
    if (this.isUnlocking() || !this.userId) {
      return;
    }

    const id = this.userId;
    this.isUnlocking.set(true);
    this.userService.unlockUser(id).subscribe({
      next: () => {
        this.isUnlocking.set(false);
        this.removeFromStack();
        this.showUnlockModal.set(false);
        this.isLocked.set(false);
        this.alertService.success('User unlocked.');
      },
      error: (err) => {
        this.isUnlocking.set(false);
        this.alertService.error(err.message);
      },
    });
  }

  protected userFullName(): string {
    const first = this.userForm.controls.firstName.value || '';
    const last = this.userForm.controls.lastName.value || '';
    return `${first} ${last}`.trim();
  }

  protected toggleCurrentPasswordVisibility(): void {
    this.showCurrentPassword.set(!this.showCurrentPassword());
  }

  protected togglePasswordVisibility(): void {
    this.showPassword.set(!this.showPassword());
  }

  protected toggleConfirmPasswordVisibility(): void {
    this.showConfirmPassword.set(!this.showConfirmPassword());
  }

  private applyPasswordValidators(): void {
    const passwordCtrl = this.userForm.controls.password;
    const confirmCtrl = this.userForm.controls.confirmPassword;

    if (this.isEditMode()) {
      passwordCtrl.setValidators([Validators.maxLength(100)]);
      confirmCtrl.setValidators([Validators.maxLength(100)]);
    } else {
      passwordCtrl.setValidators([Validators.required, Validators.maxLength(100)]);
      confirmCtrl.setValidators([Validators.required, Validators.maxLength(100)]);
    }

    passwordCtrl.updateValueAndValidity({ emitEvent: false });
    confirmCtrl.updateValueAndValidity({ emitEvent: false });
    this.userForm.updateValueAndValidity({ emitEvent: false });
  }

  private applyRoleValidators(): void {
    const roleCtrl = this.userForm.controls.roleId;

    if (this.isProfileMode()) {
      roleCtrl.clearValidators();
      roleCtrl.disable({ emitEvent: false });
    } else if (this.isOwnAccount()) {
      roleCtrl.setValidators([Validators.required]);
      roleCtrl.disable({ emitEvent: false });
    } else {
      roleCtrl.setValidators([Validators.required]);
      roleCtrl.enable({ emitEvent: false });
    }

    roleCtrl.updateValueAndValidity({ emitEvent: false });
    this.userForm.updateValueAndValidity({ emitEvent: false });
  }

  protected selectedRoleDescription(): string | null {
    const selected = this.userForm.controls.roleId.value;
    return this.userRoleOptions().find((role) => role.value === selected)?.description ?? null;
  }

  private loadRoleOptions(): void {
    this.roleService.getRoles().subscribe({
      next: (roles) => {
        const currentRoleId = this.userForm.controls.roleId.value;
        const options = roles
          .filter(
            (role) =>
              role.id === currentRoleId ||
              (role.id !== UserRoleEnum.Owner || this.authService.isOwner()) &&
                role.permissions.every((key) => this.authService.can(key as PermissionKey)),
          )
          .map((role) => ({
            label: userRoleLabel({ roleId: role.id, roleName: role.name }),
            value: role.id,
            description: role.description,
          }));
        this.userRoleOptions.set(options);
      },
      error: () => {
        // Keep the built-in list; the server still refuses a role you may not give.
      },
    });
  }

  private passwordRulesValidator(control: AbstractControl): ValidationErrors | null {
    const password = (control.get('password')?.value as string | null) ?? '';
    const confirmPassword = (control.get('confirmPassword')?.value as string | null) ?? '';
    const passwordTrimmed = password.trim();
    const confirmTrimmed = confirmPassword.trim();

    if (this.isEditMode()) {
      if (!passwordTrimmed && !confirmTrimmed) {
        return null;
      }
      if (passwordTrimmed && !confirmTrimmed) {
        return { confirmPasswordRequired: true };
      }
      if (!passwordTrimmed && confirmTrimmed) {
        return { passwordRequired: true };
      }
      if (passwordTrimmed !== confirmTrimmed) {
        return { passwordMismatch: true };
      }
      if (this.isProfileMode()) {
        // Changing your own password needs the current one and a minimum length (the API enforces both).
        if (passwordTrimmed.length < PROFILE_PASSWORD_MIN_LENGTH) {
          return { passwordTooShort: true };
        }
        if (!((control.get('currentPassword')?.value as string | null) ?? '')) {
          return { currentPasswordRequired: true };
        }
      }
      return null;
    }

    if (!passwordTrimmed || !confirmTrimmed) {
      return null;
    }
    if (passwordTrimmed !== confirmTrimmed) {
      return { passwordMismatch: true };
    }

    return null;
  }

  private getCurrentUserIdFromToken(): string | null {
    const token = this.authService.getToken();

    if (!token) {
      return null;
    }

    try {
      const decoded = jwtDecode<Record<string, unknown>>(token);
      const claimCandidates = [
        decoded['sub'],
        decoded['nameid'],
        decoded['user_id'],
        decoded['uid'],
        decoded['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'],
      ];

      for (const claim of claimCandidates) {
        if (typeof claim === 'string' && claim.trim()) {
          return claim;
        }
      }

      return null;
    } catch {
      return null;
    }
  }

  private removeFromStack(): void {
    if (this.modalStackId !== null) {
      this.modalStack.remove(this.modalStackId);
      this.modalStackId = null;
    }
  }
}
