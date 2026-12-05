import { ApiError } from '@eum/api/errors';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SiteFooter } from '@/components/site-footer';

const apiMocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));

vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));

describe('useCompanyInfoQuery', () => {
  it('404 CONTENT_NOT_FOUND를 오류가 아닌 미등록 상태로 처리합니다', async () => {
    apiMocks.getShopApi.mockResolvedValue({
      company: {
        getInfo: vi.fn().mockRejectedValue(
          new ApiError('NOT_FOUND', 'not registered', {
            status: 404,
            serverCode: 'CONTENT_NOT_FOUND',
          }),
        ),
      },
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <SiteFooter />
      </QueryClientProvider>,
    );

    expect(
      await screen.findAllByText(/상호 · 대표자 · 사업자등록번호: 등록된 정보가 없습니다/),
    ).toHaveLength(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '다시 시도' })).not.toBeInTheDocument();
  });
});
