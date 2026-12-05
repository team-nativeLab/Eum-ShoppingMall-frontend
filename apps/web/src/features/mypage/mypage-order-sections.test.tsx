import type { BuyerOrderSummary, PagedResult } from '@eum/api/types';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptedOrderNoticeStorageKey } from '@/features/checkout/accepted-order-notice';
import {
  orderRetryStorageKey,
  resetOrderRetryMemoryForTests,
} from '@/features/checkout/order-idempotency-storage';
import { BuyerOrdersView } from './mypage-order-sections';

const mocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  apiMode: 'mock' as 'mock' | 'real',
  member: { id: 'mem-001', name: '첫 회원' } as { id: string; name: string },
}));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));
vi.mock('@/lib/api-config', () => ({ getWebApiConfig: () => ({ mode: mocks.apiMode }) }));
vi.mock('@/features/auth/member-session', () => ({
  useMemberSession: () => ({ member: mocks.member }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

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
/** 미확인 시도 시각(2026-12-01T10:00Z) 이후에 만들어진 주문입니다. "접수됨" 후보가 됩니다. */
const laterOrder: BuyerOrderSummary = {
  ...firstOrder,
  orderNo: 'EUM-2026-010',
  orderName: '안전장갑 1개',
  createdAt: '2026-12-01T12:00:00.000Z',
};
const firstPage: PagedResult<BuyerOrderSummary> = {
  items: [firstOrder],
  page: 0,
  pageSize: 1,
  totalCount: 2,
};
const laterPage: PagedResult<BuyerOrderSummary> = {
  items: [laterOrder],
  page: 0,
  pageSize: 1,
  totalCount: 1,
};

const unknownAttemptedAt = '2026-12-01T10:00:00.000Z';
const noticeText = '최근 접수된 주문이 있습니다. 주문 내역에서 확인해 주세요';
const unverifiedText = '접수 여부를 확인해야 하는 주문이 있습니다. 주문 내역에서 확인해 주세요';
const unconfirmedQuestion = '이 주문을 시도한 뒤 주문 목록에 같은 주문이 있나요?';
const corruptText = '저장된 주문 기록을 읽을 수 없습니다. 브라우저 저장 데이터를 확인해 주세요';

/** 확인 필요 표식을 회원 하나 분량으로 넣습니다. 다른 회원의 기록은 건드리지 않습니다. */
function seedUnknownAttempt(memberId = 'mem-001', overrides: Record<string, unknown> = {}) {
  window.localStorage.setItem(
    orderRetryStorageKey(memberId),
    JSON.stringify({ memberId, state: 'unknown', attemptedAt: unknownAttemptedAt, ...overrides }),
  );
}

function seedAcceptedNotice(memberId = 'mem-001') {
  window.localStorage.setItem(
    acceptedOrderNoticeStorageKey(memberId),
    JSON.stringify({
      kind: 'accepted',
      memberId,
      orderNo: 'EUM-2026-009',
      createdAt: '2026-12-01T10:00:00.000Z',
    }),
  );
}

function readRecord(memberId: string): Record<string, unknown> | undefined {
  const raw = window.localStorage.getItem(orderRetryStorageKey(memberId));
  return raw === null ? undefined : (JSON.parse(raw) as Record<string, unknown>);
}

function readNotice(memberId: string): Record<string, unknown> | undefined {
  const raw = window.localStorage.getItem(acceptedOrderNoticeStorageKey(memberId));
  return raw === null ? undefined : (JSON.parse(raw) as Record<string, unknown>);
}

beforeEach(() => {
  mocks.getShopApi.mockReset();
  mocks.member = { id: 'mem-001', name: '첫 회원' };
  mocks.apiMode = 'mock';
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetOrderRetryMemoryForTests();
});

describe('BuyerOrdersView 접수 알림', () => {
  it('현재 회원의 접수 알림을 상단에 보여 주고, 확인하면 그 알림만 지운다', async () => {
    seedAcceptedNotice('mem-001');
    mocks.getShopApi.mockResolvedValue({ orders: {} });
    render(<BuyerOrdersView orderPage={firstPage} />);

    expect(await screen.findByText(noticeText)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '확인' }));

    expect(screen.queryByText(noticeText)).not.toBeInTheDocument();
    expect(readNotice('mem-001')).toBeUndefined();
  });

  it('저장된 접수 알림이 없으면 안내를 보여 주지 않는다', async () => {
    render(<BuyerOrdersView orderPage={firstPage} />);

    await waitFor(() => expect(screen.getByText(/주문 1건 표시/)).toBeInTheDocument());
    expect(screen.queryByText(noticeText)).not.toBeInTheDocument();
  });

  it('다른 회원의 접수 알림은 현재 회원에게 보여 주지 않는다', async () => {
    seedAcceptedNotice('mem-002');
    render(<BuyerOrdersView orderPage={firstPage} />);

    await waitFor(() => expect(screen.getByText(/주문 1건 표시/)).toBeInTheDocument());
    expect(screen.queryByText(noticeText)).not.toBeInTheDocument();
  });
});

describe('BuyerOrdersView 미확인 주문 패널', () => {
  it('미확인 주문이 있으면 패널을 보여 주고, 목록을 자동으로 판정하지 않으며 시도 이전 주문은 접수됨 후보가 아니다', async () => {
    seedUnknownAttempt('mem-001');
    const listBuyerSummaries = vi.fn();
    mocks.getShopApi.mockResolvedValue({ orders: { listBuyerSummaries } });
    render(<BuyerOrdersView orderPage={firstPage} />);

    expect(await screen.findByText(unconfirmedQuestion)).toBeInTheDocument();
    expect(screen.getByText(/주문 1건 표시/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '접수됨' })).toBeDisabled();
    // firstPage는 1건만 읽은 상태(전체 2건)라 "접수 안 됨"을 열지 않습니다.
    expect(screen.getByRole('button', { name: '접수 안 됨' })).toBeDisabled();
    expect(screen.getByText('주문 내역 전체를 확인한 뒤 다시 와 주세요')).toBeInTheDocument();
    expect(mocks.getShopApi).not.toHaveBeenCalled();
    expect(listBuyerSummaries).not.toHaveBeenCalled();
    expect(readRecord('mem-001')?.unknown).toBeUndefined();
    expect(readRecord('mem-001')?.state).toBe('unknown');
  });

  it('접수됨은 시도 이후 주문 중 고른 주문번호로 접수 알림을 남기고 이 회원의 표식만 지운다', async () => {
    seedUnknownAttempt('mem-001');
    seedUnknownAttempt('mem-002');
    render(<BuyerOrdersView orderPage={laterPage} />);

    fireEvent.click(await screen.findByRole('radio', { name: /안전장갑 1개/ }));
    fireEvent.click(screen.getByRole('button', { name: '접수됨' }));

    expect(await screen.findByText(noticeText)).toBeInTheDocument();
    expect(screen.queryByText(unconfirmedQuestion)).not.toBeInTheDocument();
    expect(readRecord('mem-001')).toBeUndefined();
    expect(readRecord('mem-002')).toMatchObject({ state: 'unknown' });
    expect(readNotice('mem-001')).toEqual({
      kind: 'accepted',
      memberId: 'mem-001',
      orderNo: 'EUM-2026-010',
      createdAt: expect.any(String),
    });
  });

  it('접수 안 됨은 확인 대화상자를 거친 뒤에만 이 회원의 표식을 지우고 접수 알림은 남기지 않는다', async () => {
    seedUnknownAttempt('mem-001');
    seedUnknownAttempt('mem-002');
    render(<BuyerOrdersView orderPage={laterPage} />);

    fireEvent.click(await screen.findByRole('button', { name: '접수 안 됨' }));
    expect(screen.getByText('같은 주문이 목록에 없는지 확인했나요?')).toBeInTheDocument();
    expect(screen.getByText(/읽은 주문 1건 \/ 전체 1건/)).toBeInTheDocument();
    expect(readRecord('mem-001')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: '확인' }));

    await waitFor(() => expect(screen.queryByText(unconfirmedQuestion)).not.toBeInTheDocument());
    expect(screen.queryByText(noticeText)).not.toBeInTheDocument();
    expect(readRecord('mem-001')).toBeUndefined();
    expect(readRecord('mem-002')).toMatchObject({ state: 'unknown' });
    expect(readNotice('mem-001')).toBeUndefined();
  });

  it('진행 중 요청이 2분 안이면 답변 버튼을 막고 응답을 기다린다는 안내를 보여 준다', async () => {
    const sentAt = new Date().toISOString();
    seedUnknownAttempt('mem-001', { inFlight: true, sentAt });
    render(<BuyerOrdersView orderPage={laterPage} />);

    expect(
      await screen.findByText('응답을 기다리는 중입니다. 잠시 뒤에 다시 답할 수 있습니다.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '접수됨' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '접수 안 됨' })).toBeDisabled();
  });

  it('진행 중 요청이 2분을 넘었으면 답변을 허용한다', async () => {
    const sentAt = new Date(Date.now() - 3 * 60 * 1000).toISOString();
    seedUnknownAttempt('mem-001', { inFlight: true, sentAt });
    render(<BuyerOrdersView orderPage={laterPage} />);

    expect(await screen.findByText(unconfirmedQuestion)).toBeInTheDocument();
    expect(
      screen.queryByText('응답을 기다리는 중입니다. 잠시 뒤에 다시 답할 수 있습니다.'),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '접수 안 됨' })).toBeEnabled();
  });

  it('저장 값이 손상되면 안내만 보여 주고 답변을 받지 않으며 저장 값을 바꾸지 않는다', async () => {
    const corrupt = '{broken';
    window.localStorage.setItem(orderRetryStorageKey('mem-001'), corrupt);
    render(<BuyerOrdersView orderPage={firstPage} />);

    expect(await screen.findByText(corruptText)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '접수 안 됨' })).not.toBeInTheDocument();
    expect(window.localStorage.getItem(orderRetryStorageKey('mem-001'))).toBe(corrupt);
  });

  it('다른 회원의 미확인 주문은 이 회원의 패널이나 배너를 만들지 않는다', async () => {
    seedUnknownAttempt('mem-002');
    mocks.getShopApi.mockResolvedValue({ orders: {} });
    render(<BuyerOrdersView orderPage={firstPage} />);

    await waitFor(() => expect(screen.getByText(/주문 1건 표시/)).toBeInTheDocument());
    expect(mocks.getShopApi).not.toHaveBeenCalled();
    expect(screen.queryByText(unconfirmedQuestion)).not.toBeInTheDocument();
    expect(screen.queryByText(unverifiedText)).not.toBeInTheDocument();
    expect(readRecord('mem-002')).toMatchObject({ state: 'unknown' });
  });
});

describe('BuyerOrdersView 접수됨 후보 창과 목록 완료 조건', () => {
  it('시도 직전 4분 전에 만들어진 주문도 접수됨 후보로 보여 준다', async () => {
    seedUnknownAttempt('mem-001');
    const earlyOrder: BuyerOrderSummary = {
      ...laterOrder,
      orderNo: 'EUM-2026-011',
      orderName: '안전모 2개',
      createdAt: '2026-12-01T09:56:00.000Z',
    };
    render(
      <BuyerOrdersView orderPage={{ items: [earlyOrder], page: 0, pageSize: 1, totalCount: 1 }} />,
    );

    expect(await screen.findByRole('radio', { name: /안전모 2개/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: '접수 안 됨' })).toBeEnabled();
  });

  it('목록을 끝까지 읽지 못했으면 접수 안 됨을 막고 주문 내역 전체를 확인하라고 안내한다', async () => {
    seedUnknownAttempt('mem-001');
    render(<BuyerOrdersView orderPage={firstPage} />);

    expect(
      await screen.findByText('주문 내역 전체를 확인한 뒤 다시 와 주세요'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '접수 안 됨' })).toBeDisabled();
    expect(
      screen.getByText('시도 시각 이후 주문을 찾지 못했습니다. 주문 내역 전체를 확인하세요.'),
    ).toBeInTheDocument();
  });

  it('타임아웃으로 남긴 진행 중 표식은 보낸 뒤 2분 동안 답변을 막는다', async () => {
    const sentAt = new Date(Date.now() - 90 * 1000).toISOString();
    seedUnknownAttempt('mem-001', { inFlight: true, sentAt });
    render(<BuyerOrdersView orderPage={laterPage} />);

    expect(
      await screen.findByText('응답을 기다리는 중입니다. 잠시 뒤에 다시 답할 수 있습니다.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '접수 안 됨' })).toBeDisabled();
  });
});

describe('BuyerOrdersView', () => {
  it('discards a cancel refund account verification response after account input changes', async () => {
    mocks.apiMode = 'real';
    let resolveVerification: ((valid: boolean) => void) | undefined;
    const verifyRefundAccount = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveVerification = resolve;
        }),
    );
    mocks.getShopApi.mockResolvedValue({
      orders: {
        getBuyerDetail: vi.fn().mockResolvedValue({
          orderNo: firstOrder.orderNo,
          refundAccountRequired: true,
        }),
        listRefundBanks: vi.fn().mockResolvedValue([{ code: '88', name: '신한은행' }]),
        verifyRefundAccount,
      },
    });
    render(<BuyerOrdersView orderPage={firstPage} />);
    fireEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    await screen.findByRole('combobox', { name: '환불 은행' });
    fireEvent.change(screen.getByRole('textbox', { name: '환불 계좌번호' }), {
      target: { value: '12345678' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '예금주' }), {
      target: { value: '목 회원' },
    });
    fireEvent.click(screen.getByRole('button', { name: '계좌 확인' }));
    await waitFor(() =>
      expect(verifyRefundAccount).toHaveBeenCalledWith(firstOrder.orderNo, {
        bankCode: '88',
        accountNumber: '12345678',
        holderName: '목 회원',
      }),
    );
    fireEvent.change(screen.getByRole('textbox', { name: '환불 계좌번호' }), {
      target: { value: '87654321' },
    });
    resolveVerification?.(true);

    expect(await screen.findByRole('alert')).toHaveTextContent('입력 정보가 바뀌었습니다');
    expect(screen.queryByText('환불 계좌를 확인했습니다.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '취소 요청' })).toBeDisabled();
  });

  it('취소 확인에서 주문 번호를 보여 주고 확인할 때 취소 API를 한 번 호출합니다', async () => {
    const cancelBuyerOrder = vi.fn().mockResolvedValue({ status: 'CANCELED', cancellable: false });
    const getBuyerDetail = vi.fn().mockResolvedValue({
      orderNo: firstOrder.orderNo,
      refundAccountRequired: false,
    });
    mocks.getShopApi.mockResolvedValue({ orders: { getBuyerDetail, cancelBuyerOrder } });
    render(<BuyerOrdersView orderPage={firstPage} />);

    fireEvent.click(screen.getByRole('button', { name: '주문 취소' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(firstOrder.orderNo);
    await waitFor(() => expect(getBuyerDetail).toHaveBeenCalledWith(firstOrder.orderNo));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '취소 요청' })).toBeEnabled(),
    );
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
