import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '@eum/api/query-keys';
import type { AdminSupplier, PurchaseLine, PurchaseSupplierGroup } from '@eum/api/types';
import { AdminPurchaseOrdersPage } from './AdminPurchaseOrdersPage';

const apiMocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  getCollection: vi.fn(),
  markSent: vi.fn(),
  adminList: vi.fn(),
  updateAdmin: vi.fn(),
}));
const apiConfigMocks = vi.hoisted(() => ({ mode: 'mock' }));

vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));
vi.mock('@/lib/api-config', () => ({ getAdminApiConfig: () => ({ mode: apiConfigMocks.mode }) }));

const MOCK_NOTICE = '목 데이터입니다. 새로고침하면 발주 전송 기록이 초기화됩니다.';
const MOCK_SEND_NOTICE = '목 상태만 바꿉니다. 실제 이메일·팩스·택배 발송은 하지 않습니다.';
const REAL_NOTICE = '서버 연결 후 사용할 수 있습니다';

const suppliers: AdminSupplier[] = [
  {
    id: 'sup-1',
    companyName: '한결 자재',
    contactName: '김담당',
    contactPhone: '0212345678',
    contactEmail: 'kim@example.test',
    orderChannel: 'email',
    orderEmail: 'order@example.test',
    orderFax: null,
    address: '서울시 중구',
    memo: '',
    orderDeadlineDays: 2,
    autoOrderEnabled: true,
  },
  {
    id: 'sup-2',
    companyName: '대성 부품',
    contactName: '이담당',
    contactPhone: '0212345679',
    contactEmail: 'lee@example.test',
    orderChannel: 'fax',
    orderEmail: null,
    orderFax: '0212345679',
    address: '서울시 서초구',
    memo: '',
    orderDeadlineDays: 3,
    autoOrderEnabled: true,
  },
  {
    id: 'sup-3',
    companyName: '세진 공구',
    contactName: '박담당',
    contactPhone: '0212345680',
    contactEmail: 'park@example.test',
    orderChannel: 'email',
    orderEmail: 'park-order@example.test',
    orderFax: null,
    address: '서울시 마포구',
    memo: '',
    orderDeadlineDays: 1,
    autoOrderEnabled: false,
  },
  {
    id: 'sup-4',
    companyName: '가동 소모품',
    contactName: '최담당',
    contactPhone: '0212345681',
    contactEmail: 'choi@example.test',
    orderChannel: 'email',
    orderEmail: 'choi-order@example.test',
    orderFax: null,
    address: '서울시 강남구',
    memo: '',
    orderDeadlineDays: 2,
    autoOrderEnabled: false,
  },
];

const groupFixtures: PurchaseSupplierGroup[] = [
  {
    supplierId: 'sup-1',
    supplierName: '한결 자재',
    orderDeadlineDays: 2,
    autoOrderEnabled: true,
    windowStartedAt: '2026-11-30T05:00:00.000Z',
    // 한국 시간 2026-12-02 14:00
    windowClosesAt: '2026-12-02T05:00:00.000Z',
    windowState: 'waiting',
    lines: [
      {
        key: { orderId: 'order-1', lineIndex: 0 },
        orderNumber: 'ORD-001',
        orderedAt: '2026-11-30T05:00:00.000Z',
        productName: '안전 장갑',
        quantity: 2,
        orderStatus: 'paid',
        sentAt: null,
        purchaseStage: 'waiting',
      },
      {
        key: { orderId: 'order-2', lineIndex: 0 },
        orderNumber: 'ORD-002',
        orderedAt: '2026-11-30T06:00:00.000Z',
        productName: '안전 헬멧',
        quantity: 1,
        orderStatus: 'preparing',
        sentAt: null,
        purchaseStage: 'waiting',
      },
      {
        key: { orderId: 'order-3', lineIndex: 0 },
        orderNumber: 'ORD-003',
        orderedAt: '2026-11-28T06:00:00.000Z',
        productName: '안전 조끼',
        quantity: 1,
        orderStatus: 'preparing',
        sentAt: '2026-11-29T01:00:00.000Z',
        purchaseStage: 'sent',
      },
    ],
  },
  {
    supplierId: 'sup-2',
    supplierName: '대성 부품',
    orderDeadlineDays: 3,
    autoOrderEnabled: true,
    windowStartedAt: '2026-11-15T05:00:00.000Z',
    windowClosesAt: '2026-11-18T05:00:00.000Z',
    windowState: 'auto_target',
    lines: [
      {
        key: { orderId: 'order-4', lineIndex: 0 },
        orderNumber: 'ORD-004',
        orderedAt: '2026-11-15T05:00:00.000Z',
        productName: '볼트 세트',
        quantity: 5,
        orderStatus: 'paid',
        sentAt: null,
        purchaseStage: 'waiting',
      },
    ],
  },
  {
    // 대기 라인이 없으면 수집 창이 없으므로 empty이며 시작·마감 시각도 null입니다.
    supplierId: 'sup-3',
    supplierName: '세진 공구',
    orderDeadlineDays: 1,
    autoOrderEnabled: false,
    windowStartedAt: null,
    windowClosesAt: null,
    windowState: 'empty',
    lines: [
      {
        key: { orderId: 'order-6', lineIndex: 0 },
        orderNumber: 'ORD-006',
        orderedAt: '2026-11-20T05:00:00.000Z',
        productName: '드릴 비트',
        quantity: 3,
        orderStatus: 'shipping',
        sentAt: '2026-11-21T01:00:00.000Z',
        purchaseStage: 'shipping',
      },
    ],
  },
  {
    supplierId: 'sup-4',
    supplierName: '가동 소모품',
    orderDeadlineDays: 2,
    autoOrderEnabled: false,
    windowStartedAt: null,
    windowClosesAt: null,
    windowState: 'empty',
    lines: [],
  },
  {
    supplierId: null,
    supplierName: '발주처 미지정',
    orderDeadlineDays: null,
    autoOrderEnabled: false,
    windowStartedAt: '2026-11-30T07:00:00.000Z',
    windowClosesAt: null,
    windowState: 'waiting',
    lines: [
      {
        key: { orderId: 'order-5', lineIndex: 0 },
        orderNumber: 'ORD-005',
        orderedAt: '2026-11-30T07:00:00.000Z',
        productName: '삭제된 상품',
        quantity: 1,
        orderStatus: 'paid',
        sentAt: null,
        purchaseStage: 'waiting',
      },
    ],
  },
];

/** 렌더한 페이지의 QueryClient를 돌려줘 무효화 호출을 확인할 수 있게 합니다. */
function renderPage(): QueryClient {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AdminPurchaseOrdersPage />
    </QueryClientProvider>,
  );
  return queryClient;
}

function getSupplierRegion(supplierName: string) {
  return screen.getByRole('region', { name: supplierName });
}

/** 기본 fixture에 라인을 덧붙인 복사본을 만듭니다. supplierId가 null이면 발주처 미지정 묶음입니다. */
function withLinesAppended(
  supplierId: string | null,
  additionalLines: PurchaseLine[],
): PurchaseSupplierGroup[] {
  return structuredClone(groupFixtures).map((group) =>
    group.supplierId === supplierId
      ? { ...group, lines: [...group.lines, ...additionalLines] }
      : group,
  );
}

const sentLineOrder3Second: PurchaseLine = {
  key: { orderId: 'order-3', lineIndex: 1 },
  orderNumber: 'ORD-003',
  orderedAt: '2026-11-28T06:00:00.000Z',
  productName: '안전 고글',
  quantity: 1,
  orderStatus: 'preparing',
  sentAt: '2026-11-29T01:00:00.000Z',
  purchaseStage: 'sent',
};

const sentLineOrder9: PurchaseLine = {
  key: { orderId: 'order-9', lineIndex: 0 },
  orderNumber: 'ORD-009',
  orderedAt: '2026-11-28T07:00:00.000Z',
  productName: '안전 모자',
  quantity: 1,
  orderStatus: 'preparing',
  sentAt: '2026-11-29T01:00:00.000Z',
  purchaseStage: 'sent',
};

/** ORD-003(발주 전송 완료 1건)을 선택해 배송 처리 모달을 엽니다. */
async function openOrder3ShipmentDialog(user: ReturnType<typeof userEvent.setup>) {
  renderPage();
  await user.click(
    await screen.findByRole('checkbox', { name: 'ORD-003 안전 조끼 (라인 1) 선택' }),
  );
  await user.click(screen.getByRole('button', { name: '발주 전송 완료 주문 1건 배송 처리' }));
  return screen.findByRole('dialog', { name: '배송 처리 확인' });
}

describe('Admin 발주 관리', () => {
  beforeEach(() => {
    [
      apiMocks.getCollection,
      apiMocks.markSent,
      apiMocks.adminList,
      apiMocks.updateAdmin,
      apiMocks.getShopApi,
    ].forEach((mock) => mock.mockReset());
    apiConfigMocks.mode = 'mock';
    apiMocks.getCollection.mockImplementation(async () => structuredClone(groupFixtures));
    apiMocks.markSent.mockResolvedValue({ updated: 0, skipped: 0 });
    apiMocks.adminList.mockResolvedValue(structuredClone(suppliers));
    apiMocks.updateAdmin.mockImplementation(async (orderId: string) => ({ id: orderId }));
    apiMocks.getShopApi.mockResolvedValue({
      purchaseOrders: {
        getCollection: apiMocks.getCollection,
        markSent: apiMocks.markSent,
      },
      orders: { updateAdmin: apiMocks.updateAdmin },
      suppliers: { adminList: apiMocks.adminList },
    });
  });

  it('발주처별 묶음과 설정 요약, 수집 창 배지를 보여 준다', async () => {
    renderPage();

    const supplierRegion = await screen.findByRole('region', { name: '한결 자재' });
    expect(within(supplierRegion).getByText('기한 2일 · 자동 발주 켜짐')).toBeInTheDocument();
    expect(
      within(supplierRegion).getByText('마감 2026-12-02 14:00까지 수집 중'),
    ).toBeInTheDocument();

    expect(
      within(getSupplierRegion('대성 부품')).getByText('자동 발주 대상 (발송은 하지 않음)'),
    ).toBeInTheDocument();
    expect(
      within(getSupplierRegion('세진 공구')).getByText('발주 대기 주문 없음'),
    ).toBeInTheDocument();
    expect(
      within(getSupplierRegion('가동 소모품')).getByText('발주 대기 주문 없음'),
    ).toBeInTheDocument();
  });

  it('발주처 미지정 묶음은 마감 없음을 보여 주고 발주 전송 버튼을 두지 않는다', async () => {
    renderPage();

    const unassignedRegion = await screen.findByRole('region', { name: '발주처 미지정' });
    expect(within(unassignedRegion).getByText('마감 없음')).toBeInTheDocument();
    expect(
      within(unassignedRegion).queryByRole('button', { name: /발주 전송 처리/ }),
    ).not.toBeInTheDocument();
  });

  it('대기 라인 수만큼 확인 모달을 거쳐 대기 라인 키만 발주 전송 처리한다', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('button', { name: '이 발주처 대기 주문 2건 발주 전송 처리' }),
    );

    const dialog = await screen.findByRole('dialog', { name: '발주 전송 처리 확인' });
    expect(within(dialog).getByText(MOCK_SEND_NOTICE)).toBeInTheDocument();
    expect(apiMocks.markSent).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: '발주 전송 처리' }));

    await waitFor(() =>
      expect(apiMocks.markSent).toHaveBeenCalledWith({
        supplierId: 'sup-1',
        lineKeys: [
          { orderId: 'order-1', lineIndex: 0 },
          { orderId: 'order-2', lineIndex: 0 },
        ],
      }),
    );
  });

  it('모달에서 취소하면 발주 전송 요청을 보내지 않는다', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('button', { name: '이 발주처 대기 주문 2건 발주 전송 처리' }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 처리 확인' });
    await user.click(within(dialog).getByRole('button', { name: '취소' }));

    expect(apiMocks.markSent).not.toHaveBeenCalled();
  });

  it('발주 전송 결과의 updated와 skipped 숫자와 목 안내 문구를 보여 준다', async () => {
    apiMocks.markSent.mockResolvedValue({ updated: 2, skipped: 1 });
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('button', { name: '이 발주처 대기 주문 2건 발주 전송 처리' }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 처리 확인' });
    await user.click(within(dialog).getByRole('button', { name: '발주 전송 처리' }));

    expect(
      await screen.findByText(
        '2건을 발주 전송 처리했습니다. 1건은 이미 처리되어 건너뛰었습니다. 목 상태만 바뀌었으며 실제 이메일·팩스는 발송되지 않았습니다.',
      ),
    ).toBeInTheDocument();
  });

  it('대기 라인이 0건인 발주처의 발주 전송 버튼은 비활성화된다', async () => {
    renderPage();

    const emptyRegion = await screen.findByRole('region', { name: '가동 소모품' });
    expect(
      within(emptyRegion).getByRole('button', { name: '이 발주처 대기 주문 0건 발주 전송 처리' }),
    ).toBeDisabled();
  });

  it('발주 전송 처리 중에는 버튼을 막아 같은 요청을 두 번 보내지 않는다', async () => {
    let resolveMarkSent: (value: { updated: number; skipped: number }) => void = () => {};
    apiMocks.markSent.mockImplementation(
      () =>
        new Promise<{ updated: number; skipped: number }>((resolve) => {
          resolveMarkSent = resolve;
        }),
    );
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('button', { name: '이 발주처 대기 주문 2건 발주 전송 처리' }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 처리 확인' });
    const confirmButton = within(dialog).getByRole('button', { name: '발주 전송 처리' });
    await user.click(confirmButton);

    await waitFor(() => expect(confirmButton).toBeDisabled());
    await user.click(confirmButton);
    expect(apiMocks.markSent).toHaveBeenCalledTimes(1);

    resolveMarkSent({ updated: 2, skipped: 0 });
    expect(
      await screen.findByText(/2건을 발주 전송 처리했습니다\. 0건은 이미 처리되어/),
    ).toBeInTheDocument();
  });

  it('목 데이터 안내 문구를 보여 준다', async () => {
    renderPage();

    expect(await screen.findByText(MOCK_NOTICE)).toBeInTheDocument();
  });

  it('주문번호 검색과 발주처 탭 필터는 표시만 바꾸고 발주 요청을 보내지 않는다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole('region', { name: '한결 자재' });
    await user.type(screen.getByRole('searchbox'), '헬멧');
    expect(screen.getByText('ORD-002')).toBeInTheDocument();
    expect(screen.queryByText('ORD-001')).not.toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox'));
    const supplierTabs = screen.getByRole('group', { name: '발주처 필터' });
    await user.click(within(supplierTabs).getByRole('button', { name: '대성 부품' }));
    expect(screen.queryByRole('region', { name: '한결 자재' })).not.toBeInTheDocument();
    expect(getSupplierRegion('대성 부품')).toBeInTheDocument();
    expect(apiMocks.markSent).not.toHaveBeenCalled();
  });

  it('실서비스 모드에서는 안내만 보여 주고 발주 API를 호출하지 않는다', async () => {
    apiConfigMocks.mode = 'real';
    renderPage();

    expect(await screen.findByText(new RegExp(REAL_NOTICE))).toBeInTheDocument();
    expect(apiMocks.getShopApi).not.toHaveBeenCalled();
    expect(apiMocks.getCollection).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: '한결 자재' })).not.toBeInTheDocument();
  });

  it('검색으로 가려진 대기 라인은 발주 전송 건수와 발주 요청에서 제외한다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole('region', { name: '한결 자재' });
    await user.type(screen.getByRole('searchbox'), '헬멧');
    await user.click(
      within(getSupplierRegion('한결 자재')).getByRole('button', {
        name: '이 발주처 대기 주문 1건 발주 전송 처리',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 처리 확인' });
    await user.click(within(dialog).getByRole('button', { name: '발주 전송 처리' }));

    await waitFor(() =>
      expect(apiMocks.markSent).toHaveBeenCalledWith({
        supplierId: 'sup-1',
        lineKeys: [{ orderId: 'order-2', lineIndex: 0 }],
      }),
    );
    expect(apiMocks.markSent).toHaveBeenCalledTimes(1);
  });

  it('선택한 대기 라인을 발주처별로 묶어 발주 전송하고 건수를 보여 준다', async () => {
    apiMocks.markSent.mockResolvedValue({ updated: 1, skipped: 0 });
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-001 안전 장갑 (라인 1) 선택' }),
    );
    await user.click(screen.getByRole('checkbox', { name: 'ORD-004 볼트 세트 (라인 1) 선택' }));
    await user.click(screen.getByRole('button', { name: '선택 대기 라인 2건 발주 전송 처리' }));

    const dialog = await screen.findByRole('dialog', { name: '발주 전송 처리 확인' });
    expect(
      within(dialog).getByText('한결 자재 대기 주문 1건을 발주 전송 처리합니다.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('대성 부품 대기 주문 1건을 발주 전송 처리합니다.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '발주 전송 처리' }));

    await waitFor(() => expect(apiMocks.markSent).toHaveBeenCalledTimes(2));
    expect(apiMocks.markSent).toHaveBeenCalledWith({
      supplierId: 'sup-1',
      lineKeys: [{ orderId: 'order-1', lineIndex: 0 }],
    });
    expect(apiMocks.markSent).toHaveBeenCalledWith({
      supplierId: 'sup-2',
      lineKeys: [{ orderId: 'order-4', lineIndex: 0 }],
    });
    expect(
      await screen.findByText(
        '2건을 발주 전송 처리했습니다. 0건은 이미 처리되어 건너뛰었습니다. 목 상태만 바뀌었으며 실제 이메일·팩스는 발송되지 않았습니다.',
      ),
    ).toBeInTheDocument();
  });

  it('선택 라인 중 배송중·완료 라인은 발주 요청에서 건너뛰고 건수로 보여 준다', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-001 안전 장갑 (라인 1) 선택' }),
    );
    await user.click(screen.getByRole('checkbox', { name: 'ORD-006 드릴 비트 (라인 1) 선택' }));

    expect(
      screen.getByText('발주 대기 1건 · 발주 전송 완료 0건 · 배송중·완료 1건은 건너뜁니다'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '선택 대기 라인 1건 발주 전송 처리' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /배송 처리$/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '선택 대기 라인 1건 발주 전송 처리' }));
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 처리 확인' });
    await user.click(within(dialog).getByRole('button', { name: '발주 전송 처리' }));

    await waitFor(() =>
      expect(apiMocks.markSent).toHaveBeenCalledWith({
        supplierId: 'sup-1',
        lineKeys: [{ orderId: 'order-1', lineIndex: 0 }],
      }),
    );
    expect(apiMocks.markSent).toHaveBeenCalledTimes(1);
  });

  it('발주처 미지정 대기 라인은 발주 전송하지 않고 안내한다', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-005 삭제된 상품 (라인 1) 선택' }),
    );

    expect(screen.getByText(/발주처 미지정 대기 라인 1건은 발주처가 없어/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /선택 대기 라인 .* 발주 전송 처리/ }),
    ).not.toBeInTheDocument();
    expect(apiMocks.markSent).not.toHaveBeenCalled();
  });

  it('택배사나 송장번호가 비어 있으면 배송 처리를 막고, 채우면 주문당 한 번 배송중으로 저장한다', async () => {
    apiMocks.getCollection.mockImplementation(async () =>
      withLinesAppended('sup-1', [sentLineOrder3Second]),
    );
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-003 안전 조끼 (라인 1) 선택' }),
    );
    await user.click(screen.getByRole('checkbox', { name: 'ORD-003 안전 고글 (라인 2) 선택' }));
    await user.click(screen.getByRole('button', { name: '발주 전송 완료 주문 1건 배송 처리' }));

    const dialog = await screen.findByRole('dialog', { name: '배송 처리 확인' });
    expect(within(dialog).getByText(/목 상태만 바꿉니다\./)).toBeInTheDocument();
    const saveButton = within(dialog).getByRole('button', { name: '배송 처리' });
    expect(saveButton).toBeDisabled();

    await user.type(within(dialog).getByRole('textbox', { name: 'ORD-003 택배사' }), 'CJ대한통운');
    expect(saveButton).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox', { name: 'ORD-003 송장번호' }), '   ');
    expect(saveButton).toBeDisabled();

    await user.clear(within(dialog).getByRole('textbox', { name: 'ORD-003 송장번호' }));
    await user.type(
      within(dialog).getByRole('textbox', { name: 'ORD-003 송장번호' }),
      '1234567890',
    );
    expect(saveButton).toBeEnabled();
    await user.click(saveButton);

    await waitFor(() =>
      expect(apiMocks.updateAdmin).toHaveBeenCalledWith('order-3', {
        status: 'shipping',
        trackingCarrier: 'CJ대한통운',
        trackingNumber: '1234567890',
      }),
    );
    expect(apiMocks.updateAdmin).toHaveBeenCalledTimes(1);
  });

  it('다른 발주처 상품이 함께 있는 주문은 배송 처리하지 않고 안내한다', async () => {
    apiMocks.getCollection.mockImplementation(async () =>
      withLinesAppended('sup-2', [
        { ...sentLineOrder3Second, key: { orderId: 'order-3', lineIndex: 1 } },
      ]),
    );
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-003 안전 조끼 (라인 1) 선택' }),
    );

    expect(
      screen.getByText(/ORD-003 · 다른 발주처 상품이 함께 있어 주문 상세에서 처리해 주세요/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /발주 전송 완료 주문 .* 배송 처리/ }),
    ).not.toBeInTheDocument();
    expect(apiMocks.updateAdmin).not.toHaveBeenCalled();
  });

  it('배송 처리 중 일부가 실패하면 성공한 주문은 반영하고 실패한 주문과 사유를 모달에 남긴다', async () => {
    apiMocks.getCollection.mockImplementation(async () =>
      withLinesAppended('sup-1', [sentLineOrder3Second, sentLineOrder9]),
    );
    apiMocks.updateAdmin.mockImplementation(async (orderId: string) => {
      if (orderId === 'order-9') throw new Error('목 저장 실패');
      return { id: orderId };
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-003 안전 조끼 (라인 1) 선택' }),
    );
    await user.click(screen.getByRole('checkbox', { name: 'ORD-009 안전 모자 (라인 1) 선택' }));
    await user.click(screen.getByRole('button', { name: '발주 전송 완료 주문 2건 배송 처리' }));

    const dialog = await screen.findByRole('dialog', { name: '배송 처리 확인' });
    for (const orderNumber of ['ORD-003', 'ORD-009']) {
      await user.type(
        within(dialog).getByRole('textbox', { name: `${orderNumber} 택배사` }),
        'CJ대한통운',
      );
      await user.type(
        within(dialog).getByRole('textbox', { name: `${orderNumber} 송장번호` }),
        '1234567890',
      );
    }
    await user.click(within(dialog).getByRole('button', { name: '배송 처리' }));

    await waitFor(() => expect(apiMocks.updateAdmin).toHaveBeenCalledTimes(2));
    expect(
      await within(dialog).findByText(/ORD-009 저장 실패: 주문 배송 처리에 실패했습니다/),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('textbox', { name: 'ORD-003 택배사' }),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'ORD-009 택배사' })).toBeInTheDocument();
    expect(
      screen.getByText(
        '1건 주문을 배송중으로 목 API에 저장했습니다. 목 상태만 바뀌었으며 실제 택배 등록은 하지 않았습니다.',
      ),
    ).toBeInTheDocument();
  });

  it('같은 주문에 발주 전송 전 라인이 남아 있으면 그 주문만 제외하고 사유를 안내한다', async () => {
    const waitingLineOrder3: PurchaseLine = {
      ...sentLineOrder3Second,
      key: { orderId: 'order-3', lineIndex: 2 },
      productName: '안전 장갑 추가',
      sentAt: null,
      purchaseStage: 'waiting',
    };
    apiMocks.getCollection.mockImplementation(async () =>
      withLinesAppended('sup-1', [waitingLineOrder3, sentLineOrder9]),
    );
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-003 안전 조끼 (라인 1) 선택' }),
    );
    await user.click(screen.getByRole('checkbox', { name: 'ORD-009 안전 모자 (라인 1) 선택' }));

    expect(
      screen.getByText(
        'ORD-003 · 같은 주문에 발주 전송 전 라인이 남아 있어 발주 전송 처리 후 배송 처리해 주세요',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '발주 전송 완료 주문 1건 배송 처리' }));

    const dialog = await screen.findByRole('dialog', { name: '배송 처리 확인' });
    expect(within(dialog).getByText('ORD-009 · 안전 모자')).toBeInTheDocument();
    expect(within(dialog).queryByText(/ORD-003/)).not.toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: 'ORD-009 택배사' }), 'CJ대한통운');
    await user.type(
      within(dialog).getByRole('textbox', { name: 'ORD-009 송장번호' }),
      '1234567890',
    );
    await user.click(within(dialog).getByRole('button', { name: '배송 처리' }));

    await waitFor(() => expect(apiMocks.updateAdmin).toHaveBeenCalledTimes(1));
    expect(apiMocks.updateAdmin).toHaveBeenCalledWith('order-9', {
      status: 'shipping',
      trackingCarrier: 'CJ대한통운',
      trackingNumber: '1234567890',
    });
  });

  it('같은 주문에 배송중·완료 라인이 섞여 있으면 배송 처리하지 않고 사유를 안내한다', async () => {
    const shippingLineOrder3: PurchaseLine = {
      ...sentLineOrder3Second,
      key: { orderId: 'order-3', lineIndex: 1 },
      productName: '안전 고글',
      orderStatus: 'shipping',
      purchaseStage: 'shipping',
    };
    apiMocks.getCollection.mockImplementation(async () =>
      withLinesAppended('sup-1', [shippingLineOrder3]),
    );
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-003 안전 조끼 (라인 1) 선택' }),
    );

    expect(
      screen.getByText('ORD-003 · 배송중·완료 라인이 함께 있어 주문 상세에서 처리해 주세요'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /발주 전송 완료 주문 .* 배송 처리/ }),
    ).not.toBeInTheDocument();
    expect(apiMocks.updateAdmin).not.toHaveBeenCalled();
  });

  it('선택 라인이 일부여도 주문의 모든 라인이 발주 전송 완료면 주문 전체를 배송 처리한다', async () => {
    apiMocks.getCollection.mockImplementation(async () =>
      withLinesAppended('sup-1', [sentLineOrder3Second]),
    );
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-003 안전 고글 (라인 2) 선택' }),
    );
    await user.click(screen.getByRole('button', { name: '발주 전송 완료 주문 1건 배송 처리' }));

    const dialog = await screen.findByRole('dialog', { name: '배송 처리 확인' });
    expect(within(dialog).getByText('ORD-003 · 안전 조끼, 안전 고글')).toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: 'ORD-003 택배사' }), 'CJ대한통운');
    await user.type(
      within(dialog).getByRole('textbox', { name: 'ORD-003 송장번호' }),
      '1234567890',
    );
    await user.click(within(dialog).getByRole('button', { name: '배송 처리' }));

    await waitFor(() => expect(apiMocks.updateAdmin).toHaveBeenCalledTimes(1));
    expect(apiMocks.updateAdmin).toHaveBeenCalledWith('order-3', {
      status: 'shipping',
      trackingCarrier: 'CJ대한통운',
      trackingNumber: '1234567890',
    });
  });

  it('선택이 대기 라인뿐이면 배송 처리 대상이 아니므로 배송 처리 버튼을 보여 주지 않는다', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-001 안전 장갑 (라인 1) 선택' }),
    );

    expect(
      screen.getByRole('button', { name: '선택 대기 라인 1건 발주 전송 처리' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /배송 처리$/ })).not.toBeInTheDocument();
  });

  it('택배사명이 30자를 넘으면 택배사 필드 오류를 보이고 저장을 막는다', async () => {
    const user = userEvent.setup();
    const dialog = await openOrder3ShipmentDialog(user);

    await user.type(
      within(dialog).getByRole('textbox', { name: 'ORD-003 택배사' }),
      'A'.repeat(31),
    );
    await user.type(
      within(dialog).getByRole('textbox', { name: 'ORD-003 송장번호' }),
      '1234567890',
    );

    expect(within(dialog).getByText('택배사명은 30자 이하로 입력해 주세요')).toBeInTheDocument();
    expect(
      within(dialog).queryByText('송장번호는 30자 이하로 입력해 주세요'),
    ).not.toBeInTheDocument();
    const saveButton = within(dialog).getByRole('button', { name: '배송 처리' });
    expect(saveButton).toBeDisabled();
    await user.click(saveButton);
    expect(apiMocks.updateAdmin).not.toHaveBeenCalled();
  });

  it('송장번호가 30자를 넘으면 송장번호 필드 오류를 보이고 저장을 막는다', async () => {
    const user = userEvent.setup();
    const dialog = await openOrder3ShipmentDialog(user);

    await user.type(within(dialog).getByRole('textbox', { name: 'ORD-003 택배사' }), 'CJ대한통운');
    await user.type(
      within(dialog).getByRole('textbox', { name: 'ORD-003 송장번호' }),
      '1'.repeat(31),
    );

    expect(within(dialog).getByText('송장번호는 30자 이하로 입력해 주세요')).toBeInTheDocument();
    expect(
      within(dialog).queryByText('택배사명은 30자 이하로 입력해 주세요'),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '배송 처리' })).toBeDisabled();
    expect(apiMocks.updateAdmin).not.toHaveBeenCalled();
  });

  it('택배사명과 송장번호가 각각 30자이면 길이 오류 없이 저장한다', async () => {
    const user = userEvent.setup();
    const dialog = await openOrder3ShipmentDialog(user);
    const carrierName = 'A'.repeat(30);
    const trackingNumber = '1'.repeat(30);

    await user.type(within(dialog).getByRole('textbox', { name: 'ORD-003 택배사' }), carrierName);
    await user.type(
      within(dialog).getByRole('textbox', { name: 'ORD-003 송장번호' }),
      trackingNumber,
    );

    expect(within(dialog).queryByText(/자 이하로 입력해 주세요/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '배송 처리' }));

    await waitFor(() =>
      expect(apiMocks.updateAdmin).toHaveBeenCalledWith('order-3', {
        status: 'shipping',
        trackingCarrier: carrierName,
        trackingNumber,
      }),
    );
  });

  it('실서비스 모드에서는 선택 체크박스와 일괄 처리 버튼을 보여 주지 않는다', async () => {
    apiConfigMocks.mode = 'real';
    renderPage();

    expect(await screen.findByText(new RegExp(REAL_NOTICE))).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /발주 전송 처리|배송 처리/ }),
    ).not.toBeInTheDocument();
    expect(apiMocks.markSent).not.toHaveBeenCalled();
    expect(apiMocks.updateAdmin).not.toHaveBeenCalled();
  });

  it('목 데이터 안내 문구는 목록을 불러오는 중에도 보여 준다', () => {
    apiMocks.getCollection.mockImplementation(() => new Promise(() => {}));
    renderPage();

    expect(screen.getByText(MOCK_NOTICE)).toBeInTheDocument();
    expect(screen.getByText('발주 대상 주문을 불러오고 있습니다.')).toBeInTheDocument();
  });

  it('목 데이터 안내 문구는 목록 조회가 실패해도 보여 준다', async () => {
    apiMocks.getCollection.mockRejectedValue(new Error('목 조회 실패'));
    renderPage();

    expect(
      await screen.findByRole('heading', { name: '발주 대상 주문을 불러오지 못했습니다' }),
    ).toBeInTheDocument();
    expect(screen.getByText(MOCK_NOTICE)).toBeInTheDocument();
  });

  it('같은 주문과 같은 상품명의 라인도 체크박스 이름으로 구분한다', async () => {
    apiMocks.getCollection.mockImplementation(async () =>
      withLinesAppended('sup-1', [
        {
          ...sentLineOrder3Second,
          productName: '안전 조끼',
          key: { orderId: 'order-3', lineIndex: 2 },
        },
      ]),
    );
    renderPage();

    expect(
      await screen.findByRole('checkbox', { name: 'ORD-003 안전 조끼 (라인 1) 선택' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'ORD-003 안전 조끼 (라인 3) 선택' }),
    ).toBeInTheDocument();
  });

  it('수집 마감됐지만 자동 발주가 꺼진 묶음은 수집 마감 배지를 보여 준다', async () => {
    apiMocks.getCollection.mockResolvedValue([
      {
        supplierId: 'sup-3',
        supplierName: '세진 공구',
        orderDeadlineDays: 1,
        autoOrderEnabled: false,
        windowStartedAt: '2026-11-20T05:00:00.000Z',
        windowClosesAt: '2026-11-21T05:00:00.000Z',
        windowState: 'closed',
        lines: [
          {
            key: { orderId: 'order-7', lineIndex: 0 },
            orderNumber: 'ORD-007',
            orderedAt: '2026-11-20T05:00:00.000Z',
            productName: '드릴 비트',
            quantity: 1,
            orderStatus: 'paid',
            sentAt: null,
            purchaseStage: 'waiting',
          },
        ],
      },
    ]);
    const user = userEvent.setup();
    renderPage();

    const closedRegion = await screen.findByRole('region', { name: '세진 공구' });
    expect(within(closedRegion).getByText('수집 마감')).toBeInTheDocument();
    expect(
      within(closedRegion).getByRole('button', { name: '이 발주처 대기 주문 1건 발주 전송 처리' }),
    ).toBeEnabled();
    await user.click(
      within(closedRegion).getByRole('button', { name: '이 발주처 대기 주문 1건 발주 전송 처리' }),
    );
    expect(
      within(await screen.findByRole('dialog', { name: '발주 전송 처리 확인' })).queryByText(
        '자동 발주 대상 (발송은 하지 않음) 묶음입니다. 목 상태만 바꿉니다.',
      ),
    ).not.toBeInTheDocument();
  });

  it('자동 발주 대상 묶음은 발주 전송 버튼을 유지하고 확인 모달에서 발송하지 않는다고 보여 준다', async () => {
    const user = userEvent.setup();
    renderPage();

    const autoTargetRegion = await screen.findByRole('region', { name: '대성 부품' });
    const sendButton = within(autoTargetRegion).getByRole('button', {
      name: '이 발주처 대기 주문 1건 발주 전송 처리',
    });
    expect(
      within(autoTargetRegion).getByText('자동 발주 대상 (발송은 하지 않음)'),
    ).toBeInTheDocument();
    expect(sendButton).toBeEnabled();

    await user.click(sendButton);
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 처리 확인' });
    expect(
      within(dialog).getByText('자동 발주 대상 (발송은 하지 않음) 묶음입니다. 목 상태만 바꿉니다.'),
    ).toBeInTheDocument();
  });

  it('발주 전송 결과 영역은 처음부터 마운트되어 있고 결과 문구만 바뀐다', async () => {
    apiMocks.markSent.mockResolvedValue({ updated: 2, skipped: 0 });
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('button', { name: '이 발주처 대기 주문 2건 발주 전송 처리' }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 처리 확인' });
    const statusRegion = screen.getByRole('status');
    expect(statusRegion).toBeEmptyDOMElement();
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();

    await user.click(within(dialog).getByRole('button', { name: '발주 전송 처리' }));

    expect(
      await within(statusRegion).findByText(/2건을 발주 전송 처리했습니다\./),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toBe(statusRegion);
  });

  it('발주처 여러 곳 중 한 곳이 실패하면 성공한 곳만 반영하고 실패한 곳을 알린다', async () => {
    apiMocks.markSent.mockImplementation(async ({ supplierId }: { supplierId: string }) => {
      if (supplierId === 'sup-1') throw new Error('목 전송 실패');
      return { updated: 1, skipped: 0 };
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-001 안전 장갑 (라인 1) 선택' }),
    );
    await user.click(screen.getByRole('checkbox', { name: 'ORD-004 볼트 세트 (라인 1) 선택' }));
    await user.click(screen.getByRole('button', { name: '선택 대기 라인 2건 발주 전송 처리' }));
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 처리 확인' });
    await user.click(within(dialog).getByRole('button', { name: '발주 전송 처리' }));

    expect(
      await screen.findByText(
        /일부 발주처는 전송 처리하지 못했습니다\. 한결 자재: 발주 전송 처리에 실패했습니다/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        '1건을 발주 전송 처리했습니다. 0건은 이미 처리되어 건너뛰었습니다. 목 상태만 바뀌었으며 실제 이메일·팩스는 발송되지 않았습니다.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'ORD-001 안전 장갑 (라인 1) 선택' })).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: 'ORD-004 볼트 세트 (라인 1) 선택' }),
    ).not.toBeChecked();
  });

  it('발주 전송 처리가 끝나면 발주 관리와 주문 목록 쿼리를 무효화한다', async () => {
    apiMocks.markSent.mockResolvedValue({ updated: 2, skipped: 0 });
    const user = userEvent.setup();
    const queryClient = renderPage();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    await user.click(
      await screen.findByRole('button', { name: '이 발주처 대기 주문 2건 발주 전송 처리' }),
    );
    const dialog = await screen.findByRole('dialog', { name: '발주 전송 처리 확인' });
    await user.click(within(dialog).getByRole('button', { name: '발주 전송 처리' }));

    await waitFor(() => expect(apiMocks.markSent).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.purchaseOrders.all }),
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.orders.adminList });
  });

  it('같은 주문의 라인 일부가 검색으로 가려지면 배송 처리 버튼 없이 가려진 라인 사유를 보여 준다', async () => {
    apiMocks.getCollection.mockImplementation(async () =>
      withLinesAppended('sup-1', [sentLineOrder3Second]),
    );
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-003 안전 조끼 (라인 1) 선택' }),
    );
    await user.type(screen.getByRole('searchbox'), '조끼');

    expect(
      screen.getByText(
        'ORD-003 · 같은 주문에 검색이나 필터로 가린 라인이 있어 배송 처리할 수 없습니다',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /배송 처리$/ })).not.toBeInTheDocument();
    expect(apiMocks.updateAdmin).not.toHaveBeenCalled();
  });

  it('배송 처리 요청 자체가 실패해도 입력한 택배사와 송장번호를 지우지 않고 모달에 오류를 남긴다', async () => {
    const user = userEvent.setup();
    const dialog = await openOrder3ShipmentDialog(user);
    await user.type(within(dialog).getByRole('textbox', { name: 'ORD-003 택배사' }), 'CJ대한통운');
    await user.type(
      within(dialog).getByRole('textbox', { name: 'ORD-003 송장번호' }),
      '1234567890',
    );
    apiMocks.getShopApi.mockRejectedValueOnce(new Error('목 연결 실패'));
    await user.click(within(dialog).getByRole('button', { name: '배송 처리' }));

    expect(await within(dialog).findByText(/주문 배송 처리에 실패했습니다/)).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'ORD-003 택배사' })).toHaveValue(
      'CJ대한통운',
    );
    expect(within(dialog).getByRole('textbox', { name: 'ORD-003 송장번호' })).toHaveValue(
      '1234567890',
    );
    expect(within(dialog).getByRole('button', { name: '배송 처리' })).toBeEnabled();
    expect(apiMocks.updateAdmin).not.toHaveBeenCalled();
  });

  it('배송 처리 결과가 한 건도 저장되지 않으면 성공 문구 대신 저장 실패 안내를 보여 준다', async () => {
    apiMocks.updateAdmin.mockRejectedValue(new Error('목 저장 실패'));
    const user = userEvent.setup();
    const dialog = await openOrder3ShipmentDialog(user);
    await user.type(within(dialog).getByRole('textbox', { name: 'ORD-003 택배사' }), 'CJ대한통운');
    await user.type(
      within(dialog).getByRole('textbox', { name: 'ORD-003 송장번호' }),
      '1234567890',
    );
    await user.click(within(dialog).getByRole('button', { name: '배송 처리' }));

    expect(
      await screen.findByText('저장한 주문이 없습니다. 아래 사유를 확인해 주세요.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/배송중으로 목 API에 저장했습니다/)).not.toBeInTheDocument();
    expect(within(dialog).getByText(/ORD-003 저장 실패: /)).toBeInTheDocument();
  });

  it('배송 처리에 실패한 주문은 입력을 유지한 채 그 주문만 다시 저장할 수 있다', async () => {
    apiMocks.getCollection.mockImplementation(async () =>
      withLinesAppended('sup-1', [sentLineOrder9]),
    );
    let hasFailedOnce = false;
    apiMocks.updateAdmin.mockImplementation(async (orderId: string) => {
      if (orderId === 'order-9' && !hasFailedOnce) {
        hasFailedOnce = true;
        throw new Error('목 저장 실패');
      }
      return { id: orderId };
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('checkbox', { name: 'ORD-003 안전 조끼 (라인 1) 선택' }),
    );
    await user.click(screen.getByRole('checkbox', { name: 'ORD-009 안전 모자 (라인 1) 선택' }));
    await user.click(screen.getByRole('button', { name: '발주 전송 완료 주문 2건 배송 처리' }));
    const dialog = await screen.findByRole('dialog', { name: '배송 처리 확인' });
    for (const orderNumber of ['ORD-003', 'ORD-009']) {
      await user.type(
        within(dialog).getByRole('textbox', { name: `${orderNumber} 택배사` }),
        'CJ대한통운',
      );
      await user.type(
        within(dialog).getByRole('textbox', { name: `${orderNumber} 송장번호` }),
        '1234567890',
      );
    }
    await user.click(within(dialog).getByRole('button', { name: '배송 처리' }));
    expect(await within(dialog).findByText(/ORD-009 저장 실패/)).toBeInTheDocument();

    expect(within(dialog).getByRole('textbox', { name: 'ORD-009 택배사' })).toHaveValue(
      'CJ대한통운',
    );
    expect(within(dialog).getByRole('textbox', { name: 'ORD-009 송장번호' })).toHaveValue(
      '1234567890',
    );
    await user.click(within(dialog).getByRole('button', { name: '배송 처리' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '배송 처리 확인' })).not.toBeInTheDocument(),
    );
    expect(apiMocks.updateAdmin).toHaveBeenCalledTimes(3);
    expect(apiMocks.updateAdmin).toHaveBeenLastCalledWith('order-9', {
      status: 'shipping',
      trackingCarrier: 'CJ대한통운',
      trackingNumber: '1234567890',
    });
  });
});
