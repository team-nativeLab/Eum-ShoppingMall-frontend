import { ApiError } from '@eum/api/errors';
import type { ProductReview } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getShopApi } from '@/lib/shop-api';
import { ProductReviewsSection } from './product-reviews-section';
import { ProductReviewOwnerControls } from './product-review-owner-controls';

vi.mock('@/features/auth/member-session', () => ({
  useMemberSession: () => ({ member: { id: 'member-1' }, status: 'ready' }),
}));

vi.mock('@/lib/shop-api', () => ({ getShopApi: vi.fn() }));

const reviewMocks = vi.hoisted(() => ({ useQuery: vi.fn() }));

vi.mock('./use-product-reviews-query', () => ({
  useProductReviewsQuery: reviewMocks.useQuery,
}));

vi.mock('@/lib/use-media-query', () => ({
  getScrollBehavior: () => 'auto',
  usePrefersReducedMotion: () => true,
}));

const myReview: ProductReview = {
  id: 'review-1',
  productId: 'product-1',
  authorName: '김*리',
  rating: 4,
  content: '처음 작성한 리뷰 내용입니다.',
  optionLabel: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  isMine: true,
};

const otherReview: ProductReview = {
  ...myReview,
  id: 'review-2',
  authorName: '박*수',
  content: '다른 회원의 리뷰입니다.',
  isMine: false,
};

const updateReview = vi.fn<(...args: unknown[]) => Promise<void>>();
const deleteReview = vi.fn<(...args: unknown[]) => Promise<void>>();

function renderWithQuery(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  updateReview.mockReset().mockResolvedValue(undefined);
  deleteReview.mockReset().mockResolvedValue(undefined);
  vi.mocked(getShopApi).mockResolvedValue({
    products: { updateReview, deleteReview },
  } as unknown as Awaited<ReturnType<typeof getShopApi>>);
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
});

describe('ProductReviewOwnerControls', () => {
  it('수정에서 내용만 바꾸면 바뀐 내용만 보냅니다', async () => {
    renderWithQuery(<ProductReviewOwnerControls productId="product-1" review={myReview} />);

    fireEvent.click(screen.getByRole('button', { name: '수정' }));
    fireEvent.change(screen.getByLabelText('리뷰 내용'), {
      target: { value: '고친 리뷰 내용입니다.' },
    });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('리뷰를 수정했습니다.')).toBeInTheDocument();
    expect(updateReview).toHaveBeenCalledWith('product-1', 'review-1', {
      content: '고친 리뷰 내용입니다.',
    });
    expect(updateReview.mock.calls[0]?.[2]).not.toHaveProperty('rating');
  });

  it('별점만 바꾸면 rating만 보냅니다', async () => {
    renderWithQuery(<ProductReviewOwnerControls productId="product-1" review={myReview} />);

    fireEvent.click(screen.getByRole('button', { name: '수정' }));
    fireEvent.change(screen.getByLabelText('별점'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('리뷰를 수정했습니다.')).toBeInTheDocument();
    expect(updateReview).toHaveBeenCalledWith('product-1', 'review-1', { rating: 2 });
  });

  it('바뀐 항목이 없으면 요청하지 않고 수정 창을 닫습니다', async () => {
    renderWithQuery(<ProductReviewOwnerControls productId="product-1" review={myReview} />);

    fireEvent.click(screen.getByRole('button', { name: '수정' }));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(screen.queryByText('리뷰를 수정했습니다.')).not.toBeInTheDocument());
    expect(updateReview).not.toHaveBeenCalled();
  });

  it('공백만 남긴 리뷰 내용은 요청하지 않고 필드 안내를 보여 줍니다', async () => {
    renderWithQuery(<ProductReviewOwnerControls productId="product-1" review={myReview} />);

    fireEvent.click(screen.getByRole('button', { name: '수정' }));
    fireEvent.change(screen.getByLabelText('리뷰 내용'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('리뷰 내용을 입력해 주세요.')).toBeInTheDocument();
    expect(screen.getByLabelText('리뷰 내용')).toHaveAttribute('aria-invalid', 'true');
    expect(updateReview).not.toHaveBeenCalled();
  });

  it('삭제는 확인 대화상자를 거쳐 한 번만 요청합니다', async () => {
    renderWithQuery(<ProductReviewOwnerControls productId="product-1" review={myReview} />);

    fireEvent.click(screen.getByRole('button', { name: '삭제' }));
    fireEvent.click(screen.getByRole('button', { name: '삭제하기' }));

    await waitFor(() => expect(deleteReview).toHaveBeenCalledTimes(1));
    expect(deleteReview).toHaveBeenCalledWith('product-1', 'review-1');
  });

  it('404 REVIEW_NOT_FOUND는 서버 message 원문 대신 고정 문구를 보여 줍니다', async () => {
    deleteReview.mockRejectedValueOnce(
      new ApiError('NOT_FOUND', '서버 원문 메시지', {
        status: 404,
        serverCode: 'REVIEW_NOT_FOUND',
      }),
    );
    renderWithQuery(<ProductReviewOwnerControls productId="product-1" review={myReview} />);

    fireEvent.click(screen.getByRole('button', { name: '삭제' }));
    fireEvent.click(screen.getByRole('button', { name: '삭제하기' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '리뷰를 찾을 수 없습니다. 목록을 새로고침해 주세요.',
    );
    expect(screen.queryByText(/서버 원문/)).not.toBeInTheDocument();
  });
});

describe('ProductReviewsSection 본인 리뷰 표시', () => {
  it('본인 리뷰에만 수정·삭제 버튼을 두고 다른 회원의 리뷰에는 두지 않습니다', () => {
    reviewMocks.useQuery.mockReturnValue({
      data: { items: [myReview, otherReview], page: 1, pageSize: 5, totalCount: 2 },
      isPending: false,
      isError: false,
      isPlaceholderData: false,
    });

    renderWithQuery(
      <ProductReviewsSection
        productId="product-1"
        reviewCount={2}
        sectionId="product-tab-reviews"
        brand={null}
      />,
    );

    const list = screen.getByRole('list', { name: '리뷰 목록' });
    const items = list.querySelectorAll(':scope > li');
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector('button')?.textContent).toBe('수정');
    expect(items[1]?.textContent).not.toContain('수정');
    expect(items[1]?.textContent).not.toContain('삭제');
  });
});
