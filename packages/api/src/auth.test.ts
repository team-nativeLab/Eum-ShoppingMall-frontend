import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './errors';
import {
  SignupAutoLoginError,
  SignupOutcomeUnknownError,
  createRealAdminAuth,
  createRealMemberAuth,
  type MemberSignupInput,
} from './auth';
import type { ApiConfig } from './config';

const config: ApiConfig = {
  baseUrl: 'https://eum.https.gsmsv.site',
  isProduction: false,
};

function createStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
}

function setBrowserStorage(): Storage {
  const localStorage = createStorage();
  const sessionStorage = createStorage();
  vi.stubGlobal('window', { localStorage, sessionStorage });
  return sessionStorage;
}

function envelope(data: unknown): Response {
  return new Response(JSON.stringify({ success: true, data }));
}

function member(id: string) {
  return {
    id,
    email: `${id}@example.test`,
    name: id,
    phone: null,
    joinedAt: '2026-11-28T00:00:00+09:00',
    marketingAgreed: false,
    role: 'USER',
    hasPassword: true,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

afterEach(() => vi.unstubAllGlobals());

describe('createRealAdminAuth 관리자 세션', () => {
  it('관리자 refresh 쿠키로 access token을 받고 /admin/me로 서버 역할과 상태를 복원한다', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, _init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/auth/refresh'))
        return envelope({ accessToken: 'admin-access', expiresIn: 900 });
      if (url.endsWith('/api/v1/admin/me'))
        return envelope({
          id: 21,
          email: 'admin@example.test',
          name: 'Admin',
          role: 'SUPER_ADMIN',
          status: 'ACTIVE',
        });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealAdminAuth(config);
    await expect(auth.getCurrentUser()).resolves.toMatchObject({
      id: '21',
      email: 'admin@example.test',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
    });
    expect(fetcher.mock.calls[0]?.[1]?.credentials).toBe('include');
    expect(new Headers(fetcher.mock.calls[1]?.[1]?.headers).get('authorization')).toBe(
      'Bearer admin-access',
    );
    expect(fetcher.mock.calls[1]?.[1]?.credentials).toBe('omit');
  });

  it('동시에 시작된 관리자 요청은 refresh 회전을 한 번만 요청하고 결과 토큰을 공유한다', async () => {
    const pendingRefresh = deferred<Response>();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/auth/refresh')) return pendingRefresh.promise;
      if (url.endsWith('/api/v1/admin/me'))
        return envelope({
          id: 8,
          email: 'admin@example.test',
          name: 'Admin',
          role: 'ADMIN',
          status: 'ACTIVE',
        });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealAdminAuth(config);

    const currentUser = auth.getCurrentUser();
    const authorizationHeader = auth.getAuthorizationHeader?.();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    pendingRefresh.resolve(envelope({ accessToken: 'rotated-admin-token', expiresIn: 600 }));

    await expect(currentUser).resolves.toMatchObject({ role: 'ADMIN', status: 'ACTIVE' });
    await expect(authorizationHeader).resolves.toBe('Bearer rotated-admin-token');
    expect(
      fetcher.mock.calls.filter(([input]) => String(input).endsWith('/admin/auth/refresh')),
    ).toHaveLength(1);
    expect(fetcher.mock.calls[0]?.[1]?.credentials).toBe('include');
  });

  it('취소된 current-user 대기는 공유 refresh 회전을 중단하지 않는다', async () => {
    const pendingRefresh = deferred<Response>();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/auth/refresh')) return pendingRefresh.promise;
      if (url.endsWith('/api/v1/admin/me'))
        return envelope({
          id: 9,
          email: 'admin@example.test',
          name: 'Admin',
          role: 'ADMIN',
          status: 'ACTIVE',
        });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealAdminAuth(config);
    const controller = new AbortController();
    const cancelledLookup = auth.getCurrentUser({ signal: controller.signal });
    const activeLookup = auth.getCurrentUser();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));

    controller.abort();
    await expect(cancelledLookup).rejects.toMatchObject({ name: 'AbortError' });
    pendingRefresh.resolve(envelope({ accessToken: 'shared-admin-token', expiresIn: 600 }));
    await expect(activeLookup).resolves.toMatchObject({ id: '9' });
    expect(
      fetcher.mock.calls.filter(([input]) => String(input).endsWith('/admin/auth/refresh')),
    ).toHaveLength(1);
  });

  it('logout는 대기 중 refresh보다 뒤에서 실행되고 늦은 refresh token을 메모리에 남기지 않는다', async () => {
    const pendingRefresh = deferred<Response>();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/auth/refresh')) return pendingRefresh.promise;
      if (url.endsWith('/api/v1/admin/auth/logout')) return envelope(null);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealAdminAuth(config);
    const currentUser = auth.getCurrentUser();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));

    const logout = auth.logout();
    pendingRefresh.resolve(envelope({ accessToken: 'late-admin-token', expiresIn: 600 }));
    await expect(currentUser).resolves.toBeNull();
    await expect(logout).resolves.toBeUndefined();
    await expect(auth.getCurrentUser()).resolves.toBeNull();

    const requestPaths = fetcher.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(requestPaths).toEqual(['/api/v1/admin/auth/refresh', '/api/v1/admin/auth/logout']);
    expect(new Headers(fetcher.mock.calls[1]?.[1]?.headers).has('authorization')).toBe(false);
    expect(fetcher.mock.calls[1]?.[1]?.credentials).toBe('include');
  });

  it.each(['SUSPENDED', 'WITHDRAWN'] as const)(
    '%s 관리자는 현재 세션으로 인정하지 않는다',
    async (status) => {
      const fetcher = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/admin/auth/refresh'))
          return envelope({ accessToken: 'inactive-admin-token', expiresIn: 600 });
        if (url.endsWith('/api/v1/admin/me'))
          return envelope({
            id: 10,
            email: 'admin@example.test',
            name: 'Admin',
            role: 'ADMIN',
            status,
          });
        throw new Error(`Unexpected request: ${url}`);
      });
      vi.stubGlobal('fetch', fetcher);
      const auth = createRealAdminAuth(config);

      await expect(auth.getCurrentUser()).resolves.toBeNull();
      await expect(auth.getAuthorizationHeader?.()).resolves.toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(2);
    },
  );

  it('Admin me TOKEN_EXPIRED 후 refresh를 회전하고 한 번만 재시도한다', async () => {
    let refreshCalls = 0;
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/auth/refresh')) {
        refreshCalls += 1;
        const accessToken = refreshCalls === 1 ? 'first-admin-token' : 'rotated-admin-token';
        return envelope({ accessToken, expiresIn: 600 });
      }
      if (url.endsWith('/api/v1/admin/me')) {
        const authorization = new Headers(init?.headers).get('authorization');
        if (authorization === 'Bearer first-admin-token') return serverError(401, 'TOKEN_EXPIRED');
        return envelope({
          id: 11,
          email: 'admin@example.test',
          name: 'Admin',
          role: 'SUPER_ADMIN',
          status: 'ACTIVE',
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);

    await expect(createRealAdminAuth(config).getCurrentUser()).resolves.toMatchObject({
      id: '11',
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
    });
    const refreshRequests = fetcher.mock.calls.filter(([input]) =>
      String(input).endsWith('/admin/auth/refresh'),
    );
    const meRequests = fetcher.mock.calls.filter(([input]) => String(input).endsWith('/admin/me'));
    expect(refreshRequests).toHaveLength(2);
    expect(meRequests).toHaveLength(2);
    expect(new Headers(meRequests[0]?.[1]?.headers).get('authorization')).toBe(
      'Bearer first-admin-token',
    );
    expect(new Headers(meRequests[1]?.[1]?.headers).get('authorization')).toBe(
      'Bearer rotated-admin-token',
    );
    expect(refreshRequests.every(([, init]) => init?.credentials === 'include')).toBe(true);
  });

  it('Admin me 재시도도 만료되면 추가 refresh 없이 세션을 차단한다', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/auth/refresh'))
        return envelope({ accessToken: 'admin-token', expiresIn: 600 });
      if (url.endsWith('/api/v1/admin/me')) return serverError(401, 'TOKEN_EXPIRED');
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealAdminAuth(config);

    await expect(auth.getCurrentUser()).resolves.toBeNull();
    await expect(auth.getCurrentUser()).resolves.toBeNull();
    expect(
      fetcher.mock.calls.filter(([input]) => String(input).endsWith('/admin/auth/refresh')),
    ).toHaveLength(2);
    expect(
      fetcher.mock.calls.filter(([input]) => String(input).endsWith('/admin/me')),
    ).toHaveLength(2);
  });

  it('유효한 access token이 있으면 조회·헤더·요청 모두 refresh 없이 같은 토큰을 재사용한다', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/auth/refresh'))
        return envelope({ accessToken: 'reuse-token', expiresIn: 600 });
      if (url.endsWith('/api/v1/admin/me'))
        return envelope({
          id: 30,
          email: 'a@example.test',
          name: 'A',
          role: 'ADMIN',
          status: 'ACTIVE',
        });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealAdminAuth(config);

    await expect(auth.getCurrentUser()).resolves.toMatchObject({ id: '30' });
    await expect(auth.getAuthorizationHeader?.()).resolves.toBe('Bearer reuse-token');
    await expect(auth.withAuthorization?.(async (authorization) => authorization)).resolves.toBe(
      'Bearer reuse-token',
    );
    await expect(auth.getCurrentUser()).resolves.toMatchObject({ id: '30' });
    expect(
      fetcher.mock.calls.filter(([input]) => String(input).endsWith('/admin/auth/refresh')),
    ).toHaveLength(1);
  });

  it('access token 만료 시각 이후에만 refresh를 다시 요청한다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T00:00:00Z'));
    try {
      let refreshCount = 0;
      const fetcher = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/admin/auth/refresh')) {
          refreshCount += 1;
          return envelope({ accessToken: `token-${refreshCount}`, expiresIn: 600 });
        }
        if (url.endsWith('/api/v1/admin/me'))
          return envelope({
            id: 31,
            email: 'a@example.test',
            name: 'A',
            role: 'ADMIN',
            status: 'ACTIVE',
          });
        throw new Error(`Unexpected request: ${url}`);
      });
      vi.stubGlobal('fetch', fetcher);
      const auth = createRealAdminAuth(config);

      await auth.getCurrentUser();
      // 600초 토큰은 여유 30초를 뺀 570초 뒤부터 만료로 봅니다.
      vi.setSystemTime(new Date('2026-12-10T00:09:29Z'));
      await expect(auth.getAuthorizationHeader?.()).resolves.toBe('Bearer token-1');
      expect(refreshCount).toBe(1);

      vi.setSystemTime(new Date('2026-12-10T00:09:31Z'));
      await expect(auth.getAuthorizationHeader?.()).resolves.toBe('Bearer token-2');
      expect(refreshCount).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('동시에 도착한 오래된 401이 새로 받은 토큰을 지우지 않아 refresh가 반복되지 않는다', async () => {
    let refreshCount = 0;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/auth/refresh')) {
        refreshCount += 1;
        return envelope({ accessToken: refreshCount === 1 ? 'T1' : 'T2', expiresIn: 600 });
      }
      if (url.endsWith('/api/v1/admin/me'))
        return envelope({
          id: 32,
          email: 'a@example.test',
          name: 'A',
          role: 'ADMIN',
          status: 'ACTIVE',
        });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealAdminAuth(config);
    await expect(auth.getCurrentUser()).resolves.toMatchObject({ id: '32' });
    // 처음 받은 토큰 T1이 캐시되어 있고, 이 토큰으로 보낸 요청 두 개가 동시에 나갑니다.
    expect(refreshCount).toBe(1);

    const gateFirst = deferred<void>();
    const gateSecond = deferred<void>();
    const gates = [gateFirst, gateSecond];
    const seenAuthorizations: string[] = [];
    const request = async (authorization: string) => {
      seenAuthorizations.push(authorization);
      if (authorization === 'Bearer T1') {
        // T1 요청은 서버에서 만료(401)된 것으로 응답합니다. 응답 순서를 테스트가 정합니다.
        await gates.shift()?.promise;
        throw new ApiError('HTTP', 'expired', { status: 401, serverCode: 'TOKEN_EXPIRED' });
      }
      return authorization;
    };
    const firstCall = auth.withAuthorization?.(request);
    const secondCall = auth.withAuthorization?.(request);
    gateFirst.resolve();
    await expect(firstCall).resolves.toBe('Bearer T2');
    gateSecond.resolve();
    await expect(secondCall).resolves.toBe('Bearer T2');
    await expect(auth.withAuthorization?.(async (authorization) => authorization)).resolves.toBe(
      'Bearer T2',
    );
    expect(refreshCount).toBe(2);
    // 마지막 확인 호출은 별도 콜백을 써서 이 목록에 들어가지 않습니다.
    expect(seenAuthorizations).toEqual(['Bearer T1', 'Bearer T1', 'Bearer T2', 'Bearer T2']);
  });

  it('refresh가 429로 거절되면 한 번 기다린 뒤 다시 보내고, 동시 호출은 재시도 결과를 공유한다', async () => {
    let refreshCalls = 0;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/auth/refresh')) {
        refreshCalls += 1;
        if (refreshCalls === 1) return serverError(429, 'TOO_MANY_REQUESTS');
        return envelope({ accessToken: 'after-429', expiresIn: 600 });
      }
      if (url.endsWith('/api/v1/admin/me'))
        return envelope({
          id: 33,
          email: 'a@example.test',
          name: 'A',
          role: 'ADMIN',
          status: 'ACTIVE',
        });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealAdminAuth(config, { refreshRetryDelayMs: 0 });

    const [first, second] = await Promise.all([auth.getCurrentUser(), auth.getCurrentUser()]);
    expect(first).toMatchObject({ id: '33' });
    expect(second).toMatchObject({ id: '33' });
    expect(refreshCalls).toBe(2);
  });

  it('refresh가 429로 두 번 거절돼도 세션을 차단하지 않아 다음 조회에서 다시 시도할 수 있다', async () => {
    let refreshCalls = 0;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/auth/refresh')) {
        refreshCalls += 1;
        if (refreshCalls <= 2) return serverError(429, 'TOO_MANY_REQUESTS');
        return envelope({ accessToken: 'recovered', expiresIn: 600 });
      }
      if (url.endsWith('/api/v1/admin/me'))
        return envelope({
          id: 34,
          email: 'a@example.test',
          name: 'A',
          role: 'ADMIN',
          status: 'ACTIVE',
        });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealAdminAuth(config, { refreshRetryDelayMs: 0 });

    await expect(auth.getCurrentUser()).rejects.toMatchObject({ status: 429 });
    await expect(auth.getCurrentUser()).resolves.toMatchObject({ id: '34' });
    expect(refreshCalls).toBe(3);
  });
});

const signupInput: MemberSignupInput = {
  email: ' New@Example.test ',
  password: 'secret123',
  name: ' 신규 회원 ',
  accountType: 'personal',
  termsAgreed: true,
  privacyAgreed: true,
  marketingAgreed: false,
  emailVerificationToken: 'verified-token',
};

function serverError(status: number, code: string): Response {
  return new Response(JSON.stringify({ success: false, code, message: code }), { status });
}

// 실연결 전용 선택 메서드를 꺼냅니다. 없으면 테스트를 바로 실패시켜 단언 없이 넘어가지 않게 합니다.
function requireOptional<T>(method: T | undefined, methodName: string): T {
  if (method === undefined) throw new Error(`${methodName} 메서드가 구현되어 있지 않습니다.`);
  return method;
}

describe('createRealMemberAuth 회원가입과 이메일 인증', () => {
  it('social account API normalizes providers, validates fields, and uses authorization', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login'))
        return envelope({ accessToken: 'memory-token', expiresIn: 900 });
      if (url.endsWith('/api/v1/me')) return envelope(member('social-account-member'));
      if (url.endsWith('/api/v1/auth/refresh'))
        return envelope({ accessToken: 'memory-token', expiresIn: 900 });
      if (url.endsWith('/api/v1/me/social-accounts'))
        return envelope([
          { provider: 'GOOGLE', email: 'a@example.test', linkedAt: '2026-11-01T00:00:00Z' },
        ]);
      if (url.endsWith('/api/v1/me/social-accounts/kakao') && init?.method === 'DELETE')
        return envelope(null);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'member@example.test', password: 'secret' });
    const getAccounts = requireOptional(auth.getSocialAccounts, 'getSocialAccounts');
    const unlink = requireOptional(auth.unlinkSocialAccount, 'unlinkSocialAccount');
    await expect(getAccounts()).resolves.toEqual([
      { provider: 'google', email: 'a@example.test', linkedAt: '2026-11-01T00:00:00Z' },
    ]);
    const getRequest = fetcher.mock.calls.find(([input]) =>
      String(input).endsWith('/api/v1/me/social-accounts'),
    );
    expect(new Headers(getRequest?.[1]?.headers).get('authorization')).toBe('Bearer memory-token');
    fetcher.mockImplementationOnce(async () =>
      envelope([{ provider: 'KAKAO', email: null, linkedAt: '2026-11-02T00:00:00Z' }]),
    );
    await expect(getAccounts()).resolves.toEqual([
      { provider: 'kakao', email: null, linkedAt: '2026-11-02T00:00:00Z' },
    ]);
    await expect(unlink('kakao')).resolves.toBeUndefined();
    fetcher.mockImplementationOnce(async () =>
      envelope([{ provider: 'OTHER', email: 'a@example.test', linkedAt: '2026-11-01' }]),
    );
    await expect(getAccounts()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    fetcher.mockImplementationOnce(async () =>
      envelope([{ provider: 'KAKAO', email: 'a@example.test', linkedAt: 'bad', extra: true }]),
    );
    await expect(getAccounts()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('links a social account with the captured Bearer token without refreshing it', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      if (String(input).endsWith('/api/v1/auth/login'))
        return envelope({ accessToken: 'captured-token', expiresIn: 900 });
      if (String(input).endsWith('/api/v1/me')) return envelope(member('link-member'));
      return envelope([
        { provider: 'GOOGLE', email: 'g@example.test', linkedAt: '2026-11-01T00:00:00Z' },
      ]);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    const link = requireOptional(auth.linkSocialAccount, 'linkSocialAccount');
    await auth.login({ email: 'member@example.test', password: 'password' });
    expect(auth.getAccessTokenSnapshot?.()).toBe('captured-token');
    fetcher.mockClear();

    await expect(
      link({
        provider: 'google',
        code: 'provider-code',
        redirectUri: 'https://shop.example.test/auth/callback/google',
        codeVerifier: 'pkce-verifier',
        authorization: 'Bearer captured-token',
      }),
    ).resolves.toEqual([
      { provider: 'google', email: 'g@example.test', linkedAt: '2026-11-01T00:00:00Z' },
    ]);
    const [input, init] = fetcher.mock.calls[0] ?? [];
    expect(new URL(String(input)).pathname).toBe('/api/v1/me/social-accounts/google');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('omit');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer captured-token');
    expect(JSON.parse(String(init?.body))).toEqual({
      code: 'provider-code',
      redirectUri: 'https://shop.example.test/auth/callback/google',
      codeVerifier: 'pkce-verifier',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);

    fetcher.mockClear();
    await link({
      provider: 'kakao',
      code: 'provider-code',
      redirectUri: 'http://localhost:3000/auth/callback/kakao',
      codeVerifier: 'pkce-verifier',
      authorization: 'Bearer captured-token',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);

    fetcher.mockClear();
    const invalidRedirectUris = [
      'ftp://localhost/auth/callback/kakao',
      'http://shop.example.test/auth/callback/kakao',
      'https://shop.example.test/auth/callback/wrong',
      'https://shop.example.test/auth/callback/kakao?next=/',
      'https://shop.example.test/auth/callback/kakao#fragment',
    ];
    for (const redirectUri of invalidRedirectUris) {
      await expect(
        link({
          provider: 'kakao',
          code: 'provider-code',
          redirectUri,
          codeVerifier: 'pkce-verifier',
          authorization: 'Bearer captured-token',
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
    }
    await expect(
      link({
        provider: 'kakao',
        code: 'provider-code',
        redirectUri: 'https://shop.example.test/auth/callback/kakao',
        codeVerifier: 'pkce-verifier',
        authorization: '',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      link({
        provider: 'kakao',
        code: 'provider-code',
        redirectUri: 'https://shop.example.test/auth/callback/kakao',
        codeVerifier: 'pkce-verifier',
        authorization: 'Bearer other-member-token',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('signup은 동의·인증 토큰만 보내고 쿠키 없이 가입한 뒤 같은 계정으로 자동 로그인해 /me를 돌려줍니다', async () => {
    setBrowserStorage();
    const requests: { url: string; init?: RequestInit }[] = [];
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      requests.push({ url, init });
      if (url.endsWith('/api/v1/auth/signup')) {
        return new Response(
          JSON.stringify({
            success: true,
            code: 'SUCCESS',
            data: { id: 7, email: 'New@Example.test', name: '신규 회원' },
          }),
          { status: 201 },
        );
      }
      if (url.endsWith('/api/v1/auth/login')) {
        return envelope({ accessToken: 'signup-access', expiresIn: 900 });
      }
      if (url.endsWith('/api/v1/me')) return envelope(member('new-member'));
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);

    const session = await createRealMemberAuth(config).signup(signupInput);

    expect(requests.map(({ url }) => new URL(url).pathname)).toEqual([
      '/api/v1/auth/signup',
      '/api/v1/auth/login',
      '/api/v1/me',
    ]);
    const signupRequest = requests[0]?.init;
    expect(signupRequest?.credentials).toBe('omit');
    expect(new Headers(signupRequest?.headers).has('authorization')).toBe(false);
    expect(JSON.parse(String(signupRequest?.body))).toEqual({
      email: 'New@Example.test',
      password: 'secret123',
      name: '신규 회원',
      termsAgreed: true,
      privacyAgreed: true,
      marketingAgreed: false,
      emailVerificationToken: 'verified-token',
    });
    expect(requests[1]?.init?.credentials).toBe('include');
    expect(JSON.parse(String(requests[1]?.init?.body))).toEqual({
      email: 'New@Example.test',
      password: 'secret123',
    });
    // 가입 응답이나 목 값으로 합성하지 않고 /me 결과만 돌려줍니다.
    expect(session).toEqual({
      id: 'new-member',
      email: 'new-member@example.test',
      name: 'new-member',
      phone: null,
      joinedAt: '2026-11-28T00:00:00+09:00',
      marketingAgreed: false,
      business: null,
    });
    expect(session).not.toHaveProperty('pointBalance');
  });

  it.each([
    ['terms not agreed', { termsAgreed: false }],
    ['privacy consent missing', { privacyAgreed: undefined }],
    ['verification token missing', { emailVerificationToken: undefined }],
    ['verification token blank', { emailVerificationToken: '   ' }],
  ])('signup은 %s이면 서버로 보내기 전에 거절합니다', async (_label, overrides) => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetcher);

    await expect(
      createRealMemberAuth(config).signup({ ...signupInput, ...overrides }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('signup 409 EMAIL_ALREADY_EXISTS는 서버 코드를 보존하고 로그인을 시도하지 않습니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async () => serverError(409, 'EMAIL_ALREADY_EXISTS'));
    vi.stubGlobal('fetch', fetcher);

    await expect(createRealMemberAuth(config).signup(signupInput)).rejects.toMatchObject({
      status: 409,
      serverCode: 'EMAIL_ALREADY_EXISTS',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('signup 2xx 응답 본문이 JSON이 아니어도 가입은 성공으로 보고 자동 로그인합니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/signup')) {
        return new Response('<html>created</html>', { status: 201 });
      }
      if (url.endsWith('/api/v1/auth/login')) {
        return envelope({ accessToken: 'signup-access', expiresIn: 900 });
      }
      if (url.endsWith('/api/v1/me')) return envelope(member('new-member'));
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);

    await expect(createRealMemberAuth(config).signup(signupInput)).resolves.toMatchObject({
      id: 'new-member',
    });
    // 본문을 읽지 못해도 가입 요청은 한 번만 보내고, 이어서 로그인과 /me를 호출합니다.
    expect(fetcher.mock.calls.map(([input]) => new URL(String(input)).pathname)).toEqual([
      '/api/v1/auth/signup',
      '/api/v1/auth/login',
      '/api/v1/me',
    ]);
  });

  it('signup이 201이 아닌 2xx이고 본문이 HTML이면 가입 여부를 알 수 없으므로 자동 로그인 없이 거절합니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response('<html>ok</html>', { status: 200 }),
    );
    vi.stubGlobal('fetch', fetcher);

    await expect(createRealMemberAuth(config).signup(signupInput)).rejects.toBeInstanceOf(
      SignupOutcomeUnknownError,
    );
    expect(fetcher.mock.calls.map(([input]) => new URL(String(input)).pathname)).toEqual([
      '/api/v1/auth/signup',
    ]);
  });

  it('가입은 성공했지만 자동 로그인이 실패하면 SignupAutoLoginError를 내고 가입을 다시 보내지 않습니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/signup')) {
        return new Response(JSON.stringify({ success: true, code: 'SUCCESS' }), { status: 201 });
      }
      if (url.endsWith('/api/v1/auth/login')) return serverError(401, 'LOGIN_FAILED');
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);

    await expect(createRealMemberAuth(config).signup(signupInput)).rejects.toBeInstanceOf(
      SignupAutoLoginError,
    );
    const signupCalls = fetcher.mock.calls.filter(([input]) =>
      String(input).endsWith('/api/v1/auth/signup'),
    );
    expect(signupCalls).toHaveLength(1);
  });

  it('인증번호 발송은 이메일만 보내고 쿠키 없이 서버 만료 시각을 돌려줍니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async () =>
      envelope({ expiresAt: '2026-12-01T00:03:00+09:00' }),
    );
    vi.stubGlobal('fetch', fetcher);

    const result = await requireOptional(
      createRealMemberAuth(config).sendSignupEmailCode,
      'sendSignupEmailCode',
    )({
      email: ' new@example.test ',
    });

    expect(result).toEqual({ expiresAt: '2026-12-01T00:03:00+09:00' });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(new URL(String(url)).pathname).toBe('/api/v1/auth/email-verifications');
    expect(init?.credentials).toBe('omit');
    expect(new Headers(init?.headers).has('authorization')).toBe(false);
    expect(JSON.parse(String(init?.body))).toEqual({ email: 'new@example.test' });
  });

  it.each([
    [429, 'VERIFICATION_RESEND_TOO_SOON'],
    [429, 'VERIFICATION_DAILY_LIMIT_EXCEEDED'],
    [400, 'CAPTCHA_REQUIRED'],
    [503, 'EMAIL_SEND_FAILED'],
  ])('인증번호 발송 %i %s는 서버 코드를 그대로 보존합니다', async (status, code) => {
    setBrowserStorage();
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => serverError(status, code)),
    );

    await expect(
      requireOptional(
        createRealMemberAuth(config).sendSignupEmailCode,
        'sendSignupEmailCode',
      )({ email: 'new@example.test' }),
    ).rejects.toMatchObject({ status, serverCode: code });
  });

  it('인증번호 확인은 영숫자 코드를 그대로 보내고 가입용 토큰을 돌려줍니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async () =>
      envelope({ verificationToken: 'vt-1', expiresAt: '2026-12-01T00:30:00+09:00' }),
    );
    vi.stubGlobal('fetch', fetcher);

    const result = await requireOptional(
      createRealMemberAuth(config).confirmSignupEmailCode,
      'confirmSignupEmailCode',
    )({
      email: 'new@example.test',
      code: 'aB3dE9',
    });

    expect(result).toEqual({
      verificationToken: 'vt-1',
      expiresAt: '2026-12-01T00:30:00+09:00',
    });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(new URL(String(url)).pathname).toBe('/api/v1/auth/email-verifications/confirm');
    expect(init?.credentials).toBe('omit');
    expect(JSON.parse(String(init?.body))).toEqual({
      email: 'new@example.test',
      code: 'aB3dE9',
    });
  });

  it('인증번호 확인은 영숫자 6자가 아니면 서버로 보내지 않습니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetcher);

    await expect(
      requireOptional(
        createRealMemberAuth(config).confirmSignupEmailCode,
        'confirmSignupEmailCode',
      )({
        email: 'new@example.test',
        code: '12-345',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('인증번호 확인 400 VERIFICATION_CODE_INVALID는 서버 코드를 보존합니다', async () => {
    setBrowserStorage();
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => serverError(400, 'VERIFICATION_CODE_INVALID')),
    );

    await expect(
      requireOptional(
        createRealMemberAuth(config).confirmSignupEmailCode,
        'confirmSignupEmailCode',
      )({
        email: 'new@example.test',
        code: 'aB3dE9',
      }),
    ).rejects.toMatchObject({ status: 400, serverCode: 'VERIFICATION_CODE_INVALID' });
  });

  it('인증번호 확인 응답에 토큰이 없으면 INVALID_RESPONSE로 거절합니다', async () => {
    setBrowserStorage();
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => envelope({ expiresAt: '2026-12-01T00:30:00+09:00' })),
    );

    await expect(
      requireOptional(
        createRealMemberAuth(config).confirmSignupEmailCode,
        'confirmSignupEmailCode',
      )({
        email: 'new@example.test',
        code: 'aB3dE9',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('회원 로그아웃이 Bearer 요청에서 401이면 토큰 없이 한 번 더 보냅니다', async () => {
    const storage = setBrowserStorage();
    const logoutRequests: {
      authorization: string | null;
      contentType: string | null;
      body: unknown;
    }[] = [];
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login'))
        return envelope({ accessToken: 'access', expiresIn: 900 });
      if (url.endsWith('/api/v1/me')) return envelope(member('member'));
      if (url.endsWith('/api/v1/auth/logout')) {
        const headers = new Headers(init?.headers);
        logoutRequests.push({
          authorization: headers.get('authorization'),
          contentType: headers.get('content-type'),
          body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
        });
        // 첫 요청은 만료된 Access 토큰 때문에 401, 재시도는 성공합니다.
        return logoutRequests.length === 1
          ? serverError(401, 'TOKEN_EXPIRED')
          : new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'm@example.test', password: 'secret' });

    await expect(auth.logout()).resolves.toBeUndefined();

    // 두 요청 모두 빈 JSON 객체를 application/json으로 보냅니다. 첫 요청만 Bearer를 붙입니다.
    expect(logoutRequests).toEqual([
      { authorization: 'Bearer access', contentType: 'application/json', body: {} },
      { authorization: null, contentType: 'application/json', body: {} },
    ]);
    expect(storage.getItem('eum.member-auth.refresh-preference.v1')).toBeNull();
    await expect(auth.getCurrentUser()).resolves.toBeNull();
  });

  it('회원 로그아웃은 메모리에 토큰이 없으면 Authorization 없이 보냅니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetcher);

    await createRealMemberAuth(config).logout();

    const [, init] = fetcher.mock.calls[0]!;
    expect(new Headers(init?.headers).has('authorization')).toBe(false);
    expect(init?.credentials).toBe('include');
    expect(init?.body).toBe('{}');
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
  });

  it('관리자 로그아웃은 관리자 경로에 쿠키로만 POST하고 Authorization을 보내지 않습니다', async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ success: true, code: 'SUCCESS' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetcher);

    await expect(createRealAdminAuth(config).logout()).resolves.toBeUndefined();

    const [url, init] = fetcher.mock.calls[0]!;
    expect(new URL(String(url)).pathname).toBe('/api/v1/admin/auth/logout');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('include');
    expect(new Headers(init?.headers).has('authorization')).toBe(false);
    // 빈 JSON 객체를 application/json으로 보냅니다.
    expect(init?.body).toBe('{}');
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
  });

  it('관리자 로그아웃은 현재 bearer를 보내고 서버 실패여도 로컬 세션을 비웁니다', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/admin/auth/refresh'))
        return envelope({ accessToken: 'logout-admin-token', expiresIn: 600 });
      if (url.endsWith('/api/v1/admin/me'))
        return envelope({
          id: 12,
          email: 'admin@example.test',
          name: 'Admin',
          role: 'ADMIN',
          status: 'ACTIVE',
        });
      if (url.endsWith('/api/v1/admin/auth/logout')) return serverError(500, 'INTERNAL_ERROR');
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealAdminAuth(config);
    await expect(auth.getCurrentUser()).resolves.toMatchObject({ id: '12' });

    await expect(auth.logout()).rejects.toMatchObject({ serverCode: 'INTERNAL_ERROR' });
    await expect(auth.getCurrentUser()).resolves.toBeNull();
    const logoutCall = fetcher.mock.calls.find(([input]) =>
      String(input).endsWith('/admin/auth/logout'),
    );
    expect(new Headers(logoutCall?.[1]?.headers).get('authorization')).toBe(
      'Bearer logout-admin-token',
    );
    expect(logoutCall?.[1]?.credentials).toBe('include');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('관리자 로그아웃은 2xx 빈 본문(204)을 성공으로 봅니다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response(null, { status: 204 })),
    );

    await expect(createRealAdminAuth(config).logout()).resolves.toBeUndefined();
  });

  it('관리자 로그아웃은 빈 200 본문을 성공으로 봅니다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response('', { status: 200 })),
    );

    await expect(createRealAdminAuth(config).logout()).resolves.toBeUndefined();
  });

  it('관리자 로그아웃은 success가 true이고 data가 null인 envelope을 성공으로 봅니다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(
        async () =>
          new Response(JSON.stringify({ success: true, code: 'SUCCESS', data: null }), {
            status: 200,
          }),
      ),
    );

    await expect(createRealAdminAuth(config).logout()).resolves.toBeUndefined();
  });

  it('관리자 로그아웃은 빈 본문이 아닌 data 없는 응답 형식을 거절합니다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(
        async () => new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
      ),
    );

    await expect(createRealAdminAuth(config).logout()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('관리자 로그아웃 서버 실패는 호출부로 전달합니다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => serverError(500, 'INTERNAL_ERROR')),
    );

    await expect(createRealAdminAuth(config).logout()).rejects.toMatchObject({
      status: 500,
      serverCode: 'INTERNAL_ERROR',
    });
  });
});

describe('createRealMemberAuth 비밀번호 복구와 변경', () => {
  it('이메일 찾기는 이름과 전화번호를 unauthenticated POST로 보내고 void 응답을 처리합니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async () => envelope(null));
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);

    await expect(
      auth.findEmail?.({ name: ' 홍길동 ', phone: '010-1234-5678' }),
    ).resolves.toBeUndefined();
    const [input, init] = fetcher.mock.calls[0] ?? [];
    expect(new URL(String(input)).pathname).toBe('/api/v1/auth/find-email');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('omit');
    expect(new Headers(init?.headers).has('authorization')).toBe(false);
    expect(JSON.parse(String(init?.body))).toEqual({ name: '홍길동', phone: '010-1234-5678' });

    fetcher.mockClear();
    for (const invalidPhone of [
      'abc',
      '010--1234-5678',
      '010-12-34-5678',
      '-01012345678',
      '01012345678-',
    ]) {
      await expect(auth.findEmail?.({ name: '홍길동', phone: invalidPhone })).rejects.toMatchObject(
        { code: 'VALIDATION' },
      );
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('reset 요청은 정규화된 이메일만 쿠키 없이 보내고 서버 오류를 전달합니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async () => envelope(null));
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);

    await expect(
      auth.requestPasswordReset?.({ email: ' person@example.test ' }),
    ).resolves.toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [input, init] = fetcher.mock.calls[0] ?? [];
    expect(new URL(String(input)).pathname).toBe('/api/v1/auth/password-reset');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('omit');
    expect(new Headers(init?.headers).has('authorization')).toBe(false);
    expect(JSON.parse(String(init?.body))).toEqual({ email: 'person@example.test' });

    fetcher.mockResolvedValueOnce(serverError(400, 'CAPTCHA_REQUIRED'));
    await expect(
      auth.requestPasswordReset?.({ email: 'person@example.test' }),
    ).rejects.toMatchObject({
      serverCode: 'CAPTCHA_REQUIRED',
    });
  });

  it('비밀번호 재설정은 6자리 영숫자 코드와 새 비밀번호를 보내고 성공 시 세션을 비웁니다', async () => {
    const sessionStorage = setBrowserStorage();
    sessionStorage.setItem('eum.member-auth.refresh-preference.v1', 'session');
    const localStorage = (window as unknown as { localStorage: Storage }).localStorage;
    localStorage.setItem('eum.member-auth.refresh-preference.v1', 'remember');
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      if (String(input).endsWith('/api/v1/auth/login'))
        return envelope({ accessToken: 'reset-test-token', expiresIn: 900 });
      if (String(input).endsWith('/api/v1/me')) return envelope(member('reset-session-member'));
      return envelope(null);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'member@example.test', password: 'old-password' });
    fetcher.mockClear();

    await expect(
      auth.confirmPasswordReset?.({
        email: ' person@example.test ',
        code: 'A1b2C3',
        newPassword: 'new-pass-123',
      }),
    ).resolves.toBeUndefined();
    const [input, init] = fetcher.mock.calls[0] ?? [];
    expect(new URL(String(input)).pathname).toBe('/api/v1/auth/password-reset/confirm');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('omit');
    expect(JSON.parse(String(init?.body))).toEqual({
      email: 'person@example.test',
      code: 'A1b2C3',
      newPassword: 'new-pass-123',
    });
    expect(sessionStorage.getItem('eum.member-auth.refresh-preference.v1')).toBeNull();
    expect(localStorage.getItem('eum.member-auth.refresh-preference.v1')).toBeNull();

    fetcher.mockClear();
    await expect(
      auth.confirmPasswordReset?.({
        email: 'person@example.test',
        code: 'bad',
        newPassword: 'new-pass-123',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      auth.confirmPasswordReset?.({
        email: 'person@example.test',
        code: 'ABC123',
        newPassword: 'has space',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetcher).not.toHaveBeenCalled();

    fetcher.mockImplementationOnce(async () => serverError(400, 'INVALID_OR_EXPIRED_CODE'));
    await expect(
      auth.confirmPasswordReset?.({
        email: 'person@example.test',
        code: 'ABC123',
        newPassword: 'new-pass-123',
      }),
    ).rejects.toMatchObject({ serverCode: 'INVALID_OR_EXPIRED_CODE' });
  });

  it('비밀번호 변경은 현재 회원의 Bearer 인증으로 PATCH하고 실패를 전달합니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      if (String(input).endsWith('/api/v1/auth/login'))
        return envelope({ accessToken: 'change-test-token', expiresIn: 900 });
      if (String(input).endsWith('/api/v1/me')) return envelope(member('password-change-member'));
      return envelope(null);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'member@example.test', password: 'old-password' });
    fetcher.mockClear();

    await expect(
      auth.changePassword?.({ currentPassword: 'old-password', newPassword: 'new-pass-123' }),
    ).resolves.toBeUndefined();
    const [input, init] = fetcher.mock.calls[0] ?? [];
    expect(new URL(String(input)).pathname).toBe('/api/v1/me/password');
    expect(init?.method).toBe('PATCH');
    expect(init?.credentials).toBe('omit');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer change-test-token');
    expect(JSON.parse(String(init?.body))).toEqual({
      currentPassword: 'old-password',
      newPassword: 'new-pass-123',
    });

    fetcher.mockResolvedValueOnce(serverError(401, 'INVALID_CURRENT_PASSWORD'));
    await expect(
      auth.changePassword?.({ currentPassword: 'wrong-password', newPassword: 'new-pass-123' }),
    ).rejects.toMatchObject({ serverCode: 'INVALID_CURRENT_PASSWORD' });
  });
});

describe('createRealMemberAuth 세션 경합', () => {
  it('socialLogin returns signup requirements without persisting tokens', async () => {
    const sessionStorage = setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async () =>
      envelope({
        signupRequired: true,
        signupToken: 'temporary-signup-token',
        provider: 'KAKAO',
        email: 'new@example.test',
        signupTokenExpiresIn: 600,
        name: '서버 기본 이름',
      }),
    );
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);

    await expect(
      auth.socialLogin?.({
        provider: 'kakao',
        code: 'authorization-code',
        redirectUri: 'https://shop.example.test/',
        codeVerifier: 'pkce-verifier',
      }),
    ).resolves.toEqual({
      signupRequired: true,
      signupToken: 'temporary-signup-token',
      provider: 'kakao',
      email: 'new@example.test',
      signupTokenExpiresIn: 600,
      name: '서버 기본 이름',
    });
    expect(sessionStorage.length).toBe(0);
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toContain('/auth/social/kakao/login');
    expect(init?.credentials).toBe('include');
    expect(JSON.parse(String(init?.body))).toEqual({
      code: 'authorization-code',
      redirectUri: 'https://shop.example.test/',
      codeVerifier: 'pkce-verifier',
    });
  });

  it('normalizes the Google provider enum and keeps a nullable profile name', async () => {
    setBrowserStorage();
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () =>
        envelope({
          signupRequired: true,
          signupToken: 'google-signup-token',
          signupTokenExpiresIn: 600,
          provider: 'GOOGLE',
          email: 'google-new@example.test',
          name: null,
        }),
      ),
    );
    const auth = createRealMemberAuth(config);

    await expect(
      auth.socialLogin?.({
        provider: 'google',
        code: 'authorization-code',
        redirectUri: 'https://shop.example.test/auth/callback/google',
      }),
    ).resolves.toMatchObject({
      signupRequired: true,
      signupTokenExpiresIn: 600,
      provider: 'google',
      email: 'google-new@example.test',
      name: null,
    });
  });

  it('socialLogin connects existing accounts through the memory token and /me', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/social/google/login'))
        return envelope({ signupRequired: false, accessToken: 'social-access', expiresIn: 900 });
      if (url.endsWith('/me')) return envelope(member('social-member'));
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);

    await expect(
      auth.socialLogin?.({
        provider: 'google',
        code: 'authorization-code',
        redirectUri: 'https://shop.example.test/',
      }),
    ).resolves.toEqual({
      signupRequired: false,
      member: {
        id: 'social-member',
        email: 'social-member@example.test',
        name: 'social-member',
        phone: null,
        joinedAt: '2026-11-28T00:00:00+09:00',
        marketingAgreed: false,
        business: null,
      },
    });
    const meRequest = fetcher.mock.calls.find(([url]) => String(url).endsWith('/me'))?.[1];
    expect(meRequest?.credentials).toBe('omit');
    expect(new Headers(meRequest?.headers).get('authorization')).toBe('Bearer social-access');
  });

  it('does not persist a late social login response after cancellation and clears its refresh cookie', async () => {
    setBrowserStorage();
    const localStorage = (window as unknown as { localStorage: Storage }).localStorage;
    const loginResponse = deferred<Response>();
    const loginStarted = deferred<void>();
    let logoutRequested = false;
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/social/google/login')) {
        loginStarted.resolve();
        expect(init?.signal).toBeUndefined();
        return loginResponse.promise;
      }
      if (url.endsWith('/auth/logout')) {
        logoutRequested = true;
        return envelope({});
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    const abortController = new AbortController();
    const pendingSocialLogin = auth.socialLogin?.(
      {
        provider: 'google',
        code: 'authorization-code',
        redirectUri: 'https://shop.example.test/auth/callback/google',
      },
      { remember: true, signal: abortController.signal },
    );

    await loginStarted.promise;
    abortController.abort();
    const pendingLogout = auth.logout();
    await Promise.resolve();
    expect(logoutRequested).toBe(false);
    loginResponse.resolve(envelope({ signupRequired: false, accessToken: 'late-access-token' }));

    await expect(pendingSocialLogin).rejects.toMatchObject({ name: 'AbortError' });
    await pendingLogout;

    expect(localStorage.getItem('eum.member-auth.refresh-preference.v1')).toBeNull();
    await expect(auth.getCurrentUser()).resolves.toBeNull();
    expect(logoutRequested).toBe(true);
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      expect.stringContaining('/auth/social/google/login'),
      expect.stringContaining('/auth/logout'),
    ]);
  });

  it.each([
    ['missing signup token', { signupRequired: true, provider: 'KAKAO', email: 'a@b.test' }],
    [
      'provider mismatch',
      {
        signupRequired: true,
        signupToken: 'token',
        signupTokenExpiresIn: 600,
        provider: 'GOOGLE',
        email: 'a@b.test',
      },
    ],
    [
      'missing signup expiry',
      { signupRequired: true, signupToken: 'token', provider: 'KAKAO', email: 'a@b.test' },
    ],
    [
      'invalid signup expiry',
      {
        signupRequired: true,
        signupToken: 'token',
        signupTokenExpiresIn: 0,
        provider: 'KAKAO',
        email: 'a@b.test',
      },
    ],
    [
      'negative signup expiry',
      {
        signupRequired: true,
        signupToken: 'token',
        signupTokenExpiresIn: -1,
        provider: 'KAKAO',
        email: 'a@b.test',
      },
    ],
    [
      'fractional signup expiry',
      {
        signupRequired: true,
        signupToken: 'token',
        signupTokenExpiresIn: 1.5,
        provider: 'KAKAO',
        email: 'a@b.test',
      },
    ],
    ['invalid member response', { signupRequired: false, accessToken: '', expiresIn: 900 }],
  ])('rejects social login %s', async (_label, response) => {
    setBrowserStorage();
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => envelope(response)),
    );
    const auth = createRealMemberAuth(config);
    await expect(
      auth.socialLogin?.({
        provider: 'kakao',
        code: 'code',
        redirectUri: 'https://shop.example.test/',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('socialSignup sends name, terms and marketing choice without phone, then confirms /me', async () => {
    setBrowserStorage();
    const localStorage = (window as unknown as { localStorage: Storage }).localStorage;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/social/signup'))
        return envelope({ accessToken: 'signup-access', expiresIn: 900 });
      if (url.endsWith('/me')) return envelope(member('social-signup'));
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);

    await expect(
      auth.socialSignup?.(
        {
          signupToken: 'signup-token',
          name: '새 회원',
          termsAgreed: true,
          privacyAgreed: true,
          marketingAgreed: false,
        },
        { remember: true },
      ),
    ).resolves.toMatchObject({ id: 'social-signup' });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toContain('/auth/social/signup');
    expect(init?.credentials).toBe('include');
    const signupBody: unknown = JSON.parse(String(init?.body));
    expect(signupBody).toEqual({
      signupToken: 'signup-token',
      name: '새 회원',
      termsAgreed: true,
      privacyAgreed: true,
      marketingAgreed: false,
    });
    expect(signupBody).not.toHaveProperty('phone');
    expect(localStorage.getItem('eum.member-auth.refresh-preference.v1')).toBe('remember');
  });

  it('socialSignup forwards the optional phone and identity verification ID', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/social/signup'))
        return envelope({ accessToken: 'signup-access', expiresIn: 900 });
      if (url.endsWith('/me')) return envelope(member('social-signup-phone'));
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);

    // 변수로 넘겨 호출 타입의 초과 속성 검사를 피하고, 런타임에 섞인 phone이 요청 본문에 남지 않는지만 확인합니다.
    const signupInputWithPhone = {
      signupToken: 'signup-token',
      name: '새 회원',
      termsAgreed: true as const,
      privacyAgreed: true as const,
      marketingAgreed: false,
      phone: '01012345678',
      identityVerificationId: 'verification-123',
    };
    await auth.socialSignup?.(signupInputWithPhone, { remember: true });

    const [, init] = fetcher.mock.calls[0]!;
    expect(JSON.parse(String(init?.body))).toMatchObject({
      phone: '01012345678',
      identityVerificationId: 'verification-123',
    });
  });

  it('rejects /me when joinedAt or marketingAgreed is absent', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/login')) return envelope({ accessToken: 'access', expiresIn: 900 });
      if (url.endsWith('/me')) {
        const response: Record<string, unknown> = member('missing-fields');
        delete response.joinedAt;
        delete response.marketingAgreed;
        return envelope(response);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    await expect(
      createRealMemberAuth(config).login({ email: 'x@example.test', password: 'secret' }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  describe('business profile on /me', () => {
    const validBusiness = {
      status: 'APPROVED',
      businessRegistrationNumber: '123-45-67890',
      companyName: '이음건설',
      representative: '홍길동',
      requestedAt: '2026-11-01T09:00:00+09:00',
      reviewedAt: '2026-11-02T09:00:00+09:00',
      rejectReason: null,
    };

    async function loginWithBusiness(business: unknown, isOmitted = false) {
      setBrowserStorage();
      const fetcher = vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        if (url.endsWith('/auth/login')) return envelope({ accessToken: 'access', expiresIn: 900 });
        if (url.endsWith('/me')) {
          const response: Record<string, unknown> = member('business-member');
          if (!isOmitted) response.business = business;
          return envelope(response);
        }
        throw new Error(`Unexpected request: ${url}`);
      });
      vi.stubGlobal('fetch', fetcher);
      return createRealMemberAuth(config).login({ email: 'x@example.test', password: 'secret' });
    }

    it('reads a valid business profile', async () => {
      await expect(loginWithBusiness(validBusiness)).resolves.toMatchObject({
        id: 'business-member',
        business: { status: 'APPROVED', companyName: '이음건설', rejectReason: null },
      });
    });

    it.each([
      ['null', null, false],
      ['omitted', undefined, true],
      ['unknown status', { ...validBusiness, status: 'SUSPENDED' }, false],
      ['wrong field type', { ...validBusiness, companyName: 7 }, false],
      ['invalid requestedAt', { ...validBusiness, requestedAt: 'not-a-date' }, false],
      ['not an object', 'APPROVED', false],
    ])('keeps login working with business null for %s', async (_name, business, isOmitted) => {
      await expect(loginWithBusiness(business, isOmitted)).resolves.toMatchObject({
        id: 'business-member',
        business: null,
      });
    });
  });

  it('sends the requested marketing consent with the access token and validates changedAt', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/login'))
        return envelope({ accessToken: 'consent-access', expiresIn: 900 });
      if (url.endsWith('/me')) return envelope(member('consent-member'));
      if (url.endsWith('/marketing-consent'))
        return envelope({ agreed: false, changedAt: '2026-11-30T09:00:00+09:00' });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'member@example.test', password: 'secret' });
    await expect(auth.updateMarketingConsent?.(false)).resolves.toEqual({
      agreed: false,
      changedAt: '2026-11-30T09:00:00+09:00',
    });
    const [input, init] = fetcher.mock.calls.at(-1)!;
    expect(String(input)).toContain('/api/v1/me/marketing-consent');
    expect(JSON.parse(String(init?.body))).toEqual({ agreed: false });
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer consent-access');
    expect(init?.credentials).toBe('omit');
  });

  it('인증 요청에만 cookie credentials를 쓰고 보호 요청에만 Bearer를 보냅니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/login')) return envelope({ accessToken: 'access', expiresIn: 900 });
      if (url.endsWith('/me')) return envelope(member('member'));
      if (url.endsWith('/auth/logout')) return new Response(null, { status: 204 });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'm@example.test', password: 'secret' }, { remember: true });
    await auth.logout();
    const requests = fetcher.mock.calls.map(([input, init]) => ({ url: String(input), init }));
    const login = requests.find(({ url }) => url.endsWith('/auth/login'))!.init;
    const me = requests.find(({ url }) => url.endsWith('/me'))!.init;
    const logout = requests.find(({ url }) => url.endsWith('/auth/logout'))!.init;
    expect(login?.method).toBe('POST');
    expect(login?.credentials).toBe('include');
    expect(new Headers(login?.headers).has('authorization')).toBe(false);
    expect(JSON.parse(String(login?.body))).toEqual({
      email: 'm@example.test',
      password: 'secret',
    });
    expect(me?.credentials).toBe('omit');
    expect(new Headers(me?.headers).get('authorization')).toBe('Bearer access');
    expect(logout?.method).toBe('POST');
    expect(logout?.credentials).toBe('include');
    // 서버는 Authorization의 Access 토큰도 바로 폐기하므로 로그아웃 시점의 토큰을 보냅니다.
    expect(new Headers(logout?.headers).get('authorization')).toBe('Bearer access');
  });

  it.each([
    ['null login', 'login', null],
    ['malformed login', 'login', { accessToken: '', expiresIn: 900 }],
    ['null member', 'me', null],
    ['wrong role', 'me', { ...member('member'), role: 'ADMIN' }],
    ['unknown role', 'me', { ...member('member'), role: 'GUEST' }],
    ['missing role', 'me', (({ role: _role, ...withoutRole }) => withoutRole)(member('member'))],
  ])('rejects %s response', async (_name, operation, data) => {
    const sessionStorage = setBrowserStorage();
    if (operation === 'me') {
      sessionStorage.setItem('eum.member-auth.refresh-preference.v1', 'session');
    }
    const paths: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async (input) => {
        const url = String(input);
        paths.push(url);
        if (url.endsWith('/auth/refresh'))
          return envelope({ accessToken: 'refresh-token', expiresIn: 900 });
        if (url.endsWith('/auth/login') || url.endsWith('/me')) return envelope(data);
        throw new Error(`Unexpected request: ${url}`);
      }),
    );
    const auth = createRealMemberAuth(config);
    const request =
      operation === 'login'
        ? auth.login({ email: 'm@example.test', password: 'secret' })
        : auth.getCurrentUser();
    await expect(request).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    if (operation === 'me') {
      expect(paths.map((url) => new URL(url).pathname)).toEqual([
        '/api/v1/auth/refresh',
        '/api/v1/me',
      ]);
    }
  });

  it.each([
    ['buyer role', 'USER'],
    ['nullable role', null],
  ])('%s is accepted without exposing role', async (_label, role) => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login')) {
        return envelope({ accessToken: 'access-token', expiresIn: 900 });
      }
      if (url.endsWith('/api/v1/me')) return envelope({ ...member('buyer'), role });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);

    const session = await createRealMemberAuth(config).login({
      email: 'buyer@example.test',
      password: 'secret',
    });

    expect(session).toEqual({
      id: 'buyer',
      email: 'buyer@example.test',
      name: 'buyer',
      phone: null,
      joinedAt: '2026-11-28T00:00:00+09:00',
      marketingAgreed: false,
      business: null,
    });
    expect(session).not.toHaveProperty('role');
  });

  it('acceptAccessToken clears local and server sessions when member lookup fails', async () => {
    const sessionStorage = setBrowserStorage();
    const localStorage = (window as unknown as { localStorage: Storage }).localStorage;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/me')) return envelope(null);
      if (url.endsWith('/api/v1/auth/logout')) return serverError(500, 'INTERNAL_ERROR');
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);

    await expect(
      auth.acceptAccessToken?.('unified-access-token', { remember: true }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    expect(auth.getAccessTokenSnapshot?.()).toBeNull();
    expect(localStorage.getItem('eum.member-auth.refresh-preference.v1')).toBeNull();
    expect(sessionStorage.getItem('eum.member-auth.refresh-preference.v1')).toBeNull();
    const logoutCall = fetcher.mock.calls.find(([input]) =>
      String(input).endsWith('/api/v1/auth/logout'),
    );
    expect(logoutCall?.[1]?.credentials).toBe('include');
    expect(new Headers(logoutCall?.[1]?.headers).get('authorization')).toBe(
      'Bearer unified-access-token',
    );

    fetcher.mockClear();
    await expect(auth.getCurrentUser()).resolves.toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('acceptAccessToken cleanup does not clear a newer session while logout is pending', async () => {
    const sessionStorage = setBrowserStorage();
    const localStorage = (window as unknown as { localStorage: Storage }).localStorage;
    const logoutResponse = deferred<Response>();
    let memberLookupCount = 0;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/me')) {
        memberLookupCount += 1;
        return memberLookupCount === 1 ? envelope(null) : envelope(member('new-member'));
      }
      if (url.endsWith('/api/v1/auth/logout')) return logoutResponse.promise;
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);

    const failedLogin = auth.acceptAccessToken?.('old-unified-token', { remember: false });
    await vi.waitFor(() =>
      expect(
        fetcher.mock.calls.some(([input]) => String(input).endsWith('/api/v1/auth/logout')),
      ).toBe(true),
    );

    await expect(
      auth.acceptAccessToken?.('new-unified-token', { remember: true }),
    ).resolves.toMatchObject({ id: 'new-member' });
    logoutResponse.resolve(serverError(500, 'INTERNAL_ERROR'));

    await expect(failedLogin).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    expect(auth.getAccessTokenSnapshot?.()).toBe('new-unified-token');
    expect(localStorage.getItem('eum.member-auth.refresh-preference.v1')).toBe('remember');
    expect(sessionStorage.getItem('eum.member-auth.refresh-preference.v1')).toBeNull();
    await expect(auth.getCurrentUser()).resolves.toMatchObject({ id: 'new-member' });
  });

  it('refresh 401 clears preference and logout failure clears session state', async () => {
    const storage = setBrowserStorage();
    storage.setItem('eum.member-auth.refresh-preference.v1', 'session');
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(
        async () =>
          new Response(JSON.stringify({ success: false, code: 'UNAUTHORIZED' }), { status: 401 }),
      ),
    );
    await expect(createRealMemberAuth(config).getCurrentUser()).resolves.toBeNull();
    expect(storage.getItem('eum.member-auth.refresh-preference.v1')).toBeNull();
    const localStorage = (window as unknown as { localStorage: Storage }).localStorage;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/login')) return envelope({ accessToken: 'access', expiresIn: 900 });
      if (url.endsWith('/me')) return envelope(member('member'));
      throw new TypeError('network failure');
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'm@example.test', password: 'secret' }, { remember: true });
    await expect(auth.logout()).rejects.toBeInstanceOf(ApiError);
    await expect(auth.getCurrentUser()).resolves.toBeNull();
    expect(localStorage.getItem('eum.member-auth.refresh-preference.v1')).toBeNull();
    expect(storage.getItem('eum.member-auth.refresh-preference.v1')).toBeNull();
  });

  it('remember on enables persistent refresh while remember off stays in the session', async () => {
    const sessionStorage = setBrowserStorage();
    const localStorage = (window as unknown as { localStorage: Storage }).localStorage;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/login')) return envelope({ accessToken: 'access', expiresIn: 900 });
      if (url.endsWith('/me')) return envelope(member('member'));
      if (url.endsWith('/auth/refresh'))
        return envelope({ accessToken: 'refreshed', expiresIn: 900 });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    await createRealMemberAuth(config).login(
      { email: 'm@example.test', password: 'secret' },
      { remember: true },
    );
    expect(localStorage.getItem('eum.member-auth.refresh-preference.v1')).toBe('remember');
    const revisitFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh'))
        return envelope({ accessToken: 'revisited', expiresIn: 900 });
      if (url.endsWith('/me')) return envelope(member('revisited'));
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', revisitFetcher);
    await expect(createRealMemberAuth(config).getCurrentUser()).resolves.toMatchObject({
      id: 'revisited',
    });
    expect(
      revisitFetcher.mock.calls.filter(([input]) => String(input).endsWith('/auth/refresh')),
    ).toHaveLength(1);

    const sessionFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/login'))
        return envelope({ accessToken: 'session-token', expiresIn: 900 });
      if (url.endsWith('/me')) return envelope(member('session-member'));
      if (url.endsWith('/auth/refresh'))
        return envelope({ accessToken: 'session-refresh', expiresIn: 900 });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', sessionFetcher);
    await createRealMemberAuth(config).login(
      { email: 's@example.test', password: 'secret' },
      { remember: false },
    );
    expect(localStorage.getItem('eum.member-auth.refresh-preference.v1')).toBeNull();
    expect(sessionStorage.getItem('eum.member-auth.refresh-preference.v1')).toBe('session');
    sessionStorage.removeItem('eum.member-auth.refresh-preference.v1');
    const freshClientFetcher = vi.fn<typeof fetch>(async () => {
      throw new Error('refresh must be gated by the cleared session preference');
    });
    vi.stubGlobal('fetch', freshClientFetcher);
    await expect(createRealMemberAuth(config).getCurrentUser()).resolves.toBeNull();
    expect(freshClientFetcher).not.toHaveBeenCalled();
  });

  it('Web Locks serializes cookie mutations across clients', async () => {
    setBrowserStorage();
    (window as unknown as { sessionStorage: Storage }).sessionStorage.setItem(
      'eum.member-auth.refresh-preference.v1',
      'session',
    );
    let tail: Promise<void> = Promise.resolve();
    const order: string[] = [];
    const lockNames: string[] = [];
    vi.stubGlobal('navigator', {
      locks: {
        request: async (_name: string, _options: unknown, callback: () => Promise<unknown>) => {
          lockNames.push(_name);
          const previous = tail;
          let release!: () => void;
          tail = new Promise<void>((resolve) => {
            release = resolve;
          });
          await previous;
          try {
            return await callback();
          } finally {
            release();
          }
        },
      },
    });
    let refreshCount = 0;
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/me')) return envelope(member('member'));
      if (url.endsWith('/auth/refresh')) {
        refreshCount += 1;
        order.push(`refresh-${refreshCount}:start`);
        await Promise.resolve();
        order.push(`refresh-${refreshCount}:end`);
        return envelope({ accessToken: `access-${refreshCount}`, expiresIn: 900 });
      }
      throw new Error(`Unexpected request: ${url} ${String(init?.method)}`);
    });
    vi.stubGlobal('fetch', fetcher);
    await Promise.all([
      createRealMemberAuth(config).getCurrentUser(),
      createRealMemberAuth(config).getCurrentUser(),
    ]);
    expect(order).toEqual(['refresh-1:start', 'refresh-1:end', 'refresh-2:start', 'refresh-2:end']);
    expect(lockNames).toEqual([
      'eum.member-auth.cookie-mutation',
      'eum.member-auth.cookie-mutation',
    ]);
    const refreshCalls = fetcher.mock.calls.filter(([input]) =>
      String(input).endsWith('/auth/refresh'),
    );
    expect(refreshCalls).toHaveLength(2);
    for (const [, init] of refreshCalls) expect(init?.credentials).toBe('include');
    const meCalls = fetcher.mock.calls.filter(([input]) => String(input).endsWith('/api/v1/me'));
    expect(meCalls).toHaveLength(2);
    for (const [, init] of meCalls) {
      expect(init?.credentials).toBe('omit');
      expect(new Headers(init?.headers).get('authorization')).toMatch(/^Bearer access-[12]$/);
    }
  });

  it('Web Locks 미지원 fallback은 한 클라이언트 안에서 mutation을 직렬화합니다', async () => {
    setBrowserStorage();
    vi.stubGlobal('navigator', {});
    const firstLogoutResponse = deferred<Response>();
    const order: string[] = [];
    let logoutCount = 0;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/logout')) {
        logoutCount += 1;
        order.push(`logout-${logoutCount}:start`);
        if (logoutCount === 1) await firstLogoutResponse.promise;
        order.push(`logout-${logoutCount}:end`);
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    const firstLogout = auth.logout();
    const secondLogout = auth.logout();
    await Promise.resolve();
    expect(order).toEqual(['logout-1:start']);
    firstLogoutResponse.resolve(new Response(null, { status: 204 }));
    await Promise.all([firstLogout, secondLogout]);
    expect(order).toEqual(['logout-1:start', 'logout-1:end', 'logout-2:start', 'logout-2:end']);
    // navigator.locks가 없으면 다른 탭의 queue와는 공유되지 않습니다.
  });

  it('refresh 후 /me의 401은 한 번만 재시도합니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/login')) return envelope({ accessToken: 'old', expiresIn: 900 });
      if (url.endsWith('/auth/refresh')) return envelope({ accessToken: 'new', expiresIn: 900 });
      if (url.endsWith('/me'))
        return new Response(JSON.stringify({ success: false, code: 'UNAUTHORIZED' }), {
          status: 401,
        });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    await expect(
      createRealMemberAuth(config).login({ email: 'm@example.test', password: 'secret' }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(
      fetcher.mock.calls.filter(([input]) => String(input).endsWith('/api/v1/me')),
    ).toHaveLength(2);
    expect(
      fetcher.mock.calls.filter(([input]) => String(input).endsWith('/api/v1/auth/refresh')),
    ).toHaveLength(1);
  });
  it('같은 세션의 동시 refresh 요청을 하나로 합칩니다', async () => {
    const sessionStorage = setBrowserStorage();
    sessionStorage.setItem('eum.member-auth.refresh-preference.v1', 'session');
    const refreshResponse = deferred<Response>();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/refresh')) return refreshResponse.promise;
      if (url.endsWith('/api/v1/me')) return envelope(member('member-1'));
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);

    const first = auth.getCurrentUser();
    const second = auth.getCurrentUser();
    await vi.waitFor(() => {
      expect(
        fetcher.mock.calls.filter(([input]) => String(input).endsWith('/api/v1/auth/refresh')),
      ).toHaveLength(1);
    });
    refreshResponse.resolve(envelope({ accessToken: 'fresh-token', expiresIn: 900 }));

    await expect(Promise.all([first, second])).resolves.toEqual([
      {
        id: 'member-1',
        email: 'member-1@example.test',
        name: 'member-1',
        phone: null,
        joinedAt: '2026-11-28T00:00:00+09:00',
        marketingAgreed: false,
        business: null,
      },
      {
        id: 'member-1',
        email: 'member-1@example.test',
        name: 'member-1',
        phone: null,
        joinedAt: '2026-11-28T00:00:00+09:00',
        marketingAgreed: false,
        business: null,
      },
    ]);
  });

  it('동일 만료 토큰의 동시 /me 401 요청은 refresh를 공유하고 모두 재시도합니다', async () => {
    setBrowserStorage();
    const refreshResponse = deferred<Response>();
    let memberRequestCount = 0;
    let refreshRequestCount = 0;
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login')) {
        return envelope({ accessToken: 'expired-token', expiresIn: 900 });
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshRequestCount += 1;
        return refreshResponse.promise;
      }
      if (url.endsWith('/api/v1/me')) {
        memberRequestCount += 1;
        const authorization = new Headers(init?.headers).get('authorization');
        if (authorization === 'Bearer expired-token' && memberRequestCount > 1) {
          return new Response(JSON.stringify({ success: false, code: 'TOKEN_EXPIRED' }), {
            status: 401,
          });
        }
        return envelope(member('current-member'));
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'member@example.test', password: 'secret' });

    const lookups = [auth.getCurrentUser(), auth.getCurrentUser()];
    await vi.waitFor(() => expect(refreshRequestCount).toBe(1));
    refreshResponse.resolve(envelope({ accessToken: 'fresh-token', expiresIn: 900 }));

    await expect(Promise.all(lookups)).resolves.toEqual([
      {
        id: 'current-member',
        email: 'current-member@example.test',
        name: 'current-member',
        phone: null,
        joinedAt: '2026-11-28T00:00:00+09:00',
        marketingAgreed: false,
        business: null,
      },
      {
        id: 'current-member',
        email: 'current-member@example.test',
        name: 'current-member',
        phone: null,
        joinedAt: '2026-11-28T00:00:00+09:00',
        marketingAgreed: false,
        business: null,
      },
    ]);
    expect(refreshRequestCount).toBe(1);
  });

  it('보호 API helper가 동시 TOKEN_EXPIRED 요청의 refresh를 공유하고 한 번만 재시도합니다', async () => {
    setBrowserStorage();
    const refreshResponse = deferred<Response>();
    let refreshRequestCount = 0;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/login'))
        return envelope({ accessToken: 'stale-token', expiresIn: 900 });
      if (url.endsWith('/me')) return envelope(member('member'));
      if (url.endsWith('/auth/refresh')) {
        refreshRequestCount += 1;
        return refreshResponse.promise;
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'member@example.test', password: 'secret' }, { remember: true });
    const attempts: string[] = [];
    const protectedCall = () =>
      auth.withAuthorization!(async (authorization) => {
        attempts.push(authorization);
        if (authorization === 'Bearer stale-token') {
          throw new ApiError('HTTP', '만료', { status: 401, serverCode: 'TOKEN_EXPIRED' });
        }
        return authorization;
      });
    const results = Promise.all([protectedCall(), protectedCall()]);
    await vi.waitFor(() => expect(refreshRequestCount).toBe(1));
    refreshResponse.resolve(envelope({ accessToken: 'fresh-token', expiresIn: 900 }));
    await expect(results).resolves.toEqual(['Bearer fresh-token', 'Bearer fresh-token']);
    expect(attempts.filter((header) => header === 'Bearer stale-token')).toHaveLength(2);
    expect(attempts.filter((header) => header === 'Bearer fresh-token')).toHaveLength(2);
    expect(refreshRequestCount).toBe(1);
  });

  it('보호 API helper의 refresh가 거부되면 재시도하지 않고 refresh 선호도를 지웁니다', async () => {
    const storage = setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/login'))
        return envelope({ accessToken: 'expired-token', expiresIn: 900 });
      if (url.endsWith('/me')) return envelope(member('member'));
      if (url.endsWith('/auth/refresh'))
        return new Response(JSON.stringify({ success: false, code: 'UNAUTHORIZED' }), {
          status: 401,
        });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'member@example.test', password: 'secret' }, { remember: true });
    const protectedRequest = vi.fn(async () => {
      throw new ApiError('HTTP', '만료', { status: 401, serverCode: 'TOKEN_EXPIRED' });
    });

    await expect(auth.withAuthorization!(protectedRequest)).rejects.toMatchObject({
      serverCode: 'TOKEN_EXPIRED',
    });
    expect(protectedRequest).toHaveBeenCalledTimes(1);
    expect(storage.getItem('eum.member-auth.refresh-preference.v1')).toBeNull();
  });

  it('보호 API helper는 TOKEN_EXPIRED가 아닌 401을 refresh하지 않습니다', async () => {
    setBrowserStorage();
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/login'))
        return envelope({ accessToken: 'access-token', expiresIn: 900 });
      if (url.endsWith('/me')) return envelope(member('member'));
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'member@example.test', password: 'secret' }, { remember: true });
    const protectedRequest = vi.fn(async () => {
      throw new ApiError('HTTP', '권한 없음', { status: 401, serverCode: 'UNAUTHORIZED' });
    });

    await expect(auth.withAuthorization!(protectedRequest)).rejects.toMatchObject({
      serverCode: 'UNAUTHORIZED',
    });
    expect(protectedRequest).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls.some(([input]) => String(input).endsWith('/auth/refresh'))).toBe(
      false,
    );
  });

  it('동시 /me 401에서 한 caller의 AbortSignal은 공유 refresh 대기만 취소합니다', async () => {
    setBrowserStorage();
    const refreshResponse = deferred<Response>();
    const firstController = new AbortController();
    const secondController = new AbortController();
    let memberRequestCount = 0;
    let staleMemberRequestCount = 0;
    let refreshRequestCount = 0;
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login')) {
        return envelope({ accessToken: 'expired-token', expiresIn: 900 });
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshRequestCount += 1;
        return refreshResponse.promise;
      }
      if (url.endsWith('/api/v1/me')) {
        memberRequestCount += 1;
        const authorization = new Headers(init?.headers).get('authorization');
        if (authorization === 'Bearer expired-token' && memberRequestCount > 1) {
          staleMemberRequestCount += 1;
          return new Response(JSON.stringify({ success: false, code: 'TOKEN_EXPIRED' }), {
            status: 401,
          });
        }
        if (authorization === 'Bearer expired-token') return envelope(member('current-member'));
        expect(authorization).toBe('Bearer fresh-token');
        return envelope(member('current-member'));
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'member@example.test', password: 'secret' });

    const firstLookup = auth.getCurrentUser({ signal: firstController.signal });
    const secondLookup = auth.getCurrentUser({ signal: secondController.signal });
    await vi.waitFor(() => {
      expect(staleMemberRequestCount).toBe(2);
      expect(refreshRequestCount).toBe(1);
    });

    const refreshCall = fetcher.mock.calls.find(([input]) =>
      String(input).endsWith('/api/v1/auth/refresh'),
    );
    expect(refreshCall?.[1]?.credentials).toBe('include');
    expect(refreshCall?.[1]?.signal).toBeUndefined();

    secondController.abort();
    await expect(secondLookup).rejects.toMatchObject({ name: 'AbortError' });
    refreshResponse.resolve(envelope({ accessToken: 'fresh-token', expiresIn: 900 }));

    await expect(firstLookup).resolves.toEqual({
      id: 'current-member',
      email: 'current-member@example.test',
      name: 'current-member',
      phone: null,
      joinedAt: '2026-11-28T00:00:00+09:00',
      marketingAgreed: false,
      business: null,
    });
    expect(refreshRequestCount).toBe(1);
    const memberCalls = fetcher.mock.calls.filter(([input]) =>
      String(input).endsWith('/api/v1/me'),
    );
    expect(memberCalls).toHaveLength(4);
    expect(memberCalls.map(([, init]) => new Headers(init?.headers).get('authorization'))).toEqual([
      'Bearer expired-token',
      'Bearer expired-token',
      'Bearer expired-token',
      'Bearer fresh-token',
    ]);
    expect(memberCalls[3]?.[1]?.credentials).toBe('omit');
  });

  it('logout 응답을 기다린 뒤 호출된 login을 실행하고 새 세션을 유지합니다', async () => {
    setBrowserStorage();
    const logoutResponse = deferred<Response>();
    const requestOrder: string[] = [];
    let loginRequestCount = 0;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login')) {
        loginRequestCount += 1;
        requestOrder.push('login');
        return envelope({
          accessToken: loginRequestCount === 1 ? 'old-token' : 'new-token',
          expiresIn: 900,
        });
      }
      if (url.endsWith('/api/v1/me')) {
        return envelope(member(loginRequestCount === 1 ? 'old-member' : 'new-member'));
      }
      if (url.endsWith('/api/v1/auth/logout')) {
        requestOrder.push('logout');
        return logoutResponse.promise;
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);
    await auth.login({ email: 'old@example.test', password: 'secret' });

    const logout = auth.logout();
    await vi.waitFor(() => expect(requestOrder).toContain('logout'));
    const login = auth.login({ email: 'new@example.test', password: 'secret' });
    await Promise.resolve();
    expect(loginRequestCount).toBe(1);

    logoutResponse.resolve(new Response(null, { status: 204 }));
    await Promise.all([logout, login]);

    expect(requestOrder).toEqual(['login', 'logout', 'login']);
    await expect(auth.getCurrentUser()).resolves.toMatchObject({ id: 'new-member' });
  });

  it.each([
    ['success', envelope(member('stale-member'))],
    [
      '401',
      new Response(JSON.stringify({ success: false, code: 'UNAUTHORIZED' }), { status: 401 }),
    ],
  ])(
    '오래된 /me %s 응답은 새 로그인 세션에 영향을 주지 않습니다',
    async (_label, staleResponse) => {
      setBrowserStorage();
      const staleMe = deferred<Response>();
      let oldMeCallCount = 0;
      const fetcher = vi.fn<typeof fetch>(async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/login')) {
          const body = JSON.parse(String(init?.body)) as { email: string };
          const isOldLogin = body.email === 'old@example.test';
          return envelope({ accessToken: isOldLogin ? 'old-token' : 'new-token', expiresIn: 900 });
        }
        if (url.endsWith('/api/v1/me')) {
          const authorization = new Headers(init?.headers).get('authorization');
          if (authorization === 'Bearer old-token') {
            oldMeCallCount += 1;
            if (oldMeCallCount > 1) return staleMe.promise;
            return envelope(member('old-member'));
          }
          return envelope(member('new-member'));
        }
        throw new Error(`Unexpected request: ${url}`);
      });
      vi.stubGlobal('fetch', fetcher);
      const auth = createRealMemberAuth(config);
      await auth.login({ email: 'old@example.test', password: 'secret' });

      const oldLookup = auth.getCurrentUser();
      await vi.waitFor(() => expect(oldMeCallCount).toBe(2));
      await auth.login({ email: 'new@example.test', password: 'secret' });
      staleMe.resolve(staleResponse);

      await expect(oldLookup).resolves.toBeNull();
      await expect(auth.getCurrentUser()).resolves.toMatchObject({ id: 'new-member' });
      expect(
        fetcher.mock.calls.filter(([input]) => String(input).endsWith('/api/v1/auth/refresh')),
      ).toHaveLength(0);
    },
  );

  it('한 caller의 AbortSignal은 공유 refresh를 취소하지 않습니다', async () => {
    const sessionStorage = setBrowserStorage();
    sessionStorage.setItem('eum.member-auth.refresh-preference.v1', 'session');
    const refreshResponse = deferred<Response>();
    const firstController = new AbortController();
    const secondController = new AbortController();
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/refresh')) return refreshResponse.promise;
      if (url.endsWith('/api/v1/me')) return envelope(member('shared-refresh-member'));
      throw new Error(`Unexpected request: ${url} ${String(init?.method)}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealMemberAuth(config);

    const firstLookup = auth.getCurrentUser({ signal: firstController.signal });
    const secondLookup = auth.getCurrentUser({ signal: secondController.signal });
    await vi.waitFor(() => {
      expect(
        fetcher.mock.calls.filter(([input]) => String(input).endsWith('/api/v1/auth/refresh')),
      ).toHaveLength(1);
    });

    const refreshCall = fetcher.mock.calls.find(([input]) =>
      String(input).endsWith('/api/v1/auth/refresh'),
    );
    expect(refreshCall?.[1]?.credentials).toBe('include');
    expect(refreshCall?.[1]?.signal).toBeUndefined();

    firstController.abort();
    await expect(firstLookup).rejects.toMatchObject({ name: 'AbortError' });
    refreshResponse.resolve(envelope({ accessToken: 'shared-access', expiresIn: 900 }));

    await expect(secondLookup).resolves.toEqual({
      id: 'shared-refresh-member',
      email: 'shared-refresh-member@example.test',
      name: 'shared-refresh-member',
      phone: null,
      joinedAt: '2026-11-28T00:00:00+09:00',
      marketingAgreed: false,
      business: null,
    });
    const memberCalls = fetcher.mock.calls.filter(([input]) =>
      String(input).endsWith('/api/v1/me'),
    );
    expect(memberCalls).toHaveLength(1);
    expect(memberCalls[0]?.[1]?.credentials).toBe('omit');
    expect(new Headers(memberCalls[0]?.[1]?.headers).get('authorization')).toBe(
      'Bearer shared-access',
    );
  });

  it('remember 해제 중 localStorage 삭제가 실패하면 새 클라이언트에서 refresh를 차단합니다', async () => {
    const sessionStorage = setBrowserStorage();
    const localStorage = (window as unknown as { localStorage: Storage }).localStorage;
    localStorage.setItem('eum.member-auth.refresh-preference.v1', 'remember');
    vi.spyOn(localStorage, 'removeItem').mockImplementation(() => {
      throw new DOMException('Storage access denied', 'SecurityError');
    });
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login'))
        return envelope({ accessToken: 'login-access', expiresIn: 900 });
      if (url.endsWith('/api/v1/me')) return envelope(member('session-member'));
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetcher);

    await createRealMemberAuth(config).login(
      { email: 'member@example.test', password: 'secret' },
      { remember: false },
    );

    expect(localStorage.getItem('eum.member-auth.refresh-preference.v1')).toBe('session');
    expect(sessionStorage.getItem('eum.member-auth.refresh-preference.v1')).toBe('session');
    sessionStorage.removeItem('eum.member-auth.refresh-preference.v1');
    fetcher.mockClear();

    await expect(createRealMemberAuth(config).getCurrentUser()).resolves.toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
