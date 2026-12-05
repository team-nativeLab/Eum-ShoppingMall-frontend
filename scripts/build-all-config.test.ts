import { describe, expect, it } from 'vitest';
import { APP_TARGETS, resolveBuildEnvironment } from './build-all-config.mjs';

describe.each(APP_TARGETS)('$workspace build environment', (appTarget) => {
  const withApiOrigin = (apiOrigin: string, environment: Record<string, string> = {}) =>
    resolveBuildEnvironment(appTarget, {
      ...environment,
      [appTarget.apiBaseUrlEnv]: apiOrigin,
    });

  it('accepts an API origin and normalizes its trailing slash', () => {
    const buildEnvironment = withApiOrigin('https://api.example.test/');

    expect(buildEnvironment.error).toBeUndefined();
    expect(buildEnvironment.env?.[appTarget.apiBaseUrlEnv]).toBe('https://api.example.test');
  });

  it.each([undefined, ''])('requires an API origin when the value is %s', (apiOrigin) => {
    const buildEnvironment = resolveBuildEnvironment(appTarget, {
      [appTarget.apiBaseUrlEnv]: apiOrigin,
    });

    expect(buildEnvironment.error).toContain(appTarget.apiBaseUrlEnv);
  });

  it('rejects an invalid URL', () => {
    expect(withApiOrigin('not a URL').error).toContain('유효한 HTTP(S) origin');
  });

  it.each([
    'https://api.example.test/v1',
    'https://api.example.test?debug=true',
    'https://api.example.test/#section',
    'https://user:password@api.example.test',
    'https://api.example.test\\v1',
  ])('rejects a URL that is not a bare origin: %s', (apiOrigin) => {
    expect(withApiOrigin(apiOrigin).error).toContain('인증정보나 경로 없이 HTTP(S) origin');
  });

  it('rejects HTTP for production builds', () => {
    expect(
      withApiOrigin('http://api.example.test', { NODE_ENV: 'production' }).error,
    ).toContain('운영 빌드에서 HTTPS origin');
  });

  it('accepts HTTP for a non-production local build', () => {
    const buildEnvironment = withApiOrigin('http://localhost:8080');

    expect(buildEnvironment.error).toBeUndefined();
    expect(buildEnvironment.env?.[appTarget.apiBaseUrlEnv]).toBe('http://localhost:8080');
  });

  it('rejects a Vercel build without a recognized deployment environment', () => {
    expect(
      withApiOrigin('https://api.example.test', { VERCEL: '1' }).error,
    ).toContain('VERCEL_ENV=preview 또는 production');
  });

  it.each(['preview', 'production'])('accepts a valid Vercel %s build', (vercelEnv) => {
    const buildEnvironment = withApiOrigin('https://api.example.test', {
      VERCEL: '1',
      VERCEL_ENV: vercelEnv,
    });

    expect(buildEnvironment.error).toBeUndefined();
    expect(buildEnvironment.env?.[appTarget.apiBaseUrlEnv]).toBe('https://api.example.test');
  });
});
