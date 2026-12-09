import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdminQuote, QuoteStatus } from '@eum/api/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminQuotesPage } from './AdminQuotesPage';

const mocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  adminListPage: vi.fn(),
  updateAdminStatus: vi.fn(),
}));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

function makeQuote(overrides: Partial<AdminQuote> = {}): AdminQuote {
  return {
    id: 'quote-1',
    memberId: null,
    productId: null,
    companyName: '이음건설',
    managerName: '김담당',
    phone: '010-1234-5678',
    email: 'quote@example.test',
    content: '안전모 100개 견적 요청',
    status: 'received',
    createdAt: '2026-12-01T09:00:00Z',
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AdminQuotesPage />
    </QueryClientProvider>,
  );
}

const quoteRows: AdminQuote[] = [
  makeQuote(),
  makeQuote({
    id: 'quote-2',
    memberId: '9',
    companyName: '안전건설',
    productId: '31',
    status: 'inProgress',
    content: '철물 견적',
  }),
];

describe('관리자 견적 문의 화면', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.adminListPage.mockImplementation(async (params: { status?: QuoteStatus }) => {
      const rows = params.status
        ? quoteRows.filter((quote) => quote.status === params.status)
        : quoteRows;
      return { items: rows, page: 1, pageSize: 20, totalCount: rows.length };
    });
    mocks.updateAdminStatus.mockImplementation(async (quoteId: string, status: QuoteStatus) => {
      const quote = quoteRows.find((item) => item.id === quoteId);
      if (quote) quote.status = status;
      return { ...quote, status } as AdminQuote;
    });
    mocks.getShopApi.mockResolvedValue({
      quotes: { adminListPage: mocks.adminListPage, updateAdminStatus: mocks.updateAdminStatus },
    });
    for (const quote of quoteRows)
      quote.status = quote.id === 'quote-2' ? 'inProgress' : 'received';
  });

  it('목록과 선택한 견적의 연락처·상품 정보를 보여 줍니다', async () => {
    renderPage();

    const list = await screen.findByRole('region', { name: '견적 문의 목록' });
    expect(within(list).getByText('이음건설')).toBeInTheDocument();
    expect(within(list).getByText('안전건설')).toBeInTheDocument();
    expect(within(list).getByText(/비회원/)).toBeInTheDocument();

    const detail = screen.getByRole('region', { name: '견적 문의 상세' });
    expect(within(detail).getByText('010-1234-5678')).toBeInTheDocument();
    expect(within(detail).getByText('quote@example.test')).toBeInTheDocument();
    expect(within(detail).getByText('특정 상품 없음')).toBeInTheDocument();
    expect(within(detail).getByText('안전모 100개 견적 요청')).toBeInTheDocument();
  });

  it('상태 필터를 누르면 서버에 해당 처리 상태만 요청합니다', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('region', { name: '견적 문의 목록' });

    await user.click(screen.getByRole('button', { name: '처리 중' }));

    await waitFor(() =>
      expect(mocks.adminListPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, pageSize: 20, status: 'inProgress' }),
        expect.anything(),
      ),
    );
    const list = screen.getByRole('region', { name: '견적 문의 목록' });
    expect(within(list).queryByText('이음건설')).not.toBeInTheDocument();
    expect(within(list).getByText('안전건설')).toBeInTheDocument();
  });

  it('처리 상태를 바꾸고 저장하면 서버에 변경을 보내고 완료 문구를 보여 줍니다', async () => {
    const user = userEvent.setup();
    renderPage();
    const detail = await screen.findByRole('region', { name: '견적 문의 상세' });
    const saveButton = within(detail).getByRole('button', { name: '처리 상태 저장' });
    expect(saveButton).toBeDisabled();

    await user.selectOptions(within(detail).getByLabelText('처리 상태'), 'completed');
    expect(saveButton).toBeEnabled();
    await user.click(saveButton);

    await waitFor(() =>
      expect(mocks.updateAdminStatus).toHaveBeenCalledWith('quote-1', 'completed'),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('처리 상태를 저장했습니다.');
  });

  it('저장이 실패하면 고정 안내 문구를 보여 주고 선택을 유지합니다', async () => {
    const user = userEvent.setup();
    mocks.updateAdminStatus.mockRejectedValueOnce(new Error('서버 원문 오류'));
    renderPage();
    const detail = await screen.findByRole('region', { name: '견적 문의 상세' });

    await user.selectOptions(within(detail).getByLabelText('처리 상태'), 'completed');
    await user.click(within(detail).getByRole('button', { name: '처리 상태 저장' }));

    expect(await screen.findByRole('status')).not.toHaveTextContent('서버 원문 오류');
    expect(within(detail).getByLabelText('처리 상태')).toHaveValue('completed');
  });
});
