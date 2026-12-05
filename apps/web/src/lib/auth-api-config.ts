import {
  ApiConfigError,
  assertBuildApiEnv,
  resolveApiConfig,
  type ApiConfig,
} from '@eum/api/config';

export interface RawWebAuthApiEnv {
  authMode: string | undefined;
  authBaseUrl: string | undefined;
  authAllowMockInProduction: string | undefined;
  apiMode: string | undefined;
  apiBaseUrl: string | undefined;
  apiAllowMockInProduction: string | undefined;
  mockScenario: string | undefined;
  isProduction: boolean;
}

let cachedAuthApiConfig: ApiConfig | null = null;

export function getEffectiveWebAuthApiMode(
  authMode: string | undefined,
  apiMode: string | undefined,
): string | undefined {
  const normalizedAuthMode = authMode?.trim();
  return normalizedAuthMode || apiMode?.trim();
}

/** 인증 전용 API 설정을 만들며, 인증 모드가 없으면 Web 전체 API 모드를 이어받습니다. */
export function resolveWebAuthApiConfig(
  rawEnv: RawWebAuthApiEnv,
  isVercelProduction = false,
): ApiConfig {
  assertProductionBuyerAuthConfig(rawEnv, isVercelProduction);
  const explicitAuthMode = (rawEnv.authMode ?? '').trim() !== '';
  const authMode = getEffectiveWebAuthApiMode(rawEnv.authMode, rawEnv.apiMode);
  const allowMockInProduction = explicitAuthMode
    ? rawEnv.authAllowMockInProduction
    : rawEnv.apiAllowMockInProduction;

  const authApiConfig = resolveApiConfig({
    mode: authMode,
    baseUrl: rawEnv.authBaseUrl?.trim() || rawEnv.apiBaseUrl,
    mockScenario: rawEnv.mockScenario,
    allowMockInProduction,
    isProduction: rawEnv.isProduction,
  });

  // Buyer authentication always uses the real adapter, even when the shared
  // shop API mode resolves to mock. Validate any configured auth origin here.
  if (authApiConfig.baseUrl.trim()) {
    assertRealAuthApiBaseUrl(authApiConfig.baseUrl, false);
  }
  return authApiConfig;
}

export function assertBuildWebAuthApiConfig(
  rawEnv: RawWebAuthApiEnv,
  isVercelProductionBuild: boolean,
): ApiConfig {
  assertProductionBuyerAuthConfig(rawEnv, isVercelProductionBuild);
  const explicitAuthMode = (rawEnv.authMode ?? '').trim() !== '';
  const effectiveAuthMode = getEffectiveWebAuthApiMode(rawEnv.authMode, rawEnv.apiMode);
  const authBaseUrl = rawEnv.authBaseUrl?.trim() || rawEnv.apiBaseUrl;

  let authApiConfig: ApiConfig;
  try {
    authApiConfig = assertBuildApiEnv({
      mode: effectiveAuthMode,
      baseUrl: authBaseUrl,
      mockScenario: rawEnv.mockScenario,
      allowMockInProduction: explicitAuthMode
        ? rawEnv.authAllowMockInProduction
        : rawEnv.apiAllowMockInProduction,
      isProduction: true,
    });
  } catch (configFailure: unknown) {
    if (!(configFailure instanceof ApiConfigError)) throw configFailure;
    const authConfigMessage = configFailure.message
      .replaceAll('API_MODE', 'NEXT_PUBLIC_AUTH_MODE')
      .replaceAll('API_BASE_URL', 'NEXT_PUBLIC_AUTH_API_BASE_URL')
      .replaceAll('ALLOW_MOCK_IN_PRODUCTION', 'NEXT_PUBLIC_AUTH_ALLOW_MOCK_IN_PRODUCTION');
    throw new ApiConfigError(authConfigMessage);
  }

  if (authApiConfig.baseUrl.trim()) {
    assertRealAuthApiBaseUrl(authApiConfig.baseUrl, isVercelProductionBuild);
  }
  return authApiConfig;
}

function assertProductionBuyerAuthConfig(
  rawEnv: RawWebAuthApiEnv,
  isVercelProduction: boolean,
): void {
  if (!isVercelProduction) return;

  if ((rawEnv.authMode ?? '').trim().toLowerCase() !== 'real') {
    throw new ApiConfigError(
      'Vercel Production 구매자 인증에는 NEXT_PUBLIC_AUTH_MODE=real 설정이 필요합니다.',
    );
  }

  const authBaseUrl = rawEnv.authBaseUrl?.trim() ?? '';
  if (!authBaseUrl) {
    throw new ApiConfigError(
      'Vercel Production 구매자 인증에는 NEXT_PUBLIC_AUTH_API_BASE_URL 설정이 필요합니다.',
    );
  }

  assertRealAuthApiBaseUrl(authBaseUrl, true);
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
      '운영 real 인증 API의 NEXT_PUBLIC_AUTH_API_BASE_URL은 HTTPS여야 합니다.',
    );
  }

  const authorityStart = normalizedApiBaseUrl.indexOf('://') + 3;
  const authority = normalizedApiBaseUrl.slice(authorityStart).split(/[/?#]/, 1)[0] ?? '';
  const originSuffix = normalizedApiBaseUrl.slice(authorityStart + authority.length);
  if (
    parsedApiUrl.username !== '' ||
    parsedApiUrl.password !== '' ||
    authority.includes('@') ||
    (originSuffix !== '' && originSuffix !== '/') ||
    normalizedApiBaseUrl.includes('\\') ||
    parsedApiUrl.pathname !== '/' ||
    parsedApiUrl.search !== '' ||
    parsedApiUrl.hash !== '' ||
    normalizedApiBaseUrl.includes('?') ||
    normalizedApiBaseUrl.includes('#')
  ) {
    throw new ApiConfigError(
      'NEXT_PUBLIC_AUTH_API_BASE_URL에는 사용자정보·경로·query·fragment 없이 origin만 입력해 주세요.',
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

/** Web 로그인·회원가입·OAuth의 API 설정을 반환합니다. */
export function getWebAuthApiConfig(): ApiConfig {
  cachedAuthApiConfig ??= resolveWebAuthApiConfig(
    {
      authMode: process.env.NEXT_PUBLIC_AUTH_MODE,
      authBaseUrl: process.env.NEXT_PUBLIC_AUTH_API_BASE_URL,
      authAllowMockInProduction: process.env.NEXT_PUBLIC_AUTH_ALLOW_MOCK_IN_PRODUCTION,
      apiMode: process.env.NEXT_PUBLIC_API_MODE,
      apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL,
      apiAllowMockInProduction: process.env.NEXT_PUBLIC_ALLOW_MOCK_IN_PRODUCTION,
      mockScenario: process.env.NEXT_PUBLIC_MOCK_SCENARIO,
      isProduction: process.env.NODE_ENV === 'production',
    },
    process.env.VERCEL_ENV === 'production',
  );
  return cachedAuthApiConfig;
}
