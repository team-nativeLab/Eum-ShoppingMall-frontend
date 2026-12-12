import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MyPageReviewableSection } from './mypage-review-section';

const apiMocks = vi.hoisted(() => ({ listReviewableItems: vi.fn() }));

vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({ products: { listReviewableItems: apiMocks.listReviewableItems } }),
}));

function renderSection() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MyPageReviewableSection memberId="member-a" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiMocks.listReviewableItems.mockReset();
});

describe('MyPageReviewableSection', () => {
  it('links each reviewable order item to the product review form with its order item preselected', async () => {
    apiMocks.listReviewableItems.mockResolvedValue([
      {
        orderItemId: 11,
        orderNo: 'EUM-1',
        orderedAt: '2026-12-01T00:00:00Z',
        productId: 'p-1',
        productName: '안전화',
        optionLabel: '260',
        imageUrl: null,
      },
    ]);
    renderSection();

    const link = await screen.findByRole('link', { name: '리뷰 작성' });
    expect(link).toHaveAttribute('href', '/products/p-1/reviews?orderItemId=11');
    expect(screen.getByText('안전화')).toBeInTheDocument();
  });

  it('explains when there is nothing to review', async () => {
    apiMocks.listReviewableItems.mockResolvedValue([]);
    renderSection();

    expect(
      await screen.findByText('리뷰를 작성할 수 있는 구매 내역이 없습니다.'),
    ).toBeInTheDocument();
  });

  it('offers a retry after the reviewable purchase request fails', async () => {
    apiMocks.listReviewableItems
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValueOnce([]);
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: '다시 시도' }));

    expect(
      await screen.findByText('리뷰를 작성할 수 있는 구매 내역이 없습니다.'),
    ).toBeInTheDocument();
  });
});
