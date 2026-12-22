'use client';

import { queryKeys } from '@eum/api/query-keys';
import type { BuyerSessionMember } from '@eum/api/types';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { clearAcceptedOrderNoticeOf } from '@/features/checkout/accepted-order-notice';
import { dropOrderIdempotencyForAllMembers } from '@/features/checkout/order-idempotency-storage';
import { getMemberAuth, getUnifiedAuth } from '@/lib/member-auth';

type MemberSessionStatus = 'loading' | 'ready' | 'error';

interface MemberSessionValue {
  member: BuyerSessionMember | null;
  status: MemberSessionStatus;
  refreshMember: () => Promise<BuyerSessionMember | null>;
  setMember: (member: BuyerSessionMember | null) => void;
  clearMember: () => Promise<void>;
}

const MemberSessionContext = createContext<MemberSessionValue | null>(null);

async function clearMemberScopedQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  memberId?: string,
) {
  if (memberId) {
    const memberQueryKeys = [
      queryKeys.inquiries.byMember(memberId),
      queryKeys.orders.byMember(memberId),
      queryKeys.addresses.byMember(memberId),
      queryKeys.coupons.byMember(memberId),
      queryKeys.myPage.byMember(memberId),
      queryKeys.productQuestions.byMember(memberId),
      queryKeys.wishlist.byMember(memberId),
    ];
    await Promise.all(memberQueryKeys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
    memberQueryKeys.forEach((queryKey) => queryClient.removeQueries({ queryKey }));
    return;
  }

  await Promise.all([
    queryClient.cancelQueries({ queryKey: queryKeys.inquiries.all }),
    queryClient.cancelQueries({ queryKey: queryKeys.orders.allByMember }),
    queryClient.cancelQueries({ queryKey: queryKeys.addresses.all }),
    queryClient.cancelQueries({ queryKey: queryKeys.coupons.all }),
    queryClient.cancelQueries({ queryKey: queryKeys.myPage.all }),
    queryClient.cancelQueries({ queryKey: queryKeys.productQuestions.all }),
    queryClient.cancelQueries({ queryKey: queryKeys.wishlist.all }),
  ]);
  queryClient.removeQueries({ queryKey: queryKeys.inquiries.all });
  queryClient.removeQueries({ queryKey: queryKeys.orders.allByMember });
  queryClient.removeQueries({ queryKey: queryKeys.addresses.all });
  queryClient.removeQueries({ queryKey: queryKeys.coupons.all });
  queryClient.removeQueries({ queryKey: queryKeys.myPage.all });
  queryClient.removeQueries({ queryKey: queryKeys.productQuestions.all });
  queryClient.removeQueries({ queryKey: queryKeys.wishlist.all });
}

/** 회원 목 세션은 userId만 저장하고, 프로필은 앱이 열린 동안 메모리에서만 유지합니다. */
export function MemberSessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [member, setMember] = useState<BuyerSessionMember | null>(null);
  const [status, setStatus] = useState<MemberSessionStatus>('loading');
  const sessionRevisionRef = useRef(0);
  // 회원 전환과 세션 만료 때 이전 회원을 알아야 하므로 현재 회원 ID를 동기적으로 함께 둡니다.
  const memberIdRef = useRef<string | null>(null);
  // 로그인 중인 회원이 다른 회원으로 바뀌거나 세션이 끊기면 일반 재시도 키와 이전 회원의 접수 알림을 지웁니다.
  // 확인 필요 표식은 회원 ID에 묶여 있으므로 남깁니다. 처음 복원(이전 회원 없음)은 기록을 건드리지 않습니다.
  const applyMember = useCallback((nextMember: BuyerSessionMember | null) => {
    const previousMemberId = memberIdRef.current;
    const nextMemberId = nextMember?.id ?? null;
    memberIdRef.current = nextMemberId;
    if (previousMemberId !== null && previousMemberId !== nextMemberId) {
      dropOrderIdempotencyForAllMembers();
      clearAcceptedOrderNoticeOf(previousMemberId);
    }
    setMember(nextMember);
  }, []);

  const setSessionMember = useCallback(
    (nextMember: BuyerSessionMember | null) => {
      sessionRevisionRef.current += 1;
      applyMember(nextMember);
      setStatus('ready');
    },
    [applyMember],
  );

  const refreshMember = useCallback(async () => {
    const requestRevision = ++sessionRevisionRef.current;
    setStatus('loading');
    try {
      const currentMember = await (await getMemberAuth()).getCurrentUser();
      if (requestRevision !== sessionRevisionRef.current) return null;
      applyMember(currentMember);
      setStatus('ready');
      return currentMember;
    } catch {
      if (requestRevision !== sessionRevisionRef.current) return null;
      applyMember(null);
      setStatus('error');
      return null;
    }
  }, [applyMember]);

  const clearMember = useCallback(async () => {
    const requestRevision = ++sessionRevisionRef.current;
    const previousMemberId = memberIdRef.current;
    try {
      // 관리자 세션 쿠키가 남아 /admin이 다시 열리지 않도록 통합 로그아웃을 호출합니다.
      await (await getUnifiedAuth()).logout();
    } finally {
      await clearMemberScopedQueries(queryClient);
      // 로그아웃 때 일반 재시도 키와 이전 회원의 접수 알림을 지웁니다. 확인 필요 표식은 같은 회원이 다시 들어올 때까지 남깁니다.
      dropOrderIdempotencyForAllMembers();
      if (previousMemberId) clearAcceptedOrderNoticeOf(previousMemberId);
      if (requestRevision === sessionRevisionRef.current) {
        applyMember(null);
        setStatus('ready');
      }
    }
  }, [applyMember, queryClient]);

  useEffect(() => {
    const previousMemberId = member?.id;
    return () => {
      if (previousMemberId) void clearMemberScopedQueries(queryClient, previousMemberId);
    };
  }, [member?.id, queryClient]);

  useEffect(() => {
    let isMounted = true;
    const requestRevision = sessionRevisionRef.current;
    void getMemberAuth()
      .then((memberAuth) => memberAuth.getCurrentUser())
      .then((currentMember) => {
        if (!isMounted || requestRevision !== sessionRevisionRef.current) return;
        applyMember(currentMember);
        setStatus('ready');
      })
      .catch(() => {
        if (!isMounted || requestRevision !== sessionRevisionRef.current) return;
        applyMember(null);
        setStatus('error');
      });

    return () => {
      isMounted = false;
    };
  }, [applyMember]);

  const value = useMemo(
    () => ({ member, status, refreshMember, setMember: setSessionMember, clearMember }),
    [member, status, refreshMember, setSessionMember, clearMember],
  );

  return <MemberSessionContext value={value}>{children}</MemberSessionContext>;
}

export function useMemberSession(): MemberSessionValue {
  const value = use(MemberSessionContext);
  if (!value) throw new Error('useMemberSession은 MemberSessionProvider 안에서만 씁니다.');
  return value;
}
