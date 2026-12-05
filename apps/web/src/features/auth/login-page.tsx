'use client';

import { sanitizeRedirectPath } from '@eum/api/redirect';
import { Button } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { TextField } from '@eum/ui/components/TextField';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { ApiError } from '@eum/api/errors';
import { SignupForm } from './signup-form';
import { useSignupDraft } from './signup-draft';
import { AuthFrame } from './auth-frame';
import { useMemberSession } from './member-session';
import { getMemberAuth, getUnifiedAuth } from '@/lib/member-auth';
import { startSocialOAuth, consumeKakaoOAuthTransaction } from './kakao-oauth';
import { SocialSignupForm } from './social-signup-form';

interface SocialCallbackMessage {
  type: 'eum-social-oauth-callback';
  provider: 'google' | 'kakao';
  state: string | null;
  code?: string;
  error?: string;
}

function isSocialCallbackMessage(value: unknown): value is SocialCallbackMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'eum-social-oauth-callback' &&
    'provider' in value &&
    (value.provider === 'google' || value.provider === 'kakao') &&
    'state' in value &&
    (value.state === null || typeof value.state === 'string') &&
    (!('code' in value) || typeof value.code === 'string') &&
    (!('error' in value) || typeof value.error === 'string')
  );
}

function getLoginFailureMessage(loginFailure: unknown): string {
  if (
    loginFailure instanceof Error &&
    loginFailure.message.includes('NEXT_PUBLIC_AUTH_API_BASE_URL')
  ) {
    return loginFailure.message;
  }
  if (!(loginFailure instanceof ApiError))
    return '로그인하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.';

  switch (loginFailure.serverCode) {
    case 'CAPTCHA_REQUIRED':
    case 'CAPTCHA_INVALID':
      return '보안 확인이 필요합니다. 현재 화면에서는 진행할 수 없어 고객센터에 문의해 주세요.';
    case 'CAPTCHA_UNAVAILABLE':
      return '보안 확인을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    case 'LOGIN_LOCKED':
      return '로그인 시도가 일시적으로 제한되었습니다. 잠시 후 다시 시도해 주세요.';
    case 'ACCOUNT_SUSPENDED':
      return '계정이 제한되어 있습니다. 고객센터에 문의해 주세요.';
    case 'INVALID_INPUT':
      return '입력한 정보를 확인하고 다시 시도해 주세요.';
    case 'LOGIN_FAILED':
      return '이메일 또는 비밀번호가 올바르지 않습니다.';
    default:
      if (loginFailure.code === 'NOT_IMPLEMENTED')
        return '로그인 서비스를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.';
      if (loginFailure.code === 'INVALID_CREDENTIALS')
        return '이메일을 확인하거나 회원가입을 진행해 주세요.';
      return '로그인하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.';
  }
}

function getSocialAuthFailureMessage(failure: ApiError): string {
  switch (failure.serverCode) {
    case 'SOCIAL_LOGIN_FAILED':
      return '제공자 인증을 완료하지 못했습니다. 다시 시도해 주세요.';
    case 'SOCIAL_LOGIN_NOT_CONFIGURED':
      return '소셜 로그인이 아직 설정되지 않았습니다. 잠시 후 다시 시도해 주세요.';
    case 'SOCIAL_REDIRECT_URIS':
    case 'SOCIAL_REDIRECT_URI_NOT_ALLOWED':
      return '로그인 주소 설정을 확인할 수 없습니다. 관리자에게 문의해 주세요.';
    case 'SOCIAL_EMAIL_REQUIRED':
      return '제공자 계정에서 이메일을 허용한 뒤 다시 시도해 주세요.';
    case 'SOCIAL_EMAIL_NOT_VERIFIED':
      return '제공자 계정의 이메일 인증을 완료한 뒤 다시 시도해 주세요.';
    case 'SOCIAL_ACCOUNT_CONFLICT':
      return '같은 이메일의 기존 계정으로 로그인하거나 고객센터에 문의해 주세요.';
    case 'SOCIAL_PROVIDER_UNAVAILABLE':
      return '제공자 로그인 서비스가 잠시 사용할 수 없습니다. 다시 시도해 주세요.';
    case 'SOCIAL_PROVIDER_NOT_SUPPORTED':
      return '현재 지원하지 않는 소셜 로그인입니다.';
    case 'SOCIAL_SIGNUP_TOKEN_INVALID':
      return '가입 요청이 만료되었습니다. 소셜 로그인을 다시 시작해 주세요.';
    case 'SOCIAL_ACCOUNT_NOT_LINKED':
      return '해당 소셜 계정은 현재 회원에게 연결되어 있지 않습니다.';
    case 'SOCIAL_UNLINK_NOT_ALLOWED':
      return '로그인할 방법이 하나 이상 남아 있어야 연결을 해제할 수 있습니다.';
    case 'INVALID_INPUT':
      return '로그인 정보를 확인하고 다시 시도해 주세요.';
    case 'NOT_FOUND':
      return '소셜 로그인 제공자 설정을 확인해 주세요.';
    case 'TOO_MANY_REQUESTS':
      return '요청이 많습니다. 잠시 후 다시 시도해 주세요.';
    default:
      return '소셜 로그인에 실패했습니다. 다시 시도해 주세요.';
  }
}

function getSocialMemberReturnPath(returnPath: string): string {
  let decodedPath = returnPath.split(/[?#]/, 1)[0] ?? '';
  try {
    for (let decodingPass = 0; decodingPass < 3; decodingPass += 1) {
      if (
        decodedPath.toLowerCase() === '/admin' ||
        decodedPath.toLowerCase().startsWith('/admin/')
      ) {
        return '/';
      }
      const nextDecodedPath = decodeURIComponent(decodedPath);
      if (nextDecodedPath === decodedPath) break;
      decodedPath = nextDecodedPath;
    }
  } catch {
    return '/';
  }
  return decodedPath.toLowerCase() === '/admin' || decodedPath.toLowerCase().startsWith('/admin/')
    ? '/'
    : returnPath;
}

/** W-09: 목 회원 로그인을 처리하고 안전한 내부 경로로 돌아갑니다. */
export function LoginPageView({ rawRedirect }: { rawRedirect?: string }) {
  const router = useRouter();
  const { setMember } = useMemberSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [rememberLogin, setRememberLogin] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [isSignup, setIsSignup] = useState(false);
  const [socialError, setSocialError] = useState('');
  const [sessionCleanupError, setSessionCleanupError] = useState('');
  const [adminMfa, setAdminMfa] = useState<{
    token: string;
    setupRequired: boolean;
    secret?: string;
    uri?: string;
  } | null>(null);
  const [adminOtp, setAdminOtp] = useState('');
  const [adminQr, setAdminQr] = useState<{ uri: string; data: string } | null>(null);
  const [isSocialSubmitting, setIsSocialSubmitting] = useState(false);
  const [socialSignup, setSocialSignup] = useState<{
    signupToken: string;
    signupTokenExpiresAt: number;
    provider: 'google' | 'kakao';
    email: string;
    name: string;
    returnPath: string;
    remember: boolean;
  } | null>(null);
  const cancelSocialLoginRef = useRef<(() => void) | null>(null);
  const isLoginPageMountedRef = useRef(false);

  useEffect(() => {
    isLoginPageMountedRef.current = true;
    return () => {
      isLoginPageMountedRef.current = false;
      cancelSocialLoginRef.current?.();
      cancelSocialLoginRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!socialSignup) return;
    const remainingLifetimeMs = socialSignup.signupTokenExpiresAt - Date.now();
    const expiryTimeoutId = window.setTimeout(
      () => {
        setSocialSignup(null);
        setSocialError('가입 요청이 만료되었습니다. 소셜 로그인을 다시 시작해 주세요.');
      },
      Math.max(0, remainingLifetimeMs),
    );
    return () => window.clearTimeout(expiryTimeoutId);
  }, [socialSignup]);
  // 본문 링크로 전환하면 링크가 사라지므로, 전환 뒤 회원가입 탭으로 포커스를 옮기는 데 씁니다.
  const loginTabRef = useRef<HTMLButtonElement>(null);
  const signupTabRef = useRef<HTMLButtonElement>(null);
  // 가입 폼 입력값은 이 화면이 가지므로 탭을 오가도 남습니다.
  const signupDraft = useSignupDraft();
  // 가입 탭으로 가면 로그인 비밀번호를 비우고, 로그인 탭으로 오면 가입 폼의 민감값을 비웁니다.
  const enterSignupMode = () => {
    setPassword('');
    setIsSignup(true);
  };
  const leaveSignupMode = () => {
    signupDraft.clearSensitive();
    setIsSignup(false);
  };
  // 가입 폼의 로그인 링크는 로그인 탭으로 전환하고 그 탭에 포커스를 둡니다.
  const handleBackToLogin = () => {
    flushSync(() => leaveSignupMode());
    loginTabRef.current?.focus();
  };
  const redirectPath = sanitizeRedirectPath(rawRedirect, '/');
  const recoveryRedirectQuery = `?redirect=${encodeURIComponent(redirectPath)}`;

  useEffect(() => {
    const uri = adminMfa?.uri;
    if (!uri) return;
    let active = true;
    void import('qrcode')
      .then(({ default: QRCode }) => QRCode.toDataURL(uri, { margin: 1, width: 192 }))
      .then((value) => {
        if (active) setAdminQr({ uri, data: value });
      })
      .catch(() => {
        if (active) setAdminQr(null);
      });
    return () => {
      active = false;
    };
  }, [adminMfa?.uri]);

  const handleSocialLogin = async (provider: 'google' | 'kakao') => {
    const providerName = provider === 'google' ? 'Google' : '카카오';
    setSocialError('');
    const enabled =
      provider === 'kakao'
        ? process.env.NEXT_PUBLIC_KAKAO_OAUTH_ENABLED === 'true'
        : process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED === 'true';
    const clientId =
      provider === 'kakao'
        ? process.env.NEXT_PUBLIC_KAKAO_REST_API_KEY
        : process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (process.env.NEXT_PUBLIC_OAUTH_CALLBACK_SECURITY_READY !== 'true') {
      setSocialError('소셜 로그인 보안 설정이 완료되지 않았습니다. 잠시 후 다시 시도해 주세요.');
      return;
    }
    let callbackOrigin = window.location.origin;
    const configuredRedirect = process.env.NEXT_PUBLIC_OAUTH_REDIRECT_URI;
    if (configuredRedirect) {
      try {
        callbackOrigin = new URL(configuredRedirect).origin;
      } catch {
        setSocialError('로그인 callback 주소 설정을 확인해 주세요.');
        return;
      }
    }
    const redirectUri = `${callbackOrigin}/auth/callback/${provider}`;
    if (!enabled || !clientId?.trim()) {
      setSocialError(
        `${provider === 'kakao' ? '카카오' : 'Google'} 로그인 설정을 확인 중입니다. 잠시 후 다시 시도해 주세요.`,
      );
      return;
    }
    const popupWindow = window.open(
      'about:blank',
      `eum-${provider}-oauth`,
      'popup,width=520,height=680',
    );
    if (!popupWindow) {
      setSocialError('로그인 팝업이 차단되었습니다. 팝업을 허용한 뒤 다시 시도해 주세요.');
      return;
    }

    setIsSocialSubmitting(true);
    setSessionCleanupError('');
    let cancelled = false;
    let cancelPendingCallback: (() => void) | null = null;
    try {
      let transactionState: string | null = null;
      const callback = await new Promise<{
        code?: string;
        state: string | null;
        error?: string;
      }>((resolve, reject) => {
        let callbackSettled = false;
        const cleanup = () => {
          window.removeEventListener('message', handleMessage);
          window.clearTimeout(timeoutId);
          window.clearInterval(closePollId);
        };
        const rejectAttempt = (failure: Error) => {
          if (callbackSettled) return;
          callbackSettled = true;
          cleanup();
          if (transactionState) consumeKakaoOAuthTransaction(provider, transactionState);
          popupWindow.close();
          reject(failure);
        };
        cancelPendingCallback = () => {
          cancelled = true;
          rejectAttempt(new Error('로그인이 취소되었습니다.'));
        };
        cancelSocialLoginRef.current = cancelPendingCallback;
        const handleMessage = (event: MessageEvent<unknown>) => {
          if (event.origin !== window.location.origin || event.source !== popupWindow) return;
          if (!isSocialCallbackMessage(event.data) || event.data.provider !== provider) {
            rejectAttempt(new Error('로그인 응답을 확인할 수 없습니다. 다시 시도해 주세요.'));
            return;
          }
          if (!transactionState || event.data.state !== transactionState) {
            rejectAttempt(new Error('로그인 요청이 일치하지 않습니다. 다시 시도해 주세요.'));
            return;
          }
          callbackSettled = true;
          cleanup();
          resolve({
            state: event.data.state,
            ...('code' in event.data ? { code: event.data.code } : {}),
            ...('error' in event.data ? { error: event.data.error } : {}),
          });
        };
        const timeoutId = window.setTimeout(
          () => rejectAttempt(new Error('로그인 시간이 초과되었습니다. 다시 시도해 주세요.')),
          120_000,
        );
        const closePollId = window.setInterval(() => {
          if (popupWindow.closed) {
            rejectAttempt(
              new Error(`${providerName} 로그인이 취소되었습니다. 다시 시도해 주세요.`),
            );
          }
        }, 500);
        window.addEventListener('message', handleMessage);
        void startSocialOAuth({
          mode: 'real',
          provider,
          clientId,
          redirectUri,
          returnPath: redirectPath,
        })
          .then((authorizationUrl) => {
            transactionState = new URL(authorizationUrl).searchParams.get('state');
            if (cancelled) {
              if (transactionState) consumeKakaoOAuthTransaction(provider, transactionState);
              return;
            }
            popupWindow.location.replace(authorizationUrl);
          })
          .catch((startFailure: unknown) => {
            rejectAttempt(
              startFailure instanceof Error
                ? startFailure
                : new Error(`${providerName} 로그인을 시작하지 못했습니다. 다시 시도해 주세요.`),
            );
          });
      });
      if (cancelled) return;
      const transaction = consumeKakaoOAuthTransaction(provider, callback.state);
      if (!transaction) throw new Error('로그인 요청을 확인할 수 없습니다. 다시 시도해 주세요.');
      if (callback.error || !callback.code) {
        throw new Error(`${providerName} 로그인이 취소되었거나 완료되지 않았습니다.`);
      }
      const auth = await getMemberAuth();
      if (cancelled) return;
      if (!auth.socialLogin) throw new Error('소셜 로그인을 사용할 수 없습니다.');
      const socialLoginAbortController = new AbortController();
      cancelPendingCallback = () => {
        cancelled = true;
        socialLoginAbortController.abort();
        void auth.logout().catch(() => {
          if (isLoginPageMountedRef.current) {
            setSessionCleanupError(
              '로그인 취소 후 세션 정리를 확인하지 못했습니다. 네트워크 연결을 확인한 뒤 로그인 탭에서 다시 로그인해 주세요.',
            );
          }
        });
      };
      cancelSocialLoginRef.current = cancelPendingCallback;
      const loginResult = await auth.socialLogin(
        {
          provider,
          code: callback.code,
          redirectUri: transaction.redirectUri,
          codeVerifier: transaction.codeVerifier,
        },
        { remember: rememberLogin, signal: socialLoginAbortController.signal },
      );
      if (cancelled) return;
      const memberReturnPath = getSocialMemberReturnPath(transaction.returnPath);
      if (loginResult.signupRequired) {
        setSocialSignup({
          signupToken: loginResult.signupToken,
          signupTokenExpiresAt: Date.now() + loginResult.signupTokenExpiresIn * 1000,
          provider: loginResult.provider,
          email: loginResult.email,
          name: loginResult.name ?? '',
          returnPath: memberReturnPath,
          remember: rememberLogin,
        });
      } else {
        setMember(loginResult.member);
        router.replace(memberReturnPath);
      }
    } catch (socialFailure: unknown) {
      if (cancelled) return;
      setSocialError(
        socialFailure instanceof ApiError
          ? getSocialAuthFailureMessage(socialFailure)
          : socialFailure instanceof Error
            ? socialFailure.message
            : '소셜 로그인에 실패했습니다. 다시 시도해 주세요.',
      );
    } finally {
      if (cancelSocialLoginRef.current === cancelPendingCallback) {
        cancelSocialLoginRef.current = null;
      }
      if (!cancelled) setIsSocialSubmitting(false);
    }
  };

  const handleSocialSignup = async (name: string, marketingAgreed: boolean) => {
    if (!socialSignup) return;
    if (Date.now() >= socialSignup.signupTokenExpiresAt) {
      setSocialSignup(null);
      setSocialError('가입 요청이 만료되었습니다. 소셜 로그인을 다시 시작해 주세요.');
      return;
    }
    setIsSocialSubmitting(true);
    setSocialError('');
    try {
      const auth = await getMemberAuth();
      if (!auth.socialSignup) throw new Error('소셜 회원가입을 사용할 수 없습니다.');
      const member = await auth.socialSignup(
        {
          signupToken: socialSignup.signupToken,
          name,
          termsAgreed: true,
          privacyAgreed: true,
          marketingAgreed,
        },
        { remember: socialSignup.remember },
      );
      setSocialSignup(null);
      setMember(member);
      router.replace(socialSignup.returnPath);
    } catch (signupFailure: unknown) {
      if (
        signupFailure instanceof ApiError &&
        signupFailure.serverCode === 'SOCIAL_SIGNUP_TOKEN_INVALID'
      ) {
        setSocialSignup(null);
      }
      setSocialError(
        signupFailure instanceof ApiError
          ? getSocialAuthFailureMessage(signupFailure)
          : signupFailure instanceof Error
            ? signupFailure.message
            : '회원가입을 완료하지 못했습니다. 다시 시도해 주세요.',
      );
    } finally {
      setIsSocialSubmitting(false);
    }
  };

  const handleSubmit = async (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    setError('');

    const emailInput =
      submitEvent.currentTarget.querySelector<HTMLInputElement>('input[name="email"]');
    const passwordInput =
      submitEvent.currentTarget.querySelector<HTMLInputElement>('input[name="password"]');

    if (!emailInput || !passwordInput) return;

    const nextEmailError = emailInput.validity.valueMissing
      ? '이메일을 입력해 주세요.'
      : emailInput.validity.typeMismatch
        ? '올바른 이메일 형식으로 입력해 주세요.'
        : '';
    const nextPasswordError = passwordInput.validity.valueMissing
      ? '비밀번호를 입력해 주세요.'
      : '';

    setEmailError(nextEmailError);
    setPasswordError(nextPasswordError);

    if (nextEmailError || nextPasswordError) {
      const firstInvalidInput = nextEmailError ? emailInput : passwordInput;
      window.requestAnimationFrame(() => firstInvalidInput.focus());
      return;
    }

    setIsSubmitting(true);
    try {
      const auth = await getUnifiedAuth();
      const loginResult = await auth.login({ email, password }, { remember: rememberLogin });
      if (loginResult.role === 'admin') {
        router.replace(redirectPath.startsWith('/admin') ? redirectPath : '/admin');
        return;
      }
      if (loginResult.role === 'admin-mfa') {
        if (loginResult.setupRequired && !auth.setupMfa) {
          throw new Error('관리자 2단계 인증 설정을 시작할 수 없습니다. 다시 시도해 주세요.');
        }
        const setup = loginResult.setupRequired
          ? await auth.setupMfa?.(loginResult.mfaToken)
          : null;
        setAdminQr(null);
        setAdminMfa({
          token: loginResult.mfaToken,
          setupRequired: loginResult.setupRequired,
          ...(setup ? { secret: setup.secret, uri: setup.otpauthUri } : {}),
        });
        setPassword('');
        return;
      }
      setMember(loginResult.user);
      router.replace(redirectPath.startsWith('/admin') ? '/' : redirectPath);
    } catch (loginFailure: unknown) {
      setError(getLoginFailureMessage(loginFailure));
    } finally {
      setIsSubmitting(false);
    }
  };

  const submitAdminOtp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!adminMfa || !/^\d{6}$/.test(adminOtp)) {
      setError('인증 앱의 6자리 코드를 입력해 주세요.');
      return;
    }
    setIsSubmitting(true);
    try {
      const auth = await getUnifiedAuth();
      if (!auth.verifyMfa) {
        throw new Error('관리자 2단계 인증을 확인할 수 없습니다. 다시 시도해 주세요.');
      }
      await auth.verifyMfa(adminMfa.token, adminOtp);
      setAdminQr(null);
      setAdminMfa(null);
      setAdminOtp('');
      router.replace(redirectPath.startsWith('/admin') ? redirectPath : '/admin');
    } catch (failure: unknown) {
      setError(getLoginFailureMessage(failure));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthFrame
      title={socialSignup || isSignup ? '회원가입' : '로그인'}
      description={
        socialSignup
          ? '안전한 현장을 위한 안전맛집 회원이 되어 보세요.'
          : isSignup
            ? '안전한 현장을 위한 안전맛집 회원이 되어 보세요.'
            : '안전맛집 계정으로 로그인하세요.'
      }
      tab={{
        value: socialSignup || isSignup ? 'signup' : 'login',
        onChange: (next) => {
          cancelSocialLoginRef.current?.();
          cancelSocialLoginRef.current = null;
          setIsSocialSubmitting(false);
          setSocialSignup(null);
          if (next === 'signup') enterSignupMode();
          else leaveSignupMode();
        },
        tabRefs: { login: loginTabRef, signup: signupTabRef },
      }}
    >
      {sessionCleanupError ? (
        <p role="alert" className="rounded-8 bg-danger-tint p-12 text-body-s text-danger">
          {sessionCleanupError}
        </p>
      ) : null}
      {socialSignup ? (
        <SocialSignupForm
          key={socialSignup.provider}
          provider={socialSignup.provider}
          email={socialSignup.email}
          initialName={socialSignup.name}
          isSubmitting={isSocialSubmitting}
          error={socialError || undefined}
          onSubmit={(name, marketingAgreed) => void handleSocialSignup(name, marketingAgreed)}
        />
      ) : isSignup ? (
        <SignupForm
          draft={signupDraft}
          rawRedirect={rawRedirect}
          onBackToLogin={handleBackToLogin}
        />
      ) : adminMfa ? (
        <form onSubmit={(event) => void submitAdminOtp(event)} className="flex flex-col gap-16">
          <h2 className="text-h3">관리자 2단계 인증</h2>
          {adminMfa.setupRequired ? (
            <>
              <p className="text-body-s text-text-2">
                인증 앱으로 QR 코드를 스캔한 뒤 6자리 코드를 입력해 등록을 완료해 주세요.
              </p>
              {adminQr && adminQr.uri === adminMfa.uri ? (
                <Image
                  src={adminQr.data}
                  width={192}
                  height={192}
                  alt="인증 앱 등록 QR 코드"
                  className="mx-auto"
                  unoptimized
                />
              ) : (
                <p role="status">QR 코드를 준비하고 있습니다.</p>
              )}
              {adminMfa.secret ? (
                <p className="text-caption break-all">
                  수동 등록 키: <code>{adminMfa.secret}</code>
                </p>
              ) : null}
            </>
          ) : null}
          <TextField
            label="인증 코드"
            name="admin-otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={adminOtp}
            onChange={(event) => setAdminOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
            required
          />
          {error ? (
            <p role="alert" className="rounded-8 bg-danger-tint p-12 text-body-s text-danger">
              {error}
            </p>
          ) : null}
          <Button type="submit" size="l" isFullWidth disabled={isSubmitting}>
            {isSubmitting ? '확인 중…' : '인증하고 계속'}
          </Button>
          <button
            type="button"
            className="text-body-s underline"
            onClick={() => {
              setAdminQr(null);
              setAdminMfa(null);
              setAdminOtp('');
              setError('');
            }}
          >
            로그인으로 돌아가기
          </button>
        </form>
      ) : (
        <div className="flex flex-col gap-32">
          <form
            method="post"
            className="flex flex-col gap-24"
            onSubmit={(submitEvent) => void handleSubmit(submitEvent)}
            noValidate
          >
            <div className="flex flex-col gap-16">
              <TextField
                label="이메일"
                name="email"
                type="email"
                autoComplete="username"
                placeholder="example@email.com"
                required
                value={email}
                errorMessage={emailError || undefined}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setEmailError('');
                }}
              />
              <div className="flex flex-col gap-12">
                <TextField
                  label="비밀번호"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="비밀번호를 입력해 주세요"
                  required
                  value={password}
                  errorMessage={passwordError || undefined}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setPasswordError('');
                  }}
                />
                <Checkbox
                  checked={rememberLogin}
                  onChange={(event) => setRememberLogin(event.target.checked)}
                  className="min-h-24 [&>.peer:focus-visible+span]:outline-[2.667px] [&>.peer:focus-visible+span]:outline-offset-[2.667px] [&>span]:scale-75"
                >
                  로그인 상태 유지
                </Checkbox>
              </div>
            </div>
            {error ? (
              <p role="alert" className="rounded-8 bg-danger-tint p-12 text-body-s text-danger">
                {error}
              </p>
            ) : null}
            <div className="flex flex-col gap-16">
              <Button type="submit" size="l" isFullWidth disabled={isSubmitting}>
                {isSubmitting ? '확인 중…' : '로그인'}
              </Button>
              <nav
                aria-label="계정 도움말"
                className="flex flex-wrap items-center justify-center gap-12 text-body-s text-text-2"
              >
                <Link
                  href={`/account/find-email${recoveryRedirectQuery}`}
                  className="-my-12 inline-flex min-h-44 items-center rounded-4 underline focus-ring"
                >
                  이메일 찾기
                </Link>
                <span aria-hidden="true">|</span>
                <Link
                  href={`/account/find-password${recoveryRedirectQuery}`}
                  className="-my-12 inline-flex min-h-44 items-center rounded-4 underline focus-ring"
                >
                  비밀번호 찾기
                </Link>
                <span aria-hidden="true">|</span>
                <Link
                  href={`/signup?redirect=${encodeURIComponent(redirectPath)}`}
                  onClick={(event) => {
                    // 수정 키나 가운데 버튼 클릭은 브라우저 기본 동작(새 탭 등)에 맡깁니다.
                    if (
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    )
                      return;
                    event.preventDefault();
                    // 링크가 unmount되기 전에 전환을 동기 반영하고, 같은 탭 버튼 경로와 같게 회원가입 탭에 포커스를 둡니다.
                    flushSync(() => enterSignupMode());
                    signupTabRef.current?.focus();
                  }}
                  className="-my-12 inline-flex min-h-44 items-center rounded-4 underline focus-ring"
                >
                  회원가입
                </Link>
              </nav>
            </div>
          </form>
          <div className="flex flex-col gap-16">
            <div className="flex items-center gap-12 text-caption text-text-3">
              <span aria-hidden="true" className="h-px flex-1 bg-line" />
              <span>또는</span>
              <span aria-hidden="true" className="h-px flex-1 bg-line" />
            </div>
            <div className="flex flex-col gap-8">
              <button
                type="button"
                className="bg-white flex h-56 w-full items-center justify-center rounded-8 border border-[#747775] px-20 text-label-l text-[#1f1f1f] focus-ring transition-colors hover:enabled:bg-surface disabled:cursor-not-allowed disabled:opacity-70"
                disabled={
                  process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED !== 'true' ||
                  !process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() ||
                  process.env.NEXT_PUBLIC_OAUTH_CALLBACK_SECURITY_READY !== 'true' ||
                  isSocialSubmitting
                }
                aria-describedby="social-login-note"
                aria-label="Google로 로그인"
                onClick={() => void handleSocialLogin('google')}
              >
                <span className="grid w-[224px] max-w-full grid-cols-[40px_1fr] items-center gap-12 text-left">
                  <Image
                    src="/oauth/google-signin-icon.svg"
                    width="40"
                    height="40"
                    alt=""
                    aria-hidden="true"
                    unoptimized
                  />
                  <span>Google로 로그인</span>
                </span>
              </button>
              <button
                type="button"
                className="flex h-56 w-full items-center justify-center rounded-[12px] bg-[#FEE500] px-20 text-label-l text-[#000000d9] focus-ring transition-colors hover:enabled:brightness-95 disabled:cursor-not-allowed disabled:opacity-70"
                disabled={
                  process.env.NEXT_PUBLIC_KAKAO_OAUTH_ENABLED !== 'true' ||
                  !process.env.NEXT_PUBLIC_KAKAO_REST_API_KEY?.trim() ||
                  process.env.NEXT_PUBLIC_OAUTH_CALLBACK_SECURITY_READY !== 'true' ||
                  isSocialSubmitting
                }
                aria-describedby="social-login-note"
                aria-label="카카오로 로그인"
                onClick={() => void handleSocialLogin('kakao')}
              >
                <span className="relative flex w-[224px] max-w-full items-center justify-center">
                  <svg
                    aria-hidden="true"
                    className="absolute top-1/2 left-0 h-32 w-32 -translate-y-1/2"
                    viewBox="60 15 16 16"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    width="32"
                    height="32"
                  >
                    <path
                      d="M68.001 16.5225C64.4222 16.5225 61.5225 19.0037 61.5225 22.0641C61.5225 24.0312 62.7219 25.7596 64.5292 26.7423L63.9181 29.2113C63.8954 29.285 63.9132 29.364 63.9619 29.4184C63.9975 29.457 64.0461 29.478 64.0931 29.478C64.1337 29.478 64.1742 29.464 64.2082 29.4341L66.834 27.5144C67.2117 27.5723 67.6007 27.6039 67.9994 27.6039C71.5767 27.6039 74.478 25.1226 74.478 22.0623C74.478 19.002 71.5783 16.5225 68.001 16.5225Z"
                      fill="#191919"
                    />
                  </svg>
                  <span className="w-full text-center">
                    {isSocialSubmitting ? '카카오 로그인 중…' : '카카오 로그인'}
                  </span>
                </span>
              </button>
            </div>
            {socialError ? (
              <p role="alert" className="rounded-8 bg-danger-tint p-12 text-body-s text-danger">
                {socialError}
              </p>
            ) : null}
            <p id="social-login-note" className="text-caption text-text-3">
              OAuth provider 키, callback 보안 헤더, 서버 PKCE·redirect 설정이 확인된 뒤 이용할 수
              있습니다.
            </p>
          </div>
        </div>
      )}
    </AuthFrame>
  );
}
