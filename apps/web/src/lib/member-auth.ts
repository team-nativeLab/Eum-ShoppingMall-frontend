import {
  createRealAdminAuth,
  createRealMemberAuth,
  type MemberAuthClientWithSignup,
} from '@eum/api/auth';
import { createRealUnifiedAuth, type UnifiedAuthClient } from '@eum/api/unified-auth';
import { getWebAuthApiConfig } from './auth-api-config';

let memberAuthPromise: Promise<MemberAuthClientWithSignup> | null = null;
let unifiedAuthPromise: Promise<UnifiedAuthClient> | null = null;

// Web 회원 인증은 쇼핑 API 모드와 무관하게 항상 실서버 adapter를 사용합니다.
async function loadMemberAuth(): Promise<MemberAuthClientWithSignup> {
  const apiConfig = getWebAuthApiConfig();
  if (!apiConfig.baseUrl.trim()) {
    throw new Error(
      '인증 서버 주소가 설정되지 않았습니다. NEXT_PUBLIC_AUTH_API_BASE_URL을 확인해 주세요.',
    );
  }
  return createRealMemberAuth(apiConfig);
}

/**
 * 브라우저에서 회원 인증 클라이언트를 공유합니다. SSR 호출은 사용자 간 토큰 세션이 섞이지 않게 매번 새로 만듭니다.
 */
export function getMemberAuth(): Promise<MemberAuthClientWithSignup> {
  if (typeof window === 'undefined') return loadMemberAuth();
  memberAuthPromise ??= loadMemberAuth().catch((loadError: unknown) => {
    memberAuthPromise = null;
    throw loadError;
  });
  return memberAuthPromise;
}

/** Web 구매자 로그인은 공용 서버 API로 역할을 구분하되, 구매자 토큰은 회원 adapter에 수용합니다. */
export function getUnifiedAuth(): Promise<UnifiedAuthClient> {
  unifiedAuthPromise ??= (async () => {
    const apiConfig = getWebAuthApiConfig();
    if (!apiConfig.baseUrl.trim()) {
      throw new Error(
        '인증 서버 주소가 설정되지 않았습니다. NEXT_PUBLIC_AUTH_API_BASE_URL을 확인해 주세요.',
      );
    }
    // 웹 로그아웃은 회원 세션과 함께 관리자 refresh 쿠키도 지워야 하므로 관리자 인스턴스를 함께 주입합니다.
    return createRealUnifiedAuth(apiConfig, await getMemberAuth(), createRealAdminAuth(apiConfig));
  })().catch((loadError: unknown) => {
    unifiedAuthPromise = null;
    throw loadError;
  });
  return unifiedAuthPromise;
}
