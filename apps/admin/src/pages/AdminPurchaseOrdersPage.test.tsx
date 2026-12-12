import { ApiError } from '@eum/api/errors';
import type { PurchaseLine, PurchaseSupplierGroup } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminPurchaseOrdersPage } from './AdminPurchaseOrdersPage';

const apiMocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  getCollection: vi.fn(),
  markSent: vi.fn(),
  update: vi.fn(),
}));

vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));

function buildLine(overrides: Partial<PurchaseLine> & Pick<PurchaseLine, 'key'>): PurchaseLine {
  return {
    orderNumber: 'ORD-1001',
    orderedAt: '2026-12-07T10:00:00+09:00',
    productName: '안전모',
    optionName: '흰색',
    quantity: 2,
    orderStatus: 'paid',
    sentAt: null,
    purchaseStage: 'waiting',
    ...overrides,
  };
}

const waitingLine = buildLine({ key: { orderId: 'ord-1', lineIndex: 0 } });

function buildSupplierGroup(overrides: Partial<PurchaseSupplierGroup> = {}): PurchaseSupplierGroup {
  return {
    supplierId: '39',
    supplierName: '한결 자재',
    orderDeadlineDays: 2,
    autoOrderEnabled: false,
    windowStartedAt: '2026-12-07T10:00:00+09:00',
    windowClosesAt: '2026-12-09T10:00:00+09:00',
    windowState: 'waiting',
    lines: [waitingLine],
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <AdminPurchaseOrdersPage />
    </QueryClientProvider>,
  );
  return queryClient;
}

/** 데이터가 그려진 뒤의 발주처 패널을 찾습니다(조회 완료 전에는 기다립니다). */
async function findSupplierPanel(supplierName: string) {
  const heading = await screen.findByRole('heading', { name: supplierName, level: 2 });
  const panel = heading.closest('section');
  if (!panel) throw new Error(`${supplierName} 패널을 찾을 수 없습니다.`);
  return within(panel);
}

describe('Admin 발주 관리 화면', () => {
  beforeEach(() => {
    Object.values(apiMocks).forEach((mock) => mock.mockReset());
    apiMocks.getCollection.mockResolvedValue([buildSupplierGroup()]);
    apiMocks.markSent.mockResolvedValue({
      updated: 1,
      skipped: 0,
      sentAt: '2026-12-08T09:00:00+09:00',
      updatedLines: [{ orderId: 'ord-1', lineIndex: 0 }],
      skippedLines: [],
    });
    apiMocks.update.mockResolvedValue({});
    apiMocks.getShopApi.mockResolvedValue({
      purchaseOrders: { getCollection: apiMocks.getCollection, markSent: apiMocks.markSent },
      adminOrders: { update: apiMocks.update },
    });
  });

  it('조회 중에는 로딩 상태를 보여 주고 완료 전에는 묶음을 그리지 않는다', async () => {
    apiMocks.getCollection.mockReturnValue(new Promise(() => {}));
    renderPage();

    expect(await screen.findByText('발주 현황을 불러오고 있습니다.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '한결 자재' })).not.toBeInTheDocument();
  });

  it('발주처 묶음의 이름·수집 상태·마감 기한·라인 수를 서버 값 그대로 보여 준다', async () => {
    apiMocks.getCollection.mockResolvedValue([
      buildSupplierGroup(),
      buildSupplierGroup({
        supplierId: '40',
        supplierName: '마감 발주처',
        orderDeadlineDays: 3,
        windowState: 'auto_target',
        autoOrderEnabled: true,
        windowClosesAt: '2026-12-10T10:00:00+09:00',
        lines: [],
      }),
    ]);
    renderPage();

    const panel = await findSupplierPanel('한결 자재');
    expect(panel.getByText('수집 중')).toBeInTheDocument();
    expect(panel.getByText('마감 기한 2일')).toBeInTheDocument();
    expect(panel.getByText('라인 1건')).toBeInTheDocument();
    expect(panel.getByRole('table', { name: '한결 자재 발주 라인' })).toBeInTheDocument();

    const closedPanel = await findSupplierPanel('마감 발주처');
    expect(closedPanel.getByText('자동 발주 대상')).toBeInTheDocument();
    expect(closedPanel.getByText('마감 기한 3일')).toBeInTheDocument();
    expect(closedPanel.getByText('이 발주처의 발주 대상 주문이 없습니다')).toBeInTheDocument();
  });

  it('마감 기한이 null인 묶음은 마감 기한과 마감 시각을 "—"로 보여 준다', async () => {
    apiMocks.getCollection.mockResolvedValue([
      buildSupplierGroup({
        supplierId: null,
        supplierName: '발주처 미지정',
        orderDeadlineDays: null,
        windowClosesAt: null,
        autoOrderEnabled: false,
      }),
    ]);
    renderPage();

    const panel = await findSupplierPanel('발주처 미지정');
    expect(panel.getByText('마감 기한 —')).toBeInTheDocument();
    expect(panel.getByText('수집 마감 —')).toBeInTheDocument();
  });

  it('발주처가 없는 미지정 묶음에는 체크박스와 발주 전송 버튼을 두지 않는다', async () => {
    apiMocks.getCollection.mockResolvedValue([
      buildSupplierGroup({
        supplierId: null,
        supplierName: '발주처 미지정',
        orderDeadlineDays: null,
        windowClosesAt: null,
        lines: [waitingLine],
      }),
    ]);
    renderPage();

    const panel = await findSupplierPanel('발주처 미지정');
    expect(panel.queryByRole('button', { name: /발주 전송 완료 처리/ })).not.toBeInTheDocument();
    expect(panel.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(
      panel.getByText('발주처를 상품에 지정하면 발주 전송할 수 있습니다.'),
    ).toBeInTheDocument();
  });

  it('발주 대상이 하나도 없으면 빈 상태를 보여 준다', async () => {
    apiMocks.getCollection.mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText('발주 대상 주문이 없습니다')).toBeInTheDocument();
  });

  it('조회에 실패하면 재시도 버튼과 일반 문구만 보여 주고 endpoint 이름은 노출하지 않는다', async () => {
    apiMocks.getCollection.mockRejectedValueOnce(
      new ApiError('HTTP', '/api/v1/admin/purchase-orders 500', { status: 500 }),
    );
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(
      within(alert).getByRole('heading', { name: '발주 현황을 불러오지 못했습니다' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/purchase-orders/)).not.toBeInTheDocument();

    apiMocks.getCollection.mockResolvedValueOnce([buildSupplierGroup()]);
    const user = userEvent.setup();
    await user.click(within(alert).getByRole('button', { name: '다시 불러오기' }));
    expect(await screen.findByRole('heading', { name: '한결 자재', level: 2 })).toBeInTheDocument();
  });

  it('선택한 라인을 모달에서 확인하면 발주처와 라인 키로 markSent를 한 번 호출하고 재조회한다', async () => {
    const user = userEvent.setup();
    const queryClient = renderPage();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    await user.click(
      await screen.findByRole('checkbox', { name: /ORD-1001 · 안전모 \(흰색\) 발주 전송 선택/ }),
    );
    await user.click(
      (await findSupplierPanel('한결 자재')).getByRole('button', { name: /발주 전송 완료 처리/ }),
    );

    const dialog = await screen.findByRole('dialog', { name: '발주 전송 완료 처리' });
    expect(within(dialog).getByText(/되돌릴 수 없습니다/)).toBeInTheDocument();
    expect(within(dialog).getByText(/선택한 1건을/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '1건 전송 완료로 기록' }));

    await waitFor(() => expect(apiMocks.markSent).toHaveBeenCalledTimes(1));
    expect(apiMocks.markSent).toHaveBeenCalledWith({
      supplierId: '39',
      lineKeys: [{ orderId: 'ord-1', lineIndex: 0 }],
    });
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['admin', 'purchase-orders'] }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('1건을 발주 전송 완료로 기록했습니다.'),
    );
  });

  it('대기 라인을 선택한 뒤 재조회로 전송됨이 된 라인은 체크·비활성으로 보이고 전송 건수와 markSent 라인 키에서 빠진다', async () => {
    const waitingLine2 = buildLine({
      key: { orderId: 'ord-3', lineIndex: 0 },
      orderNumber: 'ORD-3001',
      productName: '단열재',
    });
    const refreshedLine2 = {
      ...waitingLine2,
      purchaseStage: 'sent' as const,
      sentAt: '2026-12-08T09:00:00+09:00',
    };
    apiMocks.getCollection
      .mockResolvedValueOnce([buildSupplierGroup({ lines: [waitingLine, waitingLine2] })])
      .mockResolvedValue([buildSupplierGroup({ lines: [waitingLine, refreshedLine2] })]);
    const user = userEvent.setup();
    const queryClient = renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: /ORD-1001 · 안전모 \(흰색\) 발주 전송 선택/ }),
    );
    await user.click(
      await screen.findByRole('checkbox', { name: /ORD-3001 · 단열재 \(흰색\) 발주 전송 선택/ }),
    );
    expect(
      (await findSupplierPanel('한결 자재')).getByRole('button', {
        name: '발주 전송 완료 처리 (2건)',
      }),
    ).toBeEnabled();

    await act(async () => {
      await queryClient.refetchQueries();
    });

    const panel = await findSupplierPanel('한결 자재');
    const refreshedCheckbox = await panel.findByRole('checkbox', {
      name: /ORD-3001 · 단열재 \(흰색\) 발주 전송 완료 \(선택 불가\)/,
    });
    expect(refreshedCheckbox).toBeChecked();
    expect(refreshedCheckbox).toBeDisabled();
    expect(panel.getByRole('button', { name: '발주 전송 완료 처리 (1건)' })).toBeEnabled();
  });

  it('선택 집합에 전송됨 키가 남아 있어도 markSent에는 대기 라인 키만 담긴다', async () => {
    const waitingLine2 = buildLine({
      key: { orderId: 'ord-3', lineIndex: 0 },
      orderNumber: 'ORD-3001',
      productName: '단열재',
    });
    const refreshedLine2 = {
      ...waitingLine2,
      purchaseStage: 'sent' as const,
      sentAt: '2026-12-08T09:00:00+09:00',
    };
    apiMocks.getCollection
      .mockResolvedValueOnce([buildSupplierGroup({ lines: [waitingLine, waitingLine2] })])
      .mockResolvedValue([buildSupplierGroup({ lines: [waitingLine, refreshedLine2] })]);
    const user = userEvent.setup();
    const queryClient = renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: /ORD-1001 · 안전모 \(흰색\) 발주 전송 선택/ }),
    );
    await user.click(
      await screen.findByRole('checkbox', { name: /ORD-3001 · 단열재 \(흰색\) 발주 전송 선택/ }),
    );
    await act(async () => {
      await queryClient.refetchQueries();
    });
    await screen.findByRole('checkbox', {
      name: /ORD-3001 · 단열재 \(흰색\) 발주 전송 완료 \(선택 불가\)/,
    });

    await user.click(
      (await findSupplierPanel('한결 자재')).getByRole('button', { name: /발주 전송 완료 처리/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 완료 처리' });
    expect(within(dialog).getByText(/선택한 1건을/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/ORD-3001/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '1건 전송 완료로 기록' }));

    await waitFor(() => expect(apiMocks.markSent).toHaveBeenCalledTimes(1));
    expect(apiMocks.markSent).toHaveBeenCalledWith({
      supplierId: '39',
      lineKeys: [{ orderId: 'ord-1', lineIndex: 0 }],
    });
  });

  it('모달을 취소하면 markSent를 호출하지 않고 선택 상태를 유지한다', async () => {
    const user = userEvent.setup();
    renderPage();

    const checkbox = await screen.findByRole('checkbox', { name: /ORD-1001 · 안전모/ });
    await user.click(checkbox);
    await user.click(
      (await findSupplierPanel('한결 자재')).getByRole('button', { name: /발주 전송 완료 처리/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 완료 처리' });
    await user.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '발주 전송 완료 처리' })).not.toBeInTheDocument(),
    );
    expect(apiMocks.markSent).not.toHaveBeenCalled();
    expect(checkbox).toBeChecked();
  });

  it('확인 버튼을 연타해도 markSent는 한 번만 호출된다', async () => {
    apiMocks.markSent.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('checkbox', { name: /ORD-1001 · 안전모/ }));
    await user.click(
      (await findSupplierPanel('한결 자재')).getByRole('button', { name: /발주 전송 완료 처리/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 완료 처리' });
    const confirmButton = within(dialog).getByRole('button', { name: '1건 전송 완료로 기록' });
    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);

    await waitFor(() => expect(apiMocks.markSent).toHaveBeenCalledTimes(1));
    expect(within(dialog).getByRole('button', { name: '취소' })).toBeDisabled();
  });

  it('건너뛴 라인은 사유별 문구로 보여 준다', async () => {
    apiMocks.getCollection.mockResolvedValue([
      buildSupplierGroup({
        lines: [
          waitingLine,
          buildLine({
            key: { orderId: 'ord-2', lineIndex: 0 },
            orderNumber: 'ORD-1002',
            productName: '안전화',
            optionName: '',
          }),
        ],
      }),
    ]);
    apiMocks.markSent.mockResolvedValue({
      updated: 1,
      skipped: 1,
      sentAt: '2026-12-08T09:00:00+09:00',
      updatedLines: [{ orderId: 'ord-1', lineIndex: 0 }],
      skippedLines: [{ key: { orderId: 'ord-2', lineIndex: 0 }, reason: 'ALREADY_SENT' }],
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('checkbox', { name: /ORD-1001 · 안전모/ }));
    await user.click(await screen.findByRole('checkbox', { name: /ORD-1002 · 안전화/ }));
    await user.click(
      (await findSupplierPanel('한결 자재')).getByRole('button', { name: /발주 전송 완료 처리/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 완료 처리' });
    await user.click(within(dialog).getByRole('button', { name: '2건 전송 완료로 기록' }));

    await waitFor(() => {
      const status = screen.getByRole('status');
      expect(status).toHaveTextContent('1건을 발주 전송 완료로 기록했습니다.');
      expect(status).toHaveTextContent('1건은 기록하지 않았습니다.');
      expect(status).toHaveTextContent('주문 ORD-1002 · 안전화: 이미 발주 전송된 품목입니다.');
    });
  });

  it('발주 전송 완료 처리 응답이 실패하면 모달에 안내를 보여 주고 자동으로 다시 보내지 않는다', async () => {
    apiMocks.markSent.mockRejectedValueOnce(
      new ApiError('HTTP', '서버 오류', { status: 404, serverCode: 'SUPPLIER_NOT_FOUND' }),
    );
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('checkbox', { name: /ORD-1001 · 안전모/ }));
    await user.click(
      (await findSupplierPanel('한결 자재')).getByRole('button', { name: /발주 전송 완료 처리/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 완료 처리' });
    await user.click(within(dialog).getByRole('button', { name: '1건 전송 완료로 기록' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '발주처 정보를 찾을 수 없습니다. 새로고침 후 다시 시도해 주세요.',
    );
    expect(apiMocks.markSent).toHaveBeenCalledTimes(1);
  });

  it('성공 후에는 발주 목록을 다시 불러와 전송 상태를 반영한다', async () => {
    apiMocks.getCollection.mockResolvedValueOnce([buildSupplierGroup()]).mockResolvedValueOnce([
      buildSupplierGroup({
        lines: [
          buildLine({
            key: { orderId: 'ord-1', lineIndex: 0 },
            purchaseStage: 'sent',
            sentAt: '2026-12-08T09:00:00+09:00',
          }),
        ],
      }),
    ]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('checkbox', { name: /ORD-1001 · 안전모/ }));
    await user.click(
      (await findSupplierPanel('한결 자재')).getByRole('button', { name: /발주 전송 완료 처리/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 완료 처리' });
    await user.click(within(dialog).getByRole('button', { name: '1건 전송 완료로 기록' }));

    await waitFor(() => expect(apiMocks.getCollection).toHaveBeenCalledTimes(2));
    expect(
      await (await findSupplierPanel('한결 자재')).findByText('발주 전송됨'),
    ).toBeInTheDocument();
    // 전송 완료된 라인은 선택 상태와 무관하게 체크 표시되고 선택할 수 없습니다(disabled).
    const sentCheckbox = (await findSupplierPanel('한결 자재')).getByRole('checkbox', {
      name: /ORD-1001 · 안전모 \(흰색\) 발주 전송 완료 \(선택 불가\)/,
    });
    expect(sentCheckbox).toBeChecked();
    expect(sentCheckbox).toBeDisabled();
  });

  it('발주 전송 시각이 잘못된 값이면 Invalid Date 대신 "—"를 보여 준다', async () => {
    apiMocks.getCollection.mockResolvedValue([
      buildSupplierGroup({
        lines: [
          buildLine({
            key: { orderId: 'ord-3', lineIndex: 0 },
            purchaseStage: 'shipping',
            orderStatus: 'shipping',
            sentAt: 'not-a-date',
          }),
        ],
      }),
    ]);
    renderPage();

    const panel = await findSupplierPanel('한결 자재');
    expect(await panel.findByRole('cell', { name: '—' })).toBeInTheDocument();
    expect(screen.queryByText('Invalid Date')).not.toBeInTheDocument();
  });

  it('같은 주문 품목이 두 발주처 묶음에 걸쳐도 주문 처리 버튼은 한 번만 보여 준다', async () => {
    apiMocks.getCollection.mockResolvedValue([
      buildSupplierGroup({
        lines: [
          buildLine({
            key: { orderId: 'ord-1', lineIndex: 0 },
            purchaseStage: 'sent',
          }),
        ],
      }),
      buildSupplierGroup({
        supplierId: '40',
        supplierName: '다른 발주처',
        lines: [
          buildLine({
            key: { orderId: 'ord-1', lineIndex: 1 },
            productName: '안전화',
            optionName: '',
          }),
        ],
      }),
    ]);
    renderPage();

    const otherSupplier = await findSupplierPanel('다른 발주처');
    expect(
      otherSupplier.getByRole('button', { name: '주문 ORD-1001 상품 준비중으로 변경' }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: '주문 ORD-1001 상품 준비중으로 변경' }),
    ).toHaveLength(1);
  });

  it('발주 대기 중인 서로 다른 결제 완료 주문마다 상품 준비중 변경 버튼을 보여 준다', async () => {
    apiMocks.getCollection.mockResolvedValue([
      buildSupplierGroup({
        lines: [
          buildLine({ key: { orderId: 'ord-1', lineIndex: 0 } }),
          buildLine({
            key: { orderId: 'ord-2', lineIndex: 0 },
            orderNumber: 'ORD-1002',
            productName: '안전화',
          }),
        ],
      }),
    ]);
    renderPage();

    expect(
      await screen.findByRole('button', { name: '주문 ORD-1001 상품 준비중으로 변경' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '주문 ORD-1002 상품 준비중으로 변경' }),
    ).toBeInTheDocument();
  });

  it('발주 전송 완료 처리 후 포커스는 재조회가 끝난 뒤 같은 묶음 제목으로 옮겨진다', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('checkbox', { name: /ORD-1001 · 안전모/ }));
    await user.click(
      (await findSupplierPanel('한결 자재')).getByRole('button', { name: /발주 전송 완료 처리/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 완료 처리' });
    await user.click(within(dialog).getByRole('button', { name: '1건 전송 완료로 기록' }));

    // 트리거 버튼은 선택이 0건이 되어 비활성화되므로 묶음 제목으로 복귀합니다.
    const heading = await screen.findByRole('heading', { name: '한결 자재', level: 2 });
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it('재조회가 끝나지 않아도 오류 뒤 취소로 모달을 닫을 수 있다', async () => {
    apiMocks.markSent.mockRejectedValueOnce(new ApiError('HTTP', '서버 오류', { status: 500 }));
    apiMocks.getCollection
      .mockResolvedValueOnce([buildSupplierGroup()])
      .mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('checkbox', { name: /ORD-1001 · 안전모/ }));
    await user.click(
      (await findSupplierPanel('한결 자재')).getByRole('button', { name: /발주 전송 완료 처리/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 완료 처리' });
    await user.click(within(dialog).getByRole('button', { name: '1건 전송 완료로 기록' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '발주 전송 완료 처리를 하지 못했습니다.',
    );
    const cancelButton = within(dialog).getByRole('button', { name: '취소' });
    await waitFor(() => expect(cancelButton).toBeEnabled());
    await user.click(cancelButton);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '발주 전송 완료 처리' })).not.toBeInTheDocument(),
    );
  });

  it('발주처 묶음 전송 버튼은 보이는 문구와 같은 이름을 가진다', async () => {
    renderPage();

    const panel = await findSupplierPanel('한결 자재');
    expect(panel.getByRole('button', { name: '발주 전송 완료 처리 (0건)' })).toBeDisabled();
  });

  it('전송 대상이 아닌(sent) 라인은 체크된 상태로 고정되고 클릭해도 바뀌지 않으며 발주 전송 대상 수에도 세지 않는다', async () => {
    const sentLine = buildLine({
      key: { orderId: 'ord-2', lineIndex: 0 },
      orderNumber: 'ORD-2001',
      productName: '보온재',
      orderStatus: 'preparing',
      purchaseStage: 'sent',
      sentAt: '2026-12-08T09:00:00+09:00',
    });
    apiMocks.getCollection.mockResolvedValue([
      buildSupplierGroup({ lines: [waitingLine, sentLine] }),
    ]);
    renderPage();

    const sentCheckbox = await screen.findByRole('checkbox', {
      name: /ORD-2001 · 보온재 \(흰색\) 발주 전송 완료 \(선택 불가\)/,
    });
    expect(sentCheckbox).toBeChecked();
    expect(sentCheckbox).toBeDisabled();
    fireEvent.click(sentCheckbox);
    expect(sentCheckbox).toBeChecked();
    expect(
      (await findSupplierPanel('한결 자재')).getByRole('button', {
        name: '발주 전송 완료 처리 (0건)',
      }),
    ).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox', { name: /ORD-1001 · 안전모/ }));
    expect(
      (await findSupplierPanel('한결 자재')).getByRole('button', {
        name: '발주 전송 완료 처리 (1건)',
      }),
    ).toBeEnabled();

    fireEvent.click(sentCheckbox);
    expect(sentCheckbox).toBeChecked();
    expect(sentCheckbox).toBeDisabled();
    expect(
      (await findSupplierPanel('한결 자재')).getByRole('button', {
        name: '발주 전송 완료 처리 (1건)',
      }),
    ).toBeEnabled();
  });

  it('배송중·배송 완료 라인의 체크박스 이름은 발주 단계별 상태 문구를 붙인다', async () => {
    const shippingLine = buildLine({
      key: { orderId: 'ord-3', lineIndex: 0 },
      orderNumber: 'ORD-3001',
      productName: '단열재',
      orderStatus: 'shipping',
      purchaseStage: 'shipping',
      sentAt: '2026-12-08T09:00:00+09:00',
    });
    const deliveredLine = buildLine({
      key: { orderId: 'ord-4', lineIndex: 0 },
      orderNumber: 'ORD-4001',
      productName: '철근',
      orderStatus: 'delivered',
      purchaseStage: 'delivered',
      sentAt: '2026-12-08T09:00:00+09:00',
    });
    apiMocks.getCollection.mockResolvedValue([
      buildSupplierGroup({ lines: [shippingLine, deliveredLine] }),
    ]);
    renderPage();

    const shippingCheckbox = await screen.findByRole('checkbox', {
      name: /ORD-3001 · 단열재 \(흰색\) 배송중 \(선택 불가\)/,
    });
    const deliveredCheckbox = screen.getByRole('checkbox', {
      name: /ORD-4001 · 철근 \(흰색\) 배송 완료 \(선택 불가\)/,
    });
    for (const checkbox of [shippingCheckbox, deliveredCheckbox]) {
      expect(checkbox).toBeChecked();
      expect(checkbox).toBeDisabled();
    }
  });

  it('상한(500건)에 찼을 때 전송 대상이 아닌 라인을 클릭해도 체크 상태와 발주 전송 건수(500건)가 바뀌지 않고 상한 안내도 없다', async () => {
    const manyWaitingLines = Array.from({ length: 500 }, (_, lineIndex) =>
      buildLine({
        key: { orderId: `ord-${lineIndex}`, lineIndex: 0 },
        orderNumber: `ORD-${lineIndex}`,
        productName: `상품${lineIndex}`,
      }),
    );
    const sentLine = buildLine({
      key: { orderId: 'ord-sent', lineIndex: 0 },
      orderNumber: 'ORD-9999',
      productName: '보온재',
      purchaseStage: 'sent',
      sentAt: '2026-12-08T09:00:00+09:00',
    });
    apiMocks.getCollection.mockResolvedValue([
      buildSupplierGroup({ lines: [...manyWaitingLines, sentLine] }),
    ]);
    renderPage();

    const checkboxes = await screen.findAllByRole('checkbox');
    for (const checkbox of checkboxes.slice(0, 500)) fireEvent.click(checkbox);
    expect(
      (await findSupplierPanel('한결 자재')).getByRole('button', {
        name: '발주 전송 완료 처리 (500건)',
      }),
    ).toBeEnabled();

    const sentCheckbox = screen.getByRole('checkbox', { name: /ORD-9999 · 보온재/ });
    expect(sentCheckbox).toBeDisabled();
    fireEvent.click(sentCheckbox);
    expect(sentCheckbox).toBeChecked();
    expect(screen.getByRole('status')).not.toHaveTextContent('500개까지');
    // 비대기 라인은 상한 검사 전에 걸러지므로 건수는 그대로 500건이어야 합니다.
    expect(
      (await findSupplierPanel('한결 자재')).getByRole('button', {
        name: '발주 전송 완료 처리 (500건)',
      }),
    ).toBeEnabled();
  }, 120000);

  it('발주 처리 중에는 전송 대상이 아닌 라인의 체크박스도 비활성화된다', async () => {
    const sentLine = buildLine({
      key: { orderId: 'ord-2', lineIndex: 0 },
      orderNumber: 'ORD-2001',
      productName: '보온재',
      orderStatus: 'preparing',
      purchaseStage: 'sent',
      sentAt: '2026-12-08T09:00:00+09:00',
    });
    apiMocks.getCollection.mockResolvedValue([
      buildSupplierGroup({ lines: [waitingLine, sentLine] }),
    ]);
    apiMocks.markSent.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('checkbox', { name: /ORD-1001 · 안전모/ }));
    await user.click(
      (await findSupplierPanel('한결 자재')).getByRole('button', { name: /발주 전송 완료 처리/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 완료 처리' });
    await user.click(within(dialog).getByRole('button', { name: '1건 전송 완료로 기록' }));

    await waitFor(() => expect(apiMocks.markSent).toHaveBeenCalledTimes(1));
    expect(
      screen.getByRole('checkbox', { name: /ORD-2001 · 보온재/, hidden: true }),
    ).toBeDisabled();
    expect(
      screen.getByRole('checkbox', {
        name: /ORD-1001 · 안전모 \(흰색\) 발주 전송 선택/,
        hidden: true,
      }),
    ).toBeDisabled();
  });

  it('선택은 발주 전송 상한 500건까지만 되고, 초과 선택은 안내만 보여 준다', async () => {
    const manyLines = Array.from({ length: 501 }, (_, lineIndex) =>
      buildLine({
        key: { orderId: `ord-${lineIndex}`, lineIndex: 0 },
        orderNumber: `ORD-${lineIndex}`,
        productName: `상품${lineIndex}`,
        optionName: '',
      }),
    );
    apiMocks.getCollection.mockResolvedValue([buildSupplierGroup({ lines: manyLines })]);
    renderPage();

    const checkboxes = await screen.findAllByRole('checkbox');
    expect(checkboxes).toHaveLength(501);
    for (const checkbox of checkboxes.slice(0, 500)) fireEvent.click(checkbox);
    expect(
      (await findSupplierPanel('한결 자재')).getByRole('button', {
        name: '발주 전송 완료 처리 (500건)',
      }),
    ).toBeEnabled();

    fireEvent.click(checkboxes[500] as HTMLElement);
    expect(checkboxes[500]).not.toBeChecked();
    expect(screen.getByRole('status')).toHaveTextContent(
      '발주 전송은 한 번에 500개까지 선택할 수 있습니다.',
    );
  }, 120000);

  it('재조회 후 stale 선택이 있어도 실제 전송 대상 수 기준으로 추가 선택이 허용된다', async () => {
    const manyLines = Array.from({ length: 501 }, (_, lineIndex) =>
      buildLine({
        key: { orderId: `ord-${lineIndex}`, lineIndex: 0 },
        orderNumber: `ORD-${lineIndex}`,
        productName: `상품${lineIndex}`,
        optionName: '',
      }),
    );
    // 처음 10건은 재조회에서 이미 발주 전송됨이 되어 대상에서 빠집니다(선택 Set에는 남아 있음).
    const refreshedLines = manyLines.map((line, lineIndex) =>
      lineIndex < 10
        ? { ...line, purchaseStage: 'sent' as const, sentAt: '2026-12-08T09:00:00+09:00' }
        : line,
    );
    apiMocks.getCollection
      .mockResolvedValueOnce([buildSupplierGroup({ lines: manyLines })])
      .mockResolvedValue([buildSupplierGroup({ lines: refreshedLines })]);
    apiMocks.markSent.mockRejectedValueOnce(new ApiError('HTTP', '서버 오류', { status: 500 }));
    const user = userEvent.setup();
    renderPage();

    const checkboxes = await screen.findAllByRole('checkbox');
    for (const checkbox of checkboxes.slice(0, 500)) fireEvent.click(checkbox);
    await user.click(
      (await findSupplierPanel('한결 자재')).getByRole('button', {
        name: '발주 전송 완료 처리 (500건)',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 완료 처리' });
    await user.click(within(dialog).getByRole('button', { name: '500건 전송 완료로 기록' }));
    await waitFor(() => expect(apiMocks.getCollection).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: '취소' })).toBeEnabled());
    await user.click(within(dialog).getByRole('button', { name: '취소' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '발주 전송 완료 처리' })).not.toBeInTheDocument(),
    );

    // 실제 대상은 490건이므로 501번째 대기 라인을 추가로 고를 수 있어야 합니다.
    fireEvent.click(screen.getByRole('checkbox', { name: /ORD-500 · 상품500 발주 전송 선택/ }));
    expect(
      screen.getByRole('checkbox', { name: /ORD-500 · 상품500 발주 전송 선택/ }),
    ).toBeChecked();
    expect(screen.getByRole('status')).not.toHaveTextContent('500개까지');
  }, 120000);

  it('서버·어댑터의 VALIDATION 실패는 500개 안내가 아니라 일반 실패 문구로 보여 준다', async () => {
    apiMocks.markSent.mockRejectedValueOnce(
      new ApiError('VALIDATION', '발주처 ID는 안전한 숫자 형식이어야 합니다.'),
    );
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('checkbox', { name: /ORD-1001 · 안전모/ }));
    await user.click(
      (await findSupplierPanel('한결 자재')).getByRole('button', { name: /발주 전송 완료 처리/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 완료 처리' });
    await user.click(within(dialog).getByRole('button', { name: '1건 전송 완료로 기록' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('발주 전송 완료 처리를 하지 못했습니다.');
    expect(alert).not.toHaveTextContent('500개');
  });

  describe('주문 상태 변경', () => {
    it('결제 완료 주문은 상품 준비중 변경만 노출하고 확인 후 preparing으로 PATCH한다', async () => {
      apiMocks.getCollection.mockResolvedValue([buildSupplierGroup()]);
      const user = userEvent.setup();
      renderPage();

      await user.click(
        await screen.findByRole('button', { name: '주문 ORD-1001 상품 준비중으로 변경' }),
      );
      const dialog = await screen.findByRole('dialog', { name: '상품 준비중으로 변경' });
      await user.click(within(dialog).getByRole('button', { name: '상품 준비중으로 변경 확인' }));

      await waitFor(() => expect(apiMocks.update).toHaveBeenCalledTimes(1));
      expect(apiMocks.update).toHaveBeenCalledWith('ord-1', { status: 'preparing' });
    });

    it('같은 주문의 여러 라인은 주문 버튼을 한 번만 보여 준다', async () => {
      apiMocks.getCollection.mockResolvedValue([
        buildSupplierGroup({
          lines: [
            buildLine({ key: { orderId: 'ord-1', lineIndex: 0 } }),
            buildLine({ key: { orderId: 'ord-1', lineIndex: 1 }, productName: '안전화' }),
          ],
        }),
      ]);
      renderPage();

      expect(
        await screen.findAllByRole('button', { name: '주문 ORD-1001 상품 준비중으로 변경' }),
      ).toHaveLength(1);
    });

    it('준비중 주문은 배송 시작 버튼만 노출하고 택배사와 송장번호가 없으면 확인으로 넘어가지 않는다', async () => {
      apiMocks.getCollection.mockResolvedValue([
        buildSupplierGroup({
          lines: [
            buildLine({
              key: { orderId: 'ord-4', lineIndex: 0 },
              orderNumber: 'ORD-1004',
              orderStatus: 'preparing',
              purchaseStage: 'sent',
              sentAt: '2026-12-08T09:00:00+09:00',
            }),
          ],
        }),
      ]);
      const user = userEvent.setup();
      renderPage();

      expect(
        screen.queryByRole('button', { name: '주문 ORD-1004 상품 준비중으로 변경' }),
      ).not.toBeInTheDocument();
      await user.click(
        await screen.findByRole('button', { name: '주문 ORD-1004 배송 시작(송장 등록)' }),
      );
      const dialog = await screen.findByRole('dialog', { name: '배송 시작(송장 등록)' });
      await user.click(within(dialog).getByRole('button', { name: '다음' }));
      expect(within(dialog).getByText('택배사를 입력해 주세요.')).toBeInTheDocument();
      expect(within(dialog).getByText('송장번호를 입력해 주세요.')).toBeInTheDocument();

      await user.type(within(dialog).getByLabelText('택배사'), '   ');
      await user.type(within(dialog).getByLabelText('송장번호'), '  ');
      await user.click(within(dialog).getByRole('button', { name: '다음' }));
      expect(within(dialog).getByText('택배사를 입력해 주세요.')).toBeInTheDocument();
      expect(within(dialog).getByText('송장번호를 입력해 주세요.')).toBeInTheDocument();
      expect(apiMocks.update).not.toHaveBeenCalled();
    });

    it('송장 입력값이 50자를 넘으면 필드별 안내를 보여 준다', async () => {
      apiMocks.getCollection.mockResolvedValue([
        buildSupplierGroup({
          lines: [
            buildLine({
              key: { orderId: 'ord-4', lineIndex: 0 },
              orderStatus: 'preparing',
              purchaseStage: 'sent',
              sentAt: '2026-12-08T09:00:00+09:00',
            }),
          ],
        }),
      ]);
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole('button', { name: /배송 시작\(송장 등록\)/ }));
      const dialog = await screen.findByRole('dialog', { name: '배송 시작(송장 등록)' });
      await user.type(within(dialog).getByLabelText('택배사'), 'a'.repeat(51));
      await user.type(within(dialog).getByLabelText('송장번호'), '123456789');
      await user.click(within(dialog).getByRole('button', { name: '다음' }));

      expect(within(dialog).getByText('택배사는 50자 이하로 입력해 주세요.')).toBeInTheDocument();
      expect(apiMocks.update).not.toHaveBeenCalled();
    });

    it('송장을 입력하고 확인하면 shipping 전이를 택배사·송장번호와 함께 PATCH한다', async () => {
      apiMocks.getCollection.mockResolvedValue([
        buildSupplierGroup({
          lines: [
            buildLine({
              key: { orderId: 'ord-4', lineIndex: 0 },
              orderStatus: 'preparing',
              purchaseStage: 'sent',
              sentAt: '2026-12-08T09:00:00+09:00',
            }),
          ],
        }),
      ]);
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole('button', { name: /배송 시작\(송장 등록\)/ }));
      const dialog = await screen.findByRole('dialog', { name: '배송 시작(송장 등록)' });
      await user.type(within(dialog).getByLabelText('택배사'), ' 한진택배 ');
      await user.type(within(dialog).getByLabelText('송장번호'), '123456789');
      await user.click(within(dialog).getByRole('button', { name: '다음' }));
      await user.click(within(dialog).getByRole('button', { name: '배송 시작 처리 확인' }));

      await waitFor(() => expect(apiMocks.update).toHaveBeenCalledTimes(1));
      expect(apiMocks.update).toHaveBeenCalledWith('ord-4', {
        status: 'shipping',
        courier: '한진택배',
        trackingNumber: '123456789',
      });
    });

    it('배송중 주문은 배송 완료 변경을 노출하고 delivered 주문은 변경 없음으로 표시한다', async () => {
      apiMocks.getCollection.mockResolvedValue([
        buildSupplierGroup({
          lines: [
            buildLine({
              key: { orderId: 'ord-5', lineIndex: 0 },
              orderNumber: 'ORD-1005',
              orderStatus: 'shipping',
              purchaseStage: 'shipping',
              sentAt: '2026-12-08T09:00:00+09:00',
            }),
            buildLine({
              key: { orderId: 'ord-6', lineIndex: 0 },
              orderNumber: 'ORD-1006',
              orderStatus: 'delivered',
              purchaseStage: 'delivered',
              sentAt: '2026-12-08T09:00:00+09:00',
            }),
          ],
        }),
      ]);
      const user = userEvent.setup();
      renderPage();

      await user.click(
        await screen.findByRole('button', { name: '주문 ORD-1005 배송 완료로 변경' }),
      );
      const dialog = await screen.findByRole('dialog', { name: '배송 완료로 변경' });
      await user.click(within(dialog).getByRole('button', { name: '배송 완료로 변경 확인' }));
      await waitFor(() =>
        expect(apiMocks.update).toHaveBeenCalledWith('ord-5', { status: 'delivered' }),
      );

      expect(screen.queryByRole('button', { name: /주문 ORD-1006/ })).not.toBeInTheDocument();
      expect(screen.getByText('변경 없음')).toBeInTheDocument();
    });

    it('취소 처리 중 주문은 취소 안내 문구를 보여 준다', async () => {
      apiMocks.getCollection.mockResolvedValue([
        buildSupplierGroup({
          lines: [
            buildLine({
              key: { orderId: 'ord-4', lineIndex: 0 },
              orderStatus: 'preparing',
              purchaseStage: 'sent',
              sentAt: '2026-12-08T09:00:00+09:00',
            }),
          ],
        }),
      ]);
      apiMocks.update.mockRejectedValue(
        new ApiError('HTTP', '취소 처리 중', {
          status: 409,
          serverCode: 'ORDER_CANCEL_CLAIM_PENDING',
        }),
      );
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole('button', { name: /배송 시작\(송장 등록\)/ }));
      const dialog = await screen.findByRole('dialog', { name: '배송 시작(송장 등록)' });
      await user.type(within(dialog).getByLabelText('택배사'), '한진택배');
      await user.type(within(dialog).getByLabelText('송장번호'), '123456789');
      await user.click(within(dialog).getByRole('button', { name: '다음' }));
      await user.click(within(dialog).getByRole('button', { name: '배송 시작 처리 확인' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        '취소 신청 처리 중인 주문은 배송 시작할 수 없습니다. 취소를 먼저 완료하거나 거절해 주세요.',
      );
    });

    it('현재 상태에서 변경할 수 없으면 INVALID_ORDER_STATUS 안내를 보여 준다', async () => {
      apiMocks.update.mockRejectedValue(
        new ApiError('HTTP', '잘못된 상태', { status: 409, serverCode: 'INVALID_ORDER_STATUS' }),
      );
      const user = userEvent.setup();
      renderPage();

      await user.click(
        await screen.findByRole('button', { name: '주문 ORD-1001 상품 준비중으로 변경' }),
      );
      const dialog = await screen.findByRole('dialog', { name: '상품 준비중으로 변경' });
      await user.click(within(dialog).getByRole('button', { name: '상품 준비중으로 변경 확인' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        '현재 주문 상태에서는 변경할 수 없습니다. 새로고침 후 다시 확인해 주세요.',
      );
    });

    it('송장 누락(INVOICE_REQUIRED) 응답은 입력 단계로 되돌려 송장 입력 안내를 보여 준다', async () => {
      apiMocks.getCollection.mockResolvedValue([
        buildSupplierGroup({
          lines: [
            buildLine({
              key: { orderId: 'ord-4', lineIndex: 0 },
              orderStatus: 'preparing',
              purchaseStage: 'sent',
              sentAt: '2026-12-08T09:00:00+09:00',
            }),
          ],
        }),
      ]);
      apiMocks.update.mockRejectedValue(
        new ApiError('HTTP', '송장 필요', { status: 400, serverCode: 'INVOICE_REQUIRED' }),
      );
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole('button', { name: /배송 시작\(송장 등록\)/ }));
      const dialog = await screen.findByRole('dialog', { name: '배송 시작(송장 등록)' });
      await user.type(within(dialog).getByLabelText('택배사'), '한진택배');
      await user.type(within(dialog).getByLabelText('송장번호'), '123456789');
      await user.click(within(dialog).getByRole('button', { name: '다음' }));
      await user.click(within(dialog).getByRole('button', { name: '배송 시작 처리 확인' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        '택배사와 송장번호를 모두 입력해 주세요.',
      );
      expect(within(dialog).getByLabelText('택배사')).toHaveValue('한진택배');
      expect(within(dialog).getByRole('button', { name: '다음' })).toBeInTheDocument();
    });
  });
});
