import { useEffect, useRef, useState } from 'react';

export type ConsentDocument = 'terms' | 'privacy' | 'marketing';

/**
 * 가입 폼 입력값 훅입니다. 로그인 화면도 이 훅을 호출해 상태를 폼 밖에 두므로,
 * 로그인 탭으로 갔다가 돌아와도 입력값과 약관 동의가 남습니다.
 */
export function useSignupDraft() {
  const [email, setEmail] = useState('');
  const [checkedEmail, setCheckedEmail] = useState('');
  const [emailAvailable, setEmailAvailable] = useState<boolean | null>(null);
  // 이메일 인증번호는 mock 모드에서만 만들어지는 목 값입니다.
  const [emailVerificationCode, setEmailVerificationCode] = useState('');
  const [generatedEmailCode, setGeneratedEmailCode] = useState('');
  const [emailVerificationSecondsRemaining, setEmailVerificationSecondsRemaining] = useState(180);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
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

  // 이메일 인증번호 타이머는 이 훅에 있어 탭을 떠나 있어도 계속 줄고, 만료되면 입력란이 안내합니다.
  useEffect(() => {
    if (!generatedEmailCode || isEmailVerificationExpired || isEmailVerified) return;
    const countdownId = window.setInterval(() => {
      setEmailVerificationSecondsRemaining((secondsRemaining) => Math.max(0, secondsRemaining - 1));
    }, 1000);
    return () => window.clearInterval(countdownId);
  }, [generatedEmailCode, isEmailVerificationExpired, isEmailVerified]);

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
