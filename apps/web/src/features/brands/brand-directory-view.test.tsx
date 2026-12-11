import { ApiError } from '@eum/api/errors';
import { queryKeys } from '@eum/api/query-keys';
import type { ProductListParams } from '@eum/api/shop-api';
import type { BrandSummary, Product } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DESKTOP_QUERY } from '@/lib/use-media-query';
import { BrandDirectoryView } from './brand-directory-view';

const apiMocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  listBrands: vi.fn(),
  listProducts: vi.fn(),
}));

vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));

// 상품 카드는 장바구니·찜 컨텍스트가 필요하므로 이름만 그리는 가짜 카드로 바꿉니다.
vi.mock('@/features/products/product-card', () => ({
  ProductCard: ({ product }: { product: Product }) => <article>{product.name}</article>,
}));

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

const INTRO_TEXT = '현장에서 검증한 안전용품 브랜드를 한곳에 모았습니다.';
const PANEL_ID = 'brand-directory-panel';
const PANEL_TITLE_ID = 'brand-directory-panel-title';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** 화면 상태를 테스트 중에 바꿀 수 있도록 matchMedia 결과를 한 객체에 둡니다. */
const mediaState = { desktop: false, reducedMotion: false };

function buildBrandSummary(
  brandId: string,
  name: string,
  overrides: Partial<BrandSummary> = {},
): BrandSummary {
  return {
    id: brandId,
    name,
    englishName: `${name} EN`,
    logoUrl: null,
    tagline: `${name} 소개입니다.`,
    productCount: 1,
    ...overrides,
  };
}

function buildProducts(brandName: string, count: number): Product[] {
  return Array.from(
    { length: count },
    (_, index) => ({ id: `${brandName}-${index}`, name: `${brandName} 상품 ${index}` }) as Product,
  );
}

const brandOne = buildBrandSummary('brand-one', '한결&안전');
const brandTwo = buildBrandSummary('brand-two', '세이프원');
const brandThree = buildBrandSummary('brand-three', '세이프투');
const brands = [brandOne, brandTwo];
const threeBrands = [brandOne, brandTwo, brandThree];

function renderDirectory() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  const tree = () => (
    <QueryClientProvider client={queryClient}>
      <BrandDirectoryView />
    </QueryClientProvider>
  );
  const renderResult = render(tree());
  return {
    ...renderResult,
    queryClient,
    /** 같은 캐시로 다시 그립니다. 화면 폭·감속 모드를 바꾼 뒤 훅이 새 값을 읽게 합니다. */
    rerenderDirectory: () => renderResult.rerender(tree()),
  };
}

/** 카드 버튼의 접근성 이름은 "이름, 제품 N개"이며, N은 천 단위 구분 기호를 씁니다. */
function brandButton(name: string, productCount = 1) {
  return screen.findByRole('button', {
    name: `${name}, 제품 ${productCount.toLocaleString('ko-KR')}개`,
  });
}

function getPanel(): HTMLElement | null {
  return document.getElementById(PANEL_ID);
}

function buildRect(top: number, bottom = top): DOMRect {
  return {
    x: 0,
    y: top,
    top,
    left: 0,
    right: 0,
    bottom,
    width: 0,
    height: 0,
    toJSON: () => ({}),
  } as DOMRect;
}

describe('BrandDirectoryView', () => {
  let scrollIntoViewMock: ReturnType<typeof vi.fn>;
  let originalScrollIntoView: Element['scrollIntoView'];
  let getRectSpy: ReturnType<typeof vi.spyOn>;
  /** 펼친 상품 영역이 화면에서 차지하는 위쪽 위치(px)입니다. 테스트마다 바꿉니다. */
  let panelTop: number;
  /** 모바일 상단 행(56px)만 보이는 sticky 헤더의 하단 위치입니다. 검색을 열면 테스트에서 키웁니다. */
  let headerBottom: number;
  let headerElement: HTMLElement;

  beforeEach(() => {
    apiMocks.getShopApi.mockReset();
    apiMocks.getShopApi.mockResolvedValue({
      brands: { list: apiMocks.listBrands },
      products: { listCatalog: apiMocks.listProducts },
    });
    apiMocks.listBrands.mockReset().mockResolvedValue(brands);
    apiMocks.listProducts.mockReset().mockResolvedValue({
      items: [],
      page: 1,
      pageSize: 10,
      totalCount: 0,
    });

    mediaState.desktop = false;
    mediaState.reducedMotion = false;
    vi.stubGlobal(
      'matchMedia',
      vi.fn((media: string) => ({
        matches:
          media === DESKTOP_QUERY
            ? mediaState.desktop
            : media === REDUCED_MOTION_QUERY
              ? mediaState.reducedMotion
              : false,
        media,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(() => true),
      })),
    );

    // 사이트 헤더 요소를 흉내 냅니다. 실제 헤더와 같은 sticky 클래스로 찾히게 합니다.
    headerElement = document.createElement('header');
    headerElement.className = 'sticky top-0';
    document.body.append(headerElement);
    headerBottom = 56;

    // jsdom에는 scrollIntoView가 없으므로 호출만 기록합니다. 원래 값은 afterEach에서 되돌립니다.
    originalScrollIntoView = Element.prototype.scrollIntoView;
    scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock as unknown as Element['scrollIntoView'];

    // 펼친 영역과 헤더만 지정한 위치를 돌려주고, 나머지 요소는 원래 구현을 씁니다.
    panelTop = 300;
    const originalGetRect = Element.prototype.getBoundingClientRect;
    getRectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.id === PANEL_ID) return buildRect(panelTop);
      if (this === headerElement) return buildRect(0, headerBottom);
      return originalGetRect.call(this);
    });
  });

  afterEach(() => {
    getRectSpy.mockRestore();
    Element.prototype.scrollIntoView = originalScrollIntoView;
    headerElement.remove();
    vi.unstubAllGlobals();
  });

  it('shows every brand as a collapsed button with no link and no controlled panel', async () => {
    renderDirectory();

    const firstButton = await brandButton('한결&안전');
    expect(firstButton).toHaveAttribute('aria-expanded', 'false');
    expect(firstButton).not.toHaveAttribute('aria-controls');
    expect(await brandButton('세이프원')).toHaveAttribute('aria-expanded', 'false');
    // 카드는 브랜드 페이지 링크가 아닙니다.
    expect(screen.queryByRole('link', { name: /제품 \d+개$/ })).not.toBeInTheDocument();
    expect(getPanel()).toBeNull();
  });

  it('keeps the title block with the brand count and the intro text', async () => {
    renderDirectory();

    expect(await screen.findByText('브랜드 2개')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: '브랜드' })).toBeVisible();
    expect(screen.getByText(INTRO_TEXT)).toBeVisible();
  });

  it('does not request product lists until a brand card is opened', async () => {
    renderDirectory();

    await brandButton('한결&안전');
    expect(apiMocks.listProducts).not.toHaveBeenCalled();
  });

  it('moves focus from one brand card to the next with a single Tab stop per brand', async () => {
    const user = userEvent.setup();
    renderDirectory();

    const firstButton = await brandButton('한결&안전');
    firstButton.focus();
    await user.tab();
    expect(await brandButton('세이프원')).toHaveFocus();
  });

  it('shows a busy placeholder while the brands load', () => {
    apiMocks.listBrands.mockReturnValue(new Promise<never>(() => {}));
    const { container } = renderDirectory();

    expect(container.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /제품 \d+개$/ })).not.toBeInTheDocument();
  });

  it('shows a danger alert with a retry button only for a temporary failure and reloads the grid', async () => {
    const user = userEvent.setup();
    apiMocks.listBrands
      .mockRejectedValueOnce(new ApiError('NETWORK', 'temporary'))
      .mockResolvedValueOnce(brands);
    renderDirectory();

    const errorAlert = await screen.findByRole('alert');
    expect(errorAlert).toHaveTextContent('브랜드를 불러오지 못했습니다');
    await user.click(within(errorAlert).getByRole('button', { name: '다시 시도' }));

    expect(await brandButton('한결&안전')).toBeVisible();
  });

  it('shows the not-implemented notice without a retry button', async () => {
    apiMocks.listBrands.mockRejectedValue(new ApiError('NOT_IMPLEMENTED', 'brands.list'));
    renderDirectory();

    const errorAlert = await screen.findByRole('alert');
    expect(errorAlert).toHaveTextContent('브랜드 조회 기능을 준비하고 있습니다');
    expect(within(errorAlert).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows an empty state when there are no brands', async () => {
    apiMocks.listBrands.mockResolvedValue([]);
    renderDirectory();

    expect(await screen.findByText('등록된 브랜드가 없습니다')).toBeVisible();
    expect(screen.queryByRole('button', { name: /제품 \d+개$/ })).not.toBeInTheDocument();
  });

  it('keeps the list in sync when the refetched brand list changes a product count', async () => {
    const { queryClient } = renderDirectory();
    await brandButton('한결&안전');

    apiMocks.listBrands.mockResolvedValue([
      buildBrandSummary('brand-one', '한결&안전', { productCount: 4 }),
      brandTwo,
    ]);
    await queryClient.refetchQueries({ queryKey: queryKeys.brands.list });

    expect(await brandButton('한결&안전', 4)).toBeVisible();
  });

  it('formats counts of 1,000 or more with a separator, in both the visible text and the accessible name', async () => {
    apiMocks.listBrands.mockResolvedValue([
      buildBrandSummary('brand-big', '큰브랜드', { productCount: 1234 }),
    ]);
    renderDirectory();

    const card = await brandButton('큰브랜드', 1234);
    expect(card).toHaveAccessibleName('큰브랜드, 제품 1,234개');
    expect(within(card).getByText('제품 1,234개')).toBeInTheDocument();
  });

  it('keeps the logo slot inside each card, with the product count after the brand name', async () => {
    renderDirectory();

    const card = await brandButton('한결&안전');
    // 로고가 없으면 같은 자리의 플레이스홀더가 그려지며, 카드 안에서 이름과 개수 줄이 함께 있습니다.
    expect(within(card).getByRole('img', { name: '한결&안전 로고' })).toBeInTheDocument();
    expect(within(card).getByText('한결&안전')).toBeInTheDocument();
    const countLine = within(card).getByText('제품 1개');
    expect(
      within(card).getByText('한결&안전').compareDocumentPosition(countLine) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  describe('expanding a brand', () => {
    it('opens the panel with the brand top 10 products and a labelled region', async () => {
      const user = userEvent.setup();
      apiMocks.listProducts.mockResolvedValue({
        items: buildProducts('한결&안전', 3),
        page: 1,
        pageSize: 10,
        totalCount: 3,
      });
      renderDirectory();

      const card = await brandButton('한결&안전');
      await user.click(card);

      expect(card).toHaveAttribute('aria-expanded', 'true');
      expect(card).toHaveAttribute('aria-controls', PANEL_ID);
      const panel = getPanel();
      expect(panel).not.toBeNull();
      expect(panel).toHaveAttribute('aria-labelledby', PANEL_TITLE_ID);
      expect(document.getElementById(PANEL_TITLE_ID)).toHaveTextContent('한결&안전 제품');
      expect(
        await within(panel as HTMLElement).findByRole('list', { name: '한결&안전 제품' }),
      ).toBeVisible();

      await vi.waitFor(() => expect(apiMocks.listProducts).toHaveBeenCalledTimes(1));
      const [params] = apiMocks.listProducts.mock.calls[0] as [ProductListParams];
      expect(params).toEqual({ brand: ['한결&안전'], pageSize: 10 });
    });

    it('moves focus to the panel heading when it opens', async () => {
      const user = userEvent.setup();
      renderDirectory();

      await user.click(await brandButton('한결&안전'));

      expect(document.getElementById(PANEL_TITLE_ID)).toHaveFocus();
    });

    it('returns focus to the card when the same card is clicked again to collapse', async () => {
      const user = userEvent.setup();
      apiMocks.listProducts.mockResolvedValue({
        items: buildProducts('한결&안전', 2),
        page: 1,
        pageSize: 10,
        totalCount: 2,
      });
      renderDirectory();

      const card = await brandButton('한결&안전');
      await user.click(card);
      expect(await screen.findByRole('list', { name: '한결&안전 제품' })).toBeVisible();
      // 제목에 포커스를 둔 상태에서 접습니다. 마우스 누름에 따른 포커스 이동에 기대지 않도록 click만 보냅니다.
      expect(document.getElementById(PANEL_TITLE_ID)).toHaveFocus();

      fireEvent.click(card);

      expect(card).toHaveAttribute('aria-expanded', 'false');
      expect(card).not.toHaveAttribute('aria-controls');
      expect(getPanel()).toBeNull();
      expect(card).toHaveFocus();
    });

    it('collapses the panel when the same card is pressed again', async () => {
      const user = userEvent.setup();
      apiMocks.listProducts.mockResolvedValue({
        items: buildProducts('한결&안전', 2),
        page: 1,
        pageSize: 10,
        totalCount: 2,
      });
      renderDirectory();

      const card = await brandButton('한결&안전');
      await user.click(card);
      expect(await screen.findByRole('list', { name: '한결&안전 제품' })).toBeVisible();

      await user.click(card);

      expect(card).toHaveAttribute('aria-expanded', 'false');
      expect(getPanel()).toBeNull();
      expect(screen.queryByRole('list', { name: '한결&안전 제품' })).not.toBeInTheDocument();
    });

    it('places the panel after the row of the clicked card and moves it when a card in another row is opened', async () => {
      const user = userEvent.setup();
      apiMocks.listBrands.mockResolvedValue(threeBrands);
      renderDirectory();

      // 모바일은 2열이므로 한결&안전·세이프원이 첫 행, 세이프투가 둘째 행입니다.
      const firstCard = await brandButton('한결&안전');
      await user.click(firstCard);
      // 펼친 영역은 첫 행 뒤, 둘째 행(세이프투) 앞에 있어야 합니다.
      const panel = getPanel() as HTMLElement;
      const thirdCard = await brandButton('세이프투');
      expect(
        firstCard.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        thirdCard.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_PRECEDING,
      ).toBeTruthy();

      await user.click(thirdCard);

      expect(firstCard).toHaveAttribute('aria-expanded', 'false');
      expect(thirdCard).toHaveAttribute('aria-expanded', 'true');
      const movedPanel = getPanel() as HTMLElement;
      expect(
        thirdCard.compareDocumentPosition(movedPanel) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('places the panel after the whole row on desktop, where all three cards share one row', async () => {
      const user = userEvent.setup();
      mediaState.desktop = true;
      apiMocks.listBrands.mockResolvedValue(threeBrands);
      renderDirectory();

      const firstCard = await brandButton('한결&안전');
      await user.click(firstCard);

      const panel = getPanel() as HTMLElement;
      const thirdCard = await brandButton('세이프투');
      expect(
        thirdCard.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('keeps one grid list for all cards and the panel, so the panel is a full-width grid item', async () => {
      const user = userEvent.setup();
      apiMocks.listBrands.mockResolvedValue(threeBrands);
      renderDirectory();

      await user.click(await brandButton('한결&안전'));

      const panel = getPanel() as HTMLElement;
      const panelItem = panel.closest('li') as HTMLElement;
      expect(panelItem).toHaveClass('col-span-full');
      expect(document.querySelectorAll('ul')).toHaveLength(1);
      expect(panelItem.parentElement).toBe(document.querySelector('ul'));
    });

    it('shows one brand at a time: opening another card collapses the first', async () => {
      const user = userEvent.setup();
      apiMocks.listProducts.mockImplementation(async (params: ProductListParams) => {
        const name = params.brand?.[0] ?? '';
        return { items: buildProducts(name, 1), page: 1, pageSize: 10, totalCount: 1 };
      });
      renderDirectory();

      const firstCard = await brandButton('한결&안전');
      const secondCard = await brandButton('세이프원');
      await user.click(firstCard);
      expect(await screen.findByRole('list', { name: '한결&안전 제품' })).toBeVisible();

      await user.click(secondCard);

      expect(firstCard).toHaveAttribute('aria-expanded', 'false');
      expect(secondCard).toHaveAttribute('aria-expanded', 'true');
      expect(await screen.findByRole('list', { name: '세이프원 제품' })).toBeVisible();
      expect(screen.queryByRole('list', { name: '한결&안전 제품' })).not.toBeInTheDocument();
    });

    it('shows a skeleton while the opened brand products load', async () => {
      const user = userEvent.setup();
      apiMocks.listProducts.mockReturnValue(new Promise<never>(() => {}));
      renderDirectory();

      await user.click(await brandButton('한결&안전'));

      expect(await screen.findByTestId('brand-products-skeleton')).toHaveAttribute(
        'aria-busy',
        'true',
      );
    });

    it('shows a retry button only for a temporary product failure and reloads the products', async () => {
      const user = userEvent.setup();
      apiMocks.listProducts
        .mockRejectedValueOnce(new ApiError('NETWORK', 'temporary'))
        .mockResolvedValueOnce({
          items: buildProducts('한결&안전', 2),
          page: 1,
          pageSize: 10,
          totalCount: 2,
        });
      renderDirectory();

      await user.click(await brandButton('한결&안전'));

      const errorAlert = await screen.findByRole('alert');
      expect(errorAlert).toHaveTextContent('상품을 불러오지 못했습니다');
      await user.click(within(errorAlert).getByRole('button', { name: '다시 시도' }));

      expect(await screen.findByRole('list', { name: '한결&안전 제품' })).toBeVisible();
    });

    it('shows a notice for a brand with no purchasable products without a link back to the list', async () => {
      const user = userEvent.setup();
      renderDirectory();

      await user.click(await brandButton('한결&안전'));

      expect(await screen.findByText('지금 구매할 수 있는 제품이 없습니다')).toBeVisible();
      expect(screen.queryByRole('link', { name: '다른 브랜드 보기' })).not.toBeInTheDocument();
    });

    it('does not query products for a brand with zero products and shows the empty copy', async () => {
      const user = userEvent.setup();
      apiMocks.listBrands.mockResolvedValue([
        buildBrandSummary('brand-zero', '빈브랜드', { productCount: 0 }),
      ]);
      renderDirectory();

      await user.click(await brandButton('빈브랜드', 0));

      expect(await screen.findByText('이 브랜드의 상품이 없습니다')).toBeVisible();
      expect(apiMocks.listProducts).not.toHaveBeenCalled();
      expect(screen.queryByTestId('brand-products-skeleton')).not.toBeInTheDocument();
    });

    // 펼친 영역은 모바일 레이아웃(한 페이지 4개)으로 그려지므로, 5개는 두 페이지, 3개는 한 페이지입니다.
    it('shows previous and next arrows only when the products span more than one page, and moves to the next page', async () => {
      const user = userEvent.setup();
      apiMocks.listProducts.mockResolvedValue({
        items: buildProducts('한결&안전', 5),
        page: 1,
        pageSize: 10,
        totalCount: 5,
      });
      renderDirectory();

      await user.click(await brandButton('한결&안전'));

      const previousButton = await screen.findByRole('button', { name: '이전 한결&안전 제품' });
      const nextButton = screen.getByRole('button', { name: '다음 한결&안전 제품' });
      expect(previousButton).toBeDisabled();
      expect(nextButton).toBeEnabled();

      await user.click(nextButton);

      expect(await screen.findByText('2페이지 중 2페이지')).toBeInTheDocument();
      expect(nextButton).toBeDisabled();
      expect(previousButton).toBeEnabled();
    });

    it('shows no arrows when all brand products fit on one page', async () => {
      const user = userEvent.setup();
      apiMocks.listProducts.mockResolvedValue({
        items: buildProducts('한결&안전', 3),
        page: 1,
        pageSize: 10,
        totalCount: 3,
      });
      renderDirectory();

      await user.click(await brandButton('한결&안전'));

      await within(getPanel() as HTMLElement).findByRole('list', { name: '한결&안전 제품' });
      expect(screen.queryByRole('button', { name: '다음 한결&안전 제품' })).not.toBeInTheDocument();
    });
  });

  describe('scrolling when a panel opens', () => {
    async function openBrandOne() {
      const user = userEvent.setup();
      renderDirectory();
      await user.click(await brandButton('한결&안전'));
      return user;
    }

    it('scrolls the panel into view below the measured header when its top is covered', async () => {
      headerBottom = 56;
      panelTop = 40; // 측정한 헤더 하단(56px)보다 위
      await openBrandOne();

      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
      expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
      expect(getPanel()?.style.scrollMarginTop).toBe('56px');
    });

    it('uses the measured header bottom, so an open mobile search (taller header) covers a 60px top', async () => {
      headerBottom = 97; // 검색 행이 열린 상태
      panelTop = 60;
      await openBrandOne();

      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
      expect(getPanel()?.style.scrollMarginTop).toBe('97px');
    });

    it('does not scroll for a 60px top when the mobile search is closed, because the header is only 56px', async () => {
      headerBottom = 56;
      panelTop = 60;
      await openBrandOne();

      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    });

    it('scrolls the panel into view when its top is below the viewport', async () => {
      panelTop = window.innerHeight + 200;
      await openBrandOne();

      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
    });

    it('does not scroll when the panel is already fully visible below the header', async () => {
      panelTop = 300;
      await openBrandOne();

      expect(scrollIntoViewMock).not.toHaveBeenCalled();
    });

    it('uses the measured desktop header bottom, so a scrolled desktop header (65px) covers a 60px top', async () => {
      mediaState.desktop = true;
      headerBottom = 65;
      panelTop = 60;
      await openBrandOne();

      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
      expect(getPanel()?.style.scrollMarginTop).toBe('65px');
    });

    it('falls back to the desktop header height (73px) when no header element is found', async () => {
      mediaState.desktop = true;
      headerElement.remove();
      panelTop = 60;
      await openBrandOne();

      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
      expect(getPanel()?.style.scrollMarginTop).toBe('73px');
    });

    it('falls back to the mobile header height (97px) when no header element is found', async () => {
      headerElement.remove();
      panelTop = 80;
      await openBrandOne();

      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
      expect(getPanel()?.style.scrollMarginTop).toBe('97px');
    });

    it('scrolls without animation when reduced motion is on', async () => {
      mediaState.reducedMotion = true;
      panelTop = 40;
      await openBrandOne();

      expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' });
    });

    it('does not scroll when the panel is collapsed', async () => {
      panelTop = 40;
      const user = await openBrandOne();
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);

      await user.click(await brandButton('한결&안전'));

      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
    });

    it('does not scroll when the screen width or reduced motion changes while a panel is open', async () => {
      panelTop = 40;
      const { rerenderDirectory } = renderDirectory();
      const user = userEvent.setup();
      await user.click(await brandButton('한결&안전'));
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);

      mediaState.desktop = true;
      mediaState.reducedMotion = true;
      rerenderDirectory();

      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('refetching while a brand is open', () => {
    it('collapses the panel when the open brand disappears, and does not reopen it when it returns', async () => {
      const user = userEvent.setup();
      const { queryClient } = renderDirectory();
      const card = await brandButton('한결&안전');
      await user.click(card);
      expect(getPanel()).not.toBeNull();

      apiMocks.listBrands.mockResolvedValue([brandTwo]);
      await queryClient.refetchQueries({ queryKey: queryKeys.brands.list });
      expect(await screen.findByRole('button', { name: '세이프원, 제품 1개' })).toBeVisible();
      expect(screen.queryByRole('button', { name: '한결&안전, 제품 1개' })).not.toBeInTheDocument();
      expect(getPanel()).toBeNull();

      apiMocks.listBrands.mockResolvedValue(brands);
      await queryClient.refetchQueries({ queryKey: queryKeys.brands.list });
      const returnedCard = await brandButton('한결&안전');
      expect(returnedCard).toHaveAttribute('aria-expanded', 'false');
      expect(getPanel()).toBeNull();
    });

    it('opens the brand again when the user presses it after it returns', async () => {
      const user = userEvent.setup();
      const { queryClient } = renderDirectory();
      await user.click(await brandButton('한결&안전'));

      apiMocks.listBrands.mockResolvedValue([brandTwo]);
      await queryClient.refetchQueries({ queryKey: queryKeys.brands.list });
      await screen.findByRole('button', { name: '세이프원, 제품 1개' });

      apiMocks.listBrands.mockResolvedValue(brands);
      await queryClient.refetchQueries({ queryKey: queryKeys.brands.list });
      const returnedCard = await brandButton('한결&안전');
      await user.click(returnedCard);

      expect(returnedCard).toHaveAttribute('aria-expanded', 'true');
      expect(getPanel()).not.toBeNull();
    });
  });
});
