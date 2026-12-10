import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MouseEventHandler, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Category } from '@eum/api/types';
import { SiteMenuProvider, useSiteMenu } from './site-menu-context';
import { SiteHeader } from './site-header';

const MENU_TRANSITION_DURATION_MS = 160;

const navigationMocks = vi.hoisted(() => ({
  pathname: '/',
  search: '',
  push: vi.fn(),
  back: vi.fn(),
}));

const apiMocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  listProducts: vi.fn(),
  suggestProducts: vi.fn(),
  listBrands: vi.fn(),
  listCategories: vi.fn(),
}));
const sessionMocks = vi.hoisted(() => ({
  status: 'ready' as 'loading' | 'error' | 'ready',
  member: null as { id: string } | null,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => navigationMocks.pathname,
  useRouter: () => ({ push: navigationMocks.push, back: navigationMocks.back }),
  useSearchParams: () => new URLSearchParams(navigationMocks.search),
}));
vi.mock('@/features/auth/member-session', () => ({ useMemberSession: () => sessionMocks }));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...linkProps
  }: {
    href: string;
    children: ReactNode;
    onClick?: MouseEventHandler<HTMLAnchorElement>;
    [propName: string]: unknown;
  }) => (
    <a
      href={href}
      {...linkProps}
      onClick={(clickEvent) => {
        linkProps.onClick?.(clickEvent);
        clickEvent.preventDefault();
      }}
    >
      {children}
    </a>
  ),
}));

vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));
vi.mock('./cart-link', () => ({ CartLink: () => <a href="/cart">장바구니</a> }));

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });

  return function QueryWrapper({ children }: { children: ReactNode }) {
    return (
      <SiteMenuProvider>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </SiteMenuProvider>
    );
  };
}

function HeroMenuTrigger() {
  const { isMenuOpen, requestMenuToggle } = useSiteMenu();
  return (
    <button
      type="button"
      data-menu-trigger-location="hero"
      aria-label={isMenuOpen ? '카테고리 메뉴 닫기' : '카테고리 메뉴 열기'}
      aria-expanded={isMenuOpen}
      onClick={(clickEvent) => requestMenuToggle(clickEvent.currentTarget)}
    >
      카테고리
    </button>
  );
}

describe('SiteHeader product and brand navigation', () => {
  // 링크가 여러 개인 대표 카테고리 열(개인보호장비: 하위 3개 + 전체 보기)로 펼치기·접기를 확인합니다.
  const multiLinkCategories: Category[] = [
    {
      id: 'category-ppe',
      slug: 'personal-protective-equipment',
      name: '개인보호장비',
      parentId: null,
      description: null,
      iconKey: null,
    },
    {
      id: 'category-helmet',
      slug: 'helmet',
      name: '안전모',
      parentId: 'category-ppe',
      description: null,
      iconKey: null,
    },
    {
      id: 'category-shoes',
      slug: 'shoes',
      name: '안전화',
      parentId: 'category-ppe',
      description: null,
      iconKey: null,
    },
    {
      id: 'category-gloves',
      slug: 'gloves',
      name: '장갑',
      parentId: 'category-ppe',
      description: null,
      iconKey: null,
    },
  ];

  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    navigationMocks.pathname = '/search';
    navigationMocks.search = '';
    navigationMocks.push.mockReset();
    navigationMocks.back.mockReset();
    apiMocks.getShopApi.mockResolvedValue({
      products: { list: apiMocks.listProducts, suggest: apiMocks.suggestProducts },
      brands: { list: apiMocks.listBrands },
      categories: { list: apiMocks.listCategories },
    });
    apiMocks.listProducts.mockReset();
    apiMocks.suggestProducts.mockReset();
    apiMocks.suggestProducts.mockResolvedValue([]);
    apiMocks.listBrands.mockReset();
    apiMocks.listBrands.mockResolvedValue([
      {
        id: 'brd-3m',
        name: '3M',
        englishName: null,
        logoUrl: null,
        tagline: null,
        productCount: 1,
      },
    ]);
    apiMocks.listCategories.mockResolvedValue([]);
  });

  it('links the primary navigation paths and keeps them inactive at home', () => {
    navigationMocks.pathname = '/';
    render(<SiteHeader />, { wrapper: createWrapper() });
    const primaryNavigation = screen.getByRole('navigation', { name: '주요 메뉴' });
    const productsLink = within(primaryNavigation).getByRole('link', { name: '전체상품' });
    const brandsLink = within(primaryNavigation).getByRole('link', { name: '브랜드' });
    expect(within(primaryNavigation).getByRole('link', { name: '베스트' })).toHaveAttribute(
      'href',
      '/best',
    );
    expect(within(primaryNavigation).getByRole('link', { name: '추천상품' })).toHaveAttribute(
      'href',
      '/recommended',
    );
    expect(within(primaryNavigation).getByRole('link', { name: '할인 상품' })).toHaveAttribute(
      'href',
      '/discounts',
    );
    expect(within(primaryNavigation).getByRole('link', { name: '문의사항' })).toHaveAttribute(
      'href',
      '/support/inquiry',
    );
    expect(within(primaryNavigation).queryByRole('link', { name: '오늘의 상품' })).toBeNull();

    expect(productsLink).toHaveAttribute('href', '/search');
    expect(brandsLink).toHaveAttribute('href', '/brands');
    expect(productsLink).not.toHaveAttribute('aria-current');
    expect(brandsLink).not.toHaveAttribute('aria-current');
    expect(within(primaryNavigation).getAllByRole('link')).toHaveLength(6);
  });

  it('activates only Recommended on /recommended', () => {
    navigationMocks.pathname = '/recommended';
    render(<SiteHeader />, { wrapper: createWrapper() });
    const primaryNavigation = screen.getByRole('navigation', { name: '주요 메뉴' });

    expect(within(primaryNavigation).getByRole('link', { name: '추천상품' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(primaryNavigation).getByRole('link', { name: '베스트' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('activates only discounted products on /discounts', () => {
    navigationMocks.pathname = '/discounts';
    render(<SiteHeader />, { wrapper: createWrapper() });
    const primaryNavigation = screen.getByRole('navigation', { name: '주요 메뉴' });

    expect(within(primaryNavigation).getByRole('link', { name: '할인 상품' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(primaryNavigation).getByRole('link', { name: '베스트' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it.each(['/brands', '/brands/brd-3m'])('activates only Brand on %s', (pathname) => {
    navigationMocks.pathname = pathname;
    render(<SiteHeader />, { wrapper: createWrapper() });
    const primaryNavigation = screen.getByRole('navigation', { name: '주요 메뉴' });

    // 경로만으로 정하므로 첫 렌더부터 활성입니다(Suspense 대기 없음).
    expect(within(primaryNavigation).getByRole('link', { name: '브랜드' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(primaryNavigation).getByRole('link', { name: '전체상품' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it.each([
    ['/search', 'brand=3M'],
    ['/category/gloves', 'brand=3M'],
  ])('keeps Product active on %s?%s with a brand filter', (pathname, search) => {
    navigationMocks.pathname = pathname;
    navigationMocks.search = search;
    render(<SiteHeader />, { wrapper: createWrapper() });
    const primaryNavigation = screen.getByRole('navigation', { name: '주요 메뉴' });

    expect(within(primaryNavigation).getByRole('link', { name: '전체상품' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(primaryNavigation).getByRole('link', { name: '브랜드' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('keeps 전체 제품 in the all-menu without brand links or brand queries', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });

    const menuButtons = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    expect(menuButtons).toHaveLength(2);
    const mobileMenuButton = menuButtons[1];
    if (!mobileMenuButton) throw new Error('모바일 메뉴 버튼을 찾을 수 없습니다.');
    await user.click(mobileMenuButton);
    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });

    expect(within(menu).getByRole('link', { name: '전체 제품' })).toHaveAttribute(
      'href',
      '/search',
    );
    expect(within(menu).queryByRole('link', { name: '전체 브랜드' })).toBeNull();
    expect(within(menu).queryByRole('region', { name: '브랜드몰' })).toBeNull();
    // 메뉴가 브랜드 목록을 더 이상 조회하지 않습니다.
    expect(apiMocks.listBrands).not.toHaveBeenCalled();
    // 브랜드 목록을 위해 상품을 대량 조회하지 않습니다.
    expect(apiMocks.listProducts).not.toHaveBeenCalled();
  });

  it('does not add legacy company pages to the primary menu or mega menu', async () => {
    navigationMocks.pathname = '/about';
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });

    const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!desktopMenuButton) throw new Error('메뉴 버튼을 찾을 수 없습니다.');
    await user.click(desktopMenuButton);
    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
    expect(within(menu).queryByRole('link', { name: '개요' })).not.toBeInTheDocument();
    expect(within(menu).queryByRole('link', { name: 'FAQ' })).not.toBeInTheDocument();
    expect(within(menu).getAllByRole('button', { name: /^전체 제품$/ })).toHaveLength(1);
    expect(within(menu).getByRole('button', { name: '전체 메뉴 닫기' })).toHaveClass('size-51');
  });

  it('shows a 브랜드 link to /brands in the mobile all-menu only', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });
    const [, mobileMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!mobileMenuButton) throw new Error('모바일 메뉴 버튼을 찾을 수 없습니다.');
    await user.click(mobileMenuButton);
    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });

    const brandLink = within(menu).getByRole('link', { name: '브랜드' });
    expect(brandLink).toHaveAttribute('href', '/brands');
    // 데스크톱 메뉴에서는 숨깁니다. 데스크톱은 GNB의 브랜드를 씁니다.
    expect(brandLink.parentElement).toHaveClass('lg:hidden');
  });

  it.each([
    ['desktop', 1280, 0],
    ['mobile', 390, 1],
  ])(
    'moves focus into the %s all-menu when it opens',
    async (_viewportName, width, buttonIndex) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
      const user = userEvent.setup();
      render(<SiteHeader />, { wrapper: createWrapper() });
      const menuButton = screen.getAllByRole('button', { name: '전체 메뉴 열기' })[buttonIndex];
      if (!menuButton) throw new Error('전체 메뉴 버튼을 찾을 수 없습니다.');
      await user.click(menuButton);
      const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
      const menuPanel = document.getElementById('site-header-all-menu');
      if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');
      // 패널은 열림 전환이 끝나야 상호작용 가능해지므로 transitionend로 전환을 끝냅니다.
      await waitFor(() => expect(menuPanel).toHaveAttribute('data-menu-motion-state', 'open'));
      fireEvent.transitionEnd(menuPanel, { propertyName: 'opacity' });

      // 열린 뒤 첫 컨트롤(닫기 버튼)에 포커스가 가서, 키보드 사용자가 Tab 한 번에 메뉴 항목으로 갑니다.
      await waitFor(() =>
        expect(within(menu).getByRole('button', { name: '전체 메뉴 닫기' })).toHaveFocus(),
      );
    },
  );

  it.each([
    ['desktop', 1280, 0],
    ['mobile', 390, 1],
  ])(
    'returns focus to the %s trigger when Escape closes the all-menu',
    async (_viewportName, width, buttonIndex) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
      const user = userEvent.setup();
      render(<SiteHeader />, { wrapper: createWrapper() });
      const menuButton = screen.getAllByRole('button', { name: '전체 메뉴 열기' })[buttonIndex];
      if (!menuButton) throw new Error('전체 메뉴 버튼을 찾을 수 없습니다.');
      await user.click(menuButton);
      const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
      const menuPanel = document.getElementById('site-header-all-menu');
      if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');
      await waitFor(() => expect(menuPanel).toHaveAttribute('data-menu-motion-state', 'open'));
      fireEvent.transitionEnd(menuPanel, { propertyName: 'opacity' });
      await waitFor(() =>
        expect(within(menu).getByRole('button', { name: '전체 메뉴 닫기' })).toHaveFocus(),
      );

      await user.keyboard('{Escape}');

      await waitFor(() => expect(menuPanel).toHaveAttribute('aria-hidden', 'true'));
      expect(menuButton).toHaveFocus();
      expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    },
  );

  it('does not take focus back when the user already moved it elsewhere while opening', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });
    const menuButton = screen.getAllByRole('button', { name: '전체 메뉴 열기' })[1];
    if (!menuButton) throw new Error('모바일 메뉴 버튼을 찾을 수 없습니다.');
    await user.click(menuButton);
    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
    const menuPanel = document.getElementById('site-header-all-menu');
    if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');
    const otherLink = screen.getByRole('link', { name: '로그인' });
    otherLink.focus();

    await waitFor(() => expect(menuPanel).toHaveAttribute('data-menu-motion-state', 'open'));
    fireEvent.transitionEnd(menuPanel, { propertyName: 'opacity' });

    expect(otherLink).toHaveFocus();
    expect(within(menu).getByRole('button', { name: '전체 메뉴 닫기' })).not.toHaveFocus();
  });

  it('marks the mobile 브랜드 link current on a brand detail path', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    navigationMocks.pathname = '/brands/brd-3m';
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });
    const [, mobileMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!mobileMenuButton) throw new Error('모바일 메뉴 버튼을 찾을 수 없습니다.');
    await user.click(mobileMenuButton);
    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });

    const brandLink = within(menu).getByRole('link', { name: '브랜드' });
    expect(brandLink).toHaveAttribute('aria-current', 'page');
    expect(brandLink).toHaveClass('text-success');
  });

  it('keeps legacy support pages out of the new product mega menu', async () => {
    navigationMocks.pathname = '/support/faq';
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });

    const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!desktopMenuButton) throw new Error('메뉴 버튼을 찾을 수 없습니다.');
    await user.click(desktopMenuButton);

    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
    expect(within(menu).queryByRole('region', { name: '고객지원' })).not.toBeInTheDocument();
    expect(within(menu).queryByRole('link', { name: 'FAQ' })).not.toBeInTheDocument();
  });

  it('activates the top-level category link for a nested category route', async () => {
    navigationMocks.pathname = '/category/safety-signs';
    apiMocks.listCategories.mockResolvedValue([
      {
        id: 'category-security',
        slug: 'security-monitoring',
        name: '보안·감시',
        parentId: null,
        description: null,
        iconKey: null,
      },
      {
        id: 'category-signs',
        slug: 'safety-signs',
        name: '안전 표지',
        parentId: 'category-security',
        description: null,
        iconKey: null,
      },
    ]);
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });

    const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!desktopMenuButton) throw new Error('메뉴 버튼을 찾을 수 없습니다.');
    await user.click(desktopMenuButton);

    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
    const ancestorSection = within(menu).getByRole('region', { name: '보안·감시' });
    const ancestorCategoryLink = within(ancestorSection).getByRole('link', {
      name: '보안·감시 전체 보기',
    });
    expect(ancestorCategoryLink).toHaveAttribute('href', '/category/security-monitoring');
    expect(ancestorCategoryLink).toHaveAttribute('aria-current', 'page');
    expect(ancestorCategoryLink).toHaveClass('text-success', 'underline');
    expect(ancestorCategoryLink).not.toHaveClass('bg-success-tint');
    expect(within(menu).getByRole('link', { name: '안전 표지' })).not.toHaveAttribute(
      'aria-current',
    );
    expect(within(menu).getAllByRole('link', { current: 'page' })).toHaveLength(1);
  });

  it.each([
    ['desktop', 1280, 0],
    ['mobile', 390, 1],
  ] as const)(
    'closes the popup with Escape and restores the %s trigger focus',
    async (_viewport, width, triggerIndex) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
      const user = userEvent.setup();
      render(<SiteHeader />, { wrapper: createWrapper() });

      const menuTriggers = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
      const menuTrigger = menuTriggers[triggerIndex];
      if (!menuTrigger) throw new Error('메뉴 버튼을 찾을 수 없습니다.');
      await user.click(menuTrigger);
      await screen.findByRole('navigation', { name: '전체 메뉴' });
      const menuPanel = document.getElementById('site-header-all-menu');
      if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');
      expect(menuPanel).not.toHaveAttribute('aria-modal');
      expect(document.body).not.toHaveAttribute('inert');
      expect(document.body.style.overflow).not.toBe('hidden');
      const closeButton = within(screen.getByRole('navigation', { name: '전체 메뉴' })).getByRole(
        'button',
        { name: '전체 메뉴 닫기' },
      );
      closeButton.focus();
      expect(closeButton).toHaveFocus();

      await user.keyboard('{Escape}');

      await waitFor(() => expect(menuPanel).toHaveAttribute('aria-hidden', 'true'));
      expect(menuTrigger).toHaveFocus();
    },
  );

  it('restores focus to the mobile menu trigger after the viewport narrows', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });

    const [desktopMenuButton, mobileMenuButton] = screen.getAllByRole('button', {
      name: '전체 메뉴 열기',
    });
    if (!desktopMenuButton || !mobileMenuButton) {
      throw new Error('메뉴 버튼을 찾을 수 없습니다.');
    }
    await user.click(desktopMenuButton);
    await screen.findByRole('navigation', { name: '전체 메뉴' });
    const menuPanel = document.getElementById('site-header-all-menu');
    if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    fireEvent.resize(window);
    await user.keyboard('{Escape}');

    await waitFor(() => expect(menuPanel).toHaveAttribute('aria-hidden', 'true'));
    expect(desktopMenuButton).not.toHaveFocus();
    expect(mobileMenuButton).toHaveFocus();
  });

  it('restores focus to the desktop menu trigger after the viewport grows', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });

    const [desktopMenuButton, mobileMenuButton] = screen.getAllByRole('button', {
      name: '전체 메뉴 열기',
    });
    if (!desktopMenuButton || !mobileMenuButton) {
      throw new Error('메뉴 버튼을 찾을 수 없습니다.');
    }
    await user.click(mobileMenuButton);
    await screen.findByRole('navigation', { name: '전체 메뉴' });
    const menuPanel = document.getElementById('site-header-all-menu');
    if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    fireEvent.resize(window);
    await user.keyboard('{Escape}');

    await waitFor(() => expect(menuPanel).toHaveAttribute('aria-hidden', 'true'));
    expect(mobileMenuButton).not.toHaveFocus();
    expect(desktopMenuButton).toHaveFocus();
  });

  it('keeps the Hero trigger inside the menu and closes when it is clicked again', async () => {
    navigationMocks.pathname = '/';
    const user = userEvent.setup();
    render(
      <>
        <SiteHeader />
        <HeroMenuTrigger />
      </>,
      { wrapper: createWrapper() },
    );

    const heroTrigger = screen.getByRole('button', { name: '카테고리 메뉴 열기' });
    await user.click(heroTrigger);
    const menuPanel = document.getElementById('site-header-all-menu');
    if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');
    await screen.findByRole('navigation', { name: '전체 메뉴' });

    await user.click(heroTrigger);

    await waitFor(() => expect(menuPanel).toHaveAttribute('aria-hidden', 'true'));
    expect(screen.getByRole('button', { name: '카테고리 메뉴 열기' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('returns focus to a current trigger after browser back/forward unmounts the Hero opener', async () => {
    navigationMocks.pathname = '/';
    const user = userEvent.setup();
    const { rerender } = render(
      <>
        <SiteHeader />
        <HeroMenuTrigger />
      </>,
      { wrapper: createWrapper() },
    );
    await user.click(screen.getByRole('button', { name: '카테고리 메뉴 열기' }));
    await screen.findByRole('navigation', { name: '전체 메뉴' });

    navigationMocks.pathname = '/discounts';
    fireEvent(window, new PopStateEvent('popstate'));
    rerender(<SiteHeader />);
    navigationMocks.pathname = '/';
    fireEvent(window, new PopStateEvent('popstate'));
    rerender(<SiteHeader />);
    navigationMocks.pathname = '/discounts';
    fireEvent(window, new PopStateEvent('popstate'));
    rerender(<SiteHeader />);
    const [currentDesktopTrigger] = screen.getAllByRole('button', {
      name: '전체 메뉴 닫기',
    });
    if (!currentDesktopTrigger) throw new Error('현재 데스크톱 메뉴 버튼을 찾을 수 없습니다.');

    await user.keyboard('{Escape}');

    await waitFor(() => expect(currentDesktopTrigger).toHaveFocus());
    expect(screen.queryByRole('button', { name: '카테고리 메뉴 열기' })).toBeNull();
  });

  it('restores focus to the product back button when no mobile menu trigger exists', async () => {
    navigationMocks.pathname = '/products/product-1';
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });

    const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!desktopMenuButton) {
      throw new Error('데스크톱 메뉴 버튼을 찾을 수 없습니다.');
    }
    await user.click(desktopMenuButton);
    await screen.findByRole('navigation', { name: '전체 메뉴' });
    const menuPanel = document.getElementById('site-header-all-menu');
    if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    fireEvent.resize(window);
    const backButton = screen.getByRole('button', { name: '이전 화면' });
    await user.keyboard('{Escape}');

    await waitFor(() => expect(menuPanel).toHaveAttribute('aria-hidden', 'true'));
    expect(desktopMenuButton).not.toHaveFocus();
    expect(backButton).toHaveFocus();
  });

  it('restores focus to the checkout logo when the route changes while the desktop menu is open', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<SiteHeader />, { wrapper: createWrapper() });

    const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!desktopMenuButton) throw new Error('데스크톱 메뉴 버튼을 찾을 수 없습니다.');
    await user.click(desktopMenuButton);
    await screen.findByRole('navigation', { name: '전체 메뉴' });

    navigationMocks.pathname = '/checkout/shipping';
    rerender(<SiteHeader />);
    const checkoutLogo = screen.getByRole('link', { name: '안전맛집' });
    await user.keyboard('{Escape}');

    await waitFor(() => expect(checkoutLogo).toHaveFocus());

    navigationMocks.pathname = '/search';
    rerender(<SiteHeader />);
    const [returnedMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!returnedMenuButton) throw new Error('메뉴 버튼을 찾을 수 없습니다.');
    expect(returnedMenuButton).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes the popup from its X control and restores focus to its opener', async () => {
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });
    const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!desktopMenuButton) throw new Error('데스크톱 메뉴 버튼을 찾을 수 없습니다.');
    await user.click(desktopMenuButton);
    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
    const menuPanel = document.getElementById('site-header-all-menu');
    if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');

    await user.click(within(menu).getByRole('button', { name: '전체 메뉴 닫기' }));

    await waitFor(() => expect(menuPanel).toHaveAttribute('aria-hidden', 'true'));
    expect(desktopMenuButton).toHaveFocus();
  });

  it('keeps the panel mounted when it reopens before the exit animation ends', () => {
    vi.useFakeTimers();
    const { unmount } = render(<SiteHeader />, { wrapper: createWrapper() });

    try {
      const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
      if (!desktopMenuButton) throw new Error('데스크톱 메뉴 버튼을 찾을 수 없습니다.');
      fireEvent.click(desktopMenuButton);
      const menuPanel = document.getElementById('site-header-all-menu');
      if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');

      act(() => vi.advanceTimersByTime(32));
      act(() => vi.advanceTimersByTime(MENU_TRANSITION_DURATION_MS));
      expect(menuPanel).toHaveAttribute('aria-hidden', 'false');

      fireEvent.click(desktopMenuButton);
      expect(menuPanel).toHaveAttribute('aria-hidden', 'true');
      expect(menuPanel).toHaveAttribute('inert');
      expect(menuPanel).toHaveClass('opacity-0');
      expect(menuPanel).toHaveStyle({ translate: '-50% calc(-50% - 8px)' });
      fireEvent.click(desktopMenuButton);
      expect(menuPanel).toHaveAttribute('aria-hidden', 'true');

      act(() => vi.advanceTimersByTime(MENU_TRANSITION_DURATION_MS - 1));
      expect(menuPanel).toBeInTheDocument();
      expect(menuPanel).not.toHaveAttribute('hidden');
      expect(menuPanel).toHaveAttribute('aria-hidden', 'true');

      act(() => vi.advanceTimersByTime(1));
      expect(menuPanel).toBeInTheDocument();
      expect(menuPanel).not.toHaveAttribute('hidden');
      expect(menuPanel).toHaveAttribute('aria-hidden', 'false');
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  it('keeps the entering popup hidden and inactive until its motion completes', () => {
    vi.useFakeTimers();
    const { unmount } = render(<SiteHeader />, { wrapper: createWrapper() });

    try {
      const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
      if (!desktopMenuButton) throw new Error('데스크톱 메뉴 버튼을 찾을 수 없습니다.');
      desktopMenuButton.focus();
      fireEvent.click(desktopMenuButton);

      const menuPanel = document.getElementById('site-header-all-menu');
      if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');

      expect(desktopMenuButton).toHaveFocus();
      expect(menuPanel).toHaveAttribute('aria-hidden', 'true');
      expect(menuPanel).toHaveAttribute('inert');
      expect(menuPanel).toHaveClass('pointer-events-none');
      expect(screen.queryByRole('navigation', { name: '전체 메뉴' })).not.toBeInTheDocument();

      act(() => vi.advanceTimersByTime(32));
      expect(menuPanel).toHaveAttribute('data-menu-motion-state', 'open');
      expect(menuPanel).toHaveAttribute('aria-hidden', 'true');
      expect(menuPanel).toHaveAttribute('inert');

      act(() => vi.advanceTimersByTime(MENU_TRANSITION_DURATION_MS - 1));
      expect(menuPanel).toHaveAttribute('aria-hidden', 'true');
      act(() => vi.advanceTimersByTime(1));
      expect(menuPanel).toHaveAttribute('aria-hidden', 'false');
      expect(menuPanel).not.toHaveAttribute('inert');
      expect(menuPanel).not.toHaveClass('pointer-events-none');
      expect(screen.getByRole('navigation', { name: '전체 메뉴' })).toBeInTheDocument();
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  it('opens immediately without entry motion when reduced motion is preferred', () => {
    vi.useFakeTimers();
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    const matchMedia = vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
    }));
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: matchMedia });
    const requestAnimationFrame = vi.spyOn(window, 'requestAnimationFrame');
    const { unmount } = render(<SiteHeader />, { wrapper: createWrapper() });
    requestAnimationFrame.mockClear();

    try {
      const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
      if (!desktopMenuButton) throw new Error('데스크톱 메뉴 버튼을 찾을 수 없습니다.');
      fireEvent.click(desktopMenuButton);

      const menuPanel = document.getElementById('site-header-all-menu');
      if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');
      expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
      expect(requestAnimationFrame).not.toHaveBeenCalled();
      expect(menuPanel).toHaveAttribute('data-menu-motion-state', 'open');
      expect(menuPanel).toHaveAttribute('aria-hidden', 'false');
      expect(menuPanel).not.toHaveAttribute('inert');
      expect(menuPanel).not.toHaveClass('pointer-events-none');
      expect(menuPanel).toHaveClass('opacity-100');
      expect(menuPanel).toHaveStyle({ translate: '-50% -50%' });
      expect(screen.getByRole('navigation', { name: '전체 메뉴' })).toBeInTheDocument();
    } finally {
      unmount();
      requestAnimationFrame.mockRestore();
      if (originalMatchMedia) {
        Object.defineProperty(window, 'matchMedia', originalMatchMedia);
      } else {
        Reflect.deleteProperty(window, 'matchMedia');
      }
      vi.useRealTimers();
    }
  });

  it('enables the popup as soon as a mid-close reverse transition ends', () => {
    vi.useFakeTimers();
    const { unmount } = render(<SiteHeader />, { wrapper: createWrapper() });

    try {
      const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
      if (!desktopMenuButton) throw new Error('데스크톱 메뉴 버튼을 찾을 수 없습니다.');
      fireEvent.click(desktopMenuButton);
      const menuPanel = document.getElementById('site-header-all-menu');
      if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');

      act(() => vi.advanceTimersByTime(32));
      fireEvent.transitionEnd(menuPanel, { propertyName: 'opacity' });
      expect(menuPanel).toHaveAttribute('aria-hidden', 'false');

      fireEvent.click(desktopMenuButton);
      expect(menuPanel).toHaveAttribute('aria-hidden', 'true');
      act(() => vi.advanceTimersByTime(MENU_TRANSITION_DURATION_MS / 2));
      fireEvent.click(desktopMenuButton);
      expect(menuPanel).toHaveAttribute('data-menu-motion-state', 'open');
      expect(menuPanel).toHaveAttribute('aria-hidden', 'true');
      expect(menuPanel).toHaveAttribute('inert');

      const menuNavigation = menuPanel.querySelector('nav');
      if (!menuNavigation) throw new Error('전체 메뉴 탐색 영역을 찾을 수 없습니다.');
      fireEvent.transitionEnd(menuNavigation, { propertyName: 'opacity' });
      expect(menuPanel).toHaveAttribute('aria-hidden', 'true');

      fireEvent.transitionEnd(menuPanel, { propertyName: 'opacity' });
      expect(menuPanel).toHaveAttribute('aria-hidden', 'false');
      expect(menuPanel).not.toHaveAttribute('inert');

      act(() => vi.advanceTimersByTime(MENU_TRANSITION_DURATION_MS));
      expect(menuPanel).toBeInTheDocument();
      expect(menuPanel).toHaveAttribute('aria-hidden', 'false');
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  it('does not trap focus and closes the dropdown after choosing a link', async () => {
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });

    const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!desktopMenuButton) throw new Error('메뉴 버튼을 찾을 수 없습니다.');
    await user.click(desktopMenuButton);
    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
    const menuPanel = document.getElementById('site-header-all-menu');
    if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');
    const firstLink = within(menu).getByRole('link', { name: '전체 제품' });
    firstLink.focus();
    await user.tab({ shift: true });
    expect(firstLink).not.toHaveFocus();
    expect(within(menu).queryByText('고객지원')).not.toBeInTheDocument();

    await user.click(firstLink);

    await waitFor(() => expect(menuPanel).toHaveAttribute('aria-hidden', 'true'));
  });

  it('opens the dropdown on the more button and closes it when the same button is clicked again', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    apiMocks.listCategories.mockResolvedValue(multiLinkCategories);
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });
    const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!desktopMenuButton) throw new Error('데스크톱 메뉴 버튼을 찾을 수 없습니다.');
    expect(desktopMenuButton).toHaveAttribute('aria-controls', 'site-header-all-menu');
    expect(desktopMenuButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(desktopMenuButton);
    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
    const menuPanel = document.getElementById('site-header-all-menu');
    if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');
    expect(menuPanel).toHaveAttribute('data-state', 'open');
    const menuMotion = menuPanel;
    await waitFor(() => expect(menuMotion).toHaveAttribute('data-menu-motion-state', 'open'));
    expect(menuMotion).toHaveClass('opacity-100');
    expect(menuMotion).toHaveStyle({ translate: '-50% -50%' });
    expect(menu.querySelector('[class~="lg:grid-cols-4"]')).toBeInTheDocument();
    for (const sectionTitle of ['전체 제품', '개인보호장비']) {
      expect(await within(menu).findByRole('button', { name: sectionTitle })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
    }
    expect(menuPanel).toHaveClass(
      'fixed',
      'top-1/2',
      'left-1/2',
      'w-[calc(100%_-_32px)]',
      'max-w-[1380px]',
      'max-h-[calc(100dvh-210px)]',
    );
    expect(menuPanel.classList.contains('lg:w-[calc(100%_-_48px)]')).toBe(true);
    expect(menuPanel).toHaveStyle({ translate: '-50% -50%' });
    expect(menuPanel).toHaveClass(
      'transition-[opacity,translate]',
      'ease-out',
      'motion-reduce:transition-none',
    );
    expect(menuPanel).toHaveStyle({
      transitionDuration: '160ms',
    });
    expect(menuPanel.closest('header')).toHaveClass('z-50');
    expect(desktopMenuButton).toHaveAttribute('aria-expanded', 'true');

    await user.click(desktopMenuButton);
    await waitFor(() => expect(menuPanel).toHaveAttribute('aria-hidden', 'true'));
    expect(desktopMenuButton).toHaveAttribute('aria-expanded', 'false');
  });

  it('does not open from product hover and supports the mobile click disclosure', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    apiMocks.listCategories.mockResolvedValue(multiLinkCategories);
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });
    const productLink = screen.getByRole('navigation', { name: '주요 메뉴' }).querySelector('a');
    if (!productLink) throw new Error('제품 메뉴 링크를 찾을 수 없습니다.');

    fireEvent.pointerEnter(productLink, { pointerType: 'mouse' });
    expect(document.getElementById('site-header-all-menu')).toHaveAttribute('aria-hidden', 'true');

    const [, mobileMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!mobileMenuButton) throw new Error('모바일 메뉴 버튼을 찾을 수 없습니다.');
    expect(mobileMenuButton).toHaveAttribute('aria-controls', 'site-header-all-menu');
    expect(mobileMenuButton).toHaveAttribute('aria-expanded', 'false');
    await user.click(mobileMenuButton);
    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
    const menuPanel = document.getElementById('site-header-all-menu');
    if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');
    expect(menuPanel).toHaveAttribute('data-state', 'open');
    expect(mobileMenuButton).toHaveAttribute('aria-expanded', 'true');
    expect(menu.querySelector('[class~="grid-cols-1"]')).toBeInTheDocument();
    expect(menuPanel).toHaveClass(
      'fixed',
      'top-1/2',
      'left-1/2',
      'w-[calc(100%_-_32px)]',
      'max-h-[calc(100dvh-210px)]',
    );
    const sectionTitles = ['전체 제품', '개인보호장비'];
    for (const sectionTitle of sectionTitles) {
      expect(await within(menu).findByRole('button', { name: sectionTitle })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
    }

    const productColumn = within(menu).getByRole('region', { name: '전체 제품' });
    const productDisclosure = within(productColumn).getByRole('button', { name: '전체 제품' });
    const productContents = document.getElementById(
      productDisclosure.getAttribute('aria-controls') ?? '',
    );
    if (!productContents) throw new Error('전체 제품 메뉴 콘텐츠를 찾을 수 없습니다.');
    expect(productDisclosure).toHaveClass('min-h-51');
    expect(productContents).toHaveAttribute('aria-hidden', 'true');
    expect(productContents).toHaveAttribute('inert');
    await user.click(productDisclosure);
    await waitFor(() => expect(productDisclosure).toHaveAttribute('aria-expanded', 'true'));
    expect(within(productColumn).getByRole('link', { name: '전체 제품' })).toBeVisible();
    expect(productContents).toHaveClass(
      'transition-[grid-template-rows]',
      'duration-[180ms]',
      'ease-out',
      'motion-reduce:transition-none',
    );

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 600 });
    fireEvent.resize(window);
    expect(productDisclosure).toHaveAttribute('aria-expanded', 'true');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    fireEvent.resize(window);
    await waitFor(() => expect(productDisclosure).toHaveAttribute('aria-expanded', 'true'));
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    fireEvent.resize(window);
    await waitFor(() => expect(productDisclosure).toHaveAttribute('aria-expanded', 'false'));
    expect(productContents).toHaveAttribute('aria-hidden', 'true');
    expect(productContents).toHaveAttribute('inert');
    expect(within(productColumn).queryByRole('link', { name: '전체 제품' })).toBeNull();
  });

  it.each([
    ['전체 제품', 1],
    ['개인보호장비', 4],
  ])(
    'toggles the %s category with accessible animated content',
    async (sectionTitle, expectedLinkCount) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
      apiMocks.listCategories.mockResolvedValue(multiLinkCategories);
      const user = userEvent.setup();
      render(<SiteHeader />, { wrapper: createWrapper() });
      const [, mobileMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
      if (!mobileMenuButton) throw new Error('모바일 메뉴 버튼을 찾을 수 없습니다.');
      await user.click(mobileMenuButton);
      const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
      const section = await within(menu).findByRole('region', { name: sectionTitle });
      const disclosureButton = within(section).getByRole('button', { name: sectionTitle });
      const sectionContentId = disclosureButton.getAttribute('aria-controls');
      if (!sectionContentId) throw new Error(`${sectionTitle} 메뉴 콘텐츠 ID가 없습니다.`);
      const sectionContent = document.getElementById(sectionContentId);
      if (!sectionContent) throw new Error(`${sectionTitle} 메뉴 콘텐츠를 찾을 수 없습니다.`);

      expect(disclosureButton).toHaveAttribute('aria-expanded', 'false');
      expect(sectionContent).toHaveAttribute('aria-hidden', 'true');
      expect(sectionContent).toHaveAttribute('inert');
      await user.click(disclosureButton);
      expect(disclosureButton).toHaveAttribute('aria-expanded', 'true');
      expect(sectionContent).toHaveAttribute('aria-hidden', 'false');
      expect(within(section).getAllByRole('link')).toHaveLength(expectedLinkCount);
      await user.click(disclosureButton);
      expect(disclosureButton).toHaveAttribute('aria-expanded', 'false');
      expect(sectionContent).toHaveAttribute('aria-hidden', 'true');
      expect(within(section).queryAllByRole('link')).toHaveLength(0);
    },
  );

  it('keeps collapsed category links out of focus and the accessibility tree', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });
    const [, mobileMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!mobileMenuButton) throw new Error('모바일 메뉴 버튼을 찾을 수 없습니다.');
    await user.click(mobileMenuButton);
    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
    const productSection = within(menu).getByRole('region', { name: '전체 제품' });
    const productToggle = within(productSection).getByRole('button', { name: '전체 제품' });
    const productContentId = productToggle.getAttribute('aria-controls');
    if (!productContentId) throw new Error('전체 제품 메뉴 콘텐츠 ID가 없습니다.');
    const productContent = document.getElementById(productContentId);

    await user.click(productToggle);
    const productLink = within(productSection).getByRole('link', { name: '전체 제품' });
    productLink.focus();
    expect(productLink).toHaveFocus();

    fireEvent.click(productToggle);

    expect(productToggle).toHaveAttribute('aria-expanded', 'false');
    expect(productToggle).toHaveFocus();
    expect(productContent).toHaveAttribute('aria-hidden', 'true');
    expect(productContent).toHaveAttribute('inert');
    expect(within(productSection).queryByRole('link', { name: '전체 제품' })).toBeNull();
  });

  it('closes the popup on outside click', async () => {
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });
    const [, mobileMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!mobileMenuButton) throw new Error('모바일 메뉴 버튼을 찾을 수 없습니다.');
    await user.click(mobileMenuButton);
    await screen.findByRole('navigation', { name: '전체 메뉴' });
    const menuPanel = document.getElementById('site-header-all-menu');
    if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');
    const outsideLink = screen.getByRole('link', { name: '로그인' });

    await user.click(outsideLink);

    await waitFor(() => expect(menuPanel).toHaveAttribute('aria-hidden', 'true'));
    expect(outsideLink).toHaveFocus();
  });

  it('opens the popup without rendering a blurred backdrop', async () => {
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });
    const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!desktopMenuButton) throw new Error('데스크톱 메뉴 버튼을 찾을 수 없습니다.');
    await user.click(desktopMenuButton);
    await screen.findByRole('navigation', { name: '전체 메뉴' });
    expect(document.querySelector('[data-menu-backdrop]')).toBeNull();
  });

  it('closes the search suggestions when the popup opens and closes the popup when search opens', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    apiMocks.suggestProducts.mockResolvedValue([
      { productId: 'p1', name: '안전 장갑', brand: '브랜드' },
    ]);
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });
    const searchInput = screen.getByRole('combobox', { name: '상품 검색' });
    await user.type(searchInput, '안전');
    expect(await screen.findByRole('listbox', { name: '검색 자동완성' })).toBeVisible();

    const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!desktopMenuButton) throw new Error('메뉴 트리거를 찾을 수 없습니다.');
    await user.click(desktopMenuButton);
    await screen.findByRole('navigation', { name: '전체 메뉴' });
    const menuPanel = document.getElementById('site-header-all-menu');
    if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');
    expect(screen.queryByRole('listbox', { name: '검색 자동완성' })).toBeNull();

    await user.click(searchInput);
    await waitFor(() => expect(menuPanel).toHaveAttribute('aria-hidden', 'true'));
  });

  it('keeps the compact desktop header and removes scroll listeners on unmount', () => {
    navigationMocks.pathname = '/best';
    const originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 9 });
    const addEventListener = vi.spyOn(window, 'addEventListener');
    const removeEventListener = vi.spyOn(window, 'removeEventListener');

    const { unmount } = render(<SiteHeader />, { wrapper: createWrapper() });
    const header = screen.getByRole('banner');
    const desktopNavigationRow = header.querySelector('[class~="h-64"]');
    expect(desktopNavigationRow).toBeInTheDocument();
    expect(header).toHaveClass('shadow-1');

    const primaryNavigation = screen.getByRole('navigation', { name: '주요 메뉴' });
    const bestLink = within(primaryNavigation).getByRole('link', { name: '베스트' });
    expect(primaryNavigation).toHaveClass('h-full');
    for (const navigationLink of within(primaryNavigation).getAllByRole('link')) {
      expect(navigationLink).toHaveClass('h-full');
    }
    expect(bestLink).toHaveAttribute('aria-current', 'page');
    expect(bestLink).toHaveClass('after:bottom-0');

    const scrollHandler = addEventListener.mock.calls.find(
      ([eventName]) => eventName === 'scroll',
    )?.[1];
    const resizeHandler = addEventListener.mock.calls.find(
      ([eventName]) => eventName === 'resize',
    )?.[1];
    expect(scrollHandler).toBeTypeOf('function');
    expect(resizeHandler).toBeTypeOf('function');

    unmount();
    expect(removeEventListener).toHaveBeenCalledWith('scroll', scrollHandler);
    expect(removeEventListener).toHaveBeenCalledWith('resize', resizeHandler);

    if (originalInnerWidth) Object.defineProperty(window, 'innerWidth', originalInnerWidth);
    else Reflect.deleteProperty(window, 'innerWidth');
    if (originalScrollY) Object.defineProperty(window, 'scrollY', originalScrollY);
    else Reflect.deleteProperty(window, 'scrollY');
  });
});

describe('SiteHeader on login and signup pages', () => {
  beforeEach(() => {
    sessionMocks.status = 'ready';
    sessionMocks.member = null;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    navigationMocks.pathname = '/search';
    navigationMocks.search = '';
    navigationMocks.push.mockReset();
    navigationMocks.back.mockReset();
    apiMocks.getShopApi.mockResolvedValue({
      products: { list: apiMocks.listProducts, suggest: apiMocks.suggestProducts },
      brands: { list: apiMocks.listBrands },
      categories: { list: apiMocks.listCategories },
    });
    apiMocks.suggestProducts.mockResolvedValue([]);
    apiMocks.listBrands.mockResolvedValue([]);
    apiMocks.listCategories.mockResolvedValue([]);
  });

  it.each(['/login/extra', '/signup', '/signup/extra'])(
    'renders no site header on %s',
    (pathname) => {
      navigationMocks.pathname = pathname;
      const { container } = render(<SiteHeader />, { wrapper: createWrapper() });

      expect(container).toBeEmptyDOMElement();
      expect(screen.queryByRole('banner')).toBeNull();
      expect(screen.queryByRole('navigation')).toBeNull();
      expect(screen.queryAllByAltText('안전맛집')).toHaveLength(0);
    },
  );

  it('renders the functional site header on the login page', async () => {
    navigationMocks.pathname = '/login';
    render(<SiteHeader />, { wrapper: createWrapper() });

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: '주요 메뉴' })).toBeInTheDocument();
    expect(screen.getAllByAltText('안전맛집').length).toBeGreaterThan(0);
    expect(screen.getByLabelText('상품 검색')).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: '장바구니' })
        .every((link) => link.getAttribute('href') === '/cart'),
    ).toBe(true);
    expect(
      screen
        .getAllByRole('link', { name: '로그인' })
        .every((link) => link.getAttribute('href') === '/login?redirect=%2Fmypage'),
    ).toBe(true);

    await userEvent.click(screen.getAllByRole('button', { name: '전체 메뉴 열기' })[0]!);
    expect(await screen.findByRole('navigation', { name: '전체 메뉴' })).toBeInTheDocument();
  });

  it('renders the site header with its logo on the home page', () => {
    navigationMocks.pathname = '/';
    render(<SiteHeader />, { wrapper: createWrapper() });

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getAllByRole('navigation').length).toBeGreaterThan(0);
    expect(screen.getAllByAltText('안전맛집').length).toBeGreaterThan(0);
  });

  it('keeps the site header after login route navigation to home', () => {
    navigationMocks.pathname = '/login';
    const { rerender } = render(<SiteHeader />, { wrapper: createWrapper() });
    expect(screen.getByRole('banner')).toBeInTheDocument();

    navigationMocks.pathname = '/';
    rerender(<SiteHeader />);

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: '주요 메뉴' })).toBeInTheDocument();
    expect(screen.getAllByAltText('안전맛집').length).toBeGreaterThan(0);
  });

  it.each([
    ['loading', null, '/mypage', '마이페이지'],
    ['error', null, '/mypage', '마이페이지'],
    ['ready', { id: 'member-1' }, '/mypage', '마이페이지'],
    ['ready', null, '/login?redirect=%2Fmypage', '로그인'],
  ] as const)('routes the account icon for session state %s', (status, member, href, label) => {
    navigationMocks.pathname = '/';
    sessionMocks.status = status;
    sessionMocks.member = member;
    render(<SiteHeader />, { wrapper: createWrapper() });

    expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', href);
  });

  it.each(['/', '/search', '/brands', '/mypage'])(
    'shows a desktop login label on hover or keyboard focus when signed out at %s',
    (pathname) => {
      navigationMocks.pathname = pathname;
      sessionMocks.status = 'ready';
      sessionMocks.member = null;
      const { rerender } = render(<SiteHeader />, { wrapper: createWrapper() });

      const accountLink = screen.getByRole('link', { name: '로그인' });
      expect(accountLink).toHaveAttribute('href', '/login?redirect=%2Fmypage');
      expect(within(accountLink).getByText('로그인')).toHaveClass(
        'lg:group-hover:opacity-100',
        'lg:group-focus-visible:opacity-100',
      );
      fireEvent.mouseEnter(accountLink);
      accountLink.focus();
      expect(accountLink).toHaveAttribute('aria-label', '로그인');
      navigationMocks.pathname = '/products';
      rerender(<SiteHeader />);
      expect(
        within(screen.getByRole('link', { name: '로그인' })).getByText('로그인'),
      ).toBeInTheDocument();
    },
  );

  it('does not show the login hover label for signed-in or unresolved sessions', () => {
    navigationMocks.pathname = '/search';
    sessionMocks.status = 'ready';
    sessionMocks.member = { id: 'member-1' };
    const { rerender } = render(<SiteHeader />, { wrapper: createWrapper() });
    expect(screen.getByRole('link', { name: '마이페이지' })).toHaveAttribute('href', '/mypage');
    expect(screen.queryByText('로그인', { selector: 'span' })).not.toBeInTheDocument();

    sessionMocks.status = 'loading';
    sessionMocks.member = null;
    rerender(<SiteHeader />);
    expect(screen.getByRole('link', { name: '마이페이지' })).toHaveAttribute('href', '/mypage');
    expect(screen.queryByText('로그인', { selector: 'span' })).not.toBeInTheDocument();
  });

  it('uses the enlarged logo sizes across home and checkout headers', () => {
    const { rerender } = render(<SiteHeader />, { wrapper: createWrapper() });
    const [desktopLogo, mobileLogo] = screen.getAllByAltText('안전맛집');

    expect(desktopLogo).toHaveClass('h-69', 'w-208');
    expect(mobileLogo).toHaveClass('h-46', 'w-138');

    navigationMocks.pathname = '/checkout/shipping';
    rerender(<SiteHeader />);

    expect(screen.getByAltText('안전맛집')).toHaveClass('h-50', 'w-150');
  });
});

describe('SiteHeader mega menu and header trigger layout', () => {
  const representativeCategoryNames = [
    '개인보호장비',
    '안전복',
    '안전 표지',
    '공구',
    '소방',
    '보안·감시',
    '환경',
  ];

  const structureCategories: Category[] = [
    ...representativeCategoryNames.map((name, index) => ({
      id: `category-${index}`,
      slug: `category-slug-${index}`,
      name,
      parentId: null,
      description: null,
      iconKey: null,
    })),
    {
      id: 'category-helmet',
      slug: 'helmet',
      name: '안전모',
      parentId: 'category-0',
      description: null,
      iconKey: null,
    },
    {
      id: 'category-shoes',
      slug: 'shoes',
      name: '안전화',
      parentId: 'category-0',
      description: null,
      iconKey: null,
    },
  ];

  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    navigationMocks.pathname = '/search';
    navigationMocks.search = '';
    navigationMocks.push.mockReset();
    navigationMocks.back.mockReset();
    apiMocks.getShopApi.mockResolvedValue({
      products: { list: apiMocks.listProducts, suggest: apiMocks.suggestProducts },
      brands: { list: apiMocks.listBrands },
      categories: { list: apiMocks.listCategories },
    });
    apiMocks.suggestProducts.mockResolvedValue([]);
    apiMocks.listBrands.mockResolvedValue([]);
    apiMocks.listCategories.mockResolvedValue(structureCategories);
  });

  async function openDesktopMenu() {
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });
    const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!desktopMenuButton) throw new Error('데스크톱 메뉴 버튼을 찾을 수 없습니다.');
    await user.click(desktopMenuButton);
    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });
    return { user, desktopMenuButton, menu };
  }

  it('shows a loading notice while the category list is pending', async () => {
    apiMocks.listCategories.mockReturnValue(new Promise(() => {}));
    const { menu } = await openDesktopMenu();

    expect(within(menu).getByText('카테고리를 불러오는 중입니다.')).toBeInTheDocument();
    expect(within(menu).queryByRole('region', { name: '개인보호장비' })).not.toBeInTheDocument();
  });

  it('shows a failure notice with a retry button and refetches categories on click', async () => {
    apiMocks.listCategories.mockRejectedValueOnce(new Error('network down'));
    const { user, menu } = await openDesktopMenu();

    expect(await within(menu).findByRole('alert')).toHaveTextContent(
      '카테고리를 불러오지 못했습니다.',
    );
    expect(apiMocks.listCategories).toHaveBeenCalledTimes(1);

    await user.click(within(menu).getByRole('button', { name: '다시 시도' }));

    await waitFor(() => expect(apiMocks.listCategories).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(menu).queryByRole('alert')).not.toBeInTheDocument());
    expect(within(menu).getByRole('region', { name: '개인보호장비' })).toBeInTheDocument();
  });

  it('lists 전체 제품 and one column per representative category in 8 columns', async () => {
    const { menu } = await openDesktopMenu();

    const regionNames = within(menu)
      .getAllByRole('region')
      .map((region) => region.getAttribute('aria-label'));
    expect(regionNames).toEqual(['전체 제품', ...representativeCategoryNames]);
    expect(regionNames).toHaveLength(8);
    expect(menu.querySelector('[class~="lg:grid-cols-4"]')).toBeInTheDocument();
  });

  it('shows subcategories and a 전체 보기 link with an explicit accessible name in a representative column', async () => {
    const { menu } = await openDesktopMenu();

    const ppeColumn = within(menu).getByRole('region', { name: '개인보호장비' });
    expect(within(ppeColumn).getByRole('link', { name: '안전모' })).toHaveAttribute(
      'href',
      '/category/helmet',
    );
    expect(within(ppeColumn).getByRole('link', { name: '안전화' })).toHaveAttribute(
      'href',
      '/category/shoes',
    );
    const viewAllLink = within(ppeColumn).getByRole('link', { name: '개인보호장비 전체 보기' });
    expect(viewAllLink).toHaveTextContent('전체 보기');
    expect(viewAllLink).toHaveAttribute('href', '/category/category-slug-0');
  });

  it('shows only one 전체 보기 link for a representative category without subcategories', async () => {
    const { menu } = await openDesktopMenu();

    const toolColumn = within(menu).getByRole('region', { name: '공구' });
    const toolLinks = within(toolColumn).getAllByRole('link');
    expect(toolLinks).toHaveLength(1);
    expect(toolLinks[0]).toHaveAccessibleName('공구 전체 보기');
    expect(toolLinks[0]).toHaveAttribute('href', '/category/category-slug-3');
  });

  it('lays out a representative section with five or more links as two columns and keeps short sections in one column', async () => {
    apiMocks.listCategories.mockResolvedValue([
      ...structureCategories,
      ...[1, 2, 3].map((extraIndex) => ({
        id: `category-extra-${extraIndex}`,
        slug: `extra-${extraIndex}`,
        name: `추가 ${extraIndex}`,
        parentId: 'category-0',
        description: null,
        iconKey: null,
      })),
    ]);
    const { menu } = await openDesktopMenu();
    await within(menu).findByRole('link', { name: '추가 3' });

    // 대표 카테고리 개인보호장비: 하위 5개 + 전체 보기 = 6개 항목이므로 2열입니다.
    const ppeList = within(within(menu).getByRole('region', { name: '개인보호장비' })).getByRole(
      'list',
    );
    expect(ppeList).toHaveClass('grid', 'grid-cols-2');
    expect(within(ppeList).getAllByRole('listitem')).toHaveLength(6);
    // 대표 카테고리 공구: 전체 보기 한 항목이므로 1열(세로 목록)을 유지합니다.
    const toolList = within(within(menu).getByRole('region', { name: '공구' })).getByRole('list');
    expect(toolList).not.toHaveClass('grid-cols-2');
    expect(toolList).toHaveClass('space-y-5');
  });

  it('keeps the desktop trigger left of the logo and tied to the all-menu panel', () => {
    navigationMocks.pathname = '/search';
    render(<SiteHeader />, { wrapper: createWrapper() });

    const [desktopMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!desktopMenuButton) throw new Error('데스크톱 메뉴 버튼을 찾을 수 없습니다.');
    const [desktopLogoLink] = screen.getAllByRole('link', { name: '안전맛집' });
    if (!desktopLogoLink) throw new Error('데스크톱 로고 링크를 찾을 수 없습니다.');

    expect(desktopMenuButton).toHaveAttribute('aria-controls', 'site-header-all-menu');
    // 로고가 트리거 뒤에 오면(= 트리거가 DOM에서 앞에 있으면) 비트마스크는 FOLLOWING 하나만 가집니다.
    expect(
      desktopMenuButton.compareDocumentPosition(desktopLogoLink) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getAllByRole('button', { name: '전체 메뉴 열기' })).toHaveLength(2);
  });

  it('keeps every mobile section collapsed at 390px', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const user = userEvent.setup();
    render(<SiteHeader />, { wrapper: createWrapper() });
    const [, mobileMenuButton] = screen.getAllByRole('button', { name: '전체 메뉴 열기' });
    if (!mobileMenuButton) throw new Error('모바일 메뉴 버튼을 찾을 수 없습니다.');
    await user.click(mobileMenuButton);
    const menu = await screen.findByRole('navigation', { name: '전체 메뉴' });

    const sectionRegions = within(menu).getAllByRole('region');
    expect(sectionRegions).toHaveLength(8);
    for (const sectionRegion of sectionRegions) {
      const disclosure = within(sectionRegion).getByRole('button', {
        name: sectionRegion.getAttribute('aria-label') ?? '',
      });
      expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    }
  });

  it('closes the open desktop menu on an outside click', async () => {
    const { user } = await openDesktopMenu();
    const menuPanel = document.getElementById('site-header-all-menu');
    if (!menuPanel) throw new Error('전체 메뉴 패널을 찾을 수 없습니다.');
    // 열린 뒤에는 패널이 접근성 트리에 노출되어야 바깥 클릭 닫힘을 검증할 의미가 있습니다.
    expect(menuPanel).toHaveAttribute('aria-hidden', 'false');

    await user.click(screen.getByRole('link', { name: '로그인' }));

    await waitFor(() => expect(menuPanel).toHaveAttribute('aria-hidden', 'true'));
  });
});
