import { describe, expect, it } from 'vitest';
import {
  ApiConfigError,
  assertBuildApiEnv,
  assertMockAllowed,
  resolveApiConfig,
  type RawApiEnv,
} from './config';
import { buildMockConfig } from './test-fixtures';

const baseEnv: RawApiEnv = {
  baseUrl: undefined,
  isProduction: false,
};

describe('resolveApiConfig', () => {
  it('개발에서도 API origin을 요구합니다', () => {
    expect(() => resolveApiConfig(baseEnv)).toThrow(ApiConfigError);
  });

  it('운영에서도 API origin을 요구합니다', () => {
    expect(() => resolveApiConfig({ ...baseEnv, isProduction: true })).toThrow(ApiConfigError);
  });

  it('유효한 API origin을 정규화해 real-only 설정으로 반환합니다', () => {
    expect(resolveApiConfig({ ...baseEnv, baseUrl: ' https://api.example.com ' })).toEqual({
      baseUrl: 'https://api.example.com',
      isProduction: false,
    });
  });

  it.each([
    'not a url',
    'ftp://api.example.com',
    'https://user:password@api.example.com',
    'https://api.example.com/v1',
    'https://api.example.com?query=1',
    'https://api.example.com#fragment',
    'https://api.example.com\\path',
  ])('origin이 아닌 URL %s는 거부합니다', (baseUrl) => {
    expect(() => resolveApiConfig({ ...baseEnv, baseUrl })).toThrow(ApiConfigError);
  });

  it('운영에서는 HTTPS origin만 허용합니다', () => {
    expect(() =>
      resolveApiConfig({ ...baseEnv, baseUrl: 'http://api.example.com', isProduction: true }),
    ).toThrow(ApiConfigError);
    expect(
      resolveApiConfig({ ...baseEnv, baseUrl: 'https://api.example.com', isProduction: true }),
    ).toMatchObject({ baseUrl: 'https://api.example.com', isProduction: true });
  });
});

describe('assertMockAllowed', () => {
  it('개발 mock은 통과하고 운영 mock과 real 설정은 거부합니다', () => {
    expect(() => assertMockAllowed(buildMockConfig())).not.toThrow();
    expect(() => assertMockAllowed(buildMockConfig({ isProduction: true }))).toThrow(
      ApiConfigError,
    );
    expect(() => assertMockAllowed(buildMockConfig({ mode: 'real' }))).toThrow(ApiConfigError);
  });
});

describe('assertBuildApiEnv', () => {
  it('빌드에서도 API origin을 필수로 검증합니다', () => {
    expect(() => assertBuildApiEnv({ ...baseEnv, isProduction: true })).toThrow(ApiConfigError);
    expect(
      assertBuildApiEnv({
        ...baseEnv,
        baseUrl: 'https://api.example.com',
        isProduction: true,
      }),
    ).toMatchObject({ baseUrl: 'https://api.example.com', isProduction: true });
    expect(() =>
      assertBuildApiEnv({ ...baseEnv, baseUrl: 'http://api.example.com', isProduction: true }),
    ).toThrow(ApiConfigError);
  });
});
