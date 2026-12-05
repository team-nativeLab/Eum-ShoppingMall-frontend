import type { ShopApi } from '@eum/api/shop-api';
import { queryKeys } from '@eum/api/query-keys';
import { ApiError, InquirySubmitUnconfirmedError } from '@eum/api/errors';
import type { InquirySubmitInput, InquirySubmitResult } from '@eum/api/shop-api';
import type { ApiProductDetail, CompanyInfo, Faq, Inquiry, Member, Notice } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMemberSession } from '@/features/auth/member-session';
import { MemberInquiryDetailPage, MemberInquiriesPage } from '@/features/mypage/member-inquiries';
import { getShopApi } from '@/lib/shop-api';
import { FaqPage, InquiryPage, NoticesPage } from './support-pages';

vi.mock('@/lib/shop-api', () => ({ getShopApi: vi.fn() }));
vi.mock('@/features/auth/member-session', () => ({ useMemberSession: vi.fn() }));
const apiModeMock = vi.hoisted(() => ({ mode: 'mock' as 'mock' | 'real' }));
vi.mock('@/lib/api-config', () => ({
  getWebApiConfig: () => ({
    mode: apiModeMock.mode,
    baseUrl: apiModeMock.mode === 'real' ? 'https://api.example.test' : '',
    mockLatencyMs: 0,
  }),
}));
const routerMock = vi.hoisted(() => ({ push: vi.fn(), search: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerMock.push }),
  useSearchParams: () => new URLSearchParams(routerMock.search),
}));

const companyInfo: CompanyInfo = {
  companyName: '안전맛집',
  representative: '',
  businessRegistrationNumber: '',
  mailOrderSalesNumber: '',
  address: '',
  email: 'support@example.com',
  privacyOfficer: '',
  customerCenterPhone: '0000-0000',
  customerCenterTel: null,
  customerCenterHours: '평일 운영',
};

const faqs: Faq[] = [
  {
    id: 'faq-1',
    category: '배송',
    question: '주문 후 배송까지 얼마나 걸리나요?',
    answer: '평균 2~3일 이내 출고됩니다.',
  },
  {
    id: 'faq-2',
    category: '주문/결제',
    question: '세금계산서 발행이 가능한가요?',
    answer: '주문 정보를 확인합니다.',
  },
];

const inquiries: Inquiry[] = [
  {
    id: 'inq-1',
    memberId: 'mem-001',
    title: '배송 일정 문의드립니다',
    body: '',
    status: 'answered',
    createdAt: '2026-10-02T09:00:00+09:00',
    answer: '확인했습니다.',
  },
  {
    id: 'inq-2',
    memberId: 'mem-001',
    title: '세금계산서 발행 요청',
    body: '',
    status: 'waiting',
    createdAt: '2026-09-25T09:00:00+09:00',
    answer: null,
  },
  {
    id: 'inq-3',
    memberId: 'mem-001',
    title: '단체 구매 문의',
    body: '',
    status: 'answered',
    createdAt: '2026-09-12T09:00:00+09:00',
    answer: '확인했습니다.',
  },
];

function createApi(notices: Notice[], apiFaqs: Faq[] = faqs): ShopApi {
  return {
    company: { getInfo: async () => companyInfo },
    notices: { list: async () => notices },
    faqs: { list: async () => apiFaqs },
    members: { list: vi.fn(async () => [{ id: 'mem-001' }]) },
    orders: { listByMember: vi.fn(async () => []) },
    inquiries: {
      listByMember: vi.fn(async (memberId: string) =>
        inquiries.filter((inquiry) => inquiry.memberId === memberId),
      ),
      submit: vi.fn(async (input: Pick<Inquiry, 'memberId' | 'title' | 'body'>) => ({
        ...inquiries[0],
        id: 'inq-submitted',
        ...input,
        status: 'waiting' as const,
        createdAt: '2026-10-03T00:00:00Z',
        answer: null,
      })),
    },
  } as unknown as ShopApi;
}

function createMember(id: string): Member {
  return {
    id,
    email: `${id}@example.com`,
    name: '목 회원',
    phone: '',
    joinedAt: '2026-10-01T00:00:00+09:00',
    pointBalance: 0,
  };
}

function mockMemberSession(member: Member | null) {
  vi.mocked(useMemberSession).mockReturnValue({
    member,
    status: 'ready',
    refreshMember: async () => member,
    setMember: vi.fn(),
    clearMember: vi.fn(async () => undefined),
  });
}

function renderWithQuery(ui: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    queryClient,
    ...render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>),
  };
}

function getPageNavigations() {
  const navigations = screen.getAllByRole('navigation', { name: '페이지 이동' });
  const desktop = navigations[0];
  const mobile = navigations[1];
  if (!desktop || !mobile) throw new Error('데스크톱/모바일 페이지 이동 UI를 찾지 못했습니다.');
  return { desktop, mobile };
}

beforeEach(() => {
  mockMemberSession(null);
  routerMock.search = '';
  const notices = Array.from({ length: 12 }, (_, index) => ({
    id: `ntc-${index + 1}`,
    title: `공지 ${index + 1}`,
    body: `안내 ${index + 1}`,
    isPinned: index < 2,
    publishedAt: new Date(Date.UTC(2026, 9, 14 - index)).toISOString(),
    viewCount: index * 4,
  }));
  vi.mocked(getShopApi).mockResolvedValue(createApi(notices));
});

describe('company support routes', () => {
  it('공지 목록은 열 행씩 페이지 이동하고 검색 후 첫 페이지로 돌아옵니다', async () => {
    renderWithQuery(<NoticesPage />);
    await screen.findAllByText('공지 1');
    const tableRows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(tableRows[0]).toHaveClass('h-48');
    expect(within(tableRows[0]!).getAllByRole('cell')[0]).toHaveClass('py-12');
    expect(tableRows[2]).not.toHaveClass('h-48');
    expect(within(tableRows[2]!).getAllByRole('cell')[0]).toHaveClass('py-22');

    const desktopPagination = within(getPageNavigations().desktop);
    fireEvent.click(desktopPagination.getByRole('button', { name: '2페이지' }));
    await screen.findAllByText('공지 12');
    expect(screen.queryByText('공지 1')).not.toBeInTheDocument();

    const searchInput = screen.getByRole('searchbox', { name: '공지사항 검색' });
    fireEvent.change(searchInput, { target: { value: '공지 1' } });
    fireEvent.submit(searchInput.closest('form') as HTMLFormElement);
    await waitFor(() => expect(screen.getAllByText('공지 1')).toHaveLength(2));
    expect(screen.queryAllByRole('button', { name: '2페이지' })).toHaveLength(0);
    fireEvent.change(searchInput, { target: { value: '없는 공지' } });
    fireEvent.submit(searchInput.closest('form') as HTMLFormElement);
    expect(await screen.findByText('검색 결과가 없습니다.')).toBeInTheDocument();
  });

  it('공지 데이터가 줄면 현재 페이지를 최대 페이지 안으로 보정합니다', async () => {
    const { queryClient } = renderWithQuery(<NoticesPage />);
    await screen.findAllByText('공지 1');
    const desktopPagination = within(getPageNavigations().desktop);
    fireEvent.click(desktopPagination.getByRole('button', { name: '2페이지' }));
    await screen.findAllByText('공지 12');

    const api = await getShopApi();
    const allNotices = await api.notices.list();
    queryClient.setQueryData(queryKeys.notices.all, allNotices.slice(0, 5), {
      updatedAt: Date.now() + 1_000,
    });
    await screen.findAllByText('공지 1');
    await waitFor(() => expect(screen.queryByRole('button', { name: '2페이지' })).toBeNull());
    expect(screen.queryByText('공지 12')).not.toBeInTheDocument();
  });

  it('공지 데이터 refetch는 동일한 결과일 때 현재 페이지를 유지합니다', async () => {
    const { queryClient } = renderWithQuery(<NoticesPage />);
    await screen.findAllByText('공지 1');
    const desktopPagination = within(getPageNavigations().desktop);
    fireEvent.click(desktopPagination.getByRole('button', { name: '2페이지' }));
    await screen.findAllByText('공지 12');

    const api = await getShopApi();
    const allNotices = await api.notices.list();
    queryClient.setQueryData(queryKeys.notices.all, [...allNotices], {
      updatedAt: Date.now() + 1_000,
    });

    await waitFor(() =>
      expect(
        within(getPageNavigations().desktop).getByRole('button', { name: '2페이지' }),
      ).toHaveAttribute('aria-current', 'page'),
    );
    expect(screen.getAllByText('공지 12')).toHaveLength(2);
  });

  it('공지 페이지네이션은 데스크톱에서 Figma의 1–5 창을 쓰고 모바일은 축약합니다', async () => {
    const notices = Array.from({ length: 100 }, (_, index) => ({
      id: `ntc-${index + 1}`,
      title: `공지 ${index + 1}`,
      body: `안내 ${index + 1}`,
      isPinned: index < 2,
      publishedAt: new Date(Date.UTC(2026, 9, 14 - index)).toISOString(),
      viewCount: index * 4,
    }));
    vi.mocked(getShopApi).mockResolvedValue(createApi(notices));
    renderWithQuery(<NoticesPage />);
    await screen.findAllByText('공지 1');

    const { desktop: desktopNav, mobile: mobileNav } = getPageNavigations();
    expect(desktopNav).toHaveClass('lg:flex');
    expect(mobileNav).toHaveClass('lg:hidden');
    expect(
      within(desktopNav)
        .getAllByRole('button', { name: /^\d+페이지$/ })
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['1페이지', '2페이지', '3페이지', '4페이지', '5페이지', '10페이지']);
    expect(
      within(mobileNav)
        .getAllByRole('button', { name: /^\d+페이지$/ })
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['1페이지', '2페이지', '3페이지', '10페이지']);
    expect(screen.queryByText('안전맛집의 소식과 이용 안내를 확인하세요.')).not.toBeInTheDocument();
    expect(screen.queryByText(/전체\s*100건/)).not.toBeInTheDocument();
  });

  it('공지와 FAQ의 원본 빈 상태와 검색 결과 없음 상태를 구분합니다', async () => {
    vi.mocked(getShopApi).mockResolvedValue(createApi([], []));
    const { unmount } = renderWithQuery(<NoticesPage />);
    expect(await screen.findByText('등록된 공지사항이 없습니다.')).toBeInTheDocument();
    unmount();

    vi.mocked(getShopApi).mockResolvedValue(createApi([], []));
    const faqView = renderWithQuery(<FaqPage />);
    expect(await screen.findByText('등록된 FAQ가 없습니다.')).toBeInTheDocument();
    faqView.unmount();
  });

  it('FAQ는 첫 항목을 열고 분류 칩과 아코디언을 동작시킵니다', async () => {
    renderWithQuery(<FaqPage />);
    const firstQuestion = await screen.findByRole('button', {
      name: /주문 후 배송까지 얼마나 걸리나요/,
    });
    expect(firstQuestion).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('평균 2~3일 이내 출고됩니다.')).toBeInTheDocument();
    fireEvent.click(firstQuestion);
    expect(firstQuestion).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: '주문/결제' }));
    expect(await screen.findByText('세금계산서 발행이 가능한가요?')).toBeInTheDocument();
    expect(screen.queryByText('주문 후 배송까지 얼마나 걸리나요?')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '전체' }));
    const faqSearch = screen.getByRole('searchbox', { name: '자주 묻는 질문 검색' });
    fireEvent.change(faqSearch, { target: { value: '세금계산서' } });
    fireEvent.submit(faqSearch.closest('form') as HTMLFormElement);
    expect(await screen.findByText('세금계산서 발행이 가능한가요?')).toBeInTheDocument();
    expect(screen.queryByText('주문 후 배송까지 얼마나 걸리나요?')).not.toBeInTheDocument();
    fireEvent.change(faqSearch, { target: { value: '없는 질문' } });
    fireEvent.submit(faqSearch.closest('form') as HTMLFormElement);
    expect(await screen.findByText('검색 또는 선택한 분류 결과가 없습니다.')).toBeInTheDocument();
    expect(screen.getAllByText('배송', { exact: true })).toHaveLength(1);
  });

  it('문의 작성 화면은 제목·본문을 제공하고 입력값을 초기화합니다', async () => {
    mockMemberSession(createMember('mem-001'));
    renderWithQuery(<InquiryPage />);
    expect(await screen.findByRole('heading', { name: '문의 작성' })).toBeInTheDocument();
    expect(screen.getByLabelText(/문의 유형/)).toBeRequired();
    expect(screen.getByLabelText(/제목/)).toBeRequired();
    expect(screen.getByRole('textbox', { name: /문의 내용/ })).toBeRequired();
    expect(screen.getByText('0 / 5,000')).toBeInTheDocument();

    const title = screen.getByLabelText(/제목/);
    const body = screen.getByRole('textbox', { name: /문의 내용/ });
    fireEvent.change(title, { target: { value: '작성 중인 제목' } });
    fireEvent.change(body, { target: { value: '작성 중인 내용' } });
    expect(screen.getByText('8 / 5,000')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '초기화' }));
    expect(title).toHaveValue('');
    expect(body).toHaveValue('');
    expect(screen.getByText('작성 내용을 초기화했습니다.')).toBeInTheDocument();
    await screen.findByText('배송 일정 문의드립니다');
    const api = await getShopApi();
    expect(api.orders.listByMember).not.toHaveBeenCalled();
  });

  it('회원 세션으로 문의를 저장하고 상품 문맥은 canonical 상품 정보로 포함합니다', async () => {
    mockMemberSession(createMember('mem-001'));
    routerMock.search =
      '?productId=&optionId=color%3Ablack&quantity=99&productId=product-a&optionId=color%3Awhite&quantity=3&productId=product-a&optionId=color%3Ablack&quantity=2';
    const product = {
      id: 'product-a',
      name: '안전모',
      options: [
        {
          id: 'color',
          label: '색상',
          required: true,
          choices: [
            { id: 'white', label: '백색', priceDelta: 0 },
            { id: 'black', label: '흑색', priceDelta: 0 },
          ],
        },
      ],
      skus: [],
    };
    const submit = vi.fn(async (input: Pick<Inquiry, 'memberId' | 'title' | 'body'>) => ({
      ...inquiries[0],
      id: 'inq-saved',
      ...input,
      status: 'waiting' as const,
      answer: null,
    }));
    vi.mocked(getShopApi).mockResolvedValue({
      ...createApi([]),
      products: { getDetailById: vi.fn(async () => product) },
      inquiries: { listByMember: vi.fn(async () => []), submit },
    } as unknown as ShopApi);
    renderWithQuery(<InquiryPage />);
    expect(await screen.findByText('안전모 · 색상: 백색 · 수량 3')).toBeInTheDocument();
    expect(screen.getByText('안전모 · 색상: 흑색 · 수량 2')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/제목/), { target: { value: '납기 문의' } });
    fireEvent.change(screen.getByLabelText(/문의 유형/), { target: { value: '상품' } });
    fireEvent.change(screen.getByRole('textbox', { name: /문의 내용/ }), {
      target: { value: '입고 일정을 알려주세요.' },
    });
    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));

    expect(await screen.findByRole('heading', { name: '문의 접수 완료' })).toBeInTheDocument();
    expect(submit).toHaveBeenCalledWith({
      memberId: 'mem-001',
      title: '상품 문의: 안전모 · 납기 문의',
      body: '문의 상품\n- 안전모 (색상: 백색) · 수량 3\n- 안전모 (색상: 흑색) · 수량 2\n\n입고 일정을 알려주세요.',
      inquiryType: '상품',
    });
    expect(screen.getByRole('link', { name: '접수 내역 보기' })).toHaveAttribute(
      'href',
      '/mypage/inquiries/inq-saved',
    );
    routerMock.search = '';
  });

  it('상품 정보 조회 실패 상태에서 다시 시도해 상품 문맥을 불러옵니다', async () => {
    mockMemberSession(createMember('mem-001'));
    routerMock.search = '?productId=product-retry';
    const product = {
      id: 'product-retry',
      name: '안전모',
      options: [],
      skus: [],
    };
    const getDetailById = vi
      .fn()
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValueOnce(product);
    vi.mocked(getShopApi).mockResolvedValue({
      ...createApi([]),
      products: { getDetailById },
    } as unknown as ShopApi);
    renderWithQuery(<InquiryPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('상품 정보를 불러오지 못했습니다.');
    fireEvent.click(screen.getByRole('button', { name: '상품 정보 다시 시도' }));
    expect(await screen.findByText('안전모 · 수량 1')).toBeInTheDocument();
    expect(getDetailById).toHaveBeenCalledTimes(2);
    routerMock.search = '';
  });

  it('실제 상품 상세는 응답 SKU 이름으로 문의 문맥을 표시합니다', async () => {
    mockMemberSession(createMember('mem-001'));
    routerMock.search = '?productId=product-real&optionId=sku-white&quantity=2';
    const product: ApiProductDetail = {
      kind: 'api-detail',
      id: 'product-real',
      name: '안전모',
      brand: null,
      categoryId: null,
      price: 10000,
      listPrice: null,
      priceVisible: true,
      stockStatus: 'inStock',
      thumbnailUrl: null,
      summary: null,
      detailDescription: '',
      detailDescriptionFormat: 'plain',
      modelName: null,
      images: [],
      skus: [{ id: 'sku-white', optionName: '백색', price: 10000, soldOut: false }],
      specifications: [],
      certifications: [],
      countryOfOrigin: null,
      shippingEstimate: null,
      rating: null,
      reviewCount: 0,
      isFeatured: false,
      todayDeal: false,
    };
    vi.mocked(getShopApi).mockResolvedValue({
      ...createApi([]),
      products: { getDetailById: vi.fn(async () => product) },
    } as unknown as ShopApi);

    renderWithQuery(<InquiryPage />);

    expect(await screen.findByText('안전모 · 백색 · 수량 2')).toBeInTheDocument();
  });

  it('가격 미표시 단일 SKU도 상품 문의 문맥으로 표시합니다', async () => {
    mockMemberSession(createMember('mem-001'));
    routerMock.search = '?productId=product-hidden-price&quantity=1';
    const product: ApiProductDetail = {
      kind: 'api-detail',
      id: 'product-hidden-price',
      name: '가격 비공개 안전모',
      brand: null,
      categoryId: null,
      price: null,
      listPrice: null,
      priceVisible: false,
      stockStatus: 'inStock',
      thumbnailUrl: null,
      summary: null,
      detailDescription: '',
      detailDescriptionFormat: 'plain',
      modelName: null,
      images: [],
      skus: [{ id: 'sku-hidden-price', optionName: '백색', price: null, soldOut: false }],
      specifications: [],
      certifications: [],
      countryOfOrigin: null,
      shippingEstimate: null,
      rating: null,
      reviewCount: 0,
      isFeatured: false,
      todayDeal: false,
    };
    const getDetailById = vi.fn(async () => product);
    vi.mocked(getShopApi).mockResolvedValue({
      ...createApi([]),
      products: { getDetailById },
    } as unknown as ShopApi);

    renderWithQuery(<InquiryPage />);

    expect(await screen.findByText('가격 비공개 안전모 · 백색 · 수량 1')).toBeInTheDocument();
    expect(getDetailById).toHaveBeenCalledWith('product-hidden-price', expect.anything());
    routerMock.search = '';
  });

  it('문의 저장 실패 시 입력값을 보존하고 성공 완료로 표시하지 않습니다', async () => {
    mockMemberSession(createMember('mem-001'));
    vi.mocked(getShopApi).mockResolvedValue({
      ...createApi([]),
      inquiries: {
        listByMember: vi.fn(async () => []),
        submit: vi.fn(async () => {
          throw new Error('저장 실패');
        }),
      },
    } as unknown as ShopApi);
    renderWithQuery(<InquiryPage />);
    await screen.findByRole('heading', { name: '문의 작성' });
    fireEvent.change(screen.getByLabelText(/문의 유형/), { target: { value: '배송' } });
    fireEvent.change(screen.getByLabelText(/제목/), { target: { value: '실패 제목' } });
    fireEvent.change(screen.getByRole('textbox', { name: /문의 내용/ }), {
      target: { value: '실패 본문' },
    });
    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '문의 접수에 실패했습니다. 다시 시도해 주세요.',
    );
    expect(screen.getByLabelText(/제목/)).toHaveValue('실패 제목');
    expect(screen.getByRole('textbox', { name: /문의 내용/ })).toHaveValue('실패 본문');
    expect(screen.queryByRole('heading', { name: '문의 접수 완료' })).not.toBeInTheDocument();
  });

  it('회원 문의 목록은 현재 세션 회원의 문의만 표시하고 상세 경로를 연결합니다', async () => {
    mockMemberSession(createMember('mem-001'));
    renderWithQuery(<MemberInquiriesPage />);
    const inquiryLinks = await screen.findAllByRole('link', { name: '배송 일정 문의드립니다' });
    expect(inquiryLinks[0]).toHaveAttribute('href', '/mypage/inquiries/inq-1');
    expect(await screen.findAllByText('세금계산서 발행 요청')).toHaveLength(2);
    expect(await screen.findAllByText('단체 구매 문의')).toHaveLength(2);
    const answeredBadges = await screen.findAllByText('답변완료');
    expect(answeredBadges.length).toBeGreaterThan(0);
    answeredBadges.forEach((badge) => expect(badge).toHaveClass('bg-success-tint', 'text-success'));
    const api = await getShopApi();
    expect(api.inquiries.listByMember).toHaveBeenCalledWith(
      'mem-001',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('회원 문의 상세는 문의 본문을 화면 텍스트로 표시합니다', async () => {
    const detailInquiry = { ...inquiries[0], body: '<script>alert(1)</script>문의 내용' };
    vi.mocked(getShopApi).mockResolvedValue({
      ...createApi([]),
      inquiries: { listByMember: vi.fn(async () => [detailInquiry]) },
    } as unknown as ShopApi);
    mockMemberSession(createMember('mem-001'));
    renderWithQuery(<MemberInquiryDetailPage inquiryId="inq-1" />);
    expect(await screen.findByText('<script>alert(1)</script>문의 내용')).toBeInTheDocument();
    expect(screen.getByText('답변완료')).toHaveClass('bg-success-tint', 'text-success');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('회원 문의 상세 조회 실패는 고정 문구와 다시 시도 동작을 표시합니다', async () => {
    const detailInquiry = { ...inquiries[0], body: '다시 불러온 문의 내용' };
    const listByMember = vi
      .fn()
      .mockRejectedValueOnce(new Error('sensitive server failure'))
      .mockResolvedValueOnce([detailInquiry]);
    vi.mocked(getShopApi).mockResolvedValue({
      ...createApi([]),
      inquiries: { listByMember },
    } as unknown as ShopApi);
    mockMemberSession(createMember('mem-001'));
    renderWithQuery(<MemberInquiryDetailPage inquiryId="inq-1" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('문의 내용을 불러오지 못했습니다.');
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    expect(await screen.findByText('다시 불러온 문의 내용')).toBeInTheDocument();
    expect(listByMember).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('sensitive server failure')).not.toBeInTheDocument();
  });

  it('회원 문의 목록은 다른 회원의 fixture를 걸러 냅니다', async () => {
    mockMemberSession(createMember('mem-002'));
    renderWithQuery(<MemberInquiriesPage />);
    expect(await screen.findByText('등록된 문의가 없습니다.')).toBeInTheDocument();
    expect(screen.queryByText('배송 일정 문의드립니다')).not.toBeInTheDocument();
    const api = await getShopApi();
    expect(api.members.list).not.toHaveBeenCalled();
    expect(api.inquiries.listByMember).toHaveBeenCalledWith(
      'mem-002',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('로그아웃 상태에서는 회원 문의를 조회하지 않습니다', async () => {
    renderWithQuery(<InquiryPage />);
    expect(await screen.findByRole('status')).toHaveTextContent(
      '비회원 문의는 준비 중입니다. 회원으로 로그인한 뒤 문의해 주세요.',
    );
    expect(screen.queryByText('배송 일정 문의드립니다')).not.toBeInTheDocument();
    const api = await getShopApi();
    expect(api.members.list).not.toHaveBeenCalled();
    expect(api.inquiries.listByMember).not.toHaveBeenCalled();
  });

  it('문의 화면은 세션 회원의 문의만 최신순으로 표시합니다', async () => {
    const otherMemberInquiry = { ...inquiries[1], id: 'other-inquiry', memberId: 'mem-002' };
    const listByMember = vi.fn(async () => [inquiries[0], otherMemberInquiry, inquiries[1]]);
    vi.mocked(getShopApi).mockResolvedValue({
      ...createApi([]),
      inquiries: { listByMember },
    } as unknown as ShopApi);
    mockMemberSession(createMember('mem-001'));
    renderWithQuery(<InquiryPage />);

    const latestInquiry = await screen.findByRole('link', { name: '배송 일정 문의드립니다' });
    expect(latestInquiry).toHaveAttribute('href', '/mypage/inquiries/inq-1');
    const history = screen.getByRole('region', { name: '내 문의 내역' });
    const inquiryLinks = within(history)
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('/mypage/inquiries/'));
    expect(inquiryLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/mypage/inquiries/inq-1',
      '/mypage/inquiries/inq-2',
    ]);
    expect(within(history).getByText('답변완료')).toBeInTheDocument();
    expect(within(history).queryByText('other-inquiry')).not.toBeInTheDocument();
    expect(listByMember).toHaveBeenCalledWith(
      'mem-001',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('문의 내역 조회 오류에서 다시 시도해 목록을 불러옵니다', async () => {
    const listByMember = vi
      .fn()
      .mockRejectedValueOnce(new Error('sensitive server failure'))
      .mockResolvedValueOnce([inquiries[0]]);
    vi.mocked(getShopApi).mockResolvedValue({
      ...createApi([]),
      inquiries: { listByMember },
    } as unknown as ShopApi);
    mockMemberSession(createMember('mem-001'));
    renderWithQuery(<InquiryPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('문의 내역을 불러오지 못했습니다.');
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByRole('link', { name: '배송 일정 문의드립니다' })).toBeInTheDocument();
    expect(listByMember).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('sensitive server failure')).not.toBeInTheDocument();
  });

  it('문의 내역 조회 결과가 비어 있으면 빈 상태를 표시합니다', async () => {
    vi.mocked(getShopApi).mockResolvedValue({
      ...createApi([]),
      inquiries: { listByMember: vi.fn(async () => []) },
    } as unknown as ShopApi);
    mockMemberSession(createMember('mem-001'));
    renderWithQuery(<InquiryPage />);

    expect(await screen.findByText('등록된 문의가 없습니다.')).toBeInTheDocument();
  });
});

describe('real 모드 문의 접수', () => {
  const acceptedInquiry: InquirySubmitResult = {
    id: 'inq-real',
    title: '배송 문의',
    body: '내용',
    status: 'waiting',
    createdAt: '2026-12-01T09:00:00+09:00',
    answer: null,
  };
  const validMemberValues = { type: '배송', title: '배송 문의', body: '내용' };

  beforeEach(() => {
    apiModeMock.mode = 'real';
    window.sessionStorage.clear();
    routerMock.search = '';
  });

  afterEach(() => {
    apiModeMock.mode = 'mock';
  });

  function renderRealInquiry(
    submit: (input: InquirySubmitInput) => Promise<InquirySubmitResult>,
    member: Member | null = createMember('mem-001'),
  ) {
    mockMemberSession(member);
    vi.mocked(getShopApi).mockResolvedValue({
      ...createApi([]),
      inquiries: { listByMember: vi.fn(async () => []), submit },
    } as unknown as ShopApi);
    return renderWithQuery(<InquiryPage />);
  }

  function fillInquiry(values: { type?: string; title?: string; body?: string }) {
    if (values.type !== undefined) {
      fireEvent.change(screen.getByLabelText(/문의 유형/), { target: { value: values.type } });
    }
    if (values.title !== undefined) {
      fireEvent.change(screen.getByLabelText(/제목/), { target: { value: values.title } });
    }
    if (values.body !== undefined) {
      fireEvent.change(screen.getByRole('textbox', { name: /문의 내용/ }), {
        target: { value: values.body },
      });
    }
  }

  it('비회원 real에서는 문의 폼 대신 준비 중 안내와 로그인 링크를 보여 줍니다', async () => {
    renderRealInquiry(
      vi.fn(async () => acceptedInquiry),
      null,
    );

    const notice = await screen.findByText(/비회원 문의는 준비 중입니다/);
    expect(within(notice).getByRole('link', { name: '로그인' })).toHaveAttribute(
      'href',
      expect.stringContaining('/login?redirect='),
    );
    expect(screen.queryByRole('heading', { name: '문의 작성' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /문의 내용/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/답변 받을 이메일/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/개인정보 수집·이용에 동의합니다/)).not.toBeInTheDocument();
  });

  it('회원 real 접수는 문의 유형과 제목·본문만 보내고 동의 체크박스를 두지 않습니다', async () => {
    const submit = vi.fn(async (_input: InquirySubmitInput) => acceptedInquiry);
    const { queryClient } = renderRealInquiry(submit);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await screen.findByRole('heading', { name: '문의 작성' });
    expect(screen.queryByLabelText(/답변 받을 이메일/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/개인정보 수집·이용에 동의합니다/)).not.toBeInTheDocument();
    fillInquiry({ ...validMemberValues, type: '상품' });

    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));

    expect(await screen.findByRole('link', { name: '접수 내역 보기' })).toHaveAttribute(
      'href',
      '/mypage/inquiries/inq-real',
    );
    expect(submit).toHaveBeenCalledWith({
      memberId: 'mem-001',
      title: '배송 문의',
      body: '내용',
      inquiryType: '상품',
    });
    expect(submit.mock.calls[0]?.[0]).not.toHaveProperty('privacyAgreed');
    expect(submit.mock.calls[0]?.[0]).not.toHaveProperty('contactEmail');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['support', 'inquiries', 'mem-001'] });
  });

  it('문의 유형을 고르지 않으면 제출하지 않고 필드 문구를 보여 줍니다', async () => {
    const submit = vi.fn(async () => acceptedInquiry);
    renderRealInquiry(submit);
    await screen.findByRole('heading', { name: '문의 작성' });
    fillInquiry({ ...validMemberValues, type: '' });

    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('입력 내용을 확인해 주세요.');
    expect(screen.getByText('문의 유형을 선택해 주세요.')).toBeInTheDocument();
    expect(submit).not.toHaveBeenCalled();
  });

  it('문의 내용 5,000자 초과와 제목 200자 초과를 필드 오류로 막습니다', async () => {
    const submit = vi.fn(async () => acceptedInquiry);
    renderRealInquiry(submit);
    await screen.findByRole('heading', { name: '문의 작성' });

    fillInquiry({ ...validMemberValues, body: 'x'.repeat(5001) });
    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));
    expect(
      await screen.findByText('문의 내용은 5,000자 이내로 입력해 주세요.'),
    ).toBeInTheDocument();

    fillInquiry({ body: '내용', title: 'a'.repeat(201) });
    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));
    expect(await screen.findByText('제목은 200자 이하로 입력해 주세요.')).toBeInTheDocument();
    expect(submit).not.toHaveBeenCalled();
  });

  it('제목 200자와 본문 5000자는 경계값에서 통과합니다', async () => {
    const submit = vi.fn(async (_input: InquirySubmitInput) => acceptedInquiry);
    renderRealInquiry(submit);
    await screen.findByRole('heading', { name: '문의 작성' });
    fillInquiry({ type: '배송', title: 'a'.repeat(200), body: 'x'.repeat(5000) });

    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));

    expect(await screen.findByRole('heading', { name: '문의 접수 완료' })).toBeInTheDocument();
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('입력값이 바뀌면 그 필드의 오류 문구를 지웁니다', async () => {
    renderRealInquiry(vi.fn(async () => acceptedInquiry));
    await screen.findByRole('heading', { name: '문의 작성' });
    fillInquiry({ ...validMemberValues, title: 'a'.repeat(201) });
    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));
    expect(await screen.findByText('제목은 200자 이하로 입력해 주세요.')).toBeInTheDocument();

    fillInquiry({ title: '배송 문의' });

    expect(screen.queryByText('제목은 200자 이하로 입력해 주세요.')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/제목/)).not.toHaveAttribute('aria-invalid');
  });

  it('접수 여부를 확인하지 못한 뒤에는 재제출과 초기화를 막고 중립 안내를 보여 줍니다', async () => {
    const submit = vi.fn(async (_input: InquirySubmitInput): Promise<InquirySubmitResult> => {
      throw new InquirySubmitUnconfirmedError();
    });
    renderRealInquiry(submit);
    await screen.findByRole('heading', { name: '문의 작성' });
    fillInquiry(validMemberValues);

    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '접수 여부를 확인하지 못했습니다. 문의 내역을 확인하거나 고객센터에 문의해 주세요.',
    );
    expect(screen.getByRole('button', { name: '문의 등록' })).toBeDisabled();
    // 잠금 중에는 초기화도 막아 입력이 비워지지 않게 합니다.
    expect(screen.getByRole('button', { name: '초기화' })).toBeDisabled();
    expect(screen.getByLabelText(/제목/)).toHaveValue('배송 문의');
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('초기화 버튼은 입력 상태를 비우고 완료 문구를 보여 줍니다', async () => {
    renderRealInquiry(vi.fn(async () => acceptedInquiry));
    await screen.findByRole('heading', { name: '문의 작성' });
    fillInquiry(validMemberValues);

    fireEvent.click(screen.getByRole('button', { name: '초기화' }));

    expect(screen.getByLabelText(/제목/)).toHaveValue('');
    expect(screen.getByRole('textbox', { name: /문의 내용/ })).toHaveValue('');
    expect(screen.getByLabelText(/문의 유형/)).toHaveValue('');
    expect(screen.getByText('작성 내용을 초기화했습니다.')).toBeInTheDocument();
  });

  it('연속 제출은 한 번만 접수 요청을 보냅니다', async () => {
    let resolvePending: (value: InquirySubmitResult) => void = () => undefined;
    const submit = vi.fn(
      (_input: InquirySubmitInput) =>
        new Promise<InquirySubmitResult>((resolve) => {
          resolvePending = resolve;
        }),
    );
    renderRealInquiry(submit);
    await screen.findByRole('heading', { name: '문의 작성' });
    fillInquiry(validMemberValues);
    const form = screen.getByRole('button', { name: '문의 등록' }).closest('form');
    if (!form) throw new Error('문의 폼을 찾지 못했습니다.');

    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    resolvePending(acceptedInquiry);
    expect(await screen.findByRole('heading', { name: '문의 접수 완료' })).toBeInTheDocument();
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('접수 실패 시 입력값을 유지하고 서버 필드 오류를 고정 문구로 연결합니다', async () => {
    const submit = vi.fn(async (_input: InquirySubmitInput): Promise<InquirySubmitResult> => {
      throw new ApiError('VALIDATION', '서버 원문 메시지', {
        status: 400,
        fieldErrors: [{ field: 'title', reason: '서버 원문 사유' }],
      });
    });
    renderRealInquiry(submit);
    await screen.findByRole('heading', { name: '문의 작성' });
    fillInquiry(validMemberValues);

    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));

    expect(await screen.findByText('제목을 확인해 주세요.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('입력 내용을 확인해 주세요.');
    expect(screen.queryByText(/서버 원문/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/제목/)).toHaveValue('배송 문의');
    expect(screen.getByRole('textbox', { name: /문의 내용/ })).toHaveValue('내용');
    expect(screen.queryByRole('heading', { name: '문의 접수 완료' })).not.toBeInTheDocument();
  });

  it('실 모드 실패 문구는 서버 message 원문 대신 고정 문구를 보여 줍니다', async () => {
    const submit = vi.fn(async (_input: InquirySubmitInput): Promise<InquirySubmitResult> => {
      throw new ApiError('HTTP', '서버 원문 메시지 429', { status: 429 });
    });
    renderRealInquiry(submit);
    await screen.findByRole('heading', { name: '문의 작성' });
    fillInquiry(validMemberValues);

    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '요청이 많습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(screen.queryByText(/서버 원문/)).not.toBeInTheDocument();
  });

  it('잠금 후 폼을 Enter로 다시 제출해도 접수 요청이 늘지 않습니다', async () => {
    const submit = vi.fn(async (_input: InquirySubmitInput): Promise<InquirySubmitResult> => {
      throw new InquirySubmitUnconfirmedError();
    });
    renderRealInquiry(submit);
    await screen.findByRole('heading', { name: '문의 작성' });
    fillInquiry(validMemberValues);
    const form = screen.getByRole('button', { name: '문의 등록' }).closest('form');
    if (!form) throw new Error('문의 폼을 찾지 못했습니다.');

    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('접수 여부를 확인하지 못했습니다');
    fireEvent.submit(form);
    fireEvent.submit(form);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('같은 탭에서 잠긴 뒤 다시 열면 폼 대신 잠금 안내만 보여 줍니다', async () => {
    const submit = vi.fn(async (_input: InquirySubmitInput): Promise<InquirySubmitResult> => {
      throw new InquirySubmitUnconfirmedError();
    });
    const first = renderRealInquiry(submit);
    await screen.findByRole('heading', { name: '문의 작성' });
    fillInquiry(validMemberValues);
    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('접수 여부를 확인하지 못했습니다');
    first.unmount();

    renderRealInquiry(vi.fn(async () => acceptedInquiry));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '접수 여부를 확인하지 못했습니다. 문의 내역을 확인하거나 고객센터에 문의해 주세요.',
    );
    expect(screen.queryByRole('button', { name: '문의 등록' })).not.toBeInTheDocument();
  });

  it('저장된 잠금 값에는 제목·본문·이메일이 없고 잠금 사실과 시각만 있습니다', async () => {
    const submit = vi.fn(async (_input: InquirySubmitInput): Promise<InquirySubmitResult> => {
      throw new InquirySubmitUnconfirmedError();
    });
    renderRealInquiry(submit);
    await screen.findByRole('heading', { name: '문의 작성' });
    fillInquiry({ type: '배송', title: 'secret-title-text', body: 'secret-body-text' });
    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('접수 여부를 확인하지 못했습니다');

    const stored = window.sessionStorage.getItem('inquiry-submit-unconfirmed');
    expect(stored).not.toBeNull();
    expect(Object.keys(JSON.parse(String(stored)) as Record<string, unknown>)).toEqual([
      'lockedAt',
    ]);
    expect(String(stored)).not.toContain('secret-title-text');
    expect(String(stored)).not.toContain('secret-body-text');
    expect(String(stored)).not.toContain('@');
  });

  it('storage 접근이 throw해도 화면은 정상으로 렌더되고 잠금 흐름도 동작합니다', async () => {
    const getSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    try {
      const submit = vi.fn(async (_input: InquirySubmitInput): Promise<InquirySubmitResult> => {
        throw new InquirySubmitUnconfirmedError();
      });
      renderRealInquiry(submit);
      expect(await screen.findByRole('heading', { name: '문의 작성' })).toBeInTheDocument();
      fillInquiry(validMemberValues);
      fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('접수 여부를 확인하지 못했습니다');
      expect(screen.getByRole('button', { name: '문의 등록' })).toBeDisabled();
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
    }
  });

  it('invalidates the member inquiry list after a server submission regardless of the legacy mode flag', async () => {
    // The production mode flag no longer selects a browser-local inquiry store.
    apiModeMock.mode = 'mock';
    mockMemberSession(createMember('mem-001'));
    const submit = vi.fn(async (_input: InquirySubmitInput) => acceptedInquiry);
    vi.mocked(getShopApi).mockResolvedValue({
      ...createApi([]),
      inquiries: { listByMember: vi.fn(async () => []), submit },
    } as unknown as ShopApi);
    const { queryClient } = renderWithQuery(<InquiryPage />);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await screen.findByRole('heading', { name: '문의 작성' });
    fireEvent.change(screen.getByLabelText(/문의 유형/), { target: { value: '배송' } });
    fireEvent.change(screen.getByLabelText(/제목/), { target: { value: '배송 문의' } });
    fireEvent.change(screen.getByRole('textbox', { name: /문의 내용/ }), {
      target: { value: '내용' },
    });

    fireEvent.click(screen.getByRole('button', { name: '문의 등록' }));

    expect(await screen.findByRole('heading', { name: '문의 접수 완료' })).toBeInTheDocument();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['support', 'inquiries', 'mem-001'] });
  });
});
