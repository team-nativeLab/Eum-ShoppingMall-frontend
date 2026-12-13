import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@eum/api/errors';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminOrderDetailPage } from './AdminOrderDetailPage';
import { AdminOrdersPage } from './AdminOrdersPage';

/** 상태 전진 버튼을 누른 뒤 확인 모달에서 저장을 누릅니다. */
async function confirmStatusChange(user: ReturnType<typeof userEvent.setup>) {
  const confirmDialog = await screen.findByRole('dialog', { name: /변경할까요/ });
  await user.click(within(confirmDialog).getByRole('button', { name: '상태 변경 저장' }));
}

const mocks = vi.hoisted(() => ({
  mode: 'real' as 'real' | 'mock',
  getShopApi: vi.fn(),
  list: vi.fn(),
  getById: vi.fn(),
  update: vi.fn(),
  cancel: vi.fn(),
  listRefundBanks: vi.fn(),
  locksRequest: vi.fn(),
}));
vi.mock('@/lib/api-config', () => ({ getAdminApiConfig: () => ({ mode: mocks.mode }) }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const detail = {
  id: '7',
  orderNo: 'ORD-7',
  memberId: '4',
  status: 'WAITING_DEPOSIT' as const,
  orderName: '작업 장갑',
  itemAmount: 12000,
  discountAmount: 0,
  shippingFee: 0,
  totalAmount: 12000,
  createdAt: '2026-01-01T00:00:00Z',
  paidAt: null,
  shippingAddress: null,
  courier: null,
  trackingNumber: null,
  items: [],
  payment: {
    method: '가상계좌',
    status: 'WAITING_DEPOSIT' as const,
    approvedAmount: 12000,
    balanceAmount: 12000,
    approvedAt: null,
    virtualAccount: {
      bankCode: 'BANK_X',
      accountNumber: '00001234',
      customerName: '테스트 입금자',
      dueDate: '2026-01-02T00:00:00Z',
      expired: true,
    },
  },
  cancelReason: null,
  cancelledByMemberId: null,
  cancelledAt: null,
  cancellable: true,
  refundAccountRequired: false,
  adminMemo: '기존 관리자 메모',
  statusHistory: [
    { status: 'CANCEL_REQUESTED', occurredAt: '2026-01-01T01:00:00Z', note: '고객 취소 접수' },
  ],
};
function renderAt(entry: string) {
  const router = createMemoryRouter(
    [
      { path: '/orders', element: <AdminOrdersPage /> },
      { path: '/orders/:orderId', element: <AdminOrderDetailPage /> },
    ],
    { initialEntries: [entry] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    router,
    ...render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  };
}
beforeEach(() => {
  localStorage.clear();
  mocks.mode = 'real';
  mocks.getShopApi.mockReset();
  mocks.list.mockReset();
  mocks.getById.mockReset();
  mocks.update.mockReset();
  mocks.cancel.mockReset();
  mocks.locksRequest.mockReset();
  let lockTail: Promise<void> = Promise.resolve();
  mocks.locksRequest.mockImplementation(async (_name: string, callback: () => Promise<unknown>) => {
    const previousLock = lockTail;
    let releaseLock: () => void = () => {};
    lockTail = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    await previousLock;
    try {
      return await callback();
    } finally {
      releaseLock();
    }
  });
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { request: mocks.locksRequest },
  });
  mocks.listRefundBanks.mockReset();
  mocks.listRefundBanks.mockResolvedValue([{ code: '20', name: '테스트은행' }]);
  mocks.getShopApi.mockResolvedValue({
    adminOrders: {
      list: mocks.list,
      getById: mocks.getById,
      update: mocks.update,
      cancel: mocks.cancel,
    },
    orders: { listRefundBanks: mocks.listRefundBanks },
  });
});

describe('Admin orders real mode', () => {
  it('uses API pagination, order number search, status filters, and preserves distinct contract states', async () => {
    const user = userEvent.setup();
    mocks.list.mockResolvedValue({
      content: [
        {
          id: '7',
          orderNo: 'ORD-7',
          memberId: '4',
          status: 'WAITING_DEPOSIT',
          orderName: '장갑',
          totalAmount: 12000,
          createdAt: detail.createdAt,
          paidAt: null,
        },
        {
          id: '8',
          orderNo: 'ORD-8',
          memberId: '4',
          status: 'EXPIRED',
          orderName: '안전화',
          totalAmount: 18000,
          createdAt: detail.createdAt,
          paidAt: null,
        },
        {
          id: '9',
          orderNo: 'ORD-9',
          memberId: '4',
          status: 'PAYMENT_PROCESSING',
          orderName: '안전화',
          totalAmount: 18000,
          createdAt: detail.createdAt,
          paidAt: null,
        },
        {
          id: '10',
          orderNo: 'ORD-10',
          memberId: '4',
          status: 'CANCEL_REQUESTED',
          orderName: '안전화',
          totalAmount: 18000,
          createdAt: detail.createdAt,
          paidAt: null,
        },
      ],
      page: 0,
      size: 20,
      totalElements: 21,
      totalPages: 2,
    });
    renderAt('/orders');
    // 검색 폼의 상태 옵션은 로딩 중에도 보이므로, 목록 요약이 나온 뒤에 셉니다.
    await screen.findByText(/현재 조건 전체 21건/);
    expect((await screen.findAllByText('입금 대기')).length).toBeGreaterThan(1);
    expect((await screen.findAllByText('결제 기한 만료')).length).toBeGreaterThan(1);
    expect(screen.getAllByText('결제 확인 중').length).toBeGreaterThan(1);
    expect(screen.getAllByText('취소 처리 중').length).toBeGreaterThan(1);
    expect(screen.getByText(/현재 조건 전체 21건/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '2페이지' }));
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, size: 20 }),
        expect.anything(),
      ),
    );
    await user.type(screen.getByLabelText('주문번호 검색'), 'ORD-7');
    await user.click(screen.getByRole('button', { name: '검색' }));
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 0, size: 20, orderNo: 'ORD-7' }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    );
    await user.selectOptions(screen.getByLabelText('주문 상태'), 'EXPIRED');
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'EXPIRED' }),
        expect.anything(),
      ),
    );
  });

  it('keeps cancel disabled for states outside the cancelable set', async () => {
    mocks.getById.mockResolvedValue({ ...detail, status: 'SHIPPED' as const });
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it('requires the server cancellable flag in addition to the status allowlist', async () => {
    mocks.getById.mockResolvedValue({ ...detail, cancellable: null });
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it.each([true, false, null, undefined])(
    'keeps PENDING cancellation disabled when server cancellable is %s',
    async (cancellable) => {
      mocks.getById.mockResolvedValue({ ...detail, status: 'PENDING', cancellable });
      renderAt('/orders/7');
      await screen.findByText('작업 장갑');
      expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();
      expect(mocks.cancel).not.toHaveBeenCalled();
    },
  );

  it('rechecks fresh order status before submitting a cancellation attempt', async () => {
    mocks.getById
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce({ ...detail, status: 'PENDING' });
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '주문 상태가 바뀌었거나 취소 가능 여부가 달라졌습니다.',
    );
    expect(mocks.cancel).not.toHaveBeenCalled();
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBeNull();
  });

  it('explains an unknown cancellation flag and refreshes the server decision', async () => {
    mocks.getById
      .mockResolvedValueOnce({ ...detail, cancellable: null })
      .mockResolvedValueOnce({ ...detail, cancellable: false });
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    expect(
      screen.getByText('서버에서 주문 취소 가능 여부를 확인하지 못했습니다.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '주문 상태 새로고침' }));
    expect(
      await screen.findByText('서버에서 이 주문을 취소할 수 없다고 응답했습니다.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it('cancels a cancelable order after confirmation, then reloads the detail', async () => {
    mocks.getById
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(detail)
      .mockResolvedValue({ ...detail, status: 'CANCELED', cancellable: false });
    mocks.cancel.mockResolvedValue(detail);
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');

    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '취소 사유를 1~200자로 입력해 주세요.',
    );
    expect(mocks.cancel).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText(/취소 사유/), '  고객 요청  ');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

    await waitFor(() => expect(mocks.cancel).toHaveBeenCalledWith('7', { reason: '고객 요청' }));
    expect(await screen.findByText('주문을 취소했습니다.')).toBeInTheDocument();
    expect(mocks.getById.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('collects a required refund account and preserves leading zeroes in the request', async () => {
    mocks.getById.mockResolvedValue({ ...detail, refundAccountRequired: true });
    mocks.cancel.mockResolvedValue(detail);
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    await userEvent.type(screen.getByLabelText(/취소 사유/), '입금 후 취소');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    const dialog = await screen.findByRole('dialog', { name: '주문을 취소할까요?' });
    await screen.findByRole('option', { name: '테스트은행' });
    await userEvent.selectOptions(within(dialog).getByLabelText('은행'), '20');
    await userEvent.type(within(dialog).getByLabelText('계좌번호'), '000123456');
    await userEvent.type(within(dialog).getByLabelText('예금주'), '홍길동');
    await userEvent.click(within(dialog).getByRole('button', { name: '주문 취소 실행' }));

    await waitFor(() =>
      expect(mocks.cancel).toHaveBeenCalledWith('7', {
        reason: '입금 후 취소',
        refundAccount: { bankCode: '20', accountNumber: '000123456', holderName: '홍길동' },
      }),
    );
    expect(mocks.listRefundBanks).toHaveBeenCalledTimes(1);
  });

  it('blocks cancellation when the bank list is empty and offers a retry', async () => {
    mocks.getById.mockResolvedValue({ ...detail, refundAccountRequired: true });
    mocks.listRefundBanks.mockResolvedValue([]);
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    await userEvent.type(screen.getByLabelText(/취소 사유/), '입금 후 취소');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    const dialog = await screen.findByRole('dialog', { name: '주문을 취소할까요?' });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '은행 목록을 불러오지 못했거나 목록이 비어 있습니다',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: '다시 불러오기' }));
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it('blocks cancellation when the refund bank API is unsupported', async () => {
    mocks.getById.mockResolvedValue({ ...detail, refundAccountRequired: true });
    mocks.getShopApi.mockResolvedValue({
      adminOrders: { getById: mocks.getById, cancel: mocks.cancel },
      orders: {},
    });
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    await userEvent.type(screen.getByLabelText(/취소 사유/), '입금 후 취소');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    const dialog = await screen.findByRole('dialog', { name: '주문을 취소할까요?' });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '은행 목록을 불러오지 못했거나 목록이 비어 있습니다',
    );
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it('rejects a refund bank code that is missing from the current bank list', async () => {
    mocks.getById.mockResolvedValue({ ...detail, refundAccountRequired: true });
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    await userEvent.type(screen.getByLabelText(/취소 사유/), '입금 후 취소');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    const dialog = await screen.findByRole('dialog', { name: '주문을 취소할까요?' });
    await screen.findByRole('option', { name: '테스트은행' });
    fireEvent.change(within(dialog).getByLabelText('은행'), { target: { value: 'UNKNOWN' } });
    await userEvent.type(within(dialog).getByLabelText('계좌번호'), '000123456');
    await userEvent.type(within(dialog).getByLabelText('예금주'), '홍길동');
    await userEvent.click(within(dialog).getByRole('button', { name: '주문 취소 실행' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('유효한 계좌번호');
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it('shows a fixed message for a 409 and does not resend the cancel request', async () => {
    mocks.getById.mockResolvedValue(detail);
    mocks.cancel.mockRejectedValue(
      new ApiError('HTTP', '서버 원문', { status: 409, serverCode: 'CANCEL_NOT_ALLOWED' }),
    );
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');

    await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '현재 주문 상태에서는 취소할 수 없습니다.',
    );
    expect(screen.queryByText('서버 원문')).not.toBeInTheDocument();
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
  });

  it('releases the cancel lock after a definitive rejection and a successful detail refresh', async () => {
    let resolveRefetch: (value: unknown) => void = () => undefined;
    mocks.getById
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(detail)
      .mockImplementation(
        () =>
          new Promise<unknown>((resolve) => {
            resolveRefetch = resolve;
          }),
      );
    mocks.cancel.mockRejectedValue(
      new ApiError('HTTP', '서버 원문', { status: 409, serverCode: 'CANCEL_NOT_ALLOWED' }),
    );
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');

    await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

    await waitFor(() => expect(mocks.getById).toHaveBeenCalledTimes(3));
    // 확정 거절과 최신 상세 확인이 끝나기 전에는 취소를 다시 요청할 수 없습니다.
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();

    resolveRefetch(detail);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '현재 주문 상태에서는 취소할 수 없습니다.',
    );
    await waitFor(() => expect(screen.getByRole('button', { name: '주문 취소' })).toBeEnabled());
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBeNull();
  });

  it.each([
    { status: 400, serverCode: 'INVALID_INPUT', message: '주문 취소에 실패했습니다.' },
    {
      status: 400,
      serverCode: 'REFUND_ACCOUNT_REQUIRED',
      message: '환불 계좌 정보를 확인해 주세요.',
    },
    { status: 404, serverCode: 'ORDER_NOT_FOUND', message: '주문을 찾을 수 없습니다.' },
    {
      status: 409,
      serverCode: 'CANCEL_NOT_ALLOWED',
      message: '현재 주문 상태에서는 취소할 수 없습니다.',
    },
    {
      status: 409,
      serverCode: 'CANCEL_NOT_ALLOWED_AFTER_SHIPPING',
      message: '배송이 시작된 주문은 이 화면에서 취소할 수 없습니다.',
    },
    { status: 502, serverCode: 'CANCEL_FAILED', message: '주문 취소 처리에 실패했습니다.' },
  ])(
    'clears the pending marker for documented final rejection $status/$serverCode if refresh fails',
    async ({ status, serverCode, message }) => {
      mocks.getById
        .mockResolvedValueOnce(detail)
        .mockResolvedValueOnce(detail)
        .mockRejectedValueOnce(new Error('network unavailable'));
      mocks.cancel.mockRejectedValue(new ApiError('HTTP', '서버 원문', { status, serverCode }));
      renderAt('/orders/7');
      await screen.findByText('작업 장갑');

      await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
      await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
      await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(screen.getByRole('alert')).toHaveTextContent('주문 최신 정보를 불러오지 못했습니다.');
      expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeEnabled();
      expect(localStorage.getItem('admin-order-cancel-pending:7')).toBeNull();
      expect(mocks.cancel).toHaveBeenCalledTimes(1);

      mocks.getById.mockResolvedValueOnce(detail);
      await userEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
      expect(await screen.findByText('작업 장갑')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '주문 취소' })).toBeEnabled();
    },
  );

  it.each([
    { status: 400, serverCode: 'UNKNOWN_INPUT' },
    { status: 401, serverCode: 'UNAUTHORIZED' },
    { status: 403, serverCode: 'FORBIDDEN' },
    { status: 404, serverCode: 'UNKNOWN_NOT_FOUND' },
    { status: 409, serverCode: 'UNKNOWN_CONFLICT' },
    { status: 408, serverCode: undefined },
    { status: 425, serverCode: undefined },
    { status: 429, serverCode: 'TOO_MANY_REQUESTS' },
    { status: 502, serverCode: 'UNKNOWN_FAILURE' },
    { status: 503, serverCode: 'CANCEL_FAILED' },
  ])(
    'keeps the cancellation marker for non-whitelisted HTTP $status responses',
    async ({ status, serverCode }) => {
      mocks.getById
        .mockResolvedValueOnce(detail)
        .mockResolvedValueOnce(detail)
        .mockRejectedValueOnce(new Error('network unavailable'));
      mocks.cancel.mockRejectedValue(new ApiError('HTTP', '서버 원문', { status, serverCode }));
      renderAt('/orders/7');
      await screen.findByText('작업 장갑');

      await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
      await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
      await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        '최신 주문 정보를 확인할 때까지 취소 요청이 잠겨 있습니다.',
      );
      expect(localStorage.getItem('admin-order-cancel-pending:7')).toBe('pending');
      expect(mocks.cancel).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps cancellation locked after an uncertain result and failed refresh until fresh server state is available', async () => {
    mocks.getById
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(detail)
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce({ ...detail, status: 'CANCELED', cancellable: false });
    mocks.cancel.mockRejectedValue(
      new ApiError('HTTP', '서버 원문', { status: 503, serverCode: 'CANCEL_FAILED' }),
    );
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');

    await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

    expect(
      await screen.findByRole('heading', { name: '주문 상태를 최신화하지 못했습니다' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/최신 주문 정보를 확인할 때까지 취소 요청이 잠겨 있습니다/),
    ).toBeInTheDocument();
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));

    await waitFor(() => expect(mocks.getById).toHaveBeenCalledTimes(4));
    expect(await screen.findByText('작업 장갑')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBeNull();
  });

  it('treats a 202 pending confirmation as in-progress without resending', async () => {
    mocks.getById.mockResolvedValue(detail);
    mocks.cancel.mockRejectedValue(
      new ApiError('HTTP', '서버 원문', { status: 202, serverCode: 'CANCEL_PENDING_CONFIRMATION' }),
    );
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');

    await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

    expect(
      await screen.findByText(
        '취소 요청을 처리하고 있습니다. 잠시 후 주문 상태를 다시 확인해 주세요.',
      ),
    ).toBeInTheDocument();
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
  });

  it('keeps the pending lock when a 202 refresh still reports a cancellable order', async () => {
    mocks.getById.mockResolvedValue(detail);
    mocks.cancel.mockRejectedValue(
      new ApiError('HTTP', '서버 원문', { status: 202, serverCode: 'CANCEL_PENDING_CONFIRMATION' }),
    );
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');

    await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));
    expect(
      await screen.findByText(
        '취소 요청을 처리하고 있습니다. 잠시 후 주문 상태를 다시 확인해 주세요.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();

    await userEvent.click(await screen.findByRole('button', { name: '주문 상태 다시 불러오기' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '다른 화면에서 취소 요청을 처리 중입니다.',
    );
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
    expect(mocks.getById.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('keeps the pending lock when CANCEL_REQUESTED is returned with cancellable false', async () => {
    const cancelRequestedOrder = {
      ...detail,
      status: 'CANCEL_REQUESTED' as const,
      cancellable: false,
    };
    mocks.getById
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(detail)
      .mockResolvedValueOnce(cancelRequestedOrder)
      .mockResolvedValue(cancelRequestedOrder);
    mocks.cancel.mockRejectedValue(
      new ApiError('HTTP', '서버 원문', { status: 202, serverCode: 'CANCEL_PENDING_CONFIRMATION' }),
    );
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');

    await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

    expect(await screen.findByText(/취소 요청을 처리하고 있습니다/)).toBeInTheDocument();
    await waitFor(() =>
      expect(localStorage.getItem('admin-order-cancel-pending:7')).toBe('pending'),
    );
    await userEvent.click(await screen.findByRole('button', { name: '주문 상태 다시 불러오기' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '다른 화면에서 취소 요청을 처리 중입니다.',
    );
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBe('pending');
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
  });

  it('persists only the pending order marker across a same-browser remount', async () => {
    mocks.getById.mockResolvedValue(detail);
    mocks.cancel.mockRejectedValue(
      new ApiError('HTTP', '서버 원문', { status: 202, serverCode: 'CANCEL_PENDING_CONFIRMATION' }),
    );
    const firstRender = renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));
    await waitFor(() =>
      expect(localStorage.getItem('admin-order-cancel-pending:7')).toBe('pending'),
    );
    expect(localStorage.getItem('admin-order-cancel-pending:7')).not.toContain('변심');
    firstRender.unmount();

    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '취소 요청 결과가 아직 확인되지 않았습니다.',
    );
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
  });

  it('syncs an order pending marker to another already-open component through the storage event', async () => {
    mocks.getById.mockResolvedValue(detail);
    mocks.cancel.mockRejectedValue(
      new ApiError('HTTP', '서버 원문', { status: 202, serverCode: 'CANCEL_PENDING_CONFIRMATION' }),
    );
    const first = renderAt('/orders/7');
    await within(first.container).findByText('작업 장갑');
    const second = renderAt('/orders/7');
    await within(second.container).findByText('작업 장갑');

    await userEvent.type(within(first.container).getByLabelText(/취소 사유/), '변심');
    await userEvent.click(within(first.container).getByRole('button', { name: '주문 취소' }));
    await userEvent.click(
      await within(first.container).findByRole('button', { name: '주문 취소 실행' }),
    );
    await waitFor(() =>
      expect(localStorage.getItem('admin-order-cancel-pending:7')).toBe('pending'),
    );
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'admin-order-cancel-pending:7',
        oldValue: null,
        newValue: 'pending',
        storageArea: localStorage,
      }),
    );

    expect(await within(second.container).findByRole('alert')).toHaveTextContent(
      '다른 화면에서 취소 요청을 시작했습니다.',
    );
    expect(within(second.container).getByRole('button', { name: '주문 취소' })).toBeDisabled();
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
  });

  it('rechecks the server and current marker after a pending marker is removed in another tab', async () => {
    localStorage.setItem('admin-order-cancel-pending:7', 'pending');
    mocks.getById.mockResolvedValue(detail);
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    expect(mocks.getById).toHaveBeenCalledTimes(1);
    mocks.getById.mockResolvedValueOnce({ ...detail, status: 'CANCELED', cancellable: false });

    localStorage.removeItem('admin-order-cancel-pending:7');
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'admin-order-cancel-pending:7',
        oldValue: 'pending',
        newValue: null,
        storageArea: localStorage,
      }),
    );

    await waitFor(() => expect(mocks.getById.mock.calls.length).toBeGreaterThan(1));
    expect(await screen.findByText(/상태:.*취소/)).toBeInTheDocument();
    expect(screen.queryByText(/취소 요청 결과가 아직 확인되지 않았습니다/)).not.toBeInTheDocument();
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBeNull();
  });

  it('remembers a marker removal through a failed refresh and unlocks after a successful manual refresh', async () => {
    localStorage.setItem('admin-order-cancel-pending:7', 'pending');
    mocks.getById
      .mockResolvedValueOnce(detail)
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValue(detail);
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');

    localStorage.removeItem('admin-order-cancel-pending:7');
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'admin-order-cancel-pending:7',
        oldValue: 'pending',
        newValue: null,
        storageArea: localStorage,
      }),
    );
    expect(
      await screen.findByRole('heading', { name: '주문 상태를 최신화하지 못했습니다' }),
    ).toBeInTheDocument();
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    expect(await screen.findByText('작업 장갑')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeEnabled();
    expect(screen.queryByText(/취소 요청 결과가 아직 확인되지 않았습니다/)).not.toBeInTheDocument();
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBeNull();
  });

  it('keeps the lock if a new pending marker exists after the marker removal refresh', async () => {
    localStorage.setItem('admin-order-cancel-pending:7', 'pending');
    mocks.getById.mockResolvedValue(detail);
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    mocks.getById.mockImplementationOnce(async () => {
      localStorage.setItem('admin-order-cancel-pending:7', 'pending');
      return detail;
    });

    localStorage.removeItem('admin-order-cancel-pending:7');
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'admin-order-cancel-pending:7',
        oldValue: 'pending',
        newValue: null,
        storageArea: localStorage,
      }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '다른 화면에서 취소 요청을 처리 중입니다.',
    );
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBe('pending');
  });

  it('resets cancel state when navigating from an order with a pending marker to an eligible order', async () => {
    localStorage.setItem('admin-order-cancel-pending:7', 'pending');
    mocks.getById.mockImplementation(async (orderId: string) => ({
      ...detail,
      id: orderId,
      orderNo: `ORD-${orderId}`,
    }));
    const { router } = renderAt('/orders/7');
    await screen.findByText('ORD-7');
    await userEvent.click(screen.getByRole('button', { name: '주문 상태 다시 불러오기' }));
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();

    await router.navigate('/orders/8');

    expect(await screen.findByText('ORD-8')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: '주문 취소' })).toBeEnabled());
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBe('pending');
    expect(localStorage.getItem('admin-order-cancel-pending:8')).toBeNull();
  });

  it('rechecks local storage immediately before sending a cancel request', async () => {
    mocks.getById.mockResolvedValue(detail);
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    const dialog = await screen.findByRole('dialog', { name: '주문을 취소할까요?' });
    localStorage.setItem('admin-order-cancel-pending:7', 'pending');
    await userEvent.click(within(dialog).getByRole('button', { name: '주문 취소 실행' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '다른 화면에서 이 주문의 취소 요청을 처리 중입니다.',
    );
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it('serializes simultaneous same-order cancellation attempts so only one request is sent', async () => {
    mocks.getById.mockResolvedValue(detail);
    let resolveCancel: (value: typeof detail) => void = () => undefined;
    mocks.cancel.mockImplementationOnce(
      () => new Promise<typeof detail>((resolve) => (resolveCancel = resolve)),
    );
    const first = renderAt('/orders/7');
    await within(first.container).findByText('작업 장갑');
    const second = renderAt('/orders/7');
    await within(second.container).findByText('작업 장갑');

    await userEvent.type(within(first.container).getByLabelText(/취소 사유/), '첫 요청');
    await userEvent.click(within(first.container).getByRole('button', { name: '주문 취소' }));
    await userEvent.click(
      await within(first.container).findByRole('button', { name: '주문 취소 실행' }),
    );
    await waitFor(() => expect(mocks.cancel).toHaveBeenCalledTimes(1));

    await userEvent.type(within(second.container).getByLabelText(/취소 사유/), '두 번째 요청');
    await userEvent.click(within(second.container).getByRole('button', { name: '주문 취소' }));
    await userEvent.click(
      await within(second.container).findByRole('button', { name: '주문 취소 실행' }),
    );
    expect(mocks.cancel).toHaveBeenCalledTimes(1);

    resolveCancel(detail);
    expect(await within(second.container).findByRole('alert')).toHaveTextContent(
      '다른 화면에서 이 주문의 취소 요청을 처리 중입니다.',
    );
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
  });

  it('blocks cancellation when the browser does not support Web Locks', async () => {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
    mocks.getById.mockResolvedValue(detail);
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    await userEvent.type(screen.getByLabelText(/취소 사유/), '잠금 미지원');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '이 브라우저에서 탭 간 취소 요청을 안전하게 직렬화할 수 없어',
    );
    expect(mocks.cancel).not.toHaveBeenCalled();
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBeNull();
  });

  it('blocks cancellation when acquiring the Web Lock fails', async () => {
    mocks.locksRequest.mockRejectedValueOnce(new Error('lock unavailable'));
    mocks.getById.mockResolvedValue(detail);
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    await userEvent.type(screen.getByLabelText(/취소 사유/), '잠금 실패');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '탭 간 취소 요청 잠금을 얻지 못했습니다.',
    );
    expect(mocks.cancel).not.toHaveBeenCalled();
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBeNull();
  });

  it('blocks a cancel request when browser storage cannot persist its pending marker', async () => {
    mocks.getById.mockResolvedValue(detail);
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable');
    });
    try {
      renderAt('/orders/7');
      await screen.findByText('작업 장갑');
      await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
      await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
      await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        '브라우저에서 취소 요청 상태를 안전하게 기억할 수 없어',
      );
      expect(mocks.cancel).not.toHaveBeenCalled();
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it('keeps a 408 request locked while the latest detail still reports a cancellable order', async () => {
    mocks.getById.mockResolvedValue(detail);
    mocks.cancel.mockRejectedValue(new ApiError('HTTP', '서버 원문', { status: 408 }));
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '취소 요청 결과가 아직 확인되지 않았습니다.',
    );
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBe('pending');
  });

  it('holds the order lock through post-cancel refresh so a waiting tab cannot submit from stale detail', async () => {
    let resolveFinalDetail: (value: unknown) => void = () => undefined;
    let detailReads = 0;
    mocks.getById.mockImplementation(() => {
      detailReads += 1;
      if (detailReads === 4) {
        return new Promise<unknown>((resolve) => {
          resolveFinalDetail = resolve;
        });
      }
      return Promise.resolve(
        detailReads >= 5 ? { ...detail, status: 'CANCELED', cancellable: false } : detail,
      );
    });
    mocks.cancel.mockResolvedValue(detail);
    const firstTab = renderAt('/orders/7');
    await within(firstTab.container).findByText('작업 장갑');
    const secondTab = renderAt('/orders/7');
    await within(secondTab.container).findByText('작업 장갑');

    await userEvent.type(within(firstTab.container).getByLabelText(/취소 사유/), '변심');
    await userEvent.click(within(firstTab.container).getByRole('button', { name: '주문 취소' }));
    await userEvent.click(
      await within(firstTab.container).findByRole('button', { name: '주문 취소 실행' }),
    );
    await waitFor(() => expect(detailReads).toBe(4));
    expect(localStorage.getItem('admin-order-cancel-pending:7')).toBe('pending');

    await userEvent.type(within(secondTab.container).getByLabelText(/취소 사유/), '변심');
    await userEvent.click(within(secondTab.container).getByRole('button', { name: '주문 취소' }));
    await userEvent.click(
      await within(secondTab.container).findByRole('button', { name: '주문 취소 실행' }),
    );
    expect(mocks.cancel).toHaveBeenCalledTimes(1);

    resolveFinalDetail({ ...detail, status: 'CANCELED', cancellable: false });
    await waitFor(() => expect(localStorage.getItem('admin-order-cancel-pending:7')).toBeNull());
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
    expect(detailReads).toBeGreaterThanOrEqual(5);
  });

  it('shows no status step for states without a next transition', async () => {
    mocks.getById.mockResolvedValue(detail);
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    expect(
      screen.getByText('이 상태에서는 이 화면에서 바꿀 수 있는 단계가 없습니다.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /으로 변경$/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('송장번호')).not.toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('shows only the PAID to PREPARING step and sends no invoice fields', async () => {
    const user = userEvent.setup();
    mocks.getById.mockResolvedValue({ ...detail, status: 'PAID' as const });
    mocks.update.mockResolvedValue({ ...detail, status: 'PREPARING' as const });
    renderAt('/orders/7');
    await user.click(await screen.findByRole('button', { name: '상품 준비중으로 변경' }));
    await confirmStatusChange(user);
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith('7', { status: 'preparing' }));
    expect(screen.queryByRole('button', { name: '배송중으로 변경' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('송장번호')).not.toBeInTheDocument();
  });

  it('requires courier and tracking number before moving PREPARING to SHIPPED', async () => {
    const user = userEvent.setup();
    mocks.getById.mockResolvedValue({ ...detail, status: 'PREPARING' as const });
    mocks.update.mockResolvedValue({ ...detail, status: 'SHIPPED' as const });
    renderAt('/orders/7');
    await user.click(await screen.findByRole('button', { name: '배송중으로 변경' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '배송중으로 바꾸려면 택배사와 송장번호를 입력해 주세요.',
    );
    expect(mocks.update).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('택배사'), '한진택배');
    await user.type(screen.getByLabelText('송장번호'), '1234567890');
    await user.click(screen.getByRole('button', { name: '배송중으로 변경' }));
    await confirmStatusChange(user);
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith('7', {
        status: 'shipping',
        courier: '한진택배',
        trackingNumber: '1234567890',
      }),
    );
  });

  it('shows the fixed message when the server rejects a change during a pending cancel claim', async () => {
    const user = userEvent.setup();
    mocks.getById.mockResolvedValue({ ...detail, status: 'PREPARING' as const });
    mocks.update.mockRejectedValue(
      new ApiError('HTTP', '서버 원문', { status: 409, serverCode: 'ORDER_CANCEL_CLAIM_PENDING' }),
    );
    renderAt('/orders/7');
    await user.type(await screen.findByLabelText('택배사'), '한진택배');
    await user.type(screen.getByLabelText('송장번호'), '1234567890');
    await user.click(screen.getByRole('button', { name: '배송중으로 변경' }));
    await confirmStatusChange(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '취소 처리 중인 주문이라 상태를 바꿀 수 없습니다',
    );
    expect(screen.queryByText('서버 원문')).not.toBeInTheDocument();
    // 실패 뒤에도 서버 상세를 다시 받아 현재 상태와 버튼을 맞춥니다.
    expect(mocks.getById.mock.calls.length).toBeGreaterThan(1);
  });

  it('maps a server INVOICE_REQUIRED (400) to a fixed message, hides the raw text, and refetches', async () => {
    const user = userEvent.setup();
    mocks.getById.mockResolvedValue({ ...detail, status: 'PREPARING' as const });
    mocks.update.mockRejectedValue(
      new ApiError('HTTP', '서버 원문 송장 메시지', {
        status: 400,
        serverCode: 'INVOICE_REQUIRED',
      }),
    );
    renderAt('/orders/7');
    await user.type(await screen.findByLabelText('택배사'), '한진택배');
    await user.type(screen.getByLabelText('송장번호'), '1234567890');
    await user.click(screen.getByRole('button', { name: '배송중으로 변경' }));
    await confirmStatusChange(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '배송중으로 바꾸려면 택배사와 송장번호를 입력해 주세요.',
    );
    expect(screen.queryByText('서버 원문 송장 메시지')).not.toBeInTheDocument();
    expect(mocks.getById.mock.calls.length).toBeGreaterThan(1);
  });

  it('clears the invoice draft when another order is opened', async () => {
    const user = userEvent.setup();
    mocks.getById.mockImplementation(async (id: string) => ({
      ...detail,
      id,
      orderNo: `ORD-${id}`,
      status: 'PREPARING' as const,
    }));
    const { router } = renderAt('/orders/7');
    await user.type(await screen.findByLabelText('택배사'), '한진택배');
    await user.type(screen.getByLabelText('송장번호'), '1234');
    await act(() => router.navigate('/orders/8'));
    expect(await screen.findByText('ORD-8')).toBeInTheDocument();
    expect(screen.getByLabelText('택배사')).toHaveValue('');
    expect(screen.getByLabelText('송장번호')).toHaveValue('');
  });

  it('keeps a value typed during a pending status change and clears only the requested fields', async () => {
    const user = userEvent.setup();
    let resolveUpdate!: (value: unknown) => void;
    mocks.getById.mockResolvedValue({ ...detail, status: 'PREPARING' as const });
    mocks.update.mockReturnValue(
      new Promise<unknown>((resolve) => {
        resolveUpdate = resolve;
      }),
    );
    renderAt('/orders/7');
    await user.type(await screen.findByLabelText('택배사'), '한진택배');
    await user.type(screen.getByLabelText('송장번호'), '123');
    await user.click(screen.getByRole('button', { name: '배송중으로 변경' }));
    await confirmStatusChange(user);
    await user.type(screen.getByLabelText('송장번호'), '4');
    resolveUpdate({ ...detail, status: 'SHIPPED' as const });
    expect(await screen.findByText('주문 상태를 변경했습니다.')).toBeInTheDocument();
    expect(screen.getByLabelText('택배사')).toHaveValue('');
    expect(screen.getByLabelText('송장번호')).toHaveValue('1234');
  });

  it('blocks status steps while the order is in a pending cancel claim', async () => {
    mocks.getById.mockResolvedValue({ ...detail, status: 'CANCEL_REQUESTED' as const });
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');
    expect(screen.getByText('취소 처리 중인 주문이라 상태를 바꿀 수 없습니다')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /으로 변경$/ })).not.toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('saves and clears memo without sending an order status, and shows empty history', async () => {
    const user = userEvent.setup();
    mocks.getById.mockResolvedValue({ ...detail, statusHistory: [] });
    mocks.update.mockResolvedValue({ ...detail, adminMemo: null, statusHistory: [] });
    renderAt('/orders/7');
    const memo = await screen.findByLabelText('내부 메모');
    expect(screen.getByText('변경 이력이 없습니다')).toBeInTheDocument();
    await user.clear(memo);
    await user.click(screen.getByRole('button', { name: '내부 메모 저장' }));
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith('7', {
        adminMemo: '',
      }),
    );
    expect(mocks.update.mock.calls[0]?.[1]).not.toHaveProperty('status');
  });

  it('목록에는 일괄 송장 컨트롤이 없다', async () => {
    mocks.list.mockResolvedValue({
      content: [
        {
          id: '7',
          orderNo: 'ORD-7',
          memberId: '4',
          status: 'PREPARING',
          orderName: '장갑',
          totalAmount: 12000,
          createdAt: detail.createdAt,
          paidAt: null,
        },
        {
          id: '8',
          orderNo: 'ORD-8',
          memberId: '4',
          status: 'PREPARING',
          orderName: '안전화',
          totalAmount: 18000,
          createdAt: detail.createdAt,
          paidAt: null,
        },
      ],
      page: 0,
      size: 20,
      totalElements: 2,
      totalPages: 1,
    });
    renderAt('/orders');
    await screen.findByText('ORD-7');
    expect(screen.queryByRole('button', { name: '선택 주문 송장 등록' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/송장 등록은 아직 이 화면에서 사용할 수 없습니다/),
    ).not.toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('hides only detail sections whose contract fields are absent', async () => {
    const withoutOptionalSections = Object.fromEntries(
      Object.entries(detail).filter(
        ([key]) =>
          !['items', 'payment', 'statusHistory', 'shippingAddress', 'adminMemo'].includes(key),
      ),
    );
    mocks.getById.mockResolvedValue(withoutOptionalSections);
    renderAt('/orders/7');
    await screen.findByText('주문 처리');
    expect(screen.queryByText('결제 정보')).not.toBeInTheDocument();
    expect(screen.queryByText('주문 품목')).not.toBeInTheDocument();
    expect(screen.queryByText('변경 이력')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('내부 메모')).not.toBeInTheDocument();
    expect(screen.getByText('작업 장갑')).toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it.each([
    ['itemAmount', '상품 금액'],
    ['discountAmount', '할인'],
    ['shippingFee', '배송비'],
  ] as const)(
    'hides only the %s row when that optional amount is absent',
    async (amountField, label) => {
      const detailWithoutAmount = Object.fromEntries(
        Object.entries(detail).filter(([key]) => key !== amountField),
      );
      mocks.getById.mockResolvedValue(detailWithoutAmount);
      renderAt('/orders/7');

      await screen.findByText('ORD-7');
      expect(screen.queryByText(label, { exact: true })).not.toBeInTheDocument();
      expect(screen.getByText('총 결제금액')).toBeInTheDocument();
      expect(screen.getAllByText('₩12,000').length).toBeGreaterThan(0);
    },
  );

  it.each([
    ['id', '내부 메모 저장'],
    ['orderNo', 'ORD-7'],
    ['memberId', '회원 ID'],
    ['status', '상태: 입금 대기'],
    ['orderName', '작업 장갑'],
    ['totalAmount', '총 결제금액'],
    ['createdAt', '주문일'],
  ] as const)(
    'hides the %s value when the detail response omits it',
    async (field, missingValue) => {
      const detailWithoutField = Object.fromEntries(
        Object.entries(detail).filter(([key]) => key !== field),
      );
      mocks.getById.mockResolvedValue(detailWithoutField);
      renderAt('/orders/7');

      await screen.findByText('주문 처리');
      expect(screen.queryByText(missingValue, { exact: false })).not.toBeInTheDocument();
      expect(screen.getByText('변경 이력')).toBeInTheDocument();
      if (field === 'id') {
        expect(screen.queryByLabelText('내부 메모')).not.toBeInTheDocument();
        expect(screen.getByText('내부 메모: 기존 관리자 메모')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: '내부 메모 저장' })).not.toBeInTheDocument();
      } else {
        expect(screen.getByLabelText('내부 메모')).toHaveValue('기존 관리자 메모');
      }
      if (field === 'memberId') {
        expect(screen.queryByRole('link', { name: '4' })).not.toBeInTheDocument();
      }
      if (field !== 'totalAmount') {
        expect(screen.getByText('총 결제금액')).toBeInTheDocument();
      }
    },
  );
});
