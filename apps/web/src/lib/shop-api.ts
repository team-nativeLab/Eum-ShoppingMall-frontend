import { createRealApi } from '@eum/api/real-api';
import type { ShopApi } from '@eum/api/shop-api';
import { getWebApiConfig } from './api-config';
import { getMemberAuth } from './member-auth';
import { getBrowserStore } from '@eum/api/auth';
import { ApiError } from '@eum/api/errors';

let shopApiPromise: Promise<ShopApi> | null = null;

// 설정에 맞는 ShopApi 구현을 만드는 함수
async function loadShopApi(): Promise<ShopApi> {
  const apiConfig = getWebApiConfig();
  // process.env.NEXT_PUBLIC_API_MODE는 빌드 때 문자열로 치환됩니다.
  // "real"로 빌드하면 이 조건이 항상 false가 되어 목 구현·목 데이터 chunk가 산출물에서 빠집니다.
  if (process.env.NEXT_PUBLIC_API_MODE !== 'real' && apiConfig.mode === 'mock') {
    const { createMockApi } = await import('@eum/api/mock-api');
    return createMockApi(apiConfig, {
      getCurrentMember: async () => (await getMemberAuth()).getCurrentUser(),
      store: getBrowserStore(),
    });
  }
  return createRealApi(apiConfig, {
    getAuthorizationHeader: async (options) =>
      (await getMemberAuth()).getAuthorizationHeader?.(options) ?? null,
    withAuthorization: async (request, options) =>
      (await getMemberAuth()).withAuthorization?.(request, options) ??
      Promise.reject(new ApiError('INVALID_CREDENTIALS', '로그인이 필요합니다.')),
    getCurrentMember: async (options) => {
      const member = await (await getMemberAuth()).getCurrentUser(options);
      if (!member) throw new ApiError('NOT_FOUND', '로그인한 회원 정보를 찾을 수 없습니다.');
      return member;
    },
  });
}

/**
 * web 앱에서 쓰는 ShopApi를 한 번만 만들어 돌려주는 함수.
 * 설정 오류(ApiConfigError)는 첫 조회에서 드러나고, 화면은 설정 오류 문구를 보여 줍니다.
 */
export function getShopApi(): Promise<ShopApi> {
  shopApiPromise ??= loadShopApi().catch((loadError: unknown) => {
    // 실패한 Promise를 캐시하지 않아야 설정을 고친 뒤 다시 시도할 수 있습니다.
    shopApiPromise = null;
    throw loadError;
  });
  return shopApiPromise;
}
