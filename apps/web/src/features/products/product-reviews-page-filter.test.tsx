import type { Product, ProductReview, ProductReviewSummary } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AnchorHTMLAttributes } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberSessionProvider } from '@/features/auth/member-session';
import { getMemberAuth } from '@/lib/member-auth';
import { ProductReviewsPage } from './product-reviews-page';

const reviewMocks = vi.hoisted(() => ({
  useProductQuery: vi.fn(),
  useSummaryQuery: vi.fn(),
  useReviewsQuery: vi.fn(),
}));

vi.mock('./use-product-query', () => ({ useProductQuery: reviewMocks.useProductQuery }));
vi.mock('./use-product-review-summary-query', () => ({
  useProductReviewSummaryQuery: reviewMocks.useSummaryQuery,
}));
vi.mock('./use-product-reviews-query', () => ({
  useProductReviewsQuery: reviewMocks.useReviewsQuery,
}));
vi.mock('@/lib/member-auth', () => ({ getMemberAuth: vi.fn() }));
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

const product: Product = {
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
  rating: 4.5,
  reviewCount: 12,
  createdAt: '2026-10-01T00:00:00+09:00',
  isFeatured: false,
};
const summary: ProductReviewSummary = {
  productId: product.id,
  averageRating: 4.5,
  totalCount: 12,
  ratingCounts: { 1: 0, 2: 0, 3: 0, 4: 6, 5: 6 },
  photoReviewCount: 0,
};
const allReview: ProductReview = {
  id: 'review-all',
  productId: product.id,
  authorName: '김*리',
  rating: 5,
  content: '전체 필터의 리뷰입니다.',
  optionLabel: null,
  createdAt: '2026-10-01T00:00:00.000Z',
};

function renderReviewsPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemberSessionProvider>
        <ProductReviewsPage productId={product.id} />
      </MemberSessionProvider>
    </QueryClientProvider>,
  );
}

/** 필터·페이지 인자에 따라 다른 결과를 돌려주는 훅 대역 */
function mockReviewsByArgs(
  resolve: (params: {
    page: number;
    photoOnly: boolean;
  }) => Partial<ReturnType<typeof successState>>,
) {
  reviewMocks.useReviewsQuery.mockImplementation(
    (_productId: string, params: { page: number; photoOnly: boolean }) => ({
      ...successState([allReview], 12),
      ...resolve(params),
    }),
  );
}

function successState(items: ProductReview[], totalCount: number) {
  return {
    data: { items, page: 1, pageSize: 5, totalCount },
    isPending: false,
    isSuccess: true,
    isError: false,
    isPlaceholderData: false,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getMemberAuth).mockResolvedValue({
    getCurrentUser: vi.fn().mockResolvedValue(null),
    logout: vi.fn().mockResolvedValue(undefined),
  } as never);
  reviewMocks.useProductQuery.mockReturnValue({ data: product, isPending: false, isError: false });
  reviewMocks.useSummaryQuery.mockReturnValue({
    data: summary,
    isPending: false,
    isSuccess: true,
    isError: false,
    refetch: vi.fn(),
  });
  mockReviewsByArgs(() => ({}));
});

describe('리뷰 목록 포토 리뷰 필터', () => {
  it('requests photoOnly=true when the photo review filter is chosen and toggles aria-pressed', async () => {
    renderReviewsPage();

    await userEvent.click(screen.getByRole('button', { name: '포토 리뷰' }));

    expect(reviewMocks.useReviewsQuery).toHaveBeenLastCalledWith(
      product.id,
      expect.objectContaining({ photoOnly: true }),
    );
    expect(screen.getByRole('button', { name: '포토 리뷰' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: '전체' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('returns to page 1 when the filter changes', async () => {
    mockReviewsByArgs(() => ({
      data: { items: [allReview], page: 1, pageSize: 5, totalCount: 12 },
    }));
    renderReviewsPage();

    await userEvent.click(
      within(screen.getByRole('navigation', { name: '리뷰 페이지' })).getByRole('button', {
        name: '다음',
      }),
    );
    await waitFor(() =>
      expect(reviewMocks.useReviewsQuery).toHaveBeenLastCalledWith(
        product.id,
        expect.objectContaining({ page: 2, photoOnly: false }),
      ),
    );

    await userEvent.click(screen.getByRole('button', { name: '포토 리뷰' }));

    expect(reviewMocks.useReviewsQuery).toHaveBeenLastCalledWith(
      product.id,
      expect.objectContaining({ page: 1, photoOnly: true }),
    );
  });

  it('does not show the previous filter results while the new filter is loading', async () => {
    mockReviewsByArgs(({ photoOnly }) =>
      photoOnly ? { data: undefined, isPending: true, isSuccess: false } : {},
    );
    renderReviewsPage();
    expect(screen.getByText('전체 필터의 리뷰입니다.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '포토 리뷰' }));

    expect(screen.queryByText('전체 필터의 리뷰입니다.')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('리뷰를 불러오는 중입니다.');
  });

  it('shows the photo-review empty message when the photo filter has no results', async () => {
    mockReviewsByArgs(({ photoOnly }) => (photoOnly ? successState([], 0) : {}));
    renderReviewsPage();

    await userEvent.click(screen.getByRole('button', { name: '포토 리뷰' }));

    const emptyHeading = await screen.findByRole('heading', { name: '포토 리뷰가 없습니다' });
    expect(emptyHeading).toBeInTheDocument();
    expect(screen.queryByText('아직 작성된 리뷰가 없습니다')).not.toBeInTheDocument();
  });

  it('keeps the all-reviews empty message for the default filter', () => {
    mockReviewsByArgs(() => successState([], 0));
    renderReviewsPage();

    expect(
      screen.getByRole('heading', { name: '아직 작성된 리뷰가 없습니다' }),
    ).toBeInTheDocument();
    const list = screen.queryByRole('list', { name: '전체 리뷰' });
    expect(list).not.toBeInTheDocument();
    expect(within(document.body).queryByText('포토 리뷰가 없습니다')).not.toBeInTheDocument();
  });
});
