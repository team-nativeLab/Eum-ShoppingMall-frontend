import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPanel,
  formatAdminCurrency,
  formatAdminDateTime,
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
function RealAdminOrderDetailPage() {
  const { orderId } = useParams();
  const client = useQueryClient();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [memo, setMemo] = useState('');
  const [memoOrderId, setMemoOrderId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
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
  const saveMemo = async () => {
    if (orderIdForMemo === undefined) {
      setError('주문 ID가 응답에 없어 내부 메모를 저장할 수 없습니다.');
      return;
    }
    setPending(true);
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
      setPending(false);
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
          {order.status !== undefined ? `상태: ${REAL_STATUS_LABEL[order.status]}` : null}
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
                  <dd>{order.payment.method}</dd>
                </>
              ) : null}
              {order.payment.status !== undefined ? (
                <>
                  <dt>결제 상태</dt>
                  <dd>{order.payment.status}</dd>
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
                {i.status ? ` · ${i.status}` : ''}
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
                            history.status}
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
          <AdminNotice tone="warning">
            주문 상태 전이 규칙이 확인될 때까지 real 모드의 상태 변경과 송장 등록은 사용할 수
            없습니다.
          </AdminNotice>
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
          <div className="flex flex-wrap gap-8">
            <Button disabled>상품 준비중 저장</Button>
            <Button disabled>송장 등록 및 발송</Button>
            <Button disabled>배송 완료 저장</Button>
          </div>
          {order.adminMemo !== undefined && orderIdForMemo !== undefined ? (
            <Button disabled={pending} onClick={() => void saveMemo()}>
              내부 메모 저장
            </Button>
          ) : null}
          <AdminNotice tone="warning">
            취소 API는 상태별 허용 조건이 확인될 때까지 real 모드에서 연결되지 않았습니다.
          </AdminNotice>
          <Button variant="secondary" disabled>
            실제 주문 취소 (연결 보류)
          </Button>
          {error ? <p role="alert">{error}</p> : null}
          {message ? <p role="status">{message}</p> : null}
        </div>
      </AdminPanel>
    </section>
  );
}
export function AdminOrderDetailPage() {
  return <RealAdminOrderDetailPage />;
}
