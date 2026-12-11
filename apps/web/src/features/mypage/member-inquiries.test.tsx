import { ApiError } from '@eum/api/errors';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMemberSession } from '@/features/auth/member-session';
import { MemberInquiryDetailPage } from './member-inquiries';

const apiMocks = vi.hoisted(() => ({
  getBuyerById: vi.fn(),
  cancelMine: vi.fn(),
  routerPush: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: apiMocks.routerPush }),
  usePathname: () => '/mypage/inquiries',
}));
vi.mock('@/features/auth/member-session', () => ({ useMemberSession: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({
    inquiries: { getBuyerById: apiMocks.getBuyerById, cancelMine: apiMocks.cancelMine },
  }),
}));

const waitingInquiry = {
  id: 'q-1',
  memberId: 'member-a',
  title: '배송 문의',
  body: '언제 배송되나요?',
  status: 'waiting',
  createdAt: '2026-12-01T00:00:00Z',
  answer: null,
};

function renderDetail() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemberInquiryDetailPage inquiryId="q-1" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiMocks.getBuyerById.mockReset().mockResolvedValue(waitingInquiry);
  apiMocks.cancelMine.mockReset();
  vi.mocked(useMemberSession).mockReturnValue({
    member: { id: 'member-a', name: '회원' },
    status: 'ready',
    refreshMember: async () => null,
    setMember: vi.fn(),
    clearMember: async () => undefined,
  } as never);
});

describe('MemberInquiryDetailPage cancel', () => {
  it('shows the preparing notice only when the cancel endpoint is missing (405)', async () => {
    const user = userEvent.setup();
    apiMocks.cancelMine.mockRejectedValue(new ApiError('HTTP', 'no', { status: 405 }));
    renderDetail();

    await user.click(await screen.findByRole('button', { name: '문의 취소' }));
    await user.click(screen.getByRole('button', { name: '문의 취소' }));

    expect(await screen.findByText('취소 기능 준비 중입니다.')).toBeInTheDocument();
  });

  it('treats 404 as a general failure with the retry message, not as unavailable', async () => {
    const user = userEvent.setup();
    apiMocks.cancelMine.mockRejectedValue(new ApiError('NOT_FOUND', 'no', { status: 404 }));
    renderDetail();

    await user.click(await screen.findByRole('button', { name: '문의 취소' }));
    await user.click(screen.getByRole('button', { name: '문의 취소' }));

    expect(
      await screen.findByText('문의를 취소하지 못했습니다. 다시 시도해 주세요.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('취소 기능 준비 중입니다.')).not.toBeInTheDocument();
    expect(apiMocks.routerPush).not.toHaveBeenCalled();
  });

  it('shows a retry-oriented message for other failures', async () => {
    const user = userEvent.setup();
    apiMocks.cancelMine.mockRejectedValue(new ApiError('HTTP', 'boom', { status: 500 }));
    renderDetail();

    await user.click(await screen.findByRole('button', { name: '문의 취소' }));
    await user.click(screen.getByRole('button', { name: '문의 취소' }));

    expect(
      await screen.findByText('문의를 취소하지 못했습니다. 다시 시도해 주세요.'),
    ).toBeInTheDocument();
  });

  it('invalidates the member inquiry list and navigates back after a successful cancel', async () => {
    const user = userEvent.setup();
    apiMocks.cancelMine.mockResolvedValue(undefined);
    renderDetail();

    await user.click(await screen.findByRole('button', { name: '문의 취소' }));
    await user.click(screen.getByRole('button', { name: '문의 취소' }));

    await vi.waitFor(() => expect(apiMocks.routerPush).toHaveBeenCalledWith('/mypage/inquiries'));
    expect(apiMocks.cancelMine).toHaveBeenCalledWith('q-1');
  });
});
