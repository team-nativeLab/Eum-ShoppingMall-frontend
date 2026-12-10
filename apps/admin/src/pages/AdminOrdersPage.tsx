import { useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button } from '@eum/ui/components/Button';
import { Pagination } from '@eum/ui/components/Pagination';
import {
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

const ADMIN_API_ORDER_STATUSES = [
  'PENDING',
  'PAYMENT_PROCESSING',
  'WAITING_DEPOSIT',
  'PAID',
  'PREPARING',
  'CANCEL_REQUESTED',
  'SHIPPED',
  'DELIVERED',
  'CANCELED',
  'EXPIRED',
] as const;
const ADMIN_API_STATUS_LABEL: Record<(typeof ADMIN_API_ORDER_STATUSES)[number], string> = {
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
function RealAdminOrdersPage() {
  const [searchInput, setSearchInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<(typeof ADMIN_API_ORDER_STATUSES)[number] | ''>('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const query = useQuery({
    queryKey: ['admin', 'orders', 'contract-list', page, size, keyword, status],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) =>
      (await getShopApi()).adminOrders.list(
        { page: page - 1, size, orderNo: keyword || undefined, status: status || undefined },
        { signal },
      ),
  });
  const data = query.data;
  // 목록 영역만 로딩·오류로 바꾸고, 검색 폼과 안내는 항상 그대로 둡니다(필터 변경 시 포커스 유지).
  // 이전 결과는 placeholderData로 유지하므로 필터를 바꿔도 목록이 빈 화면으로 바뀌지 않습니다.
  let listContent: ReactNode;
  if (query.isPending) {
    listContent = <AdminLoading label="주문 목록을 불러오고 있습니다." />;
  } else if (query.isError || !data) {
    listContent = (
      <AdminError
        title="주문 목록을 불러오지 못했습니다"
        description="주문 조회 권한과 연결 상태를 확인해 주세요."
        onRetry={() => void query.refetch()}
      />
    );
  } else {
    listContent = (
      <>
        {query.isPlaceholderData ? (
          <p role="status" className="mb-8 text-caption text-text-3">
            목록을 갱신하고 있습니다.
          </p>
        ) : null}
        {data.content.length === 0 ? (
          <AdminEmpty
            title="주문이 없습니다"
            description="검색 조건을 바꾸어 다시 확인해 주세요."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-700 border-collapse text-left text-body-s">
              <thead>
                <tr>
                  {['선택', '주문번호', '주문명', '상태', '결제금액', '주문일', ''].map((x) => (
                    <th key={x} className="px-12 py-10">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.content.map((o) => (
                  <tr key={o.id} className="border-t border-line">
                    <td className="px-12 py-12">
                      <input type="checkbox" aria-label={`${o.orderNo} 선택`} disabled />
                    </td>
                    <td className="px-12 py-12">{o.orderNo}</td>
                    <td className="px-12 py-12">{o.orderName}</td>
                    <td className="px-12 py-12">{ADMIN_API_STATUS_LABEL[o.status]}</td>
                    <td className="px-12 py-12 text-right">{formatAdminCurrency(o.totalAmount)}</td>
                    <td className="px-12 py-12">{formatAdminDateTime(o.createdAt)}</td>
                    <td className="px-12 py-12">
                      <Link to={`/orders/${o.id}`} className="text-primary underline">
                        상세
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          currentPage={page}
          totalPages={Math.max(1, data.totalPages)}
          onPageChange={setPage}
          className="mt-20 flex justify-center"
        />
      </>
    );
  }
  return (
    <section aria-label="주문 관리">
      <AdminPageHeader
        title="주문 관리"
        description={
          data ? `현재 조건 전체 ${data.totalElements.toLocaleString('ko-KR')}건` : undefined
        }
        descriptionPlacement="inline"
      />
      <AdminNotice className="mb-16">
        주문번호 검색과 최신 주문순 정렬만 지원합니다. 날짜 필터와 정렬 선택은 아직 제공되지
        않습니다.
      </AdminNotice>
      <form
        className="mb-16 flex flex-wrap items-end gap-8"
        onSubmit={(e) => {
          e.preventDefault();
          setKeyword(searchInput.trim());
          setPage(1);
        }}
      >
        <label className="grid gap-4 text-label-s" htmlFor="admin-order-no-search">
          주문번호 검색
          <input
            id="admin-order-no-search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="주문번호 검색"
            className="h-48 w-200 rounded-8 border border-line-control bg-bg px-12 text-body-s"
          />
        </label>
        <Button type="submit">검색</Button>
        <label className="grid gap-4 text-label-s" htmlFor="admin-order-status">
          주문 상태
          <AdminSelect
            id="admin-order-status"
            wrapperClassName="w-160"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as typeof status);
              setPage(1);
            }}
            className="h-48 rounded-8 border border-line-control bg-bg px-12 text-body-s"
          >
            <option value="">전체 상태</option>
            {ADMIN_API_ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {ADMIN_API_STATUS_LABEL[s]}
              </option>
            ))}
          </AdminSelect>
        </label>
        <label className="grid gap-4 text-label-s" htmlFor="admin-order-size">
          페이지 크기
          <AdminSelect
            id="admin-order-size"
            wrapperClassName="w-96"
            className="h-48 rounded-8 border border-line-control bg-bg px-12 text-body-s"
            value={size}
            onChange={(e) => {
              setSize(Number(e.target.value));
              setPage(1);
            }}
          >
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </AdminSelect>
        </label>
      </form>
      <div className="mb-12 flex items-center gap-8">
        <Button type="button" variant="secondary" disabled>
          선택 주문 송장 등록
        </Button>
        <AdminNotice tone="warning">
          송장 등록은 아직 이 화면에서 사용할 수 없습니다. 주문 상태 변경 규칙이 확정된 뒤
          제공됩니다.
        </AdminNotice>
      </div>
      <div aria-busy={query.isFetching || undefined}>{listContent}</div>
    </section>
  );
}
export function AdminOrdersPage() {
  return <RealAdminOrdersPage />;
}
