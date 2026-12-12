import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminMemberDetailPage } from './AdminMemberDetailPage';
import { AdminWithdrawnMemberDetailPage } from './AdminWithdrawnMemberDetailPage';
import { AdminMembersPage } from './AdminMembersPage';

const mocks = vi.hoisted(() => ({
  mode: 'real' as 'real' | 'mock',
  getShopApi: vi.fn(),
  list: vi.fn(),
  getById: vi.fn(),
  updateStatus: vi.fn(),
}));
vi.mock('@/lib/api-config', () => ({ getAdminApiConfig: () => ({ mode: mocks.mode }) }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));
const member = {
  id: '21',
  email: 'member@example.test',
  name: '한 회원',
  role: 'USER' as const,
  status: 'ACTIVE' as const,
  createdAt: '2026-02-01T00:00:00Z',
  phone: null,
  withdrawnAt: null,
  withdrawalReason: null,
  withdrawalReasonDetail: null,
  pointBalance: 2500,
  suspensionReason: null,
  recentOrders: [
    {
      id: '31',
      orderNo: 'ORD-31',
      status: 'EXPIRED' as const,
      orderName: '장갑',
      totalAmount: 5000,
      createdAt: '2026-01-01T00:00:00Z',
    },
  ],
};
function renderMember(entry: string) {
  const router = createMemoryRouter(
    [
      { path: '/members', element: <AdminMembersPage /> },
      { path: '/members/:memberId', element: <AdminMemberDetailPage /> },
      { path: '/members/withdrawn/:memberId', element: <AdminWithdrawnMemberDetailPage /> },
    ],
    { initialEntries: [entry] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  mocks.mode = 'real';
  mocks.getShopApi.mockReset();
  mocks.list.mockReset();
  mocks.getById.mockReset();
  mocks.updateStatus.mockReset();
  mocks.getShopApi.mockResolvedValue({
    adminMembers: { list: mocks.list, getById: mocks.getById, updateStatus: mocks.updateStatus },
  });
});
describe('Admin members real mode', () => {
  it('shows only API fields and keeps page totals distinct from page content', async () => {
    const user = userEvent.setup();
    mocks.list.mockResolvedValue({
      content: [
        {
          id: '21',
          email: member.email,
          name: member.name,
          role: 'USER',
          status: 'ACTIVE',
          createdAt: member.createdAt,
        },
      ],
      page: 0,
      size: 20,
      totalElements: 61,
      totalPages: 4,
    });
    renderMember('/members');
    expect(await screen.findByText('한 회원')).toBeInTheDocument();
    expect(screen.getByText('현재 조건 전체 61명')).toBeInTheDocument();
    expect(
      screen.getByText(/서버에서 받은 현재 페이지이며 전체 명단을 의미하지 않습니다/),
    ).toBeInTheDocument();
    expect(screen.queryByText('010-0000-0000')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: '회원 상태' }), 'SUSPENDED');
    await user.type(screen.getByLabelText('회원 이름 또는 이메일 검색'), 'member@example.test');
    await user.click(screen.getByRole('button', { name: '검색' }));
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({
          page: 0,
          size: 20,
          keyword: 'member@example.test',
          status: 'SUSPENDED',
        }),
        expect.anything(),
      ),
    );
  });
  it('filters through the API and resets to the first page when status changes', async () => {
    const user = userEvent.setup();
    mocks.list.mockResolvedValue({
      content: [
        {
          id: '21',
          email: member.email,
          name: member.name,
          role: 'USER',
          status: 'WITHDRAWN',
          createdAt: member.createdAt,
        },
      ],
      page: 0,
      size: 20,
      totalElements: 61,
      totalPages: 4,
    });
    renderMember('/members');
    expect(await screen.findByText('한 회원')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '2페이지' }));
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, size: 20 }),
        expect.anything(),
      ),
    );

    await user.selectOptions(screen.getByRole('combobox', { name: '회원 상태' }), 'WITHDRAWN');
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 0, size: 20, status: 'WITHDRAWN' }),
        expect.anything(),
      ),
    );
  });
  it('shows an em dash for null or omitted list fields while keeping rows by ID', async () => {
    mocks.list.mockResolvedValue({
      content: [
        { id: '21', email: null, name: null, role: null, status: null, createdAt: null },
        { id: '22', name: '누락 필드 회원' },
      ],
      page: 0,
      size: 20,
      totalElements: 2,
      totalPages: 1,
    });
    renderMember('/members');

    expect(await screen.findByText('누락 필드 회원')).toBeInTheDocument();
    const bodyRowTexts = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      );
    expect(bodyRowTexts).toEqual([
      ['—', '—', '—', '—', '—'],
      ['누락 필드 회원', '—', '—', '—', '—'],
    ]);
  });
  it('loads detail by ID, shows recent orders, and requires suspension reason', async () => {
    const user = userEvent.setup();
    mocks.getById.mockResolvedValue(member);
    let resolveUpdate!: (value: typeof member) => void;
    mocks.updateStatus.mockReturnValue(
      new Promise<typeof member>((resolve) => {
        resolveUpdate = resolve;
      }),
    );
    renderMember('/members/21');
    expect(await screen.findByText('ORD-31')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /권한 변경|역할 변경/ })).not.toBeInTheDocument();
    expect(screen.getAllByText('미제공').length).toBeGreaterThan(0);
    // phone이 null인 회원은 연락처 행 자체가 렌더되지 않아야 합니다(미제공 문구가 아님).
    expect(screen.queryByText('연락처')).not.toBeInTheDocument();
    expect(screen.getByText('적립금 잔액').nextElementSibling).toHaveTextContent('₩2,500');
    expect(screen.getByLabelText(/정지 사유/).closest('.p-20')).toBeInTheDocument();
    const suspend = screen.getByRole('button', { name: '정지' });
    expect(suspend).toBeDisabled();
    await user.type(screen.getByLabelText(/정지 사유/), '정책 위반');
    await user.click(suspend);
    // 정지는 확인 모달을 거쳐야 요청이 나갑니다.
    const confirmDialog = await screen.findByRole('dialog', { name: '회원을 정지할까요?' });
    await user.click(within(confirmDialog).getByRole('button', { name: '정지 저장' }));
    await waitFor(() => expect(suspend).toBeDisabled());
    await user.click(suspend);
    expect(mocks.updateStatus).toHaveBeenCalledTimes(1);
    resolveUpdate(member);
    await waitFor(() =>
      expect(mocks.updateStatus).toHaveBeenCalledWith('21', 'SUSPENDED', '정책 위반'),
    );
  });
  it('disables all status changes for withdrawn users', async () => {
    mocks.getById.mockResolvedValue({
      ...member,
      status: 'WITHDRAWN',
      withdrawnAt: '2026-03-01T00:00:00Z',
      withdrawalReason: '개인 사정',
      withdrawalReasonDetail: '계정 정리 요청',
    });
    renderMember('/members/21');
    // 상태는 운영자용 한글 라벨(탈퇴)로 보여 줍니다.
    await screen.findByText('탈퇴');
    expect(screen.getByRole('button', { name: '정지' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '정상 전환' })).toBeDisabled();
    expect(screen.getByText('탈퇴 사유').nextElementSibling).toHaveTextContent('개인 사정');
    expect(screen.getByText('탈퇴 상세 사유').nextElementSibling).toHaveTextContent(
      '계정 정리 요청',
    );
  });

  it('loads withdrawn members through the dedicated route without enabling status changes', async () => {
    mocks.getById.mockResolvedValue({ ...member, status: 'WITHDRAWN' });
    renderMember('/members/withdrawn/21');
    expect(await screen.findByText('적립금 잔액')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '정지' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '정상 전환' })).toBeDisabled();
  });

  it('hides member detail fields and recent orders omitted from the response', async () => {
    const withoutOptionalFields = Object.fromEntries(
      Object.entries(member).filter(
        ([key]) => !['phone', 'withdrawnAt', 'suspensionReason', 'recentOrders'].includes(key),
      ),
    );
    mocks.getById.mockResolvedValue(withoutOptionalFields);
    renderMember('/members/21');
    expect(await screen.findByText('한 회원')).toBeInTheDocument();
    expect(screen.queryByText('연락처')).not.toBeInTheDocument();
    expect(screen.queryByText(/최근 주문 \(/)).not.toBeInTheDocument();
  });

  it.each([
    ['email', '이메일'],
    ['name', '한 회원'],
    ['role', 'USER'],
    ['status', 'ACTIVE'],
    ['createdAt', '가입일'],
  ] as const)(
    'hides the %s field and fails closed when it is omitted',
    async (field, missingValue) => {
      const detailWithoutField = Object.fromEntries(
        Object.entries(member).filter(([key]) => key !== field),
      );
      mocks.getById.mockResolvedValue(detailWithoutField);
      renderMember('/members/21');

      await screen.findByText('상태 변경');
      expect(screen.queryByText(missingValue, { exact: true })).not.toBeInTheDocument();
      expect(screen.getByText(/최근 주문 \(1\)/)).toBeInTheDocument();
      if (field === 'status') {
        expect(screen.getByRole('button', { name: '정지' })).toBeDisabled();
        expect(screen.getByRole('button', { name: '정상 전환' })).toBeDisabled();
        expect(mocks.updateStatus).not.toHaveBeenCalled();
      }
    },
  );

  it('disables status changes when the member ID is omitted', async () => {
    const detailWithoutId = Object.fromEntries(
      Object.entries(member).filter(([key]) => key !== 'id'),
    );
    mocks.getById.mockResolvedValue(detailWithoutId);
    renderMember('/members/21');

    await screen.findByText('상태 변경');
    expect(screen.getByRole('button', { name: '정지' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '정상 전환' })).toBeDisabled();
    expect(
      screen.getByText('회원 ID 또는 상태 정보가 응답에 없어 상태 변경을 사용할 수 없습니다.'),
    ).toBeInTheDocument();
    expect(mocks.updateStatus).not.toHaveBeenCalled();
  });

  it('shows an order number as text when its order ID is omitted', async () => {
    mocks.getById.mockResolvedValue({
      ...member,
      recentOrders: [{ orderNo: 'ORD-31', orderName: '장갑' }],
    });
    renderMember('/members/21');

    expect(await screen.findByText('ORD-31')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'ORD-31' })).not.toBeInTheDocument();
    expect(screen.getByText('장갑')).toBeInTheDocument();
  });

  it('uses an internal index key when a recent order omits both identifiers', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.getById.mockResolvedValue({
      ...member,
      recentOrders: [{ orderName: '식별 정보 없는 주문' }],
    });

    try {
      renderMember('/members/21');
      expect(await screen.findByText('식별 정보 없는 주문')).toBeInTheDocument();
      expect(
        consoleError.mock.calls.some(([message]) => /unique.*key/i.test(String(message))),
      ).toBe(false);
    } finally {
      consoleError.mockRestore();
    }
  });
});
