import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AdminLayout } from './AdminLayout';

const authMocks = vi.hoisted(() => ({ getAdminAuth: vi.fn(), getCurrentUser: vi.fn() }));
vi.mock('@/lib/admin-auth', () => ({
  currentAdminQueryKey: ['admin', 'current-user'],
  getAdminAuth: authMocks.getAdminAuth,
}));

describe('AdminLayout 관리자 세션', () => {
  it('인증 클라이언트에서 읽은 서버 세션을 사용해 관리 화면을 연다', async () => {
    authMocks.getCurrentUser.mockResolvedValue({
      id: 'admin-1',
      loginId: 'admin@example.test',
      name: '관리자',
      role: 'owner',
    });
    authMocks.getAdminAuth.mockResolvedValue({ getCurrentUser: authMocks.getCurrentUser });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <AdminLayout />,
          children: [{ index: true, element: <p>관리자 화면 준비 완료</p> }],
        },
      ],
      { initialEntries: ['/'] },
    );

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(authMocks.getCurrentUser).toHaveBeenCalledWith(expect.anything()));
    expect(await screen.findByText('관리자 화면 준비 완료')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: '관리자 메뉴' })).toBeInTheDocument();
  });
});
