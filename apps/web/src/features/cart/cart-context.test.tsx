import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@eum/api/errors';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRef, useState, type ReactNode } from 'react';
import type { Product } from '@eum/api/types';
import { queryKeys } from '@eum/api/query-keys';
import { CartLink } from '@/components/cart-link';
import { CheckoutProvider, useCheckout } from '@/features/checkout/checkout-context';
import { CartProvider, useCart } from './cart-context';
import { CART_STORAGE_KEY, parseStoredCart, serializeCart } from './cart-storage';

const cartTestMocks = vi.hoisted(() => ({
  getProductDetailById: vi.fn(),
  getCart: vi.fn(),
  addCartItem: vi.fn(),
  updateCartItem: vi.fn(),
  deleteCartItem: vi.fn(),
  mode: 'mock',
  member: null as null | { id: string },
}));
vi.mock('@/features/auth/member-session', () => ({
  useMemberSession: () => ({ member: cartTestMocks.member, status: 'ready' }),
}));
vi.mock('@/lib/api-config', () => ({ getWebApiConfig: () => ({ mode: cartTestMocks.mode }) }));

vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({
    products: { getDetailById: cartTestMocks.getProductDetailById },
    cart: {
      get: cartTestMocks.getCart,
      add: cartTestMocks.addCartItem,
      update: cartTestMocks.updateCartItem,
      delete: cartTestMocks.deleteCartItem,
    },
  }),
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

const visibleProduct: Product = {
  id: 'p-visible',
  name: '표시 상품',
  brand: '브랜드',
  categoryId: 'cat',
  price: 18000,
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
  shipping: {
    method: '일반 배송',
    estimate: '2~3일',
    fee: 0,
    countryOfOrigin: '대한민국',
    policy: '',
  },
  purchaseNotices: [],
  rating: null,
  reviewCount: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  isFeatured: false,
};
const optionProduct: Product = {
  ...visibleProduct,
  id: 'p-option',
  name: '옵션 상품',
  price: 20000,
  options: [
    {
      id: 'type',
      label: '형태',
      required: true,
      choices: [
        { id: 'wall', label: '벽걸이형', priceDelta: 0 },
        { id: 'stand', label: '스탠드형(신규)', priceDelta: 3000 },
      ],
    },
  ],
};
const hiddenProduct: Product = {
  ...visibleProduct,
  id: 'p-hidden',
  name: '미표시 상품',
  price: null,
  priceVisible: false,
};
const numericSkuProduct: Product = {
  ...visibleProduct,
  skus: [
    {
      id: '123',
      optionLabels: [],
      priceDelta: 0,
      isAvailable: true,
      imageUrl: null,
    },
  ],
};
const otherNumericSkuProduct: Product = {
  ...numericSkuProduct,
  skus: [
    {
      id: '124',
      optionLabels: [],
      priceDelta: 0,
      isAvailable: true,
      imageUrl: null,
    },
  ],
};
function CartProbe() {
  const {
    cartGroups,
    cartTotals,
    totalQuantity,
    addToCart,
    hasRestored,
    restoreError,
    orderCleanupError,
    hasPendingOrderCleanup,
    isOrderPending,
    retryRestore,
    consumeOrderedCartItems,
    changeQuantity,
    removeFromCart,
  } = useCart();
  const checkout = useCheckout();
  const [addResult, setAddResult] = useState<string>('');
  const orderRequestIdRef = useRef<number | null>(null);
  return (
    <div>
      <p data-testid="cart-has-restored">{hasRestored ? '복원 완료' : '복원 중'}</p>
      <p data-testid="cart-restore-error">{restoreError ? '복원 실패' : '복원 정상'}</p>
      <p data-testid="cart-order-cleanup-error">{String(orderCleanupError)}</p>
      <p data-testid="cart-has-pending-cleanup">{String(hasPendingOrderCleanup)}</p>
      <p data-testid="cart-order-pending">{String(isOrderPending)}</p>
      <p data-testid="cart-total-quantity">수량 {totalQuantity}</p>
      <p>합계 {cartTotals.productTotal}</p>
      <p>주문 불가 {cartGroups.unorderableItems.length}</p>
      <output data-testid="cart-unavailable-reasons">
        {JSON.stringify(
          cartGroups.unorderableItems.map(({ cartItem, reason }) => [cartItem.id, reason]),
        )}
      </output>
      <output data-testid="order-pending">{String(checkout.isOrderPending)}</output>
      <CartLink />
      <output data-testid="add-result">{addResult}</output>
      <button
        type="button"
        onClick={() =>
          void addToCart(numericSkuProduct).then((result) => setAddResult(result.status))
        }
      >
        서버 SKU 담기
      </button>
      <button
        type="button"
        onClick={() =>
          void addToCart(otherNumericSkuProduct).then((result) => setAddResult(result.status))
        }
      >
        다른 서버 SKU 담기
      </button>
      <button
        type="button"
        onClick={() =>
          void Promise.all([addToCart(numericSkuProduct), addToCart(numericSkuProduct)]).then(
            (results) => setAddResult(results.map((result) => result.status).join(',')),
          )
        }
      >
        같은 SKU 두 번 담기
      </button>
      <button type="button" onClick={() => addToCart(visibleProduct, 2)}>
        표시 상품 담기
      </button>
      <button type="button" onClick={() => addToCart(hiddenProduct)}>
        미표시 상품 담기
      </button>
      <button type="button" onClick={() => addToCart(visibleProduct, 1, 'blue', '파랑')}>
        파랑 옵션 담기
      </button>
      <button type="button" onClick={() => addToCart(visibleProduct, 1, 'red', '빨강')}>
        빨강 옵션 담기
      </button>
      <button type="button" onClick={() => addToCart(optionProduct, 2, 'wall', '벽걸이형')}>
        옵션 상품 담기
      </button>
      <button
        type="button"
        onClick={() => {
          const requestId = checkout.beginOrderRequest(checkout.checkoutGeneration);
          if (requestId === null) return;
          orderRequestIdRef.current = requestId;
          void addToCart(optionProduct, 1, 'wall', '벽걸이형');
        }}
      >
        주문 시작 후 같은 옵션 상품 담기
      </button>
      <button
        type="button"
        onClick={() => {
          if (orderRequestIdRef.current === null) return;
          checkout.finishOrderRequest(orderRequestIdRef.current);
          orderRequestIdRef.current = null;
        }}
      >
        주문 요청 종료
      </button>
      <button type="button" onClick={() => addToCart(optionProduct, 1, 'wall', '벽걸이형')}>
        같은 옵션 상품 1개 담기
      </button>
      <button type="button" onClick={retryRestore}>
        복원 다시 시도
      </button>
      <button type="button" onClick={() => changeQuantity('server-cart-123', 2)}>
        서버 수량 2로 변경
      </button>
      <button type="button" onClick={() => changeQuantity('server-cart-123', 3)}>
        서버 수량 3으로 변경
      </button>
      <button type="button" onClick={() => removeFromCart(new Set(['server-cart-123']))}>
        서버 상품 삭제
      </button>
      <button
        type="button"
        onClick={() => {
          const requestId = checkout.beginOrderRequest(checkout.checkoutGeneration);
          if (requestId === null) return;
          checkout.finishOrderRequest(requestId);
          consumeOrderedCartItems([{ productId: visibleProduct.id, quantity: 2, optionId: null }]);
        }}
      >
        성공 주문 후 장바구니 정리
      </button>
    </div>
  );
}

const renderCart = (
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  }),
) => {
  return render(
    <QueryClientProvider client={queryClient}>
      <CheckoutProvider>
        <CartProvider>
          <CartProbe />
        </CartProvider>
      </CheckoutProvider>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  cartTestMocks.mode = 'mock';
  cartTestMocks.member = null;
  cartTestMocks.getCart.mockReset();
  cartTestMocks.addCartItem.mockReset();
  cartTestMocks.updateCartItem.mockReset();
  cartTestMocks.deleteCartItem.mockReset();
  window.localStorage.clear();
  window.sessionStorage.clear();
  cartTestMocks.getProductDetailById.mockImplementation(async (productId: string) => {
    if (productId === visibleProduct.id) return visibleProduct;
    if (productId === hiddenProduct.id) return hiddenProduct;
    if (productId === optionProduct.id) return optionProduct;
    throw new ApiError('NOT_FOUND', '상품을 찾을 수 없습니다.');
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CartProvider', () => {
  it('real mode reads the member cart from the server without hydrating the mock localStorage cart', async () => {
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-real' };
    const serverCart = {
      items: [
        {
          skuId: 37,
          productId: 12,
          productName: '서버 장바구니 상품',
          optionName: '기본형',
          imageUrl: null,
          priceVisible: true,
          price: 4100,
          quantity: 2,
          amount: 8200,
          selected: true,
          status: 'ORDERABLE',
        },
      ],
      orderableCount: 1,
      itemAmount: 8200,
      shippingFee: 3000,
      paymentAmount: 11200,
      totalAmount: 8200,
    };
    cartTestMocks.getCart.mockResolvedValue(serverCart);
    window.localStorage.setItem(
      CART_STORAGE_KEY,
      serializeCart([
        { productId: visibleProduct.id, quantity: 8, optionId: null, optionLabel: null },
      ]),
    );

    renderCart();

    await waitFor(() =>
      expect(screen.getByTestId('cart-total-quantity')).toHaveTextContent('수량 2'),
    );
    expect(cartTestMocks.getCart).toHaveBeenCalledTimes(1);
    expect(cartTestMocks.getProductDetailById).not.toHaveBeenCalled();
    expect(parseStoredCart(window.localStorage.getItem(CART_STORAGE_KEY))).toEqual([
      { productId: visibleProduct.id, quantity: 8, optionId: null, optionLabel: null },
    ]);
  });

  it('waits for the real add response and coalesces repeated in-flight adds for one SKU', async () => {
    const user = userEvent.setup();
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-real' };
    cartTestMocks.getCart.mockResolvedValue({
      items: [],
      orderableCount: 0,
      itemAmount: 0,
      shippingFee: 0,
      paymentAmount: 0,
      totalAmount: 0,
    });
    const addedCart = {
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
          selected: true,
          status: 'ORDERABLE' as const,
        },
      ],
      orderableCount: 1,
      itemAmount: 10_000,
      shippingFee: 0,
      paymentAmount: 10_000,
      totalAmount: 10_000,
    };
    let resolveAdd: (() => void) | undefined;
    cartTestMocks.addCartItem.mockImplementation(
      () =>
        new Promise<unknown>((resolve) => {
          resolveAdd = () => resolve(addedCart);
        }),
    );
    renderCart();
    await screen.findByText('복원 완료');

    const addButton = screen.getByRole('button', { name: '서버 SKU 담기' });
    await user.click(addButton);
    await user.click(addButton);
    await waitFor(() => expect(cartTestMocks.addCartItem).toHaveBeenCalledTimes(1));
    expect(cartTestMocks.addCartItem).toHaveBeenCalledWith(
      { skuId: 123, quantity: 1 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(screen.getByTestId('add-result')).toBeEmptyDOMElement();

    await act(async () => resolveAdd?.());
    await waitFor(() => expect(screen.getByTestId('add-result')).toHaveTextContent('added'));
  });

  it('keeps simultaneous adds for different SKUs of one product as separate requests', async () => {
    const user = userEvent.setup();
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-different-skus' };
    cartTestMocks.getCart.mockResolvedValue({
      items: [],
      orderableCount: 0,
      itemAmount: 0,
      shippingFee: 0,
      paymentAmount: 0,
      totalAmount: 0,
    });
    const resolveAdds = new Map<number, (cart: unknown) => void>();
    cartTestMocks.addCartItem.mockImplementation(
      ({ skuId }: { skuId: number }) =>
        new Promise<unknown>((resolve) => resolveAdds.set(skuId, resolve)),
    );
    renderCart();
    await screen.findByText('복원 완료');

    await user.click(screen.getByRole('button', { name: '서버 SKU 담기' }));
    await user.click(screen.getByRole('button', { name: '다른 서버 SKU 담기' }));
    await waitFor(() => expect(cartTestMocks.addCartItem).toHaveBeenCalledTimes(2));
    expect(cartTestMocks.addCartItem).toHaveBeenNthCalledWith(
      1,
      { skuId: 123, quantity: 1 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(cartTestMocks.addCartItem).toHaveBeenNthCalledWith(
      2,
      { skuId: 124, quantity: 1 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    const makeAddedCart = (skuId: number) => ({
      items: [
        {
          skuId,
          productId: 1,
          productName: '서버 상품',
          optionName: '',
          imageUrl: null,
          priceVisible: true,
          price: 10_000,
          quantity: 1,
          amount: 10_000,
          selected: true,
          status: 'ORDERABLE' as const,
        },
      ],
      orderableCount: 1,
      itemAmount: 10_000,
      shippingFee: 0,
      paymentAmount: 10_000,
      totalAmount: 10_000,
    });
    await act(async () => {
      resolveAdds.get(123)?.(makeAddedCart(123));
      resolveAdds.get(124)?.(makeAddedCart(124));
    });
    await waitFor(() => expect(screen.getByTestId('add-result')).toHaveTextContent('added'));
  });

  it('coalesces simultaneous adds for the same SKU', async () => {
    const user = userEvent.setup();
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-same-sku' };
    cartTestMocks.getCart.mockResolvedValue({
      items: [],
      orderableCount: 0,
      itemAmount: 0,
      shippingFee: 0,
      paymentAmount: 0,
      totalAmount: 0,
    });
    let resolveAdd: ((cart: unknown) => void) | undefined;
    cartTestMocks.addCartItem.mockImplementation(
      () => new Promise<unknown>((resolve) => (resolveAdd = resolve)),
    );
    renderCart();
    await screen.findByText('복원 완료');

    await user.click(screen.getByRole('button', { name: '같은 SKU 두 번 담기' }));
    await waitFor(() => expect(cartTestMocks.addCartItem).toHaveBeenCalledTimes(1));
    expect(cartTestMocks.addCartItem).toHaveBeenCalledWith(
      { skuId: 123, quantity: 1 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    await act(async () =>
      resolveAdd?.({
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
            selected: true,
            status: 'ORDERABLE',
          },
        ],
        orderableCount: 1,
        itemAmount: 10_000,
        shippingFee: 0,
        paymentAmount: 10_000,
        totalAmount: 10_000,
      }),
    );
    await waitFor(() => expect(screen.getByTestId('add-result')).toHaveTextContent('added,added'));
  });

  it('removes the previous member cart query when the session changes', async () => {
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-before' };
    cartTestMocks.getCart.mockResolvedValue({
      items: [],
      orderableCount: 0,
      itemAmount: 0,
      shippingFee: 0,
      paymentAmount: 0,
      totalAmount: 0,
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(queryKeys.cart.byMember('member-before'), {
      items: [],
      orderableCount: 0,
      itemAmount: 0,
      shippingFee: 0,
      paymentAmount: 0,
      totalAmount: 0,
    });
    const view = renderCart(queryClient);
    await screen.findByText('복원 완료');

    cartTestMocks.member = { id: 'member-after' };
    view.rerender(
      <QueryClientProvider client={queryClient}>
        <CheckoutProvider>
          <CartProvider>
            <CartProbe />
          </CartProvider>
        </CheckoutProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(queryClient.getQueryData(queryKeys.cart.byMember('member-before'))).toBeUndefined(),
    );
  });

  it('refetches after an uncertain add response and does not recommend an unsafe retry', async () => {
    const user = userEvent.setup();
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-network-refetch' };
    cartTestMocks.getCart.mockResolvedValue({
      items: [],
      orderableCount: 0,
      itemAmount: 0,
      shippingFee: 0,
      paymentAmount: 0,
      totalAmount: 0,
    });
    cartTestMocks.addCartItem.mockRejectedValue(new ApiError('NETWORK', 'offline'));
    renderCart();
    await screen.findByText('복원 완료');

    await user.click(screen.getByRole('button', { name: '서버 SKU 담기' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '장바구니 반영 여부를 확인하지 못했습니다. 장바구니를 다시 불러와 확인해 주세요.',
    );
    expect(screen.getByTestId('add-result')).toHaveTextContent('unknown');
    expect(cartTestMocks.getCart).toHaveBeenCalledTimes(2);
  });

  it('locks an unknown SKU add for that member until a cart read succeeds', async () => {
    const user = userEvent.setup();
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-lock-specific' };
    cartTestMocks.getCart
      .mockResolvedValueOnce({
        items: [],
        orderableCount: 0,
        itemAmount: 0,
        shippingFee: 0,
        paymentAmount: 0,
        totalAmount: 0,
      })
      .mockRejectedValueOnce(new ApiError('NETWORK', 'offline'));
    cartTestMocks.addCartItem.mockRejectedValue(new ApiError('NETWORK', 'offline'));
    renderCart();
    await screen.findByText('복원 완료');

    await user.click(screen.getByRole('button', { name: '서버 SKU 담기' }));
    await waitFor(() => expect(screen.getByTestId('add-result')).toHaveTextContent('unknown'));
    await user.click(screen.getByRole('button', { name: '서버 SKU 담기' }));

    expect(cartTestMocks.addCartItem).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem('eum.cart.unknown-add-skus.v1:member-lock-specific')).toBe(
      JSON.stringify([{ skuId: 123, baselineQuantity: 0, expectedQuantity: 1 }]),
    );
  });

  it('clears a prewritten marker after a confirmed rejection and permits a safe retry', async () => {
    const user = userEvent.setup();
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-confirm-rejection' };
    cartTestMocks.getCart.mockResolvedValue({
      items: [],
      orderableCount: 0,
      itemAmount: 0,
      shippingFee: 0,
      paymentAmount: 0,
      totalAmount: 0,
    });
    const addedCart = {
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
          selected: true,
          status: 'ORDERABLE' as const,
        },
      ],
      orderableCount: 1,
      itemAmount: 10_000,
      shippingFee: 0,
      paymentAmount: 10_000,
      totalAmount: 10_000,
    };
    cartTestMocks.addCartItem
      .mockRejectedValueOnce(new ApiError('VALIDATION', 'invalid'))
      .mockResolvedValue(addedCart);
    renderCart();
    await screen.findByText('복원 완료');
    const addButton = screen.getByRole('button', { name: '서버 SKU 담기' });

    await user.click(addButton);
    await waitFor(() => expect(screen.getByTestId('add-result')).toHaveTextContent('rejected'));
    expect(
      window.localStorage.getItem('eum.cart.unknown-add-skus.v1:member-confirm-rejection'),
    ).toBeNull();

    await user.click(addButton);
    await waitFor(() => expect(screen.getByTestId('add-result')).toHaveTextContent('added'));
    expect(cartTestMocks.addCartItem).toHaveBeenCalledTimes(2);
  });

  it('clears an add marker only after a cart GET observes the expected quantity', async () => {
    const user = userEvent.setup();
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-success-reconcile' };
    const emptyCart = {
      items: [],
      orderableCount: 0,
      itemAmount: 0,
      shippingFee: 0,
      paymentAmount: 0,
      totalAmount: 0,
    };
    const cartWithAddedSku = {
      ...emptyCart,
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
          selected: true,
          status: 'ORDERABLE' as const,
        },
      ],
      orderableCount: 1,
      itemAmount: 10_000,
      paymentAmount: 10_000,
      totalAmount: 10_000,
    };
    cartTestMocks.getCart.mockResolvedValue(emptyCart);
    cartTestMocks.addCartItem.mockResolvedValue(cartWithAddedSku);
    renderCart();
    await screen.findByText('복원 완료');

    await user.click(screen.getByRole('button', { name: '서버 SKU 담기' }));

    await waitFor(() => expect(screen.getByTestId('add-result')).toHaveTextContent('added'));
    expect(
      window.localStorage.getItem('eum.cart.unknown-add-skus.v1:member-success-reconcile'),
    ).toBeNull();
    expect(cartTestMocks.getCart).toHaveBeenCalledTimes(1);
  });

  it('does not announce success when add response and follow-up cart GET cannot confirm quantity', async () => {
    const user = userEvent.setup();
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-unconfirmed-post' };
    const emptyCart = {
      items: [],
      orderableCount: 0,
      itemAmount: 0,
      shippingFee: 0,
      paymentAmount: 0,
      totalAmount: 0,
    };
    cartTestMocks.getCart
      .mockResolvedValueOnce(emptyCart)
      .mockRejectedValueOnce(new ApiError('NETWORK', 'offline'));
    cartTestMocks.addCartItem.mockResolvedValue(emptyCart);
    renderCart();
    await screen.findByText('복원 완료');

    await user.click(screen.getByRole('button', { name: '서버 SKU 담기' }));

    await waitFor(() => expect(screen.getByTestId('add-result')).toHaveTextContent('unknown'));
    expect(
      window.localStorage.getItem('eum.cart.unknown-add-skus.v1:member-unconfirmed-post'),
    ).toBe(JSON.stringify([{ skuId: 123, baselineQuantity: 0, expectedQuantity: 1 }]));
  });

  it('keeps the captured member marker when logout aborts an in-flight add', async () => {
    const user = userEvent.setup();
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-abort-a' };
    cartTestMocks.getCart.mockResolvedValue({
      items: [],
      orderableCount: 0,
      itemAmount: 0,
      shippingFee: 0,
      paymentAmount: 0,
      totalAmount: 0,
    });
    cartTestMocks.addCartItem.mockImplementation(
      (_body: unknown, { signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const renderMemberCart = () => (
      <QueryClientProvider client={queryClient}>
        <CheckoutProvider>
          <CartProvider>
            <CartProbe />
          </CartProvider>
        </CheckoutProvider>
      </QueryClientProvider>
    );
    const view = render(renderMemberCart());
    await screen.findByText('복원 완료');
    await user.click(screen.getByRole('button', { name: '서버 SKU 담기' }));
    await waitFor(() => expect(cartTestMocks.addCartItem).toHaveBeenCalledTimes(1));

    cartTestMocks.member = { id: 'member-abort-b' };
    view.rerender(renderMemberCart());
    await waitFor(() =>
      expect(window.localStorage.getItem('eum.cart.unknown-add-skus.v1:member-abort-a')).toBe(
        JSON.stringify([{ skuId: 123, baselineQuantity: 0, expectedQuantity: 1 }]),
      ),
    );

    cartTestMocks.member = { id: 'member-abort-a' };
    view.rerender(renderMemberCart());
    await screen.findByText('복원 완료');
    await user.click(screen.getByRole('button', { name: '서버 SKU 담기' }));

    expect(cartTestMocks.addCartItem).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('add-result')).toHaveTextContent('unknown');
  });

  it('coalesces rapid quantity and delete requests for a member SKU', async () => {
    const user = userEvent.setup();
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-real' };
    cartTestMocks.getCart.mockResolvedValue({
      items: [
        {
          skuId: 123,
          productId: 12,
          productName: '서버 상품',
          optionName: '',
          imageUrl: null,
          priceVisible: true,
          price: 10_000,
          quantity: 1,
          amount: 10_000,
          selected: true,
          status: 'ORDERABLE',
        },
      ],
      orderableCount: 1,
      itemAmount: 10_000,
      shippingFee: 0,
      paymentAmount: 10_000,
      totalAmount: 10_000,
    });
    let resolveUpdate: (() => void) | undefined;
    let resolveDelete: (() => void) | undefined;
    cartTestMocks.updateCartItem.mockImplementation(
      () => new Promise<void>((resolve) => (resolveUpdate = resolve)),
    );
    cartTestMocks.deleteCartItem.mockImplementation(
      () => new Promise<void>((resolve) => (resolveDelete = resolve)),
    );
    renderCart();
    await screen.findByText('복원 완료');

    await user.click(screen.getByRole('button', { name: '서버 수량 2로 변경' }));
    await user.click(screen.getByRole('button', { name: '서버 수량 3으로 변경' }));
    expect(cartTestMocks.updateCartItem).toHaveBeenCalledTimes(1);
    await act(async () => resolveUpdate?.());
    await waitFor(() => expect(cartTestMocks.updateCartItem).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: '서버 상품 삭제' }));
    await user.click(screen.getByRole('button', { name: '서버 상품 삭제' }));
    expect(cartTestMocks.deleteCartItem).toHaveBeenCalledTimes(1);
    await act(async () => resolveDelete?.());
  });

  it('keeps remote cart statuses out of the orderable group and preserves hidden-price inquiry state', async () => {
    cartTestMocks.mode = 'real';
    cartTestMocks.member = { id: 'member-real' };
    cartTestMocks.getCart.mockResolvedValue({
      items: [
        {
          skuId: 37,
          productId: 12,
          productName: '판매 상품',
          optionName: '',
          imageUrl: null,
          priceVisible: true,
          price: 4100,
          quantity: 1,
          amount: 4100,
          selected: true,
          status: 'ORDERABLE',
        },
        {
          skuId: 38,
          productId: 13,
          productName: '판매 종료 상품',
          optionName: '',
          imageUrl: null,
          priceVisible: true,
          price: 4200,
          quantity: 1,
          amount: 4200,
          selected: true,
          status: 'NOT_ON_SALE',
        },
        {
          skuId: 39,
          productId: 14,
          productName: '품절 상품',
          optionName: '',
          imageUrl: null,
          priceVisible: true,
          price: 4300,
          quantity: 1,
          amount: 4300,
          selected: true,
          status: 'OUT_OF_STOCK',
        },
        {
          skuId: 40,
          productId: 15,
          productName: '가격 미표시 상품',
          optionName: '',
          imageUrl: null,
          priceVisible: false,
          price: null,
          quantity: 1,
          amount: null,
          selected: true,
          status: 'PRICE_HIDDEN',
        },
      ],
      orderableCount: 1,
      itemAmount: 4100,
      shippingFee: 0,
      paymentAmount: 4100,
      totalAmount: 4100,
    });
    renderCart();

    await waitFor(() =>
      expect(screen.getByTestId('cart-total-quantity')).toHaveTextContent('수량 4'),
    );

    expect(screen.getByText('주문 불가 3')).toBeInTheDocument();
    expect(screen.getByTestId('cart-unavailable-reasons')).toHaveTextContent(
      JSON.stringify([
        ['server-cart-38', 'soldOut'],
        ['server-cart-39', 'soldOut'],
        ['server-cart-40', 'priceHidden'],
      ]),
    );
  });
});
