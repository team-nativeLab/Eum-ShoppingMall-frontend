'use client';

import { Button } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { TextField } from '@eum/ui/components/TextField';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

export interface SocialSignupFormProps {
  provider: 'google' | 'kakao';
  email: string;
  isSubmitting: boolean;
  error?: string;
  onSubmit: (name: string, phone: string | undefined, marketingAgreed: boolean) => void;
}

export function SocialSignupForm({
  provider,
  email,
  isSubmitting,
  error,
  onSubmit,
}: SocialSignupFormProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [privacyAgreed, setPrivacyAgreed] = useState(false);
  const [marketingAgreed, setMarketingAgreed] = useState(false);
  const [nameError, setNameError] = useState('');
  const [consentError, setConsentError] = useState('');
  const providerName = provider === 'google' ? 'Google' : '카카오';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextNameError = name.trim() === '' ? '이름을 입력해 주세요.' : '';
    const nextConsentError =
      termsAgreed && privacyAgreed ? '' : '필수 약관과 개인정보 수집·이용에 동의해 주세요.';
    setNameError(nextNameError);
    setConsentError(nextConsentError);
    if (nextNameError || nextConsentError) return;
    onSubmit(name.trim(), phone.trim() === '' ? undefined : phone.trim(), marketingAgreed);
  };

  return (
    <form className="flex flex-col gap-24" onSubmit={handleSubmit} noValidate>
      <p className="text-body-s text-text-2">
        {providerName} 계정으로 가입합니다. 이메일: <span className="font-medium">{email}</span>
      </p>
      <div className="flex flex-col gap-16">
        <TextField
          label="이름"
          name="name"
          autoComplete="name"
          required
          showRequiredIndicator
          value={name}
          errorMessage={nameError || undefined}
          onChange={(event) => {
            setName(event.target.value);
            setNameError('');
          }}
        />
        <TextField
          label="휴대전화 (선택)"
          name="phone"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
        />
      </div>
      <fieldset className="flex flex-col gap-12 rounded-12 border border-line bg-bg-subtle p-20">
        <legend className="sr-only">필수 약관 동의</legend>
        <div className="flex flex-wrap items-center justify-between gap-8">
          <Checkbox
            id="social-terms-agreed"
            checked={termsAgreed}
            required
            aria-describedby={consentError ? 'social-consent-error' : undefined}
            onChange={(event) => {
              setTermsAgreed(event.target.checked);
              setConsentError('');
            }}
          >
            [필수] 이용약관 동의
          </Checkbox>
          <Link
            href="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-40 rounded-4 px-8 text-caption text-text-2 underline focus-ring"
            aria-label="이용약관 보기 (새 탭에서 열림)"
          >
            보기
          </Link>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-8">
          <Checkbox
            id="social-privacy-agreed"
            checked={privacyAgreed}
            required
            aria-describedby={consentError ? 'social-consent-error' : undefined}
            onChange={(event) => {
              setPrivacyAgreed(event.target.checked);
              setConsentError('');
            }}
          >
            [필수] 개인정보 수집·이용 동의
          </Checkbox>
          <Link
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-40 rounded-4 px-8 text-caption text-text-2 underline focus-ring"
            aria-label="개인정보 수집·이용 안내 보기 (새 탭에서 열림)"
          >
            보기
          </Link>
        </div>
        {consentError ? (
          <p id="social-consent-error" role="alert" className="text-caption text-danger">
            {consentError}
          </p>
        ) : null}
      </fieldset>
      <Checkbox
        checked={marketingAgreed}
        onChange={(event) => setMarketingAgreed(event.target.checked)}
      >
        [선택] 마케팅 정보 수신 동의
      </Checkbox>
      {error ? (
        <p role="alert" className="rounded-8 bg-danger-tint p-12 text-body-s text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="l" isFullWidth disabled={isSubmitting}>
        {isSubmitting ? '가입 중…' : '가입 완료'}
      </Button>
    </form>
  );
}
