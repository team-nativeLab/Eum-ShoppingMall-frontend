import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type {
  AdminMemberDetailDto,
  AdminOrderDetailDto,
  AdminShippingPolicy,
} from '@eum/api/types';
import { AdminMemberDetailPage } from './AdminMemberDetailPage';
import { AdminOrderDetailPage } from './AdminOrderDetailPage';
import { AdminCouponsPage } from './AdminCouponsPage';
import { AdminSettingsPage } from './AdminSettingsPage';
import { AdminWithdrawnMemberDetailPage } from './AdminWithdrawnMemberDetailPage';

const mocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const shippingPolicy: AdminShippingPolicy = {
  shippingFee: 3000,
  freeShippingThreshold: 50000,
  remoteAreaFeeEnabled: true,
  jejuExtraFee: 5000,
  islandExtraFee: 7000,
  islandZipRanges: '',
  returnShippingFee: 6000,
  exchangeShippingFee: 6000,
  combineReturnShipping: true,
  updatedAt: '2026-10-01T00:00:00.000Z',
};
const member: AdminMemberDetailDto = {
  id: 'member-1',
  name: '테스트 회원',
  email: 'member@example.test',
  phone: null,
  role: 'USER',
  status: 'ACTIVE',
  createdAt: '2026-01-01T00:00:00.000Z',
  recentOrders: [],
};
const order: AdminOrderDetailDto = {
  id: 'order-1',
  orderNo: 'ORDER-1',
  memberId: 'member-1',
  status: 'PAID',
  orderName: '안전모',
  totalAmount: 12000,
  createdAt: '2026-10-14T12:00:00.000Z',
  items: [
    { id: 'item-1', productName: '안전모', orderPrice: 12000, quantity: 1, status: 'ORDERED' },
  ],
};

function renderRoute(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/settings', element: <AdminSettingsPage /> },
      { path: '/members/:memberId', element: <AdminMemberDetailPage /> },
      { path: '/members/withdrawn/:memberId', element: <AdminWithdrawnMemberDetailPage /> },
      { path: '/orders/:orderId', element: <AdminOrderDetailPage /> },
      { path: '/coupons', element: <AdminCouponsPage /> },
    ],
    { initialEntries: [path] },
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe('Admin real API 경계', () => {
  it('배송 정책 서버 필드를 불러와 수정 저장한다', async () => {
    const adminGet = vi.fn().mockResolvedValue(shippingPolicy);
    const saveAdmin = vi.fn().mockImplementation(async (input: AdminShippingPolicy) => input);
    mocks.getShopApi.mockResolvedValue({ shippingPolicy: { adminGet, saveAdmin } });
    const user = userEvent.setup();
    renderRoute('/settings');

    await screen.findByDisplayValue('3000');
    await user.clear(screen.getByLabelText('기본 배송비(원)'));
    await user.type(screen.getByLabelText('기본 배송비(원)'), '4000');
    await user.click(screen.getByRole('button', { name: '배송 정책 저장' }));

    await waitFor(() =>
      expect(saveAdmin).toHaveBeenCalledWith(expect.objectContaining({ shippingFee: 4000 })),
    );
  });

  it('서버 회원 상세 DTO를 표시하고 미제공 연락처를 렌더링하지 않는다', async () => {
    const getById = vi.fn().mockResolvedValue(member);
    mocks.getShopApi.mockResolvedValue({ adminMembers: { getById } });
    renderRoute('/members/member-1');

    expect(await screen.findByRole('heading', { name: '테스트 회원' })).toBeInTheDocument();
    expect(screen.getByText('member@example.test')).toBeInTheDocument();
    expect(screen.queryByText('연락처 미제공')).not.toBeInTheDocument();
    expect(getById).toHaveBeenCalledWith('member-1', expect.anything());
  });

  it('서버 주문 상세 DTO의 제공 필드만 표시하고 상태 변경을 노출하지 않는다', async () => {
    const getById = vi.fn().mockResolvedValue(order);
    mocks.getShopApi.mockResolvedValue({ adminOrders: { getById } });
    renderRoute('/orders/order-1');

    expect(await screen.findByText('ORDER-1')).toBeInTheDocument();
    expect(screen.getByText('안전모')).toBeInTheDocument();
    expect(getById).toHaveBeenCalledWith('order-1', expect.anything());
    expect(screen.queryByRole('button', { name: /상태 저장|송장 저장/ })).not.toBeInTheDocument();
  });

  it('쿠폰 저장 API 미지원 안내를 표시한다', () => {
    const couponRouter = renderRoute('/coupons');
    expect(
      screen.getByText(/쿠폰 생성·수정·발급 API와 운영 정책이 확정되지 않아 사용할 수 없습니다/),
    ).toBeInTheDocument();
    expect(mocks.getShopApi).not.toHaveBeenCalled();
    couponRouter.dispose();
  });

  it('탈퇴 회원 상세 API 미지원 안내를 표시하고 회원 데이터를 요청하지 않는다', async () => {
    mocks.getShopApi.mockClear();
    renderRoute('/members/withdrawn/member-1');

    expect(
      await screen.findByText(/탈퇴 회원 상세 조회는 서버 API에서 지원하지 않습니다/),
    ).toBeInTheDocument();
    expect(mocks.getShopApi).not.toHaveBeenCalled();
  });
});
