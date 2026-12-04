'use client';

import { useEffect } from 'react';

interface SocialCallbackMessage {
  type: 'eum-social-oauth-callback';
  provider: 'google' | 'kakao';
  state: string | null;
  code?: string;
  error?: string;
}

export function OAuthCallbackHandler() {
  useEffect(() => {
    const callbackUrl = new URL(window.location.href);
    const provider = callbackUrl.pathname.endsWith('/google')
      ? 'google'
      : callbackUrl.pathname.endsWith('/kakao')
        ? 'kakao'
        : null;
    if (!provider) return;
    const state = callbackUrl.searchParams.get('state');
    const code = callbackUrl.searchParams.get('code');
    const error = callbackUrl.searchParams.get('error');
    if (state === null && code === null && error === null) return;

    window.history.replaceState(null, '', window.location.pathname);
    if (!window.opener || window.opener === window) return;

    const callbackMessage: SocialCallbackMessage = {
      type: 'eum-social-oauth-callback',
      provider,
      state,
      ...(code === null ? {} : { code }),
      ...(error === null ? {} : { error }),
    };
    window.opener.postMessage(callbackMessage, window.location.origin);
    window.close();
  }, []);

  return (
    <main className="mx-auto flex min-h-screen max-w-480 items-center px-24">
      <p role="status" className="text-body-m text-text-2">
        로그인 응답을 확인하고 있습니다. 창이 닫히지 않았다면 연결되지 않은 것입니다. 원래 로그인
        화면에서 다시 시도해 주세요.
      </p>
    </main>
  );
}
