import type { AdminRole, AdminUser, BuyerSessionMember } from './types';
import type {
  MemberLoginInput,
  KeyValueStore,
  MemberAuthClientWithSignup,
  MemberLoginOptions,
} from './auth';
import type { ApiConfig } from './config';
import { ApiError } from './errors';
import { createApiClient } from './http-client';

export type UnifiedLoginResult =
  | { role: 'member'; user: BuyerSessionMember }
  | { role: 'admin'; user?: AdminUser & { role: AdminRole } }
  | { role: 'admin-mfa'; mfaToken: string; setupRequired: boolean };

export interface UnifiedAuthClient {
  login(input: MemberLoginInput, options?: MemberLoginOptions): Promise<UnifiedLoginResult>;
  setupMfa?(mfaToken: string): Promise<{ secret: string; otpauthUri: string }>;
  verifyMfa?(mfaToken: string, code: string): Promise<void>;
  logout(): Promise<void>;
}

export function createRealUnifiedAuth(
  config: ApiConfig,
  memberAuth?: MemberAuthClientWithSignup,
): UnifiedAuthClient {
  const client = createApiClient(config.baseUrl);
  return {
    login: async (input, options = {}) => {
      const response = await client.request('/api/v1/auth/login', {
        method: 'POST',
        json: input,
        credentials: 'include',
        requireEnvelope: true,
      });
      if (!isRecord(response) || !['USER', 'ADMIN', 'SUPER_ADMIN'].includes(String(response.role)))
        throw new ApiError('INVALID_RESPONSE', '로그인 응답 형식이 올바르지 않습니다.');
      if (response.role === 'USER') {
        if (
          typeof response.accessToken !== 'string' ||
          response.accessToken.trim() === '' ||
          typeof response.expiresIn !== 'number' ||
          response.expiresIn <= 0 ||
          !memberAuth?.acceptAccessToken
        )
          throw new ApiError('INVALID_RESPONSE', '회원 인증 응답 형식이 올바르지 않습니다.');
        return {
          role: 'member',
          user: await memberAuth.acceptAccessToken(response.accessToken, options),
        };
      }
      if (response.mfaRequired === true) {
        if (typeof response.mfaToken !== 'string' || response.mfaToken.trim() === '')
          throw new ApiError('INVALID_RESPONSE', '관리자 MFA 응답 형식이 올바르지 않습니다.');
        return {
          role: 'admin-mfa',
          mfaToken: response.mfaToken,
          setupRequired: response.mfaSetupRequired === true,
        };
      }
      if (
        typeof response.accessToken !== 'string' ||
        response.accessToken.trim() === '' ||
        typeof response.expiresIn !== 'number' ||
        response.expiresIn <= 0
      )
        throw new ApiError('INVALID_RESPONSE', '관리자 인증 응답 형식이 올바르지 않습니다.');
      return { role: 'admin' };
    },
    setupMfa: async (mfaToken) => {
      const response = await client.request('/api/v1/admin/auth/mfa/setup', {
        method: 'POST',
        json: { mfaToken },
        credentials: 'include',
        requireEnvelope: true,
      });
      if (
        !isRecord(response) ||
        typeof response.secret !== 'string' ||
        typeof response.otpauthUri !== 'string'
      )
        throw new ApiError('INVALID_RESPONSE', 'MFA 설정 응답 형식이 올바르지 않습니다.');
      return { secret: response.secret, otpauthUri: response.otpauthUri };
    },
    verifyMfa: async (mfaToken, code) => {
      const response = await client.request('/api/v1/admin/auth/mfa/verify', {
        method: 'POST',
        json: { mfaToken, code },
        credentials: 'include',
        requireEnvelope: true,
      });
      if (
        !isRecord(response) ||
        typeof response.accessToken !== 'string' ||
        response.accessToken.trim() === '' ||
        typeof response.expiresIn !== 'number' ||
        response.expiresIn <= 0
      )
        throw new ApiError('INVALID_RESPONSE', '관리자 인증 응답 형식이 올바르지 않습니다.');
    },
    logout: async () => {
      throw new ApiError('NOT_IMPLEMENTED', '실제 통합 로그아웃 API는 아직 연결되지 않았습니다.');
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** mock 모드에서 이메일에 등록된 역할을 분기합니다. 실제 권한 판단은 서버가 담당합니다. */
export async function createMockUnifiedAuth(
  config: ApiConfig,
  store: KeyValueStore,
): Promise<UnifiedAuthClient> {
  const { ADMIN_SESSION_KEY, MEMBER_SESSION_KEY, createAdminMockAuth, createMemberMockAuth } =
    await import('./mock-auth');
  const { mockAdminUsers } = await import('./mock/members');
  const adminAuth = createAdminMockAuth(config, store);
  const memberAuth = createMemberMockAuth(config, store);
  return {
    async login(input) {
      const matchingAdmin = mockAdminUsers.find(
        (admin) => admin.email?.toLowerCase() === input.email.trim().toLowerCase(),
      );
      if (matchingAdmin) {
        const user = await adminAuth.login({
          loginId: matchingAdmin.loginId,
          password: input.password,
        });
        store.removeItem(MEMBER_SESSION_KEY);
        return { role: 'admin', user };
      }
      const user = await memberAuth.login(input);
      store.removeItem(ADMIN_SESSION_KEY);
      return { role: 'member', user };
    },
    async logout() {
      await Promise.all([adminAuth.logout(), memberAuth.logout()]);
    },
  };
}
