import { ApiConfigError, resolveApiConfig, type ApiConfig } from '@eum/api/config';

export interface RawWebAuthApiEnv {
  authBaseUrl: string | undefined;
  apiBaseUrl: string | undefined;
  isProduction: boolean;
}

let cachedAuthApiConfig: ApiConfig | null = null;

/** 구매자 인증은 별도 주소가 있으면 사용하고, 없으면 공용 API origin을 사용합니다. */
export function resolveWebAuthApiConfig(
  rawEnv: RawWebAuthApiEnv,
  isVercelProduction = false,
): ApiConfig {
  const baseUrl = rawEnv.authBaseUrl?.trim() || rawEnv.apiBaseUrl;
  assertProductionBuyerAuthConfig(baseUrl, isVercelProduction);
  const config = resolveApiConfig({ baseUrl, isProduction: rawEnv.isProduction });
  assertRealAuthApiBaseUrl(config.baseUrl, isVercelProduction);
  return config;
}

export function assertBuildWebAuthApiConfig(
  rawEnv: RawWebAuthApiEnv,
  isVercelProductionBuild: boolean,
): ApiConfig {
  const baseUrl = rawEnv.authBaseUrl?.trim() || rawEnv.apiBaseUrl;
  assertProductionBuyerAuthConfig(baseUrl, isVercelProductionBuild);
  const config = resolveApiConfig({ baseUrl, isProduction: true });
  assertRealAuthApiBaseUrl(config.baseUrl, isVercelProductionBuild);
  return config;
}

function assertProductionBuyerAuthConfig(
  baseUrl: string | undefined,
  isVercelProduction: boolean,
): void {
  if (!isVercelProduction) return;
  if (!(baseUrl ?? '').trim()) {
    throw new ApiConfigError(
      'Vercel Production 구매자 인증에는 NEXT_PUBLIC_AUTH_API_BASE_URL 설정이 필요합니다.',
    );
  }
  assertRealAuthApiBaseUrl(baseUrl ?? '', true);
}

export function assertRealAuthApiBaseUrl(
  apiBaseUrl: string,
  isVercelProductionBuild: boolean,
): void {
  const normalizedApiBaseUrl = apiBaseUrl.trim();
  let parsedApiUrl: URL;
  try {
    parsedApiUrl = new URL(normalizedApiBaseUrl);
  } catch {
    throw new ApiConfigError(
      'NEXT_PUBLIC_AUTH_API_BASE_URL을 올바른 URL로 입력해 주세요. 예: https://api.example.com',
    );
  }
  if (parsedApiUrl.protocol !== 'https:') {
    throw new ApiConfigError(
      '구매자 인증 API의 NEXT_PUBLIC_AUTH_API_BASE_URL은 HTTPS여야 합니다.',
    );
  }
  if (
    isVercelProductionBuild &&
    parsedApiUrl.hostname.toLowerCase().replace(/\.+$/, '').endsWith('.invalid')
  ) {
    throw new ApiConfigError(
      'Vercel Production 인증 빌드에는 placeholder가 아닌 실제 NEXT_PUBLIC_AUTH_API_BASE_URL이 필요합니다.',
    );
  }
}

/** Web 로그인·회원가입·OAuth의 실 API 설정을 반환합니다. */
export function getWebAuthApiConfig(): ApiConfig {
  cachedAuthApiConfig ??= resolveWebAuthApiConfig(
    {
      authBaseUrl: process.env.NEXT_PUBLIC_AUTH_API_BASE_URL,
      apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL,
      isProduction: process.env.NODE_ENV === 'production',
    },
    process.env.VERCEL_ENV === 'production',
  );
  return cachedAuthApiConfig;
}
