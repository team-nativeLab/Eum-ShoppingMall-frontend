import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminHomeContentInput, AdminProduct, AdminShopEvent } from '@eum/api/types';
import { AdminHomePage } from './AdminHomePage';
import { AdminEventsPage } from './AdminEventsPage';

const mocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const product = {
  id: 'prd-test',
  name: '안전모',
  brand: '한결안전',
  categoryId: 'cat-safety',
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
  createdAt: '2026-01-01',
  isFeatured: false,
} satisfies AdminProduct;

function renderAdmin(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Link to="/events/event-b">다른 이벤트로 바로 이동</Link>
        <Routes>
          <Route path="/home-content" element={<AdminHomePage />} />
          <Route path="/events" element={<AdminEventsPage />} />
          <Route path="/events/new" element={<AdminEventsPage />} />
          <Route path="/events/:eventId" element={<AdminEventsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('홈 편성 및 이벤트 운영', () => {
  let home: AdminHomeContentInput;
  let events: AdminShopEvent[];
  const getAdminContent = vi.fn(async () => structuredClone(home));
  const saveAdminContent = vi.fn(async (input: AdminHomeContentInput) => {
    home = structuredClone(input);
    return home;
  });
  const saveEvent = vi.fn(async (input: Omit<AdminShopEvent, 'id'> & { id?: string }) => {
    const saved = { ...input, id: input.id ?? 'event-created' };
    events = [saved];
    return saved;
  });
  const deleteEvent = vi.fn(async (eventId: string) => {
    events = events.filter((item) => item.id !== eventId);
  });

  beforeEach(() => {
    vi.unstubAllEnvs();
    home = {
      heroSlides: [
        {
          id: 'hero-1',
          eyebrow: 'HERO',
          title: ['안전'],
          description: '설명',
          tagline: [],
          imageUrl: '/hero.webp',
          destination: '/',
          ctaLabel: '보기',
        },
      ],
      promoBanners: [],
      serviceBenefits: [],
      featuredProductIds: [],
    };
    events = [];
    mocks.getShopApi.mockResolvedValue({
      home: { getAdminContent, saveAdminContent },
      products: { adminList: vi.fn(async () => [product]) },
      events: {
        adminList: vi.fn(async () => structuredClone(events)),
        saveAdmin: saveEvent,
        deleteAdmin: deleteEvent,
      },
    });
    getAdminContent.mockClear();
    saveAdminContent.mockClear();
    saveEvent.mockClear();
    deleteEvent.mockClear();
  });

  it('서버 홈 배너를 저장하고 추천 상품 API 미지원을 안내한다', async () => {
    const user = userEvent.setup();
    renderAdmin('/home-content');
    await user.clear(await screen.findByLabelText('상단 문구'));
    await user.type(screen.getByLabelText('상단 문구'), 'NEW HERO');
    expect(
      screen.getByText(/추천 상품 목록 API가 연결되지 않아 추천 상품은 선택할 수 없습니다/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /안전모/ })).not.toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]!);
    await waitFor(() =>
      expect(saveAdminContent).toHaveBeenCalledWith(
        expect.objectContaining({
          featuredProductIds: [],
          heroSlides: [expect.objectContaining({ eyebrow: 'NEW HERO' })],
        }),
      ),
    );
  });

  it('프로모션 카드마다 순서 변경 버튼을 한 세트만 표시한다', async () => {
    home.promoBanners = [
      {
        id: 'promo-1',
        title: ['첫 카드'],
        description: '',
        imageUrl: '',
        tone: 'dark',
        destination: '/',
      },
    ];
    renderAdmin('/home-content');

    const promoCard = await screen.findByRole('group', { name: '프로모션 1' });
    expect(within(promoCard).getAllByRole('button', { name: '위로' })).toHaveLength(1);
    expect(within(promoCard).getAllByRole('button', { name: '아래로' })).toHaveLength(1);
  });

  it('혜택 노출을 저장하고 다시 불러오며 순서를 유지한다', async () => {
    const user = userEvent.setup();
    home.serviceBenefits = [
      { id: 'benefit-1', title: '무료배송', description: '5만원 이상 주문 시' },
      { id: 'benefit-2', title: '당일 출고', description: '평일 오후 2시 이전 결제' },
    ];
    renderAdmin('/home-content');

    const firstToggle = await screen.findByRole('checkbox', { name: '무료배송 노출' });
    expect(firstToggle).toBeChecked();
    await user.click(firstToggle);
    await user.click(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]!);

    await waitFor(() =>
      expect(saveAdminContent).toHaveBeenCalledWith(
        expect.objectContaining({
          serviceBenefits: [
            expect.objectContaining({ id: 'benefit-1', isVisible: false }),
            expect.objectContaining({ id: 'benefit-2' }),
          ],
        }),
      ),
    );
    await waitFor(() => expect(firstToggle).not.toBeChecked());
    expect(screen.getByRole('checkbox', { name: '당일 출고 노출' })).toBeChecked();
    await waitFor(() => expect(getAdminContent.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('저장 후 서버가 정규화한 실제 홈 응답을 다시 읽어 화면에 반영한다', async () => {
    const user = userEvent.setup();
    const normalized = {
      ...structuredClone(home),
      heroSlides: [{ ...home.heroSlides[0]!, eyebrow: '서버 정규화 문구' }],
    };
    saveAdminContent.mockImplementationOnce(async () => {
      home = structuredClone(normalized);
      return structuredClone(home);
    });
    renderAdmin('/home-content');

    await screen.findByRole('navigation', { name: '홈 편성 섹션 바로가기' });
    await user.click(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]!);

    await waitFor(() => expect(getAdminContent).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByLabelText('상단 문구')).toHaveValue('서버 정규화 문구'));
  });

  it('저장은 성공하고 재조회가 실패해도 편집 화면을 유지하며 재시도 응답을 반영한다', async () => {
    const user = userEvent.setup();
    let resolveRetry!: (content: AdminHomeContentInput) => void;
    const normalized = {
      ...structuredClone(home),
      heroSlides: [{ ...home.heroSlides[0]!, eyebrow: '재시도 서버 정규화 값' }],
    };
    getAdminContent
      .mockResolvedValueOnce(structuredClone(home))
      .mockRejectedValueOnce(new Error('일시적인 재조회 실패'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRetry = resolve;
          }),
      );
    saveAdminContent.mockImplementationOnce(async (input) => {
      home = structuredClone(input);
      return structuredClone(home);
    });
    renderAdmin('/home-content');

    await screen.findByRole('navigation', { name: '홈 편성 섹션 바로가기' });
    await user.click(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]!);

    const retryButton = await screen.findByRole('button', { name: '서버 값 다시 불러오기' });
    expect(screen.getByRole('navigation', { name: '홈 편성 섹션 바로가기' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      '저장은 완료했지만 최신 서버 값을 다시 읽지 못했습니다.',
    );
    expect(saveAdminContent).toHaveBeenCalledTimes(1);

    await user.click(retryButton);

    const eyebrowInput = screen.getByLabelText('상단 문구');
    expect(eyebrowInput).toBeDisabled();
    expect(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]).toBeDisabled();
    resolveRetry(structuredClone(normalized));

    await waitFor(() => expect(eyebrowInput).toHaveValue('재시도 서버 정규화 값'));
    expect(eyebrowInput).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      '저장된 홈 편성을 서버의 최신 값으로 동기화했습니다.',
    );
    expect(screen.queryByRole('button', { name: '서버 값 다시 불러오기' })).not.toBeInTheDocument();
  });

  it('추천 상품 선택 API가 없을 때 서버 상품 ID를 보존하고 저장한다', async () => {
    const user = userEvent.setup();
    vi.stubEnv('VITE_API_MODE', 'real');
    home.featuredProductIds = ['42', '87'];
    renderAdmin('/home-content');

    await screen.findByRole('navigation', { name: '홈 편성 섹션 바로가기' });
    expect(
      screen.getByText(/추천 상품 목록 API가 연결되지 않아 추천 상품은 선택할 수 없습니다/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: '상품 검색' })).not.toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]!);

    await waitFor(() =>
      expect(saveAdminContent).toHaveBeenCalledWith(
        expect.objectContaining({ featuredProductIds: ['42', '87'] }),
      ),
    );
    expect(getAdminContent).toHaveBeenCalledTimes(2);
  });

  it('새 혜택은 기본 노출로 추가한다', async () => {
    const user = userEvent.setup();
    renderAdmin('/home-content');
    await screen.findByRole('navigation', { name: '홈 편성 섹션 바로가기' });

    await user.click(screen.getByRole('button', { name: '혜택 추가' }));

    expect(screen.getByRole('checkbox', { name: '혜택 1 노출' })).toBeChecked();
  });

  it('홈 편성 구간 바로가기를 각 편집 섹션에 연결한다', async () => {
    renderAdmin('/home-content');
    const navigation = await screen.findByRole('navigation', { name: '홈 편성 섹션 바로가기' });
    for (const [sectionId, label] of [
      ['home-hero', '히어로 슬라이드'],
      ['home-promotions', '프로모션 카드'],
      ['home-benefits', '배송·서비스 혜택'],
      ['home-products', '추천 상품'],
    ] as const) {
      expect(within(navigation).getByRole('link', { name: label })).toHaveAttribute(
        'href',
        `#${sectionId}`,
      );
      expect(document.getElementById(sectionId)).toBeInTheDocument();
    }
    expect(
      within(navigation).queryByRole('link', { name: '맞춤 주문 CTA' }),
    ).not.toBeInTheDocument();
  });

  it('기간과 상세 콘텐츠가 있는 이벤트를 등록한다', async () => {
    const user = userEvent.setup();
    renderAdmin('/events/new');
    await user.type(await screen.findByRole('textbox', { name: /이벤트명/ }), '11월 안전 이벤트');
    fireEvent.change(screen.getByLabelText('시작일 *'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('종료일 *'), { target: { value: '2026-11-30' } });
    await user.type(screen.getByLabelText('상세 본문'), '운영 상세 내용');
    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() =>
      expect(saveEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '11월 안전 이벤트',
          body: '운영 상세 내용',
          isVisible: true,
        }),
      ),
    );
  });

  it('real mode에서 이벤트 상태를 서버 응답으로만 표시하고 신규 상태는 기간 기준 안내로 대체한다', async () => {
    vi.stubEnv('VITE_API_MODE', 'real');
    const newEventView = renderAdmin('/events/new');

    await screen.findByRole('textbox', { name: /이벤트명/ });
    expect(screen.queryByLabelText('진행 상태')).not.toBeInTheDocument();
    expect(
      screen.getByText('시작일·종료일을 기준으로 서버에서 자동 계산됩니다.'),
    ).toBeInTheDocument();
    newEventView.unmount();

    events = [
      {
        id: 'event-a',
        title: '서버 상태 이벤트',
        subtitle: '',
        status: 'ongoing',
        startAt: '2026-11-01T00:00:00+09:00',
        endAt: '2026-11-10T23:59:59+09:00',
        eyebrow: '',
        heroTitle: [],
        heroDescription: '',
        body: '',
        sections: [],
        searchKeyword: '',
        isVisible: true,
        sortOrder: 0,
      },
    ];
    renderAdmin('/events/event-a');
    expect(await screen.findByText('진행중')).toBeInTheDocument();
    expect(screen.queryByLabelText('진행 상태')).not.toBeInTheDocument();
  });

  it('이벤트 A 입력 후 이벤트 B로 직접 이동하면 B의 값만 저장한다', async () => {
    const user = userEvent.setup();
    events = [
      {
        id: 'event-a',
        title: '이벤트 A',
        subtitle: '',
        status: 'ongoing',
        startAt: '2026-11-01T00:00:00+09:00',
        endAt: '2026-11-10T23:59:59+09:00',
        eyebrow: '',
        heroTitle: ['A 제목'],
        heroDescription: '',
        body: 'A 본문',
        sections: [],
        searchKeyword: '',
        isVisible: true,
        sortOrder: 0,
      },
      {
        id: 'event-b',
        title: '이벤트 B',
        subtitle: '',
        status: 'upcoming',
        startAt: '2026-12-01T00:00:00+09:00',
        endAt: '2026-12-10T23:59:59+09:00',
        eyebrow: '',
        heroTitle: ['B 제목'],
        heroDescription: '',
        body: 'B 본문',
        sections: [],
        searchKeyword: '',
        isVisible: true,
        sortOrder: 1,
      },
    ];
    renderAdmin('/events/event-a');

    await user.clear(await screen.findByRole('textbox', { name: /이벤트명/ }));
    await user.type(screen.getByRole('textbox', { name: /이벤트명/ }), 'A 임시 입력');
    await user.click(screen.getByRole('link', { name: '다른 이벤트로 바로 이동' }));

    expect(await screen.findByRole('textbox', { name: /이벤트명/ })).toHaveValue('이벤트 B');
    expect(screen.getByLabelText('상세 본문')).toHaveValue('B 본문');
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(saveEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'event-b',
          title: '이벤트 B',
          body: 'B 본문',
        }),
      ),
    );
  });

  it('이벤트 삭제 요청 중에는 재진입과 취소를 막고 한 번만 요청한다', async () => {
    const user = userEvent.setup();
    events = [
      {
        id: 'event-delete',
        title: '삭제 대기 이벤트',
        subtitle: '',
        status: 'upcoming',
        startAt: '2026-12-01T00:00:00+09:00',
        endAt: '2026-12-10T23:59:59+09:00',
        eyebrow: '',
        heroTitle: [],
        heroDescription: '',
        body: '',
        sections: [],
        searchKeyword: '',
        isVisible: true,
        sortOrder: 0,
      },
    ];
    let finishDelete!: () => void;
    deleteEvent.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishDelete = resolve)),
    );
    renderAdmin('/events');

    const eventRow = await screen.findByRole('row', { name: /삭제 대기 이벤트/ });
    await user.click(within(eventRow).getByRole('button', { name: '삭제' }));
    const deleteDialog = screen.getByRole('dialog', { name: '이벤트 삭제' });
    const confirmButton = within(deleteDialog).getByRole('button', { name: '삭제' });
    const cancelButton = within(deleteDialog).getByRole('button', { name: '취소' });

    await user.click(confirmButton);
    expect(confirmButton).toBeDisabled();
    expect(cancelButton).toBeDisabled();
    expect(deleteEvent).toHaveBeenCalledTimes(1);
    fireEvent.click(confirmButton);
    expect(deleteEvent).toHaveBeenCalledTimes(1);

    await act(async () => finishDelete());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
