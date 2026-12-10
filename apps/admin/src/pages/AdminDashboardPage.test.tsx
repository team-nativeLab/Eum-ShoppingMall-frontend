import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AdminDashboardPeriod,
  AdminDashboardSummary,
  AdminOrderApiStatus,
  AdminOrderSummaryDto,
} from '@eum/api/types';
import { AdminDashboardPage } from './AdminDashboardPage';

const dashboardMocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  getAdminSummary: vi.fn(),
  listAdminOrders: vi.fn(),
  listAdminProducts: vi.fn(),
}));
const apiConfigMock = vi.hoisted(() => ({ mode: 'real' }));

vi.mock('@/lib/shop-api', () => ({
  getShopApi: dashboardMocks.getShopApi,
}));

vi.mock('@/lib/api-config', () => ({
  getAdminApiConfig: () => ({ mode: apiConfigMock.mode }),
}));

const defaultSummary: AdminDashboardSummary = {
  period: 'WEEK',
  from: '2026-11-23T00:00:00.000Z',
  paidOrderCount: 12,
  salesAmount: 345000,
  newMemberCount: 4,
  pendingInquiryCount: 3,
  pendingQuoteCount: 2,
};

function renderDashboard() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <AdminDashboardPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('AdminDashboardPage real API', () => {
  beforeEach(() => {
    dashboardMocks.getShopApi.mockReset();
    dashboardMocks.getAdminSummary.mockReset();
    apiConfigMock.mode = 'real';
    dashboardMocks.getAdminSummary.mockImplementation(
      async (period: AdminDashboardPeriod): Promise<AdminDashboardSummary> => ({
        ...defaultSummary,
        period,
        from: period === 'MONTH' ? '2026-11-01T00:00:00.000Z' : defaultSummary.from,
      }),
    );
    dashboardMocks.listAdminOrders.mockReset();
    dashboardMocks.listAdminOrders.mockResolvedValue({
      content: [],
      page: 0,
      size: 100,
      totalElements: 0,
      totalPages: 0,
    });
    dashboardMocks.listAdminProducts.mockReset();
    dashboardMocks.listAdminProducts.mockResolvedValue({
      items: [],
      page: 1,
      pageSize: 100,
      totalCount: 0,
    });
    dashboardMocks.getShopApi.mockResolvedValue({
      dashboard: { getAdminSummary: dashboardMocks.getAdminSummary },
      adminOrders: { list: dashboardMocks.listAdminOrders },
      products: { adminPage: dashboardMocks.listAdminProducts },
    });
  });

  it('shows only the documented server aggregates and excludes the removed quote workflow', async () => {
    renderDashboard();

    const paidOrderTile = await screen.findByRole('link', { name: /결제 완료 주문/ });
    await waitFor(() => expect(paidOrderTile).toHaveTextContent('12'));
    expect(screen.getByRole('link', { name: /매출/ })).toHaveTextContent('345,000');
    expect(screen.getByRole('link', { name: /신규 회원/ })).toHaveTextContent('4');
    expect(screen.getByRole('link', { name: /대기 문의/ })).toHaveTextContent('3');
    expect(screen.queryByText(/견적/)).toBeNull();
    expect(await screen.findByText('일별 주문 건수')).toBeInTheDocument();
    expect(await screen.findByText('일별 결제 금액')).toBeInTheDocument();
    expect(await screen.findByText('최근 주문')).toBeInTheDocument();
    expect(await screen.findByText('상품 재고 상태')).toBeInTheDocument();
    expect(
      screen.getByRole('region', {
        name: '운영 지표: 주문·매출·신규 회원 최근 7일, 대기 문의 현재 기준',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /대기 문의/ })).toHaveTextContent('현재 대기');
    expect(screen.getByRole('option', { name: '최근 7일' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '최근 30일' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '오늘' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '조회 기간' })).toHaveValue('WEEK');
    expect(dashboardMocks.getAdminSummary).toHaveBeenCalledWith(
      'WEEK',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('keeps the dashboard structure visible with placeholders while the request is pending', () => {
    dashboardMocks.getAdminSummary.mockReturnValue(new Promise(() => {}));
    renderDashboard();

    expect(screen.getByRole('heading', { name: '대시보드' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '조회 기간' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /결제 완료 주문/ })).toHaveTextContent('—');
    expect(screen.getByRole('link', { name: /매출/ })).toHaveTextContent('—');
    expect(screen.getByRole('link', { name: /신규 회원/ })).toHaveTextContent('—');
    expect(screen.getByRole('link', { name: /대기 문의/ })).toHaveTextContent('—');
    expect(screen.getByText('대시보드 현황을 불러오고 있습니다.')).toBeInTheDocument();
  });

  it('shows placeholders for missing metrics and start date while preserving real zero values', async () => {
    dashboardMocks.getAdminSummary.mockResolvedValueOnce({
      ...defaultSummary,
      from: null,
      paidOrderCount: 0,
      salesAmount: null,
      newMemberCount: null,
      pendingInquiryCount: null,
      pendingQuoteCount: null,
    });
    renderDashboard();

    const paidOrderTile = screen.getByRole('link', { name: /결제 완료 주문/ });
    await waitFor(() => expect(paidOrderTile).toHaveTextContent('0'));
    expect(screen.getByRole('link', { name: /매출/ })).toHaveTextContent('—');
    expect(screen.getByRole('link', { name: /신규 회원/ })).toHaveTextContent('—');
    expect(screen.getByRole('link', { name: /대기 문의/ })).toHaveTextContent('—');
    expect(screen.getByText('기간 시작 —')).toBeInTheDocument();
  });

  it('reloads the server aggregate when the selected period changes', async () => {
    const user = userEvent.setup();
    renderDashboard();

    await screen.findByRole('link', { name: /결제 완료 주문/ });
    await user.selectOptions(screen.getByRole('combobox', { name: '조회 기간' }), 'MONTH');

    await waitFor(() => {
      expect(dashboardMocks.getAdminSummary).toHaveBeenCalledWith(
        'MONTH',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
    expect(await screen.findByRole('link', { name: /매출.*최근 30일/ })).toHaveTextContent(
      '345,000',
    );
    expect(
      screen.getByRole('region', {
        name: '운영 지표: 주문·매출·신규 회원 최근 30일, 대기 문의 현재 기준',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /대기 문의/ })).toHaveTextContent('현재 대기');
  });

  it('keeps the dashboard structure and retries after the protected request fails', async () => {
    const user = userEvent.setup();
    dashboardMocks.getAdminSummary.mockRejectedValueOnce(new Error('Unauthorized'));
    renderDashboard();

    expect(await screen.findByRole('alert')).toHaveTextContent('정보를 불러오지 못했습니다');
    expect(screen.getByRole('heading', { name: '대시보드' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '조회 기간' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /결제 완료 주문/ })).toHaveTextContent('—');
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: '다시 불러오기' }));

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /결제 완료 주문/ })).toHaveTextContent('12');
    });
  });
});

describe('AdminDashboardPage chart and pending panels', () => {
  const STATUS_PANEL_DESCRIPTION_30 = '최근 30일 내 생성된 주문의 현재 상태별 수';
  const STATUS_PANEL_DESCRIPTION_14 = '최근 14일 내 생성된 주문의 현재 상태별 수';
  const orderListControl = { failLargeOrderPages: false };

  const recentOrder = (id: number, status: AdminOrderSummaryDto['status']) => ({
    id: String(id),
    orderNo: `ORD-${id}`,
    memberId: '1',
    status,
    orderName: '테스트 주문',
    totalAmount: 10000,
    createdAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    paidAt: null,
  });

  // 14일 집계와 30일 집계는 같은 size=100 조회라서, 실패 주입은 초기 로드 뒤에만 켭니다.
  function setupOrderApi(options: {
    orders?: AdminOrderSummaryDto[];
    pendingTotals?: Partial<Record<'PAID' | 'CANCEL_REQUESTED', number>>;
    failPendingStatus?: 'PAID' | 'CANCEL_REQUESTED';
    /** 지정하면 모든 페이지가 같은 주문을 돌려주고 총 페이지 수를 이 값으로 합니다(부분 결과 시험용). */
    totalPages?: number;
  }) {
    dashboardMocks.listAdminOrders.mockImplementation(
      async (params: { page: number; size: number; status?: AdminOrderApiStatus }) => {
        if (params.status) {
          if (options.failPendingStatus === params.status) {
            throw new Error('Forbidden');
          }
          return {
            content: [],
            page: 0,
            size: 1,
            totalElements:
              options.pendingTotals?.[params.status as 'PAID' | 'CANCEL_REQUESTED'] ?? 0,
            totalPages: 1,
          };
        }
        if (params.size === 100 && orderListControl.failLargeOrderPages) {
          throw new Error('Server');
        }
        const repeatsPages = options.totalPages !== undefined;
        const content = params.page === 0 || repeatsPages ? (options.orders ?? []) : [];
        return {
          content,
          page: params.page,
          size: params.size,
          totalElements: content.length,
          totalPages: options.totalPages ?? (content.length === 0 ? 0 : 1),
        };
      },
    );
  }

  const largeOrderPageCalls = () =>
    dashboardMocks.listAdminOrders.mock.calls.filter(([params]) => params.size === 100).length;

  beforeEach(() => {
    orderListControl.failLargeOrderPages = false;
    dashboardMocks.getShopApi.mockReset();
    dashboardMocks.getAdminSummary.mockReset();
    dashboardMocks.getAdminSummary.mockResolvedValue(defaultSummary);
    dashboardMocks.listAdminOrders.mockReset();
    dashboardMocks.listAdminProducts.mockReset();
    dashboardMocks.listAdminProducts.mockResolvedValue({
      items: [],
      page: 1,
      pageSize: 100,
      totalCount: 0,
    });
    apiConfigMock.mode = 'real';
    dashboardMocks.getShopApi.mockResolvedValue({
      dashboard: { getAdminSummary: dashboardMocks.getAdminSummary },
      adminOrders: { list: dashboardMocks.listAdminOrders },
      products: { adminPage: dashboardMocks.listAdminProducts },
    });
  });

  it('shows the status, hourly, and pending work panels with their titles', async () => {
    setupOrderApi({});
    renderDashboard();

    expect(await screen.findByText('주문 상태 분포')).toBeInTheDocument();
    expect(screen.getByText('시간대별 주문 건수')).toBeInTheDocument();
    const pendingTable = screen.getByRole('table', { name: '처리 대기 업무 목록' });
    expect(within(pendingTable).getByText('대기 문의')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: /견적/ })).toBeNull();
  });

  it('shows the empty state in both breakdown panels when the window has no orders', async () => {
    setupOrderApi({ orders: [] });
    renderDashboard();

    const emptyMessages = await screen.findAllByText('이 기간에 주문이 없습니다');
    expect(emptyMessages).toHaveLength(2);
  });

  it('shows status counts with text labels and percentages from the window orders', async () => {
    setupOrderApi({
      orders: [
        recentOrder(1, 'PAID'),
        recentOrder(2, 'PAID'),
        recentOrder(3, 'DELIVERED'),
        recentOrder(4, 'DELIVERED'),
      ],
    });
    renderDashboard();

    const statusList = await screen.findByRole('list', { name: '주문 상태별 건수' });
    await waitFor(() => {
      expect(within(statusList).getAllByText('2건 (50%)')).toHaveLength(2);
    });
    expect(within(statusList).getByText('결제 완료')).toBeInTheDocument();
    expect(within(statusList).getByText('배송완료')).toBeInTheDocument();
  });

  it('counts an unknown server status in the total and shows it as 기타 상태', async () => {
    setupOrderApi({
      orders: [recentOrder(1, 'PAID'), recentOrder(2, 'NEW_SERVER_STATUS' as AdminOrderApiStatus)],
    });
    renderDashboard();

    const statusList = await screen.findByRole('list', { name: '주문 상태별 건수' });
    await waitFor(() => {
      expect(within(statusList).getAllByText('1건 (50%)')).toHaveLength(2);
    });
    expect(within(statusList).getByText('기타 상태')).toBeInTheDocument();
    expect(screen.queryAllByText('이 기간에 주문이 없습니다')).toHaveLength(0);
  });

  it('shows server total counts for CANCEL_REQUESTED and PAID regardless of collected orders', async () => {
    setupOrderApi({ orders: [], pendingTotals: { CANCEL_REQUESTED: 7, PAID: 5 } });
    renderDashboard();

    const pendingTable = await screen.findByRole('table', { name: '처리 대기 업무 목록' });
    await waitFor(() => {
      expect(within(pendingTable).getByText('7건')).toBeInTheDocument();
    });
    expect(within(pendingTable).getByText('5건')).toBeInTheDocument();
    expect(dashboardMocks.listAdminOrders).toHaveBeenCalledWith(
      { page: 0, size: 1, status: 'CANCEL_REQUESTED' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('shows an inline message for a failed pending count without an extra alert', async () => {
    setupOrderApi({ failPendingStatus: 'PAID', pendingTotals: { CANCEL_REQUESTED: 1 } });
    renderDashboard();

    const pendingTable = await screen.findByRole('table', { name: '처리 대기 업무 목록' });
    await waitFor(() => {
      expect(within(pendingTable).getByText('불러오지 못함')).toBeInTheDocument();
    });
    expect(screen.getByText(/일부 대기 건수를 불러오지 못했습니다/)).toBeInTheDocument();
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });

  it('requests the 30-day aggregate exactly once, only after selecting 30', async () => {
    const user = userEvent.setup();
    setupOrderApi({ orders: [recentOrder(1, 'PAID')] });
    renderDashboard();

    await screen.findByText('주문 상태 분포');
    // 기본 화면은 14일 집계 1회만 호출합니다(30일 호출 0회).
    expect(largeOrderPageCalls()).toBe(1);

    await user.selectOptions(screen.getByRole('combobox', { name: '차트 기간' }), '30');

    expect(await screen.findByText(STATUS_PANEL_DESCRIPTION_30)).toBeInTheDocument();
    await waitFor(() => {
      expect(largeOrderPageCalls()).toBe(2);
    });
    // 일별 그래프는 기간 선택과 무관하게 14일 표를 유지합니다.
    const dailyTable = screen.getByRole('table', { name: '최근 14일 주문 일별 값' });
    expect(within(dailyTable).getAllByRole('row')).toHaveLength(15);
    // 일별 표의 날짜는 YYYY.MM.DD 형식으로 통일합니다.
    const firstDateCell = within(dailyTable).getAllByRole('row')[1];
    expect(within(firstDateCell as HTMLElement).getAllByRole('cell')[0]).toHaveTextContent(
      /^\d{4}\.\d{2}\.\d{2}$/,
    );
    expect(dashboardMocks.getAdminSummary).not.toHaveBeenCalledWith('MONTH', expect.anything());
  });

  it('shows the 30-day partial notice in a role=status region with the collection limit', async () => {
    const user = userEvent.setup();
    setupOrderApi({ orders: [recentOrder(1, 'PAID')], totalPages: 25 });
    renderDashboard();

    await screen.findByText('주문 상태 분포');
    await user.selectOptions(screen.getByRole('combobox', { name: '차트 기간' }), '30');

    const notice = await screen.findByText(/최근 30일 주문 중 최신 2,000건만/);
    expect(notice).toHaveTextContent(
      '최근 30일 주문 중 최신 2,000건만 집계했습니다. 더 오래된 주문은 포함되지 않아 수치가 실제보다 적을 수 있습니다.',
    );
    expect(notice.closest('[role="status"]')).not.toBeNull();
  });

  it('shows the error only in the two breakdown panels when the 30-day aggregate fails', async () => {
    const user = userEvent.setup();
    setupOrderApi({ orders: [recentOrder(1, 'PAID')], pendingTotals: { PAID: 5 } });
    renderDashboard();

    await screen.findByText('주문 상태 분포');
    orderListControl.failLargeOrderPages = true;
    await user.selectOptions(screen.getByRole('combobox', { name: '차트 기간' }), '30');

    await waitFor(() => {
      expect(screen.getAllByText('주문 집계를 불러오지 못했습니다.')).toHaveLength(2);
    });
    // 일별 그래프, 대기 업무, 최근 주문은 그대로 남습니다.
    expect(
      within(screen.getByRole('table', { name: '최근 14일 주문 일별 값' })).getAllByRole('row'),
    ).toHaveLength(15);
    expect(
      within(screen.getByRole('table', { name: '처리 대기 업무 목록' })).getByText('5건'),
    ).toBeInTheDocument();
    expect(screen.getByRole('table', { name: '최근 주문 10건' })).toBeInTheDocument();
  });

  it('switches 14 to 30 and back to 14 without refetching the cached aggregates', async () => {
    const user = userEvent.setup();
    setupOrderApi({ orders: [recentOrder(1, 'PAID')] });
    renderDashboard();

    await screen.findByText('주문 상태 분포');
    const combobox = screen.getByRole('combobox', { name: '차트 기간' });
    await user.selectOptions(combobox, '30');
    await waitFor(() => {
      expect(largeOrderPageCalls()).toBe(2);
    });
    await user.selectOptions(combobox, '14');

    expect(await screen.findByText(STATUS_PANEL_DESCRIPTION_14)).toBeInTheDocument();
    expect(combobox).toHaveValue('14');
    const statusList = screen.getByRole('list', { name: '주문 상태별 건수' });
    expect(within(statusList).getByText('1건 (100%)')).toBeInTheDocument();
    expect(largeOrderPageCalls()).toBe(2);
    expect(
      within(screen.getByRole('table', { name: '최근 14일 주문 일별 값' })).getAllByRole('row'),
    ).toHaveLength(15);
  });
});

describe('AdminDashboardPage date and guidance text', () => {
  it('formats the period start and recent order times as YYYY.MM.DD HH:mm', async () => {
    dashboardMocks.getShopApi.mockReset();
    dashboardMocks.getAdminSummary.mockResolvedValue(defaultSummary);
    dashboardMocks.listAdminOrders.mockReset();
    dashboardMocks.listAdminOrders.mockResolvedValue({
      content: [
        {
          id: '1',
          orderNo: 'ORD-1',
          memberId: '1',
          status: 'PAID',
          orderName: '테스트 주문',
          totalAmount: 10000,
          createdAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
          paidAt: null,
        },
      ],
      page: 0,
      size: 100,
      totalElements: 1,
      totalPages: 1,
    });
    dashboardMocks.listAdminProducts.mockResolvedValue({
      items: [],
      page: 1,
      pageSize: 100,
      totalCount: 0,
    });
    apiConfigMock.mode = 'real';
    dashboardMocks.getShopApi.mockResolvedValue({
      dashboard: { getAdminSummary: dashboardMocks.getAdminSummary },
      adminOrders: { list: dashboardMocks.listAdminOrders },
      products: { adminPage: dashboardMocks.listAdminProducts },
    });
    renderDashboard();

    expect(
      await screen.findByText(/^기간 시작 \d{4}\.\d{2}\.\d{2} \d{2}:\d{2}$/),
    ).toBeInTheDocument();
    const recentTable = await screen.findByRole('table', { name: '최근 주문 10건' });
    await waitFor(() => {
      expect(
        within(recentTable).getByText(/^\d{4}\.\d{2}\.\d{2} \d{2}:\d{2}$/),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('최근 주문은 최신 10건 기준입니다.')).toBeInTheDocument();
    expect(screen.getByText('일별 그래프는 항상 최근 14일 기준입니다.')).toBeInTheDocument();
  });
});
