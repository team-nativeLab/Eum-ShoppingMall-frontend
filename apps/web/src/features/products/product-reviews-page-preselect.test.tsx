import type { Product, ProductReviewSummary } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMemberSession } from '@/features/auth/member-session';
import { ProductReviewsPage } from './product-reviews-page';

const reviewMocks = vi.hoisted(() => ({
  listReviewableItems: vi.fn(),
  useProductQuery: vi.fn(),
  useSummaryQuery: vi.fn(),
  useReviewsQuery: vi.fn(),
}));

vi.mock('@/features/auth/member-session', () => ({ useMemberSession: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({ products: { listReviewableItems: reviewMocks.listReviewableItems } }),
}));
vi.mock('./use-product-query', () => ({ useProductQuery: reviewMocks.useProductQuery }));
vi.mock('./use-product-review-summary-query', () => ({
  useProductReviewSummaryQuery: reviewMocks.useSummaryQuery,
}));
vi.mock('./use-product-reviews-query', () => ({
  useProductReviewsQuery: reviewMocks.useReviewsQuery,
}));
vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...linkProps
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...linkProps}>
      {children}
    </a>
  ),
}));

const product = {
  id: 'product-a',
  name: '안전화',
  brand: '안전브랜드',
  categoryId: 'category-a',
  price: 10000,
  listPrice: null,
  priceVisible: true,
  stockStatus: 'inStock',
  thumbnailUrl: null,
  summary: '',
  modelName: null,
  images: [],
  options: [],
  specifications: [],
  certifications: [],
  shipping: { method: '', estimate: '', fee: 0, countryOfOrigin: '', policy: '' },
  purchaseNotices: [],
  rating: null,
  reviewCount: 0,
  createdAt: '2026-10-01T00:00:00+09:00',
  isFeatured: false,
} as Product;
const summary: ProductReviewSummary = {
  productId: product.id,
  averageRating: 0,
  totalCount: 0,
  ratingCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  photoReviewCount: 0,
};

function renderPage(initialOrderItemId?: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProductReviewsPage productId={product.id} initialOrderItemId={initialOrderItemId} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(useMemberSession).mockReturnValue({
    member: { id: 'member-a', name: '회원' },
    status: 'ready',
    refreshMember: async () => null,
    setMember: vi.fn(),
    clearMember: async () => undefined,
  } as never);
  reviewMocks.listReviewableItems.mockResolvedValue([
    {
      orderItemId: 11,
      orderNo: 'EUM-1',
      orderedAt: '2026-12-01T00:00:00Z',
      productId: 'product-a',
      productName: '안전화',
      optionLabel: '260',
      imageUrl: null,
    },
  ]);
  reviewMocks.useProductQuery.mockReturnValue({ data: product, isPending: false, isError: false });
  reviewMocks.useSummaryQuery.mockReturnValue({
    data: summary,
    isPending: false,
    isSuccess: true,
    isError: false,
    refetch: vi.fn(),
  });
  reviewMocks.useReviewsQuery.mockReturnValue({
    data: { items: [], page: 1, pageSize: 5, totalCount: 0 },
    isPending: false,
    isSuccess: true,
    isError: false,
    isPlaceholderData: false,
  });
});

describe('리뷰 작성 화면 구매 내역 미리 선택', () => {
  it('주문 내역에서 넘어온 작성 가능한 구매 품목을 미리 선택합니다', async () => {
    renderPage('11');

    expect(await screen.findByLabelText(/구매 상품/)).toHaveValue('11');
  });

  it('이 상품의 작성 가능 품목이 아니면 선택하지 않습니다', async () => {
    renderPage('99');

    expect(await screen.findByLabelText(/구매 상품/)).toHaveValue('');
  });
});
