'use client';

import { Button } from '@eum/ui/components/Button';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { queryKeys } from '@eum/api/query-keys';
import { PageContainer } from '@/components/page-container';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { useMemberSession } from '@/features/auth/member-session';
import { getMemberAuth } from '@/lib/member-auth';
import { MyPageShell } from './mypage-shell';

const WITHDRAWAL_REASONS = [
  '서비스 이용이 불편함',
  '필요한 상품이 없음',
  '구매 빈도가 낮음',
  '기타',
] as const;

export function WithdrawalPage() {
  const router = useRouter();
  const { member, status: memberStatus, refreshMember, setMember } = useMemberSession();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<(typeof WITHDRAWAL_REASONS)[number] | ''>('');
  const [detail, setDetail] = useState('');
  const [step, setStep] = useState<1 | 2>(1);
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLock = useRef(false);
  const withdrawalCheck = useQuery({
    queryKey: ['member-withdrawal-check', member?.id ?? 'anonymous'],
    enabled: memberStatus === 'ready' && Boolean(member),
    queryFn: async ({ signal }) => {
      const auth = await getMemberAuth();
      if (!auth.checkWithdrawal) throw new Error('탈퇴 가능 여부 조회 기능을 사용할 수 없습니다.');
      return auth.checkWithdrawal({ signal });
    },
  });

  async function handleWithdrawal() {
    if (!member || !reason || submitLock.current) return;
    const confirmed = window.confirm(
      '회원 탈퇴를 진행하면 계정 정보와 모든 기기 로그인이 삭제됩니다. 주문 기록은 유지됩니다. 계속하시겠습니까?',
    );
    if (!confirmed) return;
    submitLock.current = true;
    setIsSubmitting(true);
    setError('');
    try {
      const auth = await getMemberAuth();
      if (!auth.withdraw) throw new Error('탈퇴 기능을 사용할 수 없습니다.');
      await auth.withdraw({
        reason,
        ...(reason === '기타' && detail ? { reasonDetail: detail } : {}),
        ...(withdrawalCheck.data?.passwordRequired && password ? { password } : {}),
      });
      const memberQueryKeys = [
        queryKeys.inquiries.byMember(member.id),
        queryKeys.orders.byMember(member.id),
        queryKeys.addresses.byMember(member.id),
        queryKeys.coupons.byMember(member.id),
        queryKeys.myPage.byMember(member.id),
        queryKeys.productQuestions.byMember(member.id),
        ['reviewable-items', member.id],
      ];
      await Promise.all(memberQueryKeys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
      memberQueryKeys.forEach((queryKey) => queryClient.removeQueries({ queryKey }));
      setMember(null);
      router.replace('/');
    } catch (withdrawalError) {
      setError(
        withdrawalError instanceof Error
          ? withdrawalError.message
          : '탈퇴를 처리하지 못했습니다. 다시 시도해 주세요.',
      );
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  }

  function handleReasonSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason) {
      setError('탈퇴 사유를 선택해 주세요.');
      return;
    }
    setError('');
    setStep(2);
  }

  return (
    <MyPageShell activeSection="profile" title="회원 탈퇴">
      {memberStatus === 'loading' ? (
        <p role="status" className="py-56 text-center text-body-s text-text-3">
          회원 정보를 확인하는 중입니다.
        </p>
      ) : null}
      {memberStatus === 'error' ? (
        <section className="py-40 text-center">
          <p role="alert" className="text-body-s">
            회원 정보를 확인하지 못했습니다.
          </p>
          <Button
            className="mt-12"
            variant="secondary"
            size="s"
            onClick={() => void refreshMember()}
          >
            다시 시도
          </Button>
        </section>
      ) : null}
      {memberStatus === 'ready' && !member ? (
        <section className="py-40 text-center">
          <p className="text-body-s text-text-2">로그인 후 회원 탈퇴 안내를 확인할 수 있습니다.</p>
          <Link
            href="/login?redirect=%2Fmypage%2Fwithdrawal"
            className="mt-16 inline-flex min-h-44 items-center rounded-8 bg-text-1 px-16 text-label-m text-inverse focus-ring"
          >
            로그인
          </Link>
        </section>
      ) : null}
      {memberStatus === 'ready' && member ? (
        <PageContainer className="px-0">
          {step === 1 || step === 2 ? (
            <header className="mb-24">
              <p className="text-caption text-text-3">회원 정보</p>
              <h1 className="mt-8 text-h1">회원 탈퇴</h1>
              <p className="mt-8 text-body-s text-text-2">탈퇴 가능 여부를 서버에서 확인합니다.</p>
            </header>
          ) : null}
          {withdrawalCheck.isPending ? (
            <p role="status" className="mb-20 text-body-s text-text-3">
              탈퇴 가능 여부를 확인하는 중입니다.
            </p>
          ) : null}
          {withdrawalCheck.isError ? (
            <NoticeInline tone="danger" role="alert" className="mb-20">
              <div className="flex items-center justify-between gap-12">
                <span>탈퇴 가능 여부를 확인하지 못했습니다.</span>
                <Button size="s" variant="secondary" onClick={() => void withdrawalCheck.refetch()}>
                  다시 시도
                </Button>
              </div>
            </NoticeInline>
          ) : null}
          {withdrawalCheck.data ? (
            <NoticeInline
              tone={withdrawalCheck.data.withdrawable ? 'warning' : 'danger'}
              role={withdrawalCheck.data.withdrawable ? 'status' : 'alert'}
              className="mb-20"
            >
              {withdrawalCheck.data.withdrawable
                ? '탈퇴하면 회원 정보, 장바구니, 배송지, 소셜 연결이 삭제되고 모든 기기에서 로그아웃됩니다. 주문 기록은 유지됩니다.'
                : `진행 중인 주문 ${withdrawalCheck.data.activeOrderCount}건이 있어 현재 탈퇴할 수 없습니다.`}
            </NoticeInline>
          ) : null}
          {step === 1 ? (
            <form onSubmit={handleReasonSubmit} className="space-y-20">
              <fieldset className="space-y-12">
                <legend className="text-h3">탈퇴 사유를 선택해 주세요.</legend>
                {WITHDRAWAL_REASONS.map((item) => (
                  <label
                    key={item}
                    className="flex min-h-48 cursor-pointer items-center gap-12 rounded-8 border border-line px-16 focus-within:ring-2 focus-within:ring-text-1"
                  >
                    <input
                      type="radio"
                      name="withdrawal-reason"
                      value={item}
                      checked={reason === item}
                      onChange={() => setReason(item)}
                      className="size-16 accent-text-1"
                    />
                    <span className="text-body-s">{item}</span>
                  </label>
                ))}
              </fieldset>
              {reason === '기타' ? (
                <label className="block text-body-s">
                  상세 사유 (선택)
                  <textarea
                    value={detail}
                    onChange={(event) => setDetail(event.target.value)}
                    maxLength={500}
                    rows={4}
                    className="mt-8 w-full rounded-8 border border-line-strong p-12 focus-ring"
                  />
                  <span className="mt-4 block text-caption text-text-3">
                    탈퇴 사유에 비밀번호나 민감한 개인정보를 입력하지 마세요.
                  </span>
                </label>
              ) : null}
              {error ? (
                <p role="alert" className="text-body-s text-danger">
                  {error}
                </p>
              ) : null}
              <div className="flex flex-wrap justify-center gap-8">
                <Link
                  href="/mypage/profile"
                  className="inline-flex min-h-48 items-center rounded-8 border border-line-strong px-20 text-label-m focus-ring"
                >
                  취소
                </Link>
                <Button
                  type="submit"
                  size="l"
                  disabled={
                    withdrawalCheck.isPending ||
                    withdrawalCheck.isError ||
                    !withdrawalCheck.data?.withdrawable
                  }
                >
                  다음
                </Button>
              </div>
            </form>
          ) : null}
          {step === 2 ? (
            <section
              className="rounded-12 border border-line p-20 lg:p-32"
              aria-labelledby="withdrawal-review-heading"
            >
              <h2 id="withdrawal-review-heading" className="text-h3">
                탈퇴 안내를 확인해 주세요.
              </h2>
              <ul className="mt-16 list-disc space-y-8 pl-20 text-body-s text-text-2">
                <li>계정 이메일·이름·전화번호, 장바구니, 배송지, 소셜 연결이 삭제됩니다.</li>
                <li>모든 기기에서 로그아웃되며 기존 주문 기록은 유지됩니다.</li>
                {withdrawalCheck.data?.passwordRequired ? (
                  <li>현재 비밀번호를 입력해야 탈퇴할 수 있습니다.</li>
                ) : null}
              </ul>
              <div className="mt-20 rounded-8 bg-surface p-16 text-body-s">
                <span className="text-text-3">선택 사유</span>
                <p className="mt-4">
                  {reason}
                  {reason === '기타' && detail ? ` · ${detail}` : ''}
                </p>
              </div>
              {withdrawalCheck.data?.passwordRequired ? (
                <label className="mt-16 block text-body-s">
                  현재 비밀번호
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    maxLength={64}
                    onChange={(event) => setPassword(event.target.value)}
                    className="mt-8 min-h-44 w-full rounded-8 border border-line-strong px-12 focus-ring"
                  />
                </label>
              ) : null}
              <div className="mt-24 flex flex-wrap justify-center gap-8">
                <Button variant="secondary" size="l" onClick={() => setStep(1)}>
                  이전
                </Button>
                <Button
                  size="l"
                  variant="danger"
                  disabled={
                    !withdrawalCheck.data?.withdrawable ||
                    isSubmitting ||
                    (Boolean(withdrawalCheck.data?.passwordRequired) && password.length === 0)
                  }
                  onClick={() => void handleWithdrawal()}
                >
                  {isSubmitting ? '탈퇴 처리 중…' : '회원 탈퇴'}
                </Button>
              </div>
              {error ? (
                <p role="alert" className="mt-16 text-body-s text-danger">
                  {error}
                </p>
              ) : null}
            </section>
          ) : null}
        </PageContainer>
      ) : null}
    </MyPageShell>
  );
}
