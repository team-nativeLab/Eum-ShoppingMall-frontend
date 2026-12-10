import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ApiError } from '@eum/api/errors';
import type { AdminOrderApiStatus } from '@eum/api/types';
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

/** 주문 취소 버튼을 활성화하는 상태(확정 기준). 그 밖의 상태는 화면에서 버튼을 막습니다. */
const CANCELABLE_ORDER_STATUSES: readonly string[] = ['WAITING_DEPOSIT', 'PAID', 'PREPARING'];

/**
 * 상태 변경 화면이 한 번에 보여 주는 다음 단계 하나입니다. 서버 전이표(PAID→PREPARING→SHIPPED→DELIVERED)와 같고
 * 건너뛰기·되돌리기는 제공하지 않습니다. needsInvoice 단계는 택배사·송장번호를 같은 요청에 보냅니다.
 */
const NEXT_ORDER_STATUS_STEP: Partial<
  Record<
    AdminOrderApiStatus,
    { status: 'preparing' | 'shipping' | 'delivered'; label: string; needsInvoice: boolean }
  >
> = {
  PAID: { status: 'preparing', label: '상품 준비중으로 변경', needsInvoice: false },
  PREPARING: { status: 'shipping', label: '배송중으로 변경', needsInvoice: true },
  SHIPPED: { status: 'delivered', label: '배송완료로 변경', needsInvoice: false },
};
const ORDER_INVOICE_MAX_LENGTH = 50;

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
      return '환불 계좌 입력이 필요한 주문은 이 화면에서 취소할 수 없습니다.';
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

function RealAdminOrderDetailPage() {
  const { orderId } = useParams();
  const client = useQueryClient();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [memo, setMemo] = useState('');
  const [memoOrderId, setMemoOrderId] = useState<string | null>(null);
  const [isSavingMemo, setIsSavingMemo] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelReasonError, setCancelReasonError] = useState('');
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false);
  const [isCanceling, setIsCanceling] = useState(false);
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
  const query = useQuery({
    queryKey: ['admin', 'orders', 'contract-detail', orderId],
    enabled: Boolean(orderId),
    queryFn: ({ signal }) => {
      if (!orderId) throw new Error('주문 번호가 없습니다.');
      return getShopApi().then((api) => api.adminOrders.getById(orderId, { signal }));
    },
  });
  if (query.isPending) return <AdminLoading label="주문 상세 정보를 불러오고 있습니다." />;
  if (query.isError)
    return (
      <AdminError
        title="주문 정보를 불러오지 못했습니다"
        description="주문 번호와 조회 권한을 확인해 주세요."
        onRetry={() => void query.refetch()}
      />
    );
  const order = query.data;
  const orderIdForMemo = order.id;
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
  const nextStep = order.status ? NEXT_ORDER_STATUS_STEP[order.status] : undefined;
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
    setCancelReasonError('');
    setIsCancelConfirmOpen(true);
  };
  const cancelOrder = async () => {
    const reason = cancelReason.trim();
    if (orderIdForMemo === undefined || cancelGuardRef.current) return;
    cancelGuardRef.current = true;
    setIsCanceling(true);
    setError('');
    setMessage('');
    try {
      await getShopApi().then((api) => api.adminOrders.cancel(orderIdForMemo, { reason }));
      setCancelReason('');
      setMessage('주문을 취소했습니다.');
    } catch (e) {
      // 202(처리 확인 중)는 재전송하지 않고 안내만 합니다. 502 등 나머지도 재전송하지 않습니다.
      if (
        e instanceof ApiError &&
        (e.status === 202 || e.serverCode === 'CANCEL_PENDING_CONFIRMATION')
      ) {
        setMessage('취소 요청을 처리하고 있습니다. 잠시 후 주문 상태를 다시 확인해 주세요.');
      } else {
        setError(getOrderCancelErrorMessage(e));
      }
    } finally {
      cancelGuardRef.current = false;
      setIsCancelConfirmOpen(false);
      // 성공·실패·확인 중 모두 서버 상세를 다시 받아 화면 상태를 맞춥니다.
      // 재조회가 끝날 때까지 isCanceling을 유지해 취소 버튼을 잠가 둡니다.
      try {
        await invalidate();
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
            disabled={!CANCELABLE_ORDER_STATUSES.includes(order.status ?? '') || isCanceling}
            onClick={openCancelConfirm}
          >
            주문 취소
          </Button>
          {error ? <p role="alert">{error}</p> : null}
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
          if (!isCanceling) setIsCancelConfirmOpen(false);
        }}
        title="주문을 취소할까요?"
        description="취소한 주문은 되돌릴 수 없습니다."
        tone="danger"
        actions={
          <>
            <Button
              variant="secondary"
              disabled={isCanceling}
              onClick={() => setIsCancelConfirmOpen(false)}
            >
              닫기
            </Button>
            <Button variant="danger" disabled={isCanceling} onClick={() => void cancelOrder()}>
              {isCanceling ? '취소 처리 중…' : '주문 취소 실행'}
            </Button>
          </>
        }
      />
    </section>
  );
}
export function AdminOrderDetailPage() {
  return <RealAdminOrderDetailPage />;
}
