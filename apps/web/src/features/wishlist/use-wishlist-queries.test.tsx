import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWishlistPage } from './use-wishlist-queries';

const mocks = vi.hoisted(() => ({
  session: { member: { id: 'mem-1' } as null | { id: string }, status: 'ready' },
  list: vi.fn(),
}));
vi.mock('@/features/auth/member-session', () => ({ useMemberSession: () => mocks.session }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: async () => ({ wishlist: { list: mocks.list } }) }));

beforeEach(() => {
  mocks.session.member = { id: 'mem-1' };
  mocks.list.mockReset().mockImplementation(async () => ({
    items: [],
    page: 0,
    pageSize: 20,
    totalCount: mocks.session.member?.id === 'mem-1' ? 5 : 0,
  }));
});

describe('useWishlistPage', () => {
  it('회원이 바뀌면 이전 회원의 목록을 자리 표시로 보여 주지 않습니다', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(() => useWishlistPage(0), { wrapper });
    await waitFor(() => expect(result.current.data?.totalCount).toBe(5));
    mocks.list.mockImplementation(() => new Promise(() => undefined));
    mocks.session.member = { id: 'mem-2' };
    rerender();
    expect(result.current.data).toBeUndefined();
  });

  it('같은 회원의 페이지 이동은 이전 페이지를 유지합니다', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(({ page }) => useWishlistPage(page), {
      wrapper,
      initialProps: { page: 0 },
    });
    await waitFor(() => expect(result.current.data?.totalCount).toBe(5));
    mocks.list.mockImplementation(() => new Promise(() => undefined));
    rerender({ page: 1 });
    expect(result.current.isPlaceholderData).toBe(true);
    expect(result.current.data?.totalCount).toBe(5);
  });
});
