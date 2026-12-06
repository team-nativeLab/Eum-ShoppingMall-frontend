import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AdminCouponsPage, emptyDraft } from './AdminCouponsPage';

const apiMocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));

function createWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe('Admin 쿠폰 real API 계약', () => {
  it('쿠폰 기본 시작일과 종료일을 한국 현지 날짜로 설정한다', () => {
    const draft = emptyDraft(new Date('2026-12-05T16:00:00.000Z'));

    expect(draft.startsAt).toBe('2026-12-06');
    expect(draft.endsAt).toBe('2026-12-06');
  });

  it('관리자 쿠폰 API에서 빈 목록을 불러온다', async () => {
    const adminListPage = vi.fn().mockResolvedValue({
      content: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    });
    apiMocks.getShopApi.mockResolvedValue({ coupons: { adminListPage } });
    render(<AdminCouponsPage />, { wrapper: createWrapper() });

    expect(await screen.findByRole('heading', { name: '쿠폰 관리' })).toBeInTheDocument();
    expect(await screen.findByText('등록된 쿠폰이 없습니다')).toBeInTheDocument();
    expect(adminListPage).toHaveBeenCalledWith({ page: 0, size: 20 }, expect.anything());
  });
});
