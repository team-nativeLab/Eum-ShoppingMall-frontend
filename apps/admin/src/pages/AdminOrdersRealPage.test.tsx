import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@eum/api/errors';
import { act, render, screen, waitFor, within } from '@testing-library/react';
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
  mocks.mode = 'real';
  mocks.getShopApi.mockReset();
  mocks.list.mockReset();
  mocks.getById.mockReset();
  mocks.update.mockReset();
  mocks.cancel.mockReset();
  mocks.getShopApi.mockResolvedValue({
    adminOrders: {
      list: mocks.list,
      getById: mocks.getById,
      update: mocks.update,
      cancel: mocks.cancel,
    },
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

  it('cancels a cancelable order after confirmation, then reloads the detail', async () => {
    mocks.getById.mockResolvedValue(detail);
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
    expect(await screen.findByRole('status')).toHaveTextContent('주문을 취소했습니다.');
    expect(mocks.getById.mock.calls.length).toBeGreaterThanOrEqual(2);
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

  it('keeps cancel locked until the detail refetch finishes after a failed cancel', async () => {
    let resolveRefetch: (value: typeof detail) => void = () => undefined;
    mocks.getById.mockResolvedValueOnce(detail).mockImplementation(
      () =>
        new Promise<unknown>((resolve) => {
          resolveRefetch = resolve;
        }),
    );
    mocks.cancel.mockRejectedValue(
      new ApiError('HTTP', '서버 원문', { status: 502, serverCode: 'CANCEL_FAILED' }),
    );
    renderAt('/orders/7');
    await screen.findByText('작업 장갑');

    await userEvent.type(screen.getByLabelText(/취소 사유/), '변심');
    await userEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await userEvent.click(await screen.findByRole('button', { name: '주문 취소 실행' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('주문 취소 처리에 실패했습니다.');
    await waitFor(() => expect(mocks.getById).toHaveBeenCalledTimes(2));
    // 재조회가 끝나기 전에는 같은 상태(PAID 등)라도 수동 재전송을 막습니다.
    expect(screen.getByRole('button', { name: '주문 취소' })).toBeDisabled();

    resolveRefetch(detail);
    await waitFor(() => expect(screen.getByRole('button', { name: '주문 취소' })).toBeEnabled());
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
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

    expect(await screen.findByRole('status')).toHaveTextContent('취소 요청을 처리하고 있습니다.');
    expect(mocks.cancel).toHaveBeenCalledTimes(1);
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

  it('does not send real bulk invoice updates while transition rules are pending', async () => {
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
    mocks.update.mockResolvedValueOnce(detail).mockRejectedValueOnce(new Error('서버 오류'));
    renderAt('/orders');
    await screen.findByText('ORD-7');
    expect(screen.getByRole('button', { name: '선택 주문 송장 등록' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'ORD-7 선택' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'ORD-8 선택' })).toBeDisabled();
    expect(screen.queryByRole('checkbox', { name: /전체 선택/ })).not.toBeInTheDocument();
    expect(screen.getByText(/송장 등록은 아직 이 화면에서 사용할 수 없습니다/)).toBeInTheDocument();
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
