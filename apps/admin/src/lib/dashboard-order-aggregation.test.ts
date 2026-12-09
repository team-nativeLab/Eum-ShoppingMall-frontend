import { describe, expect, it, vi } from 'vitest';
import type { AdminApiPage, AdminOrderSummaryDto } from '@eum/api/types';
import {
  buildDailyOrderSeries,
  buildDashboardOrderSnapshot,
  collectDashboardOrders,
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
