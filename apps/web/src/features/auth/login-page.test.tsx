import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@eum/api/errors';
import type { Member } from '@eum/api/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMemberAuth, getUnifiedAuth } from '@/lib/member-auth';
import { LoginPageView } from './login-page';
import { MemberSessionProvider, useMemberSession } from './member-session';

const authMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  isEmailAvailable: vi.fn(),
  sendSignupEmailCode: vi.fn(),
  confirmSignupEmailCode: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  signup: vi.fn(),
  socialLogin: vi.fn(),
  socialSignup: vi.fn(),
}));
const unifiedAuthMock = vi.hoisted(() => ({
  login: vi.fn(),
  setupMfa: vi.fn(),
  verifyMfa: vi.fn(),
}));

const routerMock = vi.hoisted(() => ({ replace: vi.fn() }));
const apiModeMock = vi.hoisted(() => ({ mode: 'real' as 'mock' | 'real' }));
const oauthMock = vi.hoisted(() => ({ start: vi.fn(), consume: vi.fn() }));

vi.mock('@/lib/member-auth', () => ({
  getMemberAuth: vi.fn(),
  getUnifiedAuth: vi.fn(),
}));
vi.mock('./kakao-oauth', () => ({
  startSocialOAuth: oauthMock.start,
  consumeKakaoOAuthTransaction: oauthMock.consume,
}));
vi.mock('@/lib/auth-api-config', () => ({
  getWebAuthApiConfig: () => ({
    mode: apiModeMock.mode,
    baseUrl: apiModeMock.mode === 'real' ? 'https://api.example.test' : '',
    mockLatencyMs: 0,
    mockScenario: 'normal',
    isProduction: false,
    isMockAllowedInProduction: false,
  }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: routerMock.replace }) }));

const member: Member = {
  id: 'mem-login-test',
  email: 'member@example.com',
  name: '테스트 회원',
  phone: '',
  joinedAt: '2026-10-01T00:00:00+09:00',
  pointBalance: 0,
};

function renderLoginPage(rawRedirect?: string, showMemberSession = false) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemberSessionProvider>
        <LoginPageView rawRedirect={rawRedirect} />
        {showMemberSession ? <MemberSessionProbe /> : null}
      </MemberSessionProvider>
    </QueryClientProvider>,
  );
}

function MemberSessionProbe() {
  const { member } = useMemberSession();
  return <output data-testid="member-session">{member?.name ?? '로그아웃'}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
  apiModeMock.mode = 'real';
  authMock.getCurrentUser.mockResolvedValue(null);
  authMock.login.mockResolvedValue(member);
  authMock.logout.mockResolvedValue(undefined);
  authMock.sendSignupEmailCode.mockResolvedValue({
    expiresAt: new Date(Date.now() + 180_000).toISOString(),
  });
  authMock.confirmSignupEmailCode.mockResolvedValue({
    verificationToken: 'test-verification-token',
    expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
  });
  unifiedAuthMock.login.mockResolvedValue({ role: 'member', user: member });
  unifiedAuthMock.setupMfa.mockResolvedValue({
    secret: 'test-secret',
    otpauthUri: 'otpauth://totp/admin?secret=test-secret',
  });
  unifiedAuthMock.verifyMfa.mockResolvedValue(undefined);
  oauthMock.start.mockResolvedValue(
    'https://accounts.example.test/authorize?state=valid-social-state-token',
  );
  oauthMock.consume.mockImplementation((provider: 'google' | 'kakao', state: string) => ({
    provider,
    state,
    codeVerifier: 'saved-pkce-verifier',
    redirectUri: `http://localhost:3000/auth/callback/${provider}`,
    returnPath: '/mypage',
    createdAt: Date.now(),
  }));
  vi.mocked(getMemberAuth).mockResolvedValue(authMock as never);
  vi.mocked(getUnifiedAuth).mockResolvedValue(unifiedAuthMock as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function enableKakaoOAuth() {
  apiModeMock.mode = 'real';
  vi.stubEnv('NEXT_PUBLIC_KAKAO_OAUTH_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_KAKAO_REST_API_KEY', 'public-kakao-key');
  vi.stubEnv('NEXT_PUBLIC_OAUTH_CALLBACK_SECURITY_READY', 'true');
}

function enableGoogleOAuth() {
  apiModeMock.mode = 'real';
  vi.stubEnv('NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_GOOGLE_CLIENT_ID', 'public-google-client-id');
  vi.stubEnv('NEXT_PUBLIC_OAUTH_CALLBACK_SECURITY_READY', 'true');
}

function createOAuthPopup() {
  const popupWindow = {
    closed: false,
    close: vi.fn(),
    location: { replace: vi.fn() },
  };
  vi.spyOn(window, 'open').mockReturnValue(popupWindow as unknown as WindowProxy);
  return popupWindow;
}

function sendOAuthCallback(
  popupWindow: object,
  message: { provider?: string; state?: string; code?: string; error?: string },
  origin = window.location.origin,
) {
  window.dispatchEvent(
    new MessageEvent('message', {
      data: {
        type: 'eum-social-oauth-callback',
        provider: 'kakao',
        state: 'valid-social-state-token',
        ...message,
      },
      origin,
      source: popupWindow as WindowProxy,
    }),
  );
}

describe('W-09 login form validation', () => {
  it('requires email, associates its error, and focuses the first invalid field', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    const emailInput = screen.getByRole('textbox', { name: '이메일' });
    await user.click(screen.getByRole('button', { name: '로그인' }));

    expect(screen.getByText('이메일을 입력해 주세요.')).toBeInTheDocument();
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    const errorId = emailInput.getAttribute('aria-describedby');
    expect(errorId).toBeTruthy();
    expect(document.getElementById(errorId ?? '')).toHaveTextContent('이메일을 입력해 주세요.');
    await waitFor(() => expect(emailInput).toHaveFocus());
    expect(authMock.login).not.toHaveBeenCalled();
  });

  it('shows an email format error and skips authentication', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'invalid-email');
    await user.type(screen.getByLabelText('비밀번호'), 'password');
    await user.click(screen.getByRole('button', { name: '로그인' }));

    expect(screen.getByText('올바른 이메일 형식으로 입력해 주세요.')).toBeInTheDocument();
    expect(authMock.login).not.toHaveBeenCalled();
  });

  it('shows the missing password with the danger style and focuses the password field', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    const passwordInput = screen.getByLabelText('비밀번호');
    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.click(screen.getByRole('button', { name: '로그인' }));

    const passwordError = screen.getByText('비밀번호를 입력해 주세요.');
    expect(passwordError).toHaveClass('text-danger');
    expect(passwordInput).toHaveClass('border-danger');
    expect(passwordInput).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(passwordInput).toHaveFocus());
    expect(authMock.login).not.toHaveBeenCalled();
  });

  it('clears each field error when that field changes', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    await user.click(screen.getByRole('button', { name: '로그인' }));
    expect(screen.getByText('이메일을 입력해 주세요.')).toBeInTheDocument();
    expect(screen.getByText('비밀번호를 입력해 주세요.')).toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.type(screen.getByLabelText('비밀번호'), 'password');

    expect(screen.queryByText('이메일을 입력해 주세요.')).not.toBeInTheDocument();
    expect(screen.queryByText('비밀번호를 입력해 주세요.')).not.toBeInTheDocument();
    expect(authMock.login).not.toHaveBeenCalled();
  });

  it('passes the password to authentication without trimming it', async () => {
    apiModeMock.mode = 'real';
    const user = userEvent.setup();
    renderLoginPage('/orders');

    const unchangedPassword = '  pass word  ';
    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.type(screen.getByLabelText('비밀번호'), unchangedPassword);
    await user.click(screen.getByRole('checkbox', { name: '로그인 상태 유지' }));
    await user.click(screen.getByRole('button', { name: '로그인' }));

    await waitFor(() =>
      expect(unifiedAuthMock.login).toHaveBeenCalledWith(
        {
          email: 'member@example.com',
          password: unchangedPassword,
        },
        { remember: true },
      ),
    );
    expect(authMock.logout).not.toHaveBeenCalled();
    expect(routerMock.replace).toHaveBeenCalledWith('/orders');
  });

  it('returns a direct member login to home with the shared member session ready', async () => {
    const user = userEvent.setup();
    renderLoginPage(undefined, true);

    expect(screen.getByTestId('member-session')).toHaveTextContent('로그아웃');
    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.type(screen.getByLabelText('비밀번호'), 'password');
    await user.click(screen.getByRole('button', { name: '로그인' }));

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith('/'));
    expect(screen.getByTestId('member-session')).toHaveTextContent('테스트 회원');
  });

  it('keeps Kakao and Google disabled when provider configuration is missing', () => {
    apiModeMock.mode = 'real';
    renderLoginPage();

    expect(screen.getByRole('button', { name: 'Google로 로그인' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '카카오로 로그인' })).toBeDisabled();
    expect(authMock.socialLogin).not.toHaveBeenCalled();
  });

  it('uses a compact Kakao icon in the aligned social-login icon slot', () => {
    renderLoginPage();

    const kakaoButton = screen.getByRole('button', { name: '카카오로 로그인' });
    const kakaoIcon = kakaoButton.querySelector('svg');
    const kakaoLabel = kakaoButton.querySelector('span span');
    const kakaoContent = kakaoButton.querySelector('span');

    expect(kakaoIcon).toHaveAttribute('width', '24');
    expect(kakaoIcon).toHaveAttribute('height', '24');
    expect(kakaoIcon?.parentElement).toHaveClass('flex', 'h-40', 'w-40', 'items-center');
    expect(kakaoLabel).not.toHaveClass('w-full', 'text-center');
    expect(kakaoContent).toHaveClass('grid', 'w-[224px]', 'grid-cols-[40px_1fr]', 'items-center');
  });

  it.each([false, true])(
    'sends buyer login through member auth with remember=%s',
    async (remember) => {
      const user = userEvent.setup();
      renderLoginPage('/orders');
      await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
      await user.type(screen.getByLabelText('비밀번호'), 'password123');
      const rememberBox = screen.getByRole('checkbox', { name: '로그인 상태 유지' });
      if (remember) await user.click(rememberBox);
      await user.click(screen.getByRole('button', { name: '로그인' }));

      await waitFor(() =>
        expect(unifiedAuthMock.login).toHaveBeenCalledWith(
          { email: 'member@example.com', password: 'password123' },
          { remember },
        ),
      );
      expect(routerMock.replace).toHaveBeenCalledWith('/orders');
      expect(screen.queryByText(/목 데모 로그인/)).not.toBeInTheDocument();
    },
  );

  it('does not route a buyer session into the admin area after login', async () => {
    const user = userEvent.setup();
    renderLoginPage('/admin');
    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.type(screen.getByLabelText('비밀번호'), 'password123');
    await user.click(screen.getByRole('button', { name: '로그인' }));

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith('/'));
    expect(unifiedAuthMock.login).toHaveBeenCalledOnce();
  });

  it('routes an admin response to the admin area without creating a buyer session', async () => {
    unifiedAuthMock.login.mockResolvedValueOnce({ role: 'admin' });
    const user = userEvent.setup();
    renderLoginPage('/orders', true);
    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'admin@example.com');
    await user.type(screen.getByLabelText('비밀번호'), 'password123');
    await user.click(screen.getByRole('button', { name: '로그인' }));

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith('/admin'));
    expect(screen.getByTestId('member-session')).toHaveTextContent('로그아웃');
  });

  it('fails closed when the server still requires admin MFA', async () => {
    unifiedAuthMock.login.mockResolvedValueOnce({
      role: 'admin-mfa',
      mfaToken: 'one-time-admin-mfa-token',
      setupRequired: false,
    });
    const user = userEvent.setup();
    renderLoginPage('/admin/settings', true);
    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'admin@example.com');
    await user.type(screen.getByLabelText('비밀번호'), 'password123');
    await user.click(screen.getByRole('button', { name: '로그인' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '관리자 2단계 인증이 아직 요구되고 있습니다.',
    );
    expect(screen.queryByLabelText('인증 코드')).not.toBeInTheDocument();
    expect(unifiedAuthMock.setupMfa).not.toHaveBeenCalled();
    expect(unifiedAuthMock.verifyMfa).not.toHaveBeenCalled();
    expect(routerMock.replace).not.toHaveBeenCalled();
    expect(screen.getByTestId('member-session')).toHaveTextContent('로그아웃');
  });

  it('allows OAuth when provider security is ready even if shop APIs use mock mode', () => {
    apiModeMock.mode = 'mock';
    vi.stubEnv('NEXT_PUBLIC_KAKAO_OAUTH_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_KAKAO_REST_API_KEY', 'public-kakao-key');
    vi.stubEnv('NEXT_PUBLIC_OAUTH_CALLBACK_SECURITY_READY', 'true');
    renderLoginPage();

    expect(screen.getByRole('button', { name: '카카오로 로그인' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Google로 로그인' })).toBeDisabled();
  });

  it('rejects a blocked social login popup before starting OAuth', async () => {
    enableKakaoOAuth();
    vi.spyOn(window, 'open').mockReturnValue(null);
    const user = userEvent.setup();
    renderLoginPage();

    await user.click(screen.getByRole('button', { name: '카카오로 로그인' }));

    expect(screen.getByRole('alert')).toHaveTextContent('로그인 팝업이 차단되었습니다.');
    expect(oauthMock.start).not.toHaveBeenCalled();
    expect(authMock.socialLogin).not.toHaveBeenCalled();
  });

  it('checks popup origin and source before exchanging the code', async () => {
    enableKakaoOAuth();
    authMock.socialLogin.mockResolvedValue({ signupRequired: false, member });
    const user = userEvent.setup();
    const popupWindow = createOAuthPopup();
    renderLoginPage();

    await user.click(screen.getByRole('button', { name: '카카오로 로그인' }));
    await waitFor(() => expect(popupWindow.location.replace).toHaveBeenCalledOnce());
    sendOAuthCallback(popupWindow, { code: 'forged-code' }, 'https://attacker.example');
    expect(authMock.socialLogin).not.toHaveBeenCalled();
    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'eum-social-oauth-callback',
          provider: 'kakao',
          state: 'valid-social-state-token',
          code: 'forged-source-code',
        },
        origin: window.location.origin,
        source: window as unknown as WindowProxy,
      }),
    );
    expect(authMock.socialLogin).not.toHaveBeenCalled();

    sendOAuthCallback(popupWindow, { code: 'authorization-code' });
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith('/mypage'));
    expect(authMock.socialLogin).toHaveBeenCalledWith(
      {
        provider: 'kakao',
        code: 'authorization-code',
        redirectUri: 'http://localhost:3000/auth/callback/kakao',
        codeVerifier: 'saved-pkce-verifier',
      },
      { remember: false, signal: expect.any(AbortSignal) },
    );
  });

  it.each(['/admin/overview', '/%61dmin/overview'])(
    'sends a social member away from an admin redirect to the storefront home: %s',
    async (returnPath) => {
      enableKakaoOAuth();
      authMock.socialLogin.mockResolvedValue({ signupRequired: false, member });
      oauthMock.consume.mockImplementation((provider: 'google' | 'kakao', state: string) => ({
        provider,
        state,
        codeVerifier: 'saved-pkce-verifier',
        redirectUri: `http://localhost:3000/auth/callback/${provider}`,
        returnPath,
        createdAt: Date.now(),
      }));
      const user = userEvent.setup();
      const popupWindow = createOAuthPopup();
      renderLoginPage(returnPath);

      await user.click(screen.getByRole('button', { name: '카카오로 로그인' }));
      await waitFor(() => expect(popupWindow.location.replace).toHaveBeenCalledOnce());
      sendOAuthCallback(popupWindow, { code: 'authorization-code' });

      await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith('/'));
    },
  );

  it('rejects callback state mismatches without calling the server', async () => {
    enableKakaoOAuth();
    const user = userEvent.setup();
    const popupWindow = createOAuthPopup();
    renderLoginPage();

    await user.click(screen.getByRole('button', { name: '카카오로 로그인' }));
    await waitFor(() => expect(popupWindow.location.replace).toHaveBeenCalledOnce());
    sendOAuthCallback(popupWindow, {
      state: 'another-valid-looking-state-token',
      code: 'authorization-code',
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('로그인 요청이 일치하지 않습니다.');
    expect(authMock.socialLogin).not.toHaveBeenCalled();
    expect(popupWindow.close).toHaveBeenCalledOnce();
  });

  it('does not exchange an authorization code when the provider returns a cancel error', async () => {
    enableKakaoOAuth();
    const user = userEvent.setup();
    const popupWindow = createOAuthPopup();
    renderLoginPage();

    await user.click(screen.getByRole('button', { name: '카카오로 로그인' }));
    await waitFor(() => expect(popupWindow.location.replace).toHaveBeenCalledOnce());
    sendOAuthCallback(popupWindow, { error: 'access_denied' });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '카카오 로그인이 취소되었거나 완료되지 않았습니다.',
    );
    expect(authMock.socialLogin).not.toHaveBeenCalled();
  });

  it('returns to the login screen when the user closes the popup', async () => {
    vi.useFakeTimers();
    enableKakaoOAuth();
    const popupWindow = createOAuthPopup();
    renderLoginPage();

    fireEvent.click(screen.getByRole('button', { name: '카카오로 로그인' }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    popupWindow.closed = true;
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(screen.getByRole('alert')).toHaveTextContent('카카오 로그인이 취소되었습니다.');
    expect(authMock.socialLogin).not.toHaveBeenCalled();
  });

  it('closes the popup and ignores a late callback after switching auth tabs', async () => {
    enableKakaoOAuth();
    const popupWindow = createOAuthPopup();
    renderLoginPage(undefined, true);

    fireEvent.click(screen.getByRole('button', { name: '카카오로 로그인' }));
    await waitFor(() => expect(popupWindow.location.replace).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('tab', { name: '회원가입' }));

    expect(popupWindow.close).toHaveBeenCalledOnce();
    sendOAuthCallback(popupWindow, { code: 'late-authorization-code' });
    await act(async () => Promise.resolve());

    expect(authMock.socialLogin).not.toHaveBeenCalled();
    expect(screen.getByTestId('member-session')).toHaveTextContent('로그아웃');
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it.each(['tab switch', 'unmount'] as const)(
    'invalidates a pending social login after a %s',
    async (cancelAction) => {
      enableKakaoOAuth();
      const popupWindow = createOAuthPopup();
      let resolveSocialLogin!: (result: { signupRequired: false; member: Member }) => void;
      authMock.socialLogin.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSocialLogin = resolve;
          }),
      );
      const view = renderLoginPage(undefined, true);

      fireEvent.click(screen.getByRole('button', { name: '카카오로 로그인' }));
      await waitFor(() => expect(popupWindow.location.replace).toHaveBeenCalledOnce());
      sendOAuthCallback(popupWindow, { code: 'authorization-code' });
      await waitFor(() => expect(authMock.socialLogin).toHaveBeenCalledOnce());
      const [, loginOptions] = authMock.socialLogin.mock.calls[0]!;

      if (cancelAction === 'tab switch') {
        fireEvent.click(screen.getByRole('tab', { name: '회원가입' }));
      } else {
        view.unmount();
      }

      expect(loginOptions.signal).toBeInstanceOf(AbortSignal);
      expect(loginOptions.signal?.aborted).toBe(true);
      expect(authMock.logout).toHaveBeenCalledOnce();
      resolveSocialLogin({ signupRequired: false, member });
      await act(async () => Promise.resolve());

      if (cancelAction === 'tab switch') {
        expect(screen.getByTestId('member-session')).toHaveTextContent('로그아웃');
      }
      expect(routerMock.replace).not.toHaveBeenCalled();
    },
  );

  it('shows login retry guidance when cleanup after cancellation fails', async () => {
    enableKakaoOAuth();
    authMock.logout.mockRejectedValueOnce(new Error('network error'));
    const popupWindow = createOAuthPopup();
    let resolveSocialLogin!: (result: { signupRequired: false; member: Member }) => void;
    authMock.socialLogin.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSocialLogin = resolve;
        }),
    );
    renderLoginPage(undefined, true);

    fireEvent.click(screen.getByRole('button', { name: '카카오로 로그인' }));
    await waitFor(() => expect(popupWindow.location.replace).toHaveBeenCalledOnce());
    sendOAuthCallback(popupWindow, { code: 'authorization-code' });
    await waitFor(() => expect(authMock.socialLogin).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('tab', { name: '회원가입' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '로그인 취소 후 세션 정리를 확인하지 못했습니다. 네트워크 연결을 확인한 뒤 로그인 탭에서 다시 로그인해 주세요.',
    );
    expect(screen.getByRole('tab', { name: '로그인' })).toBeInTheDocument();
    expect(authMock.logout).toHaveBeenCalledOnce();

    resolveSocialLogin({ signupRequired: false, member });
    await act(async () => Promise.resolve());
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it('does not show cleanup failure after the login page unmounts', async () => {
    enableKakaoOAuth();
    let rejectLogout!: (error: Error) => void;
    authMock.logout.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectLogout = reject;
      }),
    );
    const popupWindow = createOAuthPopup();
    let resolveSocialLogin!: (result: { signupRequired: false; member: Member }) => void;
    authMock.socialLogin.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSocialLogin = resolve;
        }),
    );
    const view = renderLoginPage();

    fireEvent.click(screen.getByRole('button', { name: '카카오로 로그인' }));
    await waitFor(() => expect(popupWindow.location.replace).toHaveBeenCalledOnce());
    sendOAuthCallback(popupWindow, { code: 'authorization-code' });
    await waitFor(() => expect(authMock.socialLogin).toHaveBeenCalledOnce());
    view.unmount();
    rejectLogout(new Error('network error'));
    resolveSocialLogin({ signupRequired: false, member });
    await act(async () => Promise.resolve());

    expect(authMock.logout).toHaveBeenCalledOnce();
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it('closes the popup and removes the message listener when the login view unmounts', async () => {
    enableKakaoOAuth();
    const popupWindow = createOAuthPopup();
    const removeListener = vi.spyOn(window, 'removeEventListener');
    const view = renderLoginPage();

    fireEvent.click(screen.getByRole('button', { name: '카카오로 로그인' }));
    await waitFor(() => expect(popupWindow.location.replace).toHaveBeenCalledOnce());
    view.unmount();

    expect(popupWindow.close).toHaveBeenCalledOnce();
    expect(removeListener).toHaveBeenCalledWith('message', expect.any(Function));
    sendOAuthCallback(popupWindow, { code: 'late-authorization-code' });
    await act(async () => Promise.resolve());
    expect(authMock.socialLogin).not.toHaveBeenCalled();
  });

  it('shows the Google cancellation message when its popup is closed', async () => {
    vi.useFakeTimers();
    enableGoogleOAuth();
    const popupWindow = createOAuthPopup();
    renderLoginPage();

    fireEvent.click(screen.getByRole('button', { name: 'Google로 로그인' }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    popupWindow.closed = true;
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Google 로그인이 취소되었습니다. 다시 시도해 주세요.',
    );
    expect(authMock.socialLogin).not.toHaveBeenCalled();
  });

  it.each([
    ['SOCIAL_LOGIN_NOT_CONFIGURED', '소셜 로그인이 아직 설정되지 않았습니다.'],
    ['SOCIAL_REDIRECT_URIS', '로그인 주소 설정을 확인할 수 없습니다.'],
    ['SOCIAL_REDIRECT_URI_NOT_ALLOWED', '로그인 주소 설정을 확인할 수 없습니다.'],
    ['SOCIAL_EMAIL_REQUIRED', '제공자 계정에서 이메일을 허용한 뒤'],
    ['SOCIAL_EMAIL_NOT_VERIFIED', '제공자 계정의 이메일 인증을 완료한 뒤'],
    ['SOCIAL_ACCOUNT_CONFLICT', '같은 이메일의 기존 계정으로 로그인하거나'],
    ['SOCIAL_PROVIDER_UNAVAILABLE', '제공자 로그인 서비스가 잠시 사용할 수 없습니다.'],
    ['SOCIAL_SIGNUP_TOKEN_INVALID', '가입 요청이 만료되었습니다.'],
    ['SOCIAL_LOGIN_FAILED', '제공자 인증을 완료하지 못했습니다.'],
    ['SOCIAL_PROVIDER_NOT_SUPPORTED', '현재 지원하지 않는 소셜 로그인입니다.'],
    ['SOCIAL_ACCOUNT_NOT_LINKED', '해당 소셜 계정은 현재 회원에게 연결되어 있지 않습니다.'],
    ['SOCIAL_UNLINK_NOT_ALLOWED', '로그인할 방법이 하나 이상 남아 있어야'],
    ['INVALID_INPUT', '로그인 정보를 확인하고 다시 시도해 주세요.'],
    ['TOO_MANY_REQUESTS', '요청이 많습니다. 잠시 후 다시 시도해 주세요.'],
    ['NOT_FOUND', '소셜 로그인 제공자 설정을 확인해 주세요.'],
  ])('shows a safe message for server social error %s', async (serverCode, message) => {
    enableKakaoOAuth();
    authMock.socialLogin.mockRejectedValue(
      new ApiError('HTTP', 'server message', { status: 400, serverCode }),
    );
    const user = userEvent.setup();
    const popupWindow = createOAuthPopup();
    renderLoginPage();

    await user.click(screen.getByRole('button', { name: '카카오로 로그인' }));
    await waitFor(() => expect(popupWindow.location.replace).toHaveBeenCalledOnce());
    sendOAuthCallback(popupWindow, { code: 'authorization-code' });

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('clears the signup token when its server-reported lifetime expires', async () => {
    vi.useFakeTimers();
    enableKakaoOAuth();
    authMock.socialLogin.mockResolvedValue({
      signupRequired: true,
      signupToken: 'temporary-signup-token',
      signupTokenExpiresIn: 1,
      provider: 'kakao',
      email: 'new@example.test',
      name: '서버 기본 이름',
    });
    const popupWindow = createOAuthPopup();
    renderLoginPage();

    fireEvent.click(screen.getByRole('button', { name: '카카오로 로그인' }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    sendOAuthCallback(popupWindow, { code: 'authorization-code' });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByRole('textbox', { name: '이름' })).toHaveValue('서버 기본 이름');
    expect(authMock.socialSignup).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.queryByRole('textbox', { name: '이름' })).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      '가입 요청이 만료되었습니다. 소셜 로그인을 다시 시작해 주세요.',
    );
    expect(screen.getByRole('button', { name: '카카오로 로그인' })).toBeEnabled();
  });

  it('preserves a safe redirect while opening account recovery', () => {
    renderLoginPage('/mypage/claims/clm-001');

    expect(screen.getByRole('link', { name: '이메일 찾기' })).toHaveAttribute(
      'href',
      '/account/find-email?redirect=%2Fmypage%2Fclaims%2Fclm-001',
    );
    expect(screen.getByRole('link', { name: '비밀번호 찾기' })).toHaveAttribute(
      'href',
      '/account/find-password?redirect=%2Fmypage%2Fclaims%2Fclm-001',
    );
  });

  it('does not forward an external redirect into recovery links', () => {
    renderLoginPage('https://attacker.example');

    expect(screen.getByRole('link', { name: '이메일 찾기' })).toHaveAttribute(
      'href',
      '/account/find-email?redirect=%2F',
    );
  });

  it('does not render the brand logo image on the login page', () => {
    renderLoginPage();

    expect(screen.queryByAltText('안전맛집')).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: '로그인' })).toBeInTheDocument();
  });
});

type LoginTestUser = ReturnType<typeof userEvent.setup>;

/** 가입 1단계를 통과해 2단계 제목이 보일 때까지 진행합니다. 이메일을 주면 먼저 입력하고, 생략하면 남은 값을 그대로 씁니다. */
async function passSignupEmailStep(user: LoginTestUser, emailValue?: string) {
  if (screen.queryByText('이메일 인증이 완료되었습니다.')) {
    await user.click(screen.getByRole('button', { name: '다음' }));
    await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
    return;
  }
  if (emailValue !== undefined) {
    await user.type(screen.getByRole('textbox', { name: '이메일' }), emailValue);
  }
  await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
  await screen.findByText('인증번호를 보냈습니다. 메일에서 6자리 인증번호를 확인해 주세요.', {
    selector: '[role="status"]',
  });
  const issuedCode = 'aB3dE9';
  await user.type(screen.getByRole('textbox', { name: '이메일 인증번호' }), issuedCode);
  await user.click(screen.getByRole('button', { name: '인증 확인' }));
  await user.click(screen.getByRole('button', { name: '다음' }));
  await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
}

/** 2단계를 통과해 3단계(약관 동의와 가입) 제목이 보일 때까지 진행합니다. 이름을 주면 이름도 입력합니다. */
async function passSignupPasswordStep(user: LoginTestUser, name?: string) {
  await user.type(screen.getByPlaceholderText('비밀번호를 입력해 주세요'), 'password123');
  await user.type(screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'), 'password123');
  if (name !== undefined) await user.type(screen.getByLabelText(/^이름/), name);
  await user.click(screen.getByRole('button', { name: '다음' }));
  await screen.findByRole('heading', { level: 2, name: '약관 동의와 가입' });
}

describe('W-09 login and signup tab transition', () => {
  const signupTabName = '회원가입';

  it('keeps the same tablist DOM node when switching to signup', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    const tablistBefore = screen.getByRole('tablist', { name: '계정' });
    await user.click(screen.getByRole('tab', { name: signupTabName }));

    expect(screen.getByRole('tablist', { name: '계정' })).toBe(tablistBefore);
  });

  it('keeps focus on the signup tab after switching modes', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    const signupTab = screen.getByRole('tab', { name: signupTabName });
    await user.click(signupTab);

    expect(signupTab).toHaveFocus();
  });

  it('shows the signup heading, one email field, and toggled aria-selected after switching', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    await user.click(screen.getByRole('tab', { name: signupTabName }));

    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('회원가입');
    expect(screen.queryByText('안전맛집 계정으로 로그인하세요.')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/목 데모 로그인은 로그아웃할 때까지 유지됩니다/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('목 로그인은 화면 흐름 확인용이며 실제 인증은 처리되지 않습니다.'),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('textbox', { name: '이메일' })).toHaveLength(1);
    expect(screen.getByRole('tab', { name: '로그인' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: signupTabName })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('keeps the login email value after a round trip through signup', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.click(screen.getByRole('tab', { name: signupTabName }));
    await user.click(screen.getByRole('tab', { name: '로그인' }));

    expect(screen.getByRole('textbox', { name: '이메일' })).toHaveValue('member@example.com');
  });

  it('switches to signup from the account help navigation link too', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    await user.click(screen.getByRole('link', { name: signupTabName }));

    expect(screen.getByRole('heading', { level: 1, name: '회원가입' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: signupTabName })).toHaveFocus();
    expect(screen.getByRole('tab', { name: signupTabName })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('returns to the safe redirect path when a member signs up from the login screen', async () => {
    const user = userEvent.setup();
    authMock.isEmailAvailable.mockResolvedValue(true);
    authMock.signup.mockResolvedValue(member);
    renderLoginPage('/mypage');

    await user.click(screen.getByRole('tab', { name: signupTabName }));
    await passSignupEmailStep(user, 'new@example.com');
    await passSignupPasswordStep(user, '테스트 회원');
    await user.click(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' }));
    await user.click(screen.getByRole('checkbox', { name: '[필수] 개인정보 수집·이용 동의' }));
    await user.click(screen.getByRole('button', { name: '가입하기' }));

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith('/mypage'));
    expect(authMock.signup).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'new@example.com', accountType: 'personal' }),
    );
  });

  it('returns to the login tab from the signup form login link and focuses it', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    await user.click(screen.getByRole('tab', { name: signupTabName }));
    await user.click(screen.getByRole('link', { name: '로그인' }));

    expect(screen.getByRole('heading', { level: 1, name: '로그인' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '로그인' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: '로그인' })).toHaveFocus();
  });

  it('keeps signup input values and terms consent across a tab round trip and restarts at step 1', async () => {
    const user = userEvent.setup();
    authMock.isEmailAvailable.mockResolvedValue(true);
    renderLoginPage();

    await user.click(screen.getByRole('tab', { name: signupTabName }));
    await passSignupEmailStep(user, 'new@example.com');
    await passSignupPasswordStep(user, '테스트 회원');
    await user.click(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' }));
    await user.click(screen.getByRole('tab', { name: '로그인' }));
    await user.click(screen.getByRole('tab', { name: signupTabName }));

    // 탭으로 돌아오면 1단계부터 시작합니다. 이메일과 이메일 인증 완료 상태, 이름·약관 동의는 남고 비밀번호만 비웁니다.
    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '이메일' })).toHaveValue('new@example.com');
    expect(screen.getByText('이메일 인증이 완료되었습니다.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '다음' }));
    await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
    expect(screen.getByLabelText(/^이름/)).toHaveValue('테스트 회원');
    expect(screen.getByPlaceholderText('비밀번호를 입력해 주세요')).toHaveValue('');
    await passSignupPasswordStep(user);
    expect(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' })).toBeChecked();
  });
  const modifierClicks = [
    { name: 'ctrl', init: { ctrlKey: true } },
    { name: 'meta', init: { metaKey: true } },
    { name: 'shift', init: { shiftKey: true } },
    { name: 'alt', init: { altKey: true } },
    { name: 'middle button', init: { button: 1 } },
  ];

  it.each(modifierClicks)(
    'leaves the embedded signup login link to the browser default for $name click',
    async ({ init }) => {
      const user = userEvent.setup();
      renderLoginPage('/mypage');

      await user.click(screen.getByRole('tab', { name: signupTabName }));
      const notPrevented = fireEvent.click(screen.getByRole('link', { name: '로그인' }), init);

      expect(notPrevented).toBe(true);
      expect(screen.getByRole('heading', { level: 1, name: signupTabName })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: signupTabName })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    },
  );

  it.each(modifierClicks)(
    'leaves the login screen signup nav link to the browser default for $name click',
    async ({ init }) => {
      renderLoginPage('/mypage');

      const notPrevented = fireEvent.click(screen.getByRole('link', { name: signupTabName }), init);

      expect(notPrevented).toBe(true);
      expect(screen.getByRole('heading', { level: 1, name: '로그인' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: '로그인' })).toHaveAttribute('aria-selected', 'true');
    },
  );
  it('clears the whole signup draft after a successful signup so the login screen keeps no personal data', async () => {
    const user = userEvent.setup();
    authMock.isEmailAvailable.mockResolvedValue(true);
    authMock.signup.mockResolvedValue(member);
    renderLoginPage('/mypage');

    await user.click(screen.getByRole('tab', { name: signupTabName }));
    await passSignupEmailStep(user, 'new@example.com');
    await passSignupPasswordStep(user, '테스트 회원');
    await user.click(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' }));
    await user.click(screen.getByRole('checkbox', { name: '[필수] 개인정보 수집·이용 동의' }));
    await user.click(screen.getByRole('button', { name: '가입하기' }));
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith('/mypage'));

    await user.click(screen.getByRole('tab', { name: '로그인' }));
    await user.click(screen.getByRole('tab', { name: signupTabName }));

    // 가입 뒤에는 1단계에서 이메일이 비어 있고, 다시 채워 진행해도 이름·비밀번호·약관 동의가 남지 않습니다.
    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '이메일' })).toHaveValue('');
    await passSignupEmailStep(user, 'new@example.com');
    expect(screen.getByLabelText(/^이름/)).toHaveValue('');
    expect(screen.getByPlaceholderText('비밀번호를 입력해 주세요')).toHaveValue('');
    await passSignupPasswordStep(user, '테스트 회원');
    expect(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' })).not.toBeChecked();
  });

  it('submits the login and signup forms as POST forms', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    expect(screen.getByRole('button', { name: '로그인' }).closest('form')).toHaveAttribute(
      'method',
      'post',
    );
    await user.click(screen.getByRole('tab', { name: signupTabName }));
    expect(screen.getByRole('button', { name: '다음' }).closest('form')).toHaveAttribute(
      'method',
      'post',
    );

    authMock.isEmailAvailable.mockResolvedValue(true);
    await passSignupEmailStep(user, 'new@example.com');
    await passSignupPasswordStep(user, '테스트 회원');
    expect(screen.getByRole('button', { name: '가입하기' }).closest('form')).toHaveAttribute(
      'method',
      'post',
    );
  });
  it('clears the signup password fields when switching tabs but keeps the email and terms consent', async () => {
    const user = userEvent.setup();
    authMock.isEmailAvailable.mockResolvedValue(true);
    renderLoginPage();

    await user.click(screen.getByRole('tab', { name: signupTabName }));
    await passSignupEmailStep(user, 'new@example.com');
    await passSignupPasswordStep(user, '테스트 회원');
    await user.click(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' }));
    await user.click(screen.getByRole('tab', { name: '로그인' }));
    await user.click(screen.getByRole('tab', { name: signupTabName }));

    expect(screen.getByRole('textbox', { name: '이메일' })).toHaveValue('new@example.com');
    await passSignupEmailStep(user);
    expect(screen.getByPlaceholderText('비밀번호를 입력해 주세요')).toHaveValue('');
    expect(screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요')).toHaveValue('');
    await passSignupPasswordStep(user);
    expect(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' })).toBeChecked();
  });

  it('keeps the name and email verification across a tab round trip and clears only the password fields', async () => {
    const user = userEvent.setup();
    authMock.isEmailAvailable.mockResolvedValue(true);
    renderLoginPage();

    await user.click(screen.getByRole('tab', { name: signupTabName }));
    await passSignupEmailStep(user, 'new@example.com');
    await passSignupPasswordStep(user, '테스트 회원');
    await user.click(screen.getByRole('tab', { name: '로그인' }));
    await user.click(screen.getByRole('tab', { name: signupTabName }));

    expect(screen.getByText('이메일 인증이 완료되었습니다.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '다음' }));
    await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
    expect(screen.getByLabelText(/^이름/)).toHaveValue('테스트 회원');
    expect(screen.getByPlaceholderText('비밀번호를 입력해 주세요')).toHaveValue('');
    expect(screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요')).toHaveValue('');
  });

  it('keeps the email verification result across a tab round trip while clearing only the password', async () => {
    const user = userEvent.setup();
    authMock.isEmailAvailable.mockResolvedValue(true);
    renderLoginPage();

    await user.click(screen.getByRole('tab', { name: signupTabName }));
    await passSignupEmailStep(user, 'new@example.com');
    await user.type(screen.getByPlaceholderText('비밀번호를 입력해 주세요'), 'password123');
    await user.click(screen.getByRole('tab', { name: '로그인' }));
    await user.click(screen.getByRole('tab', { name: signupTabName }));

    expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toBeDisabled();
    expect(screen.getByText('이메일 인증이 완료되었습니다.')).toBeInTheDocument();
    // 인증이 유지되므로 1단계의 다음 버튼은 다시 인증하지 않아도 2단계로 넘어갑니다.
    expect(screen.getByRole('button', { name: '다음' })).not.toHaveAttribute('aria-disabled');
    await user.click(screen.getByRole('button', { name: '다음' }));
    await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
    expect(screen.getByPlaceholderText('비밀번호를 입력해 주세요')).toHaveValue('');
    expect(screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요')).toHaveValue('');
  });

  it('clears the login password when moving to signup so it does not carry over', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.type(screen.getByLabelText('비밀번호'), 'loginpass');
    await user.click(screen.getByRole('tab', { name: signupTabName }));
    await user.click(screen.getByRole('tab', { name: '로그인' }));

    expect(screen.getByLabelText('비밀번호')).toHaveValue('');
    expect(screen.getByRole('textbox', { name: '이메일' })).toHaveValue('member@example.com');
  });
});
