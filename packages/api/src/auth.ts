/**
 * 인증 클라이언트 공통 타입과 real 모드 스텁.
 *
 * 보안 전제:
 * - 화면의 로그인 확인·라우트 가드는 사용자 경험(UX)을 위한 것일 뿐입니다. 실제 인가는 서버가 합니다.
 * - 실제 연동은 HttpOnly 쿠키 세션을 전제로 합니다. 토큰을 localStorage 등 스크립트가 읽는 저장소에 두지 않습니다.
 * - 일반 회원과 관리자는 별개의 인증 클라이언트·세션을 씁니다. 비회원 주문은 없습니다.
 */
import type { ApiConfig } from './config';
import { ApiError } from './errors';
import { createApiClient } from './http-client';
import type { AdminUser, BusinessProfile, BuyerSessionMember } from './types';
import type { WithdrawalCheck } from './shop-api';

export const HOME_SERVICE_BENEFITS_STORAGE_KEY = 'eum.mock.home.service-benefits.v1';

/** localStorage와 같은 모양의 최소 저장소 인터페이스(목 데이터 저장용) */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** 저장소 키 열거를 지원하는 구현에서만 제공합니다. */
  keys?(): string[];
}

/** 메모리 저장소. SSR·테스트처럼 localStorage가 없을 때 씁니다. */
export function createMemoryStore(): KeyValueStore {
  const entries = new Map<string, string>();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
    keys: () => [...entries.keys()],
  };
}

/** 브라우저면 localStorage, 아니면(서버 렌더링 등) 메모리 저장소를 돌려주는 함수 */
export function getBrowserStore(): KeyValueStore {
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    const localStorage = window.localStorage;
    return {
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
      removeItem: (key) => localStorage.removeItem(key),
      keys: () => {
        const keys: string[] = [];
        for (let index = 0; index < localStorage.length; index += 1) {
          const key = localStorage.key(index);
          if (key !== null) keys.push(key);
        }
        return keys;
      },
    };
  }
  return createMemoryStore();
}

/** 일반 회원 로그인 입력 */
export interface MemberLoginInput {
  email: string;
  password: string;
}

export interface MemberLoginOptions {
  remember?: boolean;
}

export interface MemberSocialLoginOptions extends MemberLoginOptions {
  /** 취소 시 결과 반영을 막습니다. refresh cookie 순서를 위해 로그인 POST 자체는 중단하지 않습니다. */
  signal?: AbortSignal;
}

export interface MemberAuthRequestOptions {
  signal?: AbortSignal;
}

/**
 * 회원가입 입력은 호출 중에만 전달하며 목 인증도 비밀번호를 보관하지 않습니다.
 * 약관·인증 토큰 필드는 실연결 가입에서 필수입니다. 목 호출부와 타입을 맞추려고 optional로 두고,
 * 실연결 구현은 값이 없거나 동의가 true가 아니면 서버에 보내기 전에 거절합니다.
 */
export interface MemberSignupInput extends MemberLoginInput {
  name: string;
  accountType: 'personal';
  /** 실연결 가입은 true만 받습니다. */
  termsAgreed?: boolean;
  privacyAgreed?: boolean;
  marketingAgreed?: boolean;
  /** 이메일 인증 확인이 준 1회용 토큰입니다. 저장하거나 기록하지 않습니다. */
  emailVerificationToken?: string;
}

/**
 * 가입 결과는 로그인한 회원 정보(BuyerSessionMember)입니다. 목 가입만 회원 유형(accountType)을 함께 돌려주며,
 * 실연결은 서버 값이 없으므로 가입일·포인트 등을 합성하지 않습니다.
 */
export type MemberSignupResult = BuyerSessionMember & {
  accountType?: MemberSignupInput['accountType'];
};

/** 인증번호 발송 결과. expiresAt은 이 시각까지 인증번호를 입력할 수 있다는 뜻입니다. */
export interface MemberEmailCodeSendResult {
  expiresAt: string;
}

/** 인증번호 확인 결과. verificationToken은 가입 요청에 한 번만 넣을 수 있습니다. */
export interface MemberEmailVerificationResult {
  verificationToken: string;
  expiresAt: string;
}

/**
 * 가입 요청은 서버에서 성공했지만 뒤따른 자동 로그인이 실패한 경우의 오류입니다.
 * 계정은 이미 만들어졌으므로 호출부는 가입을 다시 보내지 말고 로그인으로 안내해야 합니다.
 */
export class SignupAutoLoginError extends ApiError {
  constructor() {
    super('HTTP', '가입은 완료되었습니다. 로그인해 주세요.');
    this.name = 'SignupAutoLoginError';
  }
}

/**
 * 가입 요청이 2xx로 끝났지만 201 Created가 아니고 본문도 JSON이 아니어서 가입 여부를 알 수 없는 경우입니다.
 * 자동 로그인을 시도하지 않고, 화면은 가입 여부를 확인하도록 안내합니다.
 */
export class SignupOutcomeUnknownError extends ApiError {
  constructor() {
    super('HTTP', '가입 여부를 확인해 주세요. 가입이 끝났다면 로그인해 주세요.');
    this.name = 'SignupOutcomeUnknownError';
  }
}

/** 관리자 로그인 입력 */
export interface AdminLoginInput {
  loginId: string;
  password: string;
}

/** 인증 함수 묶음. mock과 real이 같은 모양을 구현합니다. */
export interface AuthClient<TUser, TLoginInput> {
  login(input: TLoginInput): Promise<TUser>;
  logout(): Promise<void>;
  getCurrentUser(): Promise<TUser | null>;
}

export interface MemberAuthClient extends AuthClient<BuyerSessionMember, MemberLoginInput> {
  login(input: MemberLoginInput, options?: MemberLoginOptions): Promise<BuyerSessionMember>;
  getCurrentUser(options?: MemberAuthRequestOptions): Promise<BuyerSessionMember | null>;
  getAuthorizationHeader?(options?: MemberAuthRequestOptions): Promise<string | null>;
  /** 현재 메모리 Access token을 갱신 없이 읽습니다. OAuth 계정 연결에서만 스냅샷 용도로 씁니다. */
  getAccessTokenSnapshot?(): string | null;
  getMemberForAccessToken?(accessToken: string): Promise<BuyerSessionMember>;
  withAuthorization?<T>(
    request: (authorization: string) => Promise<T>,
    options?: MemberAuthRequestOptions,
  ): Promise<T>;
  acceptAccessToken?(
    accessToken: string,
    options?: MemberLoginOptions,
  ): Promise<BuyerSessionMember>;
}
export interface AdminAuthClient extends AuthClient<AdminUser, AdminLoginInput> {
  getCurrentUser(options?: AdminAuthRequestOptions): Promise<AdminUser | null>;
  getAuthorizationHeader?(options?: AdminAuthRequestOptions): Promise<string | null>;
  withAuthorization?<T>(
    request: (authorization: string) => Promise<T>,
    options?: AdminAuthRequestOptions,
  ): Promise<T>;
}

export interface AdminAuthRequestOptions {
  signal?: AbortSignal;
}

/** 이메일 중복 확인과 회원가입을 포함한 일반 회원 인증 클라이언트. */
export interface MemberAuthClientWithSignup extends MemberAuthClient {
  checkWithdrawal?(options?: MemberAuthRequestOptions): Promise<WithdrawalCheck>;
  withdraw?(
    input: { reason?: string; reasonDetail?: string; password?: string },
    options?: MemberAuthRequestOptions,
  ): Promise<void>;
  isEmailAvailable(email: string): Promise<boolean>;
  /** 실연결은 가입 뒤 같은 계정으로 자동 로그인하고 /me 결과를 돌려줍니다. 목은 목 회원을 돌려줍니다. */
  signup(input: MemberSignupInput): Promise<MemberSignupResult>;
  /** 실연결 전용입니다. 목 클라이언트는 구현하지 않으므로 호출부는 존재를 먼저 확인합니다. */
  sendSignupEmailCode?(input: { email: string }): Promise<MemberEmailCodeSendResult>;
  confirmSignupEmailCode?(input: {
    email: string;
    code: string;
  }): Promise<MemberEmailVerificationResult>;
  socialLogin?: (
    input: MemberSocialLoginInput,
    options?: MemberSocialLoginOptions,
  ) => Promise<MemberSocialLoginResult>;
  socialSignup?: (
    input: MemberSocialSignupInput,
    options?: MemberLoginOptions,
  ) => Promise<BuyerSessionMember>;
  updateMarketingConsent?(agreed: boolean): Promise<{ agreed: boolean; changedAt: string }>;
  getSocialAccounts?(options?: MemberAuthRequestOptions): Promise<MemberSocialAccount[]>;
  linkSocialAccount?(input: {
    provider: SocialAuthProvider;
    code: string;
    redirectUri: string;
    codeVerifier: string;
    authorization: string;
  }): Promise<MemberSocialAccount[]>;
  unlinkSocialAccount?(provider: SocialAuthProvider): Promise<void>;
  findEmail?(input: { name: string; phone: string }): Promise<void>;
  requestPasswordReset?(input: { email: string }): Promise<void>;
  confirmPasswordReset?(input: { email: string; code: string; newPassword: string }): Promise<void>;
  changePassword?(input: { currentPassword: string; newPassword: string }): Promise<void>;
  clearLocalSession?(): void;
}

export type SocialAuthProvider = 'google' | 'kakao';

export interface MemberSocialAccount {
  provider: SocialAuthProvider;
  email: string | null;
  linkedAt: string;
}

export interface MemberSocialLoginInput {
  provider: SocialAuthProvider;
  code: string;
  redirectUri: string;
  codeVerifier?: string;
}

export interface MemberSocialSignupInput {
  signupToken: string;
  name: string;
  termsAgreed: true;
  privacyAgreed: true;
  marketingAgreed: boolean;
  phone?: string;
  identityVerificationId?: string;
}

export type MemberSocialLoginResult =
  | { signupRequired: false; member: BuyerSessionMember }
  | {
      signupRequired: true;
      signupToken: string;
      signupTokenExpiresIn: number;
      provider: SocialAuthProvider;
      email: string;
      name: string | null;
    };

// 아직 연결되지 않은 인증 엔드포인트를 부르면 바로 실패시키는 함수
function notImplemented(endpointName: string): () => Promise<never> {
  return () =>
    Promise.reject(
      new ApiError('NOT_IMPLEMENTED', `실제 인증 API(${endpointName})는 아직 연결되지 않았습니다.`),
    );
}

const MEMBER_REFRESH_PREFERENCE_KEY = 'eum.member-auth.refresh-preference.v1';
const MEMBER_REFRESH_PERSISTENT = 'remember';
const MEMBER_REFRESH_SESSION = 'session';

interface MemberAccessTokenResponse {
  accessToken: string;
  expiresIn: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUnauthorized(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 401 ||
      error.serverCode === 'TOKEN_EXPIRED' ||
      error.serverCode === 'UNAUTHORIZED')
  );
}

// 2xx인데 본문을 JSON으로 읽지 못한 경우를 가려냅니다(http-client가 status를 붙여 INVALID_RESPONSE로 던집니다).
function isSuccessWithUnreadableBody(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.code === 'INVALID_RESPONSE' &&
    error.status !== undefined &&
    error.status >= 200 &&
    error.status < 300
  );
}

function isAccessTokenExpired(error: unknown): boolean {
  return error instanceof ApiError && error.serverCode === 'TOKEN_EXPIRED';
}

function readMemberAccessTokenResponse(response: unknown): MemberAccessTokenResponse {
  if (
    !isRecord(response) ||
    typeof response.accessToken !== 'string' ||
    response.accessToken.trim() === '' ||
    response.accessToken.trim() !== response.accessToken ||
    typeof response.expiresIn !== 'number' ||
    !Number.isFinite(response.expiresIn) ||
    response.expiresIn <= 0
  ) {
    throw new ApiError('INVALID_RESPONSE', '인증 서버 응답 형식이 올바르지 않습니다.');
  }
  return { accessToken: response.accessToken, expiresIn: response.expiresIn };
}

function assertVoidAuthResponse(response: unknown): void {
  if (response !== undefined && response !== null) {
    throw new ApiError('INVALID_RESPONSE', '인증 API 응답 형식이 올바르지 않습니다.');
  }
}

function readSocialSignupRequiredResponse(
  response: unknown,
): Extract<MemberSocialLoginResult, { signupRequired: true }> {
  const provider =
    isRecord(response) && typeof response.provider === 'string'
      ? response.provider.toLowerCase()
      : null;
  if (
    !isRecord(response) ||
    response.signupRequired !== true ||
    typeof response.signupToken !== 'string' ||
    response.signupToken.trim() === '' ||
    (provider !== 'google' && provider !== 'kakao') ||
    typeof response.email !== 'string' ||
    response.email.trim() === '' ||
    typeof response.signupTokenExpiresIn !== 'number' ||
    !Number.isSafeInteger(response.signupTokenExpiresIn) ||
    response.signupTokenExpiresIn <= 0 ||
    (response.name !== undefined && response.name !== null && typeof response.name !== 'string')
  ) {
    throw new ApiError('INVALID_RESPONSE', '소셜 가입 응답 형식이 올바르지 않습니다.');
  }
  return {
    signupRequired: true,
    signupToken: response.signupToken,
    signupTokenExpiresIn: response.signupTokenExpiresIn,
    provider,
    email: response.email,
    name: typeof response.name === 'string' ? response.name : null,
  };
}

function readMemberId(value: unknown): string | null {
  if (typeof value === 'string' && value.trim() !== '') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  return null;
}

function readMemberResponse(response: unknown): BuyerSessionMember {
  const id = isRecord(response) ? readMemberId(response.id) : null;
  if (
    !isRecord(response) ||
    id === null ||
    typeof response.email !== 'string' ||
    typeof response.name !== 'string' ||
    (typeof response.phone !== 'string' && response.phone !== null) ||
    typeof response.joinedAt !== 'string' ||
    Number.isNaN(Date.parse(response.joinedAt)) ||
    typeof response.marketingAgreed !== 'boolean' ||
    (response.role !== 'USER' && response.role !== null) ||
    typeof response.hasPassword !== 'boolean'
  ) {
    throw new ApiError('INVALID_RESPONSE', '회원 정보 응답 형식이 올바르지 않습니다.');
  }
  return {
    id,
    email: response.email,
    name: response.name,
    phone: response.phone,
    joinedAt: response.joinedAt,
    marketingAgreed: response.marketingAgreed,
    business: readBusinessProfile(response.business),
  };
}

/**
 * 사업자 신청 정보는 로그인·세션 확립과 분리해 읽습니다.
 * 누락·null·형식 오류는 모두 null로 두어 사업자 정보 때문에 로그인이 실패하지 않게 합니다.
 */
function readBusinessProfile(value: unknown): BusinessProfile | null {
  if (!isRecord(value)) return null;
  const { status } = value;
  if (status !== 'PENDING' && status !== 'APPROVED' && status !== 'REJECTED') return null;
  if (
    typeof value.businessRegistrationNumber !== 'string' ||
    typeof value.companyName !== 'string' ||
    typeof value.representative !== 'string' ||
    !isDateTimeString(value.requestedAt)
  )
    return null;
  const { reviewedAt, rejectReason } = value;
  if (reviewedAt !== undefined && reviewedAt !== null && !isDateTimeString(reviewedAt)) return null;
  if (rejectReason !== undefined && rejectReason !== null && typeof rejectReason !== 'string')
    return null;
  return {
    status,
    businessRegistrationNumber: value.businessRegistrationNumber,
    companyName: value.companyName,
    representative: value.representative,
    requestedAt: value.requestedAt,
    reviewedAt: reviewedAt ?? null,
    rejectReason: rejectReason ?? null,
  };
}

function readSocialAccounts(response: unknown): MemberSocialAccount[] {
  if (!Array.isArray(response))
    throw new ApiError('INVALID_RESPONSE', '연결된 소셜 계정 응답 형식이 올바르지 않습니다.');
  return response.map((item) => {
    if (
      !isRecord(item) ||
      Object.keys(item).some((key) => !['provider', 'email', 'linkedAt'].includes(key)) ||
      (item.provider !== 'KAKAO' && item.provider !== 'GOOGLE') ||
      (item.email !== null && typeof item.email !== 'string') ||
      (typeof item.email === 'string' && item.email.trim() === '') ||
      typeof item.linkedAt !== 'string' ||
      item.linkedAt.trim() === '' ||
      Number.isNaN(Date.parse(item.linkedAt))
    )
      throw new ApiError('INVALID_RESPONSE', '연결된 소셜 계정 응답 형식이 올바르지 않습니다.');
    return {
      provider: item.provider.toLowerCase() as SocialAuthProvider,
      email: item.email,
      linkedAt: item.linkedAt,
    };
  });
}

function isDateTimeString(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function readEmailCodeSendResult(response: unknown): MemberEmailCodeSendResult {
  if (!isRecord(response) || !isDateTimeString(response.expiresAt)) {
    throw new ApiError('INVALID_RESPONSE', '인증번호 발송 응답 형식이 올바르지 않습니다.');
  }
  return { expiresAt: response.expiresAt };
}

function readEmailVerificationResult(response: unknown): MemberEmailVerificationResult {
  if (
    !isRecord(response) ||
    typeof response.verificationToken !== 'string' ||
    response.verificationToken.trim() === '' ||
    !isDateTimeString(response.expiresAt)
  ) {
    throw new ApiError('INVALID_RESPONSE', '인증번호 확인 응답 형식이 올바르지 않습니다.');
  }
  return { verificationToken: response.verificationToken, expiresAt: response.expiresAt };
}

function waitForPromiseOrAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal === undefined) return promise;
  const getAbortReason = () =>
    signal.reason ?? new DOMException('요청이 취소되었습니다.', 'AbortError');
  if (signal.aborted) return Promise.reject(getAbortReason());
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener('abort', handleAbort);
    const handleAbort = () => {
      cleanup();
      reject(getAbortReason());
    };
    signal.addEventListener('abort', handleAbort, { once: true });
    if (signal.aborted) {
      handleAbort();
      return;
    }
    promise.then(
      (result) => {
        cleanup();
        resolve(result);
      },
      (failure: unknown) => {
        cleanup();
        reject(failure);
      },
    );
  });
}

function removePersistentRefreshPreference(): void {
  try {
    window.localStorage.removeItem(MEMBER_REFRESH_PREFERENCE_KEY);
  } catch {
    try {
      // 삭제가 막혀도 다음 브라우저 세션에서 이전 remember 값이 되살아나지 않게 덮어씁니다.
      window.localStorage.setItem(MEMBER_REFRESH_PREFERENCE_KEY, MEMBER_REFRESH_SESSION);
    } catch {
      // localStorage 읽기·쓰기와 삭제가 모두 막히면 현재 클라이언트의 memory/session 표식만 적용됩니다.
    }
  }
}

function readRefreshPreference(): 'remember' | 'session' | 'none' {
  if (typeof window === 'undefined') return 'none';
  try {
    if (window.sessionStorage.getItem(MEMBER_REFRESH_PREFERENCE_KEY) === MEMBER_REFRESH_SESSION)
      return 'session';
  } catch {
    // 한 저장소를 읽지 못해도 다른 저장소의 설정은 확인합니다.
  }
  try {
    if (window.localStorage.getItem(MEMBER_REFRESH_PREFERENCE_KEY) === MEMBER_REFRESH_PERSISTENT)
      return 'remember';
  } catch {
    // localStorage 접근이 막혀도 sessionStorage 확인 결과는 유지합니다.
  }
  return 'none';
}

function writeRefreshPreference(remember: boolean): 'remember' | 'session' {
  const preference = remember ? 'remember' : 'session';
  if (typeof window !== 'undefined') {
    if (remember) {
      try {
        window.localStorage.setItem(MEMBER_REFRESH_PREFERENCE_KEY, MEMBER_REFRESH_PERSISTENT);
      } catch {
        // 이 값은 재방문 편의를 위한 설정이며, 서버 인증의 근거로 사용하지 않습니다.
      }
      try {
        window.sessionStorage.removeItem(MEMBER_REFRESH_PREFERENCE_KEY);
      } catch {
        // 남은 session marker는 다음 읽기에서 우선해 현재 세션 범위를 유지합니다.
      }
    } else {
      removePersistentRefreshPreference();
      try {
        window.sessionStorage.setItem(MEMBER_REFRESH_PREFERENCE_KEY, MEMBER_REFRESH_SESSION);
      } catch {
        // 이 값은 재방문 편의를 위한 설정이며, 서버 인증의 근거로 사용하지 않습니다.
      }
    }
  }
  return preference;
}

function clearRefreshPreference(): void {
  if (typeof window === 'undefined') return;
  removePersistentRefreshPreference();
  try {
    window.sessionStorage.removeItem(MEMBER_REFRESH_PREFERENCE_KEY);
  } catch {
    // 저장소 오류와 관계없이 메모리 선호도는 호출부에서 지웁니다.
  }
}

/** real 모드 회원 인증은 access token을 이 클라이언트 인스턴스 메모리에만 둡니다. */
export function createRealMemberAuth(config: ApiConfig): MemberAuthClientWithSignup {
  const client = createApiClient(config.baseUrl);
  let accessToken: string | null = null;
  let refreshPreference = readRefreshPreference();
  let refreshRequest: { revision: number; promise: Promise<string | null> } | null = null;
  let sessionRevision = 0;
  let cookieMutationQueue: Promise<void> = Promise.resolve();

  const clearLocalSession = (): void => {
    sessionRevision += 1;
    accessToken = null;
    refreshPreference = 'none';
    clearRefreshPreference();
  };

  const serializeCookieMutation = <T>(operation: () => Promise<T>): Promise<T> => {
    const pendingMutation = cookieMutationQueue.then(async () => {
      const lockManager = globalThis.navigator?.locks;
      if (lockManager === undefined) return operation();
      return lockManager.request(
        'eum.member-auth.cookie-mutation',
        { mode: 'exclusive' },
        operation,
      );
    });
    cookieMutationQueue = pendingMutation.then(
      () => undefined,
      () => undefined,
    );
    return pendingMutation;
  };

  const requestMember = async (
    token: string,
    signal?: AbortSignal,
  ): Promise<BuyerSessionMember> => {
    const response = await client.request('/api/v1/me', {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'omit',
      signal,
      requireEnvelope: true,
    });
    return readMemberResponse(response);
  };

  const refreshAccessToken = async (signal?: AbortSignal): Promise<string | null> => {
    if (refreshPreference === 'none') return null;
    const requestRevision = sessionRevision;
    let currentRefresh = refreshRequest?.revision === requestRevision ? refreshRequest : null;
    if (currentRefresh === null) {
      const pendingRefresh = (async () => {
        try {
          const response = await serializeCookieMutation(() =>
            client.request('/api/v1/auth/refresh', {
              method: 'POST',
              credentials: 'include',
              requireEnvelope: true,
            }),
          );
          const tokenResponse = readMemberAccessTokenResponse(response);
          if (requestRevision !== sessionRevision) return null;
          accessToken = tokenResponse.accessToken;
          return tokenResponse.accessToken;
        } catch (refreshFailure: unknown) {
          if (requestRevision === sessionRevision) {
            accessToken = null;
            if (isUnauthorized(refreshFailure)) {
              refreshPreference = 'none';
              clearRefreshPreference();
            }
          }
          if (isUnauthorized(refreshFailure)) return null;
          throw refreshFailure;
        }
      })();

      const newRefresh = { revision: requestRevision, promise: pendingRefresh };
      refreshRequest = newRefresh;
      void pendingRefresh.then(
        () => {
          if (refreshRequest === newRefresh) refreshRequest = null;
        },
        () => {
          if (refreshRequest === newRefresh) refreshRequest = null;
        },
      );
      currentRefresh = newRefresh;
    }
    // refresh는 회전 cookie 변경을 끝까지 처리하고, 취소는 이 호출자의 대기만 중단합니다.
    return await waitForPromiseOrAbort(currentRefresh.promise, signal);
  };

  const getCurrentUser = async (
    options?: MemberAuthRequestOptions,
  ): Promise<BuyerSessionMember | null> => {
    const requestRevision = sessionRevision;
    let token = accessToken;
    if (token === null) {
      token = await refreshAccessToken(options?.signal);
      if (requestRevision !== sessionRevision) return null;
      if (token === null) return null;
    }

    try {
      const member = await requestMember(token, options?.signal);
      return requestRevision === sessionRevision && token === accessToken ? member : null;
    } catch (memberFailure: unknown) {
      if (requestRevision !== sessionRevision) return null;
      if (!isUnauthorized(memberFailure)) throw memberFailure;
      let refreshedToken: string | null;
      if (token !== accessToken) {
        refreshedToken =
          refreshRequest?.revision === requestRevision
            ? await waitForPromiseOrAbort(refreshRequest.promise, options?.signal)
            : accessToken;
      } else {
        accessToken = null;
        refreshedToken = await refreshAccessToken(options?.signal);
      }
      if (requestRevision !== sessionRevision) return null;
      if (refreshedToken === null) return null;
      try {
        const member = await requestMember(refreshedToken, options?.signal);
        return requestRevision === sessionRevision && refreshedToken === accessToken
          ? member
          : null;
      } catch (retryFailure: unknown) {
        if (
          requestRevision === sessionRevision &&
          refreshedToken === accessToken &&
          isUnauthorized(retryFailure)
        ) {
          accessToken = null;
        }
        throw retryFailure;
      }
    }
  };

  const getAuthorizationHeader = async (
    options?: MemberAuthRequestOptions,
  ): Promise<string | null> => {
    const requestRevision = sessionRevision;
    const token = accessToken ?? (await refreshAccessToken(options?.signal));
    if (requestRevision !== sessionRevision || token === null || token !== accessToken) return null;
    return `Bearer ${token}`;
  };

  const withAuthorization = async <T>(
    request: (authorization: string) => Promise<T>,
    options?: MemberAuthRequestOptions,
  ): Promise<T> => {
    const requestRevision = sessionRevision;
    const token = accessToken ?? (await refreshAccessToken(options?.signal));
    if (requestRevision !== sessionRevision || token === null || token !== accessToken) {
      throw new ApiError('INVALID_CREDENTIALS', '로그인이 필요합니다.');
    }
    try {
      return await request(`Bearer ${token}`);
    } catch (requestFailure: unknown) {
      if (requestRevision !== sessionRevision || !isAccessTokenExpired(requestFailure))
        throw requestFailure;
      let refreshedToken: string | null;
      if (token !== accessToken) {
        refreshedToken =
          refreshRequest?.revision === requestRevision
            ? await waitForPromiseOrAbort(refreshRequest.promise, options?.signal)
            : accessToken;
      } else {
        accessToken = null;
        refreshedToken = await refreshAccessToken(options?.signal);
      }
      if (requestRevision !== sessionRevision || refreshedToken === null) throw requestFailure;
      try {
        return await request(`Bearer ${refreshedToken}`);
      } catch (retryFailure: unknown) {
        if (
          requestRevision === sessionRevision &&
          refreshedToken === accessToken &&
          isAccessTokenExpired(retryFailure)
        ) {
          accessToken = null;
        }
        throw retryFailure;
      }
    }
  };

  // 가입 뒤 자동 로그인에서 같은 클라이언트의 login을 다시 쓰도록 객체를 이름 붙여 둡니다.
  const realMemberAuth: MemberAuthClientWithSignup = {
    async acceptAccessToken(token, options = {}) {
      if (token.trim() === '' || token.trim() !== token)
        throw new ApiError('INVALID_RESPONSE', '인증 서버 응답 형식이 올바르지 않습니다.');
      sessionRevision += 1;
      const currentRevision = sessionRevision;
      accessToken = token;
      refreshPreference = writeRefreshPreference(options.remember === true);
      try {
        const member = await getCurrentUser();
        if (currentRevision !== sessionRevision || member === null)
          throw new ApiError('INVALID_RESPONSE', '로그인한 회원 정보를 확인할 수 없습니다.');
        return member;
      } catch (loginFailure: unknown) {
        if (currentRevision === sessionRevision) {
          try {
            await realMemberAuth.logout();
          } catch {
            // Preserve the profile failure; logout clears local state even when the server rejects it.
          }
        }
        throw loginFailure;
      }
    },
    login(input, options = {}) {
      sessionRevision += 1;
      const loginRevision = sessionRevision;
      return (async () => {
        const response = await serializeCookieMutation(() =>
          client.request('/api/v1/auth/login', {
            method: 'POST',
            json: { email: input.email, password: input.password },
            credentials: 'include',
            requireEnvelope: true,
          }),
        );
        const tokenResponse = readMemberAccessTokenResponse(response);
        if (loginRevision !== sessionRevision) {
          throw new ApiError(
            'INVALID_RESPONSE',
            '로그인 세션이 변경되어 응답을 사용할 수 없습니다.',
          );
        }
        accessToken = tokenResponse.accessToken;
        refreshPreference = writeRefreshPreference(options.remember === true);
        try {
          const member = await getCurrentUser();
          if (loginRevision !== sessionRevision) {
            throw new ApiError(
              'INVALID_RESPONSE',
              '로그인 세션이 변경되어 응답을 사용할 수 없습니다.',
            );
          }
          if (member === null) {
            throw new ApiError('INVALID_RESPONSE', '로그인한 회원 정보를 확인할 수 없습니다.');
          }
          return member;
        } catch (loginFailure: unknown) {
          if (loginRevision === sessionRevision) {
            accessToken = null;
            refreshPreference = 'none';
            clearRefreshPreference();
          }
          throw loginFailure;
        }
      })();
    },
    async socialLogin(input, options = {}) {
      if (
        input.code.trim() === '' ||
        input.redirectUri.trim() === '' ||
        (input.codeVerifier !== undefined && input.codeVerifier.trim() === '')
      ) {
        throw new ApiError('VALIDATION', '소셜 로그인 요청 정보가 올바르지 않습니다.');
      }
      sessionRevision += 1;
      const loginRevision = sessionRevision;
      accessToken = null;
      // The login response may set a refresh cookie. Keep this mutation queued until the server
      // responds so a cancellation-triggered logout cannot clear the cookie before it is set.
      const response = await serializeCookieMutation(() =>
        client.request(`/api/v1/auth/social/${input.provider}/login`, {
          method: 'POST',
          json: {
            code: input.code,
            redirectUri: input.redirectUri,
            ...(input.codeVerifier === undefined ? {} : { codeVerifier: input.codeVerifier }),
          },
          credentials: 'include',
          requireEnvelope: true,
        }),
      );
      if (options.signal?.aborted) {
        throw new DOMException('소셜 로그인이 취소되었습니다.', 'AbortError');
      }
      if (!isRecord(response) || typeof response.signupRequired !== 'boolean') {
        throw new ApiError('INVALID_RESPONSE', '소셜 로그인 응답 형식이 올바르지 않습니다.');
      }
      if (response.signupRequired) {
        const signupResponse = readSocialSignupRequiredResponse(response);
        if (loginRevision !== sessionRevision) {
          throw new ApiError(
            'INVALID_RESPONSE',
            '로그인 세션이 변경되어 응답을 사용할 수 없습니다.',
          );
        }
        if (signupResponse.provider !== input.provider) {
          throw new ApiError('INVALID_RESPONSE', '소셜 로그인 제공자가 응답과 일치하지 않습니다.');
        }
        return signupResponse;
      }

      const tokenResponse = readMemberAccessTokenResponse(response);
      if (loginRevision !== sessionRevision) {
        throw new ApiError('INVALID_RESPONSE', '로그인 세션이 변경되어 응답을 사용할 수 없습니다.');
      }
      accessToken = tokenResponse.accessToken;
      refreshPreference = writeRefreshPreference(options.remember === true);
      try {
        const member = await getCurrentUser({ signal: options.signal });
        if (loginRevision !== sessionRevision || member === null) {
          throw new ApiError('INVALID_RESPONSE', '로그인한 회원 정보를 확인할 수 없습니다.');
        }
        return { signupRequired: false, member };
      } catch (loginFailure: unknown) {
        if (loginRevision === sessionRevision) {
          accessToken = null;
          refreshPreference = 'none';
          clearRefreshPreference();
        }
        throw loginFailure;
      }
    },
    async socialSignup(input, options = {}) {
      if (
        input.signupToken.trim() === '' ||
        input.name.trim() === '' ||
        input.termsAgreed !== true ||
        input.privacyAgreed !== true
      ) {
        throw new ApiError('VALIDATION', '소셜 회원가입 정보를 확인해 주세요.');
      }
      sessionRevision += 1;
      const signupRevision = sessionRevision;
      const response = await serializeCookieMutation(() =>
        client.request('/api/v1/auth/social/signup', {
          method: 'POST',
          json: {
            signupToken: input.signupToken,
            name: input.name.trim(),
            termsAgreed: true,
            privacyAgreed: true,
            marketingAgreed: input.marketingAgreed,
            ...(input.phone === undefined ? {} : { phone: input.phone }),
            ...(input.identityVerificationId === undefined
              ? {}
              : { identityVerificationId: input.identityVerificationId }),
          },
          credentials: 'include',
          requireEnvelope: true,
        }),
      );
      const tokenResponse = readMemberAccessTokenResponse(response);
      if (signupRevision !== sessionRevision) {
        throw new ApiError('INVALID_RESPONSE', '로그인 세션이 변경되어 응답을 사용할 수 없습니다.');
      }
      accessToken = tokenResponse.accessToken;
      refreshPreference = writeRefreshPreference(options.remember === true);
      try {
        const member = await getCurrentUser();
        if (signupRevision !== sessionRevision || member === null) {
          throw new ApiError('INVALID_RESPONSE', '가입한 회원 정보를 확인할 수 없습니다.');
        }
        return member;
      } catch (signupFailure: unknown) {
        if (signupRevision === sessionRevision) {
          accessToken = null;
          refreshPreference = 'none';
          clearRefreshPreference();
        }
        throw signupFailure;
      }
    },
    logout() {
      return (async () => {
        sessionRevision += 1;
        const logoutRevision = sessionRevision;
        // 서버는 Authorization으로 받은 Access 토큰도 바로 폐기하므로, 비우기 전에 값을 캡처합니다.
        const logoutAuthorization = accessToken === null ? undefined : `Bearer ${accessToken}`;
        accessToken = null;
        refreshPreference = 'none';
        clearRefreshPreference();
        // 빈 JSON 객체({})를 application/json으로 보냅니다. JSON Content-Type은 보조 방어입니다. 교차 출처 fetch에 CORS 사전 요청을 강제합니다. 주된 방어는 서버의 SameSite 쿠키 설정과 CORS 허용 목록이며, 이는 서버에서 확인해야 합니다.
        const sendLogout = (authorization: string | undefined) =>
          client.request('/api/v1/auth/logout', {
            method: 'POST',
            json: {},
            headers: authorization === undefined ? undefined : { Authorization: authorization },
            credentials: 'include',
          });
        try {
          await serializeCookieMutation(async () => {
            try {
              await sendLogout(logoutAuthorization);
            } catch (logoutFailure: unknown) {
              // 만료된 Access 토큰은 로그아웃에서 401로 거절될 수 있습니다. 그때는 토큰 없이 한 번 더 보내 Refresh 쿠키 폐기를 시도합니다.
              if (logoutAuthorization === undefined || !isUnauthorized(logoutFailure)) {
                throw logoutFailure;
              }
              await sendLogout(undefined);
            }
          });
        } finally {
          if (logoutRevision === sessionRevision) {
            accessToken = null;
            refreshPreference = 'none';
            clearRefreshPreference();
          }
        }
      })();
    },
    getCurrentUser,
    checkWithdrawal: async (options) =>
      withAuthorization(async (authorization) => {
        const value = await client.request('/api/v1/me/withdrawal-check', {
          headers: { Authorization: authorization },
          credentials: 'omit',
          signal: options?.signal,
          requireEnvelope: true,
        });
        if (typeof value !== 'object' || value === null || Array.isArray(value))
          throw new ApiError('INVALID_RESPONSE', '탈퇴 가능 여부 응답 형식이 올바르지 않습니다.');
        const record = value as Record<string, unknown>;
        if (
          typeof record.withdrawable !== 'boolean' ||
          typeof record.passwordRequired !== 'boolean' ||
          !Number.isSafeInteger(record.activeOrderCount) ||
          Number(record.activeOrderCount) < 0
        )
          throw new ApiError('INVALID_RESPONSE', '탈퇴 가능 여부 응답 형식이 올바르지 않습니다.');
        return {
          withdrawable: record.withdrawable,
          activeOrderCount: Number(record.activeOrderCount),
          passwordRequired: record.passwordRequired,
        };
      }, options),
    withdraw: async (input, options) => {
      if (
        (input.reason !== undefined && input.reason.length > 50) ||
        (input.reasonDetail !== undefined && input.reasonDetail.length > 500) ||
        (input.password !== undefined && input.password.length > 64)
      )
        throw new ApiError('VALIDATION', '탈퇴 입력 길이를 확인해 주세요.');
      const body: Record<string, string> = {};
      if (input.reason !== undefined) body.reason = input.reason;
      if (input.reasonDetail !== undefined) body.reasonDetail = input.reasonDetail;
      if (input.password !== undefined) body.password = input.password;
      await withAuthorization(async (authorization) => {
        await client.request('/api/v1/me', {
          method: 'DELETE',
          headers: { Authorization: authorization },
          json: body,
          credentials: 'omit',
          signal: options?.signal,
          requireEnvelope: true,
          allowVoidEnvelope: true,
        });
      }, options);
      clearLocalSession();
    },
    getAuthorizationHeader,
    getAccessTokenSnapshot: () => accessToken,
    getMemberForAccessToken: async (token) => {
      if (token.trim() === '') throw new ApiError('INVALID_CREDENTIALS', '로그인이 필요합니다.');
      return requestMember(token);
    },
    withAuthorization,
    clearLocalSession,
    findEmail: async ({ name, phone }) => {
      const requestedName = name.trim();
      const phoneDigits = phone.replaceAll('-', '');
      const isValidPhone =
        /^01[016789]\d{7,8}$/.test(phoneDigits) &&
        (/^01[016789]-\d{3,4}-\d{4}$/.test(phone) || /^01[016789]\d{7,8}$/.test(phone));
      if (requestedName === '' || !isValidPhone) {
        throw new ApiError('VALIDATION', '이름과 휴대폰 번호를 확인해 주세요.');
      }
      const response = await client.request('/api/v1/auth/find-email', {
        method: 'POST',
        json: { name: requestedName, phone },
        credentials: 'omit',
        requireEnvelope: true,
        allowVoidEnvelope: true,
      });
      assertVoidAuthResponse(response);
    },
    requestPasswordReset: async ({ email }) => {
      const requestedEmail = email.trim();
      if (requestedEmail === '') throw new ApiError('VALIDATION', '이메일을 입력해 주세요.');
      const response = await client.request('/api/v1/auth/password-reset', {
        method: 'POST',
        json: { email: requestedEmail },
        credentials: 'omit',
        requireEnvelope: true,
        allowVoidEnvelope: true,
      });
      assertVoidAuthResponse(response);
    },
    confirmPasswordReset: async ({ email, code, newPassword }) => {
      const requestedEmail = email.trim();
      if (
        requestedEmail === '' ||
        !/^[A-Za-z0-9]{6}$/.test(code) ||
        !/^[\x21-\x7e]{8,64}$/.test(newPassword)
      ) {
        throw new ApiError('VALIDATION', '이메일, 인증번호와 새 비밀번호를 확인해 주세요.');
      }
      const response = await client.request('/api/v1/auth/password-reset/confirm', {
        method: 'POST',
        json: { email: requestedEmail, code, newPassword },
        credentials: 'omit',
        requireEnvelope: true,
        allowVoidEnvelope: true,
      });
      assertVoidAuthResponse(response);
      clearLocalSession();
    },
    changePassword: async ({ currentPassword, newPassword }) => {
      if (currentPassword.length === 0 || !/^[\x21-\x7e]{8,64}$/.test(newPassword)) {
        throw new ApiError('VALIDATION', '현재 비밀번호와 새 비밀번호를 확인해 주세요.');
      }
      const response = await withAuthorization((authorization) =>
        client.request('/api/v1/me/password', {
          method: 'PATCH',
          json: { currentPassword, newPassword },
          headers: { Authorization: authorization },
          credentials: 'omit',
          requireEnvelope: true,
          allowVoidEnvelope: true,
        }),
      );
      assertVoidAuthResponse(response);
    },
    isEmailAvailable: notImplemented('member.isEmailAvailable'),
    // 가입 요청은 쿠키를 보내지 않습니다(로그인 전 호출). 성공하면 같은 계정으로 login을 재사용해 /me 결과를 돌려줍니다.
    signup: async (input) => {
      if (
        input.accountType !== 'personal' ||
        input.email.trim() === '' ||
        input.password === '' ||
        input.name.trim() === ''
      ) {
        throw new ApiError('VALIDATION', '회원가입 정보를 확인해 주세요.');
      }
      // 서버로 보내기 전에 약관 동의와 인증 토큰을 확인합니다(실패를 가입 요청 뒤에 드러내지 않습니다).
      if (input.termsAgreed !== true || input.privacyAgreed !== true) {
        throw new ApiError('VALIDATION', '필수 약관에 동의해 주세요.');
      }
      const emailVerificationToken = input.emailVerificationToken;
      if (emailVerificationToken === undefined || emailVerificationToken.trim() === '') {
        throw new ApiError('VALIDATION', '이메일 인증을 먼저 해 주세요.');
      }
      const email = input.email.trim();
      try {
        await client.request('/api/v1/auth/signup', {
          method: 'POST',
          json: {
            email,
            password: input.password,
            name: input.name.trim(),
            termsAgreed: true,
            privacyAgreed: true,
            marketingAgreed: input.marketingAgreed === true,
            emailVerificationToken,
          },
          credentials: 'omit',
        });
      } catch (signupFailure: unknown) {
        if (!isSuccessWithUnreadableBody(signupFailure)) throw signupFailure;
        // 201 Created(Swagger SignupRequest 응답 코드)만 가입 완료로 봅니다. 201이 아닌 2xx 본문 오류는 가입 여부를 알 수 없으므로 자동 로그인하지 않습니다.
        if (!(signupFailure instanceof ApiError) || signupFailure.status !== 201) {
          throw new SignupOutcomeUnknownError();
        }
      }
      // 가입 응답 본문은 쓰지 않습니다. 회원 정보는 아래 자동 로그인 뒤 /me에서 가져옵니다.
      try {
        return await realMemberAuth.login({ email, password: input.password });
      } catch {
        throw new SignupAutoLoginError();
      }
    },
    sendSignupEmailCode: async ({ email }) => {
      const requestedEmail = email.trim();
      if (requestedEmail === '') throw new ApiError('VALIDATION', '이메일을 입력해 주세요.');
      const response = await client.request('/api/v1/auth/email-verifications', {
        method: 'POST',
        json: { email: requestedEmail },
        credentials: 'omit',
        requireEnvelope: true,
      });
      return readEmailCodeSendResult(response);
    },
    confirmSignupEmailCode: async ({ email, code }) => {
      const requestedEmail = email.trim();
      if (requestedEmail === '' || !/^[A-Za-z0-9]{6}$/.test(code)) {
        throw new ApiError('VALIDATION', '인증번호 6자리를 확인해 주세요.');
      }
      const response = await client.request('/api/v1/auth/email-verifications/confirm', {
        method: 'POST',
        json: { email: requestedEmail, code },
        credentials: 'omit',
        requireEnvelope: true,
      });
      return readEmailVerificationResult(response);
    },
    updateMarketingConsent: async (agreed) => {
      if (typeof agreed !== 'boolean')
        throw new ApiError('VALIDATION', '동의 상태를 확인해 주세요.');
      const response = await withAuthorization((authorization) =>
        client.request('/api/v1/me/marketing-consent', {
          method: 'PUT',
          json: { agreed },
          headers: { Authorization: authorization },
          credentials: 'omit',
          requireEnvelope: true,
        }),
      );
      if (
        !isRecord(response) ||
        typeof response.agreed !== 'boolean' ||
        typeof response.changedAt !== 'string' ||
        Number.isNaN(Date.parse(response.changedAt))
      ) {
        throw new ApiError('INVALID_RESPONSE', '마케팅 동의 응답 형식이 올바르지 않습니다.');
      }
      return { agreed: response.agreed, changedAt: response.changedAt };
    },
    getSocialAccounts: async (options) => {
      const response = await withAuthorization(
        (authorization) =>
          client.request('/api/v1/me/social-accounts', {
            headers: { Authorization: authorization },
            signal: options?.signal,
            requireEnvelope: true,
          }),
        options,
      );
      return readSocialAccounts(response);
    },
    linkSocialAccount: async ({ provider, code, redirectUri, codeVerifier, authorization }) => {
      if (
        (provider !== 'google' && provider !== 'kakao') ||
        code.trim() === '' ||
        codeVerifier.trim() === '' ||
        authorization.trim() === '' ||
        !/^Bearer\s+\S+$/.test(authorization) ||
        accessToken === null ||
        authorization !== `Bearer ${accessToken}`
      ) {
        throw new ApiError('VALIDATION', '소셜 계정 연결 정보를 확인해 주세요.');
      }
      let parsedRedirectUri: URL;
      try {
        parsedRedirectUri = new URL(redirectUri);
      } catch {
        throw new ApiError('VALIDATION', '소셜 계정 연결 주소를 확인해 주세요.');
      }
      const isSecureRedirect = parsedRedirectUri.protocol === 'https:';
      const isLocalhostRedirect =
        parsedRedirectUri.protocol === 'http:' && parsedRedirectUri.hostname === 'localhost';
      if (
        (!isSecureRedirect && !isLocalhostRedirect) ||
        parsedRedirectUri.pathname !== `/auth/callback/${provider}` ||
        parsedRedirectUri.search !== '' ||
        parsedRedirectUri.hash !== ''
      ) {
        throw new ApiError('VALIDATION', '소셜 계정 연결 주소를 확인해 주세요.');
      }
      const response = await client.request(`/api/v1/me/social-accounts/${provider}`, {
        method: 'POST',
        json: { code, redirectUri, codeVerifier },
        headers: { Authorization: authorization },
        credentials: 'omit',
        requireEnvelope: true,
      });
      return readSocialAccounts(response);
    },
    unlinkSocialAccount: async (provider) => {
      if (provider !== 'kakao' && provider !== 'google')
        throw new ApiError('VALIDATION', '소셜 계정을 확인해 주세요.');
      await withAuthorization((authorization) =>
        client.request(`/api/v1/me/social-accounts/${provider}`, {
          method: 'DELETE',
          headers: { Authorization: authorization },
          credentials: 'omit',
          allowVoidEnvelope: true,
        }),
      );
    },
  };
  return realMemberAuth;
}

/** access token 만료 전 여유(ms). 이 안에 만료되는 토큰은 새로 받아 401 왕복을 줄입니다. */
const ADMIN_ACCESS_TOKEN_SKEW_MS = 30_000;
/** refresh가 429로 거절됐을 때 한 번만 다시 보내기 전 기다리는 시간(ms) */
const ADMIN_REFRESH_RETRY_DELAY_MS = 1_000;

export interface RealAdminAuthOptions {
  /** 429 재시도 전 대기 시간. 테스트에서 줄이려고 연다. 기본값은 ADMIN_REFRESH_RETRY_DELAY_MS. */
  refreshRetryDelayMs?: number;
}

function isRateLimited(error: unknown): boolean {
  return error instanceof ApiError && error.status === 429;
}

/** Admin access token은 메모리에만 두며 refresh token은 서버 HttpOnly 쿠키로 관리합니다. */
export function createRealAdminAuth(
  config: ApiConfig,
  options: RealAdminAuthOptions = {},
): AdminAuthClient {
  const client = createApiClient(config.baseUrl);
  const refreshRetryDelayMs = options.refreshRetryDelayMs ?? ADMIN_REFRESH_RETRY_DELAY_MS;
  let accessToken: string | null = null;
  let accessTokenExpiresAt = 0;
  let sessionRevision = 0;
  let isSessionBlocked = false;
  let refreshRequest: { revision: number; promise: Promise<string | null> } | null = null;
  let cookieMutationQueue: Promise<void> = Promise.resolve();

  const clearAccessToken = (): void => {
    accessToken = null;
    accessTokenExpiresAt = 0;
  };

  /** 만료 전이면 메모리 토큰을, 아니면 null을 돌려줍니다. 만료 판단은 이 함수에서만 합니다. */
  const getFreshAccessToken = (): string | null => {
    if (accessToken === null || Date.now() >= accessTokenExpiresAt) return null;
    return accessToken;
  };

  const invalidateSession = (expectedRevision: number): void => {
    if (sessionRevision !== expectedRevision) return;
    clearAccessToken();
    isSessionBlocked = true;
    sessionRevision += 1;
  };

  const serializeCookieMutation = <T>(operation: () => Promise<T>): Promise<T> => {
    const pendingMutation = cookieMutationQueue.then(async () => {
      const lockManager = globalThis.navigator?.locks;
      if (lockManager === undefined) return operation();
      return lockManager.request(
        'eum.admin-auth.cookie-mutation',
        { mode: 'exclusive' },
        operation,
      );
    });
    cookieMutationQueue = pendingMutation.then(
      () => undefined,
      () => undefined,
    );
    return pendingMutation;
  };

  const requestRefreshToken = async (): Promise<{ accessToken: string; expiresIn: number }> => {
    const response = await serializeCookieMutation(() =>
      client.request('/api/v1/admin/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        requireEnvelope: true,
      }),
    );
    if (
      !isRecord(response) ||
      typeof response.accessToken !== 'string' ||
      response.accessToken.trim() === '' ||
      typeof response.expiresIn !== 'number' ||
      !Number.isFinite(response.expiresIn) ||
      response.expiresIn <= 0
    ) {
      throw new ApiError('INVALID_RESPONSE', '관리자 인증 응답 형식이 올바르지 않습니다.');
    }
    return { accessToken: response.accessToken, expiresIn: response.expiresIn };
  };

  /**
   * 429만 한 번 기다렸다가 다시 보냅니다. 429는 서버가 쿠키를 회전하기 전에 거절했다고 보고 재시도합니다
   * (이 가정은 서버 확인이 필요합니다). 그 밖의 실패는 그대로 던지며, 세션을 지우지 않습니다.
   */
  const requestRefreshTokenWithRetry = async (): Promise<{
    accessToken: string;
    expiresIn: number;
  }> => {
    try {
      return await requestRefreshToken();
    } catch (refreshFailure: unknown) {
      if (!isRateLimited(refreshFailure)) throw refreshFailure;
      await new Promise<void>((resolve) => {
        setTimeout(resolve, refreshRetryDelayMs);
      });
      return requestRefreshToken();
    }
  };

  const refresh = async (): Promise<string | null> => {
    if (isSessionBlocked) return null;
    // 이미 유효한 토큰이 있으면(방금 다른 요청이 받아 둔 토큰 포함) refresh 호출 없이 재사용합니다.
    const freshToken = getFreshAccessToken();
    if (freshToken !== null) return freshToken;
    const requestRevision = sessionRevision;
    let currentRefresh = refreshRequest?.revision === requestRevision ? refreshRequest : null;
    if (currentRefresh === null) {
      const refreshPromise = (async () => {
        try {
          const issuedToken = await requestRefreshTokenWithRetry();
          if (requestRevision !== sessionRevision) return null;
          accessToken = issuedToken.accessToken;
          accessTokenExpiresAt =
            Date.now() + issuedToken.expiresIn * 1000 - ADMIN_ACCESS_TOKEN_SKEW_MS;
          return issuedToken.accessToken;
        } catch (refreshFailure: unknown) {
          if (isUnauthorized(refreshFailure)) {
            invalidateSession(requestRevision);
            return null;
          }
          throw refreshFailure;
        }
      })();
      const newRefresh = { revision: requestRevision, promise: refreshPromise };
      refreshRequest = newRefresh;
      void refreshPromise.then(
        () => {
          if (refreshRequest === newRefresh) refreshRequest = null;
        },
        () => {
          if (refreshRequest === newRefresh) refreshRequest = null;
        },
      );
      currentRefresh = newRefresh;
    }
    return currentRefresh.promise;
  };

  const fetchCurrentAdmin = async (
    token: string,
    requestRevision: number,
    signal?: AbortSignal,
  ): Promise<AdminUser | null> => {
    const response = await client.request('/api/v1/admin/me', {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'omit',
      signal,
      requireEnvelope: true,
    });
    if (
      !isRecord(response) ||
      (typeof response.id !== 'number' && typeof response.id !== 'string') ||
      typeof response.email !== 'string' ||
      typeof response.name !== 'string' ||
      (response.role !== 'ADMIN' && response.role !== 'SUPER_ADMIN') ||
      (response.status !== 'ACTIVE' &&
        response.status !== 'SUSPENDED' &&
        response.status !== 'WITHDRAWN')
    ) {
      throw new ApiError('INVALID_RESPONSE', '관리자 정보 응답 형식이 올바르지 않습니다.');
    }
    if (response.status !== 'ACTIVE') {
      invalidateSession(requestRevision);
      return null;
    }
    return {
      id: String(response.id),
      loginId: response.email,
      email: response.email,
      name: response.name,
      role: response.role,
      status: response.status,
    };
  };

  const getCurrentUser = async (
    options: AdminAuthRequestOptions = {},
  ): Promise<AdminUser | null> => {
    if (isSessionBlocked) return null;
    const requestRevision = sessionRevision;
    let token = getFreshAccessToken() ?? (await waitForPromiseOrAbort(refresh(), options.signal));
    if (requestRevision !== sessionRevision || !token || options.signal?.aborted) return null;
    try {
      const currentUser = await fetchCurrentAdmin(token, requestRevision, options.signal);
      return requestRevision === sessionRevision && !options.signal?.aborted ? currentUser : null;
    } catch (currentUserFailure: unknown) {
      if (!isUnauthorized(currentUserFailure)) throw currentUserFailure;
      if (requestRevision !== sessionRevision) return null;
      if (accessToken === token) clearAccessToken();
      token = await waitForPromiseOrAbort(refresh(), options.signal);
      if (!token || requestRevision !== sessionRevision || options.signal?.aborted) return null;
      try {
        const refreshedUser = await fetchCurrentAdmin(token, requestRevision, options.signal);
        return requestRevision === sessionRevision && !options.signal?.aborted
          ? refreshedUser
          : null;
      } catch (retryFailure: unknown) {
        if (isUnauthorized(retryFailure)) {
          invalidateSession(requestRevision);
          return null;
        }
        throw retryFailure;
      }
    }
  };

  return {
    login: notImplemented('admin.login'),
    logout: async () => {
      const token = accessToken;
      isSessionBlocked = true;
      invalidateSession(sessionRevision);
      try {
        const response = await serializeCookieMutation(() =>
          client.request('/api/v1/admin/auth/logout', {
            method: 'POST',
            json: {},
            ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
            credentials: 'include',
            allowVoidEnvelope: true,
          }),
        );
        if (response !== undefined && response !== null) {
          throw new ApiError('INVALID_RESPONSE', '관리자 로그아웃 응답 형식이 올바르지 않습니다.');
        }
      } finally {
        clearAccessToken();
      }
    },
    getCurrentUser,
    getAuthorizationHeader: async (options: AdminAuthRequestOptions = {}) => {
      if (isSessionBlocked) return null;
      const requestRevision = sessionRevision;
      const token =
        getFreshAccessToken() ?? (await waitForPromiseOrAbort(refresh(), options.signal));
      if (requestRevision !== sessionRevision || options.signal?.aborted) return null;
      return token ? `Bearer ${token}` : null;
    },
    withAuthorization: async <T>(
      request: (authorization: string) => Promise<T>,
      options: AdminAuthRequestOptions = {},
    ) => {
      if (isSessionBlocked) {
        throw new ApiError('INVALID_CREDENTIALS', '관리자 로그인이 필요합니다.');
      }
      const requestRevision = sessionRevision;
      const token =
        getFreshAccessToken() ?? (await waitForPromiseOrAbort(refresh(), options.signal));
      const authorization = token ? `Bearer ${token}` : null;
      if (!authorization) throw new ApiError('INVALID_CREDENTIALS', '관리자 로그인이 필요합니다.');
      try {
        const response = await request(authorization);
        if (requestRevision !== sessionRevision) {
          throw new ApiError('INVALID_CREDENTIALS', '관리자 로그인이 필요합니다.');
        }
        return response;
      } catch (failure: unknown) {
        if (!isUnauthorized(failure) || requestRevision !== sessionRevision) throw failure;
        // 실패한 요청의 토큰이 아직 현재 토큰일 때만 지웁니다. 늦게 도착한 401이 방금 새로 받은 토큰을
        // 지우면 refresh가 요청마다 반복됩니다(429 원인).
        if (accessToken === token) clearAccessToken();
        const refreshedToken = await waitForPromiseOrAbort(refresh(), options.signal);
        if (!refreshedToken || requestRevision !== sessionRevision) throw failure;
        try {
          return await request(`Bearer ${refreshedToken}`);
        } catch (retryFailure: unknown) {
          if (isUnauthorized(retryFailure)) invalidateSession(requestRevision);
          throw retryFailure;
        }
      }
    },
  };
}
