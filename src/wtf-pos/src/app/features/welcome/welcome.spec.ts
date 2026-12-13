import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Meta } from '@angular/platform-browser';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService, OnboardingService } from '@core/services';
import { InvitePageDto, OnboardingDto } from '@shared/models';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WelcomeComponent } from './welcome';

const invite: InvitePageDto = {
  shopName: 'Kape Kalye',
  ownerFirstName: 'Ana',
  username: 'ana.reyes',
  expiresAt: '2027-01-04T00:00:00Z',
  logoUrl: null,
  primaryColor: '#2f6b4f',
  supportContact: '0917 555 0101 (Viber)',
};

const notFound = () => throwError(() => new HttpErrorResponse({ status: 404 }));

function render(options: { token?: string | null; lookup?: Observable<InvitePageDto>; accept?: Observable<unknown>; wizardDone?: boolean } = {}) {
  const onboarding = {
    getInvite: vi.fn().mockReturnValue(options.lookup ?? of(invite)),
    acceptInvite: vi.fn().mockReturnValue(
      options.accept ?? of({ accessToken: 'a', refreshToken: 'r', expiresAt: '2027-01-01T00:00:00Z' }),
    ),
    load: vi.fn().mockReturnValue(of({ visible: true, wizardCompleted: options.wizardDone ?? false } as OnboardingDto)),
  };
  const auth = { startSession: vi.fn().mockReturnValue(of(true)) };
  const location = { replaceState: vi.fn() };
  const token = options.token === undefined ? 'secret-token' : options.token;

  TestBed.configureTestingModule({
    imports: [WelcomeComponent],
    providers: [
      provideRouter([]),
      { provide: OnboardingService, useValue: onboarding },
      { provide: AuthService, useValue: auth },
      { provide: Location, useValue: location },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap(token ? { token } : {}) } } },
    ],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  const fixture = TestBed.createComponent(WelcomeComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const type = (testId: string, value: string) => {
    const input = el.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
  };
  const submit = async () => {
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
  };

  return { fixture, el, onboarding, auth, location, navigate, type, submit };
}

describe('WelcomeComponent', () => {
  afterEach(() => {
    document.head.querySelectorAll('meta[name="referrer"]').forEach((m) => m.remove());
  });

  it('greets the owner, shows the username read-only and hides the token from the address bar', () => {
    const { el, onboarding, location } = render();

    expect(onboarding.getInvite).toHaveBeenCalledWith('secret-token');
    expect(el.querySelector('[data-testid="welcome-greeting"]')?.textContent).toContain('Hi Ana');
    expect(el.querySelector<HTMLInputElement>('[data-testid="welcome-username"]')!.readOnly).toBe(true);
    expect(el.querySelector('[data-testid="welcome-monogram"]')?.textContent?.trim()).toBe('K');
    expect(location.replaceState).toHaveBeenCalledWith('/welcome');
    expect(el.textContent).not.toContain('secret-token');
  });

  it('asks other sites for no referrer while open and removes the tag on leave', () => {
    const { fixture } = render();
    const meta = TestBed.inject(Meta);

    expect(meta.getTag('name="referrer"')?.content).toBe('no-referrer');
    fixture.destroy();
    expect(meta.getTag('name="referrer"')).toBeNull();
  });

  it('checks the rules on blur, not per keystroke, and refuses a weak password on submit', async () => {
    const { el, onboarding, type, submit, fixture } = render();
    const rule = (problem: string) => el.querySelector(`[data-testid="welcome-rule-${problem}"]`)!.getAttribute('data-state');

    const input = el.querySelector<HTMLInputElement>('[data-testid="welcome-password"]')!;
    input.value = 'short';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(rule('too-short')).toBe('unchecked');

    type('welcome-password', 'My Kape Kalye 2027');
    expect(rule('too-short')).toBe('ok');
    expect(rule('contains-shop-name')).toBe('problem');

    type('welcome-confirm', 'My Kape Kalye 2027');
    await submit();
    expect(onboarding.acceptInvite).not.toHaveBeenCalled();
  });

  it('asks for the same password twice', async () => {
    const { el, onboarding, type, submit } = render();

    type('welcome-password', 'bagongumaga12');
    type('welcome-confirm', 'bagongumaga13');
    await submit();

    expect(el.querySelector('[data-testid="welcome-confirm-error"]')?.textContent).toContain('do not match');
    expect(onboarding.acceptInvite).not.toHaveBeenCalled();
  });

  it('shows the plain message the API gives for a refused password', async () => {
    const { el, type, submit } = render({
      accept: throwError(() => new HttpErrorResponse({ status: 400, error: { message: 'Pick a less common password.' } })),
    });

    type('welcome-password', 'bagongumaga12');
    type('welcome-confirm', 'bagongumaga12');
    await submit();

    expect(el.querySelector('[data-testid="welcome-error"]')?.textContent).toContain('Pick a less common password.');
  });

  it('starts the session like a sign-in and opens Getting started', async () => {
    const { onboarding, auth, navigate, type, submit } = render();

    type('welcome-password', 'bagongumaga12');
    type('welcome-confirm', 'bagongumaga12');
    await submit();

    expect(onboarding.acceptInvite).toHaveBeenCalledWith('secret-token', 'bagongumaga12');
    expect(auth.startSession).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'a' }));
    expect(navigate).toHaveBeenCalledWith('/getting-started', { replaceUrl: true });
  });

  it('goes to the dashboard when the wizard is already done', async () => {
    const { navigate, type, submit } = render({ wizardDone: true });

    type('welcome-password', 'bagongumaga12');
    type('welcome-confirm', 'bagongumaga12');
    await submit();

    expect(navigate).toHaveBeenCalledWith('/dashboard', { replaceUrl: true });
  });

  it('shows one calm page for a dead link, and for no token at all', () => {
    const dead = render({ lookup: notFound() });

    expect(dead.el.querySelector('[data-testid="welcome-dead"]')?.textContent).toContain(
      'This link has expired or was already used.',
    );
    expect(dead.el.textContent).toContain('Ask WTF POS for a new link.');
    expect(dead.location.replaceState).toHaveBeenCalledWith('/welcome');
    TestBed.resetTestingModule();

    const empty = render({ token: null });
    expect(empty.onboarding.getInvite).not.toHaveBeenCalled();
    expect(empty.el.querySelector('[data-testid="welcome-dead"]')).not.toBeNull();
  });

  it('turns to the dead-link page when the link died before the password was sent', async () => {
    const { el, type, submit } = render({ accept: notFound() });

    type('welcome-password', 'bagongumaga12');
    type('welcome-confirm', 'bagongumaga12');
    await submit();

    expect(el.querySelector('[data-testid="welcome-dead"]')).not.toBeNull();
  });
});
