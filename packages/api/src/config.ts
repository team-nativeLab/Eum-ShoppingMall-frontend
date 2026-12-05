/**
 * API 설정과 환경변수 해석.
 * 앱 진입점과 빌드 설정이 환경변수를 넘기며, API origin이 없거나 잘못되면 즉시 실패합니다.
 */

/** API 설정(환경변수)이 잘못되었을 때 던지는 오류. */
export class ApiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiConfigError';
  }
}

/** 실 서버 API 클라이언트의 설정. */
export interface ApiConfig {
  baseUrl: string;
  isProduction: boolean;
}

/** 테스트 전용 mock adapter를 위한 설정. 앱 runtime 설정과 분리합니다. */
export interface MockApiConfig extends ApiConfig {
  mode: 'mock' | 'real';
  mockLatencyMs: number;
  mockScenario: 'normal' | 'empty' | 'error';
  isMockAllowedInProduction: boolean;
}

/** 앱이 읽어 온 실 API 환경변수 값. */
export interface RawApiEnv {
  baseUrl: string | undefined;
  isProduction: boolean;
}

function parseApiOrigin(rawBaseUrl: string | undefined, isProduction: boolean): string {
  const baseUrl = (rawBaseUrl ?? '').trim();
  if (!baseUrl) {
    throw new ApiConfigError('API_BASE_URL이 필요합니다.');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    throw new ApiConfigError('API_BASE_URL은 유효한 HTTP(S) origin이어야 합니다.');
  }

  if (
    (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') ||
    parsedUrl.username !== '' ||
    parsedUrl.password !== '' ||
    parsedUrl.pathname !== '/' ||
    parsedUrl.search !== '' ||
    parsedUrl.hash !== '' ||
    baseUrl.includes('\\')
  ) {
    throw new ApiConfigError(
      'API_BASE_URL에는 인증정보나 경로 없이 HTTP(S) origin만 지정해야 합니다.',
    );
  }
  if (isProduction && parsedUrl.protocol !== 'https:') {
    throw new ApiConfigError('운영 API_BASE_URL은 HTTPS origin이어야 합니다.');
  }

  return parsedUrl.origin;
}

/** 앱 환경변수를 검증해 real-only ApiConfig로 바꿉니다. */
export function resolveApiConfig(rawEnv: RawApiEnv): ApiConfig {
  return {
    baseUrl: parseApiOrigin(rawEnv.baseUrl, rawEnv.isProduction),
    isProduction: rawEnv.isProduction,
  };
}

/** 앱 빌드 시작 시 API origin을 검사합니다. */
export function assertBuildApiEnv(rawEnv: RawApiEnv): ApiConfig {
  return resolveApiConfig(rawEnv);
}

/** 테스트 전용 mock adapter에 잘못된 설정이 전달되는 것을 막습니다. */
export function assertMockAllowed(config: MockApiConfig): void {
  if (config.mode !== 'mock') {
    throw new ApiConfigError('mock adapter에는 mock 설정만 사용할 수 있습니다.');
  }
  if (config.isProduction && !config.isMockAllowedInProduction) {
    throw new ApiConfigError('운영 환경에서 테스트 전용 mock adapter를 만들 수 없습니다.');
  }
}
