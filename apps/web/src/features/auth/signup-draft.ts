import { useEffect, useRef, useState } from 'react';

export type ConsentDocument = 'terms' | 'privacy' | 'marketing';

/**
 * 가입 폼 입력값 훅입니다. 로그인 화면도 이 훅을 호출해 상태를 폼 밖에 두므로,
 * 로그인 탭으로 갔다가 돌아와도 입력값과 약관 동의가 남습니다.
 *
 * 실연결 인증 상태(발송한 이메일, 서버 만료 시각, 재발송 대기, 인증 토큰)도 메모리에만 둡니다.
 * 인증 토큰은 localStorage·sessionStorage·URL·로그에 쓰지 않습니다. 목 상태(generatedEmailCode 등)와 섞지 않습니다.
 */
export function useSignupDraft() {
  const [email, setEmail] = useState('');
  const [checkedEmail, setCheckedEmail] = useState('');
  const [emailAvailable, setEmailAvailable] = useState<boolean | null>(null);
  // 이메일 인증번호는 mock 모드에서만 만들어지는 목 값입니다.
  const [emailVerificationCode, setEmailVerificationCode] = useState('');
  const [generatedEmailCode, setGeneratedEmailCode] = useState('');
  // 실연결 인증번호 남은 시간(초). mock은 180초에서 줄고, 실연결은 서버 expiresAt 기준으로 다시 계산합니다.
  const [emailVerificationSecondsRemaining, setEmailVerificationSecondsRemaining] = useState(180);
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
  const [isEmailChecking, setIsEmailChecking] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [acceptedMarketing, setAcceptedMarketing] = useState(false);
  const [consentDocument, setConsentDocument] = useState<ConsentDocument | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  // 중복 확인 응답이 늦게 와도 지금 입력된 이메일과 같을 때만 결과를 씁니다.
  const currentEmailRef = useRef('');
  const isEmailVerificationExpired = emailVerificationSecondsRemaining === 0;

  // 이메일 인증번호 타이머(mock)는 이 훅에 있어 탭을 떠나 있어도 계속 줄고, 만료되면 입력란이 안내합니다.
  useEffect(() => {
    if (!generatedEmailCode || isEmailVerificationExpired || isEmailVerified) return;
    const countdownId = window.setInterval(() => {
      setEmailVerificationSecondsRemaining((secondsRemaining) => Math.max(0, secondsRemaining - 1));
    }, 1000);
    return () => window.clearInterval(countdownId);
  }, [generatedEmailCode, isEmailVerificationExpired, isEmailVerified]);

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
  };
}

export type SignupDraft = ReturnType<typeof useSignupDraft>;
