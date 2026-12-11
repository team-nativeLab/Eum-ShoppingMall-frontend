import type { Product } from '@eum/api/types';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLocalCollections } from '@/features/products/local-collections-context';
import { ProductCollectionView } from './mypage-collection-section';

vi.mock('@/features/products/local-collections-context', () => ({
  useLocalCollections: vi.fn(),
}));
vi.mock('@/features/products/product-card', () => ({
  ProductCard: ({ product }: { product: Product }) => <p>{product.name}</p>,
}));
vi.mock('./mypage-shell', () => ({
  MyPageActionLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

const pruneProductIds = vi.fn();
const product = { id: 'p-a', name: '안전화' } as Product;

function setCollections(recentIds: string[]) {
  vi.mocked(useLocalCollections).mockReturnValue({
    wishlistIds: [],
    recentIds,
    recentViewedAt: {},
    toggleWishlist: vi.fn(),
    recordRecent: vi.fn(),
    removeRecent: vi.fn(),
    clearRecent: vi.fn(),
    pruneProductIds,
  } as never);
}

beforeEach(() => {
  pruneProductIds.mockReset();
});

describe('ProductCollectionView deleted candidates', () => {
  it('does not prune on render and prunes only after the user confirms', async () => {
    const user = userEvent.setup();
    setCollections(['p-a', 'p-del']);
    render(
      <ProductCollectionView
        mode="recent"
        products={[product]}
        unavailableProductIds={[]}
        deletedProductIds={['p-del']}
      />,
    );

    expect(screen.getByText('삭제되었거나 판매 중지된 상품 1개가 있습니다.')).toBeInTheDocument();
    expect(pruneProductIds).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '목록에서 정리' }));
    expect(pruneProductIds).toHaveBeenCalledWith(['p-del']);
  });
});

describe('ProductCollectionView retry', () => {
  it('shows exactly one retry button for all unavailable items and calls onRetry', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    setCollections(['p-x', 'p-y']);
    render(
      <ProductCollectionView
        mode="recent"
        products={[]}
        unavailableProductIds={['p-x', 'p-y']}
        onRetry={onRetry}
      />,
    );

    const retryButtons = screen.getAllByRole('button', { name: '다시 시도' });
    expect(retryButtons).toHaveLength(1);
    await user.click(retryButtons[0] as HTMLElement);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
