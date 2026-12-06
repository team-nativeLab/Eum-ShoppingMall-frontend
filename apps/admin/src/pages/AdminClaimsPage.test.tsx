import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AdminClaimsPage } from './AdminClaimsPage';

const apiMocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));

describe('Admin 클레임 real API 계약', () => {
  it('실제 클레임 목록 API를 조회하고 빈 결과를 표시한다', async () => {
    const listPage = vi.fn().mockResolvedValue({
      content: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    });
    apiMocks.getShopApi.mockResolvedValue({ claims: { adminListPage: listPage } });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <AdminClaimsPage />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: '취소·반품·교환' })).toBeInTheDocument();
    expect(await screen.findByText('조건에 맞는 신청이 없습니다')).toBeInTheDocument();
    expect(apiMocks.getShopApi).toHaveBeenCalled();
    expect(listPage).toHaveBeenCalledWith(
      expect.objectContaining({ page: 0, size: 20 }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
});
