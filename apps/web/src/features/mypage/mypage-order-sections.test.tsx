import type { BuyerOrderSummary, PagedResult } from '@eum/api/types';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BuyerOrdersView } from './mypage-order-sections';

const mocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const firstOrder: BuyerOrderSummary = {
  orderNo: 'EUM-2026-001',
  status: 'PAID',
  orderName: '안전모 1개',
  totalAmount: 15000,
  createdAt: '2026-11-30T09:00:00+09:00',
  cancellable: true,
};
const secondOrder: BuyerOrderSummary = {
  ...firstOrder,
  orderNo: 'EUM-2026-002',
  orderName: '안전화 1개',
  cancellable: false,
};
const firstPage: PagedResult<BuyerOrderSummary> = {
  items: [firstOrder],
  page: 0,
  pageSize: 1,
  totalCount: 2,
};

beforeEach(() => {
  mocks.getShopApi.mockReset();
});

describe('BuyerOrdersView', () => {
  it('취소 확인에서 주문 번호를 보여 주고 확인할 때 취소 API를 한 번 호출합니다', async () => {
    const cancelBuyerOrder = vi.fn().mockResolvedValue({ status: 'CANCELED', cancellable: false });
    mocks.getShopApi.mockResolvedValue({ orders: { cancelBuyerOrder } });
    render(<BuyerOrdersView orderPage={firstPage} />);

    fireEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(firstOrder.orderNo);
    expect(cancelBuyerOrder).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '취소 요청' }));
    await waitFor(() => expect(cancelBuyerOrder).toHaveBeenCalledTimes(1));
    expect(cancelBuyerOrder).toHaveBeenCalledWith(firstOrder.orderNo);
  });

  it('더 보기에서 다음 페이지를 요청하고 totalCount 범위만큼 항목을 덧붙입니다', async () => {
    const listBuyerSummaries = vi
      .fn()
      .mockResolvedValue({ items: [secondOrder], page: 1, pageSize: 1, totalCount: 2 });
    mocks.getShopApi.mockResolvedValue({ orders: { listBuyerSummaries } });
    render(<BuyerOrdersView orderPage={firstPage} />);

    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    expect(await screen.findByText(secondOrder.orderName)).toBeInTheDocument();
    expect(listBuyerSummaries).toHaveBeenCalledTimes(1);
    expect(listBuyerSummaries).toHaveBeenCalledWith(1);
    expect(screen.getByText('주문 2건 표시 / 전체 2건')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '더 보기' })).not.toBeInTheDocument();
  });
});
