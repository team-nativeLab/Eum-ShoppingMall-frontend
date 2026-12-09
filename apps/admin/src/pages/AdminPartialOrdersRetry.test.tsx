import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { AdminDashboardSummary } from '@eum/api/types';
import { AdminDashboardPage } from './AdminDashboardPage';

const mocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const summary: AdminDashboardSummary = {
  period: 'WEEK',
  from: '2026-11-23T00:00:00.000Z',
  paidOrderCount: 7,
  salesAmount: 245000,
  newMemberCount: 3,
  pendingInquiryCount: 2,
  pendingQuoteCount: 0,
};

/** 주문·상품 집계는 이 테스트의 대상이 아니므로 빈 목록을 돌려줍니다. */
function apiWithSummary(getAdminSummary: ReturnType<typeof vi.fn>) {
  return {
    dashboard: { getAdminSummary },
    adminOrders: {
      list: vi
        .fn()
        .mockResolvedValue({ content: [], page: 0, size: 100, totalElements: 0, totalPages: 0 }),
    },
    products: {
      adminPage: vi.fn().mockResolvedValue({ items: [], page: 1, pageSize: 100, totalCount: 0 }),
    },
  };
}

function renderDashboard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Admin 대시보드 real API 계약', () => {
  it('서버 대시보드 요약값을 읽고 표시한다', async () => {
    const getAdminSummary = vi.fn().mockResolvedValue(summary);
    mocks.getShopApi.mockResolvedValue(apiWithSummary(getAdminSummary));

    renderDashboard();

    expect(await screen.findByText('7')).toBeInTheDocument();
    expect(screen.getByText('₩245,000')).toBeInTheDocument();
    expect(getAdminSummary).toHaveBeenCalledWith('WEEK', expect.anything());
  });

  it('조회 기간 변경을 실제 대시보드 요약 API에 전달한다', async () => {
    const getAdminSummary = vi.fn().mockImplementation(async (period: 'WEEK' | 'MONTH') => ({
      ...summary,
      period,
      from: period === 'MONTH' ? '2026-11-01T00:00:00.000Z' : summary.from,
    }));
    mocks.getShopApi.mockResolvedValue(apiWithSummary(getAdminSummary));
    const user = userEvent.setup();
    renderDashboard();

    await screen.findByText('7');
    await user.selectOptions(screen.getByLabelText('조회 기간'), 'MONTH');

    await waitFor(() =>
      expect(getAdminSummary).toHaveBeenLastCalledWith('MONTH', expect.anything()),
    );
  });

  it('서버 조회 실패 시 오류와 재시도 동작을 제공한다', async () => {
    const getAdminSummary = vi
      .fn()
      .mockRejectedValueOnce(new Error('대시보드 조회 실패'))
      .mockResolvedValue(summary);
    mocks.getShopApi.mockResolvedValue(apiWithSummary(getAdminSummary));
    const user = userEvent.setup();
    renderDashboard();

    expect(
      await screen.findByRole('heading', { name: '정보를 불러오지 못했습니다' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }));
    expect(await screen.findByText('7')).toBeInTheDocument();
    expect(getAdminSummary).toHaveBeenCalledTimes(2);
  });
});
