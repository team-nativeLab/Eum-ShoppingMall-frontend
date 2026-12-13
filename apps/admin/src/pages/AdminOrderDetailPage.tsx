import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ApiError } from '@eum/api/errors';
import type { RefundAccountInput } from '@eum/api/shop-api';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import {
  ADMIN_ORDER_ITEM_STATUS_LABEL,
  ADMIN_PAYMENT_METHOD_LABEL,
  ADMIN_PAYMENT_STATUS_LABEL,
  AdminConfirmDialog,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPanel,
  formatAdminCurrency,
  formatAdminDateTime,
  getAdminLabel,
} from '@/components/AdminUI';
import { getNextOrderStatusStep, isCancelableOrderStatus } from '@/lib/order-status-transition';
import { getShopApi } from '@/lib/shop-api';

const REAL_STATUS_LABEL: Record<string, string> = {
  PENDING: '결제 전',
  PAYMENT_PROCESSING: '결제 확인 중',
  WAITING_DEPOSIT: '입금 대기',
  PAID: '결제 완료',
  PREPARING: '상품 준비중',
  CANCEL_REQUESTED: '취소 처리 중',
  SHIPPED: '배송중',
  DELIVERED: '배송완료',
  CANCELED: '취소',
  EXPIRED: '결제 기한 만료',
};

const ORDER_INVOICE_MAX_LENGTH = 50;
const CANCEL_PENDING_STORAGE_PREFIX = 'admin-order-cancel-pending:';

interface CancelPendingMarkerRead {
  available: boolean;
  pending: boolean;
}

interface OrderCancelLockManager {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

function getOrderCancelLockManager(): OrderCancelLockManager | null {
  if (typeof navigator === 'undefined') return null;
  return (navigator as Navigator & { locks?: OrderCancelLockManager }).locks ?? null;
}

function readCancelPendingMarker(orderId: string | undefined): CancelPendingMarkerRead {
  if (!orderId || typeof window === 'undefined') return { available: false, pending: false };
  try {
    return {
      available: true,
      pending: window.localStorage.getItem(`${CANCEL_PENDING_STORAGE_PREFIX}${orderId}`) !== null,
    };
  } catch {
    return { available: false, pending: false };
  }
}

function writeCancelPendingMarker(orderId: string): boolean {
  try {
    window.localStorage.setItem(`${CANCEL_PENDING_STORAGE_PREFIX}${orderId}`, 'pending');
    return true;
  } catch {
    return false;
  }
}

function clearCancelPendingMarker(orderId: string | undefined, expectedValue: 'pending'): boolean {
  if (!orderId || typeof window === 'undefined') return false;
  try {
    const key = `${CANCEL_PENDING_STORAGE_PREFIX}${orderId}`;
    if (window.localStorage.getItem(key) !== expectedValue) return false;
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function isCancellationResolutionConfirmed(order: {
  cancellable?: boolean | null;
  status?: string | null;
}): boolean {
  if (order.status === 'CANCEL_REQUESTED') return false;
  if (order.cancellable === false) return true;
  return (
    order.status !== null && order.status !== undefined && !isCancelableOrderStatus(order.status)
  );
}

/** 배송중 단계의 택배사·송장번호 입력 오류 문구입니다. 입력이 정상이면 null을 돌려줍니다. */
function getInvoiceInputError(courier: string, trackingNumber: string): string | null {
  if (!courier || !trackingNumber) return '배송중으로 바꾸려면 택배사와 송장번호를 입력해 주세요.';
  if (
    courier.length > ORDER_INVOICE_MAX_LENGTH ||
    trackingNumber.length > ORDER_INVOICE_MAX_LENGTH
  ) {
    return '택배사와 송장번호는 50자 이하로 입력해 주세요.';
  }
  return null;
}

/** 송장 입력 초안. orderId가 현재 주문과 다르면 이 초안은 무시합니다. */
type InvoiceDraft = { orderId: string | undefined; courier: string; trackingNumber: string };

/** 상태 변경 실패를 고정 문구로 바꿉니다. 서버 message 원문은 화면에 쓰지 않습니다. */
function getOrderStatusErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.serverCode === 'ORDER_CANCEL_CLAIM_PENDING') {
      return '취소 처리 중인 주문이라 상태를 바꿀 수 없습니다';
    }
    if (error.serverCode === 'INVOICE_REQUIRED') {
      return '배송중으로 바꾸려면 택배사와 송장번호를 입력해 주세요.';
    }
    if (error.serverCode === 'INVALID_ORDER_STATUS' || error.status === 409) {
      return '현재 주문 상태에서는 이 변경을 할 수 없습니다. 주문 정보를 새로고침한 뒤 다시 확인해 주세요.';
    }
  }
  return '주문 상태를 바꾸지 못했습니다. 다시 시도해 주세요.';
}

/**
 * 취소 API 실패를 고정 문구로 바꿉니다. 서버 message 원문은 화면에 쓰지 않습니다.
 * 분기는 serverCode 우선, 없으면 HTTP 상태로 합니다.
 */
function getOrderCancelErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.serverCode === 'CANCEL_NOT_ALLOWED_AFTER_SHIPPING') {
      return '배송이 시작된 주문은 이 화면에서 취소할 수 없습니다.';
    }
    if (error.serverCode === 'CANCEL_NOT_ALLOWED' || error.status === 409) {
      return '현재 주문 상태에서는 취소할 수 없습니다.';
    }
    if (error.serverCode === 'REFUND_ACCOUNT_REQUIRED') {
      return '환불 계좌 정보를 확인해 주세요. 계좌를 입력한 뒤 취소를 다시 요청할 수 있습니다.';
    }
    if (error.serverCode === 'CANCEL_FAILED' || error.status === 502) {
      return '주문 취소 처리에 실패했습니다. 주문 상태를 확인한 뒤 다시 시도해 주세요.';
    }
    if (error.serverCode === 'ORDER_NOT_FOUND' || error.status === 404) {
      return '주문을 찾을 수 없습니다. 목록을 새로고침해 주세요.';
    }
  }
  return '주문 취소에 실패했습니다. 다시 시도해 주세요.';
}

function isDefinitiveCancelRejection(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 400) {
    return error.serverCode === 'INVALID_INPUT' || error.serverCode === 'REFUND_ACCOUNT_REQUIRED';
  }
  if (error.status === 404) return error.serverCode === 'ORDER_NOT_FOUND';
  if (error.status === 409) {
    return (
      error.serverCode === 'CANCEL_NOT_ALLOWED' ||
      error.serverCode === 'CANCEL_NOT_ALLOWED_AFTER_SHIPPING'
    );
  }
  return error.status === 502 && error.serverCode === 'CANCEL_FAILED';
}

function RealAdminOrderDetailPage() {
  const { orderId } = useParams();
  const client = useQueryClient();
  const activeOrderIdRef = useRef(orderId);
  const [initialCancelPendingMarker] = useState(() => readCancelPendingMarker(orderId));
  const [message, setMessage] = useState('');
  const [error, setError] = useState(
    initialCancelPendingMarker.pending
      ? '취소 요청 결과가 아직 확인되지 않았습니다. 주문 상태를 새로고침해 주세요.'
      : !initialCancelPendingMarker.available
        ? '브라우저에서 취소 요청 상태를 안전하게 확인할 수 없어 주문 취소를 잠갔습니다.'
        : '',
  );
  const [memo, setMemo] = useState('');
  const [memoOrderId, setMemoOrderId] = useState<string | null>(null);
  const [isSavingMemo, setIsSavingMemo] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelReasonError, setCancelReasonError] = useState('');
  const [refundAccountDraft, setRefundAccountDraft] = useState<{
    orderId: string;
    account: RefundAccountInput;
  } | null>(null);
  const [refundAccountError, setRefundAccountError] = useState('');
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false);
  const [isCanceling, setIsCanceling] = useState(false);
  const [cancelRevalidationRequired, setCancelRevalidationRequired] = useState(
    initialCancelPendingMarker.pending || !initialCancelPendingMarker.available,
  );
  const [cancelRefreshFailed, setCancelRefreshFailed] = useState(
    initialCancelPendingMarker.pending || !initialCancelPendingMarker.available,
  );
  const [isRefreshingCancelState, setIsRefreshingCancelState] = useState(false);
  const [cancelStorageUnavailable, setCancelStorageUnavailable] = useState(
    !initialCancelPendingMarker.available,
  );
  const cancelRequiresServerTransitionRef = useRef(
    initialCancelPendingMarker.pending || !initialCancelPendingMarker.available,
  );
  const cancelMarkerRemovalObservedRef = useRef(false);
  // 연타로 같은 취소가 두 번 나가지 않도록 state 갱신 전에 재진입을 막습니다.
  const cancelGuardRef = useRef(false);
  // 송장 초안은 주문 id를 함께 담아, 다른 주문으로 이동하면 이전 주문의 입력이 보이지 않게 합니다.
  const [invoiceDraftState, setInvoiceDraftState] = useState<InvoiceDraft>({
    orderId: undefined,
    courier: '',
    trackingNumber: '',
  });
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  // 상태 전진은 확인 모달을 거쳐야 실행됩니다.
  const [isAdvanceConfirmOpen, setIsAdvanceConfirmOpen] = useState(false);
  const statusGuardRef = useRef(false);
  useLayoutEffect(() => {
    if (activeOrderIdRef.current === orderId) return;
    activeOrderIdRef.current = orderId;
    const marker = readCancelPendingMarker(orderId);
    const requiresRevalidation = marker.pending || !marker.available;
    cancelRequiresServerTransitionRef.current = requiresRevalidation;
    cancelMarkerRemovalObservedRef.current = false;
    cancelGuardRef.current = false;
    setCancelRevalidationRequired(requiresRevalidation);
    setCancelRefreshFailed(requiresRevalidation);
    setCancelStorageUnavailable(!marker.available);
    setIsRefreshingCancelState(false);
    setIsCanceling(false);
    setIsCancelConfirmOpen(false);
    setRefundAccountDraft(null);
    setRefundAccountError('');
    setCancelReason('');
    setCancelReasonError('');
    setError(
      marker.pending
        ? '취소 요청 결과가 아직 확인되지 않았습니다. 주문 상태를 새로고침해 주세요.'
        : !marker.available
          ? '브라우저에서 취소 요청 상태를 안전하게 확인할 수 없어 주문 취소를 잠갔습니다.'
          : '',
    );
  }, [orderId]);
  const query = useQuery({
    queryKey: ['admin', 'orders', 'contract-detail', orderId],
    enabled: Boolean(orderId),
    queryFn: ({ signal }) => {
      if (!orderId) throw new Error('주문 번호가 없습니다.');
      return getShopApi().then((api) => api.adminOrders.getById(orderId, { signal }));
    },
  });
  const refetchOrderDetail = query.refetch;
  const refundBanksQuery = useQuery({
    queryKey: ['admin', 'refund-banks'],
    queryFn: async ({ signal }) => {
      const api = await getShopApi();
      if (!api.orders.listRefundBanks) throw new Error('환불 은행 목록 API가 없습니다.');
      return api.orders.listRefundBanks({ signal });
    },
    enabled: query.data?.refundAccountRequired === true,
    retry: false,
  });
  const refreshCancelOrderDetail = useCallback(
    async (markerRemovalObserved = false) => {
      if (markerRemovalObserved) cancelMarkerRemovalObservedRef.current = true;
      const hasObservedMarkerRemoval =
        markerRemovalObserved || cancelMarkerRemovalObservedRef.current;
      setIsRefreshingCancelState(true);
      const lockManager = getOrderCancelLockManager();
      if (!orderId || !lockManager) {
        setCancelRevalidationRequired(true);
        setCancelRefreshFailed(true);
        setError('탭 간 주문 상태 확인 잠금을 얻지 못했습니다. 취소 요청은 계속 잠겨 있습니다.');
        setIsRefreshingCancelState(false);
        return;
      }
      try {
        await lockManager.request(`admin-order-cancel:${orderId}`, async () => {
          const result = await refetchOrderDetail();
          if (activeOrderIdRef.current !== orderId) return;
          const currentMarker = readCancelPendingMarker(orderId);
          if (!result.isError && result.data) {
            client.setQueryData(['admin', 'orders', 'contract-detail', orderId], result.data);
          }
          if (result.isError || !result.data) {
            setCancelRevalidationRequired(true);
            setCancelRefreshFailed(true);
            setError(
              '주문 상태를 최신화하지 못했습니다. 최신 주문 정보를 확인할 때까지 취소 요청이 잠겨 있습니다.',
            );
          } else if (cancelStorageUnavailable || !currentMarker.available) {
            setCancelRevalidationRequired(true);
            setCancelRefreshFailed(true);
            setError(
              '브라우저에서 취소 요청 상태를 안전하게 확인할 수 없습니다. 이 주문의 취소는 잠겨 있습니다.',
            );
          } else if (currentMarker.pending && !isCancellationResolutionConfirmed(result.data)) {
            cancelMarkerRemovalObservedRef.current = false;
            cancelRequiresServerTransitionRef.current = true;
            setCancelRevalidationRequired(true);
            setCancelRefreshFailed(true);
            setError(
              '다른 화면에서 취소 요청을 처리 중입니다. 최신 주문 상태를 확인할 때까지 재요청을 잠급니다.',
            );
          } else if (
            !currentMarker.pending &&
            cancelRequiresServerTransitionRef.current &&
            !hasObservedMarkerRemoval &&
            !isCancellationResolutionConfirmed(result.data)
          ) {
            setCancelRevalidationRequired(true);
            setCancelRefreshFailed(true);
            setError(
              '취소 요청 결과가 아직 확인되지 않았습니다. 주문 상태가 바뀔 때까지 재요청을 잠급니다.',
            );
          } else {
            if (currentMarker.pending && !clearCancelPendingMarker(orderId, 'pending')) {
              setCancelRevalidationRequired(true);
              setCancelRefreshFailed(true);
              setCancelStorageUnavailable(true);
              setError(
                '취소 요청 상태를 저장소에서 해제하지 못했습니다. 이 주문의 취소는 잠겨 있습니다.',
              );
              return;
            }
            cancelRequiresServerTransitionRef.current = false;
            cancelMarkerRemovalObservedRef.current = false;
            setCancelRevalidationRequired(false);
            setCancelRefreshFailed(false);
            setCancelStorageUnavailable(false);
            setError('');
          }
        });
      } catch {
        if (activeOrderIdRef.current !== orderId) return;
        setCancelRevalidationRequired(true);
        setCancelRefreshFailed(true);
        setError('탭 간 주문 상태 확인 잠금을 얻지 못했습니다. 취소 요청은 계속 잠겨 있습니다.');
      }
      if (activeOrderIdRef.current === orderId) setIsRefreshingCancelState(false);
    },
    [cancelStorageUnavailable, client, orderId, refetchOrderDetail],
  );
  useEffect(() => {
    if (!orderId) return;
    const pendingMarkerKey = `${CANCEL_PENDING_STORAGE_PREFIX}${orderId}`;
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== pendingMarkerKey) {
        return;
      }
      if (event.newValue === 'pending') {
        cancelMarkerRemovalObservedRef.current = false;
        cancelRequiresServerTransitionRef.current = true;
        setCancelRevalidationRequired(true);
        setCancelRefreshFailed(true);
        setIsCancelConfirmOpen(false);
        setRefundAccountDraft(null);
        setRefundAccountError('');
        setError(
          '다른 화면에서 취소 요청을 시작했습니다. 최신 주문 상태를 확인하기 전까지 취소 요청이 잠깁니다.',
        );
        return;
      }
      if (event.newValue === null) void refreshCancelOrderDetail(true);
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [orderId, refreshCancelOrderDetail]);
  if (query.isPending) return <AdminLoading label="주문 상세 정보를 불러오고 있습니다." />;
  if (query.isError)
    return (
      <AdminError
        title={
          cancelRevalidationRequired || cancelRefreshFailed
            ? '주문 상태를 최신화하지 못했습니다'
            : '주문 정보를 불러오지 못했습니다'
        }
        description={
          cancelRefreshFailed && error
            ? error
            : cancelRevalidationRequired
              ? '최신 주문 정보를 확인할 때까지 취소 요청이 잠겨 있습니다. 다시 불러와 주세요.'
              : '주문 번호와 조회 권한을 확인해 주세요.'
        }
        onRetry={() =>
          void (cancelRevalidationRequired || cancelRefreshFailed
            ? refreshCancelOrderDetail()
            : query.refetch())
        }
      />
    );
  const order = query.data;
  const orderIdForMemo = order.id;
  const refundAccount =
    refundAccountDraft && refundAccountDraft.orderId === order.id
      ? refundAccountDraft.account
      : { bankCode: '', accountNumber: '', holderName: '' };
  const refundBanksUnavailable =
    order.refundAccountRequired === true &&
    (refundBanksQuery.isError ||
      (refundBanksQuery.isSuccess && refundBanksQuery.data.length === 0));
  const updateRefundAccount = (patch: Partial<RefundAccountInput>) => {
    if (!order.id) return;
    setRefundAccountDraft((current) => ({
      orderId: order.id ?? orderId ?? '',
      account: {
        ...(current && current.orderId === order.id
          ? current.account
          : { bankCode: '', accountNumber: '', holderName: '' }),
        ...patch,
      },
    }));
    setRefundAccountError('');
  };
  const clearRefundAccount = () => {
    setRefundAccountDraft(null);
    setRefundAccountError('');
  };
  const memoValue = memoOrderId === order.id ? memo : (order.adminMemo ?? '');
  const invalidate = async () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ['admin', 'orders', 'contract-list'] }),
      client.invalidateQueries({ queryKey: ['admin', 'orders', 'contract-detail', orderId] }),
    ]);
  const invoiceDraft: InvoiceDraft =
    invoiceDraftState.orderId === orderId
      ? invoiceDraftState
      : { orderId, courier: '', trackingNumber: '' };
  const updateInvoiceDraft = (patch: Partial<Pick<InvoiceDraft, 'courier' | 'trackingNumber'>>) =>
    setInvoiceDraftState((previous) => ({
      ...(previous.orderId === orderId ? previous : { orderId, courier: '', trackingNumber: '' }),
      ...patch,
    }));
  const nextStep = getNextOrderStatusStep(order.status);
  const advanceStatus = async () => {
    if (!nextStep || orderIdForMemo === undefined || statusGuardRef.current) return;
    // 요청 시점의 입력값을 잡아 두고, 성공 시에는 이 값과 같을 때만 비웁니다(요청 중 새로 입력한 값은 유지).
    const requestedCourier = invoiceDraft.courier;
    const requestedTrackingNumber = invoiceDraft.trackingNumber;
    const courier = requestedCourier.trim();
    const trackingNumber = requestedTrackingNumber.trim();
    if (nextStep.needsInvoice) {
      const invoiceError = getInvoiceInputError(courier, trackingNumber);
      if (invoiceError) {
        setError(invoiceError);
        return;
      }
    }
    statusGuardRef.current = true;
    setIsUpdatingStatus(true);
    setError('');
    setMessage('');
    try {
      const saved = await getShopApi().then((api) =>
        api.adminOrders.update(
          orderIdForMemo,
          nextStep.needsInvoice
            ? { status: nextStep.status, courier, trackingNumber }
            : { status: nextStep.status },
        ),
      );
      client.setQueryData(['admin', 'orders', 'contract-detail', orderId], saved);
      // 필드마다 요청 시점 값과 같을 때만 비웁니다. 요청 중에 고친 필드는 그대로 둡니다.
      setInvoiceDraftState((previous) =>
        previous.orderId === orderId
          ? {
              orderId,
              courier: previous.courier === requestedCourier ? '' : previous.courier,
              trackingNumber:
                previous.trackingNumber === requestedTrackingNumber ? '' : previous.trackingNumber,
            }
          : previous,
      );
      setMessage('주문 상태를 변경했습니다.');
    } catch (e) {
      setError(getOrderStatusErrorMessage(e));
    } finally {
      statusGuardRef.current = false;
      // 실패(409 포함)해도 서버 상세를 다시 받아 현재 상태와 버튼을 맞춥니다.
      try {
        await invalidate();
      } finally {
        setIsUpdatingStatus(false);
      }
    }
  };
  const openCancelConfirm = () => {
    const reason = cancelReason.trim();
    if (!reason || reason.length > 200) {
      setCancelReasonError('취소 사유를 1~200자로 입력해 주세요.');
      return;
    }
    if (!isCancelableOrderStatus(order.status)) {
      setError('현재 주문 상태에서는 취소할 수 없습니다. 주문 정보를 새로고침해 주세요.');
      return;
    }
    if (order.cancellable !== true) {
      setError(
        '서버에서 이 주문의 취소 가능 여부를 확인하지 못했습니다. 주문 정보를 새로고침해 주세요.',
      );
      return;
    }
    if (order.refundAccountRequired === null || order.refundAccountRequired === undefined) {
      setError('환불 계좌 필요 여부를 확인하지 못했습니다. 주문 정보를 새로고침해 주세요.');
      return;
    }
    setCancelReasonError('');
    setError('');
    setRefundAccountError('');
    setIsCancelConfirmOpen(true);
  };
  const cancelOrder = async () => {
    const reason = cancelReason.trim();
    if (orderIdForMemo === undefined || cancelGuardRef.current) return;
    if (order.cancellable !== true || !isCancelableOrderStatus(order.status)) {
      setError('현재 주문 상태에서는 취소할 수 없습니다. 주문 정보를 새로고침해 주세요.');
      return;
    }
    if (order.refundAccountRequired === null || order.refundAccountRequired === undefined) {
      setError('환불 계좌 필요 여부를 확인하지 못했습니다. 주문 정보를 새로고침해 주세요.');
      return;
    }
    if (order.refundAccountRequired) {
      const accountNumber = refundAccount.accountNumber.trim();
      const holderName = refundAccount.holderName.trim();
      if (
        refundBanksQuery.isError ||
        !refundBanksQuery.isSuccess ||
        !refundBanksQuery.data.length
      ) {
        setRefundAccountError(
          '은행 목록을 불러오지 못했거나 목록이 비어 있습니다. 다시 불러와 주세요.',
        );
        return;
      }
      if (
        !refundAccount.bankCode.trim() ||
        !refundBanksQuery.data.some((bank) => bank.code === refundAccount.bankCode.trim()) ||
        !/^[0-9](-?[0-9]){5,19}$/.test(accountNumber) ||
        !holderName ||
        holderName.length > 50
      ) {
        setRefundAccountError(
          '은행, 유효한 계좌번호, 예금주를 입력해 주세요. 예금주는 50자 이하로 입력해 주세요.',
        );
        return;
      }
    }
    const lockManager = getOrderCancelLockManager();
    if (!orderId || !lockManager) {
      setCancelStorageUnavailable(!readCancelPendingMarker(orderId).available);
      setCancelRevalidationRequired(true);
      setCancelRefreshFailed(true);
      setError(
        '이 브라우저에서 탭 간 취소 요청을 안전하게 직렬화할 수 없어 주문 취소를 잠갔습니다.',
      );
      setIsCancelConfirmOpen(false);
      clearRefundAccount();
      return;
    }
    cancelGuardRef.current = true;
    setIsCanceling(true);
    let cancelRequestAttempted = false;
    let requiresServerTransition = true;
    let finalizationFailed = false;
    let submissionBlocked: 'pending' | 'storage' | 'server-state' | null = null;
    let requestError: unknown;
    setError('');
    setMessage('');
    try {
      const input = {
        reason,
        ...(order.refundAccountRequired === true
          ? {
              refundAccount: {
                bankCode: refundAccount.bankCode.trim(),
                accountNumber: refundAccount.accountNumber.trim(),
                holderName: refundAccount.holderName.trim(),
              },
            }
          : {}),
      };
      await lockManager.request(`admin-order-cancel:${orderId}`, async () => {
        const latestResult = await query.refetch();
        if (
          latestResult.isError ||
          !latestResult.data ||
          latestResult.data.cancellable !== true ||
          !isCancelableOrderStatus(latestResult.data.status) ||
          latestResult.data.refundAccountRequired !== order.refundAccountRequired
        ) {
          submissionBlocked = 'server-state';
          return;
        }
        const existingPendingMarker = readCancelPendingMarker(orderId);
        if (!existingPendingMarker.available) {
          submissionBlocked = 'storage';
          return;
        }
        if (existingPendingMarker.pending) {
          submissionBlocked = 'pending';
          return;
        }
        if (!writeCancelPendingMarker(orderId)) {
          submissionBlocked = 'storage';
          return;
        }
        cancelMarkerRemovalObservedRef.current = false;
        cancelRequiresServerTransitionRef.current = true;
        setCancelRevalidationRequired(true);
        cancelRequestAttempted = true;
        try {
          await getShopApi().then((api) => api.adminOrders.cancel(orderIdForMemo, input));
        } catch (error) {
          requestError = error;
          requiresServerTransition = !isDefinitiveCancelRejection(error);
        }
        cancelRequiresServerTransitionRef.current = requiresServerTransition;
        const [, detailResult] = await Promise.all([
          client.invalidateQueries({ queryKey: ['admin', 'orders', 'contract-list'] }),
          query.refetch(),
        ]);
        const currentMarker = readCancelPendingMarker(orderId);
        if (!detailResult.isError && detailResult.data) {
          client.setQueryData(['admin', 'orders', 'contract-detail', orderId], detailResult.data);
        }
        if (
          currentMarker.available &&
          (detailResult.isError || !detailResult.data) &&
          !requiresServerTransition &&
          requestError !== undefined
        ) {
          finalizationFailed = true;
          if (currentMarker.pending && !clearCancelPendingMarker(orderId, 'pending')) {
            setCancelRevalidationRequired(true);
            setCancelRefreshFailed(true);
            setCancelStorageUnavailable(true);
            setError(
              '취소 요청은 거절되었지만 주문 상태와 저장소를 확인하지 못했습니다. 새로고침 전까지 취소 요청이 잠겨 있습니다.',
            );
          } else {
            cancelRequiresServerTransitionRef.current = false;
            setCancelRevalidationRequired(false);
            setCancelRefreshFailed(true);
            setError(
              `${getOrderCancelErrorMessage(requestError)} 주문 최신 정보를 불러오지 못했습니다. 취소 가능 여부를 다시 확인해 주세요.`,
            );
          }
        } else if (!currentMarker.available || detailResult.isError || !detailResult.data) {
          finalizationFailed = true;
          setCancelRevalidationRequired(true);
          setCancelRefreshFailed(true);
          setError(
            '주문 상태를 최신화하지 못했습니다. 최신 주문 정보를 확인할 때까지 취소 요청이 잠겨 있습니다.',
          );
        } else if (
          requiresServerTransition &&
          !isCancellationResolutionConfirmed(detailResult.data)
        ) {
          setCancelRevalidationRequired(true);
          setCancelRefreshFailed(false);
          setError(
            '취소 요청 결과가 아직 확인되지 않았습니다. 주문 상태가 바뀔 때까지 재요청을 잠급니다.',
          );
        } else if (!currentMarker.pending) {
          finalizationFailed = true;
          // Marker가 lock callback 밖에서 바뀌었으면 오래된 요청은 잠금을 해제하지 않습니다.
          setCancelRevalidationRequired(true);
          setCancelRefreshFailed(true);
          setError(
            '취소 요청 상태가 바뀌었습니다. 최신 주문 정보를 다시 확인할 때까지 취소 요청이 잠겨 있습니다.',
          );
        } else if (!clearCancelPendingMarker(orderId, 'pending')) {
          finalizationFailed = true;
          setCancelRevalidationRequired(true);
          setCancelRefreshFailed(true);
          setCancelStorageUnavailable(true);
          setError(
            '취소 요청 상태를 저장소에서 해제하지 못했습니다. 이 주문의 취소는 잠겨 있습니다.',
          );
        } else {
          cancelRequiresServerTransitionRef.current = false;
          setCancelRevalidationRequired(false);
          setCancelRefreshFailed(false);
          setCancelStorageUnavailable(false);
        }
      });
      if (submissionBlocked) {
        setCancelRevalidationRequired(submissionBlocked !== 'server-state');
        setCancelRefreshFailed(submissionBlocked !== 'server-state');
        setCancelStorageUnavailable(submissionBlocked === 'storage');
        setError(
          submissionBlocked === 'pending'
            ? '다른 화면에서 이 주문의 취소 요청을 처리 중입니다. 최신 상태를 확인하기 전까지 다시 요청할 수 없습니다.'
            : submissionBlocked === 'storage'
              ? '브라우저에서 취소 요청 상태를 안전하게 기억할 수 없어 주문 취소를 잠갔습니다.'
              : '주문 상태가 바뀌었거나 취소 가능 여부가 달라졌습니다. 최신 주문 정보를 확인해 주세요.',
        );
        return;
      }
      if (requestError !== undefined) throw requestError;
      if (!cancelRequiresServerTransitionRef.current) {
        setCancelReason('');
        setMessage('주문을 취소했습니다.');
      }
    } catch (e) {
      if (!cancelRequestAttempted) {
        setCancelRevalidationRequired(true);
        setCancelRefreshFailed(true);
        setError(
          '탭 간 취소 요청 잠금을 얻지 못했습니다. 잠금을 지원하는 브라우저에서 다시 시도해 주세요.',
        );
      } else {
        // 202(처리 확인 중)는 재전송하지 않고 안내만 합니다. 502 등 나머지도 재전송하지 않습니다.
        if (
          e instanceof ApiError &&
          (e.status === 202 || e.serverCode === 'CANCEL_PENDING_CONFIRMATION')
        ) {
          requiresServerTransition = true;
          setMessage('취소 요청을 처리하고 있습니다. 잠시 후 주문 상태를 다시 확인해 주세요.');
        } else {
          requiresServerTransition = !isDefinitiveCancelRejection(e);
          if (!finalizationFailed) {
            setError(
              requiresServerTransition
                ? '취소 요청 결과가 아직 확인되지 않았습니다. 주문 상태가 바뀔 때까지 재요청을 잠급니다.'
                : getOrderCancelErrorMessage(e),
            );
          }
        }
      }
    } finally {
      cancelGuardRef.current = false;
      setIsCancelConfirmOpen(false);
      clearRefundAccount();
      try {
        if (cancelRequestAttempted) setCancelReason('');
      } finally {
        setIsCanceling(false);
      }
    }
  };
  const saveMemo = async () => {
    if (orderIdForMemo === undefined || isSavingMemo) {
      setError('주문 ID가 응답에 없어 내부 메모를 저장할 수 없습니다.');
      return;
    }
    setIsSavingMemo(true);
    setError('');
    try {
      const saved = await getShopApi().then((api) =>
        api.adminOrders.update(orderIdForMemo, { adminMemo: memoValue }),
      );
      setMemoOrderId(orderIdForMemo);
      setMemo(saved.adminMemo ?? '');
      client.setQueryData(['admin', 'orders', 'contract-detail', orderId], saved);
      await invalidate();
      setMessage('내부 메모를 저장했습니다.');
    } catch (e) {
      setError(e instanceof Error ? e.message : '주문 처리를 저장하지 못했습니다.');
    } finally {
      setIsSavingMemo(false);
    }
  };
  return (
    <section aria-label="주문 상세">
      <AdminPageHeader
        title={order.orderNo ?? '주문 상세'}
        leading={
          <Link
            to="/orders"
            aria-label="주문 목록으로 돌아가기"
            className="rounded-8 border border-line-strong px-12 py-8"
          >
            주문 목록
          </Link>
        }
      />
      {order.status !== undefined || order.memberId !== undefined ? (
        <AdminNotice className="mb-16">
          {order.status !== undefined
            ? `상태: ${REAL_STATUS_LABEL[order.status] ?? '확인 필요'}`
            : null}
          {order.status !== undefined && order.memberId !== undefined ? ' · ' : null}
          {order.memberId !== undefined ? (
            <>
              회원 ID:{' '}
              <Link to={`/members/${order.memberId}`} className="underline">
                {order.memberId}
              </Link>
            </>
          ) : null}
        </AdminNotice>
      ) : null}
      <div className="grid gap-16 lg:grid-cols-2">
        <AdminPanel title="주문 정보">
          <dl className="grid grid-cols-[120px_1fr] gap-12 p-20 text-body-s">
            {order.orderName !== undefined ? (
              <>
                <dt>주문명</dt>
                <dd>{order.orderName}</dd>
              </>
            ) : null}
            {order.createdAt !== undefined ? (
              <>
                <dt>주문일</dt>
                <dd>{formatAdminDateTime(order.createdAt)}</dd>
              </>
            ) : null}
            {order.paidAt !== undefined ? (
              <>
                <dt>결제일</dt>
                <dd>{order.paidAt ? formatAdminDateTime(order.paidAt) : '미결제'}</dd>
              </>
            ) : null}
            {order.itemAmount !== undefined ? (
              <>
                <dt>상품 금액</dt>
                <dd>{formatAdminCurrency(order.itemAmount)}</dd>
              </>
            ) : null}
            {order.discountAmount !== undefined ? (
              <>
                <dt>할인</dt>
                <dd>{formatAdminCurrency(order.discountAmount)}</dd>
              </>
            ) : null}
            {order.shippingFee !== undefined ? (
              <>
                <dt>배송비</dt>
                <dd>{formatAdminCurrency(order.shippingFee)}</dd>
              </>
            ) : null}
            {order.totalAmount !== undefined ? (
              <>
                <dt>총 결제금액</dt>
                <dd>{formatAdminCurrency(order.totalAmount)}</dd>
              </>
            ) : null}
            {order.cancelReason !== undefined ? (
              <>
                <dt>취소 사유</dt>
                <dd>{order.cancelReason ?? '미제공'}</dd>
              </>
            ) : null}
          </dl>
        </AdminPanel>
        {order.shippingAddress !== undefined ||
        order.courier !== undefined ||
        order.trackingNumber !== undefined ? (
          <AdminPanel title="배송지">
            <dl className="grid grid-cols-[120px_1fr] gap-12 p-20 text-body-s">
              {order.shippingAddress === undefined ? null : order.shippingAddress ? (
                <>
                  {order.shippingAddress.recipient !== undefined ? (
                    <>
                      <dt>수령인</dt>
                      <dd>{order.shippingAddress.recipient}</dd>
                    </>
                  ) : null}
                  {order.shippingAddress.recipientPhone !== undefined ? (
                    <>
                      <dt>연락처</dt>
                      <dd>{order.shippingAddress.recipientPhone}</dd>
                    </>
                  ) : null}
                  {order.shippingAddress.zipCode !== undefined ||
                  order.shippingAddress.address !== undefined ||
                  order.shippingAddress.addressDetail !== undefined ? (
                    <>
                      <dt>주소</dt>
                      <dd>
                        {[
                          order.shippingAddress.zipCode,
                          order.shippingAddress.address,
                          order.shippingAddress.addressDetail,
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      </dd>
                    </>
                  ) : null}
                  {order.shippingAddress.deliveryRequest !== undefined ? (
                    <>
                      <dt>배송 요청</dt>
                      <dd>{order.shippingAddress.deliveryRequest}</dd>
                    </>
                  ) : null}
                </>
              ) : (
                <dd>배송지 미제공</dd>
              )}
              {order.courier !== undefined ? (
                <>
                  <dt>택배사</dt>
                  <dd>{order.courier ?? '미등록'}</dd>
                </>
              ) : null}
              {order.trackingNumber !== undefined ? (
                <>
                  <dt>송장</dt>
                  <dd>{order.trackingNumber ?? '미등록'}</dd>
                </>
              ) : null}
            </dl>
          </AdminPanel>
        ) : null}
      </div>
      {order.payment !== undefined ? (
        <AdminPanel title="결제 정보" className="mt-16">
          {order.payment ? (
            <dl className="grid grid-cols-[140px_1fr] gap-12 p-20 text-body-s">
              {order.payment.method !== undefined ? (
                <>
                  <dt>결제 수단</dt>
                  <dd>{getAdminLabel(ADMIN_PAYMENT_METHOD_LABEL, order.payment.method)}</dd>
                </>
              ) : null}
              {order.payment.status !== undefined ? (
                <>
                  <dt>결제 상태</dt>
                  <dd>{getAdminLabel(ADMIN_PAYMENT_STATUS_LABEL, order.payment.status)}</dd>
                </>
              ) : null}
              {order.payment.approvedAmount !== undefined ? (
                <>
                  <dt>승인 금액</dt>
                  <dd>{formatAdminCurrency(order.payment.approvedAmount)}</dd>
                </>
              ) : null}
              {order.payment.balanceAmount !== undefined ? (
                <>
                  <dt>잔여 금액</dt>
                  <dd>{formatAdminCurrency(order.payment.balanceAmount)}</dd>
                </>
              ) : null}
              {order.payment.approvedAt !== undefined ? (
                <>
                  <dt>승인 시각</dt>
                  <dd>
                    {order.payment.approvedAt
                      ? formatAdminDateTime(order.payment.approvedAt)
                      : '미승인'}
                  </dd>
                </>
              ) : null}
              {order.payment.virtualAccount ? (
                <>
                  {order.payment.virtualAccount.bankCode !== undefined ? (
                    <>
                      <dt>은행 코드</dt>
                      <dd>{order.payment.virtualAccount.bankCode}</dd>
                    </>
                  ) : null}
                  {order.payment.virtualAccount.accountNumber !== undefined ? (
                    <>
                      <dt>계좌번호</dt>
                      <dd>{order.payment.virtualAccount.accountNumber}</dd>
                    </>
                  ) : null}
                  {order.payment.virtualAccount.customerName !== undefined ? (
                    <>
                      <dt>입금자명</dt>
                      <dd>{order.payment.virtualAccount.customerName}</dd>
                    </>
                  ) : null}
                  {order.payment.virtualAccount.dueDate !== undefined ? (
                    <>
                      <dt>입금 기한</dt>
                      <dd>{formatAdminDateTime(order.payment.virtualAccount.dueDate)}</dd>
                    </>
                  ) : null}
                  {order.payment.virtualAccount.expired !== undefined ? (
                    <>
                      <dt>기한 만료</dt>
                      <dd>{order.payment.virtualAccount.expired ? '예' : '아니오'}</dd>
                    </>
                  ) : null}
                </>
              ) : null}
            </dl>
          ) : (
            <AdminEmpty title="결제 정보가 없습니다" description="결제 시도 전 상태입니다." />
          )}
        </AdminPanel>
      ) : null}
      {order.items !== undefined ? (
        <AdminPanel title="주문 품목" className="mt-16">
          {order.items.length === 0 ? (
            <AdminEmpty title="주문 품목이 없습니다" />
          ) : (
            order.items.map((i, index) => (
              <p key={i.id ?? index} className="border-t border-line px-20 py-12">
                {[i.productName, i.optionName].filter(Boolean).join(' ')}
                {i.quantity !== undefined ? ` · ${i.quantity}개` : ''}
                {i.orderPrice !== undefined ? ` · ${formatAdminCurrency(i.orderPrice)}` : ''}
                {i.status ? ` · ${getAdminLabel(ADMIN_ORDER_ITEM_STATUS_LABEL, i.status)}` : ''}
              </p>
            ))
          )}
        </AdminPanel>
      ) : null}
      {order.statusHistory !== undefined ? (
        <AdminPanel title="변경 이력" className="mt-16" bodyClassName="overflow-hidden">
          {order.statusHistory.length === 0 ? (
            <AdminEmpty
              title="변경 이력이 없습니다"
              description="주문 상태 변경 이력이 없습니다."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-520 border-collapse text-left text-body-s">
                <thead className="bg-surface text-caption text-text-2">
                  <tr>
                    <th scope="col" className="px-20 py-10 font-normal">
                      상태
                    </th>
                    <th scope="col" className="px-12 py-10 font-normal">
                      변경 시각
                    </th>
                    <th scope="col" className="px-20 py-10 font-normal">
                      변경 사유
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {order.statusHistory.map((history, index) => (
                    <tr
                      key={`${history.occurredAt}-${history.status}-${index}`}
                      className="border-t border-line"
                    >
                      {history.status !== undefined ? (
                        <td className="px-20 py-12">
                          {REAL_STATUS_LABEL[history.status as keyof typeof REAL_STATUS_LABEL] ??
                            '확인 필요'}
                        </td>
                      ) : (
                        <td />
                      )}
                      {history.occurredAt !== undefined ? (
                        <td className="px-12 py-12 whitespace-nowrap text-text-3">
                          {formatAdminDateTime(history.occurredAt)}
                        </td>
                      ) : (
                        <td />
                      )}
                      {history.note !== undefined ? (
                        <td className="px-20 py-12 text-text-2">{history.note || '메모 없음'}</td>
                      ) : (
                        <td />
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminPanel>
      ) : null}
      <AdminPanel title="주문 처리" className="mt-16">
        <div className="grid gap-12 p-20">
          {order.status === 'CANCEL_REQUESTED' ? (
            <AdminNotice tone="warning">
              취소 처리 중인 주문이라 상태를 바꿀 수 없습니다
            </AdminNotice>
          ) : nextStep ? (
            <div className="grid gap-12">
              <p className="text-body-s text-text-2">
                다음 단계만 진행할 수 있으며, 한 번에 한 단계씩 바뀝니다.
              </p>
              {nextStep.needsInvoice ? (
                <>
                  <label className="grid gap-4 text-caption">
                    택배사
                    <input
                      value={invoiceDraft.courier}
                      maxLength={ORDER_INVOICE_MAX_LENGTH}
                      onChange={(e) => updateInvoiceDraft({ courier: e.target.value })}
                      className="h-40 rounded-8 border border-line-control px-8 text-body-s"
                    />
                  </label>
                  <label className="grid gap-4 text-caption">
                    송장번호
                    <input
                      value={invoiceDraft.trackingNumber}
                      maxLength={ORDER_INVOICE_MAX_LENGTH}
                      onChange={(e) => updateInvoiceDraft({ trackingNumber: e.target.value })}
                      className="h-40 rounded-8 border border-line-control px-8 text-body-s"
                    />
                  </label>
                </>
              ) : null}
              <div>
                <Button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => {
                    // 입력이 틀리면 확인 모달 없이 오류를 보여 줍니다.
                    const invoiceError = nextStep.needsInvoice
                      ? getInvoiceInputError(
                          invoiceDraft.courier.trim(),
                          invoiceDraft.trackingNumber.trim(),
                        )
                      : null;
                    if (invoiceError) {
                      setError(invoiceError);
                      return;
                    }
                    setIsAdvanceConfirmOpen(true);
                  }}
                >
                  {nextStep.label}
                </Button>
              </div>
            </div>
          ) : (
            <AdminNotice tone="info">
              이 상태에서는 이 화면에서 바꿀 수 있는 단계가 없습니다.
            </AdminNotice>
          )}
          {order.adminMemo !== undefined && orderIdForMemo !== undefined ? (
            <label>
              내부 메모
              <textarea
                value={memoValue}
                onChange={(e) => {
                  setMemoOrderId(orderIdForMemo);
                  setMemo(e.target.value);
                }}
                maxLength={2000}
                className="mt-4 block w-full rounded-8 border border-line-control p-8"
              />
            </label>
          ) : order.adminMemo !== undefined ? (
            <p>내부 메모: {order.adminMemo}</p>
          ) : null}
          {order.adminMemo !== undefined && orderIdForMemo !== undefined ? (
            <Button
              type="button"
              variant="secondary"
              disabled={isSavingMemo}
              onClick={() => void saveMemo()}
            >
              {isSavingMemo ? '내부 메모 저장 중…' : '내부 메모 저장'}
            </Button>
          ) : null}
          <AdminNotice tone="warning">
            주문 취소는 입금 대기·결제 완료·상품 준비중 주문에서만 활성화됩니다.
          </AdminNotice>
          {order.cancellable !== true ? (
            <div className="flex flex-wrap items-center gap-8" role="status">
              <p>
                {order.cancellable === false
                  ? '서버에서 이 주문을 취소할 수 없다고 응답했습니다.'
                  : '서버에서 주문 취소 가능 여부를 확인하지 못했습니다.'}
              </p>
              <Button
                type="button"
                size="s"
                variant="secondary"
                disabled={isRefreshingCancelState || isCanceling}
                onClick={() => void refreshCancelOrderDetail()}
              >
                {isRefreshingCancelState ? '주문 상태 확인 중…' : '주문 상태 새로고침'}
              </Button>
            </div>
          ) : null}
          {cancelRevalidationRequired && !cancelRefreshFailed ? (
            <div className="flex flex-wrap items-center gap-8" role="status">
              <p>취소 요청 결과가 확인될 때까지 추가 취소 요청을 잠급니다.</p>
              <Button
                type="button"
                size="s"
                variant="secondary"
                disabled={isRefreshingCancelState || isCanceling}
                onClick={() => void refreshCancelOrderDetail()}
              >
                {isRefreshingCancelState ? '주문 상태 확인 중…' : '주문 상태 다시 불러오기'}
              </Button>
            </div>
          ) : null}
          <label>
            취소 사유 (필수, 200자 이하)
            <textarea
              value={cancelReason}
              onChange={(e) => {
                setCancelReason(e.target.value);
                setCancelReasonError('');
              }}
              rows={3}
              aria-invalid={cancelReasonError ? true : undefined}
              className="mt-4 block w-full rounded-8 border border-line-control p-8"
            />
          </label>
          {cancelReasonError ? <p role="alert">{cancelReasonError}</p> : null}
          <Button
            type="button"
            variant="danger"
            disabled={
              !isCancelableOrderStatus(order.status) ||
              order.cancellable !== true ||
              isCanceling ||
              cancelRevalidationRequired
            }
            onClick={openCancelConfirm}
          >
            주문 취소
          </Button>
          {error ? <p role="alert">{error}</p> : null}
          {cancelRefreshFailed ? (
            <Button
              type="button"
              variant="secondary"
              disabled={isRefreshingCancelState || isCanceling}
              onClick={() => void refreshCancelOrderDetail()}
            >
              {isRefreshingCancelState ? '주문 상태 확인 중…' : '주문 상태 다시 불러오기'}
            </Button>
          ) : null}
          {message ? <p role="status">{message}</p> : null}
        </div>
      </AdminPanel>
      <AdminConfirmDialog
        isOpen={isAdvanceConfirmOpen && nextStep !== undefined}
        title={`${nextStep?.label ?? '주문 상태를 바꿀까요?'}할까요?`}
        description={
          nextStep?.needsInvoice
            ? '입력한 택배사와 송장번호가 함께 저장됩니다. 상태는 한 단계씩만 바뀌며, 이 화면에서는 이전 단계로 되돌릴 수 없습니다.'
            : '상태는 한 단계씩만 바뀌며, 이 화면에서는 이전 단계로 되돌릴 수 없습니다.'
        }
        confirmLabel="상태 변경 저장"
        isPending={isUpdatingStatus}
        onCancel={() => setIsAdvanceConfirmOpen(false)}
        onConfirm={() => {
          setIsAdvanceConfirmOpen(false);
          void advanceStatus();
        }}
      />
      <Modal
        isOpen={isCancelConfirmOpen}
        onClose={() => {
          if (!isCanceling) {
            setIsCancelConfirmOpen(false);
            clearRefundAccount();
          }
        }}
        title="주문을 취소할까요?"
        description={
          order.refundAccountRequired === null || order.refundAccountRequired === undefined
            ? '취소 가능 여부를 확인할 수 없습니다. 주문 정보를 새로고침해 주세요.'
            : order.refundAccountRequired
              ? '환불 계좌를 입력해야 주문을 취소할 수 있습니다. 계좌 정보는 요청 후 화면에서 지워집니다.'
              : '취소한 주문은 되돌릴 수 없습니다.'
        }
        tone="danger"
        showCloseButton
        actions={
          <>
            <Button
              variant="secondary"
              disabled={isCanceling}
              onClick={() => {
                setIsCancelConfirmOpen(false);
                clearRefundAccount();
              }}
            >
              닫기
            </Button>
            <Button
              variant="danger"
              disabled={
                isCanceling ||
                order.cancellable !== true ||
                !isCancelableOrderStatus(order.status) ||
                order.refundAccountRequired === null ||
                order.refundAccountRequired === undefined ||
                cancelRevalidationRequired
              }
              onClick={() => void cancelOrder()}
            >
              {isCanceling ? '취소 처리 중…' : '주문 취소 실행'}
            </Button>
          </>
        }
      >
        {order.refundAccountRequired === true ? (
          <div className="mt-12 grid gap-8 sm:grid-cols-3">
            {refundBanksQuery.isPending ? (
              <p role="status" className="sm:col-span-3">
                은행 목록을 불러오고 있습니다.
              </p>
            ) : refundBanksUnavailable ? (
              <div className="sm:col-span-3" role="alert">
                은행 목록을 불러오지 못했거나 목록이 비어 있습니다. 다시 불러오거나 주문 정보를
                새로고침해 주세요.
                <Button
                  type="button"
                  size="s"
                  variant="secondary"
                  onClick={() => void refundBanksQuery.refetch()}
                >
                  다시 불러오기
                </Button>
              </div>
            ) : refundBanksQuery.isSuccess ? (
              <>
                <label className="grid gap-4 text-label-s" htmlFor="admin-order-refund-bank">
                  은행
                  <select
                    id="admin-order-refund-bank"
                    value={refundAccount.bankCode}
                    onChange={(event) => updateRefundAccount({ bankCode: event.target.value })}
                    autoComplete="off"
                    className="h-40 rounded-8 border border-line-control px-8"
                  >
                    <option value="">은행 선택</option>
                    {refundBanksQuery.data.map((bank) => (
                      <option key={bank.code} value={bank.code}>
                        {bank.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-4 text-label-s" htmlFor="admin-order-refund-account">
                  계좌번호
                  <input
                    id="admin-order-refund-account"
                    value={refundAccount.accountNumber}
                    onChange={(event) => updateRefundAccount({ accountNumber: event.target.value })}
                    autoComplete="off"
                    inputMode="numeric"
                    className="h-40 rounded-8 border border-line-control px-8"
                  />
                </label>
                <label className="grid gap-4 text-label-s" htmlFor="admin-order-refund-holder">
                  예금주
                  <input
                    id="admin-order-refund-holder"
                    value={refundAccount.holderName}
                    onChange={(event) => updateRefundAccount({ holderName: event.target.value })}
                    autoComplete="off"
                    className="h-40 rounded-8 border border-line-control px-8"
                  />
                </label>
              </>
            ) : null}
            {refundAccountError ? (
              <p className="sm:col-span-3" role="alert">
                {refundAccountError}
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
export function AdminOrderDetailPage() {
  const { orderId } = useParams();
  return <RealAdminOrderDetailPage key={orderId ?? 'missing'} />;
}
