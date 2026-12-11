import { ApiError } from '@eum/api/errors';
import type { QuoteSubmitInput } from '@eum/api/shop-api';
import type { Member, Quote } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMemberSession } from '@/features/auth/member-session';
import { getShopApi } from '@/lib/shop-api';
import { QuotePage } from './quote-pages';

vi.mock('@/lib/shop-api', () => ({ getShopApi: vi.fn() }));
vi.mock('@/features/auth/member-session', () => ({ useMemberSession: vi.fn() }));
vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: ReactNode; href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
const routerMock = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(routerMock.search),
}));

const member = { id: 'mem-001', name: '김회원' } as Member;

const createdQuote: Quote = {
  id: 'quote-1',
  productId: null,
  companyName: '이음건설',
  managerName: '김담당',
  phone: '010-1234-5678',
  email: null,
  content: '자재 견적 요청',
  status: 'received',
  createdAt: '2026-12-01T09:00:00+09:00',
};

const memberQuotes: Quote[] = [
  { ...createdQuote, id: 'quote-2', status: 'inProgress', content: '철물 견적' },
  { ...createdQuote, id: 'quote-3', status: 'completed', content: '안전화 견적' },
];

const quotesApi = {
  create: vi.fn<(input: QuoteSubmitInput) => Promise<Quote>>(),
  listMine: vi.fn(),
  cancelMine: vi.fn(),
};

function mockMemberSession(value: Member | null, status: 'ready' | 'loading' | 'error' = 'ready') {
  vi.mocked(useMemberSession).mockReturnValue({
    member: value,
    status,
    refreshMember: async () => value,
    setMember: vi.fn(),
    clearMember: vi.fn(async () => undefined),
  });
}

function renderQuotePage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <QuotePage />
    </QueryClientProvider>,
  );
}

function fillRequiredFields() {
  fireEvent.change(screen.getByLabelText(/회사명/), { target: { value: ' 이음건설 ' } });
  fireEvent.change(screen.getByLabelText(/담당자 이름/), { target: { value: '김담당' } });
  fireEvent.change(screen.getByLabelText(/연락처/), { target: { value: '010-1234-5678' } });
  fireEvent.change(screen.getByLabelText(/문의 내용/), { target: { value: '자재 견적 요청' } });
}

beforeEach(() => {
  vi.clearAllMocks();
  routerMock.search = '';
  quotesApi.create.mockReset();
  quotesApi.listMine.mockReset();
  quotesApi.cancelMine.mockReset();
  quotesApi.listMine.mockResolvedValue({
    items: [],
    page: 1,
    pageSize: 20,
    totalCount: 0,
  });
  vi.mocked(getShopApi).mockResolvedValue({ quotes: quotesApi } as never);
});

describe('견적 문의 페이지', () => {
  it('고객지원 탭에 견적 문의 링크를 두고, 비회원에게 로그인 유도와 폼을 보여 줍니다', () => {
    mockMemberSession(null);
    renderQuotePage();

    expect(screen.getByRole('navigation', { name: '고객지원 메뉴' })).toContainElement(
      screen.getByRole('link', { name: '견적 문의' }),
    );
    expect(screen.getByRole('link', { name: '로그인' })).toHaveAttribute(
      'href',
      '/login?redirect=%2Fsupport%2Fquote',
    );
    expect(screen.getByRole('heading', { name: '견적 문의 작성' })).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: /개인정보 수집·이용에 동의합니다/ }),
    ).toBeInTheDocument();
    expect(quotesApi.listMine).not.toHaveBeenCalled();
  });

  it('필수 항목이 비어 있으면 서버 호출 없이 항목별 오류를 보여 줍니다', async () => {
    mockMemberSession(null);
    renderQuotePage();

    fireEvent.click(screen.getByRole('button', { name: '견적 문의 등록' }));

    expect(await screen.findByText('회사명을 입력해 주세요.')).toBeInTheDocument();
    expect(screen.getByText('담당자 이름을 입력해 주세요.')).toBeInTheDocument();
    expect(screen.getByText('연락처를 입력해 주세요.')).toBeInTheDocument();
    expect(screen.getByText('문의 내용을 입력해 주세요.')).toBeInTheDocument();
    expect(screen.getByText('개인정보 수집·이용에 동의해 주세요.')).toBeInTheDocument();
    expect(quotesApi.create).not.toHaveBeenCalled();
  });

  it('연락처 형식이 틀리면 전송하지 않습니다', async () => {
    mockMemberSession(null);
    renderQuotePage();
    fillRequiredFields();
    fireEvent.change(screen.getByLabelText(/연락처/), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /개인정보 수집·이용에 동의합니다/ }));

    fireEvent.click(screen.getByRole('button', { name: '견적 문의 등록' }));

    expect(
      await screen.findByText('연락처 형식을 확인해 주세요. 예: 010-1234-5678'),
    ).toBeInTheDocument();
    expect(quotesApi.create).not.toHaveBeenCalled();
  });

  it('비회원 접수는 동의 값과 함께 회원 식별자 없이 보내고 접수 완료를 알립니다', async () => {
    mockMemberSession(null);
    quotesApi.create.mockResolvedValue(createdQuote);
    renderQuotePage();
    fillRequiredFields();
    fireEvent.click(screen.getByRole('checkbox', { name: /개인정보 수집·이용에 동의합니다/ }));

    fireEvent.click(screen.getByRole('button', { name: '견적 문의 등록' }));

    expect(await screen.findByText('견적 문의가 접수되었습니다.')).toBeInTheDocument();
    expect(quotesApi.create).toHaveBeenCalledWith({
      companyName: '이음건설',
      managerName: '김담당',
      phone: '010-1234-5678',
      content: '자재 견적 요청',
      privacyAgreed: true,
    });
    expect(screen.getByLabelText(/회사명/)).toHaveValue('');
  });

  it('회원 접수는 memberId를 보내고 동의 항목을 두지 않으며 내역을 표시합니다', async () => {
    mockMemberSession(member);
    quotesApi.listMine.mockResolvedValue({
      items: memberQuotes,
      page: 1,
      pageSize: 20,
      totalCount: 2,
    });
    quotesApi.create.mockResolvedValue(createdQuote);
    renderQuotePage();

    const history = await screen.findByRole('heading', { name: '내 견적 내역' });
    const historySection = history.closest('section');
    expect(historySection).not.toBeNull();
    expect(await within(historySection as HTMLElement).findByText('철물 견적')).toBeInTheDocument();
    expect(screen.getByText('처리 중')).toBeInTheDocument();
    expect(screen.getByText('완료')).toBeInTheDocument();
    expect(
      screen.queryByRole('checkbox', { name: /개인정보 수집·이용에 동의합니다/ }),
    ).not.toBeInTheDocument();

    fillRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: '견적 문의 등록' }));

    await waitFor(() => expect(quotesApi.create).toHaveBeenCalledTimes(1));
    const sent = quotesApi.create.mock.calls[0]?.[0];
    expect(sent).toMatchObject({ memberId: 'mem-001', companyName: '이음건설' });
    expect(sent).not.toHaveProperty('privacyAgreed');
  });

  it('상품 번호가 주소에 있으면 상품 문맥과 함께 productId를 보냅니다', async () => {
    routerMock.search = 'productId=31';
    mockMemberSession(null);
    quotesApi.create.mockResolvedValue({ ...createdQuote, productId: '31' });
    renderQuotePage();

    expect(screen.getByText('특정 상품에 대한 견적 문의로 접수됩니다.')).toBeInTheDocument();
    fillRequiredFields();
    fireEvent.click(screen.getByRole('checkbox', { name: /개인정보 수집·이용에 동의합니다/ }));
    fireEvent.click(screen.getByRole('button', { name: '견적 문의 등록' }));

    await waitFor(() => expect(quotesApi.create).toHaveBeenCalledTimes(1));
    expect(quotesApi.create.mock.calls[0]?.[0]).toMatchObject({ productId: '31' });
  });

  it('접수 실패는 서버 문구 대신 고정 안내를 보여 주고 입력을 유지합니다', async () => {
    mockMemberSession(null);
    quotesApi.create.mockRejectedValue(new ApiError('HTTP', '서버 내부 메시지', { status: 500 }));
    renderQuotePage();
    fillRequiredFields();
    fireEvent.click(screen.getByRole('checkbox', { name: /개인정보 수집·이용에 동의합니다/ }));

    fireEvent.click(screen.getByRole('button', { name: '견적 문의 등록' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '견적 문의 접수에 실패했습니다. 다시 시도해 주세요.',
    );
    expect(screen.queryByText('서버 내부 메시지')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/회사명/)).toHaveValue(' 이음건설 ');
  });

  it('내 견적 내역을 불러오지 못하면 다시 시도 버튼을 보여 줍니다', async () => {
    mockMemberSession(member);
    quotesApi.listMine.mockRejectedValueOnce(new Error('NETWORK'));
    renderQuotePage();

    expect(await screen.findByText('견적 내역을 불러오지 못했습니다.')).toBeInTheDocument();
    const historySection = screen.getByRole('heading', { name: '내 견적 내역' }).closest('section');
    expect(
      within(historySection as HTMLElement).getByRole('button', { name: '다시 시도' }),
    ).toBeInTheDocument();
  });
});

describe('견적 문의 취소', () => {
  it('접수 상태 견적은 취소 API가 준비 중(405)이면 준비 중 안내를 보여 줍니다', async () => {
    mockMemberSession(member);
    quotesApi.listMine.mockResolvedValue({
      items: [{ ...createdQuote, id: 'quote-1', status: 'received', content: '접수 견적' }],
      page: 1,
      pageSize: 20,
      totalCount: 1,
    });
    quotesApi.cancelMine.mockRejectedValue(new ApiError('HTTP', 'no', { status: 405 }));
    renderQuotePage();

    fireEvent.click(await screen.findByRole('button', { name: '견적 문의 취소' }));
    fireEvent.click(screen.getByRole('button', { name: '견적 문의 취소' }));

    expect(await screen.findByText('취소 기능 준비 중입니다.')).toBeInTheDocument();
    expect(quotesApi.cancelMine).toHaveBeenCalledWith('quote-1');
  });

  it('404는 일반 실패 안내를 보여 주고 목록은 그대로 두어 다시 시도할 수 있게 합니다', async () => {
    mockMemberSession(member);
    quotesApi.listMine.mockResolvedValue({
      items: [{ ...createdQuote, id: 'quote-1', status: 'received', content: '접수 견적' }],
      page: 1,
      pageSize: 20,
      totalCount: 1,
    });
    quotesApi.cancelMine.mockRejectedValue(new ApiError('NOT_FOUND', 'no', { status: 404 }));
    renderQuotePage();

    fireEvent.click(await screen.findByRole('button', { name: '견적 문의 취소' }));
    fireEvent.click(screen.getByRole('button', { name: '견적 문의 취소' }));

    expect(
      await screen.findByText('견적 문의를 취소하지 못했습니다. 다시 시도해 주세요.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('취소 기능 준비 중입니다.')).not.toBeInTheDocument();
    expect(screen.getByText('접수 견적')).toBeInTheDocument();
    expect(quotesApi.listMine).toHaveBeenCalledTimes(1);
  });

  it('취소에 성공하면 목록을 다시 받아 해당 견적 행을 제거합니다', async () => {
    mockMemberSession(member);
    const received = {
      ...createdQuote,
      id: 'quote-1',
      status: 'received' as const,
      content: '접수 견적',
    };
    quotesApi.listMine
      .mockResolvedValueOnce({ items: [received], page: 1, pageSize: 20, totalCount: 1 })
      .mockResolvedValue({ items: [], page: 1, pageSize: 20, totalCount: 0 });
    quotesApi.cancelMine.mockResolvedValue(undefined);
    renderQuotePage();

    fireEvent.click(await screen.findByRole('button', { name: '견적 문의 취소' }));
    fireEvent.click(screen.getByRole('button', { name: '견적 문의 취소' }));

    await waitFor(() => expect(screen.queryByText('접수 견적')).not.toBeInTheDocument());
    expect(quotesApi.cancelMine).toHaveBeenCalledWith('quote-1');
  });

  it('처리 중 견적은 취소 버튼을 보여 주지 않습니다', async () => {
    mockMemberSession(member);
    quotesApi.listMine.mockResolvedValue({
      items: [{ ...createdQuote, id: 'quote-2', status: 'inProgress', content: '처리 견적' }],
      page: 1,
      pageSize: 20,
      totalCount: 1,
    });
    renderQuotePage();

    expect(await screen.findByText('처리 견적')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '견적 문의 취소' })).not.toBeInTheDocument();
  });
});
