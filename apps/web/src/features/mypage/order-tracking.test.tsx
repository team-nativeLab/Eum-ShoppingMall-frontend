import { ApiError } from '@eum/api/errors';
import type { BuyerOrderDetail } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BuyerOrderDetailView } from './mypage-order-sections';

const mocks = vi.hoisted(() => ({ tracking: vi.fn(), memberId: 'member-1' }));
vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({ orders: { getBuyerTracking: mocks.tracking } }),
}));
vi.mock('@/features/auth/member-session', () => ({
  useMemberSession: () => ({ member: { id: mocks.memberId } }),
}));
const order: BuyerOrderDetail = {
  orderNo: 'EUM-123',
  status: 'SHIPPED',
  orderName: '주문',
  totalAmount: 100,
  createdAt: '2026-12-01T00:00:00Z',
  cancellable: false,
  refundAccountRequired: false,
  itemAmount: 100,
  discountAmount: 0,
  couponDiscountAmount: 0,
  firstPurchaseDiscountAmount: 0,
  pointsUsed: 0,
  shippingFee: 0,
  shippingAddress: null,
  courier: null,
  trackingNumber: null,
  items: [],
};
function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}
beforeEach(() => {
  mocks.tracking.mockReset();
  mocks.memberId = 'member-1';
});
describe('배송 조회', () => {
  it('모달을 열 때만 조회하고 제공된 이력만 표시한다', async () => {
    const user = userEvent.setup();
    mocks.tracking.mockResolvedValue({
      level: 2,
      complete: false,
      details: [{ level: 2, time: '2026-12-01', location: '서울', description: '배송 출발' }],
    });
    render(<BuyerOrderDetailView order={order} />, { wrapper: wrapper() });
    expect(mocks.tracking).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '배송 조회' }));
    expect(await screen.findByText('배송 출발')).toBeInTheDocument();
    expect(screen.getByText('서울')).toBeInTheDocument();
    expect(mocks.tracking).toHaveBeenCalledExactlyOnceWith('EUM-123', {
      signal: expect.any(AbortSignal),
    });
  });
  it('빈 이력을 안내한다', async () => {
    const user = userEvent.setup();
    mocks.tracking.mockResolvedValue({ level: 0, complete: false, details: [] });
    render(<BuyerOrderDetailView order={order} />, { wrapper: wrapper() });
    await user.click(screen.getByRole('button', { name: '배송 조회' }));
    expect(await screen.findByText('등록된 배송 이력이 없습니다.')).toBeInTheDocument();
  });
  it.each([
    ['TRACKING_NOT_REGISTERED', 409, '아직 배송 정보가 등록되지 않았습니다.'],
    ['TRACKING_CARRIER_NOT_SUPPORTED', 400, '지원하지 않는 택배사입니다.'],
    ['TRACKING_INVALID_INVOICE', 400, '송장 번호 또는 택배사를 확인해 주세요.'],
    ['TRACKING_RATE_LIMITED', 429, '배송 조회 요청이 많습니다. 잠시 후 다시 조회해 주세요.'],
  ])('%s는 자동 재시도 없이 안내한다', async (serverCode, status, message) => {
    const user = userEvent.setup();
    mocks.tracking.mockRejectedValue(new ApiError('HTTP', 'error', { serverCode, status }));
    render(<BuyerOrderDetailView order={order} />, { wrapper: wrapper() });
    await user.click(screen.getByRole('button', { name: '배송 조회' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(mocks.tracking).toHaveBeenCalledTimes(1);
  });
  it('장애는 사용자가 요청할 때 재시도한다', async () => {
    const user = userEvent.setup();
    mocks.tracking
      .mockRejectedValueOnce(new ApiError('HTTP', 'error', { status: 503 }))
      .mockResolvedValueOnce({ level: 5, complete: true, details: [] });
    render(<BuyerOrderDetailView order={order} />, { wrapper: wrapper() });
    await user.click(screen.getByRole('button', { name: '배송 조회' }));
    await user.click(await screen.findByRole('button', { name: '다시 조회' }));
    expect(await screen.findByText('배송 완료')).toBeInTheDocument();
    expect(mocks.tracking).toHaveBeenCalledTimes(2);
  });
  it('주문 변경 중 이전 응답을 표시하지 않는다', async () => {
    const user = userEvent.setup();
    let resolveOld!: (value: unknown) => void;
    mocks.tracking
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveOld = resolve;
        }),
      )
      .mockResolvedValueOnce({
        level: 1,
        complete: false,
        details: [{ level: 1, time: null, location: null, description: '새 주문' }],
      });
    const view = render(<BuyerOrderDetailView order={order} />, { wrapper: wrapper() });
    await user.click(screen.getByRole('button', { name: '배송 조회' }));
    await waitFor(() => expect(mocks.tracking).toHaveBeenCalledTimes(1));
    view.rerender(<BuyerOrderDetailView order={{ ...order, orderNo: 'EUM-456' }} />);
    expect(await screen.findByText('새 주문')).toBeInTheDocument();
    resolveOld({
      level: 1,
      complete: false,
      details: [{ level: 1, time: null, location: null, description: '이전 주문' }],
    });
    await waitFor(() => expect(screen.queryByText('이전 주문')).not.toBeInTheDocument());
  });
});
