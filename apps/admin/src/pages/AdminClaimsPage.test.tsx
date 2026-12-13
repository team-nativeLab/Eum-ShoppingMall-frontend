import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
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
async function renderCancelClaim(options: {
  claim: AdminClaim;
  orderStatus: string;
  orderOverrides?: Record<string, unknown>;
  banks?: { code: string; name: string }[];
  bankError?: boolean;
  additionalClaims?: AdminClaim[];
}) {
  window.localStorage.clear();
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { request: vi.fn(async (_name, _options, callback) => callback({})) },
  });
  const claimItems = [options.claim, ...(options.additionalClaims ?? [])];
  const completeAdmin = vi.fn().mockResolvedValue(options.claim);
  const listPage = vi.fn().mockResolvedValue({
    content: claimItems,
    page: 0,
    size: 20,
    totalElements: 1,
    totalPages: 1,
  });
  const getClaim = vi
    .fn()
    .mockImplementation(
      async (claimId: string) => claimItems.find((claim) => claim.id === claimId) ?? options.claim,
    );
  const getOrder = vi.fn().mockImplementation(async (orderId: string) => {
    const orderClaim = claimItems.find((claim) => claim.orderId === orderId) ?? options.claim;
    return {
      id: orderClaim.orderId,
      status: orderClaim.id === options.claim.id ? options.orderStatus : 'PAID',
      cancellable: true,
      refundAccountRequired: false,
      ...(orderClaim.id === options.claim.id ? options.orderOverrides : {}),
    };
  });
  const listRefundBanks = options.bankError
    ? vi.fn().mockRejectedValue(new Error('bank list unavailable'))
    : vi.fn().mockResolvedValue(options.banks ?? [{ code: '004', name: '은행' }]);
  apiMocks.getShopApi.mockResolvedValue({
    claims: { adminListPage: listPage, adminGetById: getClaim, completeAdmin },
    adminOrders: { getById: getOrder },
    orders: { listRefundBanks },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <AdminClaimsPage />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const claimSelectionButtons = await screen.findAllByRole('button', { name: /취소 신청/ });
  const initialClaimButton = claimSelectionButtons[0];
  if (!initialClaimButton) throw new Error('초기 취소 클레임 버튼을 찾지 못했습니다.');
  await user.click(initialClaimButton);
  return { user, cancel: completeAdmin, getClaim, getOrder, listRefundBanks };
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

  it('허용 상태(결제 완료)의 취소 신청은 completeAdmin 계약으로 사유를 전송한다', async () => {
    const { user, cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
    });

    await confirmOrderCancel(user);

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith('claim-1', {
      claimType: 'cancel',
      reason: '단순 변심',
    });
  });

  it('환불 계좌가 필요한 취소는 입력값을 검증해 completeAdmin payload에만 보낸다', async () => {
    const { user, cancel, listRefundBanks } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
      orderOverrides: { refundAccountRequired: true },
    });

    const bankSelect = await screen.findByRole('combobox', { name: '은행' });
    const accountInput = screen.getByRole('textbox', { name: '계좌번호' });
    const holderInput = screen.getByRole('textbox', { name: '예금주' });
    expect(listRefundBanks).toHaveBeenCalledTimes(1);
    expect(accountInput).toHaveAttribute('autocomplete', 'off');
    expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();

    await user.selectOptions(bankSelect, '004');
    await user.type(accountInput, '0123456789');
    await user.type(holderInput, '홍길동');
    await confirmOrderCancel(user);

    expect(cancel).toHaveBeenCalledWith('claim-1', {
      claimType: 'cancel',
      reason: '단순 변심',
      refundAccount: {
        bankCode: '004',
        accountNumber: '0123456789',
        holderName: '홍길동',
      },
    });
    expect(JSON.stringify(window.localStorage)).not.toContain('0123456789');
    expect(screen.getByRole('textbox', { name: '계좌번호' })).toHaveValue('');
  });

  it('은행 목록 조회 실패 시 취소를 막고 재시도를 안내한다', async () => {
    const { cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
      orderOverrides: { refundAccountRequired: true },
      bankError: true,
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /은행 목록을 불러오지 못했거나 비어 있습니다/,
    );
    expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('은행 목록이 비어 있으면 취소를 막는다', async () => {
    const { cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
      orderOverrides: { refundAccountRequired: true },
      banks: [],
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /은행 목록을 불러오지 못했거나 비어 있습니다/,
    );
    expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('계좌번호 형식이 잘못되면 취소 요청을 보내지 않는다', async () => {
    const { user, cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
      orderOverrides: { refundAccountRequired: true },
    });
    await user.selectOptions(await screen.findByRole('combobox', { name: '은행' }), '004');
    await user.type(screen.getByRole('textbox', { name: '계좌번호' }), 'abc');
    await user.type(screen.getByRole('textbox', { name: '예금주' }), '홍길동');

    expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('취소 확인 모달을 닫으면 환불 계좌 draft를 지운다', async () => {
    const { user } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
      orderOverrides: { refundAccountRequired: true },
    });
    await user.selectOptions(await screen.findByRole('combobox', { name: '은행' }), '004');
    await user.type(screen.getByRole('textbox', { name: '계좌번호' }), '0123456789');
    await user.type(screen.getByRole('textbox', { name: '예금주' }), '홍길동');
    await user.click(screen.getByRole('button', { name: '주문 취소 처리' }));
    await user.click(await screen.findByRole('button', { name: '돌아가기' }));

    expect(screen.getByRole('textbox', { name: '계좌번호' })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: '예금주' })).toHaveValue('');
  });

  it('취소 확인 다이얼로그에서 취소하면 환불 계좌 draft를 지운다', async () => {
    const { user, cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
      orderOverrides: { refundAccountRequired: true },
    });
    await user.selectOptions(await screen.findByRole('combobox', { name: '은행' }), '004');
    await user.type(screen.getByRole('textbox', { name: '계좌번호' }), '0123456789');
    await user.type(screen.getByRole('textbox', { name: '예금주' }), '홍길동');
    await user.click(screen.getByRole('button', { name: '주문 취소 처리' }));
    await user.click(await screen.findByRole('button', { name: '완료 처리' }));
    await user.click(await screen.findByRole('button', { name: /^취소$/ }));

    expect(screen.getByRole('textbox', { name: '계좌번호' })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: '예금주' })).toHaveValue('');
    expect(cancel).not.toHaveBeenCalled();
  });

  it('취소 marker가 있으면 재요청하지 않는다', async () => {
    const { cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
    });
    const markerKey = 'eum.admin.claim-cancel.pending.claim-1.order-1';
    window.localStorage.setItem(markerKey, 'pending');
    window.dispatchEvent(
      new StorageEvent('storage', { key: markerKey, newValue: 'pending', oldValue: null }),
    );

    expect(await screen.findByText(/취소 요청 결과를 확인 중입니다/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('새로고침에서 완료 전이가 확인되면 pending marker를 compare-and-remove 한다', async () => {
    const { user, cancel, getOrder } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
    });
    const markerKey = 'eum.admin.claim-cancel.pending.claim-1.order-1';
    window.localStorage.setItem(markerKey, 'pending');
    window.dispatchEvent(
      new StorageEvent('storage', { key: markerKey, newValue: 'pending', oldValue: null }),
    );
    getOrder.mockResolvedValueOnce({
      id: 'order-1',
      status: 'CANCELED',
      cancellable: false,
      refundAccountRequired: false,
    });

    await user.click(await screen.findByRole('button', { name: '주문·신청 상태 새로고침' }));

    await waitFor(() => expect(window.localStorage.getItem(markerKey)).toBeNull());
    expect(screen.getByRole('button', { name: '취소 신청 완료' })).toBeEnabled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('CANCEL_REQUESTED 주문은 cancellable=false여도 pending marker를 유지한다', async () => {
    const { user, getOrder } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
    });
    const markerKey = 'eum.admin.claim-cancel.pending.claim-1.order-1';
    window.localStorage.setItem(markerKey, 'pending');
    window.dispatchEvent(
      new StorageEvent('storage', { key: markerKey, newValue: 'pending', oldValue: null }),
    );
    getOrder.mockResolvedValueOnce({
      id: 'order-1',
      status: 'CANCEL_REQUESTED',
      cancellable: false,
      refundAccountRequired: false,
    });

    await user.click(await screen.findByRole('button', { name: '주문·신청 상태 새로고침' }));

    await waitFor(() => expect(getOrder).toHaveBeenCalled());
    expect(window.localStorage.getItem(markerKey)).toBe('pending');
    expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
  });

  it('202 응답 후 fresh 취소 전이가 확인되면 marker를 제거하고 서버 상태를 보여 준다', async () => {
    const { user, cancel, getOrder } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
    });
    cancel.mockRejectedValueOnce(
      new ApiError('HTTP', '취소 결과 확인 필요', {
        status: 202,
        serverCode: 'CANCEL_PENDING_CONFIRMATION',
      }),
    );
    let isPreflightRead = true;
    getOrder.mockImplementation(async () => {
      if (isPreflightRead) {
        isPreflightRead = false;
        return {
          id: 'order-1',
          status: 'PAID',
          cancellable: true,
          refundAccountRequired: false,
        };
      }
      return {
        id: 'order-1',
        status: 'CANCELED',
        cancellable: false,
        refundAccountRequired: false,
      };
    });

    await confirmOrderCancel(user);

    const markerKey = 'eum.admin.claim-cancel.pending.claim-1.order-1';
    await waitFor(() => expect(window.localStorage.getItem(markerKey)).toBeNull());
    expect(
      await screen.findByText('취소 요청 후 서버의 최신 주문·신청 상태를 확인했습니다.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '취소 신청 완료' })).toBeEnabled();
  });

  it('다른 탭에서 marker가 지워져도 fresh 전이가 없으면 잠금을 복구한다', async () => {
    const { cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
    });
    const markerKey = 'eum.admin.claim-cancel.pending.claim-1.order-1';
    window.localStorage.setItem(markerKey, 'pending');
    window.dispatchEvent(
      new StorageEvent('storage', { key: markerKey, newValue: 'pending', oldValue: null }),
    );
    expect(await screen.findByText(/취소 요청 결과를 확인 중입니다/)).toBeInTheDocument();

    window.localStorage.removeItem(markerKey);
    window.dispatchEvent(
      new StorageEvent('storage', { key: markerKey, newValue: null, oldValue: 'pending' }),
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
      expect(window.localStorage.getItem(markerKey)).toBe('pending');
    });
    expect(cancel).not.toHaveBeenCalled();
  });

  it.each(['CANCELED', 'EXPIRED'])(
    '%s 주문은 계좌 입력 없이 취소 클레임을 완료 처리한다',
    async (orderStatus) => {
      const { user, cancel } = await renderCancelClaim({
        claim: createCancelClaim(),
        orderStatus,
        orderOverrides: { cancellable: false, refundAccountRequired: true },
      });

      expect(screen.queryByRole('textbox', { name: '계좌번호' })).not.toBeInTheDocument();
      const processSection = screen.getByRole('region', { name: '신청 처리' });
      await user.click(within(processSection).getByRole('button', { name: '취소 신청 완료' }));
      await user.click(await screen.findByRole('button', { name: '완료 처리' }));
      await user.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: '취소 신청 완료' }),
      );

      expect(cancel).toHaveBeenCalledWith('claim-1', {
        claimType: 'cancel',
        reason: '단순 변심',
      });
    },
  );

  it('A 클레임 marker 삭제 확인이 대기 중이어도 B 클레임 취소 잠금에 영향을 주지 않는다', async () => {
    const claimA = createCancelClaim();
    const claimB = createCancelClaim({ id: 'claim-2', orderId: 'order-2' });
    const { user, getOrder } = await renderCancelClaim({
      claim: claimA,
      orderStatus: 'PAID',
      additionalClaims: [claimB],
    });
    const markerA = 'eum.admin.claim-cancel.pending.claim-1.order-1';
    const markerB = 'eum.admin.claim-cancel.pending.claim-2.order-2';
    window.localStorage.setItem(markerA, 'pending');
    window.dispatchEvent(
      new StorageEvent('storage', { key: markerA, newValue: 'pending', oldValue: null }),
    );
    await screen.findByText(/취소 요청 결과를 확인 중입니다/);

    let finishOrderARead: ((order: unknown) => void) | undefined;
    let markOrderAReadStarted: (() => void) | undefined;
    const orderAReadStarted = new Promise<void>((resolve) => {
      markOrderAReadStarted = resolve;
    });
    const delayedOrderA = new Promise<unknown>((resolve) => {
      finishOrderARead = resolve;
    });
    let shouldDelayOrderA = true;
    getOrder.mockImplementation(async (orderId: string) => {
      if (orderId === 'order-1' && shouldDelayOrderA) {
        shouldDelayOrderA = false;
        markOrderAReadStarted?.();
        return delayedOrderA;
      }
      return {
        id: orderId,
        status: 'PAID',
        cancellable: true,
        refundAccountRequired: false,
      };
    });

    window.localStorage.removeItem(markerA);
    window.dispatchEvent(
      new StorageEvent('storage', { key: markerA, newValue: null, oldValue: 'pending' }),
    );
    await orderAReadStarted;

    const claimSelectionButtons = screen.getAllByRole('button', { name: /취소 신청/ });
    const nextClaimButton = claimSelectionButtons[1];
    if (!nextClaimButton) throw new Error('두 번째 취소 클레임 버튼을 찾지 못했습니다.');
    await user.click(nextClaimButton);
    await screen.findByRole('heading', { name: /취소 신청 · 주문 ID order-2/ });
    await user.click(await screen.findByRole('button', { name: '주문·신청 상태 새로고침' }));

    await waitFor(() => {
      expect(window.localStorage.getItem(markerB)).toBeNull();
      expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeEnabled();
    });

    finishOrderARead?.({
      id: 'order-1',
      status: 'PAID',
      cancellable: true,
      refundAccountRequired: false,
    });
    await waitFor(() => {
      expect(window.localStorage.getItem(markerB)).toBeNull();
      expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeEnabled();
    });
  });

  it('fresh revalidation에서 주문 상태가 바뀌면 취소 POST를 보내지 않는다', async () => {
    const { user, cancel, getOrder } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
    });
    getOrder.mockResolvedValueOnce({
      id: 'order-1',
      status: 'PENDING',
      cancellable: false,
      refundAccountRequired: false,
    });

    await confirmOrderCancel(user);

    expect(cancel).not.toHaveBeenCalled();
    expect(
      await screen.findByText(/최신 주문·신청 상태가 변경되어 취소를 보내지 않았습니다/),
    ).toBeInTheDocument();
  });

  it.each([
    ['false', { cancellable: false }],
    ['null', { cancellable: null }],
    ['missing', { cancellable: undefined }],
  ])('서버 cancellable 값이 %s이면 취소를 막는다', async (_label, orderOverrides) => {
    const { cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
      orderOverrides,
    });

    expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it.each([null, undefined])(
    'refundAccountRequired가 %s이면 취소를 fail-closed 차단한다',
    async (refundAccountRequired) => {
      const { cancel } = await renderCancelClaim({
        claim: createCancelClaim(),
        orderStatus: 'PAID',
        orderOverrides: { refundAccountRequired },
      });

      expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
      expect(cancel).not.toHaveBeenCalled();
    },
  );

  it('취소 클레임의 PENDING 주문 처리를 차단한다', async () => {
    const { cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PENDING',
    });

    const processSection = screen.getByRole('region', { name: '신청 처리' });
    expect(within(processSection).getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
    expect(
      within(processSection).getByText(/현재 주문 상태에서는 주문 취소를 처리할 수 없습니다/),
    ).toBeInTheDocument();
    expect(cancel).not.toHaveBeenCalled();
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

  it('취소 사유가 정확히 200자면 취소 클레임 완료를 요청한다', async () => {
    const reason = 'a'.repeat(200);
    const { user, cancel } = await renderCancelClaim({
      claim: createCancelClaim({ reason }),
      orderStatus: 'PAID',
    });

    await confirmOrderCancel(user);

    expect(cancel).toHaveBeenCalledWith('claim-1', {
      claimType: 'cancel',
      reason,
    });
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
    ['408 timeout', new ApiError('HTTP', '요청 시간 초과', { status: 408 })],
    ['network 오류', new ApiError('NETWORK', '서버에 연결할 수 없습니다.')],
  ])('%s에서는 재호출하지 않고 확인 안내를 보여 준다', async (_label, pendingError) => {
    const { user, cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
    });
    cancel.mockRejectedValueOnce(pendingError);

    await confirmOrderCancel(user);

    expect(
      await screen.findByText(
        '취소 처리를 확인하고 있습니다. 중복 요청하지 말고 주문 상태를 다시 확인해 주세요.',
      ),
    ).toBeInTheDocument();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
  });

  it('불확정 서버 오류는 원문을 숨기고 pending 잠금을 유지한다', async () => {
    const { user, cancel } = await renderCancelClaim({
      claim: createCancelClaim(),
      orderStatus: 'PAID',
    });
    cancel.mockRejectedValueOnce(new ApiError('HTTP', '서버 원문 주문 취소 오류', { status: 500 }));

    await confirmOrderCancel(user);

    expect(
      await screen.findByText(
        '취소 처리를 확인하고 있습니다. 중복 요청하지 말고 주문 상태를 다시 확인해 주세요.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('서버 원문 주문 취소 오류')).not.toBeInTheDocument();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '주문 취소 처리' })).toBeDisabled();
  });
});
