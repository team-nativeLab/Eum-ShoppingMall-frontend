import { createRealAdminAuth, createRealMemberAuth, type AdminAuthClient } from '@eum/api/auth';
import { createRealUnifiedAuth, type UnifiedAuthClient } from '@eum/api/unified-auth';
import { getAdminApiConfig } from './api-config';

let adminAuthPromise: Promise<AdminAuthClient> | null = null;
let unifiedAuthPromise: Promise<UnifiedAuthClient> | null = null;

// 회원 인증과 분리된 실제 관리자 인증 구현을 만드는 함수.
async function loadAdminAuth(): Promise<AdminAuthClient> {
  return createRealAdminAuth(getAdminApiConfig());
}

/**
 * 관리자 인증 클라이언트를 한 번만 만들어 돌려주는 함수.
 * 일반 회원 세션과 분리되어 있습니다. 화면의 로그인 확인은 UX일 뿐이며 실제 인가는 서버(HttpOnly 세션)가 합니다.
 */
export function getAdminAuth(): Promise<AdminAuthClient> {
  adminAuthPromise ??= loadAdminAuth().catch((loadError: unknown) => {
    adminAuthPromise = null;
    throw loadError;
  });
  return adminAuthPromise;
}

/**
 * 관리자 화면의 통합 로그아웃 클라이언트. 관리자 세션은 getAdminAuth와 같은 인스턴스를 써서 메모리 토큰을 함께 비웁니다.
 * 관리자 화면에서도 회원 refresh 쿠키가 남을 수 있으므로 회원 로그아웃을 함께 호출합니다.
 */
export function getUnifiedAuth(): Promise<UnifiedAuthClient> {
  unifiedAuthPromise ??= (async () => {
    const apiConfig = getAdminApiConfig();
    return createRealUnifiedAuth(apiConfig, createRealMemberAuth(apiConfig), await getAdminAuth());
  })().catch((loadError: unknown) => {
    unifiedAuthPromise = null;
    throw loadError;
  });
  return unifiedAuthPromise;
}

/** 현재 관리자 조회용 Query 키 */
export const currentAdminQueryKey = ['admin', 'current-user'] as const;
