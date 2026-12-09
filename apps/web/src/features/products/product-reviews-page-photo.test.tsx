import { ApiError } from '@eum/api/errors';
import type { Product, ProductReviewSummary } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AnchorHTMLAttributes } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberSessionProvider } from '@/features/auth/member-session';
import { getMemberAuth } from '@/lib/member-auth';
import { getShopApi } from '@/lib/shop-api';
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
vi.mock('@/lib/shop-api', () => ({ getShopApi: vi.fn() }));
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
  reviewCount: 0,
  createdAt: '2026-10-01T00:00:00+09:00',
  isFeatured: false,
};
const summary: ProductReviewSummary = {
  productId: product.id,
  averageRating: null,
  totalCount: 0,
  ratingCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  photoReviewCount: 0,
};
const reviewableItem = {
  orderItemId: 11,
  orderNo: 'ORD-1',
  orderedAt: '2026-10-01T00:00:00+09:00',
  productId: 'product-a',
  productName: '안전화',
  optionLabel: null,
  imageUrl: null,
};

const listReviewableItems = vi.fn();
const createReview = vi.fn();
const uploadImage = vi.fn();

function makeFiles(count: number) {
  return Array.from(
    { length: count },
    (_, index) => new File(['img'], `photo-${index + 1}.png`, { type: 'image/png' }),
  );
}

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

async function fillRequiredFields() {
  await screen.findByRole('combobox', { name: /구매 상품/ });
  await userEvent.selectOptions(screen.getByRole('combobox', { name: /구매 상품/ }), '11');
  await userEvent.type(screen.getByRole('textbox', { name: /리뷰 내용/ }), '좋아요');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getMemberAuth).mockResolvedValue({
    getCurrentUser: vi.fn().mockResolvedValue({ id: 'member-1', name: '테스트' }),
    logout: vi.fn().mockResolvedValue(undefined),
  } as never);
  listReviewableItems.mockResolvedValue([reviewableItem]);
  createReview.mockResolvedValue(undefined);
  uploadImage
    .mockReset()
    .mockImplementation(async (file: File) => ({ fileKey: `key-${file.name}`, url: 'https://x' }));
  vi.mocked(getShopApi).mockResolvedValue({
    products: { listReviewableItems, createReview },
    members: { uploadImage },
  } as unknown as Awaited<ReturnType<typeof getShopApi>>);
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

describe('리뷰 작성 폼의 사진 첨부', () => {
  it('limits attachments to five photos and rejects a batch that would exceed it', async () => {
    renderReviewsPage();
    await screen.findByRole('combobox', { name: /구매 상품/ });
    const photoInput = screen.getByLabelText(/사진 첨부/);

    await userEvent.upload(photoInput, makeFiles(6));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '사진은 최대 5장까지 첨부할 수 있습니다.',
    );
    expect(screen.queryByRole('list', { name: '첨부한 사진' })).not.toBeInTheDocument();

    await userEvent.upload(photoInput, makeFiles(5));

    expect(
      within(screen.getByRole('list', { name: '첨부한 사진' })).getAllByRole('listitem'),
    ).toHaveLength(5);
    expect(photoInput).toBeDisabled();
  });

  it('uploads photos first and sends their fileKeys as imageKeys', async () => {
    renderReviewsPage();
    await fillRequiredFields();
    await userEvent.upload(screen.getByLabelText(/사진 첨부/), makeFiles(2));

    await userEvent.click(screen.getByRole('button', { name: '리뷰 등록' }));

    await waitFor(() =>
      expect(createReview).toHaveBeenCalledWith('product-a', {
        orderItemId: 11,
        rating: 5,
        content: '좋아요',
        imageKeys: ['key-photo-1.png', 'key-photo-2.png'],
      }),
    );
    expect(uploadImage).toHaveBeenCalledTimes(2);
  });

  it('omits imageKeys when no photo is attached', async () => {
    renderReviewsPage();
    await fillRequiredFields();

    await userEvent.click(screen.getByRole('button', { name: '리뷰 등록' }));

    await waitFor(() =>
      expect(createReview).toHaveBeenCalledWith('product-a', {
        orderItemId: 11,
        rating: 5,
        content: '좋아요',
      }),
    );
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it('maps a photo upload failure to a fixed message and does not register the review', async () => {
    uploadImage.mockRejectedValueOnce(
      new ApiError('HTTP', '서버 원문 메시지', { status: 413, serverCode: 'FILE_TOO_LARGE' }),
    );
    renderReviewsPage();
    await fillRequiredFields();
    await userEvent.upload(screen.getByLabelText(/사진 첨부/), makeFiles(1));

    await userEvent.click(screen.getByRole('button', { name: '리뷰 등록' }));

    expect(
      await screen.findByText('사진 용량이 너무 큽니다. 더 작은 사진을 선택해 주세요.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('서버 원문 메시지')).not.toBeInTheDocument();
    expect(createReview).not.toHaveBeenCalled();
  });

  it('rejects an unsupported file type without adding it to the list', async () => {
    renderReviewsPage();
    await screen.findByRole('combobox', { name: /구매 상품/ });
    const pdf = new File(['x'], 'guide.pdf', { type: 'application/pdf' });

    fireEvent.change(screen.getByLabelText(/사진 첨부/), { target: { files: [pdf] } });

    expect(screen.getByRole('alert')).toHaveTextContent(
      '지원하지 않는 사진 형식입니다. jpg·png·gif·webp 파일을 선택해 주세요.',
    );
    expect(screen.queryByRole('list', { name: '첨부한 사진' })).not.toBeInTheDocument();
  });

  it('reuses uploaded fileKeys when the review is retried after a registration failure', async () => {
    createReview.mockRejectedValueOnce(new ApiError('HTTP', '서버 원문', { status: 500 }));
    renderReviewsPage();
    await fillRequiredFields();
    await userEvent.upload(screen.getByLabelText(/사진 첨부/), makeFiles(2));

    await userEvent.click(screen.getByRole('button', { name: '리뷰 등록' }));
    expect(
      await screen.findByText('리뷰를 등록하지 못했습니다. 구매 내역과 입력 내용을 확인해 주세요.'),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '리뷰 등록' }));

    await waitFor(() => expect(createReview).toHaveBeenCalledTimes(2));
    expect(uploadImage).toHaveBeenCalledTimes(2);
    expect(createReview.mock.calls[1]?.[1]).toEqual({
      orderItemId: 11,
      rating: 5,
      content: '좋아요',
      imageKeys: ['key-photo-1.png', 'key-photo-2.png'],
    });
  });

  it('attaches the same photo only once even when it is picked again', async () => {
    renderReviewsPage();
    await screen.findByRole('combobox', { name: /구매 상품/ });
    const [photo] = makeFiles(1);
    if (!photo) throw new Error('테스트 사진을 만들지 못했습니다.');

    await userEvent.upload(screen.getByLabelText(/사진 첨부/), photo);
    await userEvent.upload(screen.getByLabelText(/사진 첨부/), photo);

    expect(
      within(screen.getByRole('list', { name: '첨부한 사진' })).getAllByRole('listitem'),
    ).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent('이미 첨부한 사진입니다.');
  });

  it('checks the order fields before uploading any photo', async () => {
    renderReviewsPage();
    await screen.findByRole('combobox', { name: /구매 상품/ });
    await userEvent.upload(screen.getByLabelText(/사진 첨부/), makeFiles(1));
    await userEvent.type(screen.getByRole('textbox', { name: /리뷰 내용/ }), '내용');
    // 구매 상품을 고르지 않으면 제출 버튼이 막혀 업로드가 시작되지 않습니다.
    expect(screen.getByRole('button', { name: '리뷰 등록' })).toBeDisabled();
    expect(uploadImage).not.toHaveBeenCalled();
  });
});
