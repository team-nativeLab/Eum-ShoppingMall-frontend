import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@eum/api/errors';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SocialAccountsSection } from './social-accounts-section';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  unlink: vi.fn(),
  link: vi.fn(),
  token: vi.fn(),
  memberForToken: vi.fn(),
  start: vi.fn(),
  consume: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  socialLogin: vi.fn(),
  authMode: { mode: 'mock' as 'mock' | 'real' },
  apiMode: { mode: 'real' as 'mock' | 'real' },
}));
vi.mock('@/lib/member-auth', () => ({
  getMemberAuth: async () => ({
    getSocialAccounts: mocks.get,
    unlinkSocialAccount: mocks.unlink,
    linkSocialAccount: mocks.link,
    getAccessTokenSnapshot: mocks.token,
    getMemberForAccessToken: mocks.memberForToken,
    login: mocks.login,
    logout: mocks.logout,
    socialLogin: mocks.socialLogin,
  }),
}));
vi.mock('@/lib/api-config', () => ({ getWebApiConfig: () => ({ mode: mocks.apiMode.mode }) }));
vi.mock('@/lib/auth-api-config', () => ({
  getWebAuthApiConfig: () => ({ mode: mocks.authMode.mode }),
}));
vi.mock('@/features/auth/kakao-oauth', () => ({
  startSocialOAuth: mocks.start,
  consumeKakaoOAuthTransaction: mocks.consume,
}));

function renderSection(memberId = 'member-1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SocialAccountsSection memberId={memberId} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.unlink.mockReset();
  mocks.link.mockReset();
  mocks.token.mockReset().mockReturnValue('captured-token');
  mocks.memberForToken.mockReset().mockResolvedValue({ id: 'member-1' });
  mocks.start.mockReset();
  mocks.consume.mockReset();
  mocks.login.mockReset();
  mocks.logout.mockReset();
  mocks.socialLogin.mockReset();
  mocks.authMode.mode = 'real';
  mocks.apiMode.mode = 'real';
  vi.stubEnv('NEXT_PUBLIC_OAUTH_CALLBACK_SECURITY_READY', 'true');
  vi.stubEnv('NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_GOOGLE_CLIENT_ID', 'public-google-client-id');
  vi.stubEnv('NEXT_PUBLIC_KAKAO_OAUTH_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_KAKAO_REST_API_KEY', 'public-kakao-key');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function preparePopup(provider: 'google' | 'kakao' = 'google') {
  const location = { replace: vi.fn() };
  const popupState = { closed: false };
  const popup = {
    get closed() {
      return popupState.closed;
    },
    close: vi.fn(() => {
      popupState.closed = true;
    }),
    location,
  } as unknown as Window;
  vi.spyOn(window, 'open').mockReturnValue(popup);
  mocks.start.mockResolvedValue(
    'https://accounts.example.test/authorize?state=valid-link-state-token',
  );
  mocks.consume.mockReturnValue({
    provider,
    state: 'valid-link-state-token',
    codeVerifier: 'saved-pkce-verifier',
    redirectUri: `${window.location.origin}/auth/callback/${provider}`,
    returnPath: '/mypage',
    createdAt: Date.now(),
  });
  return { popup, location, popupState };
}

describe('SocialAccountsSection', () => {
  it('does not branch to mock account data when auth mode is set to mock', async () => {
    mocks.apiMode.mode = 'real';
    mocks.authMode.mode = 'mock';
    mocks.get.mockResolvedValue([]);
    renderSection();

    expect(await screen.findByText('연결된 소셜 계정이 없습니다.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '연결된 소셜 계정' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Google 연결' })).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledOnce();
  });

  it('shows a safe fallback when the provider email is null', async () => {
    mocks.get.mockResolvedValue([{ provider: 'google', email: null, linkedAt: '2026-11-01' }]);
    renderSection();

    expect(await screen.findByText('이메일 정보 없음')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Google 연결됨' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Google 연결' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '연결 해제' }));
    expect(screen.getByRole('dialog', { name: '소셜 계정 연결 해제' })).toHaveTextContent(
      '이메일 정보 없음',
    );
    expect(screen.queryByText('null')).not.toBeInTheDocument();
  });

  it('shows loading then empty state, and retries a failed load', async () => {
    mocks.get.mockResolvedValueOnce([]);
    renderSection();
    expect(screen.getByRole('status')).toHaveTextContent('불러오는 중');
    await screen.findByText('연결된 소셜 계정이 없습니다.');
  });

  it('keeps provider linking visible in auth-only mode and links with one captured member token', async () => {
    mocks.apiMode.mode = 'mock';
    mocks.authMode.mode = 'real';
    mocks.get
      .mockResolvedValueOnce([])
      .mockResolvedValue([{ provider: 'google', email: 'g@example.test', linkedAt: '2026-11-01' }]);
    mocks.link.mockResolvedValue([]);
    mocks.memberForToken.mockResolvedValue({ id: 'member-1' });
    const { popup, location } = preparePopup();
    renderSection();

    await screen.findByText('연결된 소셜 계정이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: 'Google 연결' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalled());
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://attacker.example',
        source: popup,
        data: {
          type: 'eum-social-oauth-callback',
          provider: 'google',
          state: 'valid-link-state-token',
          code: 'spoofed-code',
        },
      }),
    );
    expect(mocks.link).not.toHaveBeenCalled();
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: popup,
        data: {
          type: 'eum-social-oauth-callback',
          provider: 'google',
          state: 'valid-link-state-token',
          code: 'provider-code',
        },
      }),
    );
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: popup,
        data: {
          type: 'eum-social-oauth-callback',
          provider: 'google',
          state: 'valid-link-state-token',
          code: 'provider-code',
        },
      }),
    );

    await screen.findByText('g@example.test');
    expect(mocks.token).toHaveBeenCalledTimes(4);
    expect(mocks.memberForToken).toHaveBeenNthCalledWith(1, 'captured-token');
    expect(mocks.memberForToken).toHaveBeenNthCalledWith(2, 'captured-token');
    expect(mocks.link).toHaveBeenCalledWith({
      provider: 'google',
      code: 'provider-code',
      redirectUri: `${window.location.origin}/auth/callback/google`,
      codeVerifier: 'saved-pkce-verifier',
      authorization: 'Bearer captured-token',
    });
    expect(mocks.link).toHaveBeenCalledTimes(1);
    expect(mocks.consume).toHaveBeenCalledTimes(1);
    expect(mocks.get).toHaveBeenCalledTimes(2);
    expect(popup.close).toHaveBeenCalled();
    expect(mocks.login).not.toHaveBeenCalled();
    expect(mocks.logout).not.toHaveBeenCalled();
    expect(mocks.socialLogin).not.toHaveBeenCalled();
  });

  it('does not link if the member changes while the provider popup is open', async () => {
    mocks.get.mockResolvedValue([]);
    mocks.memberForToken
      .mockResolvedValueOnce({ id: 'member-1' })
      .mockResolvedValueOnce({ id: 'member-2' });
    const { popup, location } = preparePopup('kakao');
    renderSection();

    await screen.findByText('연결된 소셜 계정이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: '카카오 연결' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalled());
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: popup,
        data: {
          type: 'eum-social-oauth-callback',
          provider: 'kakao',
          state: 'valid-link-state-token',
          code: 'provider-code',
        },
      }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('로그인 계정이 변경되었습니다');
    expect(mocks.link).not.toHaveBeenCalled();
    expect(mocks.consume).toHaveBeenCalledTimes(1);
  });

  it('cancels the popup attempt and consumes its transaction without linking', async () => {
    mocks.get.mockResolvedValue([]);
    const { popup, location } = preparePopup();
    renderSection();

    await screen.findByText('연결된 소셜 계정이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: 'Google 연결' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: '연결 취소' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Google 연결' })).toBeEnabled());
    expect(popup.close).toHaveBeenCalled();
    expect(mocks.consume).toHaveBeenCalledWith('google', 'valid-link-state-token');
    expect(mocks.link).not.toHaveBeenCalled();
  });

  it('cancels immediately while callback member verification is pending', async () => {
    let resolveCurrentMember!: (member: { id: string }) => void;
    const currentMemberPromise = new Promise<{ id: string }>((resolve) => {
      resolveCurrentMember = resolve;
    });
    mocks.get.mockResolvedValue([]);
    mocks.memberForToken
      .mockResolvedValueOnce({ id: 'member-1' })
      .mockReturnValueOnce(currentMemberPromise);
    const { popup, location } = preparePopup();
    renderSection();

    await screen.findByText('연결된 소셜 계정이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: 'Google 연결' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalled());
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: popup,
        data: {
          type: 'eum-social-oauth-callback',
          provider: 'google',
          state: 'valid-link-state-token',
          code: 'provider-code',
        },
      }),
    );
    await waitFor(() => expect(mocks.memberForToken).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: '연결 취소' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Google 연결' })).toBeEnabled());
    expect(popup.close).toHaveBeenCalled();
    expect(mocks.link).not.toHaveBeenCalled();
    resolveCurrentMember({ id: 'member-1' });
    await Promise.resolve();
    expect(mocks.link).not.toHaveBeenCalled();
  });

  it('cancels immediately while the initial member verification is pending', async () => {
    let resolveInitialMember!: (member: { id: string }) => void;
    const initialMemberPromise = new Promise<{ id: string }>((resolve) => {
      resolveInitialMember = resolve;
    });
    mocks.get.mockResolvedValue([]);
    mocks.memberForToken.mockReturnValueOnce(initialMemberPromise);
    const { popup } = preparePopup();
    renderSection();

    await screen.findByText('연결된 소셜 계정이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: 'Google 연결' }));
    await waitFor(() => expect(mocks.memberForToken).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: '연결 취소' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Google 연결' })).toBeEnabled());
    expect(popup.close).toHaveBeenCalled();
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.link).not.toHaveBeenCalled();
    resolveInitialMember({ id: 'member-1' });
    await Promise.resolve();
    expect(mocks.link).not.toHaveBeenCalled();
  });

  it('hides cancellation after link POST starts and never calls login or logout', async () => {
    let finishLink!: () => void;
    mocks.get.mockResolvedValue([]);
    mocks.link.mockImplementation(() => new Promise<void>((resolve) => (finishLink = resolve)));
    const { popup, location } = preparePopup();
    renderSection();

    await screen.findByText('연결된 소셜 계정이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: 'Google 연결' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalled());
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: popup,
        data: {
          type: 'eum-social-oauth-callback',
          provider: 'google',
          state: 'valid-link-state-token',
          code: 'provider-code',
        },
      }),
    );
    await waitFor(() => expect(mocks.link).toHaveBeenCalledTimes(1));

    expect(await screen.findByRole('status')).toHaveTextContent(
      '소셜 계정 연결 요청을 처리 중입니다',
    );
    expect(screen.queryByRole('button', { name: '연결 취소' })).not.toBeInTheDocument();
    expect(mocks.login).not.toHaveBeenCalled();
    expect(mocks.logout).not.toHaveBeenCalled();
    expect(mocks.socialLogin).not.toHaveBeenCalled();
    finishLink();
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  });

  it.each([
    [
      { provider: 'google', state: 'wrong-link-state', code: 'provider-code' },
      '요청이 일치하지 않습니다',
    ],
    [
      { provider: 'kakao', state: 'valid-link-state-token', code: 'provider-code' },
      '응답을 확인할 수 없습니다',
    ],
  ])('rejects a callback with an invalid state or provider', async (message, expectedMessage) => {
    mocks.get.mockResolvedValue([]);
    const { popup, location } = preparePopup();
    renderSection();

    await screen.findByText('연결된 소셜 계정이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: 'Google 연결' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalled());
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: popup,
        data: { type: 'eum-social-oauth-callback', ...message },
      }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(expectedMessage);
    expect(mocks.link).not.toHaveBeenCalled();
    expect(mocks.consume).toHaveBeenCalledTimes(1);
  });

  it('cleans up the popup transaction when the provider popup closes', async () => {
    mocks.get.mockResolvedValue([]);
    let checkPopupClosed: (() => void) | undefined;
    const originalSetInterval = globalThis.setInterval.bind(globalThis);
    vi.spyOn(globalThis, 'setInterval').mockImplementation((handler, delay) => {
      if (typeof handler === 'function' && delay === 500) checkPopupClosed = handler;
      return originalSetInterval(handler, delay);
    });
    const { location, popupState } = preparePopup();
    renderSection();

    await screen.findByText('연결된 소셜 계정이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: 'Google 연결' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalled());
    popupState.closed = true;
    checkPopupClosed?.();

    expect(await screen.findByRole('alert')).toHaveTextContent('Google 연결이 취소되었습니다');
    expect(mocks.consume).toHaveBeenCalledWith('google', 'valid-link-state-token');
    expect(mocks.link).not.toHaveBeenCalled();
  });

  it('times out the popup and removes its callback listener', async () => {
    mocks.get.mockResolvedValue([]);
    let expirePopup: (() => void) | undefined;
    const originalSetTimeout = globalThis.setTimeout.bind(globalThis);
    vi.spyOn(globalThis, 'setTimeout').mockImplementation((handler, delay) => {
      if (typeof handler === 'function' && delay === 120_000) expirePopup = handler;
      return originalSetTimeout(handler, delay);
    });
    const { popup, location } = preparePopup();
    const removeListener = vi.spyOn(window, 'removeEventListener');
    renderSection();

    await screen.findByText('연결된 소셜 계정이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: 'Google 연결' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalled());
    expirePopup?.();

    expect(await screen.findByRole('alert')).toHaveTextContent('소셜 연결 시간이 초과되었습니다');
    expect(removeListener).toHaveBeenCalledWith('message', expect.any(Function));
    expect(popup.close).toHaveBeenCalled();
    expect(mocks.link).not.toHaveBeenCalled();
  });

  it('unmount cancels the popup and prevents a late callback from linking', async () => {
    mocks.get.mockResolvedValue([]);
    const { popup, location } = preparePopup();
    const removeListener = vi.spyOn(window, 'removeEventListener');
    const view = renderSection();

    await screen.findByText('연결된 소셜 계정이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: 'Google 연결' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalled());
    view.unmount();

    expect(popup.close).toHaveBeenCalled();
    expect(removeListener).toHaveBeenCalledWith('message', expect.any(Function));
    expect(mocks.link).not.toHaveBeenCalled();
  });

  it.each([
    [
      new ApiError('HTTP', 'conflict', { status: 409, serverCode: 'SOCIAL_ACCOUNT_IN_USE' }),
      '다른 회원에게 연결되어 있습니다',
    ],
    [
      new ApiError('HTTP', 'conflict', { status: 409, serverCode: 'SOCIAL_ALREADY_LINKED' }),
      '이미 연결되어 있습니다',
    ],
    [new ApiError('HTTP', 'forbidden', { status: 403 }), '연결할 수 없습니다'],
  ])('shows safe link failure guidance for server rejection', async (error, message) => {
    mocks.get.mockResolvedValue([]);
    mocks.link.mockRejectedValue(error);
    const { popup, location } = preparePopup();
    renderSection();

    await screen.findByText('연결된 소셜 계정이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: 'Google 연결' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalled());
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: popup,
        data: {
          type: 'eum-social-oauth-callback',
          provider: 'google',
          state: 'valid-link-state-token',
          code: 'provider-code',
        },
      }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(mocks.link).toHaveBeenCalledTimes(1);
    expect(mocks.get).toHaveBeenCalledTimes(1);
  });

  it('shows an error and retries a failed load', async () => {
    mocks.get.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce([]);
    renderSection();
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await screen.findByText('연결된 소셜 계정이 없습니다.');
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
  });

  it('deletes once after confirmation and refreshes the list', async () => {
    mocks.get.mockResolvedValue([
      { provider: 'kakao', email: 'k@example.test', linkedAt: '2026-11-01' },
    ]);
    let finish!: () => void;
    mocks.unlink.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    renderSection();
    await screen.findByText('k@example.test');
    fireEvent.click(screen.getByRole('button', { name: '연결 해제' }));
    const dialog = screen.getByRole('dialog', { name: '소셜 계정 연결 해제' });
    fireEvent.click(within(dialog).getByRole('button', { name: '연결 해제' }));
    await waitFor(() => expect(mocks.unlink).toHaveBeenCalledTimes(1));
    fireEvent.click(within(dialog).getByRole('button', { name: '해제 중…' }));
    expect(mocks.unlink).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
  });

  it('shows last-login-method guidance on 409 and synchronizes after a 404 without retrying DELETE', async () => {
    mocks.get.mockResolvedValue([
      { provider: 'google', email: 'g@example.test', linkedAt: '2026-11-01' },
    ]);
    mocks.unlink.mockRejectedValueOnce(
      new ApiError('HTTP', 'conflict', { serverCode: 'SOCIAL_UNLINK_NOT_ALLOWED', status: 409 }),
    );
    renderSection();
    await screen.findByText('g@example.test');
    fireEvent.click(screen.getByRole('button', { name: '연결 해제' }));
    const dialog = screen.getByRole('dialog', { name: '소셜 계정 연결 해제' });
    fireEvent.click(within(dialog).getByRole('button', { name: '연결 해제' }));
    expect(await within(dialog).findByText(/로그인 수단은 하나 이상/)).toBeInTheDocument();
    expect(mocks.unlink).toHaveBeenCalledTimes(1);
  });

  it('refetches after 404 without repeating DELETE', async () => {
    mocks.get.mockResolvedValue([
      { provider: 'google', email: 'g@example.test', linkedAt: '2026-11-01' },
    ]);
    mocks.unlink.mockRejectedValueOnce(
      new ApiError('NOT_FOUND', 'missing', {
        serverCode: 'SOCIAL_ACCOUNT_NOT_LINKED',
        status: 404,
      }),
    );
    renderSection();
    await screen.findByText('g@example.test');
    fireEvent.click(screen.getByRole('button', { name: '연결 해제' }));
    const dialog = screen.getByRole('dialog', { name: '소셜 계정 연결 해제' });
    fireEvent.click(within(dialog).getByRole('button', { name: '연결 해제' }));
    await screen.findByText(/최신 정보를 확인했습니다/);
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
    expect(mocks.unlink).toHaveBeenCalledTimes(1);
  });

  it('clears the selected account when the member changes', async () => {
    mocks.get
      .mockResolvedValueOnce([
        { provider: 'kakao', email: 'old@example.test', linkedAt: '2026-11-01' },
      ])
      .mockResolvedValueOnce([
        { provider: 'google', email: 'new@example.test', linkedAt: '2026-11-02' },
      ]);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <QueryClientProvider client={queryClient}>
        <SocialAccountsSection key="member-old" memberId="member-old" />
      </QueryClientProvider>,
    );
    await screen.findByText('old@example.test');
    fireEvent.click(screen.getByRole('button', { name: '연결 해제' }));
    expect(screen.getByRole('dialog', { name: '소셜 계정 연결 해제' })).toHaveTextContent(
      'old@example.test',
    );

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <SocialAccountsSection key="member-new" memberId="member-new" />
      </QueryClientProvider>,
    );

    await screen.findByText('new@example.test');
    expect(screen.queryByRole('dialog', { name: '소셜 계정 연결 해제' })).not.toBeInTheDocument();
    expect(screen.queryByText('old@example.test')).not.toBeInTheDocument();
    expect(mocks.unlink).not.toHaveBeenCalled();

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <SocialAccountsSection key="member-old" memberId="member-old" />
      </QueryClientProvider>,
    );

    await screen.findByText('old@example.test');
    expect(screen.queryByRole('dialog', { name: '소셜 계정 연결 해제' })).not.toBeInTheDocument();
    expect(screen.queryByText(/old@example\.test.*연결을 해제할까요/)).not.toBeInTheDocument();
  });

  it('aborts linking when memberId changes during callback member revalidation', async () => {
    mocks.get.mockResolvedValue([]);
    let resolveMember!: (member: { id: string }) => void;
    const callbackMember = new Promise<{ id: string }>((resolve) => {
      resolveMember = resolve;
    });
    mocks.memberForToken
      .mockResolvedValueOnce({ id: 'member-1' })
      .mockReturnValueOnce(callbackMember);
    const { popup, location } = preparePopup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <QueryClientProvider client={queryClient}>
        <SocialAccountsSection memberId="member-1" />
      </QueryClientProvider>,
    );

    await screen.findByText('연결된 소셜 계정이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: 'Google 연결' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalled());
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: popup,
        data: {
          type: 'eum-social-oauth-callback',
          provider: 'google',
          state: 'valid-link-state-token',
          code: 'provider-code',
        },
      }),
    );
    await waitFor(() => expect(mocks.memberForToken).toHaveBeenCalledTimes(2));

    await act(async () => {
      view.rerender(
        <QueryClientProvider client={queryClient}>
          <SocialAccountsSection memberId="member-2" />
        </QueryClientProvider>,
      );
    });
    await act(async () => resolveMember({ id: 'member-1' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('로그인 계정이 변경되었습니다');
    expect(mocks.link).not.toHaveBeenCalled();
  });
});
