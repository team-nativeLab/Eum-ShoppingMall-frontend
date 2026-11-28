import { sanitizeRedirectPath } from '@eum/api/redirect';

const TRANSACTION_TTL_MS = 5 * 60 * 1000;
const TRANSACTION_STORAGE_PREFIX = 'eum.oauth.kakao.transaction.v1.';

export interface KakaoOAuthTransaction {
  provider: 'kakao';
  state: string;
  codeVerifier: string;
  redirectUri: string;
  returnPath: string;
  createdAt: number;
}

export interface StartKakaoOAuthInput {
  mode: 'mock' | 'real';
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

function validateRedirectUri(redirectUri: string): string {
  let parsedRedirectUri: URL;
  try {
    parsedRedirectUri = new URL(redirectUri);
  } catch {
    throw new Error('카카오 로그인 주소 설정을 확인해 주세요.');
  }
  if (
    parsedRedirectUri.protocol !== 'https:' ||
    parsedRedirectUri.origin !== window.location.origin ||
    parsedRedirectUri.pathname !== '/' ||
    parsedRedirectUri.search !== '' ||
    parsedRedirectUri.hash !== ''
  ) {
    throw new Error('카카오 callback 주소 설정을 확인해 주세요.');
  }
  return parsedRedirectUri.href;
}

/** Kakao PKCE transaction을 시작하고 authorization URL을 반환합니다. */
export async function startKakaoOAuth(input: StartKakaoOAuthInput): Promise<string> {
  if (input.mode !== 'real') throw new Error('목 데모에서는 카카오 로그인을 사용할 수 없습니다.');
  if (typeof window === 'undefined') throw new Error('브라우저에서 카카오 로그인을 시작해 주세요.');

  const clientId = input.clientId?.trim();
  const configuredRedirectUri = input.redirectUri?.trim();
  if (!clientId || !configuredRedirectUri) {
    throw new Error('카카오 로그인 설정이 완료되지 않았습니다.');
  }

  const redirectUri = validateRedirectUri(configuredRedirectUri);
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
    provider: 'kakao',
    state,
    codeVerifier,
    redirectUri,
    returnPath: sanitizeRedirectPath(input.returnPath, '/'),
    createdAt: Date.now(),
  };

  try {
    window.sessionStorage.setItem(
      `${TRANSACTION_STORAGE_PREFIX}${state}`,
      JSON.stringify(transaction),
    );
  } catch {
    throw new Error('브라우저 세션 저장소를 사용할 수 없어 로그인을 시작하지 못했습니다.');
  }

  const authorizationUrl = new URL('https://kauth.kakao.com/oauth/authorize');
  authorizationUrl.searchParams.set('response_type', 'code');
  authorizationUrl.searchParams.set('client_id', clientId);
  authorizationUrl.searchParams.set('redirect_uri', redirectUri);
  authorizationUrl.searchParams.set('state', state);
  authorizationUrl.searchParams.set('code_challenge', codeChallenge);
  authorizationUrl.searchParams.set('code_challenge_method', 'S256');
  authorizationUrl.searchParams.set('scope', 'account_email');
  return authorizationUrl.toString();
}

/** 저장된 Kakao transaction을 state 일치 여부와 만료 시각을 검사해 한 번만 소비합니다. */
export function consumeKakaoOAuthTransaction(
  provider: unknown,
  state: unknown,
): KakaoOAuthTransaction | null {
  if (
    typeof window === 'undefined' ||
    provider !== 'kakao' ||
    typeof state !== 'string' ||
    state.length < 20 ||
    state.length > 128
  ) {
    return null;
  }

  const storageKey = `${TRANSACTION_STORAGE_PREFIX}${state}`;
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
      parsedTransaction.provider !== 'kakao' ||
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
      provider: 'kakao',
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
