'use client';

import {
  SignupAutoLoginError,
  SignupOutcomeUnknownError,
  type MemberSignupInput,
} from '@eum/api/auth';
import { ApiError } from '@eum/api/errors';
import { sanitizeRedirectPath } from '@eum/api/redirect';
import { Button } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { Modal } from '@eum/ui/components/Modal';
import { TextField } from '@eum/ui/components/TextField';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { getMemberAuth } from '@/lib/member-auth';
import { getWebAuthApiConfig } from '@/lib/auth-api-config';
import type { ConsentDocument, SignupDraft } from './signup-draft';
import { useMemberSession } from './member-session';

type SignupStep = 1 | 2 | 3;

const SIGNUP_STEPS: SignupStep[] = [1, 2, 3];
const SIGNUP_STEP_HEADINGS: Record<SignupStep, string> = {
  1: '이메일 확인',
  2: '비밀번호와 이름 입력',
  3: '약관 동의와 가입',
};
// 이전·다음 이동 표입니다. 3단계의 다음은 가입 제출이라 같은 단계를 가리킵니다.
const PREVIOUS_STEP: Record<SignupStep, SignupStep> = { 1: 1, 2: 1, 3: 2 };
const NEXT_STEP: Record<SignupStep, SignupStep> = { 1: 2, 2: 3, 3: 3 };

const SIGNUP_STEP_ISSUE_ID = 'signup-step-issue';
// 2단계 이후에 이메일 인증이 풀렸을 때 현재 단계에 보이는 이유 문구의 id입니다. 가입하기 버튼이 이 문구를 가리킵니다.
const SIGNUP_VERIFICATION_REASON_ID = 'signup-verification-reason';
const SIGNUP_OUTCOME_UNKNOWN_MESSAGE =
  '가입 여부를 확인해 주세요. 가입이 끝났다면 로그인해 주세요.';
const SUBMIT_TERMS_MESSAGE = '이용약관과 개인정보 수집·이용에 동의해 주세요.';
const VERIFICATION_CODE_LENGTH = 6;
const VERIFICATION_SECONDS = 180;
// 실연결 재발송 대기는 서버 Retry-After가 아니라 화면의 고정 쿨다운입니다(Retry-After 노출은 보류).
const RESEND_COOLDOWN_MS = 60_000;
// 인증 요청·확인 버튼은 한 폭으로 고정합니다. 글자 길이에 맡기면 '확인'만 좁아집니다. 높이는 size="m"(h-48)로 함께 맞춥니다.
const VERIFICATION_BUTTON_CLASS_NAME = 'w-140';

// 목 규칙과 실연결(서버 스키마) 규칙을 나눠 둡니다.
const MOCK_PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
const REAL_PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d)[\x21-\x7E]{8,64}$/;
const REAL_EMAIL_PATTERN = /^[\x21-\x7E]{1,255}$/;
const REAL_VERIFICATION_CODE_PATTERN = /^[A-Za-z0-9]{6}$/;
const REAL_NAME_MAX_LENGTH = 50;

const MOCK_PASSWORD_STEP_ISSUE = '비밀번호는 영문과 숫자를 포함해 8자 이상 입력해 주세요.';
const MOCK_PASSWORD_FIELD_ERROR = '영문·숫자 조합 8자 이상 입력해 주세요.';
const MOCK_PASSWORD_HELPER = '영문·숫자 조합 8자 이상';
const REAL_PASSWORD_STEP_ISSUE =
  '비밀번호는 영문과 숫자를 포함해 8~64자로 입력해 주세요(공백·한글 제외).';
const REAL_PASSWORD_FIELD_ERROR = '영문·숫자 조합 8~64자로 입력해 주세요(공백·한글 제외).';
const REAL_PASSWORD_HELPER = '영문·숫자 조합 8~64자(공백·한글 제외)';

const NETWORK_FAILURE_MESSAGE = '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
const SIGNUP_FAILURE_MESSAGE = '가입하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.';
const SECURITY_CHECK_MESSAGE =
  '보안 확인이 필요합니다. 현재 화면에서는 진행할 수 없어 고객센터에 문의해 주세요.';
const VERIFICATION_REQUIRED_MESSAGE =
  '이메일 인증을 먼저 해 주세요. 인증 후 30분이 지났다면 다시 인증해 주세요.';

// 인증번호 입력 횟수 초과·잠금·하루 한도는 받은 인증번호를 더 쓸 수 없으므로 다시 받게 합니다.
const CODE_EXHAUSTED_SERVER_CODES: ReadonlySet<string> = new Set([
  'VERIFICATION_ATTEMPTS_EXCEEDED',
  'VERIFICATION_LOCKED',
  'VERIFICATION_DAILY_LIMIT_EXCEEDED',
]);

const DUPLICATE_EMAIL_MESSAGE = '이미 사용 중인 이메일입니다. 다른 이메일을 입력해 주세요.';

// 서버 필드 오류(fieldErrors)를 사용자에게 보여 줄 한국어 항목 이름입니다. Map으로 읽어 'constructor' 같은 상속 키가 걸리지 않게 합니다.
const FIELD_LABELS = new Map<string, string>([
  ['email', '이메일'],
  ['password', '비밀번호'],
  ['name', '이름'],
  ['termsAgreed', '이용약관'],
  ['privacyAgreed', '개인정보 수집·이용'],
  ['marketingAgreed', '마케팅 수신 동의'],
  ['emailVerificationToken', '이메일 인증'],
]);

/** mock 인증번호 6자리를 만듭니다. 화면에 그대로 보여 주는 목 값이라 실제 발송·확인 API와 무관합니다. */
function createMockVerificationCode(): string {
  const randomNumber = new Uint32Array(1);
  crypto.getRandomValues(randomNumber);
  return String((randomNumber[0] ?? 0) % 1_000_000).padStart(6, '0');
}

function formatCountdown(secondsRemaining: number): string {
  return `남은 시간 ${String(Math.floor(secondsRemaining / 60)).padStart(2, '0')}:${String(secondsRemaining % 60).padStart(2, '0')}`;
}

// 서버가 준 입력 마감 시각(ms)까지 남은 초입니다.
function secondsUntil(expiresAtMs: number): number {
  return Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
}

// 인증번호 발송·확인 실패를 화면 문구로 바꿉니다. 분기는 ApiError.serverCode 기준입니다.
function getEmailVerificationFailureMessage(failure: unknown): string {
  if (!(failure instanceof ApiError)) return NETWORK_FAILURE_MESSAGE;
  switch (failure.serverCode) {
    case 'VERIFICATION_RESEND_TOO_SOON':
      return '인증번호는 1분에 한 번만 받을 수 있습니다. 잠시 후 다시 시도해 주세요.';
    case 'VERIFICATION_DAILY_LIMIT_EXCEEDED':
      return '인증번호 요청·입력 횟수가 하루 한도를 넘었습니다. 24시간 뒤에 다시 시도해 주세요.';
    case 'VERIFICATION_LOCKED':
      return '인증번호를 여러 번 틀려 1시간 동안 인증할 수 없습니다. 1시간 뒤에 다시 시도해 주세요.';
    case 'VERIFICATION_ATTEMPTS_EXCEEDED':
      return '인증번호를 여러 번 틀렸습니다. 인증번호를 다시 받아 주세요.';
    case 'VERIFICATION_CODE_INVALID':
      return '인증번호가 올바르지 않거나 만료되었습니다.';
    case 'CAPTCHA_REQUIRED':
    case 'CAPTCHA_INVALID':
      return SECURITY_CHECK_MESSAGE;
    case 'CAPTCHA_UNAVAILABLE':
      return '보안 확인을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    case 'EMAIL_SEND_FAILED':
      return '메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.';
    case 'EMAIL_ALREADY_EXISTS':
      return DUPLICATE_EMAIL_MESSAGE;
    case 'TOO_MANY_REQUESTS':
      return '요청이 많습니다. 잠시 후 다시 시도해 주세요.';
    case 'INVALID_INPUT':
      return '입력한 정보를 확인해 주세요.';
    default:
      return failure.status === 503
        ? '서버가 일시적으로 요청을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.'
        : NETWORK_FAILURE_MESSAGE;
  }
}

// 가입 요청 실패를 화면 문구로 바꿉니다. 중복(EMAIL_ALREADY_EXISTS)은 호출부가 1단계 입력란 안내로 따로 처리합니다.
function getSignupFailureMessage(failure: unknown): string {
  if (!(failure instanceof ApiError)) return SIGNUP_FAILURE_MESSAGE;
  switch (failure.serverCode) {
    case 'INVALID_INPUT': {
      const invalidField = failure.fieldErrors?.[0]?.field;
      const fieldLabel = invalidField === undefined ? undefined : FIELD_LABELS.get(invalidField);
      return fieldLabel ? `입력값을 확인해 주세요: ${fieldLabel}` : '입력값을 확인해 주세요.';
    }
    case 'PRIVACY_CONSENT_REQUIRED':
      return '개인정보 수집·이용에 동의해 주세요.';
    case 'EMAIL_VERIFICATION_REQUIRED':
      return VERIFICATION_REQUIRED_MESSAGE;
    case 'CAPTCHA_REQUIRED':
    case 'CAPTCHA_INVALID':
      return SECURITY_CHECK_MESSAGE;
    case 'IDENTITY_VERIFICATION_REQUIRED':
      // 휴대폰 본인인증 화면은 이 흐름에 없으므로 안내만 하고 고객센터로 보냅니다.
      return '휴대폰 본인인증이 필요한 가입 정책입니다. 현재 화면에서는 진행할 수 없어 고객센터에 문의해 주세요.';
    case 'TOO_MANY_REQUESTS':
      return '요청이 많습니다. 잠시 후 다시 시도해 주세요.';
    default:
      return SIGNUP_FAILURE_MESSAGE;
  }
}

/** W-10: 이메일 인증과 가입을 거쳐 3단계로 가입하는 폼입니다. 입력값은 draft가 가지고, 제목과 탭은 AuthFrame이 맡습니다. 로그인 화면에 임베드되면 onBackToLogin으로 전환합니다. */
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
    sentEmail,
    setSentEmail,
    setCodeExpiresAtMs,
    setResendAvailableAtMs,
    resendSecondsRemaining,
    setResendSecondsRemaining,
    emailVerificationToken,
    setEmailVerificationToken,
    verificationExpiresAtMs,
    setVerificationExpiresAtMs,
    resetRealVerification,
    password,
    setPassword,
    passwordConfirmation,
    setPasswordConfirmation,
    name,
    setName,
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
  } = draft;
  // 단계는 이 폼이 가집니다. 탭을 오가면 폼이 언마운트되므로 다시 열 때 1단계로 돌아갑니다.
  const [step, setStep] = useState<SignupStep>(1);
  // 실연결 가입이 끝났지만 자동 로그인만 실패한 상태입니다. 이때는 가입 폼 대신 로그인 안내만 보입니다.
  const [isSignupCompleted, setIsSignupCompleted] = useState(false);
  // 가입 여부를 알 수 없는 실패 뒤에는 로그인으로 가는 버튼을 보여 줍니다. 다음 제출을 시작하면 지웁니다.
  const [isSignupOutcomeUnknown, setIsSignupOutcomeUnknown] = useState(false);
  // 발송 버튼만 잠그는 상태입니다. '확인 중…' 문구는 중복 확인(목)에만 쓰므로 발송 중에는 바꾸지 않습니다.
  const [isSendingCode, setIsSendingCode] = useState(false);
  // 단계를 옮길 때만 이 제목으로 포커스를 옮깁니다. 마운트나 탭 전환에는 포커스를 옮기지 않습니다.
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  // 자동 로그인 실패 화면으로 바뀔 때 포커스를 옮기는 제목입니다.
  const completionHeadingRef = useRef<HTMLHeadingElement>(null);
  // 연속 클릭으로 같은 요청이 두 번 나가지 않도록 state 대신 ref로 진행 중 여부를 막습니다.
  const isSendingCodeRef = useRef(false);
  const isVerifyingCodeRef = useRef(false);
  const isSigningUpRef = useRef(false);
  const isMountedRef = useRef(true);
  // 요청 세대 번호입니다. 이메일이 바뀌면 올라가고, 그 전에 보낸 발송·확인 응답은 같은 이메일로 돌아와도 버립니다.
  const sendGenerationRef = useRef(0);
  const confirmGenerationRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const redirectPath = sanitizeRedirectPath(rawRedirect, '/');
  const isRealMode = getWebAuthApiConfig().mode === 'real';
  const normalizedEmail = email.trim().toLowerCase();
  const isEmailCheckCurrent = checkedEmail === normalizedEmail;
  // 인증번호가 발급된 상태입니다. 실연결은 보낸 이메일이 지금 이메일과 같을 때만 참입니다.
  const isCodeIssued = isRealMode
    ? sentEmail !== '' && sentEmail === normalizedEmail
    : generatedEmailCode !== '';
  // 실연결은 중복 확인을 하지 않으므로 인증번호를 보낸 것을 이메일 확인으로 봅니다.
  const isEmailConfirmed = isRealMode
    ? isCodeIssued
    : isEmailCheckCurrent && emailAvailable === true;
  const duplicateEmailMessage =
    isEmailCheckCurrent && emailAvailable === false ? DUPLICATE_EMAIL_MESSAGE : undefined;
  const availableEmailMessage =
    isEmailCheckCurrent && emailAvailable ? '사용 가능한 이메일입니다.' : undefined;
  const emailCodeErrorMessage =
    isCodeIssued && isEmailVerificationExpired && !isEmailVerified
      ? '인증번호 유효 시간이 만료되었습니다. 인증번호를 다시 받아 주세요.'
      : undefined;
  const emailCodeHelperText =
    isCodeIssued && !isEmailVerified && !isEmailVerificationExpired
      ? isRealMode
        ? formatCountdown(emailVerificationSecondsRemaining)
        : `${formatCountdown(emailVerificationSecondsRemaining)} · 목 이메일 인증번호 ${generatedEmailCode}`
      : undefined;
  const isPasswordValid = (isRealMode ? REAL_PASSWORD_PATTERN : MOCK_PASSWORD_PATTERN).test(
    password,
  );
  const isNameTooLong = isRealMode && name.trim().length > REAL_NAME_MAX_LENGTH;
  const areAllTermsAccepted = acceptedTerms && acceptedPrivacy && acceptedMarketing;

  // 단계별 막힘 사유입니다. null이면 그 단계 조건을 충족합니다. 제출 시에도 같은 함수로 다시 확인합니다.
  const getEmailStepIssue = (): string | null => {
    if (!normalizedEmail) return '이메일을 입력해 주세요.';
    if (isRealMode && !REAL_EMAIL_PATTERN.test(normalizedEmail))
      return '이메일은 영문·숫자·기호만 입력할 수 있습니다.';
    if (isEmailCheckCurrent && emailAvailable === false)
      return '사용 가능한 이메일로 바꾼 뒤 인증 번호 받기를 눌러 주세요.';
    if (!isEmailConfirmed) return '인증 번호 받기를 눌러 이메일을 확인해 주세요.';
    if (!isEmailVerified) return '이메일 인증번호를 받아 입력하고 확인해 주세요.';
    return null;
  };
  const getPasswordStepIssue = (): string | null => {
    if (!isPasswordValid) return isRealMode ? REAL_PASSWORD_STEP_ISSUE : MOCK_PASSWORD_STEP_ISSUE;
    if (password !== passwordConfirmation)
      return '비밀번호 확인이 비밀번호와 같은지 확인해 주세요.';
    if (name.trim().length === 0) return '이름을 입력해 주세요.';
    if (isNameTooLong) return `이름은 ${REAL_NAME_MAX_LENGTH}자 이하로 입력해 주세요.`;
    return null;
  };
  // 3단계 조건은 필수 약관 두 가지입니다.
  const getTermsStepIssue = (): string | null =>
    acceptedTerms && acceptedPrivacy ? null : '필수 약관 두 가지에 동의하면 가입할 수 있습니다.';

  const stepIssues: Record<SignupStep, string | null> = {
    1: getEmailStepIssue(),
    2: getPasswordStepIssue(),
    3: getTermsStepIssue(),
  };
  const currentStepIssue = stepIssues[step];
  const canSubmit = SIGNUP_STEPS.every((stepNumber) => stepIssues[stepNumber] === null);
  // 실연결에서 2단계 이후에 1단계 이메일 인증이 풀렸는지(30분 마감 등) 봅니다. 풀렸다면 현재 단계에 이유를 보여 줍니다.
  const isVerificationLostOnLaterStep = isRealMode && step > 1 && stepIssues[1] !== null;

  const handleEmailChange = (nextEmail: string) => {
    currentEmailRef.current = nextEmail.trim().toLowerCase();
    // 이전 요청의 응답은 이메일이 같은 값으로 돌아와도 적용하지 않도록 세대 번호를 올립니다.
    sendGenerationRef.current += 1;
    confirmGenerationRef.current += 1;
    setEmail(nextEmail);
    setEmailAvailable(null);
    setCheckedEmail('');
    // 이메일이 바뀌면 이전 이메일로 받은 인증번호와 그 확인 결과는 무효입니다(목·실연결 공통).
    setGeneratedEmailCode('');
    setEmailVerificationCode('');
    setEmailVerificationSecondsRemaining(VERIFICATION_SECONDS);
    setIsEmailVerified(false);
    resetRealVerification();
    setMessage('');
    setError('');
  };

  // 응답이 도착했을 때 화면이 아직 떠 있고 같은 이메일을 보고 있을 때만 결과를 씁니다. 아니면 응답을 버립니다.
  const isCurrentEmailRequest = (requestedEmail: string): boolean =>
    isMountedRef.current && currentEmailRef.current === requestedEmail;

  // 이메일 중복 확인(isEmailAvailable)입니다. 목 모드에서만 호출합니다. 결과는 폼 상태에 쓰고, 응답 전에 이메일이 바뀌었으면 버린 뒤 null을 돌려줍니다.
  const checkEmailAvailability = async (): Promise<boolean | null> => {
    const requestedEmail = normalizedEmail;
    setIsEmailChecking(true);
    try {
      const isAvailable = await (await getMemberAuth()).isEmailAvailable(requestedEmail);
      // 응답 전에 이메일이 바뀌었다면 이전 이메일의 결과는 버립니다.
      if (requestedEmail !== currentEmailRef.current) return null;
      setCheckedEmail(requestedEmail);
      setEmailAvailable(isAvailable);
      return isAvailable;
    } catch (checkFailure: unknown) {
      if (requestedEmail !== currentEmailRef.current) return null;
      const code =
        typeof checkFailure === 'object' && checkFailure !== null && 'code' in checkFailure
          ? checkFailure.code
          : '';
      setError(
        code === 'NOT_IMPLEMENTED'
          ? '실제 이메일 확인 API는 아직 연결되지 않았습니다.'
          : '이메일을 확인하지 못했습니다. 다시 시도해 주세요.',
      );
      return null;
    } finally {
      setIsEmailChecking(false);
    }
  };

  // 실연결 인증번호 발송입니다. 중복 확인은 하지 않고, 중복은 가입 요청의 409로 안내합니다.
  const requestRealEmailCode = async (requestedEmail: string) => {
    if (isSendingCodeRef.current) return;
    isSendingCodeRef.current = true;
    sendGenerationRef.current += 1;
    const sendGeneration = sendGenerationRef.current;
    // 응답이 최신 발송이고 화면이 아직 같은 이메일을 보고 있을 때만 결과를 씁니다.
    const isLatestSend = (): boolean =>
      sendGeneration === sendGenerationRef.current && isCurrentEmailRequest(requestedEmail);
    setIsSendingCode(true);
    try {
      const memberAuth = await getMemberAuth();
      if (!memberAuth.sendSignupEmailCode)
        throw new Error('이메일 인증 발송을 사용할 수 없습니다.');
      const sentResult = await memberAuth.sendSignupEmailCode({ email: requestedEmail });
      if (!isLatestSend()) return;
      // 새 인증번호가 나왔으므로 그 전에 보낸 확인 요청의 응답은 버리도록 확인 세대 번호를 올립니다.
      confirmGenerationRef.current += 1;
      const expiresAtMs = Date.parse(sentResult.expiresAt);
      // 새 인증번호가 오면 이전 인증번호와 그 토큰은 쓸 수 없습니다.
      setEmailVerificationCode('');
      setEmailVerificationToken('');
      setIsEmailVerified(false);
      setVerificationExpiresAtMs(null);
      // 중복 결과(409 뒤 1단계 복귀 포함)는 새 발송과 함께 지웁니다. 중복은 다시 가입 요청에서만 확인합니다.
      setCheckedEmail('');
      setEmailAvailable(null);
      setSentEmail(requestedEmail);
      setCodeExpiresAtMs(expiresAtMs);
      setEmailVerificationSecondsRemaining(secondsUntil(expiresAtMs));
      setResendAvailableAtMs(Date.now() + RESEND_COOLDOWN_MS);
      setResendSecondsRemaining(RESEND_COOLDOWN_MS / 1000);
      setMessage('인증번호를 보냈습니다. 메일에서 6자리 인증번호를 확인해 주세요.');
    } catch (sendFailure: unknown) {
      if (!isLatestSend()) return;
      if (
        sendFailure instanceof ApiError &&
        sendFailure.serverCode === 'VERIFICATION_RESEND_TOO_SOON'
      ) {
        setResendAvailableAtMs(Date.now() + RESEND_COOLDOWN_MS);
        setResendSecondsRemaining(RESEND_COOLDOWN_MS / 1000);
      }
      setError(getEmailVerificationFailureMessage(sendFailure));
    } finally {
      isSendingCodeRef.current = false;
      if (isMountedRef.current) setIsSendingCode(false);
    }
  };

  // 실연결 인증번호 확인입니다. 성공하면 1회용 토큰을 메모리에만 둡니다.
  const requestRealEmailVerification = async () => {
    if (isVerifyingCodeRef.current) return;
    const requestedEmail = normalizedEmail;
    const submittedCode = emailVerificationCode;
    if (!REAL_VERIFICATION_CODE_PATTERN.test(submittedCode)) {
      setError('인증번호 6자리를 영문 또는 숫자로 입력해 주세요.');
      return;
    }
    isVerifyingCodeRef.current = true;
    confirmGenerationRef.current += 1;
    const confirmGeneration = confirmGenerationRef.current;
    // 응답이 최신 확인이고 화면이 아직 같은 이메일을 보고 있을 때만 결과를 씁니다.
    const isLatestConfirm = (): boolean =>
      confirmGeneration === confirmGenerationRef.current && isCurrentEmailRequest(requestedEmail);
    try {
      const memberAuth = await getMemberAuth();
      if (!memberAuth.confirmSignupEmailCode)
        throw new Error('이메일 인증 확인을 사용할 수 없습니다.');
      const verification = await memberAuth.confirmSignupEmailCode({
        email: requestedEmail,
        code: submittedCode,
      });
      if (!isLatestConfirm()) return;
      setEmailVerificationToken(verification.verificationToken);
      setVerificationExpiresAtMs(Date.parse(verification.expiresAt));
      setIsEmailVerified(true);
      setMessage('');
    } catch (verifyFailure: unknown) {
      if (!isLatestConfirm()) return;
      setIsEmailVerified(false);
      setEmailVerificationToken('');
      if (
        verifyFailure instanceof ApiError &&
        CODE_EXHAUSTED_SERVER_CODES.has(verifyFailure.serverCode ?? '')
      ) {
        setSentEmail('');
        setCodeExpiresAtMs(null);
        setEmailVerificationCode('');
      }
      setError(getEmailVerificationFailureMessage(verifyFailure));
    } finally {
      isVerifyingCodeRef.current = false;
    }
  };

  // '인증 번호 받기'는 목 모드에서 중복 확인을 먼저 실행합니다. 이미 쓰는 이메일이면 입력란 아래 안내만 두고 인증번호를 보내지 않습니다.
  const handleRequestEmailCode = async () => {
    setError('');
    setMessage('');
    if (!normalizedEmail) {
      setError('이메일을 입력해 주세요.');
      return;
    }
    if (isRealMode) {
      await requestRealEmailCode(normalizedEmail);
      return;
    }
    const isAvailable = await checkEmailAvailability();
    if (isAvailable !== true) return;
    setGeneratedEmailCode(createMockVerificationCode());
    setEmailVerificationCode('');
    setEmailVerificationSecondsRemaining(VERIFICATION_SECONDS);
    setIsEmailVerified(false);
    setMessage('목 이메일 인증번호를 만들었습니다. 화면에 표시된 번호를 입력해 주세요.');
  };

  const handleVerifyEmailCode = () => {
    setError('');
    if (isRealMode) {
      void requestRealEmailVerification();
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
    if (step === 3 || currentStepIssue !== null) return;
    moveToStep(NEXT_STEP[step]);
  };

  const handlePreviousStep = () => {
    if (step === 1) return;
    moveToStep(PREVIOUS_STEP[step]);
  };

  // 가입 실패를 나눕니다. 실연결 실패(가입 여부를 모르는 경우 제외)는 인증 토큰을 버리고 1단계에서 다시 인증하게 합니다. 입력값은 유지하고 비밀번호 두 칸만 지웁니다.
  const handleSignupFailure = (signupFailure: unknown) => {
    if (!isRealMode) {
      const code =
        typeof signupFailure === 'object' && signupFailure !== null && 'code' in signupFailure
          ? signupFailure.code
          : '';
      setError(
        code === 'NOT_IMPLEMENTED'
          ? '실제 회원가입 API는 아직 연결되지 않았습니다.'
          : SIGNUP_FAILURE_MESSAGE,
      );
      return;
    }
    if (signupFailure instanceof SignupOutcomeUnknownError) {
      // 가입 여부를 알 수 없으므로 입력값과 단계, 인증 상태를 그대로 둡니다. 다시 제출하거나 로그인 화면으로 갈 수 있습니다.
      setError(SIGNUP_OUTCOME_UNKNOWN_MESSAGE);
      setIsSignupOutcomeUnknown(true);
      return;
    }
    // 실패한 가입의 비밀번호 입력값(입력과 확인 두 칸)은 지웁니다. 나머지 입력값은 유지합니다.
    setPassword('');
    setPasswordConfirmation('');
    if (signupFailure instanceof SignupAutoLoginError) {
      // 계정은 이미 만들어졌으므로 가입을 다시 보내지 않습니다. 완료 화면 제목으로 포커스를 옮깁니다.
      resetRealVerification();
      flushSync(() => setIsSignupCompleted(true));
      completionHeadingRef.current?.focus();
      return;
    }
    if (signupFailure instanceof ApiError && signupFailure.serverCode === 'EMAIL_ALREADY_EXISTS') {
      // 중복은 1단계 이메일 입력란 아래 안내로 보여 주고, 확인 결과는 입력한 이메일에 묶습니다.
      resetRealVerification();
      moveToStep(1);
      setCheckedEmail(normalizedEmail);
      setEmailAvailable(false);
      return;
    }
    resetRealVerification();
    moveToStep(1);
    setError(getSignupFailureMessage(signupFailure));
  };

  const handleSubmit = async (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    setMessage('');
    setError('');
    setIsSignupOutcomeUnknown(false);
    // 버튼 disabled에만 기대지 않도록 모든 단계 조건을 제출 시점에 다시 확인합니다. 막힌 첫 단계로 돌아갑니다.
    for (const checkedStep of SIGNUP_STEPS) {
      if (stepIssues[checkedStep] === null) continue;
      if (checkedStep === 3) {
        setError(SUBMIT_TERMS_MESSAGE);
        return;
      }
      moveToStep(checkedStep);
      return;
    }
    if (isSigningUpRef.current) return;
    // 인증 후 30분이 지났으면 서버가 거절하므로, 보내기 전에 다시 인증하도록 돌려보냅니다.
    if (isRealMode && verificationExpiresAtMs !== null && Date.now() >= verificationExpiresAtMs) {
      resetRealVerification();
      moveToStep(1);
      setError(VERIFICATION_REQUIRED_MESSAGE);
      return;
    }
    isSigningUpRef.current = true;
    setIsSubmitting(true);
    try {
      const signupInput: MemberSignupInput = {
        email: normalizedEmail,
        password,
        name: name.trim(),
        accountType: 'personal',
        termsAgreed: acceptedTerms,
        privacyAgreed: acceptedPrivacy,
        marketingAgreed: acceptedMarketing,
        ...(isRealMode ? { emailVerificationToken } : {}),
      };
      const member = await (await getMemberAuth()).signup(signupInput);
      setMember(member);
      // 즉시 참조 해제해 비밀번호와 입력 코드를 화면 상태에 더 오래 두지 않습니다.
      setPassword('');
      setPasswordConfirmation('');
      setEmailVerificationCode('');
      setGeneratedEmailCode('');
      setEmailVerificationSecondsRemaining(VERIFICATION_SECONDS);
      setIsEmailVerified(false);
      resetRealVerification();
      // 가입이 끝났으므로 입력한 개인정보와 약관 동의도 화면 상태에서 비웁니다(같은 로그인 화면에 남지 않도록).
      currentEmailRef.current = '';
      setEmail('');
      setCheckedEmail('');
      setEmailAvailable(null);
      setName('');
      setAcceptedTerms(false);
      setAcceptedPrivacy(false);
      setAcceptedMarketing(false);
      setStep(1);
      router.replace(redirectPath);
    } catch (signupFailure: unknown) {
      handleSignupFailure(signupFailure);
    } finally {
      isSigningUpRef.current = false;
      setIsSubmitting(false);
    }
  };

  // 자동 로그인만 실패한 뒤의 이동입니다. 임베드(로그인 탭 안)면 탭을 바꾸고, 단독 화면이면 /login으로 갑니다.
  const handleGoToLogin = () => {
    if (onBackToLogin) {
      onBackToLogin();
      return;
    }
    router.replace(`/login?redirect=${encodeURIComponent(redirectPath)}`);
  };

  // 1~2단계에서 제출 이벤트는 가입이 아니라 다음 단계 게이트로 처리합니다.
  const handleFormSubmit = (submitEvent: FormEvent<HTMLFormElement>) => {
    if (step !== 3) {
      submitEvent.preventDefault();
      handleNextStep();
      return;
    }
    void handleSubmit(submitEvent);
  };

  // 1~2단계 입력란의 Enter는 '다음'과 같습니다. 입력란이 여러 개면 브라우저가 자동 제출하지 않으므로 직접 처리합니다.
  // 한글 조합 중 Enter는 글자를 확정하는 입력이라 넘어갑니다. Safari는 조합 확정 Enter가 isComposing 없이 keyCode 229로 오므로 함께 봅니다.
  const isSubmitEnterKey = (keyEvent: KeyboardEvent<HTMLInputElement>): boolean =>
    keyEvent.key === 'Enter' && !keyEvent.nativeEvent.isComposing && keyEvent.keyCode !== 229;

  const handleStepInputKeyDown = (keyEvent: KeyboardEvent<HTMLInputElement>) => {
    if (!isSubmitEnterKey(keyEvent) || step === 3) return;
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

  // 인증번호 입력값을 모드에 맞게 거릅니다. 목은 숫자만, 실연결은 영문 대소문자·숫자를 받습니다.
  const normalizeVerificationCodeInput = (rawCode: string): string =>
    (isRealMode ? rawCode.replace(/[^A-Za-z0-9]/g, '') : rawCode.replace(/\D/g, '')).slice(
      0,
      VERIFICATION_CODE_LENGTH,
    );

  if (isSignupCompleted) {
    return (
      <div className="flex flex-col gap-20">
        <h2 ref={completionHeadingRef} tabIndex={-1} className="text-h3 outline-none">
          가입 완료
        </h2>
        <p role="status" className="text-body-s text-success">
          가입은 완료되었습니다. 로그인해 주세요.
        </p>
        <Button type="button" size="l" isFullWidth onClick={handleGoToLogin}>
          로그인하기
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-20">
      <form method="post" noValidate className="flex flex-col gap-16" onSubmit={handleFormSubmit}>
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
                className={`${VERIFICATION_BUTTON_CLASS_NAME} mt-28`}
                onClick={() => void handleRequestEmailCode()}
                disabled={isEmailChecking || isSendingCode || resendSecondsRemaining > 0}
              >
                {isEmailChecking
                  ? '확인 중…'
                  : resendSecondsRemaining > 0
                    ? `${resendSecondsRemaining}초 후 재발송`
                    : '인증 번호 받기'}
              </Button>
            </div>
            <p role="status" aria-live="polite" className="sr-only">
              {duplicateEmailMessage ?? availableEmailMessage ?? ''}
            </p>
            <div className="grid gap-8 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
              <TextField
                label="이메일 인증번호"
                showRequiredIndicator
                name="emailVerificationCode"
                required
                inputMode={isRealMode ? 'text' : 'numeric'}
                autoComplete="one-time-code"
                maxLength={VERIFICATION_CODE_LENGTH}
                placeholder="인증번호 6자리"
                value={emailVerificationCode}
                disabled={!isCodeIssued || isEmailVerificationExpired || isEmailVerified}
                onKeyDown={handleEmailCodeKeyDown}
                onChange={(event) =>
                  setEmailVerificationCode(normalizeVerificationCodeInput(event.target.value))
                }
                errorMessage={emailCodeErrorMessage}
                successMessage={isEmailVerified ? '이메일 인증이 완료되었습니다.' : undefined}
                helperText={emailCodeHelperText}
              />
              <Button
                type="button"
                variant="secondary"
                size="m"
                className={`${VERIFICATION_BUTTON_CLASS_NAME} mt-28`}
                onClick={handleVerifyEmailCode}
                disabled={
                  !isCodeIssued ||
                  isEmailVerificationExpired ||
                  isEmailVerified ||
                  emailVerificationCode.length !== VERIFICATION_CODE_LENGTH
                }
              >
                인증 확인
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
              helperText={isRealMode ? REAL_PASSWORD_HELPER : MOCK_PASSWORD_HELPER}
              errorMessage={
                password.length > 0 && !isPasswordValid
                  ? isRealMode
                    ? REAL_PASSWORD_FIELD_ERROR
                    : MOCK_PASSWORD_FIELD_ERROR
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
          {isSignupOutcomeUnknown ? (
            <Button type="button" variant="secondary" size="m" onClick={handleGoToLogin}>
              로그인하기
            </Button>
          ) : null}
          {isVerificationLostOnLaterStep ? (
            <div id={SIGNUP_VERIFICATION_REASON_ID} className="flex flex-col gap-8">
              <p role="alert" className="rounded-8 bg-danger-tint p-12 text-body-s text-danger">
                {VERIFICATION_REQUIRED_MESSAGE}
              </p>
              <Button type="button" variant="secondary" size="m" onClick={() => moveToStep(1)}>
                이메일 인증으로 이동
              </Button>
            </div>
          ) : null}
          {currentStepIssue ? (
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
          {/* key를 나눠, 다음 단계 버튼과 가입하기 버튼이 같은 DOM 노드를 재사용하지 않게 합니다. 재사용하면 클릭 도중 type이 submit으로 바뀌어 폼이 제출될 수 있습니다. */}
          {step < 3 ? (
            <Button
              key="next-step"
              type="button"
              size="l"
              isFullWidth
              aria-disabled={currentStepIssue !== null ? true : undefined}
              aria-describedby={currentStepIssue ? SIGNUP_STEP_ISSUE_ID : undefined}
              onClick={handleNextStep}
            >
              다음
            </Button>
          ) : (
            <Button
              key="submit-step"
              type="submit"
              size="l"
              isFullWidth
              disabled={isSubmitting || !canSubmit}
              aria-describedby={
                isVerificationLostOnLaterStep
                  ? SIGNUP_VERIFICATION_REASON_ID
                  : currentStepIssue
                    ? SIGNUP_STEP_ISSUE_ID
                    : undefined
              }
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
      {isRealMode ? null : (
        <p className="text-caption text-text-3">
          목 가입과 이메일 인증 확인은 화면 흐름용이며 실제 계정이나 인증 메일은 생성되지 않습니다.
        </p>
      )}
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
        : '이벤트와 상품 소식 등 마케팅 정보를 이메일로 받을 수 있습니다. 동의는 선택 사항이며 언제든지 변경할 수 있습니다.';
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
