'use client';

import { Button } from '@eum/ui/components/Button';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { TextField } from '@eum/ui/components/TextField';
import { ApiError } from '@eum/api/errors';
import { sanitizeRedirectPath } from '@eum/api/redirect';
import { PageContainer } from '@/components/page-container';
import { getWebAuthApiConfig } from '@/lib/auth-api-config';
import { getMemberAuth } from '@/lib/member-auth';
import { useMemberSession } from './member-session';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';

type RecoveryMode = 'email' | 'password';
type RecoveryStage = 'form' | 'result' | 'reset' | 'complete';

function recoveryErrorMessage(error: unknown): string {
  if (
    error instanceof ApiError &&
    (error.serverCode === 'CAPTCHA_REQUIRED' || error.serverCode === 'CAPTCHA_INVALID')
  ) {
    return '추가 자동화 방지 확인이 필요합니다. 현재 이 화면에서는 확인을 진행할 수 없어 요청을 완료하지 못했습니다.';
  }
  return '요청을 처리하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.';
}

export function AccountRecoveryPage({
  mode,
  rawRedirect,
}: {
  mode: RecoveryMode;
  rawRedirect?: string;
}) {
  const [stage, setStage] = useState<RecoveryStage>('form');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [emailError, setEmailError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [codeError, setCodeError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmationError, setConfirmationError] = useState('');
  const [requestError, setRequestError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLock = useRef(false);
  const requestRevision = useRef(0);
  const { setMember } = useMemberSession();
  const isRealAuthMode = getWebAuthApiConfig().mode === 'real';
  const title = mode === 'email' ? '이메일 찾기' : '비밀번호 찾기';
  const redirectPath = sanitizeRedirectPath(rawRedirect, '/');
  const loginHref = rawRedirect ? `/login?redirect=${encodeURIComponent(redirectPath)}` : '/login';
  const recoveryRedirectQuery = `?redirect=${encodeURIComponent(redirectPath)}`;

  useEffect(
    () => () => {
      requestRevision.current += 1;
    },
    [],
  );

  async function handleEmailLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;
    const nextNameError = name.trim() ? '' : '이름을 입력해 주세요.';
    const phoneDigits = phone.replaceAll('-', '');
    const isValidPhone =
      /^01[016789]\d{7,8}$/.test(phoneDigits) &&
      (/^01[016789]-\d{3,4}-\d{4}$/.test(phone) || /^01[016789]\d{7,8}$/.test(phone));
    const nextPhoneError = isRealAuthMode && !isValidPhone ? '휴대폰 번호를 확인해 주세요.' : '';
    setEmailError(nextNameError);
    setPhoneError(nextPhoneError);
    setRequestError('');
    if (nextNameError || nextPhoneError) {
      window.requestAnimationFrame(() =>
        document.getElementById(nextNameError ? 'recovery-name' : 'recovery-phone')?.focus(),
      );
      return;
    }
    if (isRealAuthMode) {
      submitLock.current = true;
      setIsSubmitting(true);
      const activeRequest = ++requestRevision.current;
      try {
        const auth = await getMemberAuth();
        if (!auth.findEmail) throw new Error('이메일 찾기 API를 사용할 수 없습니다.');
        await auth.findEmail({ name, phone });
        if (activeRequest !== requestRevision.current) return;
        setName('');
        setPhone('');
        setStage('result');
      } catch (error: unknown) {
        if (activeRequest !== requestRevision.current) return;
        setRequestError(recoveryErrorMessage(error));
      } finally {
        if (activeRequest === requestRevision.current) {
          submitLock.current = false;
          setIsSubmitting(false);
        }
      }
      return;
    }
    submitLock.current = true;
    setIsSubmitting(true);
    setName('');
    setStage('result');
  }

  function handleMockRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim()) {
      setEmailError('이메일을 입력해 주세요.');
      window.requestAnimationFrame(() => document.getElementById('recovery-email')?.focus());
      return;
    }
    setName('');
    setEmail('');
    setStage('result');
  }

  function handleMockReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextPasswordError = newPassword.length >= 8 ? '' : '비밀번호를 8자 이상 입력해 주세요.';
    const nextConfirmationError =
      confirmation === newPassword ? '' : '비밀번호 확인 내용이 일치하지 않습니다.';
    setPasswordError(nextPasswordError);
    setConfirmationError(nextConfirmationError);
    if (nextPasswordError || nextConfirmationError) return;
    setNewPassword('');
    setConfirmation('');
    setStage('complete');
  }

  async function handleSendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;
    const nextEmailError = email.trim() ? '' : '이메일을 입력해 주세요.';
    setEmailError(nextEmailError);
    setRequestError('');
    if (nextEmailError) {
      window.requestAnimationFrame(() => document.getElementById('recovery-email')?.focus());
      return;
    }
    submitLock.current = true;
    setIsSubmitting(true);
    const activeRequest = ++requestRevision.current;
    try {
      const auth = await getMemberAuth();
      if (!auth.requestPasswordReset) throw new Error('비밀번호 재설정 API를 사용할 수 없습니다.');
      await auth.requestPasswordReset({ email });
      if (activeRequest !== requestRevision.current) return;
      setStage('result');
    } catch (error: unknown) {
      if (activeRequest !== requestRevision.current) return;
      setRequestError(recoveryErrorMessage(error));
    } finally {
      if (activeRequest === requestRevision.current) {
        submitLock.current = false;
        setIsSubmitting(false);
      }
    }
  }

  async function handleConfirmReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;
    const nextCodeError = /^[A-Za-z0-9]{6}$/.test(code) ? '' : '인증번호 6자리를 입력해 주세요.';
    const nextPasswordError = /^[\x21-\x7e]{8,64}$/.test(newPassword)
      ? ''
      : '새 비밀번호는 공백 없이 영문·숫자·기호로 8~64자 입력해 주세요.';
    const nextConfirmationError =
      confirmation === newPassword ? '' : '새 비밀번호가 일치하지 않습니다.';
    setCodeError(nextCodeError);
    setPasswordError(nextPasswordError);
    setConfirmationError(nextConfirmationError);
    setRequestError('');
    if (nextCodeError || nextPasswordError || nextConfirmationError) {
      const firstInvalidId = nextCodeError
        ? 'recovery-code'
        : nextPasswordError
          ? 'recovery-new-password'
          : 'recovery-password-confirmation';
      window.requestAnimationFrame(() => document.getElementById(firstInvalidId)?.focus());
      return;
    }
    submitLock.current = true;
    setIsSubmitting(true);
    const activeRequest = ++requestRevision.current;
    try {
      const auth = await getMemberAuth();
      if (!auth.confirmPasswordReset) throw new Error('비밀번호 재설정 API를 사용할 수 없습니다.');
      await auth.confirmPasswordReset({ email, code, newPassword });
      if (activeRequest !== requestRevision.current) return;
      setMember(null);
      setCode('');
      setNewPassword('');
      setConfirmation('');
      setStage('complete');
    } catch (error: unknown) {
      if (activeRequest !== requestRevision.current) return;
      setRequestError(recoveryErrorMessage(error));
    } finally {
      if (activeRequest === requestRevision.current) {
        submitLock.current = false;
        setIsSubmitting(false);
      }
    }
  }

  function clearEmail() {
    setEmail('');
    setEmailError('');
  }

  return (
    <PageContainer className="px-16 py-40 sm:px-20 lg:pt-96 lg:pb-120">
      <section className="mx-auto w-full max-w-480">
        <header className="mb-24 text-center">
          <p className="text-caption text-text-3">계정 도움말</p>
          <h1 className="mt-8 text-h1">
            {stage === 'reset' ? '비밀번호 재설정' : stage === 'complete' ? '요청 완료' : title}
          </h1>
          <p className="mt-8 text-body-s text-text-2">
            {isRealAuthMode
              ? '회원 계정 복구를 안전하게 진행합니다.'
              : '계정 복구 화면은 데모 흐름으로 제공됩니다.'}
          </p>
        </header>
        <NoticeInline tone={isRealAuthMode ? 'info' : 'warning'} className="mb-20">
          {mode === 'email'
            ? isRealAuthMode
              ? '요청 결과와 관계없이 계정 존재 여부나 이메일 주소를 공개하지 않습니다.'
              : '이메일 찾기는 보안 확인 방식이 준비될 때까지 제공되지 않습니다.'
            : isRealAuthMode
              ? '요청 결과와 관계없이 등록 여부를 공개하지 않습니다. 인증번호가 오지 않으면 이메일 주소와 스팸함을 확인해 주세요.'
              : '실제 회원 조회나 비밀번호 변경은 진행되지 않습니다. 입력한 정보는 화면 안에서만 사용합니다.'}
        </NoticeInline>
        {mode === 'password' && !isRealAuthMode ? (
          <p className="mb-16 text-body-s text-text-2">
            데모 비밀번호 재설정은 현재 지원되지 않습니다.
          </p>
        ) : null}
        {mode === 'email' && stage === 'form' ? (
          <form className="space-y-16" onSubmit={handleEmailLookup} noValidate>
            <TextField
              id="recovery-name"
              label="이름"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setEmailError('');
              }}
              autoComplete="name"
              errorMessage={emailError || undefined}
              required
            />
            {isRealAuthMode ? (
              <TextField
                id="recovery-phone"
                label="휴대폰 번호"
                type="tel"
                value={phone}
                onChange={(event) => {
                  setPhone(event.target.value);
                  setPhoneError('');
                  setRequestError('');
                }}
                autoComplete="tel"
                errorMessage={phoneError || undefined}
                required
              />
            ) : null}
            {requestError ? (
              <p role="alert" className="text-body-s text-danger">
                {requestError}
              </p>
            ) : null}
            <Button type="submit" size="l" isFullWidth disabled={isSubmitting}>
              이메일 찾기
            </Button>
          </form>
        ) : null}
        {mode === 'password' && stage === 'form' && isRealAuthMode ? (
          <form className="space-y-16" onSubmit={handleSendCode} noValidate>
            <TextField
              id="recovery-email"
              label="이메일"
              type="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setEmailError('');
                setRequestError('');
              }}
              autoComplete="email"
              errorMessage={emailError || undefined}
              required
            />
            {requestError ? (
              <p role="alert" className="text-body-s text-danger">
                {requestError}
              </p>
            ) : null}
            <Button type="submit" size="l" isFullWidth disabled={isSubmitting}>
              {isSubmitting ? '요청 중…' : '인증번호 받기'}
            </Button>
          </form>
        ) : null}
        {mode === 'password' && stage === 'form' && !isRealAuthMode ? (
          <form className="space-y-16" onSubmit={handleMockRecovery} noValidate>
            <TextField
              id="recovery-name"
              label="이름"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
              required
            />
            <TextField
              id="recovery-email"
              label="이메일"
              type="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setEmailError('');
              }}
              autoComplete="email"
              errorMessage={emailError || undefined}
              required
            />
            <Button type="submit" size="l" isFullWidth>
              비밀번호 찾기
            </Button>
          </form>
        ) : null}
        {stage === 'result' ? (
          <section
            className="rounded-12 border border-line p-24 text-center"
            aria-labelledby="recovery-result-heading"
          >
            <h2 id="recovery-result-heading" className="text-h3">
              요청 내용을 확인했습니다.
            </h2>
            <p className="mt-12 text-body-s text-text-2">
              {mode === 'email'
                ? '개인정보 보호를 위해 계정 존재 여부나 이메일 주소를 안내하지 않습니다. 알림톡 발송 설정이 완료된 경우 등록된 휴대폰으로 안내됩니다.'
                : '해당 이메일로 인증번호를 보냈다면 받은 편지함에서 확인해 주세요. 개인정보 보호를 위해 계정 존재 여부는 안내하지 않습니다.'}
            </p>
            {mode === 'password' ? (
              <>
                {isRealAuthMode ? (
                  <>
                    <Button className="mt-20" variant="secondary" onClick={() => setStage('reset')}>
                      인증번호 입력
                    </Button>
                    <Button
                      className="mt-20 ml-8"
                      variant="ghost"
                      onClick={() => {
                        setStage('form');
                        clearEmail();
                      }}
                    >
                      다른 이메일 사용
                    </Button>
                  </>
                ) : (
                  <Button className="mt-20" variant="secondary" onClick={() => setStage('reset')}>
                    데모 재설정 화면 보기
                  </Button>
                )}
              </>
            ) : null}
          </section>
        ) : null}
        {stage === 'reset' && isRealAuthMode ? (
          <form className="space-y-16" onSubmit={handleConfirmReset} noValidate>
            <TextField
              id="recovery-email-readonly"
              label="이메일"
              type="email"
              value={email}
              disabled
            />
            <TextField
              id="recovery-code"
              label="인증번호"
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                setCodeError('');
                setRequestError('');
              }}
              autoComplete="one-time-code"
              maxLength={6}
              errorMessage={codeError || undefined}
              required
            />
            <TextField
              id="recovery-new-password"
              label="새 비밀번호"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => {
                setNewPassword(event.target.value);
                setPasswordError('');
                setConfirmationError('');
                setRequestError('');
              }}
              helperText="공백 없이 영문·숫자·기호로 8~64자 입력해 주세요."
              errorMessage={passwordError || undefined}
              required
            />
            <TextField
              id="recovery-password-confirmation"
              label="새 비밀번호 확인"
              type="password"
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => {
                setConfirmation(event.target.value);
                setConfirmationError('');
              }}
              errorMessage={confirmationError || undefined}
              required
            />
            {requestError ? (
              <p role="alert" className="text-body-s text-danger">
                {requestError}
              </p>
            ) : null}
            <Button type="submit" size="l" isFullWidth disabled={isSubmitting}>
              {isSubmitting ? '변경 중…' : '비밀번호 재설정'}
            </Button>
          </form>
        ) : null}
        {stage === 'reset' && !isRealAuthMode ? (
          <form className="space-y-16" onSubmit={handleMockReset} noValidate>
            <TextField
              id="recovery-new-password"
              label="새 비밀번호"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => {
                setNewPassword(event.target.value);
                setPasswordError('');
              }}
              helperText="8자 이상 입력해 주세요. 실제 비밀번호에는 반영되지 않습니다."
              errorMessage={passwordError || undefined}
              required
            />
            <TextField
              id="recovery-password-confirmation"
              label="새 비밀번호 확인"
              type="password"
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => {
                setConfirmation(event.target.value);
                setConfirmationError('');
              }}
              errorMessage={confirmationError || undefined}
              required
            />
            <Button type="submit" size="l" isFullWidth>
              데모 완료
            </Button>
          </form>
        ) : null}
        {stage === 'complete' ? (
          <section
            className="rounded-12 border border-line p-24 text-center"
            aria-labelledby="recovery-complete-heading"
          >
            <h2 id="recovery-complete-heading" className="text-h3">
              {isRealAuthMode ? '비밀번호를 재설정했습니다.' : '데모 흐름이 완료되었습니다.'}
            </h2>
            <p className="mt-12 text-body-s text-text-2">
              {isRealAuthMode
                ? '보안을 위해 기존 세션은 종료되었습니다. 새 비밀번호로 다시 로그인해 주세요.'
                : '실제 비밀번호는 변경되지 않았습니다. 기존 계정 정보를 계속 사용해 주세요.'}
            </p>
          </section>
        ) : null}
        <nav
          aria-label="계정 복구 메뉴"
          className="mt-24 flex flex-wrap justify-center gap-16 text-body-s"
        >
          <Link href={loginHref} className="rounded-4 underline focus-ring">
            로그인으로
          </Link>
          {mode === 'email' ? (
            <Link
              href={`/account/find-password${recoveryRedirectQuery}`}
              className="rounded-4 underline focus-ring"
            >
              비밀번호 찾기
            </Link>
          ) : (
            <Link
              href={`/account/find-email${recoveryRedirectQuery}`}
              className="rounded-4 underline focus-ring"
            >
              이메일 찾기
            </Link>
          )}
        </nav>
      </section>
    </PageContainer>
  );
}
