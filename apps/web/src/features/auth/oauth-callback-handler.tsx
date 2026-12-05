'use client';

import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { buttonClassName } from '@eum/ui/components/Button';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

interface SocialCallbackMessage {
  type: 'eum-social-oauth-callback';
  provider: 'google' | 'kakao';
  state: string | null;
  code?: string;
  error?: string;
}

type SocialOAuthProvider = SocialCallbackMessage['provider'];

function getSocialOAuthProvider(pathname: string): SocialOAuthProvider | null {
  if (pathname === '/auth/callback/google') return 'google';
  if (pathname === '/auth/callback/kakao') return 'kakao';
  return null;
}

export function OAuthCallbackHandler() {
  const pathname = usePathname();
  const provider = getSocialOAuthProvider(pathname);
  const [failedPathname, setFailedPathname] = useState<string | null>(null);

  useEffect(() => {
    if (!provider) return;

    const callbackUrl = new URL(window.location.href);
    const state = callbackUrl.searchParams.get('state');
    const code = callbackUrl.searchParams.get('code');
    const error = callbackUrl.searchParams.get('error');
    const hasCallbackResponse = state !== null || code !== null || error !== null;

    if (hasCallbackResponse) {
      window.history.replaceState(null, '', callbackUrl.pathname);
    }

    const openerWindow = window.opener;
    const showFailure = () => {
      queueMicrotask(() => setFailedPathname(pathname));
    };
    const failCallback = () => {
      showFailure();

      if (!openerWindow || openerWindow === window) return;

      try {
        const failureMessage: SocialCallbackMessage = {
          type: 'eum-social-oauth-callback',
          provider,
          state,
          error: 'invalid_callback',
        };
        openerWindow.postMessage(failureMessage, window.location.origin);
        window.close();
      } catch {
        // The callback page remains available with a retry link if the opener cannot receive it.
      }
    };

    if (!hasCallbackResponse || state === null || (code === null && error === null)) {
      failCallback();
      return;
    }
    if (!openerWindow || openerWindow === window) {
      showFailure();
      return;
    }

    const callbackMessage: SocialCallbackMessage = {
      type: 'eum-social-oauth-callback',
      provider,
      state,
      ...(code === null ? {} : { code }),
      ...(error === null ? {} : { error }),
    };
    try {
      openerWindow.postMessage(callbackMessage, window.location.origin);
      window.close();
    } catch {
      showFailure();
    }
  }, [pathname, provider]);

  if (!provider) return null;

  if (failedPathname === pathname) {
    return (
      <section className="mx-auto flex min-h-480 max-w-480 flex-col justify-center gap-20 px-24 py-40">
        <div>
          <h1 className="text-h2">로그인 응답을 확인할 수 없습니다.</h1>
          <NoticeInline tone="danger" role="alert" className="mt-16">
            로그인 팝업과 연결되지 않았습니다. 로그인 화면으로 돌아가 다시 시도해 주세요.
          </NoticeInline>
        </div>
        <Link href="/login" className={buttonClassName({ variant: 'primary', size: 'm' })}>
          로그인 화면으로 이동
        </Link>
      </section>
    );
  }

  return (
    <section className="mx-auto flex min-h-480 max-w-480 items-center px-24 py-40">
      <p role="status" className="text-body-m text-text-2">
        로그인 응답을 확인하고 있습니다. 창이 닫히지 않았다면 연결되지 않은 것입니다. 원래 로그인
        화면에서 다시 시도해 주세요.
      </p>
    </section>
  );
}
