import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@eum/api/errors';
import { Button } from '@eum/ui/components/Button';
import { Pagination } from '@eum/ui/components/Pagination';
import { Modal } from '@eum/ui/components/Modal';
import type {
  AdminClaim,
  AdminClaimResponseStatus,
  BuyerClaimStatus,
  ClaimStatus,
  ClaimType,
} from '@eum/api/types';
import type { RefundAccountInput } from '@eum/api/shop-api';
import {
  AdminConfirmDialog,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminSelect,
  formatAdminCurrency,
  formatAdminDateTime,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import { getAdminMutationErrorMessage } from '@/lib/admin-api-message';
import { isCancelableOrderStatus } from '@/lib/order-status-transition';

type ClaimTypeFilter = ClaimType | '';
type ClaimStatusFilter = AdminClaimResponseStatus | '';

const CLAIM_TYPE_LABEL: Record<ClaimType, string> = {
  cancel: '취소',
  return: '반품',
  exchange: '교환',
};
const CLAIM_STATUS_LABEL: Record<BuyerClaimStatus, string> = {
  requested: '접수',
  processing: '처리 중',
  completed: '완료',
  rejected: '거절',
  withdrawn: '철회',
};
const SERVER_STATUS_LABEL: Record<AdminClaimResponseStatus, string> = {
  REQUESTED: '접수',
  PROCESSING: '처리 중',
  COMPLETED: '완료',
  REJECTED: '거절',
  WITHDRAWN: '철회',
};
const cancelMarkerKey = (claimId: string, orderId: string) =>
  `eum.admin.claim-cancel.pending.${claimId}.${orderId}`;
const cancelStateScopeKey = (claimId: string, orderId: string) =>
  JSON.stringify([claimId, orderId]);

function isCancelResolutionConfirmed(order: {
  cancellable?: boolean | null;
  status?: string | null;
}) {
  if (order.status === 'CANCEL_REQUESTED') return false;
  return order.cancellable === false || order.status === 'CANCELED' || order.status === 'EXPIRED';
}

function clearPendingCancelMarker(storage: Storage, markerKey: string) {
  if (storage.getItem(markerKey) !== 'pending') return false;
  storage.removeItem(markerKey);
  return true;
}

function isAmbiguousCancelResult(error: unknown) {
  if (!(error instanceof ApiError)) return true;
  if (error.status === 502 && error.serverCode === 'CANCEL_FAILED') return false;
  if (error.status === 202 || error.status === 408 || (error.status ?? 0) >= 500) return true;
  return !(
    (error.status === 400 &&
      ['INVALID_INPUT', 'REFUND_ACCOUNT_REQUIRED'].includes(error.serverCode ?? '')) ||
    (error.status === 404 && error.serverCode === 'ORDER_NOT_FOUND') ||
    (error.status === 409 &&
      ['CANCEL_NOT_ALLOWED', 'CANCEL_NOT_ALLOWED_AFTER_SHIPPING'].includes(error.serverCode ?? ''))
  );
}

export function AdminClaimsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [typeFilter, setTypeFilter] = useState<ClaimTypeFilter>('');
  const [statusFilter, setStatusFilter] = useState<ClaimStatusFilter>('');
  const [orderNoInput, setOrderNoInput] = useState('');
  const [orderNoFilter, setOrderNoFilter] = useState('');
  const [memberIdInput, setMemberIdInput] = useState('');
  const [memberIdFilter, setMemberIdFilter] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [memoDraft, setMemoDraft] = useState('');
  const [memoClaimId, setMemoClaimId] = useState('');
  const [statusDraftState, setStatusDraftState] = useState<{
    claimId: string;
    status: ClaimStatus;
  } | null>(null);
  const [trackingDraft, setTrackingDraft] = useState({
    returnCourier: '',
    returnTrackingNumber: '',
    exchangeCourier: '',
    exchangeTrackingNumber: '',
  });
  const [trackingClaimId, setTrackingClaimId] = useState('');
  const [buyerPaysShipping, setBuyerPaysShipping] = useState<boolean | null>(null);
  const [restock, setRestock] = useState<boolean | null>(null);
  const [refundAccountDraft, setRefundAccountDraft] = useState<{
    claimId: string;
    account: RefundAccountInput;
  } | null>(null);
  const [cancelRefundAccountDraft, setCancelRefundAccountDraft] = useState<{
    claimId: string;
    account: RefundAccountInput;
  } | null>(null);
  const [cancelPendingScopes, setCancelPendingScopes] = useState<Set<string>>(() => new Set());
  const [cancelMarkerRemovalObservedScopes, setCancelMarkerRemovalObservedScopes] = useState<
    Set<string>
  >(() => new Set());
  const [message, setMessage] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  // window.confirm 대신 쓰는 확인 모달. run은 확인 버튼을 눌렀을 때만 실행됩니다.
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    run: () => void;
  } | null>(null);
  const [completionTarget, setCompletionTarget] = useState<AdminClaim | null>(null);

  const claimsQuery = useQuery({
    queryKey: [
      'admin',
      'claims',
      page,
      pageSize,
      typeFilter,
      statusFilter,
      orderNoFilter,
      memberIdFilter,
    ],
    queryFn: async ({ signal }) =>
      (await getShopApi()).claims.adminListPage(
        {
          type: typeFilter
            ? (typeFilter.toUpperCase() as 'CANCEL' | 'RETURN' | 'EXCHANGE')
            : undefined,
          status: statusFilter || undefined,
          orderNo: orderNoFilter || undefined,
          memberId: memberIdFilter || undefined,
          page: page - 1,
          size: pageSize,
        },
        { signal },
      ),
  });
  const claims = claimsQuery.data?.content ?? [];
  const activeSummary = claims.find((claim) => claim.id === selectedId) ?? claims[0];
  const activeId = activeSummary?.id ?? '';
  const detailQuery = useQuery({
    queryKey: ['admin', 'claims', 'detail', activeId],
    queryFn: async ({ signal }) => (await getShopApi()).claims.adminGetById(activeId, { signal }),
    enabled: activeId !== '',
  });
  const active = detailQuery.data?.id === activeId ? detailQuery.data : undefined;
  const statusDraft =
    active && statusDraftState?.claimId === active.id ? statusDraftState.status : '';
  const memoValue = memoClaimId === active?.id ? memoDraft : (active?.adminMemo ?? '');
  const activeTracking =
    trackingClaimId === active?.id
      ? trackingDraft
      : {
          returnCourier: active?.returnCourier ?? '',
          returnTrackingNumber: active?.returnTrackingNumber ?? '',
          exchangeCourier: active?.exchangeCourier ?? '',
          exchangeTrackingNumber: active?.exchangeTrackingNumber ?? '',
        };
  const refundPreviewQuery = useQuery({
    queryKey: ['admin', 'claims', 'refund-preview', active?.id, buyerPaysShipping],
    queryFn: async ({ signal }) =>
      (await getShopApi()).claims.getAdminRefundPreview(active!.id, buyerPaysShipping ?? true, {
        signal,
      }),
    enabled: Boolean(active?.id && active.type === 'return' && buyerPaysShipping !== null),
  });
  const refundAccountRequired = Boolean(
    refundPreviewQuery.data?.refundAccountRequired && !refundPreviewQuery.data?.refundAccountSaved,
  );
  const activeRefundAccount =
    active && refundAccountDraft?.claimId === active.id
      ? refundAccountDraft.account
      : { bankCode: '', accountNumber: '', holderName: '' };
  const updateRefundAccount = (claimId: string, update: Partial<RefundAccountInput>) => {
    setRefundAccountDraft((current) => ({
      claimId,
      account: {
        ...(current?.claimId === claimId
          ? current.account
          : { bankCode: '', accountNumber: '', holderName: '' }),
        ...update,
      },
    }));
  };
  const activeCancelRefundAccount =
    active && cancelRefundAccountDraft?.claimId === active.id
      ? cancelRefundAccountDraft.account
      : { bankCode: '', accountNumber: '', holderName: '' };
  const updateCancelRefundAccount = (claimId: string, update: Partial<RefundAccountInput>) => {
    setCancelRefundAccountDraft((current) => ({
      claimId,
      account: {
        ...(current?.claimId === claimId
          ? current.account
          : { bankCode: '', accountNumber: '', holderName: '' }),
        ...update,
      },
    }));
  };
  const activeOrderId = active?.orderId ?? '';
  // 취소 신청의 허용 여부는 주문 상세와 같은 캐시 키로 주문 상태를 읽어 판단합니다.
  const cancelTargetOrderQuery = useQuery({
    queryKey: ['admin', 'orders', 'contract-detail', activeOrderId],
    queryFn: async ({ signal }) =>
      (await getShopApi()).adminOrders.getById(activeOrderId, { signal }),
    enabled: Boolean(activeId && active?.type === 'cancel' && activeOrderId),
  });
  const isCancelClaim = active?.type === 'cancel';
  const activeCancelScopeKey =
    isCancelClaim && active?.id && active.orderId
      ? cancelStateScopeKey(active.id, active.orderId)
      : null;
  const isCancelOrderAlreadyTerminal =
    isCancelClaim && ['CANCELED', 'EXPIRED'].includes(cancelTargetOrderQuery.data?.status ?? '');
  const cancelRefundAccountRequired = isCancelClaim
    ? isCancelOrderAlreadyTerminal
      ? false
      : cancelTargetOrderQuery.data?.refundAccountRequired
    : undefined;
  const refundBanksQuery = useQuery({
    queryKey: ['admin', 'refund-banks'],
    queryFn: async ({ signal }) => {
      const api = await getShopApi();
      if (!api.orders.listRefundBanks) throw new Error('환불 은행 목록 API가 없습니다.');
      return api.orders.listRefundBanks({ signal });
    },
    enabled:
      refundAccountRequired ||
      (cancelRefundAccountRequired === true && !isCancelOrderAlreadyTerminal),
  });
  // 취소 사유는 상세 화면과 같은 기준(공백 제거 후 1~200자)입니다. 서버 검증과 맞춰 둡니다.
  const cancelReasonLength = active?.reason.trim().length ?? 0;
  const isCancelReasonValid = cancelReasonLength >= 1 && cancelReasonLength <= 200;
  const isCancelOrderAllowed =
    isCancelClaim &&
    (isCancelOrderAlreadyTerminal ||
      (isCancelableOrderStatus(cancelTargetOrderQuery.data?.status) &&
        cancelTargetOrderQuery.data?.cancellable === true &&
        (cancelRefundAccountRequired === true || cancelRefundAccountRequired === false)));
  const selectedCancelBankExists = (refundBanksQuery.data ?? []).some(
    (bank) => bank.code === activeCancelRefundAccount.bankCode,
  );
  const cancelRefundAccountValid =
    cancelRefundAccountRequired !== true ||
    (refundBanksQuery.isSuccess &&
      selectedCancelBankExists &&
      /^[0-9](-?[0-9]){5,19}$/.test(activeCancelRefundAccount.accountNumber.trim()) &&
      Boolean(activeCancelRefundAccount.holderName.trim()) &&
      activeCancelRefundAccount.holderName.trim().length <= 50);
  const cancelPending = activeCancelScopeKey
    ? cancelPendingScopes.has(activeCancelScopeKey)
    : false;
  const refreshCancelState = useCallback(
    async (markerRemovalObserved = false) => {
      if (!isCancelClaim || !active?.id || !active.orderId) return;
      const scopeKey = cancelStateScopeKey(active.id, active.orderId);
      if (markerRemovalObserved) {
        setCancelMarkerRemovalObservedScopes((current) => new Set(current).add(scopeKey));
      }
      try {
        if (!navigator.locks) throw new Error('CANCEL_LOCK_UNAVAILABLE');
        await navigator.locks.request(
          `eum-admin-claim-cancel:${active.orderId}`,
          { mode: 'exclusive' },
          async () => {
            const markerKey = cancelMarkerKey(active.id, active.orderId);
            const api = await getShopApi();
            const [freshOrder, freshClaim] = await Promise.all([
              api.adminOrders.getById(active.orderId),
              api.claims.adminGetById(active.id),
            ]);
            if (freshOrder.id !== active.orderId || freshClaim.id !== active.id) {
              setCancelPendingScopes((current) => new Set(current).add(scopeKey));
              return;
            }

            queryClient.setQueryData(
              ['admin', 'orders', 'contract-detail', active.orderId],
              freshOrder,
            );
            queryClient.setQueryData(['admin', 'claims', 'detail', active.id], freshClaim);

            const storage = window.localStorage;
            const hasPendingMarker = storage.getItem(markerKey) === 'pending';
            const hasConfirmedResolution =
              freshOrder.status !== 'CANCEL_REQUESTED' &&
              (freshClaim.status === 'completed' || isCancelResolutionConfirmed(freshOrder));
            if (hasPendingMarker && hasConfirmedResolution) {
              if (!clearPendingCancelMarker(storage, markerKey)) {
                setCancelPendingScopes((current) => new Set(current).add(scopeKey));
                return;
              }
            } else if (hasPendingMarker) {
              setCancelPendingScopes((current) => new Set(current).add(scopeKey));
              return;
            } else if (
              (markerRemovalObserved || cancelMarkerRemovalObservedScopes.has(scopeKey)) &&
              !hasConfirmedResolution
            ) {
              storage.setItem(markerKey, 'pending');
              setCancelPendingScopes((current) => new Set(current).add(scopeKey));
              return;
            }

            setCancelPendingScopes((current) => {
              if (!current.has(scopeKey)) return current;
              const next = new Set(current);
              next.delete(scopeKey);
              return next;
            });
            setCancelMarkerRemovalObservedScopes((current) => {
              if (!current.has(scopeKey)) return current;
              const next = new Set(current);
              next.delete(scopeKey);
              return next;
            });
          },
        );
      } catch {
        setCancelPendingScopes((current) => new Set(current).add(scopeKey));
      }
    },
    [active, cancelMarkerRemovalObservedScopes, isCancelClaim, queryClient],
  );
  useEffect(() => {
    if (!isCancelClaim || !active?.id || !active.orderId) return;
    const key = cancelMarkerKey(active.id, active.orderId);
    const scopeKey = cancelStateScopeKey(active.id, active.orderId);
    const syncMarker = () => {
      try {
        const hasPendingMarker = window.localStorage.getItem(key) === 'pending';
        setCancelPendingScopes((current) => {
          if (hasPendingMarker) return new Set(current).add(scopeKey);
          if (!current.has(scopeKey)) return current;
          const next = new Set(current);
          next.delete(scopeKey);
          return next;
        });
      } catch {
        setCancelPendingScopes((current) => new Set(current).add(scopeKey));
      }
    };
    syncMarker();
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return;
      if ((event.key === key && event.newValue === null) || event.key === null) {
        setCancelPendingScopes((current) => new Set(current).add(scopeKey));
        setCancelMarkerRemovalObservedScopes((current) => new Set(current).add(scopeKey));
        void refreshCancelState(true);
      } else {
        syncMarker();
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [active?.id, active?.orderId, isCancelClaim, refreshCancelState]);
  const canSubmitCancel =
    isCancelOrderAllowed && isCancelReasonValid && cancelRefundAccountValid && !cancelPending;
  const cancelBlockedReason = !isCancelClaim
    ? ''
    : cancelPending
      ? '취소 요청 결과를 확인 중입니다. 주문 상태를 새로 조회하기 전에는 재요청할 수 없습니다.'
      : !isCancelReasonValid
        ? '취소 사유는 1~200자여야 해서 주문 취소를 처리할 수 없습니다.'
        : cancelTargetOrderQuery.isPending
          ? '주문 상태를 확인하는 중입니다.'
          : cancelTargetOrderQuery.isError
            ? '주문 상태를 불러오지 못해 주문 취소를 처리할 수 없습니다.'
            : isCancelOrderAllowed
              ? ''
              : '현재 주문 상태에서는 주문 취소를 처리할 수 없습니다. 입금 대기·결제 완료·상품 준비중 단계에서만 가능합니다.';

  const applyFilters = () => {
    const normalizedMemberId = memberIdInput.trim();
    if (normalizedMemberId && !/^\d+$/.test(normalizedMemberId)) {
      setMessage('회원 ID는 숫자로 입력해 주세요.');
      return;
    }
    setMessage('');
    setSelectedId('');
    setPage(1);
    setOrderNoFilter(orderNoInput.trim());
    setMemberIdFilter(normalizedMemberId);
  };

  const updateClaim = async () => {
    if (!active || isUpdating) return;
    const statusChanged = statusDraft !== '' && statusDraft !== active.status;
    const update = {
      ...(statusChanged ? { status: statusDraft } : {}),
      ...(memoValue !== active.adminMemo ? { adminMemo: memoValue } : {}),
      ...(active.type !== 'cancel' && activeTracking.returnCourier !== (active.returnCourier ?? '')
        ? { returnCourier: activeTracking.returnCourier }
        : {}),
      ...(active.type !== 'cancel' &&
      activeTracking.returnTrackingNumber !== (active.returnTrackingNumber ?? '')
        ? { returnTrackingNumber: activeTracking.returnTrackingNumber }
        : {}),
      ...(active.type === 'exchange' &&
      activeTracking.exchangeCourier !== (active.exchangeCourier ?? '')
        ? { exchangeCourier: activeTracking.exchangeCourier }
        : {}),
      ...(active.type === 'exchange' &&
      activeTracking.exchangeTrackingNumber !== (active.exchangeTrackingNumber ?? '')
        ? { exchangeTrackingNumber: activeTracking.exchangeTrackingNumber }
        : {}),
    };
    if (Object.keys(update).length === 0) {
      setMessage('저장할 변경 사항이 없습니다.');
      return;
    }
    const trackingChanged =
      'returnCourier' in update ||
      'returnTrackingNumber' in update ||
      'exchangeCourier' in update ||
      'exchangeTrackingNumber' in update;
    const confirmDescription = `${statusChanged && statusDraft ? `${CLAIM_STATUS_LABEL[statusDraft]} 상태` : '클레임 처리 정보'}${trackingChanged ? ' 및 송장 정보' : ''}를 변경할까요?`;
    const runUpdate = async () => {
      setIsUpdating(true);
      setMessage('');
      try {
        await (await getShopApi()).claims.updateAdmin(active.id, update);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['admin', 'claims'] }),
          queryClient.invalidateQueries({ queryKey: ['claims'] }),
        ]);
        setMemoClaimId('');
        setTrackingClaimId('');
        setStatusDraftState(null);
        setMessage('클레임 변경 내용을 서버에 저장했습니다.');
      } catch (error) {
        setMessage(getAdminMutationErrorMessage(error, '클레임', '저장'));
        await detailQuery.refetch();
      } finally {
        setIsUpdating(false);
      }
    };
    if (statusChanged || trackingChanged) {
      setPendingConfirm({
        title: '클레임 변경을 저장할까요?',
        description: confirmDescription,
        confirmLabel: '변경 저장',
        run: () => void runUpdate(),
      });
      return;
    }
    await runUpdate();
  };

  const completeClaim = async () => {
    if (!completionTarget || isCompleting) return;
    if (completionTarget.type === 'cancel') {
      const cancelTarget = completionTarget;
      setCompletionTarget(null);
      if (active?.id !== cancelTarget.id) {
        setMessage('선택된 신청이 변경되었습니다. 대상 신청을 다시 열어 확인해 주세요.');
        return;
      }
      // 취소 사유는 신청에 적힌 사유를 그대로 씁니다. 비어 있으면 서버를 호출하지 않습니다.
      const cancelReason = cancelTarget.reason.trim();
      if (!cancelReason) {
        setMessage('취소 사유가 없어 주문 취소를 요청하지 않았습니다.');
        return;
      }
      if (cancelReason.length > 200) {
        setMessage('취소 사유는 200자 이하로 입력해 주세요. 주문 취소를 요청하지 않았습니다.');
        return;
      }
      if (!isCancelOrderAllowed) {
        setMessage('현재 주문 상태에서는 주문 취소를 처리할 수 없습니다.');
        return;
      }
      if (!cancelRefundAccountValid) {
        setMessage('환불 계좌 은행 목록과 입력값을 확인해 주세요.');
        return;
      }
      const scopeKey = cancelStateScopeKey(cancelTarget.id, cancelTarget.orderId);
      const executeOrderCancel = async () => {
        setIsCompleting(true);
        setMessage('');
        try {
          const locks = navigator.locks;
          if (!locks) throw new Error('CANCEL_LOCK_UNAVAILABLE');
          const lockResult = await locks.request(
            `eum-admin-claim-cancel:${cancelTarget.orderId}`,
            { mode: 'exclusive', ifAvailable: true },
            async (lock) => {
              if (!lock) return 'locked';
              const markerKey = cancelMarkerKey(cancelTarget.id, cancelTarget.orderId);
              let storage: Storage;
              try {
                storage = window.localStorage;
                if (storage.getItem(markerKey) === 'pending') return 'pending';
              } catch {
                return 'storage-error';
              }
              const api = await getShopApi();
              const latestOrder = await api.adminOrders.getById(cancelTarget.orderId);
              const latestClaim = await api.claims.adminGetById(cancelTarget.id);
              const latestRefundRequired = latestOrder.refundAccountRequired;
              const isLatestOrderAlreadyTerminal = ['CANCELED', 'EXPIRED'].includes(
                latestOrder.status ?? '',
              );
              const isLatestOrderCancellable =
                isCancelableOrderStatus(latestOrder.status) &&
                latestOrder.cancellable === true &&
                (latestRefundRequired === true || latestRefundRequired === false);
              if (
                latestClaim.type !== 'cancel' ||
                latestClaim.status !== 'processing' ||
                (!isLatestOrderAlreadyTerminal && !isLatestOrderCancellable)
              )
                return 'stale';
              if (
                !isLatestOrderAlreadyTerminal &&
                latestRefundRequired !== (cancelRefundAccountRequired === true)
              )
                return 'stale';
              if (!isLatestOrderAlreadyTerminal && latestRefundRequired) {
                const account = activeCancelRefundAccount;
                if (
                  !selectedCancelBankExists ||
                  !/^[0-9](-?[0-9]){5,19}$/.test(account.accountNumber.trim()) ||
                  !account.holderName.trim() ||
                  account.holderName.trim().length > 50
                )
                  return 'invalid-account';
              }
              storage.setItem(markerKey, 'pending');
              let requestError: unknown;
              try {
                await api.claims.completeAdmin(cancelTarget.id, {
                  claimType: 'cancel',
                  reason: cancelReason,
                  ...(!isLatestOrderAlreadyTerminal && latestRefundRequired
                    ? {
                        refundAccount: {
                          bankCode: activeCancelRefundAccount.bankCode,
                          accountNumber: activeCancelRefundAccount.accountNumber.trim(),
                          holderName: activeCancelRefundAccount.holderName.trim(),
                        },
                      }
                    : {}),
                });
              } catch (error) {
                requestError = error;
              }
              await Promise.all([
                queryClient.invalidateQueries({ queryKey: ['admin', 'claims'] }),
                queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] }),
                queryClient.invalidateQueries({ queryKey: ['claims'] }),
              ]);
              const [freshOrder, freshClaim] = await Promise.all([
                api.adminOrders.getById(cancelTarget.orderId).catch(() => null),
                api.claims.adminGetById(cancelTarget.id).catch(() => null),
              ]);
              const confirmedTransition =
                freshOrder?.id === cancelTarget.orderId &&
                freshOrder.status !== 'CANCEL_REQUESTED' &&
                (freshClaim?.status === 'completed' || isCancelResolutionConfirmed(freshOrder));
              if (freshOrder?.id === cancelTarget.orderId) {
                queryClient.setQueryData(
                  ['admin', 'orders', 'contract-detail', cancelTarget.orderId],
                  freshOrder,
                );
              }
              if (freshClaim?.id === cancelTarget.id) {
                queryClient.setQueryData(
                  ['admin', 'claims', 'detail', cancelTarget.id],
                  freshClaim,
                );
              }
              if (requestError && !isAmbiguousCancelResult(requestError)) {
                clearPendingCancelMarker(storage, markerKey);
                throw requestError;
              }
              if (confirmedTransition) {
                clearPendingCancelMarker(storage, markerKey);
              }
              if (requestError && !confirmedTransition) throw requestError;
              if (requestError) return 'resolved';
              return confirmedTransition ? 'complete' : 'pending';
            },
          );
          if (lockResult === 'pending') {
            setCancelPendingScopes((current) => new Set(current).add(scopeKey));
            setMessage(
              '이미 취소 처리가 진행 중입니다. 주문과 신청 상태를 새로고침해 확인해 주세요.',
            );
          } else if (lockResult === 'storage-error' || lockResult === 'locked') {
            setMessage(
              '취소 중복 요청을 안전하게 확인할 수 없습니다. 새로고침 후 다시 확인해 주세요.',
            );
          } else if (lockResult === 'stale') {
            await Promise.all([cancelTargetOrderQuery.refetch(), detailQuery.refetch()]);
            setMessage(
              '최신 주문·신청 상태가 변경되어 취소를 보내지 않았습니다. 새로고침해 확인해 주세요.',
            );
          } else if (lockResult === 'invalid-account') {
            setMessage('환불 계좌를 확인해 주세요. 은행 목록과 입력값을 다시 확인해 주세요.');
          } else if (lockResult === 'resolved') {
            setCancelPendingScopes((current) => {
              if (!current.has(scopeKey)) return current;
              const next = new Set(current);
              next.delete(scopeKey);
              return next;
            });
            setCancelMarkerRemovalObservedScopes((current) => {
              if (!current.has(scopeKey)) return current;
              const next = new Set(current);
              next.delete(scopeKey);
              return next;
            });
            setMessage('취소 요청 후 서버의 최신 주문·신청 상태를 확인했습니다.');
          } else {
            setCancelPendingScopes((current) => {
              if (!current.has(scopeKey)) return current;
              const next = new Set(current);
              next.delete(scopeKey);
              return next;
            });
            setMessage('클레임 취소 처리를 요청했습니다. 주문과 신청 상태를 다시 불러왔습니다.');
          }
        } catch (error) {
          const pendingResult = isAmbiguousCancelResult(error);
          setMessage(
            pendingResult
              ? '취소 처리를 확인하고 있습니다. 중복 요청하지 말고 주문 상태를 다시 확인해 주세요.'
              : getAdminMutationErrorMessage(error, '클레임', '완료'),
          );
          if (isAmbiguousCancelResult(error)) {
            setCancelPendingScopes((current) => new Set(current).add(scopeKey));
          }
          await Promise.all([cancelTargetOrderQuery.refetch(), detailQuery.refetch()]);
        } finally {
          setIsCompleting(false);
          setCancelRefundAccountDraft(null);
        }
      };
      const isAlreadyTerminal = isCancelOrderAlreadyTerminal;
      setPendingConfirm({
        title: isAlreadyTerminal ? '취소 신청을 완료할까요?' : '주문 취소를 서버에 요청할까요?',
        description: isAlreadyTerminal
          ? `${cancelTarget.orderId} 주문은 이미 취소 또는 만료 상태입니다. 취소 신청을 완료 처리합니다.`
          : `${cancelTarget.orderId} 주문의 취소 클레임을 서버에 요청합니다. 취소 사유는 신청 사유를 사용합니다.`,
        confirmLabel: isAlreadyTerminal ? '취소 신청 완료' : '주문 취소 요청',
        run: () => void executeOrderCancel(),
      });
      return;
    }
    if (active?.id !== completionTarget.id) {
      setMessage('선택된 신청이 변경되었습니다. 대상 신청을 다시 열어 확인해 주세요.');
      return;
    }
    if (buyerPaysShipping === null || restock === null) {
      setMessage('배송비 부담 주체와 재고 복귀 여부를 선택해 주세요.');
      return;
    }
    const preview = refundPreviewQuery.data;
    if (
      completionTarget.type === 'return' &&
      (refundPreviewQuery.isFetching || !refundPreviewQuery.isSuccess || !preview)
    ) {
      setMessage('환불 미리보기를 먼저 불러와 주세요.');
      return;
    }
    const targetRefundAccountRequired = Boolean(
      completionTarget.type === 'return' &&
      preview?.refundAccountRequired &&
      !preview.refundAccountSaved,
    );
    const targetRefundAccount =
      refundAccountDraft?.claimId === completionTarget.id
        ? refundAccountDraft.account
        : { bankCode: '', accountNumber: '', holderName: '' };
    if (
      targetRefundAccountRequired &&
      (!targetRefundAccount.bankCode ||
        !targetRefundAccount.accountNumber.trim() ||
        !targetRefundAccount.holderName.trim())
    ) {
      setMessage('환불 계좌 은행, 계좌번호, 예금주를 모두 입력해 주세요.');
      return;
    }
    const action = completionTarget.type === 'return' ? '반품 환불을 시작' : '교환 신청을 완료';
    const executeCompletion = async () => {
      setIsCompleting(true);
      setMessage('');
      try {
        await (
          await getShopApi()
        ).claims.completeAdmin(completionTarget.id, {
          claimType: completionTarget.type,
          buyerPaysShipping,
          restock,
          ...(targetRefundAccountRequired
            ? {
                refundAccount: {
                  bankCode: targetRefundAccount.bankCode,
                  accountNumber: targetRefundAccount.accountNumber.trim(),
                  holderName: targetRefundAccount.holderName.trim(),
                },
              }
            : {}),
        });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['admin', 'claims'] }),
          queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] }),
          queryClient.invalidateQueries({ queryKey: ['claims'] }),
        ]);
        setCompletionTarget(null);
        setBuyerPaysShipping(null);
        setRestock(null);
        setRefundAccountDraft(null);
        setMessage('클레임 처리를 서버에 요청했습니다. 처리 상태를 다시 불러왔습니다.');
      } catch (error) {
        setMessage(getAdminMutationErrorMessage(error, '클레임', '완료'));
        await Promise.all([detailQuery.refetch(), refundPreviewQuery.refetch()]);
      } finally {
        setIsCompleting(false);
      }
    };
    setPendingConfirm({
      title: `${action}할까요?`,
      description: `${completionTarget.orderId} 주문의 ${action}할까요? 서버에서 처리됩니다.`,
      confirmLabel: '처리 요청',
      run: () => void executeCompletion(),
    });
  };

  if (claimsQuery.isPending) return <AdminLoading label="클레임 목록을 불러오고 있습니다." />;
  if (claimsQuery.isError)
    return (
      <AdminError
        title="클레임 목록을 불러오지 못했습니다"
        onRetry={() => void claimsQuery.refetch()}
      />
    );

  const totalElements = claimsQuery.data?.totalElements ?? 0;
  const totalPages = Math.max(1, claimsQuery.data?.totalPages ?? 1);
  const allowedStatuses: ClaimStatus[] =
    active?.status === 'requested'
      ? ['processing', 'rejected']
      : active?.status === 'processing'
        ? ['rejected']
        : [];
  const canComplete = active?.status === 'processing';

  return (
    <section aria-label="취소·반품·교환 관리">
      <AdminPageHeader
        title="취소·반품·교환"
        description={`전체 ${totalElements.toLocaleString('ko-KR')}건`}
      />
      <AdminNotice className="mb-16">
        상태 변경·환불·재고 복귀는 서버 정책에 따라 처리합니다. 완료 처리 전 주문과 부담 조건을
        확인해 주세요.
      </AdminNotice>
      {message ? (
        <p role="status" className="mb-12 text-body-s text-text-2">
          {message}
        </p>
      ) : null}
      <form
        className="mb-16 flex flex-wrap items-end gap-8 rounded-12 border border-line bg-bg p-12"
        onSubmit={(event) => {
          event.preventDefault();
          applyFilters();
        }}
      >
        <label className="grid gap-4 text-label-s" htmlFor="admin-claim-type">
          유형
          <AdminSelect
            id="admin-claim-type"
            value={typeFilter}
            onChange={(event) => {
              setTypeFilter(event.target.value as ClaimTypeFilter);
              setPage(1);
            }}
            wrapperClassName="w-120"
            className="h-48 rounded-8 border border-line-control bg-bg px-12 text-body-s"
          >
            <option value="">전체</option>
            <option value="cancel">취소</option>
            <option value="return">반품</option>
            <option value="exchange">교환</option>
          </AdminSelect>
        </label>
        <label className="grid gap-4 text-label-s" htmlFor="admin-claim-status">
          상태
          <AdminSelect
            id="admin-claim-status"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as ClaimStatusFilter);
              setPage(1);
            }}
            wrapperClassName="w-120"
            className="h-48 rounded-8 border border-line-control bg-bg px-12 text-body-s"
          >
            <option value="">전체</option>
            {Object.entries(SERVER_STATUS_LABEL).map(([status, label]) => (
              <option key={status} value={status}>
                {label}
              </option>
            ))}
          </AdminSelect>
        </label>
        <label className="grid gap-4 text-label-s" htmlFor="admin-claim-order-no">
          주문번호
          <input
            id="admin-claim-order-no"
            value={orderNoInput}
            onChange={(event) => setOrderNoInput(event.target.value)}
            className="h-48 w-200 rounded-8 border border-line-control bg-bg px-12 text-body-s"
          />
        </label>
        <label className="grid gap-4 text-label-s" htmlFor="admin-claim-member-id">
          회원 ID
          <input
            id="admin-claim-member-id"
            inputMode="numeric"
            value={memberIdInput}
            onChange={(event) => setMemberIdInput(event.target.value)}
            className="h-48 w-140 rounded-8 border border-line-control bg-bg px-12 text-body-s"
          />
        </label>
        <Button type="submit" variant="secondary">
          검색
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setTypeFilter('');
            setStatusFilter('');
            setOrderNoInput('');
            setOrderNoFilter('');
            setMemberIdInput('');
            setMemberIdFilter('');
            setSelectedId('');
            setPage(1);
          }}
        >
          초기화
        </Button>
      </form>
      <div className="grid items-start gap-16 xl:grid-cols-[minmax(320px,0.85fr)_minmax(480px,1.4fr)]">
        <div>
          <div className="rounded-12 border border-line bg-bg">
            {claims.length === 0 ? (
              <AdminEmpty title="조건에 맞는 신청이 없습니다" />
            ) : (
              <ul className="divide-y divide-line">
                {claims.map((claim) => (
                  <li key={claim.id}>
                    <button
                      type="button"
                      aria-pressed={activeSummary?.id === claim.id}
                      onClick={() => {
                        setSelectedId(claim.id);
                        setMessage('');
                        setBuyerPaysShipping(null);
                        setRestock(null);
                        setRefundAccountDraft(null);
                        setCancelRefundAccountDraft(null);
                      }}
                      className="w-full p-16 text-left focus-ring hover:bg-surface"
                    >
                      <span className="flex items-center justify-between gap-8">
                        <span className="font-medium">{CLAIM_TYPE_LABEL[claim.type]} 신청</span>
                        <span className="text-caption text-text-3">
                          {CLAIM_STATUS_LABEL[claim.status] ?? claim.status}
                        </span>
                      </span>
                      <span className="mt-4 block text-caption text-text-3">
                        주문 ID {claim.orderId} · {formatAdminDateTime(claim.requestedAt)}
                      </span>
                      <span className="mt-4 block truncate text-body-s text-text-2">
                        {claim.reason}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {totalPages > 1 ? (
            <Pagination
              currentPage={page}
              totalPages={totalPages}
              onPageChange={(nextPage) => {
                setSelectedId('');
                setPage(nextPage);
              }}
              className="mt-16 flex justify-center"
            />
          ) : null}
        </div>
        {!activeId ? (
          <AdminEmpty title="신청을 선택해 주세요" />
        ) : detailQuery.isPending ? (
          <AdminLoading label="신청 상세를 불러오고 있습니다." />
        ) : detailQuery.isError ? (
          <AdminError
            title="신청 상세를 불러오지 못했습니다"
            onRetry={() => void detailQuery.refetch()}
          />
        ) : active ? (
          <div className="grid gap-16">
            <section className="rounded-12 border border-line bg-bg p-20" aria-label="신청 상세">
              <div className="flex flex-wrap items-start justify-between gap-12">
                <div>
                  <h2 className="text-h3">
                    {CLAIM_TYPE_LABEL[active.type]} 신청 · 주문 ID {active.orderId}
                  </h2>
                  <p className="mt-4 text-caption text-text-3">
                    {CLAIM_STATUS_LABEL[active.status]} · {formatAdminDateTime(active.requestedAt)}
                  </p>
                </div>
                {active.statusHistory ? (
                  <span className="text-caption text-text-3">
                    상태 이력 {active.statusHistory.length}건
                  </span>
                ) : null}
              </div>
              <dl className="mt-16 grid gap-8 text-body-s sm:grid-cols-[120px_1fr]">
                <dt>신청 사유</dt>
                <dd>{active.reason}</dd>
                {active.description ? (
                  <>
                    <dt>상세 설명</dt>
                    <dd className="whitespace-pre-wrap">{active.description}</dd>
                  </>
                ) : null}
                {active.returnMethod ? (
                  <>
                    <dt>회수 방법</dt>
                    <dd>{active.returnMethod === 'pickup' ? '방문 회수' : '직접 발송'}</dd>
                  </>
                ) : null}
                {active.returnAddress ? (
                  <>
                    <dt>회수 주소</dt>
                    <dd>
                      {[
                        active.returnAddress.recipientName,
                        active.returnAddress.phone,
                        active.returnAddress.postalCode,
                        active.returnAddress.address1,
                        active.returnAddress.address2,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </dd>
                  </>
                ) : null}
              </dl>
              {active.items?.length ? (
                <ul className="mt-16 divide-y divide-line rounded-8 border border-line">
                  {active.items.map((item, index) => (
                    <li key={`${item.productId}-${index}`} className="p-12 text-body-s">
                      {item.productName ?? `상품 ID ${item.productId}`}
                      {item.optionName ? ` · ${item.optionName}` : ''} · {item.quantity}개
                    </li>
                  ))}
                </ul>
              ) : null}
              {active.statusHistory?.length ? (
                <ol className="mt-16 grid gap-8 border-t border-line pt-12 text-caption text-text-2">
                  {active.statusHistory.map((history, index) => (
                    <li key={`${history.occurredAt}-${index}`}>
                      {CLAIM_STATUS_LABEL[history.status] ?? history.status} ·{' '}
                      {formatAdminDateTime(history.occurredAt)} · {history.note || '설명 없음'}
                    </li>
                  ))}
                </ol>
              ) : null}
            </section>

            <section className="rounded-12 border border-line bg-bg p-20" aria-label="신청 처리">
              <h3 className="text-h3">처리 내용</h3>
              {cancelBlockedReason ? (
                <AdminNotice tone="warning" className="mt-12">
                  {cancelBlockedReason}
                </AdminNotice>
              ) : null}
              {isCancelClaim ? (
                <Button
                  type="button"
                  size="s"
                  variant="secondary"
                  className="mt-8"
                  disabled={cancelTargetOrderQuery.isFetching || detailQuery.isFetching}
                  onClick={() =>
                    void refreshCancelState(
                      Boolean(
                        activeCancelScopeKey &&
                        cancelMarkerRemovalObservedScopes.has(activeCancelScopeKey),
                      ),
                    )
                  }
                >
                  주문·신청 상태 새로고침
                </Button>
              ) : null}
              {allowedStatuses.length ? (
                <label className="mt-12 grid gap-4 text-label-s" htmlFor="admin-claim-next-status">
                  상태 변경
                  <select
                    id="admin-claim-next-status"
                    value={statusDraft}
                    onChange={(event) => {
                      if (event.target.value && active) {
                        setStatusDraftState({
                          claimId: active.id,
                          status: event.target.value as ClaimStatus,
                        });
                      } else {
                        setStatusDraftState(null);
                      }
                    }}
                    className="h-40 rounded-8 border border-line-control px-10"
                  >
                    <option value="">상태 변경 안 함</option>
                    {allowedStatuses.map((status) => (
                      <option key={status} value={status}>
                        {CLAIM_STATUS_LABEL[status]}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <AdminNotice className="mt-12">현재 상태는 더 변경할 수 없습니다.</AdminNotice>
              )}
              {active.type !== 'cancel' ? (
                <div className="mt-12 grid gap-12 sm:grid-cols-2">
                  <label className="grid gap-4 text-label-s" htmlFor="admin-claim-return-courier">
                    회수 택배사
                    <input
                      id="admin-claim-return-courier"
                      maxLength={50}
                      value={activeTracking.returnCourier}
                      onChange={(event) => {
                        setTrackingClaimId(active.id);
                        setTrackingDraft({ ...activeTracking, returnCourier: event.target.value });
                      }}
                      className="h-40 rounded-8 border border-line-control px-10"
                    />
                  </label>
                  <label className="grid gap-4 text-label-s" htmlFor="admin-claim-return-tracking">
                    회수 송장번호
                    <input
                      id="admin-claim-return-tracking"
                      maxLength={50}
                      value={activeTracking.returnTrackingNumber}
                      onChange={(event) => {
                        setTrackingClaimId(active.id);
                        setTrackingDraft({
                          ...activeTracking,
                          returnTrackingNumber: event.target.value,
                        });
                      }}
                      className="h-40 rounded-8 border border-line-control px-10"
                    />
                  </label>
                  {active.type === 'exchange' ? (
                    <>
                      <label
                        className="grid gap-4 text-label-s"
                        htmlFor="admin-claim-exchange-courier"
                      >
                        교환 발송 택배사
                        <input
                          id="admin-claim-exchange-courier"
                          maxLength={50}
                          value={activeTracking.exchangeCourier}
                          onChange={(event) => {
                            setTrackingClaimId(active.id);
                            setTrackingDraft({
                              ...activeTracking,
                              exchangeCourier: event.target.value,
                            });
                          }}
                          className="h-40 rounded-8 border border-line-control px-10"
                        />
                      </label>
                      <label
                        className="grid gap-4 text-label-s"
                        htmlFor="admin-claim-exchange-tracking"
                      >
                        교환 발송 송장번호
                        <input
                          id="admin-claim-exchange-tracking"
                          maxLength={50}
                          value={activeTracking.exchangeTrackingNumber}
                          onChange={(event) => {
                            setTrackingClaimId(active.id);
                            setTrackingDraft({
                              ...activeTracking,
                              exchangeTrackingNumber: event.target.value,
                            });
                          }}
                          className="h-40 rounded-8 border border-line-control px-10"
                        />
                      </label>
                    </>
                  ) : null}
                </div>
              ) : null}
              <label className="mt-12 grid gap-4 text-label-s" htmlFor="admin-claim-memo">
                내부 메모 (고객에게 보이지 않음)
                <textarea
                  id="admin-claim-memo"
                  maxLength={2000}
                  value={memoValue}
                  onChange={(event) => {
                    setMemoClaimId(active.id);
                    setMemoDraft(event.target.value);
                  }}
                  className="min-h-80 rounded-8 border border-line-control p-10"
                />
              </label>
              <div className="mt-12 flex justify-end">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isUpdating}
                  onClick={() => void updateClaim()}
                >
                  {isUpdating ? '저장 중…' : '처리 내용 저장'}
                </Button>
              </div>
              {canComplete ? (
                <div className="mt-20 border-t border-line pt-16">
                  <h4 className="text-label-m">완료 처리</h4>
                  {isCancelClaim ? null : (
                    <div className="mt-12 grid gap-12 sm:grid-cols-2">
                      <fieldset>
                        <legend className="text-label-s">반품·교환 배송비 부담 주체</legend>
                        <label className="mt-6 flex items-center gap-8 text-body-s">
                          <input
                            type="radio"
                            name="claim-shipping-payer"
                            checked={buyerPaysShipping === true}
                            onChange={() => setBuyerPaysShipping(true)}
                          />
                          고객 부담
                        </label>
                        <label className="mt-6 flex items-center gap-8 text-body-s">
                          <input
                            type="radio"
                            name="claim-shipping-payer"
                            checked={buyerPaysShipping === false}
                            onChange={() => setBuyerPaysShipping(false)}
                          />
                          판매자 부담
                        </label>
                      </fieldset>
                      <fieldset>
                        <legend className="text-label-s">회수 상품 재고 복귀</legend>
                        <label className="mt-6 flex items-center gap-8 text-body-s">
                          <input
                            type="radio"
                            name="claim-restock"
                            checked={restock === true}
                            onChange={() => setRestock(true)}
                          />
                          재고로 복귀
                        </label>
                        <label className="mt-6 flex items-center gap-8 text-body-s">
                          <input
                            type="radio"
                            name="claim-restock"
                            checked={restock === false}
                            onChange={() => setRestock(false)}
                          />
                          재고로 복귀하지 않음
                        </label>
                      </fieldset>
                    </div>
                  )}
                  {active.type === 'return' ? (
                    <div className="mt-12 rounded-8 bg-surface p-12">
                      <fieldset>
                        <legend className="text-label-s">환불 계산 기준</legend>
                        <label className="mt-6 flex items-center gap-8 text-body-s">
                          <input
                            type="radio"
                            name="claim-refund-payer"
                            checked={buyerPaysShipping === true}
                            onChange={() => setBuyerPaysShipping(true)}
                          />
                          고객 배송비 부담
                        </label>
                        <label className="mt-6 flex items-center gap-8 text-body-s">
                          <input
                            type="radio"
                            name="claim-refund-payer"
                            checked={buyerPaysShipping === false}
                            onChange={() => setBuyerPaysShipping(false)}
                          />
                          판매자 배송비 부담
                        </label>
                      </fieldset>
                      {buyerPaysShipping === null ? (
                        <p className="mt-8 text-caption text-text-3">
                          배송비 부담 주체를 선택하면 환불액을 조회합니다.
                        </p>
                      ) : refundPreviewQuery.isPending ? (
                        <p role="status" className="mt-8 text-caption text-text-3">
                          환불 금액을 계산하고 있습니다.
                        </p>
                      ) : refundPreviewQuery.isError ? (
                        <div className="mt-8 flex items-center gap-8">
                          <p role="alert" className="text-caption text-danger">
                            환불 미리보기를 불러오지 못했습니다.
                          </p>
                          <Button
                            type="button"
                            size="s"
                            variant="secondary"
                            onClick={() => void refundPreviewQuery.refetch()}
                          >
                            다시 불러오기
                          </Button>
                        </div>
                      ) : refundPreviewQuery.data ? (
                        <dl className="mt-12 grid gap-6 text-body-s sm:grid-cols-2">
                          <dt>결제 환불 예정</dt>
                          <dd>{formatAdminCurrency(refundPreviewQuery.data.refundAmount)}</dd>
                          <dt>적립금 환불 예정</dt>
                          <dd>{formatAdminCurrency(refundPreviewQuery.data.refundPoints)}</dd>
                          <dt>차감될 반품 배송비</dt>
                          <dd>{formatAdminCurrency(refundPreviewQuery.data.returnShippingFee)}</dd>
                          <dt>쿠폰 복원</dt>
                          <dd>{refundPreviewQuery.data.couponRestored ? '예' : '아니오'}</dd>
                        </dl>
                      ) : null}
                      {refundAccountRequired ? (
                        <div className="mt-16 grid gap-8 border-t border-line pt-12">
                          <p className="text-label-s">
                            환불 계좌가 저장되어 있지 않습니다. 환불받을 계좌를 입력해 주세요.
                          </p>
                          {refundBanksQuery.isPending ? (
                            <p role="status" className="text-caption text-text-3">
                              은행 목록을 불러오고 있습니다.
                            </p>
                          ) : refundBanksQuery.isError ? (
                            <div className="flex items-center gap-8">
                              <p role="alert" className="text-caption text-danger">
                                은행 목록을 불러오지 못했습니다.
                              </p>
                              <Button
                                type="button"
                                size="s"
                                variant="secondary"
                                onClick={() => void refundBanksQuery.refetch()}
                              >
                                다시 불러오기
                              </Button>
                            </div>
                          ) : (
                            <div className="grid gap-8 sm:grid-cols-3">
                              <label
                                className="grid gap-4 text-label-s"
                                htmlFor="admin-claim-refund-bank"
                              >
                                은행
                                <select
                                  id="admin-claim-refund-bank"
                                  value={activeRefundAccount.bankCode}
                                  onChange={(event) =>
                                    updateRefundAccount(active.id, { bankCode: event.target.value })
                                  }
                                  className="h-40 rounded-8 border border-line-control px-8"
                                >
                                  <option value="">은행 선택</option>
                                  {(refundBanksQuery.data ?? []).map((bank) => (
                                    <option key={bank.code} value={bank.code}>
                                      {bank.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label
                                className="grid gap-4 text-label-s"
                                htmlFor="admin-claim-refund-account"
                              >
                                계좌번호
                                <input
                                  id="admin-claim-refund-account"
                                  value={activeRefundAccount.accountNumber}
                                  onChange={(event) =>
                                    updateRefundAccount(active.id, {
                                      accountNumber: event.target.value,
                                    })
                                  }
                                  className="h-40 rounded-8 border border-line-control px-8"
                                  autoComplete="off"
                                />
                              </label>
                              <label
                                className="grid gap-4 text-label-s"
                                htmlFor="admin-claim-refund-holder"
                              >
                                예금주
                                <input
                                  id="admin-claim-refund-holder"
                                  value={activeRefundAccount.holderName}
                                  onChange={(event) =>
                                    updateRefundAccount(active.id, {
                                      holderName: event.target.value,
                                    })
                                  }
                                  className="h-40 rounded-8 border border-line-control px-8"
                                  autoComplete="off"
                                />
                              </label>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {isCancelClaim ? (
                    <div className="mt-12 rounded-8 bg-surface p-12">
                      {cancelTargetOrderQuery.isPending ? (
                        <p role="status" className="text-caption text-text-3">
                          주문 상태와 환불 계좌 필요 여부를 확인하고 있습니다.
                        </p>
                      ) : cancelTargetOrderQuery.isError ? (
                        <div className="flex items-center gap-8">
                          <p role="alert" className="text-caption text-danger">
                            주문 정보를 확인하지 못했습니다. 취소를 요청할 수 없습니다.
                          </p>
                          <Button
                            type="button"
                            size="s"
                            variant="secondary"
                            onClick={() => void cancelTargetOrderQuery.refetch()}
                          >
                            다시 불러오기
                          </Button>
                        </div>
                      ) : isCancelOrderAlreadyTerminal ? (
                        <p className="text-caption text-text-3">
                          주문은 이미 취소 또는 만료 상태입니다. 취소 신청을 완료 처리합니다.
                        </p>
                      ) : cancelTargetOrderQuery.data?.cancellable !== true ||
                        !isCancelableOrderStatus(cancelTargetOrderQuery.data?.status) ? (
                        <p role="alert" className="text-caption text-danger">
                          이 주문은 서버에서 취소할 수 없는 상태입니다. PENDING 주문은 취소할 수
                          없습니다.
                        </p>
                      ) : cancelRefundAccountRequired === null ||
                        cancelRefundAccountRequired === undefined ? (
                        <div className="flex items-center gap-8">
                          <p role="alert" className="text-caption text-danger">
                            환불 계좌 필요 여부를 확인할 수 없어 취소를 요청할 수 없습니다.
                          </p>
                          <Button
                            type="button"
                            size="s"
                            variant="secondary"
                            onClick={() => void cancelTargetOrderQuery.refetch()}
                          >
                            다시 불러오기
                          </Button>
                        </div>
                      ) : cancelRefundAccountRequired ? (
                        <div className="grid gap-8">
                          <p className="text-label-s">환불 계좌 정보</p>
                          {refundBanksQuery.isPending ? (
                            <p role="status" className="text-caption text-text-3">
                              은행 목록을 불러오고 있습니다.
                            </p>
                          ) : refundBanksQuery.isError || refundBanksQuery.data?.length === 0 ? (
                            <div className="flex items-center gap-8">
                              <p role="alert" className="text-caption text-danger">
                                은행 목록을 불러오지 못했거나 비어 있습니다. 다시 불러온 뒤 취소해
                                주세요.
                              </p>
                              <Button
                                type="button"
                                size="s"
                                variant="secondary"
                                onClick={() => void refundBanksQuery.refetch()}
                              >
                                다시 불러오기
                              </Button>
                            </div>
                          ) : (
                            <div className="grid gap-8 sm:grid-cols-3">
                              <label
                                className="grid gap-4 text-label-s"
                                htmlFor="cancel-refund-bank"
                              >
                                은행
                                <select
                                  id="cancel-refund-bank"
                                  autoComplete="off"
                                  value={activeCancelRefundAccount.bankCode}
                                  onChange={(event) =>
                                    updateCancelRefundAccount(active.id, {
                                      bankCode: event.target.value,
                                    })
                                  }
                                  className="h-40 rounded-8 border border-line-control px-8"
                                >
                                  <option value="">은행 선택</option>
                                  {refundBanksQuery.data?.map((bank) => (
                                    <option key={bank.code} value={bank.code}>
                                      {bank.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label
                                className="grid gap-4 text-label-s"
                                htmlFor="cancel-refund-account-number"
                              >
                                계좌번호
                                <input
                                  id="cancel-refund-account-number"
                                  autoComplete="off"
                                  value={activeCancelRefundAccount.accountNumber}
                                  onChange={(event) =>
                                    updateCancelRefundAccount(active.id, {
                                      accountNumber: event.target.value,
                                    })
                                  }
                                  className="h-40 rounded-8 border border-line-control px-8"
                                />
                              </label>
                              <label
                                className="grid gap-4 text-label-s"
                                htmlFor="cancel-refund-holder-name"
                              >
                                예금주
                                <input
                                  id="cancel-refund-holder-name"
                                  autoComplete="off"
                                  value={activeCancelRefundAccount.holderName}
                                  onChange={(event) =>
                                    updateCancelRefundAccount(active.id, {
                                      holderName: event.target.value,
                                    })
                                  }
                                  className="h-40 rounded-8 border border-line-control px-8"
                                />
                              </label>
                              {!cancelRefundAccountValid ? (
                                <p role="alert" className="text-caption text-danger sm:col-span-3">
                                  은행을 선택하고 계좌번호(숫자 6~20자리), 예금주(1~50자)를 입력해
                                  주세요.
                                </p>
                              ) : null}
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="mt-12 flex justify-end">
                    <Button
                      type="button"
                      disabled={
                        isCompleting ||
                        (active.type === 'return' && refundPreviewQuery.isPending) ||
                        (isCancelClaim && !canSubmitCancel)
                      }
                      onClick={() => setCompletionTarget(active)}
                    >
                      {active.type === 'return'
                        ? '반품 완료 및 환불 처리'
                        : active.type === 'cancel'
                          ? isCancelOrderAlreadyTerminal
                            ? '취소 신청 완료'
                            : '주문 취소 처리'
                          : '신청 완료'}
                    </Button>
                  </div>
                </div>
              ) : null}
            </section>
          </div>
        ) : null}
      </div>
      <AdminConfirmDialog
        isOpen={pendingConfirm !== null}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description}
        confirmLabel={pendingConfirm?.confirmLabel ?? '확인'}
        isPending={isUpdating || isCompleting}
        onCancel={() => {
          setPendingConfirm(null);
          setCancelRefundAccountDraft(null);
        }}
        onConfirm={() => {
          const run = pendingConfirm?.run;
          setPendingConfirm(null);
          setCancelRefundAccountDraft(null);
          run?.();
        }}
      />
      <Modal
        isOpen={completionTarget !== null}
        onClose={() => {
          if (!isCompleting) {
            setCompletionTarget(null);
            setCancelRefundAccountDraft(null);
          }
        }}
        tone="danger"
        title={
          completionTarget?.type === 'return'
            ? '환불을 시작할까요?'
            : completionTarget?.type === 'cancel'
              ? isCancelOrderAlreadyTerminal
                ? '취소 신청을 완료할까요?'
                : '주문을 취소할까요?'
              : '신청을 완료할까요?'
        }
        description={
          completionTarget?.type === 'cancel'
            ? isCancelOrderAlreadyTerminal
              ? `주문 ID ${completionTarget.orderId}은 이미 취소 또는 만료 상태입니다. 취소 신청만 완료 처리합니다.`
              : `주문 ID ${completionTarget.orderId} 주문의 취소를 서버에 요청합니다. 주문 ID를 확인해 주세요.`
            : completionTarget
              ? `${CLAIM_TYPE_LABEL[completionTarget.type]} 신청을 서버에서 완료 처리합니다. 주문 ID ${completionTarget.orderId}을 확인해 주세요.`
              : undefined
        }
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={isCompleting}
              onClick={() => {
                setCompletionTarget(null);
                setCancelRefundAccountDraft(null);
              }}
            >
              돌아가기
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={isCompleting}
              onClick={() => void completeClaim()}
            >
              {isCompleting ? '요청 중…' : '완료 처리'}
            </Button>
          </>
        }
      />
    </section>
  );
}
