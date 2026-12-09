import { ApiError } from '@eum/api/errors';
import type { ProductReview } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getShopApi } from '@/lib/shop-api';
import { ProductReviewsSection } from './product-reviews-section';

vi.mock('@/lib/shop-api', () => ({ getShopApi: vi.fn() }));

const sessionMocks = vi.hoisted(() => ({ useMemberSession: vi.fn() }));
vi.mock('@/features/auth/member-session', () => ({
  useMemberSession: sessionMocks.useMemberSession,
}));

const reviewMocks = vi.hoisted(() => ({ useQuery: vi.fn() }));

vi.mock('./use-product-reviews-query', () => ({
  useProductReviewsQuery: reviewMocks.useQuery,
}));

vi.mock('@/lib/use-media-query', () => ({
  getScrollBehavior: () => 'auto',
  usePrefersReducedMotion: () => true,
}));

const otherReview: ProductReview = {
  id: 'review-2',
  productId: 'product-1',
  authorName: '박*수',
  rating: 4,
  content: '다른 회원의 리뷰입니다.',
  optionLabel: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  isMine: false,
};

const reportReview = vi.fn<(...args: unknown[]) => Promise<unknown>>();

function renderSection(reviews: ProductReview[]) {
  reviewMocks.useQuery.mockReturnValue({
    data: { items: reviews, page: 1, pageSize: 5, totalCount: reviews.length },
    isPending: false,
    isError: false,
    isPlaceholderData: false,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const ui: ReactElement = (
    <QueryClientProvider client={queryClient}>
      <ProductReviewsSection
        productId="product-1"
        reviewCount={reviews.length}
        sectionId="reviews"
        brand={null}
      />
    </QueryClientProvider>
  );
  return render(ui);
}

async function openReportDialog() {
  await userEvent.click(screen.getByRole('button', { name: /리뷰 신고하기/ }));
  return screen.getByRole('dialog');
}

beforeEach(() => {
  sessionMocks.useMemberSession.mockReturnValue({ member: { id: 'member-1' }, status: 'ready' });
  reportReview.mockReset().mockResolvedValue({
    id: 'report-1',
    reviewId: 'review-2',
    reason: 'SPAM',
    detail: null,
    status: 'RECEIVED',
    createdAt: '2026-10-02T00:00:00.000Z',
  });
  vi.mocked(getShopApi).mockResolvedValue({
    products: { reportReview },
  } as unknown as Awaited<ReturnType<typeof getShopApi>>);
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
});

describe('ProductReviewReportControl', () => {
  it('does not render the report button or footer for my own review', () => {
    renderSection([{ ...otherReview, id: 'review-1', isMine: true }]);

    expect(screen.queryByRole('button', { name: /리뷰 신고하기/ })).not.toBeInTheDocument();
  });

  it('blocks submission until a reason is chosen', async () => {
    renderSection([otherReview]);
    const dialog = await openReportDialog();

    await userEvent.click(within(dialog).getByRole('button', { name: '신고 접수' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '신고 사유를 선택해 주세요.',
    );
    expect(reportReview).not.toHaveBeenCalled();
  });

  it('sends the chosen reason with a trimmed detail and then shows the report as received', async () => {
    renderSection([otherReview]);
    const dialog = await openReportDialog();

    await userEvent.selectOptions(within(dialog).getByLabelText(/신고 사유/), 'ABUSE');
    await userEvent.type(within(dialog).getByLabelText('상세 내용 (선택)'), '  비방 내용  ');
    await userEvent.click(within(dialog).getByRole('button', { name: '신고 접수' }));

    await waitFor(() =>
      expect(reportReview).toHaveBeenCalledWith('product-1', 'review-2', {
        reason: 'ABUSE',
        detail: '비방 내용',
      }),
    );
    const reportedButton = (await screen.findByText('신고 접수됨')).closest('button');
    expect(reportedButton).toBeDisabled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('omits detail when it is empty', async () => {
    renderSection([otherReview]);
    const dialog = await openReportDialog();

    await userEvent.selectOptions(within(dialog).getByLabelText(/신고 사유/), 'SPAM');
    await userEvent.click(within(dialog).getByRole('button', { name: '신고 접수' }));

    await waitFor(() =>
      expect(reportReview).toHaveBeenCalledWith('product-1', 'review-2', { reason: 'SPAM' }),
    );
  });

  it('shows a login prompt instead of the dialog for a signed-out visitor', async () => {
    sessionMocks.useMemberSession.mockReturnValue({ member: null, status: 'ready' });
    renderSection([otherReview]);

    await userEvent.click(screen.getByRole('button', { name: /리뷰 신고하기/ }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      '리뷰 신고는 로그인 후 이용할 수 있습니다.',
    );
    expect(reportReview).not.toHaveBeenCalled();
  });

  it('closes the dialog and marks the card as reported when the server says it is a duplicate', async () => {
    reportReview.mockRejectedValueOnce(
      new ApiError('HTTP', '서버 원문', { status: 409, serverCode: 'REVIEW_REPORT_DUPLICATED' }),
    );
    renderSection([otherReview]);
    const dialog = await openReportDialog();

    await userEvent.selectOptions(within(dialog).getByLabelText(/신고 사유/), 'SPAM');
    await userEvent.click(within(dialog).getByRole('button', { name: '신고 접수' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('이미 신고한 리뷰입니다.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('신고 접수됨').closest('button')).toBeDisabled();
    expect(screen.getByRole('button', { name: '신고 접수됨' })).toBeDisabled();
  });

  it('uses the author and date in the accessible name until the review is reported', async () => {
    renderSection([otherReview]);

    expect(screen.getByRole('button', { name: '박*수 2026. 10. 01. 리뷰 신고하기' })).toBeEnabled();
  });

  it('shows a fixed session error without opening the dialog when the session failed', async () => {
    sessionMocks.useMemberSession.mockReturnValue({ member: null, status: 'error' });
    renderSection([otherReview]);

    await userEvent.click(screen.getByRole('button', { name: /리뷰 신고하기/ }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      '로그인 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
  });

  it('does not show the login prompt while the session is still loading', async () => {
    sessionMocks.useMemberSession.mockReturnValue({ member: null, status: 'loading' });
    renderSection([otherReview]);

    const button = screen.getByRole('button', { name: /리뷰 신고하기/ });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(screen.queryByText('리뷰 신고는 로그인 후 이용할 수 있습니다.')).not.toBeInTheDocument();
  });

  it('shows the detail length guidance and caps the detail at 500 characters', async () => {
    renderSection([otherReview]);
    const dialog = await openReportDialog();
    const detailInput = within(dialog).getByLabelText('상세 내용 (선택)');

    expect(detailInput).toHaveAttribute('maxLength', '500');
    expect(within(dialog).getByText('0/500자 이내로 입력해 주세요.')).toBeInTheDocument();
  });

  it.each([
    [
      new ApiError('HTTP', '서버 원문', { status: 400, serverCode: 'REVIEW_REPORT_OWN_REVIEW' }),
      '본인 리뷰는 신고할 수 없습니다.',
    ],
    [
      new ApiError('HTTP', '서버 원문', { status: 404, serverCode: 'REVIEW_NOT_FOUND' }),
      '리뷰를 찾을 수 없습니다. 목록을 새로고침해 주세요.',
    ],
    [
      new ApiError('HTTP', '서버 원문', { status: 429 }),
      '요청이 많습니다. 잠시 후 다시 시도해 주세요.',
    ],
    [
      new ApiError('VALIDATION', '서버 원문', { status: 400, serverCode: 'VALIDATION' }),
      '입력 내용을 확인해 주세요.',
    ],
    [
      new ApiError('HTTP', '서버 원문', { status: 500 }),
      '신고 접수에 실패했습니다. 다시 시도해 주세요.',
    ],
  ])('maps failure %# to a fixed message without the server message', async (error, message) => {
    reportReview.mockRejectedValueOnce(error);
    renderSection([otherReview]);
    const dialog = await openReportDialog();

    await userEvent.selectOptions(within(dialog).getByLabelText(/신고 사유/), 'SPAM');
    await userEvent.click(within(dialog).getByRole('button', { name: '신고 접수' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText('서버 원문')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /리뷰 신고하기/ })).toBeEnabled();
  });

  it('reports NOT_IMPLEMENTED when the ShopApi has no reportReview', async () => {
    vi.mocked(getShopApi).mockResolvedValueOnce({
      products: {},
    } as unknown as Awaited<ReturnType<typeof getShopApi>>);
    renderSection([otherReview]);
    const dialog = await openReportDialog();

    await userEvent.selectOptions(within(dialog).getByLabelText(/신고 사유/), 'SPAM');
    await userEvent.click(within(dialog).getByRole('button', { name: '신고 접수' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '리뷰 신고 기능을 준비하고 있습니다.',
    );
  });
});
