import { createRealApi } from '@eum/api/real-api';
import type { ShopApi } from '@eum/api/shop-api';
import { getAdminApiConfig } from './api-config';
import { getAdminAuth } from './admin-auth';

let shopApiPromise: Promise<ShopApi> | null = null;

// 관리자 인증을 주입한 실제 ShopApi를 만드는 함수
async function loadShopApi(): Promise<ShopApi> {
  const apiConfig = getAdminApiConfig();
  const adminAuth = await getAdminAuth();
  return createRealApi(apiConfig, {
    getAdminAuthorizationHeader: (options) =>
      adminAuth.getAuthorizationHeader?.(options) ?? Promise.resolve(null),
    withAdminAuthorization: (request, options) =>
      adminAuth.withAuthorization
        ? adminAuth.withAuthorization(request, options)
        : Promise.reject(new Error('관리자 인증을 사용할 수 없습니다.')),
  });
}

/** admin 앱에서 쓰는 ShopApi를 한 번만 만들어 돌려주는 함수. 설정 오류는 첫 조회에서 드러납니다. */
export function getShopApi(): Promise<ShopApi> {
  shopApiPromise ??= loadShopApi().catch((loadError: unknown) => {
    shopApiPromise = null;
    throw loadError;
  });
  return shopApiPromise;
}
