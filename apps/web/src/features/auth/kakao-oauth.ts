import { sanitizeRedirectPath } from '@eum/api/redirect';

const TRANSACTION_TTL_MS = 5 * 60 * 1000;
const TRANSACTION_STORAGE_PREFIX = 'eum.oauth.';

export interface SocialOAuthTransaction {
  provider: 'google' | 'kakao';
  state: string;
  codeVerifier: string;
  redirectUri: string;
  returnPath: string;
  createdAt: number;
}
export type KakaoOAuthTransaction = SocialOAuthTransaction;

export interface StartKakaoOAuthInput {
  /** Legacy callers may supply this field; it never selects a mock OAuth flow. */
  mode?: 'mock' | 'real';
  provider?: 'google' | 'kakao';
  clientId?: string;
  redirectUri?: string;
  returnPath?: unknown;
}

function createRandomBase64Url(byteLength: number): string {
  const randomBytes = new Uint8Array(byteLength);
  crypto.getRandomValues(randomBytes);
  let binary = '';
  randomBytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function validateRedirectUri(redirectUri: string, provider: 'google' | 'kakao'): string {
  let parsedRedirectUri: URL;
  try {
    parsedRedirectUri = new URL(redirectUri);
  } catch {
    throw new Error(
      `${provider === 'google' ? 'Google' : '카카오'} 로그인 주소 설정을 확인해 주세요.`,
    );
  }
  const isLoopbackHost =
    parsedRedirectUri.hostname === 'localhost' ||
    parsedRedirectUri.hostname === '127.0.0.1' ||
    parsedRedirectUri.hostname === '[::1]';
  const isSecureOrigin =
    parsedRedirectUri.protocol === 'https:' ||
    (parsedRedirectUri.protocol === 'http:' && isLoopbackHost);
  if (
    !isSecureOrigin ||
    parsedRedirectUri.origin !== window.location.origin ||
    parsedRedirectUri.pathname !== `/auth/callback/${provider}` ||
    parsedRedirectUri.search !== '' ||
    parsedRedirectUri.hash !== ''
  ) {
    throw new Error(
      `${provider === 'google' ? 'Google' : '카카오'} callback 주소 설정을 확인해 주세요.`,
    );
  }
  return parsedRedirectUri.href;
}

/** Kakao PKCE transaction을 시작하고 authorization URL을 반환합니다. */
export async function startSocialOAuth(input: StartKakaoOAuthInput): Promise<string> {
  const provider = input.provider ?? 'kakao';
  const providerName = provider === 'google' ? 'Google' : '카카오';
  if (typeof window === 'undefined')
    throw new Error(`브라우저에서 ${providerName} 로그인을 시작해 주세요.`);

  const clientId = input.clientId?.trim();
  const configuredRedirectUri = input.redirectUri?.trim();
  if (!clientId || !configuredRedirectUri) {
    throw new Error(`${providerName} 로그인 설정이 완료되지 않았습니다.`);
  }

  const redirectUri = validateRedirectUri(configuredRedirectUri, provider);
  const state = createRandomBase64Url(32);
  const codeVerifier = createRandomBase64Url(64);
  const challengeBytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(codeVerifier),
  );
  const codeChallenge = btoa(String.fromCharCode(...new Uint8Array(challengeBytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
  const transaction: KakaoOAuthTransaction = {
    provider,
    state,
    codeVerifier,
    redirectUri,
    returnPath: sanitizeRedirectPath(input.returnPath, '/'),
    createdAt: Date.now(),
  };

  try {
    window.sessionStorage.setItem(
      `${TRANSACTION_STORAGE_PREFIX}${provider}.transaction.v1.${state}`,
      JSON.stringify(transaction),
    );
  } catch {
    throw new Error('브라우저 세션 저장소를 사용할 수 없어 로그인을 시작하지 못했습니다.');
  }

  const authorizationUrl = new URL(
    provider === 'kakao'
      ? 'https://kauth.kakao.com/oauth/authorize'
      : 'https://accounts.google.com/o/oauth2/v2/auth',
  );
  authorizationUrl.searchParams.set('response_type', 'code');
  authorizationUrl.searchParams.set('client_id', clientId);
  authorizationUrl.searchParams.set('redirect_uri', redirectUri);
  authorizationUrl.searchParams.set('state', state);
  authorizationUrl.searchParams.set('code_challenge', codeChallenge);
  authorizationUrl.searchParams.set('code_challenge_method', 'S256');
  if (provider === 'google') authorizationUrl.searchParams.set('scope', 'openid email profile');
  else authorizationUrl.searchParams.set('scope', 'account_email');
  return authorizationUrl.toString();
}

export function startKakaoOAuth(input: StartKakaoOAuthInput): Promise<string> {
  return startSocialOAuth({ ...input, provider: 'kakao' });
}

/** 저장된 Kakao transaction을 state 일치 여부와 만료 시각을 검사해 한 번만 소비합니다. */
export function consumeKakaoOAuthTransaction(
  provider: unknown,
  state: unknown,
): KakaoOAuthTransaction | null {
  if (
    typeof window === 'undefined' ||
    (provider !== 'kakao' && provider !== 'google') ||
    typeof state !== 'string' ||
    state.length < 20 ||
    state.length > 128
  ) {
    return null;
  }

  const storageKey = `${TRANSACTION_STORAGE_PREFIX}${provider}.transaction.v1.${state}`;
  let serializedTransaction: string | null;
  try {
    serializedTransaction = window.sessionStorage.getItem(storageKey);
    window.sessionStorage.removeItem(storageKey);
  } catch {
    return null;
  }
  if (serializedTransaction === null) return null;

  try {
    const parsedTransaction: unknown = JSON.parse(serializedTransaction);
    if (
      typeof parsedTransaction !== 'object' ||
      parsedTransaction === null ||
      !('provider' in parsedTransaction) ||
      parsedTransaction.provider !== provider ||
      !('state' in parsedTransaction) ||
      parsedTransaction.state !== state ||
      !('codeVerifier' in parsedTransaction) ||
      typeof parsedTransaction.codeVerifier !== 'string' ||
      !('redirectUri' in parsedTransaction) ||
      typeof parsedTransaction.redirectUri !== 'string' ||
      !('returnPath' in parsedTransaction) ||
      typeof parsedTransaction.returnPath !== 'string' ||
      sanitizeRedirectPath(parsedTransaction.returnPath, '/') !== parsedTransaction.returnPath ||
      !('createdAt' in parsedTransaction) ||
      typeof parsedTransaction.createdAt !== 'number' ||
      !Number.isFinite(parsedTransaction.createdAt) ||
      Date.now() - parsedTransaction.createdAt > TRANSACTION_TTL_MS ||
      parsedTransaction.createdAt > Date.now()
    ) {
      return null;
    }
    return {
      provider,
      state: parsedTransaction.state,
      codeVerifier: parsedTransaction.codeVerifier,
      redirectUri: parsedTransaction.redirectUri,
      returnPath: parsedTransaction.returnPath,
      createdAt: parsedTransaction.createdAt,
    };
  } catch {
    return null;
  }
}
