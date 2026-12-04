'use client';

import type { MemberSocialAccount, SocialAuthProvider } from '@eum/api/auth';
import { ApiError } from '@eum/api/errors';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import {
  QueryClient,
  QueryClientContext,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useContext, useEffect, useRef, useState } from 'react';
import { getWebAuthApiConfig } from '@/lib/auth-api-config';
import { getMemberAuth } from '@/lib/member-auth';
import { consumeKakaoOAuthTransaction, startSocialOAuth } from '@/features/auth/kakao-oauth';
import { DividerTitle } from './mypage-ui';

const socialAccountsKey = (memberId: string) => ['mypage', memberId, 'social-accounts'] as const;
const standaloneQueryClient = new QueryClient();

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.serverCode === 'SOCIAL_UNLINK_NOT_ALLOWED')
    return '로그인 수단은 하나 이상 연결되어 있어야 합니다. 다른 로그인 수단을 연결한 뒤 다시 시도해 주세요.';
  return '연결된 계정 상태를 불러오지 못했습니다. 다시 시도해 주세요.';
}

function linkErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return '이 계정은 소셜 계정을 연결할 수 없습니다.';
    if (error.status === 409 && error.serverCode === 'SOCIAL_ACCOUNT_IN_USE')
      return '이 소셜 계정은 다른 회원에게 연결되어 있습니다.';
    if (error.status === 409 && error.serverCode === 'SOCIAL_ALREADY_LINKED')
      return '이 소셜 계정은 이미 연결되어 있습니다.';
    if (error.status === 401 || error.code === 'INVALID_CREDENTIALS')
      return '로그인 세션이 만료되었습니다. 다시 로그인한 뒤 연결해 주세요.';
  }
  return '소셜 계정을 연결하지 못했습니다. 다시 시도해 주세요.';
}

interface SocialCallbackMessage {
  type: 'eum-social-oauth-callback';
  provider: SocialAuthProvider;
  state: string | null;
  code?: string;
  error?: string;
}

function isSocialCallbackMessage(value: unknown): value is SocialCallbackMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'eum-social-oauth-callback' &&
    'provider' in value &&
    (value.provider === 'google' || value.provider === 'kakao') &&
    'state' in value &&
    (value.state === null || typeof value.state === 'string') &&
    (!('code' in value) || typeof value.code === 'string') &&
    (!('error' in value) || typeof value.error === 'string')
  );
}

export function SocialAccountsSection({ memberId }: { memberId: string }) {
  const queryClientContext = useContext(QueryClientContext);
  if (!queryClientContext)
    return (
      <QueryClientProvider client={standaloneQueryClient}>
        <SocialAccountsSectionContent memberId={memberId} />
      </QueryClientProvider>
    );
  return <SocialAccountsSectionContent memberId={memberId} />;
}

function SocialAccountsSectionContent({ memberId }: { memberId: string }) {
  const queryClient = useQueryClient();
  const currentMemberIdRef = useRef(memberId);
  const mountedRef = useRef(true);
  const linkAttemptLockRef = useRef(false);
  const linkPostStartedRef = useRef(false);
  const cancelLinkRef = useRef<(() => void) | null>(null);
  const [linkingProvider, setLinkingProvider] = useState<SocialAuthProvider | null>(null);
  const [isLinkRequestPending, setIsLinkRequestPending] = useState(false);
  const [linkFailure, setLinkFailure] = useState('');
  const [selection, setSelection] = useState<{
    memberId: string;
    account: MemberSocialAccount;
  } | null>(null);
  const [actionFailure, setActionFailure] = useState<{ memberId: string; message: string } | null>(
    null,
  );
  const selected = selection?.memberId === memberId ? selection.account : null;
  const actionError = actionFailure?.memberId === memberId ? actionFailure.message : '';
  const realMode = getWebAuthApiConfig().mode === 'real';
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelLinkRef.current?.();
    };
  }, []);
  useEffect(() => {
    currentMemberIdRef.current = memberId;
  }, [memberId]);

  async function linkSocialAccount(provider: SocialAuthProvider) {
    if (linkAttemptLockRef.current) return;
    if (getWebAuthApiConfig().mode !== 'real') return;
    const providerName = provider === 'google' ? 'Google' : '카카오';
    const enabled =
      process.env.NEXT_PUBLIC_OAUTH_CALLBACK_SECURITY_READY === 'true' &&
      (provider === 'google'
        ? process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED === 'true'
        : process.env.NEXT_PUBLIC_KAKAO_OAUTH_ENABLED === 'true');
    const clientId =
      provider === 'google'
        ? process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
        : process.env.NEXT_PUBLIC_KAKAO_REST_API_KEY;
    if (!enabled || !clientId?.trim()) {
      setLinkFailure(`${providerName} 연결은 보안 설정이 준비된 뒤 사용할 수 있습니다.`);
      return;
    }
    const popup = window.open('about:blank', `eum-${provider}-link`, 'popup,width=520,height=680');
    if (!popup) {
      setLinkFailure('연결 팝업이 차단되었습니다. 팝업을 허용한 뒤 다시 시도해 주세요.');
      return;
    }
    linkAttemptLockRef.current = true;
    setLinkingProvider(provider);
    setLinkFailure('');
    let transactionState: string | null = null;
    let cancelled = false;
    let rejectCancellation!: (failure: Error) => void;
    const cancellationPromise = new Promise<never>((_, reject) => {
      rejectCancellation = reject;
    });
    void cancellationPromise.catch(() => undefined);
    let rejectPopupCallback: (() => void) | null = null;
    const cancelAttempt = () => {
      if (cancelled || linkPostStartedRef.current) return;
      cancelled = true;
      popup.close();
      const failure = new Error('소셜 연결이 취소되었습니다.');
      rejectPopupCallback?.();
      rejectCancellation(failure);
    };
    cancelLinkRef.current = cancelAttempt;
    try {
      const auth = await Promise.race([getMemberAuth(), cancellationPromise]);
      const accessToken = auth.getAccessTokenSnapshot?.();
      if (!accessToken || !auth.getMemberForAccessToken || !auth.linkSocialAccount) {
        throw new Error('현재 로그인 세션을 확인할 수 없습니다. 다시 로그인해 주세요.');
      }
      const initialMember = await Promise.race([
        auth.getMemberForAccessToken(accessToken),
        cancellationPromise,
      ]);
      if (initialMember.id !== memberId || auth.getAccessTokenSnapshot?.() !== accessToken) {
        throw new Error('로그인 계정이 변경되었습니다. 현재 회원 정보를 새로 확인해 주세요.');
      }
      if (cancelled) throw new Error('소셜 연결이 취소되었습니다.');

      const callbackPromise = new Promise<SocialCallbackMessage>((resolve, reject) => {
        let settled = false;
        const cleanup = () => {
          window.removeEventListener('message', handleMessage);
          window.clearTimeout(timeoutId);
          window.clearInterval(closePollId);
        };
        const rejectAttempt = (failure: Error) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (transactionState) consumeKakaoOAuthTransaction(provider, transactionState);
          popup.close();
          reject(failure);
        };
        const handleMessage = (event: MessageEvent<unknown>) => {
          if (event.origin !== window.location.origin || event.source !== popup) return;
          if (!isSocialCallbackMessage(event.data) || event.data.provider !== provider) {
            rejectAttempt(new Error('소셜 연결 응답을 확인할 수 없습니다. 다시 시도해 주세요.'));
            return;
          }
          if (!transactionState || event.data.state !== transactionState) {
            rejectAttempt(new Error('소셜 연결 요청이 일치하지 않습니다. 다시 시도해 주세요.'));
            return;
          }
          settled = true;
          cleanup();
          resolve(event.data);
        };
        const timeoutId = window.setTimeout(
          () => rejectAttempt(new Error('소셜 연결 시간이 초과되었습니다. 다시 시도해 주세요.')),
          120_000,
        );
        const closePollId = window.setInterval(() => {
          if (popup.closed)
            rejectAttempt(new Error(`${providerName} 연결이 취소되었습니다. 다시 시도해 주세요.`));
        }, 500);
        cancelLinkRef.current = cancelAttempt;
        rejectPopupCallback = () => rejectAttempt(new Error('소셜 연결이 취소되었습니다.'));
        if (cancelled) {
          rejectAttempt(new Error('소셜 연결이 취소되었습니다.'));
          return;
        }
        window.addEventListener('message', handleMessage);
        let redirectOrigin = window.location.origin;
        const configuredRedirect = process.env.NEXT_PUBLIC_OAUTH_REDIRECT_URI;
        if (configuredRedirect) {
          try {
            redirectOrigin = new URL(configuredRedirect).origin;
          } catch {
            rejectAttempt(new Error('소셜 연결 callback 주소 설정을 확인해 주세요.'));
            return;
          }
        }
        void startSocialOAuth({
          mode: 'real',
          provider,
          clientId,
          redirectUri: `${redirectOrigin}/auth/callback/${provider}`,
          returnPath: window.location.pathname,
        })
          .then((authorizationUrl) => {
            transactionState = new URL(authorizationUrl).searchParams.get('state');
            if (!transactionState) {
              rejectAttempt(new Error('소셜 연결 요청을 시작하지 못했습니다. 다시 시도해 주세요.'));
              return;
            }
            if (cancelled) {
              consumeKakaoOAuthTransaction(provider, transactionState);
              return;
            }
            popup.location.replace(authorizationUrl);
          })
          .catch((failure: unknown) => {
            rejectAttempt(
              failure instanceof Error
                ? failure
                : new Error('소셜 연결을 시작하지 못했습니다. 다시 시도해 주세요.'),
            );
          });
      });
      const callback = await Promise.race([callbackPromise, cancellationPromise]);
      cancelLinkRef.current = cancelAttempt;
      if (cancelled) return;
      const transaction = consumeKakaoOAuthTransaction(provider, callback.state);
      if (
        !transaction ||
        transaction.provider !== provider ||
        transaction.state !== callback.state
      ) {
        throw new Error('소셜 연결 요청이 만료되었습니다. 다시 시도해 주세요.');
      }
      if (callback.error || !callback.code)
        throw new Error(`${providerName} 연결이 취소되었거나 완료되지 않았습니다.`);

      const currentToken = auth.getAccessTokenSnapshot();
      if (currentToken !== accessToken)
        throw new Error('로그인 계정이 변경되었습니다. 현재 회원 정보를 새로 확인해 주세요.');
      const currentMember = await Promise.race([
        auth.getMemberForAccessToken(accessToken),
        cancellationPromise,
      ]);
      if (
        currentMember.id !== memberId ||
        currentMemberIdRef.current !== memberId ||
        auth.getAccessTokenSnapshot() !== accessToken
      )
        throw new Error('로그인 계정이 변경되었습니다. 현재 회원 정보를 새로 확인해 주세요.');
      if (cancelled || !mountedRef.current) return;
      linkPostStartedRef.current = true;
      cancelLinkRef.current = null;
      setIsLinkRequestPending(true);
      await auth.linkSocialAccount({
        provider,
        code: callback.code,
        redirectUri: transaction.redirectUri,
        codeVerifier: transaction.codeVerifier,
        authorization: `Bearer ${accessToken}`,
      });
      if (!mountedRef.current) return;
      await queryClient.invalidateQueries({ queryKey: socialAccountsKey(memberId) });
    } catch (failure: unknown) {
      if (mountedRef.current && !cancelled) {
        setLinkFailure(
          failure instanceof Error && !(failure instanceof ApiError)
            ? failure.message
            : linkErrorMessage(failure),
        );
      }
    } finally {
      cancelLinkRef.current = null;
      linkAttemptLockRef.current = false;
      linkPostStartedRef.current = false;
      if (mountedRef.current) setIsLinkRequestPending(false);
      if (mountedRef.current) setLinkingProvider(null);
      if (!popup.closed) popup.close();
    }
  }
  const query = useQuery({
    queryKey: socialAccountsKey(memberId),
    enabled: realMode && Boolean(memberId),
    queryFn: async ({ signal }) => {
      const auth = await getMemberAuth();
      if (!auth.getSocialAccounts) throw new Error('소셜 계정 조회 기능을 사용할 수 없습니다.');
      return auth.getSocialAccounts({ signal });
    },
    retry: false,
  });
  const unlink = useMutation({
    mutationFn: async (provider: SocialAuthProvider) => {
      const auth = await getMemberAuth();
      if (!auth.unlinkSocialAccount) throw new Error('소셜 계정 해제 기능을 사용할 수 없습니다.');
      return auth.unlinkSocialAccount(provider);
    },
    onSuccess: async () => {
      setSelection(null);
      setActionFailure(null);
      await queryClient.invalidateQueries({ queryKey: socialAccountsKey(memberId) });
    },
    onError: async (error: unknown) => {
      if (
        error instanceof ApiError &&
        error.status === 404 &&
        error.serverCode === 'SOCIAL_ACCOUNT_NOT_LINKED'
      ) {
        setSelection(null);
        setActionFailure({
          memberId,
          message: '계정 연결 상태가 변경되어 최신 정보를 확인했습니다.',
        });
        await queryClient.invalidateQueries({
          queryKey: socialAccountsKey(memberId),
          refetchType: 'all',
        });
        return;
      }
      setActionFailure({ memberId, message: errorMessage(error) });
    },
  });

  if (!realMode) return null;
  const busy = unlink.isPending;
  return (
    <section className="mt-24">
      <DividerTitle>연결된 소셜 계정</DividerTitle>
      {query.isPending ? (
        <p role="status" className="py-16 text-body-s text-text-2">
          연결 계정을 불러오는 중입니다.
        </p>
      ) : null}
      {query.isError ? (
        <div className="py-16" role="alert">
          <p className="text-body-s text-text-2">{errorMessage(query.error)}</p>
          <Button className="mt-8" variant="secondary" onClick={() => void query.refetch()}>
            다시 시도
          </Button>
        </div>
      ) : null}
      {query.isSuccess && query.data.length === 0 ? (
        <p className="py-16 text-body-s text-text-2">연결된 소셜 계정이 없습니다.</p>
      ) : null}
      {query.data?.map((account) => (
        <div
          key={account.provider}
          className="flex flex-wrap items-center justify-between gap-12 border-b border-line py-14"
        >
          <div>
            <p className="text-label-m">{account.provider === 'kakao' ? '카카오' : 'Google'}</p>
            <p className="text-body-s text-text-2">{account.email ?? '이메일 정보 없음'}</p>
          </div>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setActionFailure(null);
              setSelection({ memberId, account });
            }}
          >
            연결 해제
          </Button>
        </div>
      ))}
      {isLinkRequestPending ? (
        <p role="status" className="py-8 text-body-s text-text-2">
          소셜 계정 연결 요청을 처리 중입니다. 완료될 때까지 기다려 주세요.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-8 py-16">
        {(['google', 'kakao'] as const).map((provider) => {
          const linked = query.data?.some((account) => account.provider === provider) ?? false;
          const providerName = provider === 'google' ? 'Google' : '카카오';
          return (
            <Button
              key={provider}
              variant="secondary"
              disabled={linked || linkingProvider !== null}
              onClick={() => void linkSocialAccount(provider)}
            >
              {linkingProvider === provider
                ? `${providerName} 연결 중…`
                : linked
                  ? `${providerName} 연결됨`
                  : `${providerName} 연결`}
            </Button>
          );
        })}
        {linkingProvider && !isLinkRequestPending ? (
          <Button variant="ghost" onClick={() => cancelLinkRef.current?.()}>
            연결 취소
          </Button>
        ) : null}
      </div>
      {linkFailure ? (
        <p role="alert" className="mb-12 text-body-s text-danger">
          {linkFailure}
        </p>
      ) : null}
      {actionError ? (
        <p role="status" className="mt-12 text-body-s text-text-2">
          {actionError}
        </p>
      ) : null}
      <Modal
        isOpen={selected !== null}
        onClose={() => {
          if (!busy) setSelection(null);
        }}
        title="소셜 계정 연결 해제"
        description={
          selected
            ? `${selected.provider === 'kakao' ? '카카오' : 'Google'} 계정(${selected.email ?? '이메일 정보 없음'}) 연결을 해제할까요?`
            : undefined
        }
        tone="danger"
        showCloseButton={!busy}
        actions={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setSelection(null)}>
              취소
            </Button>
            <Button
              disabled={busy || !selected}
              onClick={() => selected && unlink.mutate(selected.provider)}
            >
              {busy ? '해제 중…' : '연결 해제'}
            </Button>
          </>
        }
      >
        <p className="mt-12 text-body-s text-text-2">
          서버가 로그인 수단과 계정 권한을 확인합니다.
        </p>
        {selected && actionError ? (
          <p role="status" className="mt-12 text-body-s text-text-2">
            {actionError}
          </p>
        ) : null}
      </Modal>
    </section>
  );
}
