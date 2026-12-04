import { describe, expect, it } from 'vitest';
import { ApiConfigError } from '@eum/api/config';
import { isRealAuthModeAtBuildTime } from './member-auth';
import { assertBuildWebAuthApiConfig, resolveWebAuthApiConfig } from './auth-api-config';

const baseEnv = {
  authMode: undefined,
  authBaseUrl: undefined,
  authAllowMockInProduction: undefined,
  apiMode: 'mock',
  apiBaseUrl: undefined,
  apiAllowMockInProduction: undefined,
  mockScenario: undefined,
  isProduction: false,
};

describe('resolveWebAuthApiConfig', () => {
  it('인증 전용 real 설정으로 전역 쇼핑 API 모드는 건드리지 않습니다', () => {
    expect(
      resolveWebAuthApiConfig({
        ...baseEnv,
        authMode: 'real',
        authBaseUrl: 'https://auth.example.test',
      }),
    ).toMatchObject({ mode: 'real', baseUrl: 'https://auth.example.test' });
  });

  it('전용 모드가 없으면 기존 Web API 모드를 이어받습니다', () => {
    expect(
      resolveWebAuthApiConfig({ ...baseEnv, apiMode: 'real', apiBaseUrl: 'https://api.test' }),
    ).toMatchObject({ mode: 'real', baseUrl: 'https://api.test' });
  });

  it('인증 API 주소가 없으면 기존 API 주소를 사용합니다', () => {
    expect(
      resolveWebAuthApiConfig({
        ...baseEnv,
        authMode: 'real',
        apiBaseUrl: 'https://api.test',
      }),
    ).toMatchObject({ mode: 'real', baseUrl: 'https://api.test' });
  });

  it('운영에서 인증 mock은 명시적인 인증 전용 허용값을 요구합니다', () => {
    const productionEnv = {
      ...baseEnv,
      authMode: 'mock',
      apiMode: 'real',
      isProduction: true,
    };

    expect(() => resolveWebAuthApiConfig(productionEnv)).toThrow(ApiConfigError);
    expect(
      resolveWebAuthApiConfig({
        ...productionEnv,
        authAllowMockInProduction: 'true',
      }),
    ).toMatchObject({ mode: 'mock', isMockAllowedInProduction: true });
  });

  it('인증 전용 모드가 없을 때 기존 production mock 허용 설정을 이어받습니다', () => {
    expect(
      resolveWebAuthApiConfig({
        ...baseEnv,
        apiMode: 'mock',
        apiAllowMockInProduction: 'true',
        isProduction: true,
      }),
    ).toMatchObject({ mode: 'mock', isMockAllowedInProduction: true });
  });

  it('real 인증에는 비어 있지 않은 API 주소가 필요합니다', () => {
    expect(() =>
      resolveWebAuthApiConfig({ ...baseEnv, authMode: 'real', authBaseUrl: ' ' }),
    ).toThrow(ApiConfigError);
  });

  it('알 수 없는 인증 전용 모드는 거부합니다', () => {
    expect(() => resolveWebAuthApiConfig({ ...baseEnv, authMode: 'mockish' })).toThrow(
      ApiConfigError,
    );
  });

  it('인증 전용 모드를 trim한 뒤 전체 API 모드로 fallback합니다', () => {
    expect(
      resolveWebAuthApiConfig({
        ...baseEnv,
        authMode: ' mock ',
        apiMode: 'real',
        apiBaseUrl: 'https://api.test',
      }).mode,
    ).toBe('mock');
    expect(isRealAuthModeAtBuildTime(' mock ', 'real')).toBe(false);
    expect(isRealAuthModeAtBuildTime('  ', ' real ')).toBe(true);
    expect(isRealAuthModeAtBuildTime(undefined, 'mock')).toBe(false);
  });
});

describe('assertBuildWebAuthApiConfig', () => {
  const realAuthBuildEnv = {
    ...baseEnv,
    authMode: 'real',
    authBaseUrl: 'https://auth.example.test',
    isProduction: true,
  };

  it('HTTPS origin 형태의 인증 API 설정을 허용합니다', () => {
    expect(assertBuildWebAuthApiConfig(realAuthBuildEnv, true)).toMatchObject({
      mode: 'real',
      baseUrl: 'https://auth.example.test',
    });
    expect(
      assertBuildWebAuthApiConfig(
        { ...realAuthBuildEnv, authBaseUrl: 'https://auth.example.test/' },
        true,
      ),
    ).toMatchObject({ mode: 'real' });
  });

  it.each([
    ['HTTP', 'http://auth.example.test'],
    ['사용자정보', 'https://user:pass@auth.example.test'],
    ['경로', 'https://auth.example.test/v1'],
    ['정규화되는 경로', 'https://auth.example.test/.'],
    ['query', 'https://auth.example.test?token=value'],
    ['fragment', 'https://auth.example.test#section'],
  ])('인증 API URL의 %s를 거부하고 auth 변수명을 안내합니다', (_label, authBaseUrl) => {
    expect(() => assertBuildWebAuthApiConfig({ ...realAuthBuildEnv, authBaseUrl }, false)).toThrow(
      /NEXT_PUBLIC_AUTH_API_BASE_URL/,
    );
  });

  it('Vercel Production에서 .invalid placeholder를 거부합니다', () => {
    expect(() =>
      assertBuildWebAuthApiConfig(
        { ...realAuthBuildEnv, authBaseUrl: 'https://api.invalid' },
        true,
      ),
    ).toThrow(/NEXT_PUBLIC_AUTH_API_BASE_URL/);
  });

  it('Vercel Production이 아니면 .invalid host를 허용합니다', () => {
    expect(
      assertBuildWebAuthApiConfig(
        { ...realAuthBuildEnv, authBaseUrl: 'https://api.invalid' },
        false,
      ),
    ).toMatchObject({ mode: 'real' });
  });

  it('real 인증 주소 누락과 인증 mock 허용 오류에 인증 변수명을 표시합니다', () => {
    expect(() =>
      assertBuildWebAuthApiConfig({ ...realAuthBuildEnv, authBaseUrl: undefined }, false),
    ).toThrow(/NEXT_PUBLIC_AUTH_API_BASE_URL/);
    expect(() =>
      assertBuildWebAuthApiConfig({ ...baseEnv, authMode: 'mock', isProduction: true }, false),
    ).toThrow(/NEXT_PUBLIC_AUTH_ALLOW_MOCK_IN_PRODUCTION/);
  });
});
