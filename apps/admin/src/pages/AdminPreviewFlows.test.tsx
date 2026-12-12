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

  it('서버 주문 상세 DTO의 제공 필드만 표시하고 다음 단계 버튼만 노출한다', async () => {
    const getById = vi.fn().mockResolvedValue(order);
    mocks.getShopApi.mockResolvedValue({ adminOrders: { getById } });
    renderRoute('/orders/order-1');

    expect(await screen.findByText('ORDER-1')).toBeInTheDocument();
    expect(screen.getByText('안전모')).toBeInTheDocument();
    expect(getById).toHaveBeenCalledWith('order-1', expect.anything());
    expect(screen.queryByRole('button', { name: /상태 저장|송장 저장/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '상품 준비중으로 변경' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '배송완료로 변경' })).not.toBeInTheDocument();
  });

  it('결제 완료 주문에서 송장 입력을 숨기고 내부 메모 저장은 유지한다', async () => {
    const user = userEvent.setup();
    const update = vi.fn().mockResolvedValue({ ...order, adminMemo: '재고 확인 완료' });
    mocks.getShopApi.mockResolvedValue({
      adminOrders: {
        getById: vi.fn().mockResolvedValue({ ...order, adminMemo: '기존 메모' }),
        update,
      },
    });
    renderRoute('/orders/order-1');

    expect(await screen.findByDisplayValue('기존 메모')).toBeInTheDocument();
    expect(screen.queryByLabelText('택배사')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('송장번호')).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText('내부 메모'));
    await user.type(screen.getByLabelText('내부 메모'), '재고 확인 완료');
    await user.click(screen.getByRole('button', { name: '내부 메모 저장' }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('order-1', { adminMemo: '재고 확인 완료' }),
    );
  });

  it('관리자 쿠폰 API에서 빈 목록을 받아 등록 가능한 상태를 표시한다', async () => {
    const adminListPage = vi.fn().mockResolvedValue({
      content: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    });
    mocks.getShopApi.mockResolvedValue({ coupons: { adminListPage } });
    const couponRouter = renderRoute('/coupons');
    expect(await screen.findByText('등록된 쿠폰이 없습니다')).toBeInTheDocument();
    expect(adminListPage).toHaveBeenCalledWith({ page: 0, size: 20 }, expect.anything());
    couponRouter.dispose();
  });

  it('탈퇴 회원 상세를 서버에서 조회하고 상태 변경을 비활성화한다', async () => {
    const withdrawnMember: AdminMemberDetailDto = {
      ...member,
      status: 'WITHDRAWN',
      withdrawnAt: '2026-12-01T00:00:00.000Z',
      withdrawalReason: 'OTHER',
      withdrawalReasonDetail: '계정 정리',
      pointBalance: 0,
    };
    const getById = vi.fn().mockResolvedValue(withdrawnMember);
    mocks.getShopApi.mockResolvedValue({ adminMembers: { getById, updateStatus: vi.fn() } });
    renderRoute('/members/withdrawn/member-1');

    expect(await screen.findByRole('heading', { name: '테스트 회원' })).toBeInTheDocument();
    expect(screen.getByText('계정 정리')).toBeInTheDocument();
    expect(screen.getByText('탈퇴 계정 변경은 비활성화되어 있습니다.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '상태 저장' })).not.toBeInTheDocument();
    expect(getById).toHaveBeenCalledWith('member-1', expect.anything());
  });
});
