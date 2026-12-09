import type { AdminRole, AdminUser, BuyerSessionMember } from './types';
import type {
  AdminAuthClient,
  MemberLoginInput,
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

/**
 * 회원·관리자 세션을 한 번에 로그아웃합니다. 주입하지 않은 쪽은 NOT_IMPLEMENTED 실패로 모입니다.
 * 주입 방식은 memberAuth와 같습니다. 관리자 인스턴스는 호출한 쪽이 쓰는 것과 같은 인스턴스를 넘겨야 메모리 토큰이 비워집니다.
 */
export function createRealUnifiedAuth(
  config: ApiConfig,
  memberAuth?: MemberAuthClientWithSignup,
  adminAuth?: Pick<AdminAuthClient, 'logout'>,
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
      // 한쪽이 실패해도 다른 쪽 정리를 건너뛰지 않도록 두 시도를 모두 끝낸 뒤 실패만 모아 다시 던집니다.
      const failures: unknown[] = [];
      try {
        if (!memberAuth) {
          throw new ApiError('NOT_IMPLEMENTED', '회원 로그아웃 클라이언트가 연결되지 않았습니다.');
        }
        await memberAuth.logout();
      } catch (memberFailure: unknown) {
        failures.push(memberFailure);
      }
      try {
        if (!adminAuth) {
          throw new ApiError(
            'NOT_IMPLEMENTED',
            '관리자 로그아웃 클라이언트가 연결되지 않았습니다.',
          );
        }
        await adminAuth.logout();
      } catch (adminFailure: unknown) {
        // 관리자 401은 서버가 이미 세션을 끊었다는 뜻이므로 로그아웃 완료로 봅니다.
        if (!isUnauthorizedError(adminFailure)) failures.push(adminFailure);
      }
      if (failures.length === 1) throw failures[0];
      if (failures.length > 1)
        throw new AggregateError(failures, '통합 로그아웃 중 일부 세션 정리에 실패했습니다.');
    },
  };
}

function isUnauthorizedError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
