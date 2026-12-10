import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { AdminOrderSummaryDto } from '@eum/api/types';
import { AdminOrdersPage } from './AdminOrdersPage';

const apiMocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));

const order: AdminOrderSummaryDto = {
  id: 'order-1',
  orderNo: 'ORDER-2026-001',
  memberId: 'member-1',
  status: 'PAID',
  orderName: '안전모 외 1건',
  totalAmount: 12000,
  createdAt: '2026-10-14T12:00:00.000Z',
};

function renderOrdersPage() {
  const router = createMemoryRouter(
    [
      { path: '/orders', element: <AdminOrdersPage /> },
      { path: '/orders/:orderId', element: <h1>주문 상세</h1> },
    ],
    { initialEntries: ['/orders'] },
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe('AdminOrdersPage real API 계약', () => {
  it('서버 주문 DTO를 표시하고 목록에는 일괄 송장 등록 컨트롤을 두지 않는다', async () => {
    const list = vi.fn().mockResolvedValue({ content: [order], totalElements: 1, totalPages: 1 });
    apiMocks.getShopApi.mockResolvedValue({ adminOrders: { list } });

    renderOrdersPage();

    expect(await screen.findByText('ORDER-2026-001')).toBeInTheDocument();
    expect(screen.getByText('안전모 외 1건')).toBeInTheDocument();
    expect(screen.getAllByText('결제 완료').length).toBeGreaterThan(1);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '선택 주문 송장 등록' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '상세' })).toHaveAttribute('href', '/orders/order-1');
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ page: 0, size: 20 }),
      expect.anything(),
    );
  });

  it('주문번호·상태 검색을 서버 요청에 전달하고 상세 링크를 연다', async () => {
    const list = vi.fn().mockResolvedValue({ content: [order], totalElements: 1, totalPages: 1 });
    apiMocks.getShopApi.mockResolvedValue({ adminOrders: { list } });
    const user = userEvent.setup();
    const router = renderOrdersPage();

    await screen.findByText('ORDER-2026-001');
    await user.type(screen.getByPlaceholderText('주문번호 검색'), 'ORDER-2026');
    await user.click(screen.getByRole('button', { name: '검색' }));
    await user.selectOptions(screen.getByLabelText('주문 상태'), 'PAID');

    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        expect.objectContaining({ orderNo: 'ORDER-2026', status: 'PAID' }),
        expect.anything(),
      ),
    );
    await user.click(screen.getByRole('link', { name: '상세' }));
    expect(await screen.findByRole('heading', { name: '주문 상세' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/orders/order-1');
  });
});
