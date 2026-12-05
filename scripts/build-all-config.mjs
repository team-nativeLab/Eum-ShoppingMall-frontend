export const APP_TARGETS = [
  { workspace: '@eum/admin', apiBaseUrlEnv: 'VITE_API_BASE_URL' },
  { workspace: '@eum/web', apiBaseUrlEnv: 'NEXT_PUBLIC_API_BASE_URL' },
];

export function resolveBuildEnvironment(appTarget, sourceEnv) {
  const buildEnv = { ...sourceEnv };
  const isVercelPreview = sourceEnv.VERCEL_ENV === 'preview';
  const isVercelProduction = sourceEnv.VERCEL_ENV === 'production';
  const isVercelBuild = sourceEnv.VERCEL !== undefined || sourceEnv.VERCEL_ENV !== undefined;

  if (isVercelBuild && !isVercelPreview && !isVercelProduction) {
    return { error: 'Vercel 빌드는 VERCEL_ENV=preview 또는 production 식별이 필요합니다.' };
  }

  const baseUrl = (buildEnv[appTarget.apiBaseUrlEnv] ?? '').trim();
  if (!baseUrl) {
    return { error: `${appTarget.apiBaseUrlEnv}에 실 API origin을 지정해야 합니다.` };
  }

  let apiUrl;
  try {
    apiUrl = new URL(baseUrl);
  } catch {
    return { error: `${appTarget.apiBaseUrlEnv}은 유효한 HTTP(S) origin이어야 합니다.` };
  }
  if (
    (apiUrl.protocol !== 'http:' && apiUrl.protocol !== 'https:') ||
    apiUrl.username !== '' ||
    apiUrl.password !== '' ||
    apiUrl.pathname !== '/' ||
    apiUrl.search !== '' ||
    apiUrl.hash !== '' ||
    baseUrl.includes('\\')
  ) {
    return {
      error: `${appTarget.apiBaseUrlEnv}에는 인증정보나 경로 없이 HTTP(S) origin만 지정해야 합니다.`,
    };
  }

  const isDeploymentBuild = isVercelPreview || isVercelProduction;
  const isProduction = isDeploymentBuild || sourceEnv.NODE_ENV === 'production';
  if (isProduction && apiUrl.protocol !== 'https:') {
    return { error: `${appTarget.apiBaseUrlEnv}은 운영 빌드에서 HTTPS origin이어야 합니다.` };
  }

  buildEnv[appTarget.apiBaseUrlEnv] = apiUrl.origin;
  return { env: buildEnv };
}
