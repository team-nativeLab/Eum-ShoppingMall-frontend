import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MyPageScreen } from './mypage-screen';
import type { MyPageData } from './mypage-data';

const mocks = vi.hoisted(() => ({
  listReviewableItems: vi.fn(),
  useMyPageData: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/features/auth/member-session', () => ({
  useMemberSession: () => ({
    member: { id: 'member-reviews', email: 'member@example.com', name: '회원' },
    status: 'ready',
    refreshMember: async () => ({
      id: 'member-reviews',
      email: 'member@example.com',
      name: '회원',
    }),
    setMember: vi.fn(),
    clearMember: async () => undefined,
  }),
}));
vi.mock('@/features/wishlist/wishlist-context', () => ({
  useWishlist: () => ({
    isReady: true,
    isWishlisted: () => false,
    count: 0,
    ids: [],
    add: vi.fn(),
    remove: vi.fn(),
  }),
}));
vi.mock('@/features/products/local-collections-context', () => ({
  useLocalCollections: () => ({ recentIds: [] }),
}));
vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({ products: { listReviewableItems: mocks.listReviewableItems } }),
}));
vi.mock('./mypage-data', () => ({
  formatMyPageDate: (value: string) => value,
  getCollectionProductIds: () => [],
  useMyPageData: mocks.useMyPageData,
}));

const member = { id: 'member-reviews', email: 'member@example.com', name: '회원' };
const pageData: MyPageData = {
  member,
  orders: [],
  claims: [],
  coupons: [],
  couponOffers: [],
  points: [],
  addresses: [],
  products: [],
  unavailableProductIds: [],
  loadWarnings: [],
};

function renderPage(section: 'reviews' | 'orders') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MyPageScreen section={section} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.listReviewableItems.mockReset().mockResolvedValue([
    {
      orderItemId: 101,
      orderNo: 'EUM-REVIEW-1',
      orderedAt: '2026-12-01T00:00:00+09:00',
      productId: 'product-review-1',
      productName: '안전모',
      optionLabel: '검정',
      imageUrl: null,
    },
  ]);
  mocks.useMyPageData.mockReturnValue({
    data: pageData,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  });
});

describe('마이페이지 리뷰 작성 페이지', () => {
  it('리뷰 작성 메뉴에서 작성 가능 구매를 모아 보여 주고 해당 구매의 리뷰 폼으로 연결한다', async () => {
    renderPage('reviews');

    expect(
      await screen.findByRole('heading', { name: '리뷰 작성 가능한 상품 (1)' }),
    ).toBeInTheDocument();
    const reviewableItem = screen.getByText('안전모').closest('li');
    expect(reviewableItem).not.toBeNull();
    expect(
      within(reviewableItem as HTMLElement).getByRole('link', { name: '리뷰 작성' }),
    ).toHaveAttribute('href', '/products/product-review-1/reviews?orderItemId=101');
  });

  it('주문/배송 조회에서는 리뷰 작성 가능 구매를 중복으로 표시하지 않는다', () => {
    renderPage('orders');

    expect(
      screen.queryByRole('heading', { name: /리뷰 작성 가능한 상품/ }),
    ).not.toBeInTheDocument();
    expect(mocks.listReviewableItems).not.toHaveBeenCalled();
  });
});
