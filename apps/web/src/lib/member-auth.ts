import { createRealMemberAuth, type MemberAuthClientWithSignup } from '@eum/api/auth';
import { getWebAuthApiConfig } from './auth-api-config';

let memberAuthPromise: Promise<MemberAuthClientWithSignup> | null = null;

// Web 회원 인증은 쇼핑 API 모드와 무관하게 항상 실서버 adapter를 사용합니다.
async function loadMemberAuth(): Promise<MemberAuthClientWithSignup> {
  const apiConfig = getWebAuthApiConfig();
  if (!apiConfig.baseUrl.trim()) {
    throw new Error(
      '인증 서버 주소가 설정되지 않았습니다. NEXT_PUBLIC_AUTH_API_BASE_URL을 확인해 주세요.',
    );
  }
  return createRealMemberAuth({ ...apiConfig, mode: 'real' });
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
