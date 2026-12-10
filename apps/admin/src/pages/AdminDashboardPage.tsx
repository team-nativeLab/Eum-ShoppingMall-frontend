import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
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
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import { mapSettledWithConcurrency } from '@/lib/settled-concurrency';
import {
  buildDashboardOrderSnapshot,
  collectDashboardOrders,
  DASHBOARD_BREAKDOWN_DAY_OPTIONS,
  DASHBOARD_CHART_DAYS,
  DASHBOARD_ORDER_MAX_PAGES,
  DASHBOARD_ORDER_PAGE_SIZE,
  DASHBOARD_UNKNOWN_STATUS,
  getDashboardWindowStart,
} from '@/lib/dashboard-order-aggregation';
import type {
  DashboardBreakdownDays,
  DashboardDailyPoint,
  DashboardHourlyCount,
  DashboardOrderSnapshot,
  DashboardStatusCount,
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
import type {
  AdminDashboardPeriod,
  AdminDashboardSummary,
  AdminOrderApiStatus,
} from '@eum/api/types';

const DASHBOARD_SUMMARY_QUERY_KEY = (period: AdminDashboardPeriod) =>
  ['admin', 'dashboard', 'summary', period] as const;
/** 일별 그래프·최근 주문용 기본(14일) 주문 집계 키. 기존 키를 그대로 유지합니다. */
const DASHBOARD_ORDER_SNAPSHOT_QUERY_KEY = ['admin', 'dashboard', 'orders', 'snapshot'] as const;
/** 상태 분포·시간대 패널의 기간별 집계 키입니다. 14일은 기본 키를 재사용합니다. */
const DASHBOARD_ORDER_BREAKDOWN_QUERY_KEY = (days: number) =>
  [...DASHBOARD_ORDER_SNAPSHOT_QUERY_KEY, days] as const;
const DASHBOARD_PRODUCT_SUMMARY_QUERY_KEY = ['admin', 'dashboard', 'products', 'summary'] as const;
const DASHBOARD_PENDING_ORDER_QUERY_KEY = ['admin', 'dashboard', 'orders', 'pending'] as const;
const ADMIN_DASHBOARD_PERIOD_OPTIONS = [
  { value: 'TODAY', label: '오늘' },
  { value: 'WEEK', label: '최근 7일' },
  { value: 'MONTH', label: '최근 30일' },
] as const;
const CHART_DAY_OPTIONS = DASHBOARD_BREAKDOWN_DAY_OPTIONS.map((days) => ({
  value: days,
  label: `${days}일`,
}));
const HOURLY_TICK_LABELS = Array.from({ length: 8 }, (_, index) => `${index * 3}시`);
/** 주문 집계가 가져오는 최대 주문 수(페이지 크기 × 최대 페이지). 부분 결과 안내 문구에 씁니다. */
const DASHBOARD_ORDER_COLLECTION_LIMIT = DASHBOARD_ORDER_PAGE_SIZE * DASHBOARD_ORDER_MAX_PAGES;
const CHART_TICK_STYLE = { fill: 'var(--color-text-3)', className: 'text-caption' } as const;
const COMPACT_NUMBER_FORMATTER = new Intl.NumberFormat('ko-KR', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

async function loadAdminDashboardSummary(
  period: AdminDashboardPeriod,
  signal: AbortSignal,
): Promise<AdminDashboardSummary> {
  const api = await getShopApi();
  return api.dashboard.getAdminSummary(period, { signal });
}

/**
 * 최근 days일 주문을 주문 목록 API로 모아 그래프·상태 분포·시간대·최근 주문 집계를 만듭니다.
 * 기본 14일 키와 30일 키를 분리하려고 기간을 인자로 받습니다.
 */
async function loadDashboardOrderSnapshot(
  days: number,
  signal: AbortSignal,
): Promise<DashboardOrderSnapshot> {
  const api = await getShopApi();
  const now = new Date();
  const collection = await collectDashboardOrders(
    (page) => api.adminOrders.list({ page, size: DASHBOARD_ORDER_PAGE_SIZE }, { signal }),
    getDashboardWindowStart(now, days),
    DASHBOARD_ORDER_MAX_PAGES,
  );
  return buildDashboardOrderSnapshot(collection, now, days);
}

/** 상태별 주문의 서버 현재 총건수입니다. 수집 상한과 무관하게 totalElements를 씁니다. */
async function loadPendingOrderCount(
  status: Extract<AdminOrderApiStatus, 'PAID' | 'CANCEL_REQUESTED'>,
  signal: AbortSignal,
): Promise<number> {
  const api = await getShopApi();
  const page = await api.adminOrders.list({ page: 0, size: 1, status }, { signal });
  return page.totalElements;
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

/** 대시보드 날짜·시각 표기: "YYYY.MM.DD HH:mm"(로컬 시각). 잘못된 값은 안내 문구로 바꿉니다. */
function formatDashboardDateTime(dateValue: string): string {
  const parsedDate = new Date(dateValue);
  if (Number.isNaN(parsedDate.getTime())) return '날짜 정보 없음';
  return `${formatFullDate(parsedDate)} ${padDatePart(parsedDate.getHours())}:${padDatePart(parsedDate.getMinutes())}`;
}

function padDatePart(value: number): string {
  return String(value).padStart(2, '0');
}

/** 차트 축에 쓰는 짧은 날짜(MM/DD)입니다. */
function formatShortDate(date: Date): string {
  return `${padDatePart(date.getMonth() + 1)}/${padDatePart(date.getDate())}`;
}

/** 툴팁·표·요약에 쓰는 전체 날짜(YYYY.MM.DD)입니다. */
function formatFullDate(date: Date): string {
  return `${date.getFullYear()}.${padDatePart(date.getMonth() + 1)}.${padDatePart(date.getDate())}`;
}

interface DailyChartPoint {
  label: string;
  fullLabel: string;
  value: number;
}

/**
 * 일별 면적 차트입니다. 값 표는 role="img" 바깥의 sr-only 표로 제공해 스크린리더가 같은 값을 읽습니다.
 * 두 지표는 단위가 달라 한 축에 겹치지 않고 패널을 나눠 그립니다.
 */
function DailyAreaChart({
  series,
  getValue,
  formatValue,
  label,
  valueHeader,
  colorVariable,
}: {
  series: DashboardDailyPoint[];
  getValue: (point: DashboardDailyPoint) => number;
  formatValue: (value: number) => string;
  label: string;
  valueHeader: string;
  colorVariable: string;
}) {
  const points: DailyChartPoint[] = series.map((point) => ({
    label: formatShortDate(point.date),
    fullLabel: formatFullDate(point.date),
    value: getValue(point),
  }));
  const total = points.reduce((sum, point) => sum + point.value, 0);
  // 마지막 날부터 3일 간격으로 라벨을 고릅니다. 마지막 날이 항상 포함되어 축 끝 라벨이 빠지지 않습니다.
  const tickLabels = points
    .filter((_, index) => (points.length - 1 - index) % 3 === 0)
    .map((point) => point.label);
  const maxPoint = points.reduce<DailyChartPoint | null>(
    (best, point) => (best === null || point.value > best.value ? point : best),
    null,
  );
  const summaryLabel = `${label} 합계 ${formatValue(total)}${
    maxPoint && maxPoint.value > 0
      ? `, 최고 ${formatValue(maxPoint.value)} (${maxPoint.fullLabel})`
      : ''
  }`;

  return (
    <div>
      <p className="text-label-s">합계 {formatValue(total)}</p>
      <div role="img" aria-label={summaryLabel} className="mt-8 h-200">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            accessibilityLayer={false}
            data={points}
            margin={{ top: 8, right: 24, bottom: 0, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            <XAxis
              dataKey="label"
              ticks={tickLabels}
              interval={0}
              tick={CHART_TICK_STYLE}
              tickLine={false}
              axisLine={{ stroke: 'var(--color-line)' }}
            />
            <YAxis
              width={56}
              allowDecimals={false}
              domain={[0, 'auto']}
              tick={CHART_TICK_STYLE}
              tickLine={false}
              axisLine={false}
              tickFormatter={(value: number) => COMPACT_NUMBER_FORMATTER.format(value)}
            />
            <Tooltip
              formatter={(value) => [formatValue(Number(value)), valueHeader]}
              labelFormatter={(_, payload) => {
                const fullLabel = payload?.[0]?.payload?.fullLabel;
                return typeof fullLabel === 'string' ? fullLabel : '';
              }}
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke={`var(${colorVariable})`}
              fill={`var(${colorVariable})`}
              fillOpacity={0.15}
              strokeWidth={2}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>{`${label} 일별 값`}</caption>
        <thead>
          <tr>
            <th scope="col">날짜</th>
            <th scope="col">{valueHeader}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.fullLabel}>
              <td>{point.fullLabel}</td>
              <td>{formatValue(point.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AdminDashboardDailySection({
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
  if (isLoading) return <AdminLoading label="일별 주문 집계를 불러오고 있습니다." />;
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
        일별 그래프는 항상 최근 {DASHBOARD_CHART_DAYS}일 기준입니다.
      </p>
      {snapshot.isPartial ? (
        <AdminNotice tone="warning" className="mb-16">
          최근 {snapshot.collectedOrderCount.toLocaleString('ko-KR')}건만 집계한 부분 결과입니다.
          주문 조회 상한({DASHBOARD_ORDER_MAX_PAGES}페이지)에 도달해 최근 {DASHBOARD_CHART_DAYS}일
          전체가 반영되지 않았을 수 있습니다.
        </AdminNotice>
      ) : null}
      <div className="grid grid-cols-2 gap-16">
        <AdminPanel
          title="일별 주문 건수"
          description={`최근 ${DASHBOARD_CHART_DAYS}일 · 상태와 무관한 전체 주문 수`}
        >
          <div className="p-24">
            <DailyAreaChart
              series={snapshot.series}
              getValue={(point) => point.orderCount}
              formatValue={(value) => `${value.toLocaleString('ko-KR')}건`}
              label={`최근 ${DASHBOARD_CHART_DAYS}일 주문`}
              valueHeader="주문 건수"
              colorVariable="--color-info"
            />
          </div>
        </AdminPanel>
        <AdminPanel
          title="일별 결제 금액"
          description={`최근 ${DASHBOARD_CHART_DAYS}일 · 결제 완료 이후 상태(결제 완료·상품 준비중·배송중·배송완료) 주문 금액 합계`}
        >
          <div className="p-24">
            <DailyAreaChart
              series={snapshot.series}
              getValue={(point) => point.paidAmount}
              formatValue={formatAdminCurrency}
              label={`최근 ${DASHBOARD_CHART_DAYS}일 결제 금액`}
              valueHeader="결제 금액"
              colorVariable="--color-text-1"
            />
          </div>
        </AdminPanel>
      </div>
    </>
  );
}

function AdminDashboardRecentOrdersSection({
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
  if (isLoading) return <AdminLoading label="최근 주문을 불러오고 있습니다." />;
  if (isError || !snapshot) {
    return (
      <AdminError
        title="최근 주문을 불러오지 못했습니다"
        description="주문 조회 권한과 API 연결을 확인해 주세요."
        onRetry={onRetry}
      />
    );
  }
  return (
    <AdminPanel
      title="최근 주문"
      description="최근 주문은 최신 10건 기준입니다."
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
                <td className="px-12 py-10">{formatDashboardDateTime(order.createdAt)}</td>
                <td className="px-12 py-10">
                  <AdminStatusBadge status={order.status} kind="order" />
                </td>
                <td className="px-12 py-10 text-right">{formatAdminCurrency(order.totalAmount)}</td>
                <td className="px-20 py-10 text-text-2">{order.memberId}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </AdminPanel>
  );
}

/** 상태별 건수를 텍스트 라벨과 건수, 비율과 함께 보여 주는 가로 막대입니다. 색만으로 구분하지 않습니다. */
function StatusDistributionBars({ distribution }: { distribution: DashboardStatusCount[] }) {
  const rows = distribution.filter((row) => row.count > 0);
  return (
    <ul aria-label="주문 상태별 건수" className="flex flex-col gap-12">
      {rows.map((row) => {
        const percent = Math.round(row.ratio * 100);
        return (
          <li key={row.status} className="flex items-center gap-12">
            <span className="w-140 shrink-0">
              {row.status === DASHBOARD_UNKNOWN_STATUS ? (
                <span className="text-body-s">기타 상태</span>
              ) : (
                <AdminStatusBadge status={row.status} kind="order" />
              )}
            </span>
            <span
              aria-hidden="true"
              className="h-12 min-w-0 flex-1 overflow-hidden rounded-4 bg-surface"
            >
              <span className="block h-full rounded-4 bg-info" style={{ width: `${percent}%` }} />
            </span>
            <span className="w-96 shrink-0 text-right text-body-s">
              {row.count.toLocaleString('ko-KR')}건 ({percent}%)
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** 0–23시 24칸 막대 차트입니다. 3시간 간격으로 라벨을 표시하고, 값은 sr-only 표로 제공합니다. */
function HourlyBarChart({
  distribution,
  days,
}: {
  distribution: DashboardHourlyCount[];
  days: number;
}) {
  const data = distribution.map((bucket) => ({ label: `${bucket.hour}시`, count: bucket.count }));
  const total = distribution.reduce((sum, bucket) => sum + bucket.count, 0);
  const peak = distribution.reduce(
    (best, bucket) => (bucket.count > best.count ? bucket : best),
    distribution[0] ?? { hour: 0, count: 0 },
  );
  const summaryLabel = `최근 ${days}일 시간대별 주문 합계 ${total.toLocaleString('ko-KR')}건${
    peak.count > 0 ? `, 가장 많은 시간 ${peak.hour}시 ${peak.count.toLocaleString('ko-KR')}건` : ''
  }`;

  return (
    <div>
      <div role="img" aria-label={summaryLabel} className="h-200">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            accessibilityLayer={false}
            data={data}
            margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--color-line)" />
            <XAxis
              dataKey="label"
              ticks={HOURLY_TICK_LABELS}
              interval={0}
              tick={CHART_TICK_STYLE}
              tickLine={false}
              axisLine={{ stroke: 'var(--color-line)' }}
            />
            <YAxis
              width={40}
              allowDecimals={false}
              domain={[0, 'auto']}
              tick={CHART_TICK_STYLE}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              formatter={(value) => [`${Number(value).toLocaleString('ko-KR')}건`, '주문']}
            />
            <Bar dataKey="count" fill="var(--color-info)" isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>{`최근 ${days}일 시간대별 주문 건수`}</caption>
        <thead>
          <tr>
            <th scope="col">시간</th>
            <th scope="col">주문 건수</th>
          </tr>
        </thead>
        <tbody>
          {distribution.map((bucket) => (
            <tr key={bucket.hour}>
              <td>{`${bucket.hour}시`}</td>
              <td>{`${bucket.count.toLocaleString('ko-KR')}건`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 상태 분포·시간대 패널입니다. 14일은 일별 그래프와 같은 집계를, 30일은 선택 시에만 따로 가져온 집계를 씁니다.
 * 패널 안에서만 로딩·오류·빈 상태를 처리해 다른 주문 섹션을 가리지 않습니다.
 */
function AdminDashboardBreakdownSection({
  days,
  onDaysChange,
  snapshot,
  isLoading,
  isError,
  onRetry,
}: {
  days: DashboardBreakdownDays;
  onDaysChange: (days: DashboardBreakdownDays) => void;
  snapshot: DashboardOrderSnapshot | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const statusTotal = snapshot?.statusDistribution.reduce((sum, row) => sum + row.count, 0) ?? 0;
  const hourlyTotal = snapshot?.hourlyDistribution.reduce((sum, row) => sum + row.count, 0) ?? 0;

  const renderBody = (render: (value: DashboardOrderSnapshot) => ReactNode) => {
    if (isLoading) return <AdminLoading label={`최근 ${days}일 주문을 집계하고 있습니다.`} />;
    if (isError || !snapshot) {
      return (
        <div className="p-24 text-body-s">
          <p className="text-danger">주문 집계를 불러오지 못했습니다.</p>
          <button type="button" onClick={onRetry} className="mt-8 text-label-s underline">
            다시 시도
          </button>
        </div>
      );
    }
    return <div>{render(snapshot)}</div>;
  };

  return (
    <>
      <div className="mt-16 mb-12 flex flex-wrap items-center justify-between gap-12">
        <p className="text-caption text-text-3">
          아래 상태 분포·시간대별 집계의 기간을 고릅니다. 위 일별 그래프는 항상 최근{' '}
          {DASHBOARD_CHART_DAYS}일입니다.
        </p>
        <label className="flex items-center gap-8 text-label-m">
          차트 기간
          <AdminSelect
            aria-label="차트 기간"
            value={days}
            onChange={(event) => {
              const nextDays = CHART_DAY_OPTIONS.find(
                (option) => String(option.value) === event.currentTarget.value,
              )?.value;
              if (nextDays) onDaysChange(nextDays);
            }}
            className="h-40 rounded-8 border border-line-control bg-bg px-12"
          >
            {CHART_DAY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </AdminSelect>
        </label>
      </div>
      {snapshot?.isPartial ? (
        <div role="status" className="mb-16">
          <AdminNotice tone="warning">
            최근 {days}일 주문 중 최신 {DASHBOARD_ORDER_COLLECTION_LIMIT.toLocaleString('ko-KR')}
            건만 집계했습니다. 더 오래된 주문은 포함되지 않아 수치가 실제보다 적을 수 있습니다.
          </AdminNotice>
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-16">
        <AdminPanel
          title="주문 상태 분포"
          description={`최근 ${days}일 내 생성된 주문의 현재 상태별 수`}
        >
          <div className="p-24">
            {renderBody((value) =>
              statusTotal === 0 ? (
                <AdminEmpty title="이 기간에 주문이 없습니다" />
              ) : (
                <StatusDistributionBars distribution={value.statusDistribution} />
              ),
            )}
          </div>
        </AdminPanel>
        <AdminPanel
          title="시간대별 주문 건수"
          description={`최근 ${days}일 · 로컬 시간 기준 0–23시`}
        >
          <div className="p-24">
            {renderBody((value) =>
              hourlyTotal === 0 ? (
                <AdminEmpty title="이 기간에 주문이 없습니다" />
              ) : (
                <HourlyBarChart distribution={value.hourlyDistribution} days={days} />
              ),
            )}
          </div>
        </AdminPanel>
      </div>
    </>
  );
}

interface PendingWorkRow {
  label: string;
  count: number | undefined;
  failed: boolean;
  href: string;
  linkText: string;
}

/** 처리 대기 업무 표입니다. 건수는 서버 현재 총건수이며, 실패한 행만 인라인으로 표시합니다. */
function AdminDashboardPendingSection({ rows }: { rows: PendingWorkRow[] }) {
  const hasFailure = rows.some((row) => row.failed);
  return (
    <AdminPanel
      title="처리 대기 업무"
      description="현재 전체 대기 건수(차트 집계 범위와 무관)"
      className="mb-16"
      bodyClassName="overflow-x-auto"
    >
      {hasFailure ? (
        <p className="mx-24 mt-16 text-body-s text-danger">
          일부 대기 건수를 불러오지 못했습니다. 권한과 API 연결을 확인해 주세요.
        </p>
      ) : null}
      <table
        aria-label="처리 대기 업무 목록"
        className="mt-16 w-full min-w-600 border-collapse text-left text-body-s"
      >
        <thead className="bg-surface text-label-s text-text-2">
          <tr>
            <th scope="col" className="px-24 py-10 font-medium">
              업무
            </th>
            <th scope="col" className="w-120 px-12 py-10 text-right font-medium">
              건수
            </th>
            <th scope="col" className="px-12 py-10 text-left font-medium">
              바로가기
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-t border-line">
              <td className="px-24 py-10">{row.label}</td>
              <td className="w-120 px-12 py-10 text-right">
                {row.failed
                  ? '불러오지 못함'
                  : row.count === undefined
                    ? '—'
                    : `${row.count.toLocaleString('ko-KR')}건`}
              </td>
              <td className="px-12 py-10 text-left">
                <Link to={row.href} className="text-primary underline">
                  {row.linkText}
                  <span aria-hidden="true"> →</span>
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </AdminPanel>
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
      description={`${summary.isPartial ? `첫 ${summary.collectedCount.toLocaleString('ko-KR')}개 조회분 · ` : ''}재고 부족: 판매 중 상품의 옵션 하나라도 재고 ${lowStock.thresholdQuantity}개 이하(재고 0 옵션 제외)`}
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
  const [selectedChartDays, setSelectedChartDays] =
    useState<DashboardBreakdownDays>(DASHBOARD_CHART_DAYS);
  const summaryQuery = useQuery({
    queryKey: DASHBOARD_SUMMARY_QUERY_KEY(selectedPeriod),
    queryFn: ({ signal }) => loadAdminDashboardSummary(selectedPeriod, signal),
  });
  const orderQuery = useQuery({
    queryKey: DASHBOARD_ORDER_SNAPSHOT_QUERY_KEY,
    queryFn: ({ signal }) => loadDashboardOrderSnapshot(DASHBOARD_CHART_DAYS, signal),
  });
  // 30일 집계는 선택했을 때만 가져옵니다. 14일 선택은 기본 집계를 재사용합니다.
  const breakdownQuery = useQuery({
    queryKey: DASHBOARD_ORDER_BREAKDOWN_QUERY_KEY(30),
    queryFn: ({ signal }) => loadDashboardOrderSnapshot(30, signal),
    enabled: selectedChartDays === 30,
  });
  const cancelRequestedQuery = useQuery({
    queryKey: [...DASHBOARD_PENDING_ORDER_QUERY_KEY, 'CANCEL_REQUESTED'],
    queryFn: ({ signal }) => loadPendingOrderCount('CANCEL_REQUESTED', signal),
  });
  const paidPendingQuery = useQuery({
    queryKey: [...DASHBOARD_PENDING_ORDER_QUERY_KEY, 'PAID'],
    queryFn: ({ signal }) => loadPendingOrderCount('PAID', signal),
  });
  const productQuery = useQuery({
    queryKey: DASHBOARD_PRODUCT_SUMMARY_QUERY_KEY,
    queryFn: ({ signal }) => loadDashboardProductSummary(signal),
  });

  const periodLabel =
    ADMIN_DASHBOARD_PERIOD_OPTIONS.find((option) => option.value === selectedPeriod)?.label ??
    '최근 7일';
  const periodStartLabel = summaryQuery.data?.from
    ? formatDashboardDateTime(summaryQuery.data.from)
    : '—';

  const breakdownQueryState =
    selectedChartDays === 30
      ? {
          snapshot: breakdownQuery.data,
          isLoading: breakdownQuery.isPending,
          isError: breakdownQuery.isError,
          onRetry: () => void breakdownQuery.refetch(),
        }
      : {
          snapshot: orderQuery.data,
          isLoading: orderQuery.isPending,
          isError: orderQuery.isError,
          onRetry: () => void orderQuery.refetch(),
        };

  const pendingRows: PendingWorkRow[] = [
    {
      label: '대기 문의',
      count: summaryQuery.data?.pendingInquiryCount ?? undefined,
      failed: false,
      href: '/content/inquiries',
      linkText: '문의 목록 보기',
    },
    {
      label: '취소 요청 주문',
      count: cancelRequestedQuery.data,
      failed: cancelRequestedQuery.isError,
      href: '/orders',
      linkText: '취소 요청 주문 보기',
    },
    {
      label: '발송 준비 대기 주문',
      count: paidPendingQuery.data,
      failed: paidPendingQuery.isError,
      href: '/orders',
      linkText: '발송 준비 주문 보기',
    },
  ];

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
      <AdminDashboardPendingSection rows={pendingRows} />
      <AdminDashboardDailySection
        snapshot={orderQuery.data}
        isLoading={orderQuery.isPending}
        isError={orderQuery.isError}
        onRetry={() => void orderQuery.refetch()}
      />
      <AdminDashboardBreakdownSection
        days={selectedChartDays}
        onDaysChange={setSelectedChartDays}
        snapshot={breakdownQueryState.snapshot}
        isLoading={breakdownQueryState.isLoading}
        isError={breakdownQueryState.isError}
        onRetry={breakdownQueryState.onRetry}
      />
      <div className="mt-16">
        <AdminDashboardRecentOrdersSection
          snapshot={orderQuery.data}
          isLoading={orderQuery.isPending}
          isError={orderQuery.isError}
          onRetry={() => void orderQuery.refetch()}
        />
      </div>
      <AdminDashboardProductSection
        summary={productQuery.data}
        isLoading={productQuery.isPending}
        isError={productQuery.isError}
        onRetry={() => void productQuery.refetch()}
      />
    </section>
  );
}
