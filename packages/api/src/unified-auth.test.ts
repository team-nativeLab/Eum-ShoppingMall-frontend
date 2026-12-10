import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRealUnifiedAuth } from './unified-auth';
import type { ApiConfig } from './config';
import { ApiError } from './errors';

const config: ApiConfig = {
  baseUrl: 'https://api.example.test',
  isProduction: false,
};
const envelope = (data: unknown) =>
  new Response(JSON.stringify({ success: true, code: 'SUCCESS', message: 'OK', data }));

afterEach(() => vi.unstubAllGlobals());

describe('real unified login', () => {
  it('routes USER token through the existing isolated member auth instance', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      envelope({
        role: 'USER',
        accessToken: 'member-access',
        expiresIn: 600,
        mfaRequired: false,
        mfaSetupRequired: false,
        mfaToken: null,
        mfaTokenExpiresIn: null,
      }),
    );
    vi.stubGlobal('fetch', fetcher);
    const acceptAccessToken = vi.fn(async () => ({
      id: 'member-1',
      email: 'user@example.test',
      name: 'User',
      phone: null,
      joinedAt: '2026-01-01T00:00:00Z',
      marketingAgreed: false,
    }));
    const auth = createRealUnifiedAuth(config, { acceptAccessToken } as never);
    await expect(
      auth.login({ email: 'user@example.test', password: 'password' }, { remember: true }),
    ).resolves.toMatchObject({ role: 'member', user: { id: 'member-1' } });
    expect(acceptAccessToken).toHaveBeenCalledWith('member-access', { remember: true });
    expect(fetcher.mock.calls[0]?.[1]?.credentials).toBe('include');
  });

  it('returns MFA token only in memory for admin setup flow', async () => {
    const fetcher = vi.fn<typeof fetch>(async (_input, init) => {
      const requestBody = JSON.parse(String(init?.body)) as { mfaToken?: string };
      if (String(_input).endsWith('/api/v1/auth/login'))
        return envelope({
          role: 'ADMIN',
          accessToken: null,
          expiresIn: null,
          mfaRequired: true,
          mfaSetupRequired: true,
          mfaToken: 'one-time-mfa',
          mfaTokenExpiresIn: 300,
        });
      if (String(_input).endsWith('/api/v1/admin/auth/mfa/setup')) {
        expect(requestBody.mfaToken).toBe('one-time-mfa');
        return envelope({
          secret: 'manual-secret',
          otpauthUri: 'otpauth://totp/admin?secret=manual-secret',
        });
      }
      throw new Error(`Unexpected request: ${String(_input)}`);
    });
    vi.stubGlobal('fetch', fetcher);
    const auth = createRealUnifiedAuth(config);
    const login = await auth.login({ email: 'admin@example.test', password: 'password' });
    expect(login).toEqual({ role: 'admin-mfa', mfaToken: 'one-time-mfa', setupRequired: true });
    await expect(auth.setupMfa?.('one-time-mfa')).resolves.toEqual({
      secret: 'manual-secret',
      otpauthUri: 'otpauth://totp/admin?secret=manual-secret',
    });
    expect(fetcher.mock.calls.every(([, init]) => init?.credentials === 'include')).toBe(true);
  });
});

describe('real unified logout', () => {
  it('calls both member and admin logout', async () => {
    const memberLogout = vi.fn(async () => undefined);
    const adminLogout = vi.fn(async () => undefined);
    const auth = createRealUnifiedAuth(config, { logout: memberLogout } as never, {
      logout: adminLogout,
    });
    await expect(auth.logout()).resolves.toBeUndefined();
    expect(memberLogout).toHaveBeenCalledOnce();
    expect(adminLogout).toHaveBeenCalledOnce();
  });

  it('still calls admin logout when member logout fails and rethrows the member failure', async () => {
    const memberFailure = new ApiError('HTTP', '회원 로그아웃 실패', { status: 500 });
    const memberLogout = vi.fn(async () => {
      throw memberFailure;
    });
    const adminLogout = vi.fn(async () => undefined);
    const auth = createRealUnifiedAuth(config, { logout: memberLogout } as never, {
      logout: adminLogout,
    });
    await expect(auth.logout()).rejects.toBe(memberFailure);
    expect(adminLogout).toHaveBeenCalledOnce();
  });

  it('still calls member logout when admin logout fails and rethrows the admin failure', async () => {
    const adminFailure = new ApiError('HTTP', '관리자 로그아웃 실패', { status: 500 });
    const memberLogout = vi.fn(async () => undefined);
    const adminLogout = vi.fn(async () => {
      throw adminFailure;
    });
    const auth = createRealUnifiedAuth(config, { logout: memberLogout } as never, {
      logout: adminLogout,
    });
    await expect(auth.logout()).rejects.toBe(adminFailure);
    expect(memberLogout).toHaveBeenCalledOnce();
  });

  it('treats admin 401 as already signed out', async () => {
    const memberLogout = vi.fn(async () => undefined);
    const adminLogout = vi.fn(async () => {
      throw new ApiError('HTTP', '인증 만료', { status: 401 });
    });
    const auth = createRealUnifiedAuth(config, { logout: memberLogout } as never, {
      logout: adminLogout,
    });
    await expect(auth.logout()).resolves.toBeUndefined();
    expect(memberLogout).toHaveBeenCalledOnce();
  });

  it('aggregates failures when both sides fail', async () => {
    const memberLogout = vi.fn(async () => {
      throw new Error('member down');
    });
    const adminLogout = vi.fn(async () => {
      throw new Error('admin down');
    });
    const auth = createRealUnifiedAuth(config, { logout: memberLogout } as never, {
      logout: adminLogout,
    });
    await expect(auth.logout()).rejects.toBeInstanceOf(AggregateError);
    expect(memberLogout).toHaveBeenCalledOnce();
    expect(adminLogout).toHaveBeenCalledOnce();
  });
});
