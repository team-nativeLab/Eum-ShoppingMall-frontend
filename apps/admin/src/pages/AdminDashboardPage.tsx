import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  AdminCountTile,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPanel,
  AdminSelect,
  AdminStatusBadge,
  formatAdminCurrency,
  formatAdminDateTime,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import { mapSettledWithConcurrency } from '@/lib/settled-concurrency';
import {
  buildDashboardOrderSnapshot,
  collectDashboardOrders,
  DASHBOARD_ORDER_MAX_PAGES,
  DASHBOARD_ORDER_PAGE_SIZE,
  getDashboardWindowStart,
} from '@/lib/dashboard-order-aggregation';
import type {
  DashboardDailyPoint,
  DashboardOrderSnapshot,
} from '@/lib/dashboard-order-aggregation';
import {
  buildDashboardProductSummary,
  collectDashboardProducts,
  DASHBOARD_PRODUCT_MAX_PAGES,
  DASHBOARD_PRODUCT_PAGE_SIZE,
  DASHBOARD_STOCK_DETAIL_CONCURRENCY,
  DASHBOARD_STOCK_PRODUCT_LIMIT,
  selectStockCandidates,
  summarizeLowStock,
} from '@/lib/dashboard-product-aggregation';
import type { DashboardProductSummary } from '@/lib/dashboard-product-aggregation';
import type { AdminDashboardPeriod, AdminDashboardSummary } from '@eum/api/types';

const DASHBOARD_SUMMARY_QUERY_KEY = (period: AdminDashboardPeriod) =>
  ['admin', 'dashboard', 'summary', period] as const;
const DASHBOARD_ORDER_SNAPSHOT_QUERY_KEY = ['admin', 'dashboard', 'orders', 'snapshot'] as const;
const DASHBOARD_PRODUCT_SUMMARY_QUERY_KEY = ['admin', 'dashboard', 'products', 'summary'] as const;
const ADMIN_DASHBOARD_PERIOD_OPTIONS = [
  { value: 'TODAY', label: '오늘' },
  { value: 'WEEK', label: '최근 7일' },
  { value: 'MONTH', label: '최근 30일' },
] as const;
const CHART_DATE_FORMATTER = new Intl.DateTimeFormat('ko-KR', { month: '2-digit', day: '2-digit' });

async function loadAdminDashboardSummary(
  period: AdminDashboardPeriod,
  signal: AbortSignal,
): Promise<AdminDashboardSummary> {
  const api = await getShopApi();
  return api.dashboard.getAdminSummary(period, { signal });
}

/** 최근 14일 주문을 주문 목록 API로 모아 그래프·최근 주문 집계를 만듭니다. */
async function loadDashboardOrderSnapshot(signal: AbortSignal): Promise<DashboardOrderSnapshot> {
  const api = await getShopApi();
  const now = new Date();
  const collection = await collectDashboardOrders(
    (page) => api.adminOrders.list({ page, size: DASHBOARD_ORDER_PAGE_SIZE }, { signal }),
    getDashboardWindowStart(now),
    DASHBOARD_ORDER_MAX_PAGES,
  );
  return buildDashboardOrderSnapshot(collection, now);
}

/**
 * 관리자 상품 목록으로 상태별 개수와 상위 목록을 만들고,
 * 최근 등록순 상한 안의 판매 대상 상품만 상세를 조회해 재고 부족 개수를 셉니다.
 */
async function loadDashboardProductSummary(signal: AbortSignal): Promise<DashboardProductSummary> {
  const api = await getShopApi();
  const collection = await collectDashboardProducts(
    (page) => api.products.adminPage({ page, pageSize: DASHBOARD_PRODUCT_PAGE_SIZE }, { signal }),
    DASHBOARD_PRODUCT_MAX_PAGES,
  );
  const candidates = selectStockCandidates(collection.products);
  const detailResults = await mapSettledWithConcurrency(
    candidates,
    DASHBOARD_STOCK_DETAIL_CONCURRENCY,
    (product) => api.products.getAdminById(product.id, { signal }),
    signal,
  );
  const lowStock = summarizeLowStock(
    candidates.length,
    detailResults,
    collection.isPartial || collection.products.length > DASHBOARD_STOCK_PRODUCT_LIMIT,
  );
  return buildDashboardProductSummary(collection.products, collection.isPartial, lowStock);
}

function AdminDashboardSummaryCards({
  summary,
  periodLabel,
}: {
  summary: AdminDashboardSummary | undefined;
  periodLabel: string;
}) {
  return (
    <section
      className="mb-16 grid grid-cols-4 gap-12"
      aria-label={`운영 지표: 주문·매출·신규 회원 ${periodLabel}, 대기 문의 현재 기준`}
    >
      <AdminCountTile
        label="결제 완료 주문"
        value={summary?.paidOrderCount ?? '—'}
        href="/orders"
        hint={periodLabel}
      />
      <AdminCountTile
        label="매출"
        value={summary?.salesAmount == null ? '—' : formatAdminCurrency(summary.salesAmount)}
        href="/orders"
        hint={periodLabel}
      />
      <AdminCountTile
        label="신규 회원"
        value={summary?.newMemberCount ?? '—'}
        href="/members"
        hint={periodLabel}
      />
      <AdminCountTile
        label="대기 문의"
        value={summary?.pendingInquiryCount ?? '—'}
        href="/content/inquiries"
        hint="현재 대기"
      />
    </section>
  );
}

/** 막대 그래프 한 개입니다. 값이 0인 날은 막대 높이를 0으로 둡니다. */
function DailyBarChart({
  series,
  getValue,
  formatValue,
  label,
  barClassName,
}: {
  series: DashboardDailyPoint[];
  getValue: (point: DashboardDailyPoint) => number;
  formatValue: (value: number) => string;
  label: string;
  barClassName: string;
}) {
  const values = series.map(getValue);
  const maxValue = Math.max(...values, 1);
  const total = values.reduce((sum, value) => sum + value, 0);
  const axisPoints = series.filter(
    (_, index) =>
      index === 0 || index === Math.floor(series.length / 2) || index === series.length - 1,
  );

  return (
    <div>
      <p className="text-label-s">합계 {formatValue(total)}</p>
      <div
        role="img"
        aria-label={`${label} 합계 ${formatValue(total)}`}
        className="mt-8 flex h-180 items-end gap-8 border-b border-line px-8 pt-8"
      >
        {series.map((point, index) => {
          const value = values[index] ?? 0;
          return (
            <span
              key={point.dateKey}
              aria-hidden="true"
              title={`${CHART_DATE_FORMATTER.format(point.date)} ${formatValue(value)}`}
              className={`min-w-0 flex-1 rounded-t-4 ${barClassName}`}
              style={{ height: `${value === 0 ? 0 : Math.max(4, (value / maxValue) * 140)}px` }}
            />
          );
        })}
      </div>
      <div className="mt-4 flex justify-between text-caption text-text-3" aria-hidden="true">
        {axisPoints.map((point) => (
          <span key={point.dateKey}>{CHART_DATE_FORMATTER.format(point.date)}</span>
        ))}
      </div>
    </div>
  );
}

function AdminDashboardOrderSection({
  snapshot,
  isLoading,
  isError,
  onRetry,
}: {
  snapshot: DashboardOrderSnapshot | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  if (isLoading) return <AdminLoading label="최근 주문 집계를 불러오고 있습니다." />;
  if (isError || !snapshot) {
    return (
      <AdminError
        title="주문 집계를 불러오지 못했습니다"
        description="주문 조회 권한과 API 연결을 확인해 주세요."
        onRetry={onRetry}
      />
    );
  }
  return (
    <>
      <p className="mb-12 text-caption text-text-3">
        아래 그래프와 최근 주문은 기간 선택과 무관하게 최근 14일·최근 10건 기준입니다.
      </p>
      {snapshot.isPartial ? (
        <AdminNotice tone="warning" className="mb-16">
          최근 {snapshot.collectedOrderCount.toLocaleString('ko-KR')}건만 집계한 부분 결과입니다.
          주문 조회 상한({DASHBOARD_ORDER_MAX_PAGES}페이지)에 도달해 14일 전체가 반영되지 않았을 수
          있습니다.
        </AdminNotice>
      ) : null}
      <div className="grid grid-cols-2 gap-16">
        <AdminPanel title="일별 주문 건수" description="최근 14일 · 상태와 무관한 전체 주문 수">
          <div className="p-24">
            <DailyBarChart
              series={snapshot.series}
              getValue={(point) => point.orderCount}
              formatValue={(value) => `${value.toLocaleString('ko-KR')}건`}
              label="최근 14일 주문"
              barClassName="bg-info"
            />
          </div>
        </AdminPanel>
        <AdminPanel
          title="일별 결제 금액"
          description="최근 14일 · 결제 완료 이후 상태(결제 완료·상품 준비중·배송중·배송완료) 주문 금액 합계"
        >
          <div className="p-24">
            <DailyBarChart
              series={snapshot.series}
              getValue={(point) => point.paidAmount}
              formatValue={formatAdminCurrency}
              label="최근 14일 결제 금액"
              barClassName="bg-danger"
            />
          </div>
        </AdminPanel>
      </div>
      <AdminPanel
        title="최근 주문"
        description="최신순 10건 · 기간 선택과 무관"
        className="mt-16"
        bodyClassName="overflow-x-auto"
      >
        {snapshot.recentOrders.length === 0 ? (
          <AdminEmpty title="최근 주문이 없습니다" />
        ) : (
          <table
            aria-label="최근 주문 10건"
            className="w-full min-w-600 border-collapse text-left text-body-s"
          >
            <thead className="bg-surface text-label-s text-text-2">
              <tr>
                <th scope="col" className="px-20 py-10 font-medium">
                  주문번호
                </th>
                <th scope="col" className="px-12 py-10 font-medium">
                  주문일시
                </th>
                <th scope="col" className="px-12 py-10 font-medium">
                  상태
                </th>
                <th scope="col" className="px-12 py-10 text-right font-medium">
                  결제 금액
                </th>
                <th scope="col" className="px-20 py-10 font-medium">
                  회원 ID
                </th>
              </tr>
            </thead>
            <tbody>
              {snapshot.recentOrders.map((order) => (
                <tr key={order.id} className="border-t border-line">
                  <td className="px-20 py-10">
                    <Link to={`/orders/${order.id}`} className="text-primary underline">
                      {order.orderNo}
                    </Link>
                  </td>
                  <td className="px-12 py-10">{formatAdminDateTime(order.createdAt)}</td>
                  <td className="px-12 py-10">
                    <AdminStatusBadge status={order.status} kind="order" />
                  </td>
                  <td className="px-12 py-10 text-right">
                    {formatAdminCurrency(order.totalAmount)}
                  </td>
                  <td className="px-20 py-10 text-text-2">{order.memberId}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </AdminPanel>
    </>
  );
}

function AdminDashboardProductSection({
  summary,
  isLoading,
  isError,
  onRetry,
}: {
  summary: DashboardProductSummary | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  if (isLoading) return <AdminLoading label="상품 재고 상태를 불러오고 있습니다." />;
  if (isError || !summary) {
    return (
      <AdminError
        title="상품 재고 상태를 불러오지 못했습니다"
        description="상품 조회 권한과 API 연결을 확인해 주세요."
        onRetry={onRetry}
      />
    );
  }
  const { lowStock } = summary;
  const countItems = [
    { label: '판매중', value: summary.onSaleCount },
    { label: '품절', value: summary.soldOutCount },
    { label: '숨김·삭제', value: summary.hiddenOrDeletedCount },
    { label: '금액 미표시', value: summary.priceHiddenCount },
    { label: '재고 부족', value: lowStock.lowStockCount },
  ];
  return (
    <AdminPanel
      title="상품 재고 상태"
      description={`${summary.isPartial ? `첫 ${summary.collectedCount.toLocaleString('ko-KR')}개 조회분 · ` : ''}재고 부족: 판매 대상 상품의 활성 SKU 재고 합계 ${lowStock.thresholdQuantity}개 이하 (숨김·삭제 제외)`}
      action={
        <Link to="/products" className="text-label-s hover:underline">
          전체 보기
        </Link>
      }
      className="mt-16"
      bodyClassName="overflow-x-auto"
    >
      {summary.isPartial ? (
        <AdminNotice tone="warning" className="mx-24 mt-16">
          상품 조회 상한({DASHBOARD_PRODUCT_MAX_PAGES}페이지)에 도달해 전체 상품이 아닌 부분
          결과입니다.
        </AdminNotice>
      ) : null}
      {lowStock.isPartial ? (
        <AdminNotice tone="warning" className="mx-24 mt-16">
          상위 {DASHBOARD_STOCK_PRODUCT_LIMIT}개 상품만 재고 집계(최근 등록순)한 부분 결과입니다.
        </AdminNotice>
      ) : null}
      {lowStock.failedCount > 0 ? (
        <AdminNotice tone="warning" className="mx-24 mt-16">
          상세 조회에 실패해 재고를 확인하지 못한 상품이{' '}
          {lowStock.failedCount.toLocaleString('ko-KR')}개 있습니다.
        </AdminNotice>
      ) : null}
      <dl className="grid grid-cols-5 gap-12 px-24 py-16">
        {countItems.map((item) => (
          <div key={item.label} className="rounded-8 border border-line p-12">
            <dt className="text-caption text-text-3">{item.label}</dt>
            <dd className="text-h3">{item.value.toLocaleString('ko-KR')}</dd>
          </div>
        ))}
      </dl>
      {summary.topProducts.length === 0 ? (
        <AdminEmpty title="등록된 상품이 없습니다" />
      ) : (
        <table
          aria-label="상품 재고 상태 상위 5개"
          className="w-full min-w-600 border-collapse text-left text-body-s"
        >
          <thead className="bg-surface text-label-s text-text-2">
            <tr>
              <th scope="col" className="px-24 py-10 font-medium">
                상품명
              </th>
              <th scope="col" className="px-12 py-10 font-medium">
                금액 공개
              </th>
              <th scope="col" className="px-24 py-10 text-right font-medium">
                상태
              </th>
            </tr>
          </thead>
          <tbody>
            {summary.topProducts.map((product) => (
              <tr key={product.id} className="border-t border-line">
                <td className="px-24 py-10">
                  <Link to={`/products/${product.id}`} className="hover:underline">
                    {product.name}
                  </Link>
                </td>
                <td className="px-12 py-10">{product.priceVisible ? '공개' : '비공개'}</td>
                <td className="px-24 py-10 text-right">
                  <AdminStatusBadge status={product.status} kind="product" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </AdminPanel>
  );
}

export function AdminDashboardPage() {
  const [selectedPeriod, setSelectedPeriod] = useState<AdminDashboardPeriod>('WEEK');
  const summaryQuery = useQuery({
    queryKey: DASHBOARD_SUMMARY_QUERY_KEY(selectedPeriod),
    queryFn: ({ signal }) => loadAdminDashboardSummary(selectedPeriod, signal),
  });
  const orderQuery = useQuery({
    queryKey: DASHBOARD_ORDER_SNAPSHOT_QUERY_KEY,
    queryFn: ({ signal }) => loadDashboardOrderSnapshot(signal),
  });
  const productQuery = useQuery({
    queryKey: DASHBOARD_PRODUCT_SUMMARY_QUERY_KEY,
    queryFn: ({ signal }) => loadDashboardProductSummary(signal),
  });

  const periodLabel =
    ADMIN_DASHBOARD_PERIOD_OPTIONS.find((option) => option.value === selectedPeriod)?.label ??
    '최근 7일';
  const periodStartLabel = summaryQuery.data?.from
    ? formatAdminDateTime(summaryQuery.data.from)
    : '—';

  return (
    <section>
      <AdminPageHeader
        title="대시보드"
        description={`기간 시작 ${periodStartLabel}`}
        action={
          <label className="flex items-center gap-8 text-label-m">
            조회 기간
            <AdminSelect
              aria-label="조회 기간"
              value={selectedPeriod}
              onChange={(event) => {
                const nextPeriod = ADMIN_DASHBOARD_PERIOD_OPTIONS.find(
                  (option) => option.value === event.currentTarget.value,
                )?.value;
                if (nextPeriod) setSelectedPeriod(nextPeriod);
              }}
              className="h-40 rounded-8 border border-line-control bg-bg px-12"
            >
              {ADMIN_DASHBOARD_PERIOD_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </AdminSelect>
          </label>
        }
      />
      <AdminDashboardSummaryCards summary={summaryQuery.data} periodLabel={periodLabel} />
      {summaryQuery.isPending ? <AdminLoading label="대시보드 현황을 불러오고 있습니다." /> : null}
      {summaryQuery.isError || (!summaryQuery.isPending && !summaryQuery.data) ? (
        <AdminError onRetry={() => void summaryQuery.refetch()} />
      ) : null}
      <AdminDashboardOrderSection
        snapshot={orderQuery.data}
        isLoading={orderQuery.isPending}
        isError={orderQuery.isError}
        onRetry={() => void orderQuery.refetch()}
      />
      <AdminDashboardProductSection
        summary={productQuery.data}
        isLoading={productQuery.isPending}
        isError={productQuery.isError}
        onRetry={() => void productQuery.refetch()}
      />
    </section>
  );
}
