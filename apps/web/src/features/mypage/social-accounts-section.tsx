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
import { useContext, useState } from 'react';
import { getWebApiConfig } from '@/lib/api-config';
import { getMemberAuth } from '@/lib/member-auth';
import { DividerTitle } from './mypage-ui';

const socialAccountsKey = (memberId: string) => ['mypage', memberId, 'social-accounts'] as const;
const standaloneQueryClient = new QueryClient();

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.serverCode === 'SOCIAL_UNLINK_NOT_ALLOWED')
    return '로그인 수단은 하나 이상 연결되어 있어야 합니다. 다른 로그인 수단을 연결한 뒤 다시 시도해 주세요.';
  return '연결된 계정 상태를 불러오지 못했습니다. 다시 시도해 주세요.';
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
  const [selection, setSelection] = useState<{
    memberId: string;
    account: MemberSocialAccount;
  } | null>(null);
  const [actionFailure, setActionFailure] = useState<{ memberId: string; message: string } | null>(
    null,
  );
  const selected = selection?.memberId === memberId ? selection.account : null;
  const actionError = actionFailure?.memberId === memberId ? actionFailure.message : '';
  const realMode = getWebApiConfig().mode === 'real';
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
            <p className="text-body-s text-text-2">{account.email}</p>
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
            ? `${selected.provider === 'kakao' ? '카카오' : 'Google'} 계정(${selected.email}) 연결을 해제할까요?`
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
