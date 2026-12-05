import { resolveApiConfig, type ApiConfig } from '@eum/api/config';

let cachedApiConfig: ApiConfig | null = null;

/** Web 앱에서 사용할 서버 API origin을 한 번만 읽고 검증합니다. */
export function getWebApiConfig(): ApiConfig {
  cachedApiConfig ??= resolveApiConfig({
    baseUrl: process.env.NEXT_PUBLIC_API_BASE_URL,
    isProduction: process.env.NODE_ENV === 'production',
  });
  return cachedApiConfig;
}
