import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@eum/api/errors';
import { AdminAuditLogsPage } from './AdminAuditLogsPage';

const mocks = vi.hoisted(() => ({ listPage: vi.fn(), getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const log = {
  id: 'log-1',
  actorMemberId: '4',
  createdAt: '2026-01-01T00:00:00Z',
  ipAddress: '203.0.113.7',
  action: 'ORDER_CANCEL',
  targetType: 'ORDER',
  targetId: '7',
  summary: '주문 취소',
  details: '{"reason":"고객 요청"}',
  responseStatus: 200,
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AdminAuditLogsPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.listPage
    .mockReset()
    .mockResolvedValue({ content: [log], page: 0, size: 20, totalElements: 1, totalPages: 1 });
  mocks.getShopApi.mockResolvedValue({ adminAuditLogs: { listPage: mocks.listPage } });
});

describe('AdminAuditLogsPage', () => {
  it('loads the first page with 1-based state mapped to a 0-based request and id DESC sort', async () => {
    renderPage();

    expect(await screen.findByText('주문 취소')).toBeInTheDocument();
    expect(mocks.listPage).toHaveBeenCalledWith(
      {
        actorMemberId: undefined,
        targetType: undefined,
        kind: undefined,
        fromDate: undefined,
        toDate: undefined,
        page: 0,
        size: 20,
        sort: ['id,DESC'],
      },
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('requests page 2 as server page index 1 and keeps the pagination visible while moving', async () => {
    mocks.listPage.mockResolvedValue({
      content: [log],
      page: 0,
      size: 20,
      totalElements: 41,
      totalPages: 3,
    });
    renderPage();
    await screen.findByText('주문 취소');

    await userEvent.click(screen.getByRole('button', { name: '2페이지' }));

    await waitFor(() =>
      expect(mocks.listPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, size: 20 }),
        expect.anything(),
      ),
    );
    expect(screen.getByRole('navigation', { name: '페이지 이동' })).toBeInTheDocument();
  });

  it('keeps details hidden until the row is expanded', async () => {
    renderPage();
    await screen.findByText('주문 취소');

    expect(screen.queryByText('{"reason":"고객 요청"}')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '상세 보기' }));
    expect(screen.getByText('{"reason":"고객 요청"}')).toBeInTheDocument();
  });

  it('applies trimmed filters and kind on search', async () => {
    renderPage();
    await screen.findByText('주문 취소');

    await userEvent.type(screen.getByRole('textbox', { name: '관리자 회원 ID' }), ' 4 ');
    await userEvent.type(screen.getByRole('textbox', { name: '대상 유형' }), ' ORDER ');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '구분' }), 'CHANGE');
    await userEvent.click(screen.getByRole('button', { name: '검색' }));

    await waitFor(() =>
      expect(mocks.listPage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          actorMemberId: '4',
          targetType: 'ORDER',
          kind: 'CHANGE',
          page: 0,
        }),
        expect.anything(),
      ),
    );
  });

  it('rejects a start date after the end date without querying', async () => {
    renderPage();
    await screen.findByText('주문 취소');
    const calls = mocks.listPage.mock.calls.length;

    fireEvent.change(screen.getByLabelText('시작일'), { target: { value: '2026-02-10' } });
    fireEvent.change(screen.getByLabelText('종료일'), { target: { value: '2026-02-01' } });
    await userEvent.click(screen.getByRole('button', { name: '검색' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('시작일이 종료일보다 늦습니다.');
    expect(mocks.listPage.mock.calls.length).toBe(calls);
  });

  it('rejects a non-numeric actor member ID without querying', async () => {
    renderPage();
    await screen.findByText('주문 취소');
    const calls = mocks.listPage.mock.calls.length;

    fireEvent.change(screen.getByLabelText('관리자 회원 ID'), { target: { value: 'abc' } });
    await userEvent.click(screen.getByRole('button', { name: '검색' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('숫자로만 입력');
    expect(mocks.listPage.mock.calls.length).toBe(calls);
  });

  it.each([
    [403, '권한이 없습니다'],
    [401, '로그인이 만료되었습니다'],
    [400, '조회 조건'],
    [500, '서버에서 감사 로그를 처리하지 못했습니다'],
  ])('HTTP %i 실패는 원인별 안내 문구를 보여 준다', async (status, expectedText) => {
    mocks.listPage.mockRejectedValue(new ApiError('HTTP', 'raw server text', { status }));
    renderPage();

    const failure = await screen.findByRole('alert');
    expect(failure).toHaveTextContent('감사 로그를 불러오지 못했습니다');
    expect(failure).toHaveTextContent(expectedText);
    expect(failure).not.toHaveTextContent('raw server text');
  });

  it('shows the server-failure message for a non-JSON 5xx instead of the format message', async () => {
    mocks.listPage.mockRejectedValue(
      new ApiError('INVALID_RESPONSE', '서버 응답 형식이 올바르지 않습니다.', { status: 502 }),
    );
    renderPage();

    const failure = await screen.findByRole('alert');
    expect(failure).toHaveTextContent('서버에서 감사 로그를 처리하지 못했습니다');
    expect(failure).not.toHaveTextContent('서버 응답 형식이 예상과 달라');
  });

  it('keeps the format message for a malformed 2xx response', async () => {
    mocks.listPage.mockRejectedValue(
      new ApiError('INVALID_RESPONSE', '서버 응답 형식이 올바르지 않습니다.', { status: 200 }),
    );
    renderPage();

    const failure = await screen.findByRole('alert');
    expect(failure).toHaveTextContent('서버 응답 형식이 예상과 달라');
  });

  it('shows the empty state when no log matches', async () => {
    mocks.listPage.mockResolvedValue({
      content: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    });
    renderPage();

    expect(await screen.findByText('조건에 맞는 감사 로그가 없습니다.')).toBeInTheDocument();
  });

  it('lists the table headers including IP address', async () => {
    renderPage();
    const table = await screen.findByRole('table');

    expect(within(table).getByRole('columnheader', { name: 'IP 주소' })).toBeInTheDocument();
  });

  it('keeps all filter controls aligned in a responsive three-column grid', async () => {
    const { container } = renderPage();
    await screen.findByText('주문 취소');

    const form = container.querySelector('form');
    expect(form).toHaveClass('grid', 'min-w-0', 'sm:grid-cols-2', 'lg:grid-cols-3');
    for (const label of ['관리자 회원 ID', '대상 유형', '구분', '시작일', '종료일', '정렬']) {
      const field = screen.getByLabelText(label).closest('label');
      expect(field).toHaveClass('grid', 'min-w-0', 'gap-4');
      expect(screen.getByLabelText(label)).toHaveClass('w-full', 'min-w-0');
    }
    const actions = screen.getByRole('button', { name: '검색' }).parentElement;
    expect(actions).toHaveClass('flex', 'flex-wrap', 'items-center', 'gap-8');
  });
});
