import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@eum/api/errors';
import type { AdminClaim } from '@eum/api/types';
import { AdminClaimsPage } from './AdminClaimsPage';

const apiMocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));

/** 취소 신청 한 건. 사유와 주문 상태는 테스트마다 바꿉니다. */
function createCancelClaim(overrides: Partial<AdminClaim> = {}): AdminClaim {
  return {
    id: 'claim-1',
    orderId: 'order-1',
    type: 'cancel',
    status: 'processing',
    reason: '단순 변심',
    requestedAt: '2026-12-01T10:00:00Z',
    adminMemo: '',
    statusHistory: [],
    items: [],
    ...overrides,
  } as AdminClaim;
}

/** 클레임 화면을 렌더하고 취소 신청을 선택한 뒤 필요한 mock을 연결합니다. */
async function renderCancelClaim(options: { claim: AdminClaim; orderStatus: string }) {
  const cancel = vi.fn().mockResolvedValue({});
  const listPage = vi.fn().mockResolvedValue({
    content: [options.claim],
    page: 0,
    size: 20,
    totalElements: 1,
    totalPages: 1,
  });
  const getClaim = vi.fn().mockResolvedValue(options.claim);
  const getOrder = vi
    .fn()
    .mockResolvedValue({ id: options.claim.orderId, status: options.orderStatus });
  apiMocks.getShopApi.mockResolvedValue({
    claims: { adminListPage: listPage, adminGetById: getClaim },
    adminOrders: { getById: getOrder, cancel },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <AdminClaimsPage />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /취소 신청/ }));
  return { user, cancel, getOrder };
}

/** 처리 내용 영역에서 완료 버튼을 누르고, 모달과 확인 다이얼로그를 차례로 확인합니다. */
async function confirmOrderCancel(user: ReturnType<typeof userEvent.setup>) {
  const processSection = screen.getByRole('region', { name: '신청 처리' });
  await user.click(within(processSection).getByRole('button', { name: '주문 취소 처리' }));
  await user.click(await screen.findByRole('button', { name: '완료 처리' }));
  await user.click(await screen.findByRole('button', { name: '주문 취소 요청' }));
}

describe('Admin 클레임 real API 계약', () => {
  it('실제 클레임 목록 API를 조회하고 빈 결과를 표시한다', async () => {
    const listPage = vi.fn().mockResolvedValue({
      content: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    });
    apiMocks.getShopApi.mockResolvedValue({ claims: { adminListPage: listPage } });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <AdminClaimsPage />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: '취소·반품·교환' })).toBeInTheDocument();
    expect(await screen.findByText('조건에 맞는 신청이 없습니다')).toBeInTheDocument();
    expect(apiMocks.getShopApi).toHaveBeenCalled();
    expect(listPage).toHaveBeenCalledWith(
      expect.objectContaining({ page: 0, size: 20 }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('허용 상태(결제 완료)의 취소 신청은 사유를 그대로 실어 주문 취소를 요청한다', async () => {
    const { user, cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
    });

    await confirmOrderCancel(user);

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith('order-1', { reason: '단순 변심' });
  });

  it('허용 상태가 아니면 완료 버튼을 비활성화하고 이유를 안내하며 취소를 호출하지 않는다', async () => {
    const { cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'SHIPPED',
    });

    const processSection = screen.getByRole('region', { name: '신청 처리' });
    expect(within(processSection).getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
    expect(
      await within(processSection).findByText(
        /현재 주문 상태에서는 주문 취소를 처리할 수 없습니다/,
      ),
    ).toBeInTheDocument();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('취소 사유가 비어 있으면 버튼을 비활성화하고 주문 취소를 호출하지 않는다', async () => {
    const { cancel } = await renderCancelClaim({
      claim: createCancelClaim({ reason: '   ' }),
      orderStatus: 'PREPARING',
    });

    const processSection = screen.getByRole('region', { name: '신청 처리' });
    expect(within(processSection).getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
    expect(
      await within(processSection).findByText(
        '취소 사유는 1~200자여야 해서 주문 취소를 처리할 수 없습니다.',
      ),
    ).toBeInTheDocument();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('취소 사유가 201자면 버튼을 비활성화하고 주문 취소를 호출하지 않는다', async () => {
    const { cancel } = await renderCancelClaim({
      claim: createCancelClaim({ reason: 'a'.repeat(201) }),
      orderStatus: 'PAID',
    });

    const processSection = screen.getByRole('region', { name: '신청 처리' });
    expect(within(processSection).getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
    expect(
      await within(processSection).findByText(
        '취소 사유는 1~200자여야 해서 주문 취소를 처리할 수 없습니다.',
      ),
    ).toBeInTheDocument();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('취소 사유가 정확히 200자면 주문 취소를 요청한다', async () => {
    const reason = 'a'.repeat(200);
    const { user, cancel } = await renderCancelClaim({
      claim: createCancelClaim({ reason }),
      orderStatus: 'PAID',
    });

    await confirmOrderCancel(user);

    expect(cancel).toHaveBeenCalledWith('order-1', { reason });
  });

  it.each([
    ['202 응답', new ApiError('HTTP', '주문 취소 결과 확인이 필요합니다.', { status: 202 })],
    [
      'CANCEL_PENDING_CONFIRMATION 응답',
      new ApiError('HTTP', '주문 취소 결과 확인이 필요합니다.', {
        status: 500,
        serverCode: 'CANCEL_PENDING_CONFIRMATION',
      }),
    ],
  ])('%s에서는 재호출하지 않고 확인 안내를 보여 준다', async (_label, pendingError) => {
    const { user, cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
    });
    cancel.mockRejectedValueOnce(pendingError);

    await confirmOrderCancel(user);

    expect(
      await screen.findByText(
        '취소 요청을 처리하고 있습니다. 잠시 후 주문 상태를 다시 확인해 주세요.',
      ),
    ).toBeInTheDocument();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('실패 응답은 서버 원문 대신 고정 안내를 보여 주고 재호출하지 않는다', async () => {
    const { user, cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
    });
    cancel.mockRejectedValueOnce(new ApiError('HTTP', '서버 원문 주문 취소 오류', { status: 500 }));

    await confirmOrderCancel(user);

    expect(
      await screen.findByText(
        '주문 취소에 실패했습니다. 잠시 후 목록을 새로고침하고 다시 시도해 주세요.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('서버 원문 주문 취소 오류')).not.toBeInTheDocument();
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
