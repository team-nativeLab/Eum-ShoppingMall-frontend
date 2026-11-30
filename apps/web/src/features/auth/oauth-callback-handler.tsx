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

  return null;
}
