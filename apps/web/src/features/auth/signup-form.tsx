'use client';

import type { MemberSignupInput } from '@eum/api/auth';
import { sanitizeRedirectPath } from '@eum/api/redirect';
import { Button } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { Modal } from '@eum/ui/components/Modal';
import { TextField } from '@eum/ui/components/TextField';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { getMemberAuth } from '@/lib/member-auth';
import type { ConsentDocument, SignupDraft } from './signup-draft';
import { useMemberSession } from './member-session';
import { getWebApiConfig } from '@/lib/api-config';

type SignupStep = 1 | 2 | 3 | 4;

const SIGNUP_STEPS: SignupStep[] = [1, 2, 3, 4];
const SIGNUP_STEP_COUNT = 4;
const SIGNUP_STEP_NAMES: Record<SignupStep, string> = {
  1: '이메일',
  2: '비밀번호·이름',
  3: '휴대폰',
  4: '약관·가입',
};
const SIGNUP_STEP_HEADINGS: Record<SignupStep, string> = {
  1: '이메일 확인',
  2: '비밀번호와 이름 입력',
  3: '휴대폰 번호 입력',
  4: '약관 동의와 가입',
};
// 이전·다음 이동 표입니다. 4단계의 다음은 가입 제출이라 같은 단계를 가리킵니다.
const PREVIOUS_STEP: Record<SignupStep, SignupStep> = { 1: 1, 2: 1, 3: 2, 4: 3 };
const NEXT_STEP: Record<SignupStep, SignupStep> = { 1: 2, 2: 3, 3: 4, 4: 4 };

const SIGNUP_STEP_ISSUE_ID = 'signup-step-issue';
const REAL_MODE_NOTICE = '전화 인증 API가 준비되기 전까지 실서비스 회원가입을 이용할 수 없습니다.';
const REAL_MODE_ACTION_MESSAGE = '실서비스 회원가입은 아직 진행할 수 없습니다.';
const SUBMIT_TERMS_MESSAGE = '이용약관과 개인정보 수집·이용에 동의해 주세요.';
const VERIFICATION_CODE_LENGTH = 6;
const VERIFICATION_SECONDS = 180;

/** 휴대폰 번호에서 숫자만 남겨 10~11자리인지 확인합니다. 인증번호 발송과 3단계 다음 조건이 이 기준을 함께 씁니다. */
function getPhoneDigits(phoneValue: string): string {
  return phoneValue.replace(/\D/g, '');
}

function isValidPhoneNumber(phoneValue: string): boolean {
  const digitCount = getPhoneDigits(phoneValue).length;
  return digitCount >= 10 && digitCount <= 11;
}

/** mock 인증번호 6자리를 만듭니다. 화면에 그대로 보여 주는 목 값이라 실제 발송·확인 API와 무관합니다. */
function createMockVerificationCode(): string {
  const randomNumber = new Uint32Array(1);
  crypto.getRandomValues(randomNumber);
  return String((randomNumber[0] ?? 0) % 1_000_000).padStart(6, '0');
}

function formatCountdown(secondsRemaining: number): string {
  return `남은 시간 ${String(Math.floor(secondsRemaining / 60)).padStart(2, '0')}:${String(secondsRemaining % 60).padStart(2, '0')}`;
}

/** W-10: 이메일 중복 확인과 mock 인증을 거쳐 4단계로 가입하는 폼입니다. 입력값은 draft가 가지고, 제목과 탭은 AuthFrame이 맡습니다. 로그인 화면에 임베드되면 onBackToLogin으로 전환합니다. */
export function SignupForm({
  draft,
  rawRedirect,
  onBackToLogin,
}: {
  draft: SignupDraft;
  rawRedirect?: string;
  onBackToLogin?: () => void;
}) {
  const router = useRouter();
  const { setMember } = useMemberSession();
  const {
    currentEmailRef,
    email,
    setEmail,
    checkedEmail,
    setCheckedEmail,
    emailAvailable,
    setEmailAvailable,
    emailVerificationCode,
    setEmailVerificationCode,
    generatedEmailCode,
    setGeneratedEmailCode,
    emailVerificationSecondsRemaining,
    setEmailVerificationSecondsRemaining,
    isEmailVerified,
    setIsEmailVerified,
    isEmailVerificationExpired,
    password,
    setPassword,
    passwordConfirmation,
    setPasswordConfirmation,
    name,
    setName,
    phone,
    setPhone,
    generatedPhoneCode,
    setGeneratedPhoneCode,
    phoneCode,
    setPhoneCode,
    phoneCodeSecondsRemaining,
    setPhoneCodeSecondsRemaining,
    isPhoneVerified,
    setIsPhoneVerified,
    isEmailChecking,
    setIsEmailChecking,
    isSubmitting,
    setIsSubmitting,
    acceptedTerms,
    setAcceptedTerms,
    acceptedPrivacy,
    setAcceptedPrivacy,
    acceptedMarketing,
    setAcceptedMarketing,
    consentDocument,
    setConsentDocument,
    message,
    setMessage,
    error,
    setError,
    isPhoneCodeExpired,
  } = draft;
  // 단계는 이 폼이 가집니다. 탭을 오가면 폼이 언마운트되므로 다시 열 때 1단계로 돌아갑니다.
  const [step, setStep] = useState<SignupStep>(1);
  // 단계를 옮길 때만 이 제목으로 포커스를 옮깁니다. 마운트나 탭 전환에는 포커스를 옮기지 않습니다.
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);

  const redirectPath = sanitizeRedirectPath(rawRedirect, '/');
  const isRealMode = getWebApiConfig().mode === 'real';
  const normalizedEmail = email.trim().toLowerCase();
  const isEmailCheckCurrent = checkedEmail === normalizedEmail;
  const isEmailConfirmed = isEmailCheckCurrent && emailAvailable === true;
  const duplicateEmailMessage =
    isEmailCheckCurrent && emailAvailable === false
      ? '이미 사용 중인 이메일입니다. 다른 이메일을 입력해 주세요.'
      : undefined;
  const availableEmailMessage =
    isEmailCheckCurrent && emailAvailable ? '사용 가능한 이메일입니다.' : undefined;
  const emailCodeErrorMessage =
    generatedEmailCode && isEmailVerificationExpired && !isEmailVerified
      ? '인증번호 유효 시간이 만료되었습니다. 인증번호를 다시 받아 주세요.'
      : undefined;
  const emailCodeHelperText =
    generatedEmailCode && !isEmailVerified && !isEmailVerificationExpired
      ? `${formatCountdown(emailVerificationSecondsRemaining)} · 목 이메일 인증번호 ${generatedEmailCode}`
      : undefined;
  const isPasswordValid = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(password);
  const phoneCodeTimerText = formatCountdown(phoneCodeSecondsRemaining);
  // 타이머는 인증번호를 실제로 받은 뒤에만 보입니다. 받기 전 3단계에는 시간 안내를 두지 않습니다.
  const phoneCodeHelperText =
    isPhoneVerified || !generatedPhoneCode
      ? undefined
      : `${phoneCodeTimerText} · 목 인증번호 ${generatedPhoneCode}`;
  // 휴대폰 형식 오류는 필드 errorMessage로 알려 aria-invalid를 붙이고, 아래 단계 안내는 다른 문장으로 둡니다(같은 문장을 두 번 쓰지 않도록).
  const phoneFormatErrorMessage =
    phone.length > 0 && !isValidPhoneNumber(phone)
      ? '휴대폰 번호는 숫자 10~11자리로 입력해 주세요.'
      : undefined;
  const areAllTermsAccepted = acceptedTerms && acceptedPrivacy && acceptedMarketing;

  // 단계별 막힘 사유입니다. null이면 그 단계 조건을 충족합니다. 제출 시에도 같은 함수로 다시 확인합니다.
  const getEmailStepIssue = (): string | null => {
    if (isRealMode) return REAL_MODE_ACTION_MESSAGE;
    if (!normalizedEmail) return '이메일을 입력해 주세요.';
    if (isEmailCheckCurrent && emailAvailable === false)
      return '사용 가능한 이메일로 바꾼 뒤 중복 확인을 완료해 주세요.';
    if (!isEmailConfirmed) return '이메일 중복 확인을 완료해 주세요.';
    if (!isEmailVerified) return '이메일 인증번호를 받아 입력하고 확인해 주세요.';
    return null;
  };
  const getPasswordStepIssue = (): string | null => {
    if (!isPasswordValid) return '비밀번호는 영문과 숫자를 포함해 8자 이상 입력해 주세요.';
    if (password !== passwordConfirmation)
      return '비밀번호 확인이 비밀번호와 같은지 확인해 주세요.';
    if (name.trim().length === 0) return '이름을 입력해 주세요.';
    return null;
  };
  const getPhoneStepIssue = (): string | null => {
    if (phone.trim().length === 0) return '휴대폰 번호를 입력해 주세요.';
    return isValidPhoneNumber(phone) ? null : '휴대폰 번호 형식을 확인해 주세요.';
  };
  // 휴대폰 인증은 선택이라 4단계 조건에서 빼고, 약관 두 가지만 확인합니다.
  const getTermsStepIssue = (): string | null =>
    acceptedTerms && acceptedPrivacy ? null : '필수 약관 두 가지에 동의하면 가입할 수 있습니다.';

  const stepIssues: Record<SignupStep, string | null> = {
    1: getEmailStepIssue(),
    2: getPasswordStepIssue(),
    3: getPhoneStepIssue(),
    4: getTermsStepIssue(),
  };
  const currentStepIssue = stepIssues[step];
  const canSubmit = SIGNUP_STEPS.every((stepNumber) => stepIssues[stepNumber] === null);

  const handleEmailChange = (nextEmail: string) => {
    currentEmailRef.current = nextEmail.trim().toLowerCase();
    setEmail(nextEmail);
    setEmailAvailable(null);
    setCheckedEmail('');
    // 이메일이 바뀌면 이전 이메일로 받은 인증번호와 그 확인 결과는 무효입니다.
    setGeneratedEmailCode('');
    setEmailVerificationCode('');
    setEmailVerificationSecondsRemaining(VERIFICATION_SECONDS);
    setIsEmailVerified(false);
    setMessage('');
    setError('');
  };

  const handleCheckEmail = async () => {
    setMessage('');
    setError('');
    if (!normalizedEmail) {
      setError('이메일을 입력해 주세요.');
      return;
    }
    if (isRealMode) {
      setError('실제 회원가입은 서버 전화 인증 API가 준비된 뒤 이용할 수 있습니다.');
      return;
    }
    const requestedEmail = normalizedEmail;
    setIsEmailChecking(true);
    try {
      const isAvailable = await (await getMemberAuth()).isEmailAvailable(requestedEmail);
      // 응답 전에 이메일이 바뀌었다면 이전 이메일의 결과는 버립니다.
      if (requestedEmail !== currentEmailRef.current) return;
      setCheckedEmail(requestedEmail);
      setEmailAvailable(isAvailable);
    } catch (checkFailure: unknown) {
      if (requestedEmail !== currentEmailRef.current) return;
      const code =
        typeof checkFailure === 'object' && checkFailure !== null && 'code' in checkFailure
          ? checkFailure.code
          : '';
      setError(
        code === 'NOT_IMPLEMENTED'
          ? '실제 이메일 확인 API는 아직 연결되지 않았습니다.'
          : '이메일을 확인하지 못했습니다. 다시 시도해 주세요.',
      );
    } finally {
      setIsEmailChecking(false);
    }
  };

  const handleSendEmailCode = () => {
    setError('');
    setMessage('');
    if (isRealMode) {
      setError(REAL_MODE_ACTION_MESSAGE);
      return;
    }
    if (!isEmailConfirmed) {
      setError('이메일 중복 확인을 먼저 완료해 주세요.');
      return;
    }
    setGeneratedEmailCode(createMockVerificationCode());
    setEmailVerificationCode('');
    setEmailVerificationSecondsRemaining(VERIFICATION_SECONDS);
    setIsEmailVerified(false);
    setMessage('목 이메일 인증번호를 만들었습니다. 화면에 표시된 번호를 입력해 주세요.');
  };

  const handleVerifyEmailCode = () => {
    setError('');
    if (isRealMode) {
      setError(REAL_MODE_ACTION_MESSAGE);
      return;
    }
    if (
      generatedEmailCode &&
      !isEmailVerificationExpired &&
      emailVerificationCode === generatedEmailCode
    ) {
      setIsEmailVerified(true);
      // 인증이 끝났으므로 발급 안내는 지우고, 결과는 입력란의 완료 문구로만 보여 줍니다.
      setMessage('');
      return;
    }
    setIsEmailVerified(false);
    setError('이메일 인증번호가 일치하지 않습니다.');
  };

  const handlePhoneChange = (nextPhone: string) => {
    setPhone(nextPhone);
    setGeneratedPhoneCode('');
    setPhoneCode('');
    setPhoneCodeSecondsRemaining(VERIFICATION_SECONDS);
    setIsPhoneVerified(false);
    setMessage('');
  };

  const handleSendPhoneCode = () => {
    setError('');
    setMessage('');
    if (isRealMode) {
      setError('실제 전화 인증 API가 준비되지 않아 회원가입을 진행할 수 없습니다.');
      return;
    }
    if (!isValidPhoneNumber(phone)) {
      setError('휴대폰 번호를 확인해 주세요.');
      return;
    }
    setGeneratedPhoneCode(createMockVerificationCode());
    setPhoneCode('');
    setPhoneCodeSecondsRemaining(VERIFICATION_SECONDS);
    setIsPhoneVerified(false);
    setMessage('목 인증번호를 만들었습니다. 화면에 표시된 번호를 입력해 주세요.');
  };

  const handleVerifyPhoneCode = () => {
    setError('');
    if (isRealMode) return;
    if (generatedPhoneCode && !isPhoneCodeExpired && phoneCode === generatedPhoneCode) {
      setIsPhoneVerified(true);
      setMessage('휴대폰 확인이 완료되었습니다.');
      return;
    }
    setIsPhoneVerified(false);
    setError('인증번호가 일치하지 않습니다.');
  };

  // 단계를 옮길 때 이전 단계의 안내·오류 문구를 지우고, 새 단계 제목으로 포커스를 옮깁니다.
  const moveToStep = (nextStep: SignupStep) => {
    flushSync(() => {
      setStep(nextStep);
      setError('');
      setMessage('');
    });
    stepHeadingRef.current?.focus();
  };

  const handleNextStep = () => {
    // 막힌 이유는 아래 안내 문구로 보여 주므로 여기서는 이동만 막습니다.
    if (step === 4 || currentStepIssue !== null) return;
    moveToStep(NEXT_STEP[step]);
  };

  const handlePreviousStep = () => {
    if (step === 1) return;
    moveToStep(PREVIOUS_STEP[step]);
  };

  const handleSubmit = async (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    setMessage('');
    setError('');
    if (isRealMode) {
      setError(REAL_MODE_ACTION_MESSAGE);
      return;
    }
    // 버튼 disabled에만 기대지 않도록 모든 단계 조건을 제출 시점에 다시 확인합니다. 막힌 첫 단계로 돌아갑니다.
    for (const checkedStep of SIGNUP_STEPS) {
      if (stepIssues[checkedStep] === null) continue;
      if (checkedStep === 4) {
        setError(SUBMIT_TERMS_MESSAGE);
        return;
      }
      moveToStep(checkedStep);
      return;
    }
    setIsSubmitting(true);
    try {
      const signupInput: MemberSignupInput = {
        email: normalizedEmail,
        password,
        name: name.trim(),
        // 입력에 하이픈이 있어도 서버에는 숫자만 보냅니다(형식 검사와 같은 기준).
        phone: getPhoneDigits(phone),
        accountType: 'personal',
      };
      const member = await (await getMemberAuth()).signup(signupInput);
      setMember(member);
      // 즉시 참조 해제해 비밀번호와 입력 코드를 화면 상태에 더 오래 두지 않습니다.
      setPassword('');
      setPasswordConfirmation('');
      setPhoneCode('');
      setGeneratedPhoneCode('');
      setEmailVerificationCode('');
      setGeneratedEmailCode('');
      setEmailVerificationSecondsRemaining(VERIFICATION_SECONDS);
      setIsEmailVerified(false);
      // 가입이 끝났으므로 입력한 개인정보와 약관 동의도 화면 상태에서 비웁니다(같은 로그인 화면에 남지 않도록).
      currentEmailRef.current = '';
      setEmail('');
      setCheckedEmail('');
      setEmailAvailable(null);
      setName('');
      setPhone('');
      setPhoneCodeSecondsRemaining(VERIFICATION_SECONDS);
      setIsPhoneVerified(false);
      setAcceptedTerms(false);
      setAcceptedPrivacy(false);
      setAcceptedMarketing(false);
      setStep(1);
      router.replace(redirectPath);
    } catch (signupFailure: unknown) {
      const code =
        typeof signupFailure === 'object' && signupFailure !== null && 'code' in signupFailure
          ? signupFailure.code
          : '';
      setError(
        code === 'NOT_IMPLEMENTED'
          ? '실제 회원가입 API는 아직 연결되지 않았습니다.'
          : '가입하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // 1~3단계에서 제출 이벤트는 가입이 아니라 다음 단계 게이트로 처리합니다.
  const handleFormSubmit = (submitEvent: FormEvent<HTMLFormElement>) => {
    if (step !== 4) {
      submitEvent.preventDefault();
      handleNextStep();
      return;
    }
    void handleSubmit(submitEvent);
  };

  // 1~3단계 입력란의 Enter는 '다음'과 같습니다. 입력란이 여러 개면 브라우저가 자동 제출하지 않으므로 직접 처리합니다.
  // 한글 조합 중 Enter는 글자를 확정하는 입력이라 넘어갑니다. Safari는 조합 확정 Enter가 isComposing 없이 keyCode 229로 오므로 함께 봅니다.
  const isSubmitEnterKey = (keyEvent: KeyboardEvent<HTMLInputElement>): boolean =>
    keyEvent.key === 'Enter' && !keyEvent.nativeEvent.isComposing && keyEvent.keyCode !== 229;

  const handleStepInputKeyDown = (keyEvent: KeyboardEvent<HTMLInputElement>) => {
    if (!isSubmitEnterKey(keyEvent) || step === 4) return;
    keyEvent.preventDefault();
    handleNextStep();
  };

  // 이메일 인증번호 입력란의 Enter는 다음 단계가 아니라 인증 확인입니다. 6자리가 안 차면 아무것도 하지 않고 단계 안내가 남습니다.
  const handleEmailCodeKeyDown = (keyEvent: KeyboardEvent<HTMLInputElement>) => {
    if (!isSubmitEnterKey(keyEvent)) return;
    keyEvent.preventDefault();
    if (emailVerificationCode.length !== VERIFICATION_CODE_LENGTH) return;
    handleVerifyEmailCode();
  };

  // 휴대폰 인증번호 입력란의 Enter도 다음 단계가 아니라 인증 확인입니다. 6자리가 안 차면 아무것도 하지 않습니다.
  const handlePhoneCodeKeyDown = (keyEvent: KeyboardEvent<HTMLInputElement>) => {
    if (!isSubmitEnterKey(keyEvent)) return;
    keyEvent.preventDefault();
    if (phoneCode.length !== VERIFICATION_CODE_LENGTH) return;
    handleVerifyPhoneCode();
  };

  return (
    <div className="flex flex-col gap-20">
      {isRealMode ? (
        <p role="status" className="rounded-8 bg-info-tint p-12 text-body-s text-info">
          {REAL_MODE_NOTICE}
        </p>
      ) : null}
      <form method="post" noValidate className="flex flex-col gap-16" onSubmit={handleFormSubmit}>
        <div className="flex flex-col gap-8">
          <p className="text-caption text-text-3">{`${step} / ${SIGNUP_STEP_COUNT}`}</p>
          <ol aria-label="회원가입 단계" className="flex flex-wrap gap-x-12 gap-y-4 text-caption">
            {SIGNUP_STEPS.map((stepNumber) => (
              <li
                key={stepNumber}
                aria-current={stepNumber === step ? 'step' : undefined}
                className={stepNumber === step ? 'text-label-m text-text-1' : 'text-text-3'}
              >
                {`${stepNumber}. ${SIGNUP_STEP_NAMES[stepNumber]}`}
              </li>
            ))}
          </ol>
        </div>
        <h2 ref={stepHeadingRef} tabIndex={-1} className="text-h3 outline-none">
          {SIGNUP_STEP_HEADINGS[step]}
        </h2>

        {step === 1 ? (
          <div className="flex flex-col gap-16">
            <div className="grid gap-8 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
              <TextField
                label="이메일"
                showRequiredIndicator
                name="email"
                type="email"
                autoComplete="email"
                placeholder="example@email.com"
                required
                value={email}
                onKeyDown={handleStepInputKeyDown}
                onChange={(event) => handleEmailChange(event.target.value)}
                errorMessage={duplicateEmailMessage}
                successMessage={availableEmailMessage}
              />
              <Button
                type="button"
                variant="secondary"
                size="m"
                className="mt-28"
                onClick={() => void handleCheckEmail()}
                disabled={isEmailChecking || isRealMode}
              >
                {isEmailChecking ? '확인 중…' : '중복 확인'}
              </Button>
            </div>
            <p role="status" aria-live="polite" className="sr-only">
              {duplicateEmailMessage ?? availableEmailMessage ?? ''}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="m"
              className="self-start"
              onClick={handleSendEmailCode}
              disabled={isRealMode}
            >
              이메일 인증번호 받기
            </Button>
            <div className="grid gap-8 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
              <TextField
                label="이메일 인증번호"
                showRequiredIndicator
                name="emailVerificationCode"
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={VERIFICATION_CODE_LENGTH}
                placeholder="인증번호 6자리"
                value={emailVerificationCode}
                disabled={
                  isRealMode || !generatedEmailCode || isEmailVerificationExpired || isEmailVerified
                }
                onKeyDown={handleEmailCodeKeyDown}
                onChange={(event) =>
                  setEmailVerificationCode(
                    event.target.value.replace(/\D/g, '').slice(0, VERIFICATION_CODE_LENGTH),
                  )
                }
                errorMessage={emailCodeErrorMessage}
                successMessage={isEmailVerified ? '이메일 인증이 완료되었습니다.' : undefined}
                helperText={emailCodeHelperText}
              />
              <Button
                type="button"
                variant="secondary"
                size="m"
                className="mt-28"
                onClick={handleVerifyEmailCode}
                disabled={
                  isRealMode ||
                  !generatedEmailCode ||
                  isEmailVerificationExpired ||
                  isEmailVerified ||
                  emailVerificationCode.length !== VERIFICATION_CODE_LENGTH
                }
              >
                이메일 인증 확인
              </Button>
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-16">
            <TextField
              label="비밀번호"
              showRequiredIndicator
              name="password"
              type="password"
              autoComplete="new-password"
              required
              value={password}
              onKeyDown={handleStepInputKeyDown}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="비밀번호를 입력해 주세요"
              helperText="영문·숫자 조합 8자 이상"
              errorMessage={
                password.length > 0 && !isPasswordValid
                  ? '영문·숫자 조합 8자 이상 입력해 주세요.'
                  : undefined
              }
            />
            <TextField
              label="비밀번호 확인"
              showRequiredIndicator
              name="passwordConfirmation"
              type="password"
              autoComplete="new-password"
              placeholder="비밀번호를 한 번 더 입력해 주세요"
              required
              value={passwordConfirmation}
              onKeyDown={handleStepInputKeyDown}
              onChange={(event) => setPasswordConfirmation(event.target.value)}
              errorMessage={
                passwordConfirmation.length > 0 && password !== passwordConfirmation
                  ? '비밀번호가 일치하지 않습니다.'
                  : undefined
              }
              successMessage={
                passwordConfirmation.length > 0 && password === passwordConfirmation
                  ? '비밀번호가 일치합니다.'
                  : undefined
              }
            />
            <TextField
              label="이름"
              showRequiredIndicator
              name="name"
              autoComplete="name"
              placeholder="이름을 입력해 주세요"
              required
              value={name}
              onKeyDown={handleStepInputKeyDown}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
        ) : null}

        {step === 3 ? (
          <div className="flex flex-col gap-16">
            <div className="grid gap-8 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
              <TextField
                label="휴대폰 번호"
                showRequiredIndicator
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="숫자만 입력해 주세요"
                required
                value={phone}
                onKeyDown={handleStepInputKeyDown}
                onChange={(event) => handlePhoneChange(event.target.value)}
                errorMessage={phoneFormatErrorMessage}
                successMessage={isPhoneVerified ? '휴대폰 확인이 완료되었습니다.' : undefined}
              />
              <Button
                type="button"
                variant="secondary"
                size="m"
                className="mt-28"
                onClick={handleSendPhoneCode}
                disabled={isRealMode}
              >
                인증번호 받기
              </Button>
            </div>
            <p className="text-caption text-text-3">
              휴대폰 인증은 선택 사항입니다. 인증하지 않아도 다음 단계로 갈 수 있습니다.
            </p>
            <div className="grid gap-8 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
              <div className="min-w-0">
                <TextField
                  label="인증번호"
                  isLabelHidden
                  showRequiredIndicator
                  name="verificationCode"
                  aria-required="true"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={VERIFICATION_CODE_LENGTH}
                  placeholder="인증번호 6자리"
                  value={phoneCode}
                  disabled={!generatedPhoneCode || isPhoneCodeExpired}
                  onKeyDown={handlePhoneCodeKeyDown}
                  onChange={(event) =>
                    setPhoneCode(
                      event.target.value.replace(/\D/g, '').slice(0, VERIFICATION_CODE_LENGTH),
                    )
                  }
                  helperText={phoneCodeHelperText}
                />
                <p role="status" aria-atomic="true" className="sr-only">
                  {generatedPhoneCode && isPhoneCodeExpired && !isPhoneVerified
                    ? '인증번호 유효 시간이 만료되었습니다. 인증번호를 다시 받아 주세요.'
                    : ''}
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="m"
                onClick={handleVerifyPhoneCode}
                disabled={
                  isRealMode ||
                  !generatedPhoneCode ||
                  isPhoneCodeExpired ||
                  phoneCode.length !== VERIFICATION_CODE_LENGTH
                }
              >
                확인
              </Button>
            </div>
          </div>
        ) : null}

        {step === 4 ? (
          <fieldset className="flex flex-col gap-12 rounded-12 border border-line bg-bg-subtle p-20">
            <legend className="sr-only">약관 동의</legend>
            <Checkbox
              checked={areAllTermsAccepted}
              onChange={(event) => {
                setAcceptedTerms(event.target.checked);
                setAcceptedPrivacy(event.target.checked);
                setAcceptedMarketing(event.target.checked);
              }}
            >
              전체 동의
            </Checkbox>
            <div aria-hidden="true" className="border-t border-line" />
            <div className="flex flex-wrap items-center justify-between gap-8">
              <Checkbox
                checked={acceptedTerms}
                onChange={(event) => setAcceptedTerms(event.target.checked)}
              >
                [필수] 이용약관 동의
              </Checkbox>
              <button
                type="button"
                onClick={() => setConsentDocument('terms')}
                className="min-h-40 rounded-4 px-8 text-caption text-text-2 underline focus-ring"
              >
                보기
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-8">
              <Checkbox
                checked={acceptedPrivacy}
                onChange={(event) => setAcceptedPrivacy(event.target.checked)}
              >
                [필수] 개인정보 수집·이용 동의
              </Checkbox>
              <button
                type="button"
                onClick={() => setConsentDocument('privacy')}
                className="min-h-40 rounded-4 px-8 text-caption text-text-2 underline focus-ring"
              >
                보기
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-8">
              <Checkbox
                checked={acceptedMarketing}
                onChange={(event) => setAcceptedMarketing(event.target.checked)}
              >
                [선택] 마케팅 정보 수신 동의
              </Checkbox>
              <button
                type="button"
                onClick={() => setConsentDocument('marketing')}
                className="min-h-40 rounded-4 px-8 text-caption text-text-2 underline focus-ring"
              >
                보기
              </button>
            </div>
          </fieldset>
        ) : null}

        {/* 안내 영역의 최소 높이를 고정해, 안내 문구가 나타날 때 아래 버튼과 입력란이 밀리지 않게 합니다. */}
        <div className="flex min-h-40 flex-col gap-8">
          {message ? (
            <p aria-live="polite" className="text-body-s text-success">
              {message}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="rounded-8 bg-danger-tint p-12 text-body-s text-danger">
              {error}
            </p>
          ) : null}
          {currentStepIssue && !isRealMode ? (
            <p id={SIGNUP_STEP_ISSUE_ID} className="text-caption text-text-3">
              {currentStepIssue}
            </p>
          ) : null}
        </div>
        <div className="flex gap-8">
          {step > 1 ? (
            <Button
              type="button"
              variant="secondary"
              size="l"
              isFullWidth
              onClick={handlePreviousStep}
            >
              이전
            </Button>
          ) : null}
          {step < 4 ? (
            <Button
              type="button"
              size="l"
              isFullWidth
              aria-disabled={currentStepIssue !== null ? true : undefined}
              aria-describedby={currentStepIssue && !isRealMode ? SIGNUP_STEP_ISSUE_ID : undefined}
              onClick={handleNextStep}
            >
              다음
            </Button>
          ) : (
            <Button
              type="submit"
              size="l"
              isFullWidth
              disabled={isSubmitting || !canSubmit || isRealMode}
              aria-describedby={currentStepIssue && !isRealMode ? SIGNUP_STEP_ISSUE_ID : undefined}
            >
              {isSubmitting ? '가입 중…' : '가입하기'}
            </Button>
          )}
        </div>
      </form>
      <p className="text-center text-body-s text-text-2">
        이미 계정이 있나요?{' '}
        <Link
          href={`/login?redirect=${encodeURIComponent(redirectPath)}`}
          onClick={
            onBackToLogin
              ? (event) => {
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
                  onBackToLogin();
                }
              : undefined
          }
          className="rounded-4 text-label-m underline focus-ring"
        >
          로그인
        </Link>
      </p>
      <p className="text-caption text-text-3">
        목 가입과 이메일·휴대폰 확인은 화면 흐름용이며 실제 계정이나 인증 문자는 생성되지 않습니다.
      </p>
      <ConsentDocumentModal document={consentDocument} onClose={() => setConsentDocument(null)} />
    </div>
  );
}

function ConsentDocumentModal({
  document,
  onClose,
}: {
  document: ConsentDocument | null;
  onClose: () => void;
}) {
  const title =
    document === 'terms'
      ? '[필수] 이용약관'
      : document === 'privacy'
        ? '[필수] 개인정보 수집·이용 동의'
        : '[선택] 마케팅 정보 수신 동의';
  const body =
    document === 'terms'
      ? '회원 가입과 상품 주문, 결제 및 고객지원 서비스 이용에 필요한 내용을 안내합니다. 서비스 이용 시 상품과 주문 화면에 표시되는 안내를 확인해 주세요.'
      : document === 'privacy'
        ? '회원 관리와 주문·배송, 고객 문의 처리를 위해 필요한 개인정보를 처리합니다. 항목과 보유 기간은 개인정보처리방침에서 확인해 주세요.'
        : '이벤트와 상품 소식 등 마케팅 정보를 이메일 또는 문자로 받을 수 있습니다. 동의는 선택 사항이며 언제든지 변경할 수 있습니다.';
  return (
    <Modal
      isOpen={document !== null}
      onClose={onClose}
      title={title}
      actions={
        <>
          <Link
            href={document === 'terms' ? '/terms' : '/privacy'}
            className="inline-flex min-h-36 items-center rounded-8 px-12 text-label-m underline focus-ring"
          >
            전문 보기
          </Link>
          <Button onClick={onClose}>닫기</Button>
        </>
      }
    >
      <div className="mt-16 max-h-[60dvh] overflow-y-auto rounded-8 border border-line p-16 text-body-s text-text-2">
        <p>{body}</p>
        <p className="mt-12">가입을 계속하기 전에 동의 항목과 처리 목적을 확인해 주세요.</p>
      </div>
    </Modal>
  );
}
