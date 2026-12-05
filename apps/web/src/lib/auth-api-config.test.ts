import { describe, expect, it } from 'vitest';
import { ApiConfigError } from '@eum/api/config';
import { assertBuildWebAuthApiConfig, resolveWebAuthApiConfig } from './auth-api-config';

const baseEnv = {
  authBaseUrl: undefined,
  apiBaseUrl: undefined,
  isProduction: false,
};

describe('resolveWebAuthApiConfig', () => {
  it('uses the authentication origin when configured', () => {
    expect(
      resolveWebAuthApiConfig({
        ...baseEnv,
        authBaseUrl: 'https://auth.example.test',
        apiBaseUrl: 'https://api.example.test',
      }),
    ).toEqual({ baseUrl: 'https://auth.example.test', isProduction: false });
  });

  it('falls back to the shared API origin when the auth origin is absent', () => {
    expect(resolveWebAuthApiConfig({ ...baseEnv, apiBaseUrl: 'https://api.example.test' })).toEqual(
      { baseUrl: 'https://api.example.test', isProduction: false },
    );
  });

  it('requires an API origin', () => {
    expect(() => resolveWebAuthApiConfig(baseEnv)).toThrow(ApiConfigError);
  });

  it('requires HTTPS for buyer authentication in every environment', () => {
    expect(() =>
      resolveWebAuthApiConfig({ ...baseEnv, authBaseUrl: 'http://auth.example.test' }),
    ).toThrow(/HTTPS/);
  });

  it('rejects an API URL that contains a path', () => {
    expect(() =>
      resolveWebAuthApiConfig({ ...baseEnv, apiBaseUrl: 'https://api.example.test/v1' }),
    ).toThrow(ApiConfigError);
  });

  it('uses the configured production API origin when no auth-specific origin is set', () => {
    expect(
      resolveWebAuthApiConfig(
        { ...baseEnv, apiBaseUrl: 'https://eum.https.gsmsv.site', isProduction: true },
        true,
      ),
    ).toEqual({ baseUrl: 'https://eum.https.gsmsv.site', isProduction: true });
  });

  it('rejects an invalid placeholder origin for Vercel Production', () => {
    expect(() =>
      resolveWebAuthApiConfig(
        { ...baseEnv, authBaseUrl: 'https://auth.invalid', isProduction: true },
        true,
      ),
    ).toThrow(/NEXT_PUBLIC_AUTH_API_BASE_URL/);
  });

  it('allows a valid explicit auth origin for Vercel Production', () => {
    expect(
      resolveWebAuthApiConfig(
        { ...baseEnv, authBaseUrl: 'https://auth.example.test', isProduction: true },
        true,
      ),
    ).toEqual({ baseUrl: 'https://auth.example.test', isProduction: true });
  });
});

describe('assertBuildWebAuthApiConfig', () => {
  it('returns the real-only origin and production contract', () => {
    expect(
      assertBuildWebAuthApiConfig(
        { ...baseEnv, authBaseUrl: 'https://auth.example.test', isProduction: false },
        false,
      ),
    ).toEqual({ baseUrl: 'https://auth.example.test', isProduction: true });
  });

  it('rejects missing origins in build configuration', () => {
    expect(() => assertBuildWebAuthApiConfig(baseEnv, false)).toThrow(ApiConfigError);
  });

  it('rejects HTTP origins because production builds require HTTPS', () => {
    expect(() =>
      assertBuildWebAuthApiConfig({ ...baseEnv, authBaseUrl: 'http://auth.example.test' }, false),
    ).toThrow(/HTTPS/);
  });
});
