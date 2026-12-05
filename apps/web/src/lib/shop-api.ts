import { createRealApi } from '@eum/api/real-api';
import type { ShopApi } from '@eum/api/shop-api';
import { getWebApiConfig } from './api-config';
import { getMemberAuth } from './member-auth';
import { ApiError } from '@eum/api/errors';

let shopApiPromise: Promise<ShopApi> | null = null;

// 구매자 Web은 실서버 ShopApi만 사용합니다.
async function loadShopApi(): Promise<ShopApi> {
  const apiConfig = getWebApiConfig();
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
