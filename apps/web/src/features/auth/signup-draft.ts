import { useEffect, useRef, useState } from 'react';

export type ConsentDocument = 'terms' | 'privacy' | 'marketing';

/**
 * 가입 폼 입력값 훅입니다. 로그인 화면도 이 훅을 호출해 상태를 폼 밖에 두므로,
 * 로그인 탭으로 갔다가 돌아와도 입력값과 약관 동의가 남습니다.
 *
 * 실연결 인증 상태(발송한 이메일, 서버 만료 시각, 재발송 대기, 인증 토큰)도 메모리에만 둡니다.
 * 인증 토큰은 localStorage·sessionStorage·URL·로그에 쓰지 않습니다.
 */
export function useSignupDraft() {
  const [email, setEmail] = useState('');
  const [emailVerificationCode, setEmailVerificationCode] = useState('');
  const [emailVerificationSecondsRemaining, setEmailVerificationSecondsRemaining] = useState(0);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  // 실연결: 인증번호를 보낸 이메일과 서버가 준 입력 마감 시각(ms)입니다.
  const [sentEmail, setSentEmail] = useState('');
  const [codeExpiresAtMs, setCodeExpiresAtMs] = useState<number | null>(null);
  // 실연결: 재발송 대기 종료 시각(ms)과 남은 초입니다.
  const [resendAvailableAtMs, setResendAvailableAtMs] = useState<number | null>(null);
  const [resendSecondsRemaining, setResendSecondsRemaining] = useState(0);
  // 실연결: 인증 확인이 준 1회용 토큰과 가입 가능 마감 시각(ms)입니다.
  const [emailVerificationToken, setEmailVerificationToken] = useState('');
  const [verificationExpiresAtMs, setVerificationExpiresAtMs] = useState<number | null>(null);
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [acceptedMarketing, setAcceptedMarketing] = useState(false);
  const [consentDocument, setConsentDocument] = useState<ConsentDocument | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const currentEmailRef = useRef('');
  const isEmailVerificationExpired = emailVerificationSecondsRemaining === 0;

  // 실연결 인증번호 타이머는 서버가 준 입력 마감 시각을 기준으로 매초 남은 초를 다시 계산합니다.
  useEffect(() => {
    if (codeExpiresAtMs === null || isEmailVerified) return;
    const updateRemainingSeconds = () => {
      setEmailVerificationSecondsRemaining(
        Math.max(0, Math.ceil((codeExpiresAtMs - Date.now()) / 1000)),
      );
    };
    const countdownId = window.setInterval(updateRemainingSeconds, 1000);
    return () => window.clearInterval(countdownId);
  }, [codeExpiresAtMs, isEmailVerified]);

  // 실연결 인증 완료 후 30분 가입 마감이 지나면 1회용 토큰, 인증 완료 상태, 보낸 인증번호 상태(이메일·타이머·입력값)를 모두 버립니다.
  // 그래서 가입하려면 인증번호를 다시 받아야 합니다.
  useEffect(() => {
    if (verificationExpiresAtMs === null || !isEmailVerified) return;
    const expireVerificationIfDue = () => {
      if (Date.now() < verificationExpiresAtMs) return;
      setEmailVerificationToken('');
      setIsEmailVerified(false);
      setVerificationExpiresAtMs(null);
      setSentEmail('');
      setCodeExpiresAtMs(null);
      setEmailVerificationCode('');
    };
    const expiryId = window.setInterval(expireVerificationIfDue, 1000);
    return () => window.clearInterval(expiryId);
  }, [verificationExpiresAtMs, isEmailVerified]);

  // 실연결 재발송 대기 표시입니다. 0이 되면 대기 종료 시각을 비워 버튼을 다시 켭니다.
  useEffect(() => {
    if (resendAvailableAtMs === null) return;
    const updateCooldown = () => {
      const remainingSeconds = Math.max(0, Math.ceil((resendAvailableAtMs - Date.now()) / 1000));
      setResendSecondsRemaining(remainingSeconds);
      if (remainingSeconds === 0) setResendAvailableAtMs(null);
    };
    const cooldownId = window.setInterval(updateCooldown, 1000);
    return () => window.clearInterval(cooldownId);
  }, [resendAvailableAtMs]);

  // 실연결 인증 상태를 비웁니다. 이메일이 바뀌었거나 가입이 실패하면 호출합니다. 재발송 대기는 그대로 둡니다.
  const resetRealVerification = () => {
    setSentEmail('');
    setCodeExpiresAtMs(null);
    setEmailVerificationToken('');
    setVerificationExpiresAtMs(null);
    setIsEmailVerified(false);
    setEmailVerificationCode('');
  };

  // 탭을 오갈 때 비우는 민감값입니다(비밀번호·확인). 이메일·이메일 인증 상태·이름·약관 동의는 유지합니다.
  const clearSensitive = () => {
    setPassword('');
    setPasswordConfirmation('');
    // 안내 문구와 오류는 초기 화면 상태로 되돌립니다.
    setMessage('');
    setError('');
  };

  return {
    clearSensitive,
    currentEmailRef,
    email,
    setEmail,
    emailVerificationCode,
    setEmailVerificationCode,
    emailVerificationSecondsRemaining,
    setEmailVerificationSecondsRemaining,
    isEmailVerified,
    setIsEmailVerified,
    isEmailVerificationExpired,
    sentEmail,
    setSentEmail,
    codeExpiresAtMs,
    setCodeExpiresAtMs,
    resendAvailableAtMs,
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
  };
}

export type SignupDraft = ReturnType<typeof useSignupDraft>;
