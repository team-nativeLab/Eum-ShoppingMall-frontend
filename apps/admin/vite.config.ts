import { fileURLToPath } from 'node:url';
import { ApiConfigError, assertBuildApiEnv } from '@eum/api/config';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

/**
 * 빌드 시점에 실제 API origin 설정을 검증합니다.
 * --mode staging 등 어떤 모드로 빌드하든 검사합니다. 운영 여부는 런타임 import.meta.env.PROD와 같은 기준(NODE_ENV,
 * vite build 기본값 production)으로 정합니다.
 */
function assertBuildApiConfig(viteMode: string): void {
  // .env 파일 값보다 셸 환경변수가 우선합니다(Vite 규칙과 같음).
  const fileEnv = loadEnv(viteMode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_');
  const readEnv = (envName: string) => process.env[envName] ?? fileEnv[envName];
  const isProduction = (process.env.NODE_ENV ?? 'production') === 'production';
  const apiConfig = assertBuildApiEnv({
    baseUrl: readEnv('VITE_API_BASE_URL'),
    isProduction,
  });
  const isVercelBuild = process.env.VERCEL !== undefined || process.env.VERCEL_ENV !== undefined;
  if (isVercelBuild) {
    const isVercelPreview = process.env.VERCEL_ENV === 'preview';
    const isVercelProductionBuild = process.env.VERCEL_ENV === 'production';
    if (!isVercelPreview && !isVercelProductionBuild) {
      throw new ApiConfigError(
        'Vercel 빌드는 VERCEL_ENV=preview 또는 production 식별이 필요합니다.',
      );
    }
    if (isVercelProductionBuild) {
      const apiUrl = new URL(apiConfig.baseUrl);
      const apiHostname = apiUrl.hostname.toLowerCase().replace(/\.+$/, '');
      if (apiHostname === 'invalid' || apiHostname.endsWith('.invalid')) {
        throw new ApiConfigError(
          'Vercel Production 배포에는 실제 VITE_API_BASE_URL이 필요합니다. Preview placeholder는 사용할 수 없습니다.',
        );
      }
      if (apiUrl.protocol !== 'https:') {
        throw new ApiConfigError(
          'Vercel Production의 VITE_API_BASE_URL은 https 주소여야 합니다.',
        );
      }
    }
  }
  console.info(`[api-config] admin 빌드(${viteMode}) API origin 검증 완료`);
}

// admin SPA 설정. Tailwind v4는 Vite 플러그인으로 처리하고, "@/"는 src를 가리킵니다(tsconfig paths와 같음).
export default defineConfig(({ command, mode }) => {
  if (command === 'build') assertBuildApiConfig(mode);
  return {
    base: command === 'build' ? '/admin/' : '/',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: { port: 5173, strictPort: true },
    preview: { port: 4173, strictPort: true },
  };
});
