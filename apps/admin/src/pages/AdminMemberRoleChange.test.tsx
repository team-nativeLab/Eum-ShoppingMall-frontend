import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminMemberDetailPage } from './AdminMemberDetailPage';

const mocks = vi.hoisted(() => ({
  getById: vi.fn(),
  updateRole: vi.fn(),
  currentUser: vi.fn(),
}));
vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({
    adminMembers: { getById: mocks.getById, updateRole: mocks.updateRole },
  }),
}));
vi.mock('@/lib/admin-auth', () => ({
  currentAdminQueryKey: ['admin', 'current-user'],
  getAdminAuth: async () => ({ getCurrentUser: mocks.currentUser }),
}));
const target = { id: '21', name: '대상 회원', role: 'USER', status: 'ACTIVE' };
function renderPage() {
  const router = createMemoryRouter(
    [{ path: '/members/:memberId', element: <AdminMemberDetailPage /> }],
    {
      initialEntries: ['/members/21'],
    },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.getById.mockResolvedValue(target);
  mocks.currentUser.mockResolvedValue({ id: '1', role: 'SUPER_ADMIN' });
  mocks.updateRole.mockResolvedValue({ ...target, role: 'ADMIN' });
});
describe('회원 권한 변경', () => {
  it('최고 관리자는 확인한 뒤 한 번만 변경하고 상세를 갱신한다', async () => {
    const user = userEvent.setup();
    renderPage();
    const button = await screen.findByRole('button', { name: '관리자 권한으로 변경' });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    const dialog = screen.getByRole('dialog', { name: '회원 권한을 변경할까요?' });
    expect(mocks.updateRole).not.toHaveBeenCalled();
    mocks.getById.mockResolvedValue({ ...target, role: 'ADMIN' });
    await user.click(within(dialog).getByRole('button', { name: '권한 변경 저장' }));
    await waitFor(() => expect(mocks.updateRole).toHaveBeenCalledExactlyOnceWith('21', 'ADMIN'));
    expect(await screen.findByText('회원 권한을 저장했습니다.')).toBeInTheDocument();
    expect(mocks.getById.mock.calls.length).toBeGreaterThan(1);
  });
  it.each([
    [{ id: '1', role: 'ADMIN' }, target],
    [{ id: '21', role: 'SUPER_ADMIN' }, target],
    [
      { id: '1', role: 'SUPER_ADMIN' },
      { ...target, role: 'SUPER_ADMIN' },
    ],
    [
      { id: '1', role: 'SUPER_ADMIN' },
      { ...target, status: 'WITHDRAWN' },
    ],
    [
      { id: '1', role: 'SUPER_ADMIN' },
      { ...target, status: 'SUSPENDED' },
    ],
    [
      { id: '1', role: 'SUPER_ADMIN' },
      { ...target, id: undefined },
    ],
  ])('권한 또는 대상 조건이 맞지 않으면 관리자 승격을 막는다', async (admin, member) => {
    mocks.currentUser.mockResolvedValue(admin);
    mocks.getById.mockResolvedValue(member);
    renderPage();
    const button = await screen.findByRole('button', { name: '관리자 권한으로 변경' });
    await waitFor(() => expect(mocks.currentUser).toHaveBeenCalled());
    expect(button).toBeDisabled();
    expect(mocks.updateRole).not.toHaveBeenCalled();
  });
  it('변경 실패 시 오류를 표시하고 상세를 다시 조회한다', async () => {
    const user = userEvent.setup();
    mocks.updateRole.mockRejectedValue(new Error('failed'));
    renderPage();
    const button = await screen.findByRole('button', { name: '관리자 권한으로 변경' });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: '권한 변경 저장' }),
    );
    expect(await screen.findByText(/회원 권한을 저장하지 못했습니다/)).toBeInTheDocument();
    await waitFor(() => expect(mocks.getById.mock.calls.length).toBeGreaterThan(1));
  });
});
