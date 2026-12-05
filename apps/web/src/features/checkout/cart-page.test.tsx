import type { CheckoutOptions, Product, ProductDetailItem } from '@eum/api/types';
import type { ShopApi } from '@eum/api/shop-api';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberSessionProvider } from '@/features/auth/member-session';
import { CartProvider } from '@/features/cart/cart-context';
import { getShopApi } from '@/lib/shop-api';
import { CheckoutProvider, useCheckout } from './checkout-context';
import { CartPageView } from './cart-page';

const apiMocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  getCurrentUser: vi.fn(),
  getCart: vi.fn(),
  updateCart: vi.fn(),
  mode: 'mock',
}));

vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));
vi.mock('@/lib/api-config', () => ({ getWebApiConfig: () => ({ mode: apiMocks.mode }) }));
vi.mock('@/lib/member-auth', () => ({
  getMemberAuth: async () => ({ getCurrentUser: apiMocks.getCurrentUser }),
}));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const FREE_SHIPPING_THRESHOLD = 50_000;

function buildProduct(
  id: string,
  price: number,
  overrides: Partial<Pick<Product, 'priceVisible' | 'stockStatus'>> = {},
): Product {
  return {
    id,
    name: `상품 ${id}`,
    brand: '테스트 브랜드',
    categoryId: 'category-test',
    price,
    listPrice: null,
    priceVisible: overrides.priceVisible ?? true,
    stockStatus: overrides.stockStatus ?? 'inStock',
    thumbnailUrl: null,
    summary: '',
    modelName: null,
    images: [],
    options: [],
    specifications: [],
    certifications: [],
    shipping: {
      method: '일반 배송',
      estimate: '2~3일 이내 출고',
      fee: 0,
      countryOfOrigin: '대한민국',
      policy: '',
    },
    purchaseNotices: [],
    rating: null,
    reviewCount: 0,
    createdAt: '2026-10-16T00:00:00.000Z',
    isFeatured: false,
  };
}

function buildOptions(freeShippingThreshold = FREE_SHIPPING_THRESHOLD): CheckoutOptions {
  return {
    freeShippingThreshold,
    shippingFee: 3000,
    deliveryRequests: [],
    shippingMethods: [{ id: 'standard', label: '일반 배송', description: '2~3일' }],
    paymentMethods: [{ id: 'creditCard', label: '신용카드' }],
  };
}

type CheckoutOptionsResponse = CheckoutOptions | Record<string, unknown> | null;

function configureApi(
  options: CheckoutOptionsResponse | (() => Promise<CheckoutOptionsResponse>) = buildOptions(),
  getProduct: (productId: string) => Promise<Product> = async (productId) => {
    const product = productCatalog.get(productId);
    if (!product) throw new Error(`Unknown product: ${productId}`);
    return product;
  },
) {
  const getOptions = typeof options === 'function' ? options : async () => options;
  const shopApi = {
    checkout: { getOptions },
    cart: { get: apiMocks.getCart, update: apiMocks.updateCart },
    products: {
      getDetailById: (productId: string): Promise<ProductDetailItem> => getProduct(productId),
    },
  } as unknown as ShopApi;
  vi.mocked(getShopApi).mockResolvedValue(shopApi);
}

const productCatalog = new Map<string, Product>();

function saveCart(
  products: Array<{
    id: string;
    price: number;
    quantity?: number;
    priceVisible?: boolean;
    stockStatus?: Product['stockStatus'];
  }>,
) {
  apiMocks.mode = 'real';
  apiMocks.getCurrentUser.mockResolvedValue({
    id: 'member-cart-fixture',
    email: 'member@example.test',
    name: '장바구니 테스트 회원',
  });
  const items = products.map(
    ({ id, price, quantity = 1, priceVisible = true, stockStatus }, index) => {
      productCatalog.set(id, buildProduct(id, price, { priceVisible, stockStatus }));
      const orderable = stockStatus !== 'soldOut' && priceVisible;
      return {
        skuId: index + 100,
        productId: id,
        productName: `상품 ${id}`,
        optionName: '',
        imageUrl: null,
        priceVisible,
        price: priceVisible ? price : null,
        quantity,
        amount: orderable ? price * quantity : null,
        selected: true,
        status: !priceVisible ? 'PRICE_HIDDEN' : orderable ? 'ORDERABLE' : 'SOLD_OUT',
      };
    },
  );
  apiMocks.getCart.mockImplementation(async () => ({
    items,
    orderableCount: items.filter((item) => item.status === 'ORDERABLE').length,
    itemAmount: items.reduce((sum, item) => sum + (item.amount ?? 0), 0),
    shippingFee: items.some((item) => item.status === 'ORDERABLE') ? 3000 : 0,
    paymentAmount:
      items.reduce((sum, item) => sum + (item.amount ?? 0), 0) +
      (items.some((item) => item.status === 'ORDERABLE') ? 3000 : 0),
    totalAmount: items.reduce((sum, item) => sum + (item.amount ?? 0), 0),
  }));
  apiMocks.updateCart.mockImplementation(
    async (skuId: number, changes: { selected?: boolean }) => {
      const item = items.find((cartItem) => cartItem.skuId === skuId);
      if (item && typeof changes.selected === 'boolean') item.selected = changes.selected;
    },
  );
}

function PendingOrderProbe() {
  const {
    beginOrderRequest,
    checkoutGeneration,
    finishOrderRequest,
    isOrderPending,
    isSelectionReady,
  } = useCheckout();
  const requestId = useRef<number | null>(null);
  const hasStartedRequest = useRef(false);

  useEffect(() => {
    if (!isSelectionReady || hasStartedRequest.current) return;
    hasStartedRequest.current = true;
    requestId.current = beginOrderRequest(checkoutGeneration);
  }, [beginOrderRequest, checkoutGeneration, isSelectionReady]);

  return (
    <>
      <output data-testid="pending-order-state">{String(isOrderPending)}</output>
      <button
        type="button"
        onClick={() => {
          if (requestId.current === null) return;
          finishOrderRequest(requestId.current);
          requestId.current = null;
        }}
      >
        주문 요청 종료
      </button>
    </>
  );
}

function renderCartPage(withPendingOrder = false) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemberSessionProvider>
        <CheckoutProvider>
          <CartProvider>
            <CartPageView />
            {withPendingOrder ? <PendingOrderProbe /> : null}
          </CartProvider>
        </CheckoutProvider>
      </MemberSessionProvider>
    </QueryClientProvider>,
  );
}

async function waitForCartItems(count: number) {
  return screen.findByRole('heading', { name: `주문 가능 상품 (${count})` });
}

function getShippingProgress() {
  return screen.getByRole('progressbar', { name: '무료 배송 기준 달성률' });
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  productCatalog.clear();
  apiMocks.mode = 'mock';
  apiMocks.getCurrentUser.mockResolvedValue(null);
  apiMocks.getCart.mockResolvedValue({
    items: [],
    orderableCount: 0,
    itemAmount: 0,
    shippingFee: 0,
    paymentAmount: 0,
    totalAmount: 0,
  });
  apiMocks.updateCart.mockResolvedValue(undefined);
  configureApi();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('CartPageView free shipping progress', () => {
  it('reconciles a member marker only when GET shows the expected quantity', async () => {
    apiMocks.mode = 'real';
    apiMocks.getCurrentUser.mockResolvedValue({
      id: 'member-a',
      email: 'member@example.test',
      name: '회원 A',
    });
    const marker = [{ skuId: 123, baselineQuantity: 1, expectedQuantity: 2 }];
    window.localStorage.setItem('eum.cart.unknown-add-skus.v1:member-a', JSON.stringify(marker));
    window.localStorage.setItem('eum.cart.unknown-add-skus.v1:member-b', JSON.stringify(marker));
    apiMocks.getCart.mockResolvedValue({
      items: [
        {
          skuId: 123,
          productId: 1,
          productName: '서버 상품',
          optionName: '',
          imageUrl: null,
          priceVisible: true,
          price: 10_000,
          quantity: 2,
          amount: 20_000,
          selected: true,
          status: 'ORDERABLE',
        },
      ],
      orderableCount: 1,
      itemAmount: 20_000,
      shippingFee: 0,
      paymentAmount: 20_000,
      totalAmount: 20_000,
    });

    renderCartPage();

    await waitFor(() =>
      expect(window.localStorage.getItem('eum.cart.unknown-add-skus.v1:member-a')).toBeNull(),
    );
    expect(window.localStorage.getItem('eum.cart.unknown-add-skus.v1:member-b')).toBe(
      JSON.stringify(marker),
    );
    expect(apiMocks.getCart).toHaveBeenCalled();
  });

  it('keeps an unknown-add marker when a successful GET does not show the expected quantity', async () => {
    apiMocks.mode = 'real';
    apiMocks.getCurrentUser.mockResolvedValue({
      id: 'member-a',
      email: 'member@example.test',
      name: '회원 A',
    });
    const marker = [{ skuId: 123, baselineQuantity: 1, expectedQuantity: 2 }];
    window.localStorage.setItem('eum.cart.unknown-add-skus.v1:member-a', JSON.stringify(marker));

    renderCartPage();

    await waitFor(() => expect(apiMocks.getCart).toHaveBeenCalled());
    expect(window.localStorage.getItem('eum.cart.unknown-add-skus.v1:member-a')).toBe(
      JSON.stringify(marker),
    );
  });

  it('disables selection controls while saving and adopts the confirmed server selection', async () => {
    const user = userEvent.setup();
    apiMocks.mode = 'real';
    apiMocks.getCurrentUser.mockResolvedValue({
      id: 'member-a',
      email: 'member@example.test',
      name: '회원 A',
    });
    let serverSelected = true;
    apiMocks.getCart.mockImplementation(async () => ({
      items: [
        {
          skuId: 123,
          productId: 1,
          productName: '서버 상품',
          optionName: '',
          imageUrl: null,
          priceVisible: true,
          price: 10_000,
          quantity: 1,
          amount: 10_000,
          selected: serverSelected,
          status: 'ORDERABLE',
        },
      ],
      orderableCount: 1,
      itemAmount: serverSelected ? 10_000 : 0,
      shippingFee: serverSelected ? 3000 : 0,
      paymentAmount: serverSelected ? 13_000 : 0,
      totalAmount: serverSelected ? 13_000 : 0,
    }));
    let resolvePatch: (() => void) | undefined;
    apiMocks.updateCart.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolvePatch = () => {
            serverSelected = false;
            resolve();
          };
        }),
    );
    renderCartPage();

    const checkbox = await screen.findByRole('checkbox', { name: '서버 상품 선택' });
    await user.click(checkbox);
    expect(apiMocks.updateCart).toHaveBeenCalledTimes(1);
    expect(checkbox).toBeDisabled();
    expect(screen.getByText(/선택 상태를 서버와 확인하고 있습니다/)).toBeInTheDocument();

    await act(async () => resolvePatch?.());

    await waitFor(() => expect(checkbox).not.toBeDisabled());
    expect(checkbox).not.toBeChecked();
    expect(apiMocks.updateCart).toHaveBeenCalledTimes(1);
  });

  it('waits for all selection patches and keeps retry available until a cart GET succeeds', async () => {
    const user = userEvent.setup();
    apiMocks.mode = 'real';
    apiMocks.getCurrentUser.mockResolvedValue({
      id: 'member-selection-retry',
      email: 'member@example.test',
      name: '회원',
    });
    const cart = {
      items: [123, 456].map((skuId) => ({
        skuId,
        productId: skuId,
        productName: `서버 상품 ${skuId}`,
        optionName: '',
        imageUrl: null,
        priceVisible: true,
        price: 1000,
        quantity: 1,
        amount: 1000,
        selected: true,
        status: 'ORDERABLE' as const,
      })),
      orderableCount: 2,
      itemAmount: 2000,
      shippingFee: 3000,
      paymentAmount: 5000,
      totalAmount: 5000,
    };
    productCatalog.set('123', buildProduct('123', 1000));
    productCatalog.set('456', buildProduct('456', 1000));
    let patchesSettled = false;
    let refreshAttempts = 0;
    apiMocks.getCart.mockImplementation(async () => {
      if (patchesSettled) {
        refreshAttempts += 1;
        if (refreshAttempts < 3) throw new Error('cart refresh failed');
      }
      return cart;
    });
    let resolveSecondPatch: (() => void) | undefined;
    apiMocks.updateCart.mockImplementation((skuId: number) => {
      if (skuId === 123) return Promise.reject(new Error('patch failed'));
      return new Promise<void>((resolve) => {
        resolveSecondPatch = () => {
          patchesSettled = true;
          resolve();
        };
      });
    });
    renderCartPage();

    await screen.findByRole('checkbox', { name: '서버 상품 123 선택' });
    await user.click(screen.getByRole('checkbox', { name: /전체 선택/ }));
    await waitFor(() => expect(apiMocks.updateCart).toHaveBeenCalledTimes(2));
    expect(apiMocks.getCart).toHaveBeenCalledTimes(1);

    await act(async () => resolveSecondPatch?.());
    await screen.findByRole('button', { name: '선택 상태 다시 불러오기' });
    expect(apiMocks.getCart).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole('button', { name: '선택 상태 다시 불러오기' }));
    await waitFor(() => expect(apiMocks.getCart).toHaveBeenCalledTimes(3));
    expect(screen.getByRole('button', { name: '선택 상태 다시 불러오기' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '선택 상태 다시 불러오기' }));
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: '선택 상태 다시 불러오기' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('routes only price-hidden cart products to the customer inquiry form', async () => {
    saveCart([{ id: 'private-price', price: 18_000, priceVisible: false }]);
    renderCartPage();

    expect(await screen.findByRole('link', { name: '상품 문의하기' })).toHaveAttribute(
      'href',
      '/support/inquiry?productId=private-price&optionId=&quantity=1',
    );
  });

  it('does not create an inquiry CTA for sold-out cart products', async () => {
    saveCart([{ id: 'sold-out', price: 18_000, stockStatus: 'soldOut' }]);
    renderCartPage();

    expect(
      await screen.findByRole('button', { name: '주문 가능한 상품이 없습니다' }),
    ).toBeDisabled();
    expect(screen.queryByRole('link', { name: '상품 문의하기' })).not.toBeInTheDocument();
  });

  it('does not show a shipping banner while checkout options are loading', async () => {
    saveCart([{ id: 'loading-options', price: 18_000 }]);
    configureApi(() => new Promise<CheckoutOptions>(() => undefined));
    renderCartPage();

    await waitForCartItems(1);

    expect(screen.queryByRole('region', { name: '무료 배송 혜택' })).not.toBeInTheDocument();
  });

  it('retries a failed options request and shows the banner after it succeeds', async () => {
    const user = userEvent.setup();
    saveCart([{ id: 'failed-options', price: 18_000 }]);
    let attempts = 0;
    configureApi(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('배송 설정을 불러오지 못했습니다.');
      return buildOptions();
    });
    renderCartPage();

    await screen.findByRole('alert');
    await waitForCartItems(1);

    expect(screen.queryByRole('region', { name: '무료 배송 혜택' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '다시 시도' }));

    const shippingBanner = await screen.findByRole('region', { name: '무료 배송 혜택' });
    expect(shippingBanner).toHaveClass('border-text-1', 'bg-text-1');
    expect(attempts).toBe(2);
  });

  it.each([
    {
      name: 'missing',
      options: {
        shippingFee: 3000,
        deliveryRequests: [],
        shippingMethods: [{ id: 'standard', label: '일반 배송', description: '2~3일' }],
        paymentMethods: [{ id: 'creditCard', label: '신용카드' }],
      },
    },
    { name: 'null', options: { ...buildOptions(), freeShippingThreshold: null } },
    { name: 'negative', options: { ...buildOptions(), freeShippingThreshold: -1 } },
    { name: 'NaN', options: { ...buildOptions(), freeShippingThreshold: Number.NaN } },
    {
      name: 'infinite',
      options: { ...buildOptions(), freeShippingThreshold: Number.POSITIVE_INFINITY },
    },
  ])('handles a $name free shipping threshold without invalid totals', async ({ options }) => {
    saveCart([{ id: `invalid-threshold-${String(options)}`, price: 18_000 }]);
    configureApi(options);
    renderCartPage();

    await waitForCartItems(1);

    expect(screen.queryByRole('region', { name: '무료 배송 혜택' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('progressbar', { name: '무료 배송 기준 달성률' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /₩18,000 주문하기/ })).toBeEnabled();
    expect(screen.getByText('배송비').parentElement).toHaveTextContent('₩3,000');
    expect(screen.getByText('결제예정금액').parentElement).toHaveTextContent('₩21,000');
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
  });

  it.each([
    { name: 'null response', options: null },
    {
      name: 'missing delivery requests',
      options: { ...buildOptions(), deliveryRequests: undefined },
    },
    {
      name: 'missing shipping methods',
      options: { ...buildOptions(), shippingMethods: undefined },
    },
    { name: 'empty shipping methods', options: { ...buildOptions(), shippingMethods: [] } },
    { name: 'missing payment methods', options: { ...buildOptions(), paymentMethods: undefined } },
    { name: 'empty payment methods', options: { ...buildOptions(), paymentMethods: [] } },
    { name: 'malformed payment methods', options: { ...buildOptions(), paymentMethods: [{}] } },
  ])('blocks checkout and exposes retry for a $name', async ({ options }) => {
    saveCart([{ id: `invalid-options-${String(options)}`, price: 18_000 }]);
    configureApi(options);
    renderCartPage();

    await waitForCartItems(1);
    expect(await screen.findByRole('alert')).toHaveTextContent('배송 정보를 확인할 수 없습니다');
    expect(screen.getByRole('button', { name: /주문하기/ })).toBeDisabled();
    // 배송비는 cart.get 서버 금액이며, 옵션 오류가 서버 합계를 바꾸지 않습니다.
    expect(screen.getByText('배송비').parentElement).toHaveTextContent('₩3,000');
  });

  it('retries a damaged options response before enabling checkout', async () => {
    const user = userEvent.setup();
    saveCart([{ id: 'damaged-options-retry', price: 18_000 }]);
    let attempts = 0;
    configureApi(async () => {
      attempts += 1;
      return attempts === 1 ? {} : buildOptions();
    });
    renderCartPage();

    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: /주문하기/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '다시 시도' }));

    await waitFor(() => expect(screen.getByRole('button', { name: /주문하기/ })).toBeEnabled());
    expect(attempts).toBe(2);
  });

  it.each([
    { name: 'zero amount', amount: 0, expectedProgress: '0', expectedRemaining: '₩50,000' },
    {
      name: 'under threshold',
      amount: 20_000,
      expectedProgress: '40',
      expectedRemaining: '₩30,000',
    },
  ])(
    'uses white and black styling for an unmet threshold with $name',
    async ({ amount, expectedProgress, expectedRemaining }) => {
      saveCart([{ id: `unmet-${amount}`, price: amount }]);
      renderCartPage();

      const shippingBanner = await screen.findByRole('region', { name: '무료 배송 혜택' });
      await waitForCartItems(1);

      expect(shippingBanner).toHaveClass('border-text-1', 'bg-text-1');
      expect(shippingBanner).not.toHaveClass('border-success', 'bg-success-tint');
      expect(screen.getByText(`${expectedRemaining} 더 담으면 무료배송!`)).toHaveClass(
        'text-inverse',
      );
      expect(screen.getByText(`₩${amount.toLocaleString('ko-KR')} / ₩50,000`)).toHaveClass(
        'text-inverse-2',
      );
      expect(getShippingProgress()).toHaveAttribute('aria-valuenow', expectedProgress);
      expect(getShippingProgress().firstElementChild).toHaveClass('bg-inverse');
      expect(getShippingProgress().firstElementChild).toHaveClass(
        'motion-safe:transition-[width]',
        'motion-safe:duration-700',
      );
      expect(getShippingProgress()).toHaveClass('bg-text-2');
    },
  );

  it.each([
    { name: 'exactly at the threshold', amount: 50_000 },
    { name: 'above the threshold', amount: 62_000 },
  ])('keeps green styling and caps progress at 100% $name', async ({ amount }) => {
    saveCart([{ id: `met-${amount}`, price: amount }]);
    renderCartPage();

    const shippingBanner = await screen.findByRole('region', { name: '무료 배송 혜택' });
    await waitForCartItems(1);

    expect(shippingBanner).toHaveClass('border-success', 'bg-success-tint');
    expect(screen.getByText('무료 배송 기준을 충족했습니다.')).toHaveClass('text-success');
    expect(screen.getByText(`₩${amount.toLocaleString('ko-KR')} / ₩50,000`)).toHaveClass(
      'text-text-3',
    );
    expect(getShippingProgress()).toHaveAttribute('aria-valuemin', '0');
    expect(getShippingProgress()).toHaveAttribute('aria-valuemax', '100');
    expect(getShippingProgress()).toHaveAttribute('aria-valuenow', '100');
    expect(getShippingProgress().firstElementChild).toHaveClass('bg-success');
    expect(getShippingProgress().firstElementChild).toHaveStyle({ width: '100%' });
  });

  it('treats a zero threshold as met with full progress', async () => {
    saveCart([{ id: 'zero-threshold', price: 0 }]);
    configureApi(buildOptions(0));
    renderCartPage();

    const shippingBanner = await screen.findByRole('region', { name: '무료 배송 혜택' });
    await waitForCartItems(1);

    expect(shippingBanner).toHaveClass('border-success', 'bg-success-tint');
    expect(screen.getByText('무료 배송 기준을 충족했습니다.')).toBeInTheDocument();
    expect(getShippingProgress()).toHaveAttribute('aria-valuenow', '100');
  });

  it('calculates the free shipping amount from selected products only', async () => {
    const user = userEvent.setup();
    saveCart([
      { id: 'selected-product', price: 26_000 },
      { id: 'unselected-product', price: 26_000 },
    ]);
    renderCartPage();
    await waitForCartItems(2);

    const shippingBanner = await screen.findByRole('region', { name: '무료 배송 혜택' });
    expect(shippingBanner).toHaveTextContent('₩52,000 / ₩50,000');
    expect(shippingBanner).toHaveClass('border-success', 'bg-success-tint');
    expect(shippingBanner).toHaveTextContent('무료 배송 기준을 충족했습니다.');

    await user.click(screen.getByRole('checkbox', { name: '상품 unselected-product 선택' }));

    await waitFor(() => expect(shippingBanner).toHaveTextContent('₩26,000 / ₩50,000'));
    expect(shippingBanner).toHaveClass('border-text-1', 'bg-text-1');
    expect(shippingBanner).toHaveTextContent('₩24,000 더 담으면 무료배송!');
    expect(getShippingProgress()).toHaveAttribute('aria-valuenow', '52');

    await user.click(screen.getByRole('checkbox', { name: '상품 unselected-product 선택' }));

    await waitFor(() => expect(shippingBanner).toHaveTextContent('₩52,000 / ₩50,000'));
    expect(shippingBanner).toHaveClass('border-success', 'bg-success-tint');
    expect(shippingBanner).toHaveTextContent('무료 배송 기준을 충족했습니다.');
    expect(getShippingProgress()).toHaveAttribute('aria-valuenow', '100');
  });

  it('does not show a shipping banner while the server cart is loading', async () => {
    saveCart([{ id: 'loading-cart', price: 18_000 }]);
    let resolveCart: (cart: {
      items: Array<Record<string, unknown>>;
      orderableCount: number;
      itemAmount: number;
      shippingFee: number;
      paymentAmount: number;
      totalAmount: number;
    }) => void = () => undefined;
    apiMocks.getCart.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCart = resolve;
        }),
    );
    configureApi(buildOptions());
    const { container } = renderCartPage();

    await waitFor(() => expect(container.querySelector('[aria-busy="true"]')).not.toBeNull());
    expect(screen.queryByRole('region', { name: '무료 배송 혜택' })).not.toBeInTheDocument();
    await waitFor(() => expect(apiMocks.getCart).toHaveBeenCalled());

    resolveCart({
      items: [
        {
          skuId: 100,
          productId: 'loading-cart',
          productName: '상품 loading-cart',
          optionName: '',
          imageUrl: null,
          priceVisible: true,
          price: 18_000,
          quantity: 1,
          amount: 18_000,
          selected: true,
          status: 'ORDERABLE',
        },
      ],
      orderableCount: 1,
      itemAmount: 18_000,
      shippingFee: 3000,
      paymentAmount: 21_000,
      totalAmount: 18_000,
    });
    await waitForCartItems(1);
  });

  it('does not show a shipping banner when cart restoration fails', async () => {
    saveCart([{ id: 'failed-cart', price: 18_000 }]);
    apiMocks.getCart.mockRejectedValue(new Error('장바구니를 불러오지 못했습니다.'));
    renderCartPage();

    await screen.findByText('장바구니를 불러오지 못했습니다');

    expect(screen.queryByRole('region', { name: '무료 배송 혜택' })).not.toBeInTheDocument();
  });

  it('locks cart selection, quantity, deletion, and checkout while an order is pending', async () => {
    const user = userEvent.setup();
    saveCart([{ id: 'pending-cart', price: 18_000, quantity: 2 }]);
    renderCartPage(true);
    await waitForCartItems(1);
    await waitFor(() =>
      expect(screen.getByTestId('pending-order-state')).toHaveTextContent('true'),
    );

    const allCheckbox = screen.getByRole('checkbox', { name: /전체 선택/ });
    const productCheckbox = screen.getByRole('checkbox', { name: '상품 pending-cart 선택' });
    const checkoutButton = screen.getByRole('button', { name: /주문하기/ });
    const removeButton = screen.getByRole('button', { name: '상품 pending-cart 삭제' });
    const quantityGroup = screen.getByRole('group', { name: '상품 pending-cart 수량' });
    const increaseButton = within(quantityGroup).getByRole('button', { name: '수량 늘리기' });

    expect(allCheckbox).toBeDisabled();
    expect(productCheckbox).toBeDisabled();
    expect(checkoutButton).toBeDisabled();
    expect(removeButton).toBeDisabled();
    expect(increaseButton).toBeDisabled();

    await user.click(screen.getByRole('button', { name: '주문 요청 종료' }));

    await waitFor(() =>
      expect(screen.getByTestId('pending-order-state')).toHaveTextContent('false'),
    );
    expect(allCheckbox).toBeEnabled();
    expect(productCheckbox).toBeEnabled();
    expect(checkoutButton).toBeEnabled();
    expect(removeButton).toBeEnabled();
    expect(increaseButton).toBeEnabled();
  });

});
