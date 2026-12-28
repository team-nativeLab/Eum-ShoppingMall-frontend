import { ApiError } from '@eum/api/errors';
import type { ApiProductDetail, Product, ProductOption } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render as renderWithoutProviders,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutProvider } from '@/features/checkout/checkout-context';
import {
  CHECKOUT_SELECTION_STORAGE_KEY,
  parseCheckoutSelection,
} from '@/features/checkout/checkout-selection-storage';
import { ProductDetailView } from './product-detail-view';

const detailMocks = vi.hoisted(() => ({
  productQuery: vi.fn(),
  categoriesQuery: vi.fn(),
  relatedQuery: vi.fn(),
  addToCart: vi.fn(),
  isOrderPending: false,
  getCurrentUser: vi.fn(),
  isDesktop: true,
  toggleWishlist: vi.fn(),
  recordRecent: vi.fn(),
  routerPush: vi.fn(),
  productReviewsSection: vi.fn(),
  questionsQuery: vi.fn(),
  apiMode: 'mock',
  member: null as null | { id: string },
  memberStatus: 'ready',
  getShippingPolicy: vi.fn(),
  getShippingDocument: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: detailMocks.routerPush }) }));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...linkProps
  }: {
    href: string;
    children: ReactNode;
    [propName: string]: unknown;
  }) => (
    <a href={href} {...linkProps}>
      {children}
    </a>
  ),
}));
vi.mock('@/features/cart/cart-context', () => ({
  useCartActions: () => ({
    addToCart: detailMocks.addToCart,
  }),
  useCartStatus: () => ({
    isOrderPending: detailMocks.isOrderPending,
  }),
}));
vi.mock('@/features/auth/member-session', () => ({
  useMemberSession: () => ({ member: detailMocks.member, status: detailMocks.memberStatus }),
}));
vi.mock('@/lib/api-config', () => ({ getWebApiConfig: () => ({ mode: detailMocks.apiMode }) }));
vi.mock('@/lib/member-auth', () => ({
  getMemberAuth: async () => ({ getCurrentUser: detailMocks.getCurrentUser }),
}));
vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({
    shippingPolicy: { get: detailMocks.getShippingPolicy },
    legalDocuments: { getPublished: detailMocks.getShippingDocument },
  }),
}));
vi.mock('@/lib/use-media-query', () => ({
  DESKTOP_QUERY: '(min-width: 64rem)',
  getScrollBehavior: () => 'auto',
  useMediaQuery: () => detailMocks.isDesktop,
  usePrefersReducedMotion: () => true,
}));
vi.mock('./local-collections-context', () => ({
  useLocalCollections: () => ({ recordRecent: detailMocks.recordRecent }),
}));
vi.mock('@/features/wishlist/wishlist-context', () => ({
  useWishlistProduct: () => ({
    isWishlisted: false,
    isReady: true,
    toggle: detailMocks.toggleWishlist,
  }),
}));
vi.mock('./product-carousel', () => ({
  ProductCarouselSection: ({ title, viewAllHref }: { title: string; viewAllHref: string }) => (
    <a href={viewAllHref}>{title} 전체 보기</a>
  ),
}));
vi.mock('./product-reviews-section', () => ({
  ProductReviewsSection: (props: unknown) => {
    detailMocks.productReviewsSection(props);
    return <section id="product-tab-reviews" />;
  },
}));
vi.mock('./use-categories-query', () => ({ useCategoriesQuery: detailMocks.categoriesQuery }));
vi.mock('./use-product-query', () => ({ useProductQuery: detailMocks.productQuery }));
vi.mock('./use-related-products-query', () => ({
  useRelatedProductsQuery: detailMocks.relatedQuery,
}));
vi.mock('./use-product-questions-query', () => ({
  useProductQuestionsQuery: detailMocks.questionsQuery,
}));

const testProduct: Product = {
  id: 'product-test',
  name: '테스트 안전화',
  brand: '테스트 브랜드',
  categoryId: 'category-test',
  price: 10560,
  listPrice: 20900,
  priceVisible: true,
  stockStatus: 'inStock',
  thumbnailUrl: null,
  summary: '강철 선심, 미끄럼 방지 밑창',
  modelName: 'TEST-01',
  images: [{ id: 'image-test', url: '/test-product.jpg', alt: '테스트 안전화 상세 이미지' }],
  options: [],
  specifications: [{ label: '재질', value: '합성가죽' }],
  certifications: ['KCs 안전인증'],
  shipping: {
    method: '택배',
    estimate: '3일 이내 출고',
    fee: 0,
    countryOfOrigin: '대한민국',
    policy: '배송 안내입니다.',
  },
  purchaseNotices: [],
  rating: 4.7,
  reviewCount: 6,
  createdAt: '2026-10-15T00:00:00.000Z',
  isFeatured: false,
};

const apiProductDetail: ApiProductDetail = {
  kind: 'api-detail',
  id: '12',
  name: 'API 안전모',
  brand: '서버 브랜드',
  categoryId: null,
  price: 42000,
  listPrice: 50000,
  priceVisible: true,
  stockStatus: 'inStock',
  thumbnailUrl: '/api-helmet.jpg',
  summary: '서버 요약',
  detailDescription: '서버 상세 설명',
  detailDescriptionFormat: 'plain',
  modelName: 'API-12',
  images: [{ id: 'api-image', url: '/api-detail.jpg', alt: 'API 안전모 이미지' }],
  skus: [{ id: 'sku-1', optionName: 'M', price: 42000, soldOut: false }],
  specifications: [{ label: '재질', value: '강화 플라스틱' }],
  certifications: ['KCs'],
  countryOfOrigin: '대한민국',
  shippingEstimate: '3일 이내 출고',
  rating: 4.5,
  reviewCount: 3,
  isFeatured: false,
  todayDeal: false,
  shippingFeeType: 'DEFAULT',
  shippingFee: null,
  freeShippingThreshold: null,
};

const sizeOption: ProductOption = {
  id: 'size',
  label: '사이즈',
  required: true,
  choices: [
    { id: 'medium', label: 'M', priceDelta: 0 },
    { id: 'large', label: 'L', priceDelta: 1000 },
  ],
};
const colorOption: ProductOption = {
  id: 'color',
  label: '색상',
  required: true,
  choices: [{ id: 'black', label: '검정', priceDelta: 0 }],
};
const optionalOption: ProductOption = {
  id: 'accessory',
  label: '액세서리',
  required: false,
  choices: [{ id: 'cover', label: '커버', priceDelta: 3000 }],
};

const detailObservers: TestIntersectionObserver[] = [];

class TestIntersectionObserver implements IntersectionObserver {
  readonly observedElements: Element[] = [];

  constructor(private readonly callback: IntersectionObserverCallback) {
    detailObservers.push(this);
  }

  notify() {
    this.callback([], this);
  }
  readonly root = null;
  readonly rootMargin = '';
  readonly scrollMargin = '';
  readonly thresholds: number[] = [];

  disconnect() {}
  observe(element: Element) {
    this.observedElements.push(element);
  }
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
  unobserve() {}
}

function getButtonAt(buttons: HTMLElement[], index: number): HTMLElement {
  const button = buttons[index];
  if (!button) throw new Error('구매 버튼을 찾을 수 없습니다.');
  return button;
}

const originalIntersectionObserver = globalThis.IntersectionObserver;

function render(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  function ProviderWrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <CheckoutProvider>{children}</CheckoutProvider>
      </QueryClientProvider>
    );
  }
  return renderWithoutProviders(ui, { wrapper: ProviderWrapper });
}

beforeEach(() => {
  window.sessionStorage.clear();
  detailObservers.length = 0;
  detailMocks.apiMode = 'mock';
  detailMocks.member = null;
  detailMocks.memberStatus = 'ready';
  detailMocks.getShippingPolicy.mockReset();
  detailMocks.getShippingPolicy.mockResolvedValue({
    shippingFee: 3000,
    freeShippingThreshold: 50000,
    updatedAt: null,
  });
  detailMocks.getShippingDocument.mockReset();
  detailMocks.getShippingDocument.mockResolvedValue({
    id: 'shipping',
    title: '배송·교환·반품 공통 정책',
    version: '1',
    effectiveAt: '2026-01-01',
    body: '공통 배송 안내 본문',
    isPublished: true,
  });
  detailMocks.productQuery.mockReturnValue({
    data: testProduct,
    isPending: false,
    isError: false,
  });
  detailMocks.categoriesQuery.mockReturnValue({ data: [], isPending: false });
  detailMocks.relatedQuery.mockReturnValue({ data: [] });
  detailMocks.addToCart.mockReset();
  detailMocks.addToCart.mockResolvedValue({ status: 'added' });
  detailMocks.isOrderPending = false;
  detailMocks.getCurrentUser.mockResolvedValue(null);
  detailMocks.isDesktop = true;
  detailMocks.toggleWishlist.mockReset();
  detailMocks.recordRecent.mockReset();
  detailMocks.routerPush.mockReset();
  detailMocks.productReviewsSection.mockReset();
  detailMocks.questionsQuery.mockReset();
  detailMocks.questionsQuery.mockReturnValue({
    data: { items: [], page: 0, pageSize: 20, totalCount: 0 },
    isPending: false,
    isError: false,
    sessionStatus: 'ready',
    refreshSession: vi.fn(),
  });
  vi.stubGlobal('IntersectionObserver', TestIntersectionObserver);
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  if (originalIntersectionObserver) {
    vi.stubGlobal('IntersectionObserver', originalIntersectionObserver);
  } else {
    vi.unstubAllGlobals();
  }
});

describe('ProductDetailView 본인 상품 문의 삭제 노출', () => {
  const baseQuestion = {
    productId: '12',
    authorName: '회원',
    body: '문의 본문',
    isPrivate: false,
    createdAt: '2026-10-01T00:00:00.000Z',
  };

  function mockQuestionItems(items: unknown[]) {
    detailMocks.productQuery.mockReturnValue({
      data: apiProductDetail,
      isPending: false,
      isError: false,
    });
    detailMocks.questionsQuery.mockReturnValue({
      data: { items, page: 0, pageSize: 20, totalCount: items.length },
      isPending: false,
      isError: false,
      sessionStatus: 'ready',
      refreshSession: vi.fn(),
    });
  }

  function getQuestionItem(title: string) {
    const item = screen.getByText(title).closest('li');
    expect(item).not.toBeNull();
    return item as HTMLElement;
  }

  it('본인이 쓴 답변 전 문의에만 삭제 버튼을 보여 줍니다', () => {
    mockQuestionItems([
      {
        ...baseQuestion,
        id: 'q-mine-waiting',
        title: '내 대기 문의',
        answer: null,
        status: 'waiting',
        isMine: true,
      },
    ]);

    render(<ProductDetailView productId="12" />);

    expect(
      within(getQuestionItem('내 대기 문의')).getByRole('button', { name: '삭제' }),
    ).toBeInTheDocument();
  });

  it('본인 문의라도 답변이 달렸으면 삭제 버튼을 보여 주지 않습니다', () => {
    mockQuestionItems([
      {
        ...baseQuestion,
        id: 'q-mine-answered',
        title: '내 답변 완료 문의',
        answer: '답변입니다.',
        status: 'answered',
        isMine: true,
      },
    ]);

    render(<ProductDetailView productId="12" />);

    expect(getQuestionItem('내 답변 완료 문의')).toHaveTextContent('답변입니다.');
    expect(
      within(getQuestionItem('내 답변 완료 문의')).queryByRole('button', { name: '삭제' }),
    ).not.toBeInTheDocument();
  });

  it('다른 회원의 답변 전 문의에는 삭제 버튼을 보여 주지 않습니다', () => {
    mockQuestionItems([
      {
        ...baseQuestion,
        id: 'q-other-waiting',
        title: '다른 회원 대기 문의',
        answer: null,
        status: 'waiting',
        isMine: false,
      },
    ]);

    render(<ProductDetailView productId="12" />);

    expect(
      within(getQuestionItem('다른 회원 대기 문의')).queryByRole('button', { name: '삭제' }),
    ).not.toBeInTheDocument();
  });
});

describe('ProductDetailView content layout', () => {
  it('disables cart additions while checkout is pending', () => {
    detailMocks.isOrderPending = true;
    render(<ProductDetailView productId="product-test" />);

    expect(screen.getAllByRole('button', { name: '장바구니 담기' })).toHaveLength(2);
    for (const addButton of screen.getAllByRole('button', { name: '장바구니 담기' })) {
      expect(addButton).toBeDisabled();
    }
  });

  it('removes the duplicate purchase aside and lets the detail tabs use the full content column', () => {
    render(<ProductDetailView productId="product-test" />);

    const detailTabs = screen.getByRole('navigation', { name: '상품 상세 탭' });
    const detailLayout = detailTabs.parentElement;
    if (!detailLayout) throw new Error('상품 상세 영역을 찾을 수 없습니다.');

    expect(screen.queryByRole('complementary', { name: '구매 요약' })).not.toBeInTheDocument();
    expect(detailLayout).toHaveClass('mt-40', 'min-w-0', 'lg:mt-96');
    expect(detailLayout).not.toHaveClass('grid', 'lg:grid-cols-[minmax(0,856fr)_minmax(0,416fr)]');
    expect(screen.getByRole('heading', { level: 2, name: '제품 사양' })).toBeInTheDocument();
    expect(screen.getByText('재질').parentElement).toHaveClass(
      'lg:grid-cols-[196px_minmax(0,1fr)]',
    );

    const image = screen
      .getAllByRole('img', { name: '테스트 안전화 상세 이미지' })
      .find((candidate) => candidate.parentElement?.classList.contains('max-w-[856px]'));
    if (!image) throw new Error('상세 설명 이미지를 찾을 수 없습니다.');
    expect(image.parentElement).toHaveClass(
      'mx-auto',
      'w-full',
      'max-w-[856px]',
      'aspect-[856/1200]',
    );
  });

  it('keeps the purchase controls for visible-price products without adding an inquiry CTA', () => {
    render(<ProductDetailView productId="product-test" />);

    expect(screen.getAllByRole('button', { name: '장바구니 담기' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: '바로 구매' })).toHaveLength(2);
    expect(screen.getByText('총 금액 (1개)')).toBeInTheDocument();
    expect(screen.getByText('49%')).toHaveClass('text-danger');
    expect(screen.getByText('₩20,900').closest('p')).toHaveClass('line-through');

    expect(screen.queryByRole('link', { name: '상품 문의 →' })).not.toBeInTheDocument();
  });

  it('passes each selected option and quantity to the customer service inquiry link', async () => {
    const user = userEvent.setup();
    detailMocks.productQuery.mockReturnValue({
      data: { ...testProduct, priceVisible: false, options: [sizeOption] },
      isPending: false,
      isError: false,
    });
    render(<ProductDetailView productId="product-test" />);

    const sizeSelect = screen.getByLabelText('사이즈');
    await user.selectOptions(sizeSelect, 'medium');
    await user.selectOptions(sizeSelect, 'large');

    const mediumQuantity = screen.getByRole('group', { name: '사이즈: M 수량' });
    const largeQuantity = screen.getByRole('group', { name: '사이즈: L 수량' });
    await user.click(within(mediumQuantity).getByRole('button', { name: '수량 늘리기' }));
    await user.click(within(mediumQuantity).getByRole('button', { name: '수량 늘리기' }));
    await user.click(within(largeQuantity).getByRole('button', { name: '수량 늘리기' }));

    const inquiryLink = screen.getByRole('link', { name: '상품 문의 →' });
    const query = new URLSearchParams(inquiryLink.getAttribute('href')?.split('?')[1] ?? '');
    expect(query.getAll('productId')).toEqual(['product-test', 'product-test']);
    expect(query.getAll('optionId')).toEqual(['size:medium', 'size:large']);
    expect(query.getAll('quantity')).toEqual(['3', '2']);
  });

  it('shows the selected SKU image in the product gallery', async () => {
    const user = userEvent.setup();
    detailMocks.productQuery.mockReturnValue({
      data: {
        ...testProduct,
        options: [sizeOption],
        skus: [
          {
            id: 'sku-large',
            optionLabels: ['사이즈: L'],
            priceDelta: 1000,
            isAvailable: true,
            imageUrl: '/sku-large.jpg',
          },
        ],
      },
      isPending: false,
      isError: false,
    });
    render(<ProductDetailView productId="product-test" />);

    await user.selectOptions(screen.getByLabelText('사이즈'), 'large');

    const selectedSkuImages = screen.getAllByRole('img', {
      name: '테스트 안전화 선택 옵션 이미지',
    });
    const [mobileMainImage, desktopMainImage] = selectedSkuImages;

    if (!mobileMainImage || !desktopMainImage) {
      throw new Error('선택 SKU 이미지의 모바일·데스크톱 갤러리가 모두 렌더되어야 합니다.');
    }

    for (const mainImage of [mobileMainImage, desktopMainImage]) {
      expect(mainImage).toHaveAttribute('loading', 'eager');
      expect(mainImage).toHaveAttribute('fetchpriority', 'high');
      expect(mainImage).toHaveAttribute('sizes', '(min-width: 1024px) 636px, 100vw');

      const imageUrl = new URL(mainImage.getAttribute('src') ?? '', 'http://localhost');
      expect(imageUrl.pathname).toBe('/_next/image');
      expect(imageUrl.searchParams.get('url')).toBe('/sku-large.jpg');
    }
  });

  it('does not show a false zero discount in the purchase summary', () => {
    detailMocks.productQuery.mockReturnValue({
      data: { ...testProduct, price: 9999, listPrice: 10000 },
      isPending: false,
      isError: false,
    });
    render(<ProductDetailView productId="product-test" />);

    expect(screen.getAllByText('<1%')).toHaveLength(1);
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });
});

describe('ProductDetailView 상세 탭 이동', () => {
  it.each([
    ['일반 상품', testProduct],
    ['API 상품', apiProductDetail],
  ])(
    '%s에서 클릭 중간의 스크롤 관찰은 선택과 키보드 포커스를 바꾸지 않는다',
    async (_label, product) => {
      const user = userEvent.setup();
      detailMocks.productQuery.mockReturnValue({ data: product, isPending: false, isError: false });
      render(<ProductDetailView productId={product.id} />);
      const tabs = within(screen.getByRole('navigation', { name: '상품 상세 탭' }));
      const reviews = tabs.getByRole('link', { name: /리뷰/ });
      const shipping = tabs.getByRole('link', { name: /배송/ });
      const observer = detailObservers.find((candidate) =>
        candidate.observedElements.some((element) => element.id === 'product-tab-shipping'),
      );
      if (!observer) throw new Error('상품 상세 탭 관찰자를 찾을 수 없습니다.');
      const sections = ['description', 'shipping', 'reviews', 'questions'].map((id) => {
        const section = document.getElementById(`product-tab-${id}`);
        if (!section) throw new Error(`섹션을 찾을 수 없습니다: ${id}`);
        return section;
      });
      for (const [index, section] of sections.entries()) {
        vi.spyOn(section, 'getBoundingClientRect').mockReturnValue({
          top: index < 2 ? 0 : 500,
        } as DOMRect);
      }

      await user.click(reviews);
      act(() => observer.notify());
      expect(reviews).toHaveAttribute('aria-current', 'location');
      expect(reviews).toHaveFocus();

      fireEvent.pointerDown(document.body);
      fireEvent.touchStart(document.body);
      const input = document.createElement('input');
      document.body.appendChild(input);
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      input.remove();
      act(() => observer.notify());
      expect(reviews).toHaveAttribute('aria-current', 'location');

      const questions = tabs.getByRole('link', { name: /상품 문의/ });
      await user.click(questions);
      act(() => observer.notify());
      expect(questions).toHaveAttribute('aria-current', 'location');
      expect(questions).toHaveFocus();

      fireEvent.wheel(window, { deltaY: 20, ctrlKey: true });
      act(() => observer.notify());
      expect(questions).toHaveAttribute('aria-current', 'location');
      fireEvent.touchMove(document.body);
      act(() => observer.notify());
      expect(shipping).toHaveAttribute('aria-current', 'location');
      await user.click(questions);
      fireEvent.keyDown(document.body, { key: 'PageDown' });
      act(() => observer.notify());
      expect(shipping).toHaveAttribute('aria-current', 'location');
      await user.click(questions);
      fireEvent.wheel(window, { deltaY: 20 });
      act(() => observer.notify());
      expect(shipping).toHaveAttribute('aria-current', 'location');
      expect(questions).toHaveFocus();
    },
  );
});

describe('ProductDetailView 상세 탭 경계 조건', () => {
  it('스크롤이 끝난 후 레이아웃이 변하면 활성 섹션을 다시 계산한다', () => {
    vi.useFakeTimers();
    try {
      render(<ProductDetailView productId="product-test" />);
      const tabs = within(screen.getByRole('navigation', { name: '상품 상세 탭' }));
      const reviews = tabs.getByRole('link', { name: /리뷰/ });
      const shipping = tabs.getByRole('link', { name: /배송/ });
      const observer = detailObservers.find((candidate) =>
        candidate.observedElements.some((element) => element.id === 'product-tab-reviews'),
      );
      if (!observer) throw new Error('상품 상세 탭 관찰자를 찾을 수 없습니다.');
      const reviewSection = document.getElementById('product-tab-reviews');
      const questionSection = document.getElementById('product-tab-questions');
      if (!reviewSection || !questionSection) throw new Error('상품 상세 섹션을 찾을 수 없습니다.');
      const reviewPosition = vi
        .spyOn(reviewSection, 'getBoundingClientRect')
        .mockReturnValue({ top: 136 } as DOMRect);
      vi.spyOn(questionSection, 'getBoundingClientRect').mockReturnValue({ top: 500 } as DOMRect);
      fireEvent.click(reviews);
      act(() => vi.advanceTimersByTime(250));
      expect(reviews).toHaveAttribute('aria-current', 'location');
      reviewPosition.mockReturnValue({ top: 500 } as DOMRect);
      act(() => observer.notify());
      expect(shipping).toHaveAttribute('aria-current', 'location');
    } finally {
      vi.useRealTimers();
    }
  });

  it('문서 끝에서 목표 섹션이 기준선에 도달하지 못해도 선택을 유지하고 사용자 스크롤에 복귀한다', () => {
    vi.useFakeTimers();
    const root = document.documentElement;
    const scrollHeight = vi.spyOn(root, 'scrollHeight', 'get').mockReturnValue(1000);
    const clientHeight = vi.spyOn(root, 'clientHeight', 'get').mockReturnValue(800);
    const scrollTop = vi.spyOn(root, 'scrollTop', 'get').mockReturnValue(200);
    try {
      render(<ProductDetailView productId="product-test" />);
      const tabs = within(screen.getByRole('navigation', { name: '상품 상세 탭' }));
      const questions = tabs.getByRole('link', { name: /상품 문의/ });
      const shipping = tabs.getByRole('link', { name: /배송/ });
      const observer = detailObservers.find((candidate) =>
        candidate.observedElements.some((element) => element.id === 'product-tab-questions'),
      );
      if (!observer) throw new Error('상품 상세 탭 관찰자를 찾을 수 없습니다.');
      const questionSection = document.getElementById('product-tab-questions');
      const reviewSection = document.getElementById('product-tab-reviews');
      if (!questionSection || !reviewSection) throw new Error('상품 상세 섹션을 찾을 수 없습니다.');
      vi.spyOn(questionSection, 'getBoundingClientRect').mockReturnValue({ top: 300 } as DOMRect);
      vi.spyOn(reviewSection, 'getBoundingClientRect').mockReturnValue({ top: 500 } as DOMRect);
      fireEvent.click(questions);
      act(() => vi.advanceTimersByTime(250));
      act(() => observer.notify());
      expect(questions).toHaveAttribute('aria-current', 'location');
      fireEvent.wheel(window, { deltaY: -20 });
      act(() => observer.notify());
      expect(shipping).toHaveAttribute('aria-current', 'location');
    } finally {
      scrollHeight.mockRestore();
      clientHeight.mockRestore();
      scrollTop.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe('ProductDetailView required option validation', () => {
  const renderWithOptions = (options: ProductOption[]) => {
    detailMocks.member = { id: 'member-product-detail-test' };
    detailMocks.productQuery.mockReturnValue({
      data: { ...testProduct, options },
      isPending: false,
      isError: false,
    });
    return render(<ProductDetailView productId="product-test" />);
  };

  it.each<[string, number, string, boolean]>([
    ['desktop add to cart', 0, '장바구니 담기', true],
    ['mobile add to cart', 1, '장바구니 담기', false],
    ['mobile buy now', 1, '바로 구매', false],
  ])(
    '%s attaches the missing required option error to the first option',
    async (_, buttonIndex, label, isDesktop) => {
      const user = userEvent.setup();
      detailMocks.isDesktop = isDesktop;
      renderWithOptions([sizeOption, colorOption]);
      const actionButtons = screen.getAllByRole('button', { name: label });
      await user.click(getButtonAt(actionButtons, buttonIndex));

      const sizeSelect = screen.getByLabelText('사이즈');
      expect(sizeSelect).toHaveAttribute('aria-invalid', 'true');
      expect(sizeSelect).toHaveAccessibleDescription('필수 옵션을 선택해 주세요.');
      expect(screen.getAllByText('필수 옵션을 선택해 주세요.')).toHaveLength(1);
      expect(document.activeElement).toBe(sizeSelect);
      expect(sizeSelect.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' });
      for (const status of screen.getAllByRole('status')) {
        expect(status).not.toHaveTextContent('필수 옵션을 선택해 주세요.');
      }
    },
  );

  it('moves the error and focus to the next missing required option, then clears it when all are selected', async () => {
    const user = userEvent.setup();
    renderWithOptions([sizeOption, colorOption]);

    await user.click(getButtonAt(screen.getAllByRole('button', { name: '장바구니 담기' }), 0));
    await user.selectOptions(screen.getByLabelText('사이즈'), 'medium');

    const colorSelect = screen.getByLabelText('색상');
    expect(colorSelect).toHaveAttribute('aria-invalid', 'true');
    expect(document.activeElement).toBe(colorSelect);
    expect(screen.getAllByText('필수 옵션을 선택해 주세요.')).toHaveLength(1);

    await user.selectOptions(colorSelect, 'black');

    expect(screen.queryByText('필수 옵션을 선택해 주세요.')).not.toBeInTheDocument();
    expect(screen.getByText('총 금액 (1개)')).toBeInTheDocument();
    await user.click(getButtonAt(screen.getAllByRole('button', { name: '장바구니 담기' }), 0));
    expect(detailMocks.addToCart).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('장바구니에 담았습니다.').length).toBeGreaterThan(0);
  });

  it('reports partial cart success and retries only option rows that did not succeed', async () => {
    const user = userEvent.setup();
    detailMocks.addToCart
      .mockResolvedValueOnce({ status: 'added' })
      .mockResolvedValueOnce({ status: 'rejected' });
    renderWithOptions([sizeOption, colorOption]);

    await user.selectOptions(screen.getByLabelText('사이즈'), 'medium');
    await user.selectOptions(screen.getByLabelText('색상'), 'black');
    await user.selectOptions(screen.getByLabelText('사이즈'), 'large');
    await user.selectOptions(screen.getByLabelText('색상'), 'black');
    expect(screen.getByText('총 금액 (2개)')).toBeInTheDocument();

    await user.click(getButtonAt(screen.getAllByRole('button', { name: '장바구니 담기' }), 0));
    expect(
      (
        await screen.findAllByText(
          '일부 상품을 장바구니에 담았습니다. 남은 상품을 다시 시도해 주세요.',
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(detailMocks.addToCart).toHaveBeenCalledTimes(2);
    expect(detailMocks.addToCart).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ id: testProduct.id }),
      expect.any(Number),
      'size:medium|color:black',
      '사이즈: M / 색상: 검정',
    );

    await user.click(getButtonAt(screen.getAllByRole('button', { name: '장바구니 담기' }), 0));
    await waitFor(() => expect(detailMocks.addToCart).toHaveBeenCalledTimes(3));
    expect(detailMocks.addToCart).toHaveBeenNthCalledWith(
      3,
      expect.any(Object),
      expect.any(Number),
      'size:large|color:black',
      '사이즈: L / 색상: 검정',
    );
  });

  it('does not show a required option error for a product with only optional options', async () => {
    const user = userEvent.setup();
    renderWithOptions([optionalOption]);

    await user.click(getButtonAt(screen.getAllByRole('button', { name: '장바구니 담기' }), 0));

    expect(screen.queryByText('필수 옵션을 선택해 주세요.')).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole('status')
        .some((status) => status.textContent === '옵션을 고른 뒤 추가 버튼을 눌러 주세요.'),
    ).toBe(true);
    expect(screen.getByLabelText('액세서리')).not.toHaveAttribute('aria-invalid');
  });

  it('routes anonymous real cart additions to login without submitting a cart request', async () => {
    const user = userEvent.setup();
    detailMocks.apiMode = 'real';
    detailMocks.member = null;
    render(<ProductDetailView productId="product-test" />);

    await user.click(getButtonAt(screen.getAllByRole('button', { name: '장바구니 담기' }), 0));

    expect(detailMocks.routerPush).toHaveBeenCalledWith(
      '/login?redirect=%2Fproducts%2Fproduct-test',
    );
    expect(detailMocks.addToCart).not.toHaveBeenCalled();
  });

  it('removes an item with an unknown add result from retryable purchase rows', async () => {
    const user = userEvent.setup();
    detailMocks.member = { id: 'member-product-detail-test' };
    detailMocks.addToCart.mockResolvedValue({ status: 'unknown' });
    render(<ProductDetailView productId="product-test" />);

    await user.click(getButtonAt(screen.getAllByRole('button', { name: '장바구니 담기' }), 0));

    expect(
      (
        await screen.findAllByText(
          '장바구니 반영 여부를 확인할 수 없습니다. 장바구니에서 확인해 주세요.',
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(detailMocks.addToCart).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('총 금액 (1개)')).not.toBeInTheDocument();
  });

  it('starts direct checkout without adding the product to the cart', async () => {
    const user = userEvent.setup();
    window.sessionStorage.clear();
    render(<ProductDetailView productId="product-test" />);

    await user.click(getButtonAt(screen.getAllByRole('button', { name: '바로 구매' }), 0));

    await waitFor(() => {
      expect(detailMocks.routerPush).toHaveBeenCalledWith('/login?redirect=%2Fcheckout%2Fshipping');
    });
    expect(detailMocks.addToCart).not.toHaveBeenCalled();
    expect(
      JSON.parse(window.sessionStorage.getItem(CHECKOUT_SELECTION_STORAGE_KEY) ?? 'null'),
    ).toMatchObject({
      selectionSource: 'direct',
      directLines: [{ productId: 'product-test', optionId: null, quantity: 1 }],
      checkoutStarted: true,
    });
  });
});

describe('ProductDetailView category links', () => {
  it('encodes a slash in the category slug for the breadcrumb and related products view-all', () => {
    detailMocks.categoriesQuery.mockReturnValue({
      data: [
        {
          id: 'category-test',
          slug: 'safety/gear',
          name: '안전 장비',
          parentId: null,
          description: null,
          iconKey: null,
        },
      ],
      isPending: false,
    });
    render(<ProductDetailView productId="product-test" />);

    const breadcrumbCategoryLinks = screen.getAllByRole('link', { name: '안전 장비' });
    expect(breadcrumbCategoryLinks.length).toBeGreaterThan(0);
    for (const breadcrumbCategoryLink of breadcrumbCategoryLinks) {
      expect(breadcrumbCategoryLink).toHaveAttribute('href', '/category/safety%2Fgear');
    }
    expect(screen.getByRole('link', { name: '함께 구매하면 좋은 제품 전체 보기' })).toHaveAttribute(
      'href',
      '/category/safety%2Fgear',
    );
  });
});

describe('ProductDetailView API detail', () => {
  it('hides cached inquiry content while session restoration fails and offers recovery', async () => {
    const refreshSession = vi.fn();
    detailMocks.productQuery.mockReturnValue({
      data: apiProductDetail,
      isPending: false,
      isError: false,
    });
    detailMocks.questionsQuery.mockReturnValue({
      data: {
        items: [
          {
            id: 'private-question',
            authorName: '회원',
            title: '이전 비밀 문의',
            body: '이전 회원 문의 본문',
            answer: '이전 회원 답변',
            isPrivate: true,
            status: 'answered',
          },
        ],
        page: 0,
        pageSize: 1,
        totalCount: 1,
      },
      isPending: false,
      isError: false,
      sessionStatus: 'error',
      refreshSession,
    });

    render(<ProductDetailView productId="12" />);

    expect(
      screen.getByText('회원 상태를 확인하지 못해 상품 문의를 표시할 수 없습니다.'),
    ).toHaveAttribute('role', 'alert');
    expect(screen.queryByText('이전 회원 문의 본문')).not.toBeInTheDocument();
    expect(screen.queryByText('이전 회원 답변')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '다시 확인' }));
    expect(refreshSession).toHaveBeenCalledOnce();
  });

  it('hides the prior member inquiry while session refresh is loading', () => {
    detailMocks.productQuery.mockReturnValue({
      data: apiProductDetail,
      isPending: false,
      isError: false,
    });
    detailMocks.questionsQuery.mockReturnValue({
      data: {
        items: [
          {
            id: 'private-question',
            authorName: '회원 A',
            title: '이전 비밀 문의',
            body: '회원 A 문의 본문',
            answer: '회원 A 답변',
            isPrivate: true,
            status: 'answered',
          },
        ],
        page: 0,
        pageSize: 1,
        totalCount: 1,
      },
      isPending: false,
      isError: false,
      sessionStatus: 'loading',
      refreshSession: vi.fn(),
    });

    render(<ProductDetailView productId="12" />);

    expect(screen.getByText('회원 상태를 확인하고 있습니다.')).toHaveAttribute('role', 'status');
    expect(screen.queryByText('회원 A 문의 본문')).not.toBeInTheDocument();
    expect(screen.queryByText('회원 A 답변')).not.toBeInTheDocument();
  });

  it('shows server detail values and keeps unavailable purchase actions separate from product inquiries', async () => {
    const user = userEvent.setup();
    detailMocks.productQuery.mockReturnValue({
      data: apiProductDetail,
      isPending: false,
      isError: false,
    });
    render(<ProductDetailView productId="12" />);
    expect(detailMocks.productReviewsSection).toHaveBeenCalledWith({
      productId: '12',
      reviewCount: apiProductDetail.reviewCount,
      sectionId: 'product-tab-reviews',
      brand: apiProductDetail.brand,
    });

    expect(screen.getByRole('heading', { name: 'API 안전모' })).toBeInTheDocument();
    expect(screen.getByText('서버 요약')).toBeInTheDocument();
    expect(screen.getByText('서버 상세 설명')).toBeInTheDocument();
    expect(screen.getByText('강화 플라스틱')).toBeInTheDocument();
    expect(screen.getByText('배송 예정: 3일 이내 출고')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('공통 배송 안내 본문')).toBeInTheDocument());
    expect(screen.getByText('₩3,000')).toBeInTheDocument();
    expect(screen.getAllByText('₩50,000')).toHaveLength(1);
    expect(screen.queryByText(/구매 안내/)).not.toBeInTheDocument();

    const reviewsTab = within(screen.getByRole('navigation', { name: '상품 상세 탭' })).getByRole(
      'link',
      { name: /리뷰/ },
    );
    await user.click(reviewsTab);
    expect(reviewsTab).toHaveAttribute('aria-current', 'location');

    expect(screen.getByRole('heading', { name: '상품 문의' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '로그인 후 문의하기' })).toHaveAttribute(
      'href',
      '/login?redirect=%2Fproducts%2F12',
    );
    expect(screen.queryByRole('button', { name: '문의 기능 확인' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: '상품 옵션' })).not.toBeInTheDocument();
    expect(screen.getAllByText('₩42,000')).toHaveLength(1);
    expect(detailMocks.addToCart).not.toHaveBeenCalled();
    expect(detailMocks.routerPush).not.toHaveBeenCalled();
  });

  it('selects an exact SKU, uses its final price, and passes its ID to cart and direct checkout', async () => {
    const user = userEvent.setup();
    const member = { id: 'member-1' };
    detailMocks.member = member;
    detailMocks.getCurrentUser.mockResolvedValue(member);
    detailMocks.productQuery.mockReturnValue({
      data: {
        ...apiProductDetail,
        price: 18000,
        listPrice: 25000,
        skus: [
          { id: '12001', optionName: '대형', price: 22000, soldOut: false },
          { id: '12002', optionName: '소형', price: 18000, soldOut: true },
        ],
      },
      isPending: false,
      isError: false,
    });

    render(<ProductDetailView productId="12" />);

    const skuSelect = screen.getByRole('combobox', { name: '상품 옵션' });
    expect(screen.getByRole('option', { name: /소형.*품절/ })).toBeDisabled();
    await user.selectOptions(skuSelect, '12001');
    expect(screen.getByText('₩22,000')).toBeInTheDocument();
    expect(screen.queryByText('₩18,000')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '수량 늘리기' }));
    expect(screen.getByText('상품 금액: ₩44,000')).toBeInTheDocument();
    await user.click(getButtonAt(screen.getAllByRole('button', { name: '장바구니 담기' }), 0));
    await waitFor(() => expect(detailMocks.addToCart).toHaveBeenCalledOnce());
    expect(detailMocks.addToCart).toHaveBeenCalledWith(
      expect.objectContaining({
        price: 22000,
        listPrice: null,
        skus: [expect.objectContaining({ id: '12001' })],
      }),
      2,
    );
    expect(
      screen
        .getAllByRole('status')
        .find((status) => status.textContent?.includes('장바구니에 담았습니다.')),
    ).toBeInTheDocument();

    await user.click(getButtonAt(screen.getAllByRole('button', { name: '바로 구매' }), 0));
    await waitFor(() => expect(detailMocks.routerPush).toHaveBeenCalledWith('/checkout/shipping'));
    expect(
      parseCheckoutSelection(window.sessionStorage.getItem(CHECKOUT_SELECTION_STORAGE_KEY)),
    ).toMatchObject({
      selectionSource: 'direct',
      directLines: [{ productId: '12', optionId: null, skuId: '12001', quantity: 2 }],
    });
  });

  it('does not claim cart success when the server result is unknown', async () => {
    const user = userEvent.setup();
    detailMocks.member = { id: 'member-1' };
    detailMocks.addToCart.mockResolvedValue({ status: 'unknown' });
    detailMocks.productQuery.mockReturnValue({
      data: apiProductDetail,
      isPending: false,
      isError: false,
    });

    render(<ProductDetailView productId="12" />);
    await user.click(getButtonAt(screen.getAllByRole('button', { name: '장바구니 담기' }), 0));

    await waitFor(() =>
      expect(
        screen
          .getAllByRole('status')
          .some((status) =>
            status.textContent?.includes('장바구니 반영 여부를 확인하지 못했습니다.'),
          ),
      ).toBe(true),
    );
    expect(screen.queryByText('장바구니에 담았습니다.')).not.toBeInTheDocument();
  });

  it('announces a confirmed cart rejection as an error', async () => {
    const user = userEvent.setup();
    detailMocks.member = { id: 'member-1' };
    detailMocks.addToCart.mockResolvedValue({ status: 'rejected' });
    detailMocks.productQuery.mockReturnValue({
      data: apiProductDetail,
      isPending: false,
      isError: false,
    });

    render(<ProductDetailView productId="12" />);
    await user.click(getButtonAt(screen.getAllByRole('button', { name: '장바구니 담기' }), 0));

    expect(await screen.findByRole('alert')).toHaveTextContent('장바구니에 추가하지 못했습니다.');
    expect(screen.queryByText('장바구니에 담았습니다.')).not.toBeInTheDocument();
  });

  it('blocks purchase when the API detail has no orderable SKU', () => {
    detailMocks.productQuery.mockReturnValue({
      data: {
        ...apiProductDetail,
        price: 18000,
        skus: [
          { id: '12001', optionName: '대형', price: 22000, soldOut: true },
          { id: '12002', optionName: '소형', price: null, soldOut: true },
        ],
      },
      isPending: false,
      isError: false,
    });

    render(<ProductDetailView productId="12" />);

    expect(
      screen
        .getAllByRole('button', { name: '장바구니 담기' })
        .every((button) => button.hasAttribute('disabled')),
    ).toBe(true);
    expect(
      screen
        .getAllByRole('button', { name: '바로 구매' })
        .every((button) => button.hasAttribute('disabled')),
    ).toBe(true);
    expect(screen.queryByText('₩18,000')).not.toBeInTheDocument();
  });

  it('blocks purchase when the API detail contains no SKU', () => {
    detailMocks.productQuery.mockReturnValue({
      data: { ...apiProductDetail, price: 18000, skus: [] },
      isPending: false,
      isError: false,
    });

    render(<ProductDetailView productId="12" />);

    expect(
      screen
        .getAllByRole('button', { name: '장바구니 담기' })
        .every((button) => button.hasAttribute('disabled')),
    ).toBe(true);
    expect(
      screen
        .getAllByRole('button', { name: '바로 구매' })
        .every((button) => button.hasAttribute('disabled')),
    ).toBe(true);
    expect(screen.queryByText('₩18,000')).not.toBeInTheDocument();
  });

  it('blocks a selected SKU whose final price is null instead of showing the product price', () => {
    detailMocks.productQuery.mockReturnValue({
      data: {
        ...apiProductDetail,
        price: 18000,
        skus: [{ id: '12001', optionName: '기본형', price: null, soldOut: false }],
      },
      isPending: false,
      isError: false,
    });

    render(<ProductDetailView productId="12" />);

    expect(screen.queryByRole('combobox', { name: '상품 옵션' })).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole('button', { name: '장바구니 담기' })
        .every((button) => button.hasAttribute('disabled')),
    ).toBe(true);
    expect(
      screen
        .getAllByRole('button', { name: '바로 구매' })
        .every((button) => button.hasAttribute('disabled')),
    ).toBe(true);
    expect(screen.getByText('구매 불가')).toBeInTheDocument();
    expect(screen.queryByText('₩18,000')).not.toBeInTheDocument();
  });

  it('resets a selected SKU when navigation changes to a different product', async () => {
    const user = userEvent.setup();
    const firstProduct = {
      ...apiProductDetail,
      skus: [
        { id: '12001', optionName: '대형', price: 22000, soldOut: false },
        { id: '12002', optionName: '소형', price: 18000, soldOut: false },
      ],
    };
    detailMocks.productQuery.mockReturnValue({
      data: firstProduct,
      isPending: false,
      isError: false,
    });
    const rendered = render(<ProductDetailView productId="12" />);
    const firstSelector = screen.getByRole('combobox', { name: '상품 옵션' });
    await user.selectOptions(firstSelector, '12001');
    expect(firstSelector).toHaveValue('12001');

    detailMocks.productQuery.mockReturnValue({
      data: { ...firstProduct, id: '13', name: '다른 상품' },
      isPending: false,
      isError: false,
    });
    rendered.rerender(<ProductDetailView productId="13" />);

    expect(screen.getByRole('combobox', { name: '상품 옵션' })).toHaveValue('');
  });

  it('synchronizes selection when the same product SKU list changes and auto-selects a sole SKU', async () => {
    const user = userEvent.setup();
    const multiSkuProduct = {
      ...apiProductDetail,
      skus: [
        { id: '12001', optionName: '대형', price: 22000, soldOut: false },
        { id: '12002', optionName: '소형', price: 18000, soldOut: false },
      ],
    };
    detailMocks.productQuery.mockReturnValue({
      data: multiSkuProduct,
      isPending: false,
      isError: false,
    });
    const rendered = render(<ProductDetailView productId="12" />);
    await user.selectOptions(screen.getByRole('combobox', { name: '상품 옵션' }), '12001');

    detailMocks.productQuery.mockReturnValue({
      data: {
        ...multiSkuProduct,
        skus: [{ id: '12003', optionName: '기본형', price: 30000, soldOut: false }],
      },
      isPending: false,
      isError: false,
    });
    rendered.rerender(<ProductDetailView productId="12" />);

    await waitFor(() => expect(screen.queryByRole('combobox', { name: '상품 옵션' })).toBeNull());
    expect(screen.getByText('₩30,000')).toBeInTheDocument();

    detailMocks.productQuery.mockReturnValue({
      data: {
        ...multiSkuProduct,
        skus: [
          { id: '12004', optionName: '신규 대형', price: 34000, soldOut: false },
          { id: '12005', optionName: '신규 소형', price: 32000, soldOut: false },
        ],
      },
      isPending: false,
      isError: false,
    });
    rendered.rerender(<ProductDetailView productId="12" />);

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: '상품 옵션' })).toHaveValue(''),
    );
    expect(screen.getByRole('option', { name: '옵션을 선택해 주세요.' })).toBeInTheDocument();
  });

  it('hides the common shipping document section only for LEGAL_DOCUMENT_NOT_FOUND', async () => {
    detailMocks.productQuery.mockReturnValue({
      data: apiProductDetail,
      isPending: false,
      isError: false,
    });
    detailMocks.getShippingDocument.mockRejectedValue(
      new ApiError('NOT_FOUND', 'not published', {
        status: 404,
        serverCode: 'LEGAL_DOCUMENT_NOT_FOUND',
      }),
    );

    render(<ProductDetailView productId="12" />);

    await waitFor(() =>
      expect(detailMocks.getShippingDocument).toHaveBeenCalledWith('shipping', expect.anything()),
    );
    expect(screen.queryByText('공통 배송·교환·반품 안내')).not.toBeInTheDocument();
    expect(screen.queryByText('공통 배송 안내 본문')).not.toBeInTheDocument();
  });

  it('shows a short failure status when the common shipping policy query fails', async () => {
    detailMocks.productQuery.mockReturnValue({
      data: apiProductDetail,
      isPending: false,
      isError: false,
    });
    detailMocks.getShippingPolicy.mockRejectedValue(new Error('shipping policy unavailable'));

    render(<ProductDetailView productId="12" />);

    expect(await screen.findByText('배송비 정책을 불러오지 못했습니다.')).toHaveAttribute(
      'role',
      'status',
    );
    expect(screen.getByText('공통 배송 안내 본문')).toBeInTheDocument();
  });

  it('redacts hidden prices and keeps the customer inquiry path without purchase controls', () => {
    detailMocks.productQuery.mockReturnValue({
      data: {
        ...apiProductDetail,
        price: null,
        listPrice: null,
        priceVisible: false,
        skus: [{ ...apiProductDetail.skus[0], price: null }],
      },
      isPending: false,
      isError: false,
    });
    render(<ProductDetailView productId="12" />);

    expect(
      screen.getAllByText('금액이 표시되지 않는 상품입니다. 고객센터에 문의해 주세요.'),
    ).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: '상품 문의 →' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: '장바구니 담기' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '바로 구매' })).not.toBeInTheDocument();
    expect(screen.queryByText(/₩/)).not.toBeInTheDocument();
  });
});
