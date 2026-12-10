import { describe, expect, it, vi } from 'vitest';
import type { AdminApiPage, AdminOrderSummaryDto } from '@eum/api/types';
import {
  buildDailyOrderSeries,
  buildDashboardOrderSnapshot,
  buildHourlyDistribution,
  buildStatusDistribution,
  collectDashboardOrders,
  DASHBOARD_CHART_DAYS,
  DASHBOARD_ORDER_STATUS_ORDER,
  DASHBOARD_UNKNOWN_STATUS,
  getDashboardWindowStart,
  pickRecentOrders,
} from './dashboard-order-aggregation';

// 로컬 시각 기준 고정 시점(TZ와 무관하게 같은 날짜 키를 만들기 위해 local Date 생성자를 씁니다).
const NOW = new Date(2026, 11, 10, 15, 0);

function order(
  id: number,
  createdAt: Date | string,
  overrides: Partial<AdminOrderSummaryDto> = {},
): AdminOrderSummaryDto {
  return {
    id: String(id),
    orderNo: `ORD-${id}`,
    memberId: '1',
    status: 'PAID',
    orderName: '테스트 주문',
    totalAmount: 1000,
    createdAt: typeof createdAt === 'string' ? createdAt : createdAt.toISOString(),
    paidAt: null,
    ...overrides,
  };
}

function daysAgo(days: number, hour = 10): Date {
  return new Date(2026, 11, 10 - days, hour);
}

function page(
  content: AdminOrderSummaryDto[],
  pageIndex: number,
  totalPages: number,
): AdminApiPage<AdminOrderSummaryDto> {
  return { content, page: pageIndex, size: 100, totalElements: totalPages * 100, totalPages };
}

describe('buildDailyOrderSeries', () => {
  it('returns 14 local days ending today and fills empty days with zero', () => {
    const series = buildDailyOrderSeries([order(1, daysAgo(0))], NOW);

    expect(series).toHaveLength(14);
    expect(series[0]?.date).toEqual(new Date(2026, 11, -3));
    expect(series[13]?.date).toEqual(new Date(2026, 11, 10));
    expect(series.filter((point) => point.orderCount === 0)).toHaveLength(13);
    expect(series[13]?.orderCount).toBe(1);
  });

  it('counts every order regardless of status but sums amounts only for paid-or-later statuses', () => {
    const series = buildDailyOrderSeries(
      [
        order(1, daysAgo(1), { status: 'PAID', totalAmount: 10000 }),
        order(2, daysAgo(1), { status: 'PREPARING', totalAmount: 20000 }),
        order(3, daysAgo(1), { status: 'SHIPPED', totalAmount: 30000 }),
        order(4, daysAgo(1), { status: 'DELIVERED', totalAmount: 40000 }),
        order(5, daysAgo(1), { status: 'PENDING', totalAmount: 500000 }),
        order(6, daysAgo(1), { status: 'WAITING_DEPOSIT', totalAmount: 600000 }),
        order(7, daysAgo(1), { status: 'CANCEL_REQUESTED', totalAmount: 700000 }),
        order(8, daysAgo(1), { status: 'CANCELED', totalAmount: 800000 }),
      ],
      NOW,
    );

    const yesterday = series[12];
    expect(yesterday?.orderCount).toBe(8);
    expect(yesterday?.paidAmount).toBe(100000);
  });

  it('ignores orders outside the 14-day window and orders with invalid dates', () => {
    const series = buildDailyOrderSeries(
      [order(1, daysAgo(14)), order(2, 'not-a-date'), order(3, daysAgo(13))],
      NOW,
    );

    expect(series.reduce((sum, point) => sum + point.orderCount, 0)).toBe(1);
    expect(series[0]?.orderCount).toBe(1);
  });
});

describe('collectDashboardOrders', () => {
  it('stops at the first order older than the window start', async () => {
    const inWindow = Array.from({ length: 10 }, (_, index) => order(100 - index, daysAgo(1)));
    const fetchPage = vi
      .fn<(page: number) => Promise<AdminApiPage<AdminOrderSummaryDto>>>()
      .mockResolvedValueOnce(
        page([...inWindow, order(2, daysAgo(20)), order(1, daysAgo(30))], 0, 5),
      );

    const collection = await collectDashboardOrders(fetchPage, getDashboardWindowStart(NOW), 20);

    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(collection.windowOrders).toHaveLength(10);
    expect(collection.newestOrders).toHaveLength(10);
    expect(collection.isPartial).toBe(false);
  });

  it('marks the result as partial when the page cap is reached while still inside the window', async () => {
    const fetchPage = vi.fn(async (pageIndex: number) =>
      page([order(1000 - pageIndex, daysAgo(1))], pageIndex, 50),
    );

    const collection = await collectDashboardOrders(fetchPage, getDashboardWindowStart(NOW), 3);

    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(collection.scannedPageCount).toBe(3);
    expect(collection.windowOrders).toHaveLength(3);
    expect(collection.isPartial).toBe(true);
    const snapshot = buildDashboardOrderSnapshot(collection, NOW);
    expect(snapshot.isPartial).toBe(true);
    expect(snapshot.collectedOrderCount).toBe(3);
  });

  it('is complete when the last page is reached even if the cap was not', async () => {
    const fetchPage = vi.fn(async () => page([order(1, daysAgo(1))], 0, 1));

    const collection = await collectDashboardOrders(fetchPage, getDashboardWindowStart(NOW), 20);

    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(collection.isPartial).toBe(false);
  });
});

describe('pickRecentOrders', () => {
  it('returns the 10 newest orders even when they are older than the chart window', () => {
    const orders = Array.from({ length: 12 }, (_, index) => order(index + 1, daysAgo(30 + index)));

    const recent = pickRecentOrders(orders);

    expect(recent).toHaveLength(10);
    expect(recent[0]?.id).toBe('1');
    expect(recent[9]?.id).toBe('10');
  });
});

describe('dashboard window and day-count options', () => {
  it('keeps the 14-day default when days is omitted', () => {
    expect(DASHBOARD_CHART_DAYS).toBe(14);
    expect(buildDailyOrderSeries([], NOW)).toHaveLength(14);
    expect(getDashboardWindowStart(NOW)).toEqual(new Date(2026, 11, 10 - 13));
  });

  it('builds a 30-entry series whose first day is 29 days before today', () => {
    const series = buildDailyOrderSeries([], NOW, 30);

    expect(series).toHaveLength(30);
    expect(series[0]?.dateKey).toBe('2026-11-11');
    expect(series[29]?.dateKey).toBe('2026-12-10');
  });

  it('includes an order at the exact local window start and excludes one just before it', () => {
    const windowStart = getDashboardWindowStart(NOW, 30);
    const justBefore = new Date(windowStart.getTime() - 1);
    const series = buildDailyOrderSeries(
      [order(1, windowStart, { totalAmount: 500 }), order(2, justBefore)],
      NOW,
      30,
    );

    expect(series[0]?.orderCount).toBe(1);
    expect(series[0]?.paidAmount).toBe(500);
    expect(series.reduce((sum, point) => sum + point.orderCount, 0)).toBe(1);
  });

  it('caps the 14-day snapshot at 14 days even when the collection was gathered for 30 days', () => {
    const collection = {
      windowOrders: [order(1, daysAgo(20)), order(2, daysAgo(5)), order(3, daysAgo(0))],
      newestOrders: [order(3, daysAgo(0)), order(2, daysAgo(5)), order(1, daysAgo(20))],
      scannedPageCount: 1,
      isPartial: false,
    };

    const snapshot = buildDashboardOrderSnapshot(collection, NOW, 14);

    expect(snapshot.days).toBe(14);
    expect(snapshot.series).toHaveLength(14);
    expect(snapshot.collectedOrderCount).toBe(2);
    expect(snapshot.statusDistribution.reduce((sum, row) => sum + row.count, 0)).toBe(2);
  });

  it('passes days through to the daily series and keeps the partial flag for 30 days', () => {
    const collection = {
      windowOrders: [order(1, daysAgo(25)), order(2, daysAgo(2))],
      newestOrders: [order(2, daysAgo(2))],
      scannedPageCount: 20,
      isPartial: true,
    };

    const snapshot = buildDashboardOrderSnapshot(collection, NOW, 30);

    expect(snapshot.days).toBe(30);
    expect(snapshot.series).toHaveLength(30);
    expect(snapshot.collectedOrderCount).toBe(2);
    expect(snapshot.isPartial).toBe(true);
  });
});

describe('buildStatusDistribution', () => {
  it('returns every status in the fixed order and sums to the order count', () => {
    const orders = [
      order(1, daysAgo(1), { status: 'PAID' }),
      order(2, daysAgo(1), { status: 'PAID' }),
      order(3, daysAgo(2), { status: 'CANCEL_REQUESTED' }),
      order(4, daysAgo(3), { status: 'DELIVERED' }),
    ];

    const distribution = buildStatusDistribution(orders);

    expect(distribution.map((row) => row.status)).toEqual([
      ...DASHBOARD_ORDER_STATUS_ORDER,
      DASHBOARD_UNKNOWN_STATUS,
    ]);
    expect(distribution.reduce((sum, row) => sum + row.count, 0)).toBe(orders.length);
    expect(distribution.find((row) => row.status === 'PAID')).toMatchObject({
      count: 2,
      ratio: 0.5,
    });
    expect(distribution.find((row) => row.status === 'EXPIRED')).toMatchObject({
      count: 0,
      ratio: 0,
    });
  });

  it('keeps every ratio at 0 without NaN when there are no orders', () => {
    const distribution = buildStatusDistribution([]);

    expect(distribution).toHaveLength(DASHBOARD_ORDER_STATUS_ORDER.length + 1);
    for (const row of distribution) {
      expect(row.count).toBe(0);
      expect(Number.isNaN(row.ratio)).toBe(false);
      expect(row.ratio).toBe(0);
    }
  });
});

describe('buildHourlyDistribution', () => {
  it('always returns 24 buckets, including zero-count hours', () => {
    const distribution = buildHourlyDistribution([]);

    expect(distribution).toHaveLength(24);
    expect(distribution.map((bucket) => bucket.hour)).toEqual(
      Array.from({ length: 24 }, (_, hour) => hour),
    );
    expect(distribution.every((bucket) => bucket.count === 0)).toBe(true);
  });

  it('places local midnight in hour 0 and 23:59:59.999 in hour 23', () => {
    const midnight = new Date(2026, 11, 10, 0, 0, 0, 0);
    const lastMoment = new Date(2026, 11, 10, 23, 59, 59, 999);
    const distribution = buildHourlyDistribution([
      order(1, midnight),
      order(2, lastMoment),
      order(3, new Date(2026, 11, 10, 14, 30)),
    ]);

    expect(distribution[0]?.count).toBe(1);
    expect(distribution[14]?.count).toBe(1);
    expect(distribution[23]?.count).toBe(1);
    expect(distribution.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(3);
  });
});

describe('buildStatusDistribution unknown statuses', () => {
  it('counts a status outside the enum in the total and the ratio denominator', () => {
    const orders = [
      order(1, daysAgo(1), { status: 'PAID' }),
      order(2, daysAgo(1), { status: 'NEW_SERVER_STATUS' as AdminOrderSummaryDto['status'] }),
    ];

    const distribution = buildStatusDistribution(orders);
    const unknownRow = distribution.find((row) => row.status === DASHBOARD_UNKNOWN_STATUS);

    expect(unknownRow).toMatchObject({ count: 1, ratio: 0.5 });
    expect(distribution.reduce((sum, row) => sum + row.count, 0)).toBe(orders.length);
    expect(distribution.find((row) => row.status === 'PAID')).toMatchObject({
      count: 1,
      ratio: 0.5,
    });
  });
});
