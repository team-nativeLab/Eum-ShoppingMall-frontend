import type { AdminApiPage, AdminOrderApiStatus, AdminOrderSummaryDto } from '@eum/api/types';

/** 대시보드 그래프가 보는 기간(오늘 포함 일수). 상단 카드의 기간 선택과 무관하게 고정합니다. */
export const DASHBOARD_CHART_DAYS = 14;
/** 최근 주문 패널에 보여 줄 최신 주문 수. */
export const DASHBOARD_RECENT_ORDER_LIMIT = 10;
/** 서버 주문 목록 OpenAPI에 최대 size가 명시되어 있지 않아, 기본값(20)보다 큰 100으로 요청합니다. */
export const DASHBOARD_ORDER_PAGE_SIZE = 100;
/** 한 번의 대시보드 집계가 가져오는 최대 페이지 수. 넘으면 부분 결과로 표시합니다. */
export const DASHBOARD_ORDER_MAX_PAGES = 20;
/** 결제 완료 이후 상태(결제 금액을 합산하는 상태). CANCEL_REQUESTED·CANCELED·EXPIRED 등은 제외합니다. */
export const DASHBOARD_PAID_AMOUNT_STATUSES: readonly AdminOrderApiStatus[] = [
  'PAID',
  'PREPARING',
  'SHIPPED',
  'DELIVERED',
];
/** 상태 분포 그래프의 고정 표시 순서(서버 enum 순서와 같습니다). */
export const DASHBOARD_ORDER_STATUS_ORDER: readonly AdminOrderApiStatus[] = [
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
];
/** 상태 분포·시간대 패널에서 고를 수 있는 기간(일). 일별 그래프는 항상 DASHBOARD_CHART_DAYS입니다. */
export const DASHBOARD_BREAKDOWN_DAY_OPTIONS = [14, 30] as const;
export type DashboardBreakdownDays = (typeof DASHBOARD_BREAKDOWN_DAY_OPTIONS)[number];

const PAID_AMOUNT_STATUS_SET = new Set<AdminOrderApiStatus>(DASHBOARD_PAID_AMOUNT_STATUSES);

export interface DashboardDailyPoint {
  dateKey: string;
  date: Date;
  orderCount: number;
  paidAmount: number;
}

export interface DashboardOrderCollection {
  /** 14일 시작 시점 이후에 생성된 주문(그래프 집계 대상). */
  windowOrders: AdminOrderSummaryDto[];
  /** 서버 정렬(id DESC) 순서대로 앞에서부터 모은 최신 주문 후보. */
  newestOrders: AdminOrderSummaryDto[];
  scannedPageCount: number;
  /** 상한에 걸려 14일 범위 끝까지 확인하지 못했으면 true. */
  isPartial: boolean;
}

/** 열거되지 않은 주문 상태를 모으는 버킷 이름입니다. */
export const DASHBOARD_UNKNOWN_STATUS = 'UNKNOWN' as const;

export interface DashboardStatusCount {
  status: AdminOrderApiStatus | typeof DASHBOARD_UNKNOWN_STATUS;
  count: number;
  /** 전체 건수 대비 비율(0~1). 전체가 0건이면 0입니다. */
  ratio: number;
}

export interface DashboardHourlyCount {
  /** 로컬 시각 기준 0–23시. */
  hour: number;
  count: number;
}

export interface DashboardOrderSnapshot {
  /** 집계한 기간(일). 일별 그래프 길이와 같습니다. */
  days: number;
  series: DashboardDailyPoint[];
  recentOrders: AdminOrderSummaryDto[];
  /** 집계 기간 안의 주문 수(상태와 무관). */
  collectedOrderCount: number;
  statusDistribution: DashboardStatusCount[];
  hourlyDistribution: DashboardHourlyCount[];
  isPartial: boolean;
}

/** Date를 브라우저 로컬 날짜 키(YYYY-MM-DD)로 바꿉니다. */
export function toDashboardDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** 오늘 포함 days일 중 가장 이른 날의 로컬 자정을 돌려줍니다. */
export function getDashboardWindowStart(now: Date, days: number = DASHBOARD_CHART_DAYS): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
}

/**
 * 일별 집계입니다. 주문이 없는 날도 0으로 채워 항상 days개를 반환합니다.
 * 건수는 상태와 무관한 전체 주문 수, 금액은 결제 완료 이후 상태 주문의 totalAmount 합계입니다.
 */
export function buildDailyOrderSeries(
  orders: readonly AdminOrderSummaryDto[],
  now: Date,
  days: number = DASHBOARD_CHART_DAYS,
): DashboardDailyPoint[] {
  const windowStart = getDashboardWindowStart(now, days);
  const series: DashboardDailyPoint[] = Array.from({ length: days }, (_, index) => {
    const date = new Date(
      windowStart.getFullYear(),
      windowStart.getMonth(),
      windowStart.getDate() + index,
    );
    return { dateKey: toDashboardDateKey(date), date, orderCount: 0, paidAmount: 0 };
  });
  const pointByDateKey = new Map(series.map((point) => [point.dateKey, point] as const));

  for (const order of orders) {
    const createdAt = new Date(order.createdAt);
    if (Number.isNaN(createdAt.getTime())) continue;
    const point = pointByDateKey.get(toDashboardDateKey(createdAt));
    if (!point) continue;
    point.orderCount += 1;
    if (PAID_AMOUNT_STATUS_SET.has(order.status)) point.paidAmount += order.totalAmount;
  }
  return series;
}

/**
 * 주문 목록 페이지를 순회해 14일 집계 대상과 최신 주문 후보를 모읍니다.
 * 서버 정렬이 id DESC라 생성 시각도 내림차순이라고 가정하고, 14일 시작 이전 주문이 나오면 그래프 수집을 멈춥니다.
 * 상한에 걸려 멈추면 isPartial이 true이며, 호출자는 부분 결과임을 화면에 알려야 합니다.
 */
export async function collectDashboardOrders(
  fetchPage: (page: number) => Promise<AdminApiPage<AdminOrderSummaryDto>>,
  windowStart: Date,
  maxPages: number = DASHBOARD_ORDER_MAX_PAGES,
): Promise<DashboardOrderCollection> {
  const windowStartTime = windowStart.getTime();
  const windowOrders: AdminOrderSummaryDto[] = [];
  const newestOrders: AdminOrderSummaryDto[] = [];
  let reachedWindowStart = false;
  let hasNextPage = false;
  let scannedPageCount = 0;

  for (let page = 0; page < maxPages; page += 1) {
    const pageResult = await fetchPage(page);
    scannedPageCount = page + 1;
    for (const order of pageResult.content) {
      const createdAtTime = Date.parse(order.createdAt);
      if (Number.isNaN(createdAtTime)) continue;
      if (newestOrders.length < DASHBOARD_RECENT_ORDER_LIMIT) newestOrders.push(order);
      if (createdAtTime < windowStartTime) {
        reachedWindowStart = true;
      } else {
        windowOrders.push(order);
      }
    }
    hasNextPage = page + 1 < pageResult.totalPages;
    const isChartComplete = reachedWindowStart || !hasNextPage;
    const isRecentComplete = newestOrders.length >= DASHBOARD_RECENT_ORDER_LIMIT || !hasNextPage;
    if (isChartComplete && isRecentComplete) break;
  }

  return {
    windowOrders,
    newestOrders,
    scannedPageCount,
    isPartial: !(reachedWindowStart || !hasNextPage),
  };
}

/** 최신 주문 후보를 생성 시각 내림차순으로 정렬해 앞의 N건만 남깁니다. */
export function pickRecentOrders(
  orders: readonly AdminOrderSummaryDto[],
  limit: number = DASHBOARD_RECENT_ORDER_LIMIT,
): AdminOrderSummaryDto[] {
  return [...orders]
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))
    .slice(0, limit);
}

/**
 * 주문 상태별 건수를 DASHBOARD_ORDER_STATUS_ORDER 순서로 돌려주고, 마지막에 열거되지 않은 상태 버킷을 붙입니다.
 * 전체 건수(비율 분모)는 모든 주문 수이므로, 열거되지 않은 상태도 합계와 빈 상태 판정에 포함됩니다.
 * 전체가 0건이면 비율은 모두 0이며, 비율 계산에서 0으로 나누지 않습니다.
 */
export function buildStatusDistribution(
  orders: readonly AdminOrderSummaryDto[],
): DashboardStatusCount[] {
  const knownStatuses = new Set<string>(DASHBOARD_ORDER_STATUS_ORDER);
  const counts = new Map<AdminOrderApiStatus, number>(
    DASHBOARD_ORDER_STATUS_ORDER.map((status) => [status, 0] as const),
  );
  let unknownCount = 0;
  for (const order of orders) {
    if (knownStatuses.has(order.status)) {
      counts.set(order.status, (counts.get(order.status) ?? 0) + 1);
    } else {
      unknownCount += 1;
    }
  }
  const total = orders.length;
  const toRatio = (count: number) => (total === 0 ? 0 : count / total);
  const rows: DashboardStatusCount[] = DASHBOARD_ORDER_STATUS_ORDER.map((status) => {
    const count = counts.get(status) ?? 0;
    return { status, count, ratio: toRatio(count) };
  });
  rows.push({
    status: DASHBOARD_UNKNOWN_STATUS,
    count: unknownCount,
    ratio: toRatio(unknownCount),
  });
  return rows;
}

/**
 * 로컬 시각 기준 0–23시 24칸 건수를 만듭니다. 주문이 없는 시간대도 0으로 포함합니다.
 * 날짜 경계는 호출 전에 기간으로 거른 주문에만 적용합니다.
 */
export function buildHourlyDistribution(
  orders: readonly AdminOrderSummaryDto[],
): DashboardHourlyCount[] {
  const counts = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  for (const order of orders) {
    const createdAt = new Date(order.createdAt);
    if (Number.isNaN(createdAt.getTime())) continue;
    const bucket = counts[createdAt.getHours()];
    if (bucket) bucket.count += 1;
  }
  return counts;
}

/** 수집 결과를 화면이 쓰는 그래프 데이터와 최근 주문 목록으로 바꿉니다. */
export function buildDashboardOrderSnapshot(
  collection: DashboardOrderCollection,
  now: Date,
  days: number = DASHBOARD_CHART_DAYS,
): DashboardOrderSnapshot {
  // 수집이 더 긴 기간으로 되어 있어도 요청한 기간 밖 주문은 집계에서 뺍니다.
  const windowStartTime = getDashboardWindowStart(now, days).getTime();
  const windowOrders = collection.windowOrders.filter(
    (order) => Date.parse(order.createdAt) >= windowStartTime,
  );
  return {
    days,
    series: buildDailyOrderSeries(windowOrders, now, days),
    recentOrders: pickRecentOrders(collection.newestOrders),
    collectedOrderCount: windowOrders.length,
    statusDistribution: buildStatusDistribution(windowOrders),
    hourlyDistribution: buildHourlyDistribution(windowOrders),
    isPartial: collection.isPartial,
  };
}
