import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveConfig } from 'vite';

const environmentVariableNames = [
  'NODE_ENV',
  'VERCEL',
  'VERCEL_ENV',
  'VITE_API_BASE_URL',
] as const;

type BuildEnvironment = Partial<Record<(typeof environmentVariableNames)[number], string>>;

async function resolveAdminBuildConfig(environment: BuildEnvironment) {
  for (const environmentVariableName of environmentVariableNames) {
    vi.stubEnv(environmentVariableName, environment[environmentVariableName]);
  }

  return resolveConfig(
    { configFile: 'apps/admin/vite.config.ts', root: 'apps/admin', mode: 'production' },
    'build',
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Admin Vercel build API configuration', () => {
  it('allows a real HTTPS API origin in Vercel Preview', async () => {
    await expect(
      resolveAdminBuildConfig({
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        VITE_API_BASE_URL: 'https://api.example.test',
      }),
    ).resolves.toBeDefined();
  });

  it('allows a real HTTPS API origin in Vercel Production', async () => {
    await expect(
      resolveAdminBuildConfig({
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        VITE_API_BASE_URL: 'https://api.example.test',
      }),
    ).resolves.toBeDefined();
  });

  it('requires an API origin for Vercel Production', async () => {
    await expect(
      resolveAdminBuildConfig({
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        VITE_API_BASE_URL: '',
      }),
    ).rejects.toThrow('API_BASE_URL이 필요합니다.');
  });

  it('rejects a reserved placeholder host in Vercel Production', async () => {
    await expect(
      resolveAdminBuildConfig({
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        VITE_API_BASE_URL: 'https://api-admin-preview.invalid',
      }),
    ).rejects.toThrow('실제 VITE_API_BASE_URL이 필요합니다.');
  });

  it('rejects HTTP API origins for production builds', async () => {
    await expect(
      resolveAdminBuildConfig({
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        VITE_API_BASE_URL: 'http://api.example.test',
      }),
    ).rejects.toThrow('운영 API_BASE_URL은 HTTPS origin이어야 합니다.');
  });

  it('requires Vercel to identify the deployment environment', async () => {
    await expect(
      resolveAdminBuildConfig({
        NODE_ENV: 'production',
        VERCEL: '1',
        VITE_API_BASE_URL: 'https://api.example.test',
      }),
    ).rejects.toThrow('VERCEL_ENV=preview 또는 production 식별이 필요합니다.');
  });

  it('requires and accepts a real API origin for local builds too', async () => {
    await expect(
      resolveAdminBuildConfig({
        NODE_ENV: 'production',
        VITE_API_BASE_URL: '',
      }),
    ).rejects.toThrow('API_BASE_URL이 필요합니다.');

    await expect(
      resolveAdminBuildConfig({
        NODE_ENV: 'development',
        VITE_API_BASE_URL: 'http://localhost:8080',
      }),
    ).resolves.toBeDefined();
  });
});
