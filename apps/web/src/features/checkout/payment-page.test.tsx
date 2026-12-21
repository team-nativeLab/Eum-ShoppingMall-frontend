import type {
  Address,
  CheckoutOptions,
  Coupon,
  Member,
  OrderReceipt,
  Product,
  ProductDetailItem,
  ServerCart,
  OrderPreview,
  OrderPreviewCoupon,
  OrderPreviewInput,
} from '@eum/api/types';
import type { MockApiConfig } from '@eum/api/config';
import { ApiError } from '@eum/api/errors';
import { createMockApi } from '@eum/api/testing/mock-api';
import type { ShopApi } from '@eum/api/shop-api';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { MemberSessionProvider, useMemberSession } from '@/features/auth/member-session';
import { CartProvider, useCart } from '@/features/cart/cart-context';
import { getShopApi } from '@/lib/shop-api';
import { CART_STORAGE_KEY, parseStoredCart, serializeCart } from '@/features/cart/cart-storage';
import { queryKeys } from '@eum/api/query-keys';
import {
  ACCEPTED_ORDER_NOTICE_STORAGE_PREFIX,
  acceptedOrderNoticeStorageKey,
} from './accepted-order-notice';
import type * as CheckoutContextModule from './checkout-context';
import { CheckoutProvider, useCheckout } from './checkout-context';
import {
  CHECKOUT_SELECTION_STORAGE_KEY,
  parseCheckoutSelection,
} from './checkout-selection-storage';
import {
  ORDER_RECORD_STORAGE_PREFIX,
  ORDER_REQUEST_TIMEOUT_MS,
  orderRetryStorageKey,
  readUnconfirmedOrderState,
  resetOrderRetryMemoryForTests,
} from './order-idempotency-storage';
import { PaymentPageView } from './payment-page';
import { ShippingPageView } from './shipping-page';
import { useRemoteAreaQuery } from './use-checkout-queries';

type CheckoutOrderInput = Parameters<ShopApi['orders']['createFromCheckout']>[0];
type CheckoutOrderOptions = Parameters<ShopApi['orders']['createFromCheckout']>[2];
type CheckoutOrderHandler = (
  input: CheckoutOrderInput,
  idempotencyKey: string,
  options?: CheckoutOrderOptions,
) => Promise<OrderReceipt>;

const apiMocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getShopApi: vi.fn(),
  routerPush: vi.fn(),
}));

vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));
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
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: apiMocks.routerPush }) }));

// 주문 진행 중 화면을 벗어난 경우(stale 접수)는 UI로 만들기 어려워, 테스트에서만 현재 여부를 강제합니다.
const checkoutTestOverrides = vi.hoisted(() => ({ forceStaleOrderRequest: false }));
vi.mock('./checkout-context', async (importOriginal) => {
  const actual = await importOriginal<typeof CheckoutContextModule>();
  return {
    ...actual,
    useCheckout: () => {
      const checkout = actual.useCheckout();
      return checkoutTestOverrides.forceStaleOrderRequest
        ? { ...checkout, isOrderRequestCurrent: () => false }
        : checkout;
    },
  };
});

const product: Product = {
  id: '1',
  name: '테스트 상품',
  brand: '테스트 브랜드',
  categoryId: 'test-category',
  price: 18_000,
  listPrice: null,
  priceVisible: true,
  stockStatus: 'inStock',
  thumbnailUrl: null,
  summary: '',
  modelName: null,
  images: [],
  options: [],
  skus: [
    {
      id: '123',
      optionLabels: [],
      priceDelta: 0,
      isAvailable: true,
      imageUrl: null,
    },
  ],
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

const productWithOption: Product = {
  ...product,
  id: '2',
  skus: [
    {
      id: '123',
      optionLabels: ['사이즈: M'],
      priceDelta: 0,
      isAvailable: true,
      imageUrl: null,
    },
  ],
  options: [
    {
      id: 'size',
      label: '사이즈',
      required: true,
      choices: [{ id: 'm', label: 'M', priceDelta: 0 }],
    },
  ],
};

const member: Member = {
  id: 'payment-test-member',
  email: 'member@example.test',
  name: '테스트 회원',
  phone: '01012345678',
  joinedAt: '2026-10-16T00:00:00.000Z',
  pointBalance: 0,
};

const shippingAddress: Address = {
  id: 'payment-test-address',
  label: '집',
  recipientName: member.name,
  phone: member.phone,
  postalCode: '12345',
  address1: '테스트 주소',
  address2: '',
  isDefault: true,
};

const checkoutOptions: CheckoutOptions = {
  freeShippingThreshold: 50_000,
  shippingFee: 3000,
  deliveryRequests: [],
  shippingMethods: [{ id: 'standard', label: '일반 배송', description: '2~3일' }],
  paymentMethods: [{ id: 'bankTransfer', label: '계좌 이체' }],
};

const receipt: OrderReceipt = {
  orderNumber: 'ORDER-PAYMENT-TEST',
  productTotal: 18_000,
  discountTotal: 0,
  shippingFee: 3000,
  pointsUsed: 0,
  paymentTotal: 21_000,
};

const serverCart: ServerCart = {
  items: [
    {
      skuId: 123,
      productId: 1,
      productName: product.name,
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
  totalAmount: 21_000,
};

const orderPreview: OrderPreview = {
  itemAmount: 18_000,
  discountAmount: 0,
  shippingFee: 3000,
  remoteAreaFee: 0,
  pointsUsed: 0,
  totalAmount: 21_000,
  pointBalance: 0,
  maxUsablePoints: 0,
  couponDiscountAmount: 0,
  businessDiscountAmount: 0,
  firstPurchaseDiscountAmount: 0,
  availableCoupons: [],
  couponWithPointsAllowed: true,
  productAndOrderCouponAllowed: true,
};

const orderCoupon: OrderPreviewCoupon = {
  memberCouponId: 11,
  couponId: 1,
  name: '테스트 쿠폰',
  couponType: 'ORDER',
  discountType: 'AMOUNT',
  discountValue: 1000,
  minOrderAmount: 0,
  maxDiscountAmount: null,
  expectedDiscountAmount: 1000,
  expiresAt: '2027-12-31T23:59:59+09:00',
  applicable: true,
  unavailableReason: null,
  applicableSkuIds: [123],
};

const PAYMENT_INTEGRATION_NOTICE = '결제 수단 선택과 승인은 결제 연동 후 진행할 수 있습니다.';

const productById = new Map([
  [product.id, product],
  [productWithOption.id, productWithOption],
]);
let activeServerCart = serverCart;

function configureApi({
  getOptions = async () => checkoutOptions,
  listCoupons = async () => [],
  listCheckoutAvailable = async () => [],
  productResponses,
  listAddresses = async () => [shippingAddress],
  previewOrder = async () => orderPreview,
  createFromCheckout = vi.fn(
    async (_input: CheckoutOrderInput, _idempotencyKey: string, _options?: CheckoutOrderOptions) =>
      receipt,
  ),
}: {
  getOptions?: () => Promise<CheckoutOptions>;
  listCoupons?: () => Promise<Coupon[]>;
  listCheckoutAvailable?: () => Promise<Coupon[]>;
  productResponses?: ReadonlyMap<string, Product>;
  listAddresses?: () => Promise<Address[]>;
  previewOrder?: (input?: OrderPreviewInput) => Promise<OrderPreview>;
  createFromCheckout?: ShopApi['orders']['createFromCheckout'];
} = {}) {
  const resolvedProductResponses = new Map(productById);
  productResponses?.forEach((response, productId) => {
    resolvedProductResponses.set(productId, response);
  });
  const shopApi = {
    cart: { get: async () => activeServerCart },
    checkout: { getOptions, preview: previewOrder },
    coupons: { list: listCoupons, listCheckoutAvailable },
    orders: { create: vi.fn(async () => receipt), createFromCheckout },
    addresses: { list: listAddresses },
    products: {
      getDetailById: async (productId: string): Promise<ProductDetailItem> => {
        const foundProduct = resolvedProductResponses.get(productId);
        if (!foundProduct) throw new Error(`Unknown product: ${productId}`);
        return foundProduct;
      },
    },
  } as unknown as ShopApi;
  vi.mocked(getShopApi).mockResolvedValue(shopApi);
  return createFromCheckout as Mock<CheckoutOrderHandler>;
}

function CheckoutTestHarness({ includeShippingPage = false }: { includeShippingPage?: boolean }) {
  const { refreshMember } = useMemberSession();
  const checkout = useCheckout();
  const { totalQuantity } = useCart();
  const didSetShippingAddress = useRef(false);

  useEffect(() => {
    if (!checkout.isSelectionReady || didSetShippingAddress.current) return;
    didSetShippingAddress.current = true;
    checkout.setShipping(shippingAddress, 'none');
  }, [checkout]);

  return (
    <>
      <PaymentPageView />
      {includeShippingPage ? <ShippingPageView /> : null}
      <CheckoutStateObserver />
      <output data-testid="cart-total-quantity">{totalQuantity}</output>
      <button type="button" onClick={() => checkout.setCartSelection(['cart-new-selection'])}>
        테스트용 주문 선택 변경
      </button>
      <button
        type="button"
        onClick={() =>
          checkout.setShipping({ ...shippingAddress, address1: '변경된 테스트 주소' }, 'door')
        }
      >
        테스트용 배송지 변경
      </button>
      <button type="button" onClick={() => checkout.setShipping(shippingAddress, 'none')}>
        테스트용 원래 배송지 복귀
      </button>
      <button type="button" onClick={() => void refreshMember()}>
        테스트용 회원 세션 갱신
      </button>
    </>
  );
}

function CheckoutStateObserver() {
  const checkout = useCheckout();
  return (
    <>
      <output data-testid="completed-shipping-address">
        {checkout.receipt?.shippingAddress.address1 ?? ''}
      </output>
      <output data-testid="order-pending">{String(checkout.isOrderPending)}</output>
    </>
  );
}

function RemoteAreaQueryLogoutHarness() {
  const { setMember } = useMemberSession();
  const [isEnabled, setIsEnabled] = useState(false);
  useRemoteAreaQuery('12345', isEnabled);

  return (
    <button
      type="button"
      onClick={() => {
        setMember(null);
        setIsEnabled(true);
      }}
    >
      로그아웃 후 원격지역 조회 활성화
    </button>
  );
}

function renderPaymentPage(includeShippingPage = false) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemberSessionProvider>
        <CheckoutProvider>
          <CartProvider>
            <CheckoutTestHarness includeShippingPage={includeShippingPage} />
          </CartProvider>
        </CheckoutProvider>
      </MemberSessionProvider>
    </QueryClientProvider>,
  );
}

async function expectPaymentIntegrationNotice() {
  expect(await screen.findByText(PAYMENT_INTEGRATION_NOTICE)).toBeInTheDocument();
  expect(
    screen.queryByRole('radio', { name: /계좌 이체|가상계좌|신용카드/ }),
  ).not.toBeInTheDocument();
}

function saveServerCartSelection(quantity = 1) {
  const itemAmount = 18_000 * quantity;
  activeServerCart = {
    ...serverCart,
    items: serverCart.items.map((item) => ({
      ...item,
      quantity,
      amount: item.price === null ? null : item.price * quantity,
    })),
    itemAmount,
    paymentAmount: itemAmount + serverCart.shippingFee,
    totalAmount: itemAmount + serverCart.shippingFee,
  };
  window.sessionStorage.setItem(
    CHECKOUT_SELECTION_STORAGE_KEY,
    JSON.stringify({
      version: 1,
      cartItemIds: [`server-cart-${serverCart.items[0]?.skuId}`],
      selectionMode: 'explicit',
      checkoutStarted: true,
    }),
  );
}

function savePaymentCart(quantity = 1) {
  saveServerCartSelection(quantity);
  window.localStorage.setItem(
    CART_STORAGE_KEY,
    serializeCart([{ productId: product.id, quantity, optionId: null, optionLabel: null }]),
  );
}

function saveServerPaymentCart() {
  saveServerCartSelection();
}

function saveDirectPaymentIntent() {
  window.localStorage.setItem(
    CART_STORAGE_KEY,
    serializeCart([
      {
        productId: productWithOption.id,
        quantity: 3,
        optionId: 'size:m',
        optionLabel: '사이즈: M',
      },
    ]),
  );
  window.sessionStorage.setItem(
    CHECKOUT_SELECTION_STORAGE_KEY,
    JSON.stringify({
      version: 2,
      cartItemIds: [`cart-${productWithOption.id}-size:m`],
      directLines: [{ productId: productWithOption.id, optionId: 'size:m', quantity: 2 }],
      selectionMode: 'explicit',
      selectionSource: 'direct',
      checkoutStarted: true,
    }),
  );
}

beforeEach(() => {
  activeServerCart = serverCart;
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetOrderRetryMemoryForTests();
  apiMocks.getCurrentUser.mockResolvedValue(member);
  configureApi();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('PaymentPageView', () => {
  it('비회원 결제 시 개인정보를 숨기고 로그인으로 안내합니다', async () => {
    savePaymentCart();
    apiMocks.getCurrentUser.mockResolvedValue(null);
    renderPaymentPage(true);

    expect(
      await screen.findByText(
        '쿠폰·적립금·주문자 정보 확인과 주문 접수는 로그인 후 이용할 수 있습니다.',
      ),
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: '로그인' })
        .some(
          (loginLink) => loginLink.getAttribute('href') === '/login?redirect=%2Fcheckout%2Fpayment',
        ),
    ).toBe(true);
    expect(screen.queryByText(member.name)).not.toBeInTheDocument();
    expect(screen.queryByText('테스트 주소')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /주문 접수하기/ })).not.toBeInTheDocument();
  });

  it('real preview가 실패하면 요약 금액을 로컬 계산으로 대신하지 않고 주문을 막습니다', async () => {
    saveServerPaymentCart();
    configureApi({
      previewOrder: async () => {
        throw new ApiError('NETWORK', 'offline');
      },
    });
    renderPaymentPage();

    await screen.findByText('주문 금액을 확인하지 못했습니다.');
    const summary = screen.getByRole('complementary');
    expect(within(summary).getAllByText('확인 필요').length).toBeGreaterThan(0);
    expect(within(summary).getByRole('button', { name: '주문 접수하기 (1)' })).toBeDisabled();
  });

  it('회원 전환 후 마운트된 배송 입력에 이전 회원 정보가 남지 않습니다', async () => {
    const user = userEvent.setup();
    saveServerPaymentCart();
    const memberBAddress: Address = {
      ...shippingAddress,
      id: 'member-b-address',
      recipientName: '회원 B',
      phone: '01000000000',
      address1: '회원 B 주소',
    };
    const listAddresses = vi
      .fn<() => Promise<Address[]>>()
      .mockResolvedValueOnce([shippingAddress])
      .mockResolvedValue([memberBAddress]);
    configureApi({ listAddresses });
    apiMocks.getCurrentUser
      .mockResolvedValueOnce(member)
      .mockResolvedValueOnce({ ...member, id: 'member-b', name: '회원 B' });
    renderPaymentPage(true);
    await screen.findByText(/주문 상품 \(1\)/);
    await user.click(screen.getByRole('button', { name: '변경' }));
    await user.click(screen.getByRole('button', { name: '새 배송지 직접 입력' }));
    const recipient = screen.getByLabelText('받는 분');
    await user.clear(recipient);
    await user.type(recipient, '회원 A 이름');

    await user.click(screen.getByRole('button', { name: '테스트용 회원 세션 갱신' }));

    await waitFor(() => {
      expect(screen.queryByText('회원 A 이름')).not.toBeInTheDocument();
      expect(screen.queryByText('테스트 주소')).not.toBeInTheDocument();
      expect(screen.queryByText(member.phone)).not.toBeInTheDocument();
    });
  });

  it('로그아웃 직후 이전 우편번호를 포함한 shipping-policy 요청을 보내지 않습니다', async () => {
    const user = userEvent.setup();
    const getRemoteArea = vi.fn(async () => ({ zipCode: '12345', area: 'NONE', extraFee: 0 }));
    vi.mocked(getShopApi).mockResolvedValue({
      shippingPolicy: { getRemoteArea },
    } as unknown as ShopApi);
    apiMocks.getCurrentUser.mockResolvedValue(member);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemberSessionProvider>
          <RemoteAreaQueryLogoutHarness />
        </MemberSessionProvider>
      </QueryClientProvider>,
    );

    await screen.findByRole('button', { name: '로그아웃 후 원격지역 조회 활성화' });
    await user.click(screen.getByRole('button', { name: '로그아웃 후 원격지역 조회 활성화' }));

    expect(getRemoteArea).not.toHaveBeenCalled();
  });

  it('real 모드에서 비활성 쿠폰 조회의 pending 상태가 결제 화면을 막지 않습니다', async () => {
    saveServerPaymentCart();
    renderPaymentPage();

    await waitFor(() => expect(document.querySelector('[aria-busy="true"]')).toBeNull());
  });

  it('회원 포인트 잔액이 없으면 입력과 전액 사용을 막고 0포인트로 주문한다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = configureApi();
    apiMocks.getCurrentUser.mockResolvedValue({
      id: 'real-buyer',
      email: 'buyer@example.test',
      name: '실제 구매자',
      phone: null,
    });
    savePaymentCart();
    renderPaymentPage();

    const pointsInput = await screen.findByRole('spinbutton', { name: '적립금' });
    expect(pointsInput).toBeDisabled();
    expect(screen.getByText('적립금 정보가 제공되지 않아 사용할 수 없습니다.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '전액 사용' })).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));
    await waitFor(() =>
      expect(createFromCheckout).toHaveBeenCalledWith(
        expect.objectContaining({ pointsToUse: 0 }),
        expect.anything(),
        expect.anything(),
      ),
    );
  });

  it('접수 확인이 필요한 주문은 다시 제출해도 중복 전송하지 않는다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi
      .fn<CheckoutOrderHandler>()
      .mockRejectedValueOnce(new Error('Order creation failed'))
      .mockResolvedValueOnce(receipt);
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '접수 여부를 확인할 주문이 있습니다. 주문 내역에서 먼저 확인해 주세요',
    );
    expect(createFromCheckout).toHaveBeenCalledTimes(1);
    expect(apiMocks.routerPush).not.toHaveBeenCalled();
  });

  it('서버로 가는 배송지 값이 바뀌면 새 Idempotency-Key를 쓴다', async () => {
    const user = userEvent.setup();
    // 접수 여부가 불명확한 실패 뒤에는 배송지 변경이 차단되므로(N1), 요청을 보내기 전 클라이언트 검증으로 확정 거절된 실패로 시작합니다.
    const createFromCheckout = vi
      .fn<CheckoutOrderHandler>()
      .mockRejectedValueOnce(new ApiError('VALIDATION', '입력값을 확인해 주세요.'))
      .mockResolvedValueOnce(receipt);
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: '테스트용 배송지 변경' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    await waitFor(() => expect(apiMocks.routerPush).toHaveBeenCalledWith('/checkout/complete'));
    const firstKey = createFromCheckout.mock.calls[0]?.[1];
    const secondKey = createFromCheckout.mock.calls[1]?.[1];
    expect(firstKey).toEqual(expect.any(String));
    expect(secondKey).toEqual(expect.any(String));
    expect(secondKey).not.toBe(firstKey);
  });

  it('배송 요청은 옵션 id 대신 문구로 주문 입력에 담는다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => receipt);
    configureApi({
      getOptions: async () => ({
        ...checkoutOptions,
        deliveryRequests: [{ id: 'door', label: '문 앞에 놓아 주세요' }],
      }),
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('button', { name: '테스트용 배송지 변경' }));
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(1));
    expect(createFromCheckout.mock.calls[0]?.[0]).toMatchObject({
      delivery: { deliveryRequest: '문 앞에 놓아 주세요' },
    });
  });

  it('Idempotency-Key 생성이 실패하면 주문 중 상태를 풀고 주문 실패를 보여 준다', async () => {
    const user = userEvent.setup();
    const randomUUIDSpy = vi.spyOn(globalThis.crypto, 'randomUUID').mockImplementationOnce(() => {
      throw new Error('crypto unavailable');
    });
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => receipt);
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '주문을 완료하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.',
    );
    expect(screen.getByTestId('order-pending')).toHaveTextContent('false');
    expect(createFromCheckout).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));
    await waitFor(() => expect(apiMocks.routerPush).toHaveBeenCalledWith('/checkout/complete'));
    expect(createFromCheckout).toHaveBeenCalledTimes(1);
    expect(randomUUIDSpy).toHaveBeenCalled();
  });

  it('shows a session error instead of remaining in the pending-coupon skeleton', async () => {
    apiMocks.getCurrentUser.mockRejectedValue(new Error('Member session unavailable'));
    renderPaymentPage();

    expect(
      await screen.findByText(/회원 세션을 확인하지 못했습니다.*입력 영역을 숨겼습니다/),
    ).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('local cart storage does not replace server cart checkout', async () => {
    const user = userEvent.setup();
    const createFromCheckout = configureApi();
    savePaymentCart();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));
    await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(1));
    expect(createFromCheckout.mock.calls[0]?.[0].items).toEqual([{ skuId: 123, quantity: 1 }]);
    expect(parseStoredCart(window.localStorage.getItem(CART_STORAGE_KEY))).toEqual([
      { productId: product.id, quantity: 1, optionId: null, optionLabel: null },
    ]);
  });

  it('shows checkout option failure with a retry button', async () => {
    configureApi({
      getOptions: async () => {
        throw new Error('Checkout options unavailable');
      },
    });
    renderPaymentPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '주문서 선택지를 확인할 수 없습니다. 다시 시도해 주세요.',
    );
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeEnabled();
  });

  it('retries checkout options after a failure and renders the payment page normally', async () => {
    const user = userEvent.setup();
    let optionsRequestCount = 0;
    configureApi({
      getOptions: async () => {
        optionsRequestCount += 1;
        if (optionsRequestCount === 1) throw new Error('Checkout options unavailable');
        return checkoutOptions;
      },
    });
    savePaymentCart();
    renderPaymentPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '주문서 선택지를 확인할 수 없습니다. 다시 시도해 주세요.',
    );
    await user.click(screen.getByRole('button', { name: '다시 시도' }));

    await waitFor(() => expect(optionsRequestCount).toBe(2));
    await expectPaymentIntegrationNotice();
    expect(
      screen.queryByText('주문서 선택지를 확인할 수 없습니다. 다시 시도해 주세요.'),
    ).not.toBeInTheDocument();
  });

  it('shows a coupon loading placeholder until the preview resolves', async () => {
    let resolvePreview: ((preview: OrderPreview) => void) | undefined;
    configureApi({
      previewOrder: () =>
        new Promise<OrderPreview>((resolve) => {
          resolvePreview = resolve;
        }),
    });
    savePaymentCart();
    renderPaymentPage();

    const couponSelect = await screen.findByLabelText('주문 쿠폰');
    expect(couponSelect).toBeDisabled();
    expect(couponSelect).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('option', { name: '쿠폰을 불러오는 중이에요' })).toBeInTheDocument();
    if (!resolvePreview) throw new Error('Expected the pending preview request to be captured.');
    await act(async () => resolvePreview?.({ ...orderPreview, availableCoupons: [orderCoupon] }));
    await waitFor(() => expect(screen.getByLabelText('주문 쿠폰')).toBeEnabled());
  });

  it('결제 연동 전에는 결제 수단을 선택하지 않고 주문 요청에서 제외한다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = configureApi();
    savePaymentCart();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();

    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    await waitFor(() => {
      expect(createFromCheckout).toHaveBeenCalledTimes(1);
      expect(createFromCheckout.mock.calls[0]?.[0]).toMatchObject({
        items: [{ skuId: 123, quantity: 1 }],
      });
      expect(createFromCheckout.mock.calls[0]?.[0]).not.toHaveProperty('paymentMethod');
      expect(createFromCheckout.mock.calls[0]?.[0]).not.toHaveProperty('paymentMethodId');
      expect(parseStoredCart(window.localStorage.getItem(CART_STORAGE_KEY))).toEqual([
        { productId: product.id, quantity: 1, optionId: null, optionLabel: null },
      ]);
    });
  });

  it('keeps server cart state when an old local cart storage event arrives during checkout', async () => {
    const user = userEvent.setup();
    let resolveOrder: ((orderReceipt: OrderReceipt) => void) | undefined;
    const createFromCheckout = vi.fn(
      () =>
        new Promise<OrderReceipt>((resolve) => {
          resolveOrder = resolve;
        }),
    );
    configureApi({ createFromCheckout });
    savePaymentCart(2);
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));
    await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(1));

    const crossTabCartValue = serializeCart([
      { productId: product.id, quantity: 5, optionId: null, optionLabel: null },
    ]);
    window.localStorage.setItem(CART_STORAGE_KEY, crossTabCartValue);
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: CART_STORAGE_KEY, newValue: crossTabCartValue }),
      );
    });
    const resolvePendingOrder = resolveOrder;
    if (!resolvePendingOrder) throw new Error('Expected the pending order request to be captured.');
    await act(async () => {
      resolvePendingOrder(receipt);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(parseStoredCart(window.localStorage.getItem(CART_STORAGE_KEY))).toEqual([
      { productId: product.id, quantity: 5, optionId: null, optionLabel: null },
    ]);

    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: CART_STORAGE_KEY, newValue: crossTabCartValue }),
      );
    });
    await waitFor(() => expect(screen.getByTestId('cart-total-quantity')).toHaveTextContent('2'));
    expect(parseStoredCart(window.localStorage.getItem(CART_STORAGE_KEY))).toEqual([
      { productId: product.id, quantity: 5, optionId: null, optionLabel: null },
    ]);
  });

  it('preserves the same product and option cart line after direct order success', async () => {
    const user = userEvent.setup();
    const createFromCheckout = configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    await waitFor(() => {
      expect(createFromCheckout).toHaveBeenCalledWith(
        expect.objectContaining({
          items: [{ skuId: 123, quantity: 2 }],
        }),
        expect.anything(),
        expect.anything(),
      );
      expect(apiMocks.routerPush).toHaveBeenCalledWith('/checkout/complete');
      expect(parseStoredCart(window.localStorage.getItem(CART_STORAGE_KEY))).toEqual([
        {
          productId: productWithOption.id,
          quantity: 3,
          optionId: 'size:m',
          optionLabel: '사이즈: M',
        },
      ]);
      expect(
        parseCheckoutSelection(window.sessionStorage.getItem(CHECKOUT_SELECTION_STORAGE_KEY)),
      ).toEqual({
        cartItemIds: [`cart-${productWithOption.id}-size:m`],
        directLines: [],
        selectionMode: 'explicit',
        selectionSource: 'cart',
        checkoutStarted: false,
      });
    });
  });

  it('keeps the direct intent and cart line when order creation rejects', async () => {
    const user = userEvent.setup();
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout: vi.fn(async () => {
        throw new ApiError('HTTP', '입력값이 올바르지 않습니다.', { status: 400 });
      }),
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '접수 확인이 필요합니다. 주문 내역에서 확인해 주세요',
    );
    expect(
      parseCheckoutSelection(window.sessionStorage.getItem(CHECKOUT_SELECTION_STORAGE_KEY)),
    ).toEqual({
      cartItemIds: [`cart-${productWithOption.id}-size:m`],
      directLines: [{ productId: productWithOption.id, optionId: 'size:m', quantity: 2 }],
      selectionMode: 'explicit',
      selectionSource: 'direct',
      checkoutStarted: true,
    });
    expect(parseStoredCart(window.localStorage.getItem(CART_STORAGE_KEY))).toEqual([
      {
        productId: productWithOption.id,
        quantity: 3,
        optionId: 'size:m',
        optionLabel: '사이즈: M',
      },
    ]);
    expect(apiMocks.routerPush).not.toHaveBeenCalled();
  });

  it('preserves and completes the active order when a new cart selection is attempted', async () => {
    const user = userEvent.setup();
    let resolveOrder: ((orderReceipt: OrderReceipt) => void) | undefined;
    const createFromCheckout = vi.fn(
      () =>
        new Promise<OrderReceipt>((resolve) => {
          resolveOrder = resolve;
        }),
    );
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));
    await waitFor(() => expect(createFromCheckout).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: '테스트용 주문 선택 변경' }));
    expect(
      parseCheckoutSelection(window.sessionStorage.getItem(CHECKOUT_SELECTION_STORAGE_KEY)),
    ).toMatchObject({
      cartItemIds: [`cart-${productWithOption.id}-size:m`],
      directLines: [{ productId: productWithOption.id, optionId: 'size:m', quantity: 2 }],
      selectionSource: 'direct',
      checkoutStarted: true,
    });

    const resolvePendingOrder = resolveOrder;
    if (!resolvePendingOrder) throw new Error('Expected the pending order request to be captured.');
    await act(async () => {
      resolvePendingOrder(receipt);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(apiMocks.routerPush).toHaveBeenCalledWith('/checkout/complete');
    expect(
      parseCheckoutSelection(window.sessionStorage.getItem(CHECKOUT_SELECTION_STORAGE_KEY)),
    ).toMatchObject({
      cartItemIds: [`cart-${productWithOption.id}-size:m`],
      directLines: [],
      selectionSource: 'cart',
      checkoutStarted: false,
    });
  });

  it('keeps the active direct intent when a new cart selection is attempted before failure', async () => {
    const user = userEvent.setup();
    let rejectOrder: ((reason?: unknown) => void) | undefined;
    const createFromCheckout = vi.fn(
      () =>
        new Promise<OrderReceipt>((_resolve, reject) => {
          rejectOrder = reject;
        }),
    );
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));
    await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole('button', { name: '테스트용 주문 선택 변경' }));
    expect(
      parseCheckoutSelection(window.sessionStorage.getItem(CHECKOUT_SELECTION_STORAGE_KEY)),
    ).toMatchObject({
      cartItemIds: [`cart-${productWithOption.id}-size:m`],
      directLines: [{ productId: productWithOption.id, optionId: 'size:m', quantity: 2 }],
      selectionSource: 'direct',
      checkoutStarted: true,
    });

    const rejectPendingOrder = rejectOrder;
    if (!rejectPendingOrder) throw new Error('Expected the pending order request to be captured.');
    await act(async () => {
      rejectPendingOrder(new ApiError('HTTP', '입력값이 올바르지 않습니다.', { status: 400 }));
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByTestId('order-pending')).toHaveTextContent('false'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '접수 확인이 필요합니다. 주문 내역에서 확인해 주세요',
    );
    expect(apiMocks.routerPush).not.toHaveBeenCalled();
    expect(
      parseCheckoutSelection(window.sessionStorage.getItem(CHECKOUT_SELECTION_STORAGE_KEY)),
    ).toMatchObject({
      cartItemIds: [`cart-${productWithOption.id}-size:m`],
      directLines: [{ productId: productWithOption.id, optionId: 'size:m', quantity: 2 }],
      selectionSource: 'direct',
      checkoutStarted: true,
    });
  });

  it('submits only once when the payment button is clicked twice before React rerenders', async () => {
    const user = userEvent.setup();
    let resolveOrder: ((orderReceipt: OrderReceipt) => void) | undefined;
    const createFromCheckout = vi.fn(
      () =>
        new Promise<OrderReceipt>((resolve) => {
          resolveOrder = resolve;
        }),
    );
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    const submitButton = screen.getByRole('button', { name: '주문 접수하기 (1)' });
    act(() => {
      fireEvent.click(submitButton);
      fireEvent.click(submitButton);
    });

    await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(1));
    const resolvePendingOrder = resolveOrder;
    if (!resolvePendingOrder) throw new Error('Expected the pending order request to be captured.');
    await act(async () => {
      resolvePendingOrder(receipt);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(apiMocks.routerPush).toHaveBeenCalledTimes(1);
  });

  it('keeps the submitted shipping address and completes when a pending edit is attempted', async () => {
    const user = userEvent.setup();
    let resolveOrder: ((orderReceipt: OrderReceipt) => void) | undefined;
    const createFromCheckout = vi.fn(
      () =>
        new Promise<OrderReceipt>((resolve) => {
          resolveOrder = resolve;
        }),
    );
    configureApi({
      previewOrder: async () => ({ ...orderPreview, availableCoupons: [orderCoupon] }),
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));
    await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('link', { name: '변경' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('radio', { name: /계좌 이체|가상계좌|신용카드/ }),
    ).not.toBeInTheDocument();
    const couponSelect = screen.getByLabelText('주문 쿠폰');
    expect(couponSelect).toBeDisabled();
    expect(screen.getByRole('option', { name: /테스트 쿠폰/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '테스트용 배송지 변경' }));

    const resolvePendingOrder = resolveOrder;
    if (!resolvePendingOrder) throw new Error('Expected the pending order request to be captured.');
    await act(async () => {
      resolvePendingOrder(receipt);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(apiMocks.routerPush).toHaveBeenCalledWith('/checkout/complete');
    await waitFor(() => expect(screen.getByTestId('order-pending')).toHaveTextContent('false'));
    expect(screen.getByTestId('completed-shipping-address')).toHaveTextContent('테스트 주소');
    expect(
      parseCheckoutSelection(window.sessionStorage.getItem(CHECKOUT_SELECTION_STORAGE_KEY)),
    ).toMatchObject({
      selectionSource: 'cart',
      checkoutStarted: false,
      directLines: [],
    });
  });

  it('disables shipping edits and continue while an order request is pending, then restores them', async () => {
    const user = userEvent.setup();
    let rejectOrder: ((reason?: unknown) => void) | undefined;
    const createFromCheckout = vi.fn(
      () =>
        new Promise<OrderReceipt>((_resolve, reject) => {
          rejectOrder = reject;
        }),
    );
    configureApi({
      previewOrder: async () => ({ ...orderPreview, availableCoupons: [orderCoupon] }),
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage(true);

    await expectPaymentIntegrationNotice();
    const shippingContinueButton = await screen.findByRole('button', {
      name: '결제 단계로 (1)',
    });
    const couponSelect = screen.getByLabelText('주문 쿠폰');
    const deliveryRequestSelect = screen.getByRole('combobox', { name: '배송 요청사항' });
    expect(couponSelect.parentElement).toHaveClass('relative');
    expect(couponSelect).toHaveClass('appearance-none');
    expect(couponSelect.parentElement?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(couponSelect.parentElement?.querySelector('svg')).toHaveClass('pointer-events-none');
    expect(deliveryRequestSelect.parentElement).toHaveClass('relative');
    expect(deliveryRequestSelect).toHaveClass('appearance-none');
    expect(deliveryRequestSelect.parentElement?.querySelector('svg')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    expect(deliveryRequestSelect.parentElement?.querySelector('svg')).toHaveClass(
      'pointer-events-none',
    );
    await user.click(screen.getByRole('button', { name: '변경' }));
    await user.click(await screen.findByRole('button', { name: '새 배송지 직접 입력' }));
    const recipientField = screen.getByRole('textbox', { name: '받는 분' });
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('link', { name: '장바구니로 돌아가기' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '닫기' })).toBeDisabled();
    expect(shippingContinueButton).toBeDisabled();
    expect(couponSelect).toBeDisabled();
    expect(deliveryRequestSelect).toBeDisabled();
    expect(recipientField).toBeDisabled();

    const rejectPendingOrder = rejectOrder;
    if (!rejectPendingOrder) throw new Error('Expected the pending order request to be captured.');
    await act(async () => {
      rejectPendingOrder(new Error('Order failed'));
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByTestId('order-pending')).toHaveTextContent('false'));
    expect(screen.getByRole('button', { name: '닫기' })).toBeEnabled();
    expect(shippingContinueButton).toBeEnabled();
    expect(couponSelect).toBeEnabled();
    expect(deliveryRequestSelect).toBeEnabled();
    expect(recipientField).toBeEnabled();
  });
});

describe('PaymentPageView 주문 접수 처리', () => {
  afterEach(() => {
    checkoutTestOverrides.forceStaleOrderRequest = false;
  });

  async function agreeAndPay(user: ReturnType<typeof userEvent.setup>) {
    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));
  }

  function readStoredJson(storageKey: string): unknown {
    const raw = window.localStorage.getItem(storageKey);
    return raw === null ? null : JSON.parse(raw);
  }

  /** 회원별 저장 키의 기록을 읽습니다. 기록이 없으면 undefined입니다. */
  function readMemberRecord(storageKey: string): Record<string, unknown> | undefined {
    return (readStoredJson(storageKey) as Record<string, unknown> | null) ?? undefined;
  }

  /**
   * 확인 필요 표식은 회원·상태·시각·진행 여부만 가지며 fingerprint 해시와 재시도 키를 담지 않습니다.
   * 전송 뒤 접수 여부를 모르는 표식이므로 보낸 시각(sentAt)부터 2분 동안 진행 중 가드가 붙어 있습니다.
   */
  function expectUnknownRecordWithoutHash() {
    const record = readMemberRecord(orderRetryStorageKey(member.id));
    expect(record).toEqual({
      memberId: member.id,
      state: 'unknown',
      attemptedAt: expect.any(String),
      inFlight: true,
      sentAt: record?.attemptedAt,
    });
  }

  it('real 모드에서 서버 미리보기 후 주문 접수 요청을 서버 계약대로 보낸다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi.fn(async () => receipt);
    configureApi({ createFromCheckout });
    saveServerPaymentCart();
    renderPaymentPage();

    expect(await screen.findByRole('button', { name: '주문 접수하기 (1)' })).toBeDisabled();
    expect(
      screen.getByText(
        '주문을 접수하면 결제는 아직 진행되지 않습니다. 결제 연동은 추후 제공됩니다.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    await waitFor(() =>
      expect(createFromCheckout).toHaveBeenCalledWith(
        expect.objectContaining({
          items: [{ skuId: 123, quantity: 1 }],
          delivery: expect.objectContaining({ recipient: member.name, zipCode: '12345' }),
          memberCouponId: null,
          pointsToUse: 0,
        }),
        expect.any(String),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    );
    expect(screen.queryByRole('radio', { name: '계좌 이체' })).not.toBeInTheDocument();
  });

  it('접수 응답을 읽지 못하면 주문 실패가 아니라 접수 확인 안내를 보여 주고 재시도 키를 남긴다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => {
      throw new ApiError('INVALID_RESPONSE', '주문 접수 응답을 확인할 수 없습니다.', {
        serverCode: 'ORDER_ACCEPTED_UNVERIFIED',
      });
    });
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '접수 확인이 필요합니다. 주문 내역에서 확인해 주세요',
    );
    expect(screen.queryByText(/주문을 완료하지 못했습니다/)).not.toBeInTheDocument();
    expect(apiMocks.routerPush).not.toHaveBeenCalled();
    const storedRetry = readMemberRecord(orderRetryStorageKey(member.id));
    expectUnknownRecordWithoutHash();
    expect(storedRetry?.idempotency).toBeUndefined();
    // 저장소에는 수령인·주소 원문이 남지 않아야 합니다.
    expect(JSON.stringify(storedRetry)).not.toContain(shippingAddress.address1);
    expect(JSON.stringify(storedRetry)).not.toContain(member.phone);
  });

  it('네트워크 실패 뒤 화면을 다시 열어도 접수 여부를 답하기 전까지 새 주문을 보내지 않는다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi
      .fn<(input: CheckoutOrderInput) => Promise<OrderReceipt>>()
      .mockRejectedValueOnce(new ApiError('NETWORK', '서버에 연결할 수 없습니다.'))
      .mockResolvedValueOnce(receipt);
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    const firstView = renderPaymentPage();

    await agreeAndPay(user);
    // 네트워크 실패는 서버 접수 여부를 알 수 없으므로(N7) 실패 문구 대신 접수 확인 안내를 보여 줍니다.
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '접수 확인이 필요합니다. 주문 내역에서 확인해 주세요',
    );
    firstView.unmount();

    renderPaymentPage();
    await agreeAndPay(user);

    // 같은 내용이라도 키를 재사용하지 않고, 주문 내역에서 답하기 전까지는 보내지 않습니다.
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '접수 여부를 확인할 주문이 있습니다. 주문 내역에서 먼저 확인해 주세요',
    );
    expect(createFromCheckout).toHaveBeenCalledTimes(1);
    expect(apiMocks.routerPush).not.toHaveBeenCalled();
  });

  // 서버 400·422는 처리 여부를 계약으로 확인하지 못했으므로 미확인으로 둡니다(보안 재검토 권장). 확정 거절이 아닙니다.
  it.each([
    ['400 응답', 400],
    ['422 응답', 422],
  ])(
    '%s는 계약 확인 전까지 미확인으로 둔다. 접수 확인 안내와 2분 가드를 남기고, 재클릭해도 새 주문을 보내지 않는다',
    async (_label, status) => {
      const user = userEvent.setup();
      const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => {
        throw new ApiError('HTTP', '입력값이 올바르지 않습니다.', { status });
      });
      configureApi({
        productResponses: new Map([[productWithOption.id, productWithOption]]),
        createFromCheckout,
      });
      saveDirectPaymentIntent();
      renderPaymentPage();

      await agreeAndPay(user);

      expect(await screen.findByRole('alert')).toHaveTextContent(acceptanceCheckMessage);
      expectUnknownRecordWithoutHash();

      await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

      expect(
        await screen.findByText(
          '접수 여부를 확인할 주문이 있습니다. 주문 내역에서 먼저 확인해 주세요',
        ),
      ).toBeInTheDocument();
      expect(createFromCheckout).toHaveBeenCalledTimes(1);
    },
  );

  it('클라이언트 사전 검증 실패(VALIDATION, 요청 전)는 확정 거절로 보고 재시도 키를 지운다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => receipt);
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    vi.mocked(getShopApi).mockRejectedValueOnce(
      new ApiError('VALIDATION', '입력값을 확인해 주세요.'),
    );
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(generalFailureMessage);
    expect(createFromCheckout).not.toHaveBeenCalled();
    expect(readMemberRecord(orderRetryStorageKey(member.id))).toBeUndefined();
  });

  it('500 실패는 주문이 없다고 확정할 수 없어 확인 필요 기록을 남긴다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => {
      throw new ApiError('HTTP', '일시적 오류', { status: 500 });
    });
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);

    await screen.findByRole('alert');
    expectUnknownRecordWithoutHash();
  });

  it('201 뒤 완료 화면 이동이 실패해도 unhandled rejection 없이 접수 안내를 보여 주고 주문 내역 알림을 남긴다', async () => {
    const user = userEvent.setup();
    apiMocks.routerPush.mockImplementationOnce(() => {
      throw new Error('navigation failed');
    });
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => receipt);
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '주문이 접수되었습니다. 주문 내역에서 확인해 주세요',
    );
    expect(createFromCheckout).toHaveBeenCalledTimes(1);
    expect(readMemberRecord(acceptedOrderNoticeStorageKey(member.id))).toMatchObject({
      kind: 'accepted',
      memberId: member.id,
      orderNo: receipt.orderNumber,
    });
  });

  it('접수됐지만 주문 중 세대가 바뀌면 완료 화면으로 가지 않고 주문 내역 알림만 남긴다', async () => {
    const user = userEvent.setup();
    checkoutTestOverrides.forceStaleOrderRequest = true;
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => receipt);
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);

    await waitFor(() =>
      expect(readMemberRecord(acceptedOrderNoticeStorageKey(member.id))).toMatchObject({
        orderNo: receipt.orderNumber,
      }),
    );
    expect(apiMocks.routerPush).not.toHaveBeenCalled();
  });

  it('localStorage 쓰기가 막혀도 주문 흐름은 완료 화면 이동까지 진행된다', async () => {
    const user = userEvent.setup();
    const originalSetItem = Storage.prototype.setItem;
    const originalGetItem = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (
        this === window.localStorage &&
        (key.startsWith(ORDER_RECORD_STORAGE_PREFIX) ||
          key.startsWith(ACCEPTED_ORDER_NOTICE_STORAGE_PREFIX))
      ) {
        throw new DOMException('storage denied', 'SecurityError');
      }
      originalSetItem.call(this, key, value);
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (
      this: Storage,
      key: string,
    ) {
      if (this === window.localStorage && key.startsWith(ORDER_RECORD_STORAGE_PREFIX)) {
        throw new DOMException('storage denied', 'SecurityError');
      }
      return originalGetItem.call(this, key);
    });
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => receipt);
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);

    await waitFor(() => expect(apiMocks.routerPush).toHaveBeenCalledWith('/checkout/complete'));
    expect(createFromCheckout).toHaveBeenCalledTimes(1);
  });

  const acceptanceCheckMessage = '접수 확인이 필요합니다. 주문 내역에서 확인해 주세요';
  const orderListCheckMessage =
    '접수 여부를 확인할 주문이 있습니다. 주문 내역에서 먼저 확인해 주세요';
  const generalFailureMessage =
    '주문을 완료하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.';

  it('접수 확인 필요 주문이 있으면 배송지를 바꿔도 새 주문을 보내지 않고 주문 내역 확인을 먼저 안내한다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => {
      throw new ApiError('HTTP', '일시적 오류', { status: 500 });
    });
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: '테스트용 배송지 변경' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(orderListCheckMessage);
    expect(screen.getByRole('link', { name: '주문 내역 보기' })).toHaveAttribute(
      'href',
      '/mypage/orders',
    );
    expect(createFromCheckout).toHaveBeenCalledTimes(1);
    expect(apiMocks.routerPush).not.toHaveBeenCalled();
  });

  it('접수 확인 필요 주문과 같은 내용으로 다시 시도해도 새 주문을 보내지 않는다(키 재사용 없음)', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi
      .fn<(input: CheckoutOrderInput) => Promise<OrderReceipt>>()
      .mockRejectedValueOnce(new ApiError('HTTP', '일시적 오류', { status: 500 }))
      .mockResolvedValueOnce(receipt);
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: '테스트용 배송지 변경' }));
    await user.click(screen.getByRole('button', { name: '테스트용 원래 배송지 복귀' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '접수 여부를 확인할 주문이 있습니다. 주문 내역에서 먼저 확인해 주세요',
    );
    expect(createFromCheckout).toHaveBeenCalledTimes(1);
    expect(apiMocks.routerPush).not.toHaveBeenCalled();
  });

  it.each([
    ['네트워크 오류', new ApiError('NETWORK', '서버에 연결할 수 없습니다.')],
    ['500 응답', new ApiError('HTTP', '일시적 오류', { status: 500 })],
    ['409 응답', new ApiError('HTTP', '이미 처리 중입니다.', { status: 409 })],
    ['응답 형식 오류', new ApiError('INVALID_RESPONSE', '응답 형식 오류')],
  ])(
    '%s 뒤에는 접수 확인 안내와 알림을 남기고 재시도 키 없이 확인 필요 표식만 남기며 주문 목록을 무효화한다',
    async (_label, failure) => {
      const user = userEvent.setup();
      const invalidateSpy = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
      const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => {
        throw failure;
      });
      configureApi({
        productResponses: new Map([[productWithOption.id, productWithOption]]),
        createFromCheckout,
      });
      saveDirectPaymentIntent();
      renderPaymentPage();

      await agreeAndPay(user);

      expect(await screen.findByRole('alert')).toHaveTextContent(acceptanceCheckMessage);
      expect(screen.queryByText(generalFailureMessage)).not.toBeInTheDocument();
      expect(readMemberRecord(acceptedOrderNoticeStorageKey(member.id))).toMatchObject({
        kind: 'unverified',
        memberId: member.id,
      });
      expect(readMemberRecord(acceptedOrderNoticeStorageKey(member.id))).not.toHaveProperty(
        'orderNo',
      );
      expectUnknownRecordWithoutHash();
      expect(readMemberRecord(orderRetryStorageKey(member.id))?.idempotency).toBeUndefined();
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.orders.byMember(member.id),
      });
      expect(apiMocks.routerPush).not.toHaveBeenCalled();
    },
  );

  // 401은 백엔드 계약 확인 전까지 미확인으로 둡니다(보안 재검토 권장). 되돌림 대신 2분 가드를 남깁니다.
  it.each([['401 인증 실패', 401]])(
    '%s는 백엔드 계약 확인 전까지 미확인으로 둔다. 접수 확인 안내를 보여 주고 2분 가드를 남기며, 가드 중에는 같은 내용도 새로 보내지 않는다',
    async (_label, status) => {
      const user = userEvent.setup();
      const createFromCheckout = vi
        .fn<(input: CheckoutOrderInput) => Promise<OrderReceipt>>()
        .mockRejectedValueOnce(new ApiError('HTTP', '요청에 실패했습니다.', { status }))
        .mockResolvedValueOnce(receipt);
      configureApi({
        productResponses: new Map([[productWithOption.id, productWithOption]]),
        createFromCheckout,
      });
      saveDirectPaymentIntent();
      renderPaymentPage();

      await agreeAndPay(user);

      // 401은 세션 만료로 보고 원인이 드러나는 안내를 씁니다.
      expect(await screen.findByRole('alert')).toHaveTextContent(
        '세션이 만료되어 확인이 필요합니다. 주문 내역에서 확인해 주세요',
      );
      expect(readMemberRecord(acceptedOrderNoticeStorageKey(member.id))).toMatchObject({
        kind: 'unverified',
        memberId: member.id,
      });
      expectUnknownRecordWithoutHash();

      await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

      // 미확인 표식이 남아 있으면 같은 내용이라도 새 주문을 보내지 않고 목록 확인을 안내합니다.
      expect(
        await screen.findByText(
          '접수 여부를 확인할 주문이 있습니다. 주문 내역에서 먼저 확인해 주세요',
        ),
      ).toBeInTheDocument();
      expect(createFromCheckout).toHaveBeenCalledTimes(1);
    },
  );

  it('403 권한 실패는 접수 여부를 알 수 없으므로 접수 확인 안내와 확인 필요 표식을 남긴다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => {
      throw new ApiError('HTTP', '요청에 실패했습니다.', { status: 403 });
    });
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(acceptanceCheckMessage);
    expect(readMemberRecord(acceptedOrderNoticeStorageKey(member.id))).toMatchObject({
      kind: 'unverified',
      memberId: member.id,
    });
    expectUnknownRecordWithoutHash();
  });

  it('429 요청 제한은 처리 여부를 보장할 수 없으므로 접수 확인 안내와 확인 필요 표식을 남기고 되돌리지 않는다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => {
      throw new ApiError('HTTP', '요청에 실패했습니다.', { status: 429 });
    });
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(acceptanceCheckMessage);
    expectUnknownRecordWithoutHash();
  });

  it('요청 전 INVALID_CREDENTIALS 실패는 처리 전 실패이므로 이 시도의 진행 중 표식을 되돌린다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => receipt);
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    vi.mocked(getShopApi).mockRejectedValueOnce(
      new ApiError('INVALID_CREDENTIALS', '인증 정보를 확인할 수 없습니다.', {}),
    );
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(generalFailureMessage);
    expect(createFromCheckout).not.toHaveBeenCalled();
    expect(readMemberRecord(orderRetryStorageKey(member.id))).toBeUndefined();
  });

  it('주문 요청이 타임아웃 시간 안에 응답하지 않으면 요청을 끊고 미확인 표식을 진행 중 가드와 함께 남긴다', async () => {
    // RTL의 waitFor는 setTimeout(0)으로 비우므로 시계가 실제 시간에 맞춰 흐르게 두고, 타임아웃만 직접 앞당깁니다.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const createFromCheckout = vi.fn(
        (_input: CheckoutOrderInput, _idempotencyKey: string, options?: { signal?: AbortSignal }) =>
          new Promise<OrderReceipt>((_resolve, reject) => {
            options?.signal?.addEventListener('abort', () =>
              reject(new DOMException('요청이 취소되었습니다.', 'AbortError')),
            );
          }),
      );
      configureApi({
        productResponses: new Map([[productWithOption.id, productWithOption]]),
        createFromCheckout,
      });
      saveDirectPaymentIntent();
      renderPaymentPage();

      await agreeAndPay(user);
      await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(1));
      const attemptedAt = readMemberRecord(orderRetryStorageKey(member.id))?.attemptedAt;
      act(() => {
        vi.advanceTimersByTime(ORDER_REQUEST_TIMEOUT_MS);
      });

      expect(await screen.findByRole('alert')).toHaveTextContent(acceptanceCheckMessage);
      expect(createFromCheckout.mock.calls[0]?.[2]?.signal?.aborted).toBe(true);
      // 보낸 시각(sentAt)과 시도 시각이 같으므로 답변 잠금은 보낸 뒤 2분까지입니다.
      expect(readMemberRecord(orderRetryStorageKey(member.id))).toEqual({
        memberId: member.id,
        state: 'unknown',
        attemptedAt,
        inFlight: true,
        sentAt: attemptedAt,
      });
      expect(readMemberRecord(acceptedOrderNoticeStorageKey(member.id))).toMatchObject({
        kind: 'unverified',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('클라이언트 검증 거절이 확정된 뒤 잠금 호출이 실패하면 이전 시도 확인 안내를 보여 주고, 주문 중 상태를 풀며 차단 표식은 남긴다', async () => {
    const user = userEvent.setup();
    let isOrderSent = false;
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => {
      isOrderSent = true;
      throw new ApiError('VALIDATION', '입력값을 확인해 주세요.');
    });
    // 주문 전송 뒤의 잠금 호출(거절 확정 뒤 표식 지우기)만 실패하게 합니다. 전송 전 잠금은 정상입니다.
    const failingLocks = {
      request: (_name: string, callback: () => unknown) =>
        isOrderSent ? Promise.reject(new Error('lock unavailable')) : Promise.resolve(callback()),
    };
    Object.defineProperty(window.navigator, 'locks', { configurable: true, value: failingLocks });
    try {
      configureApi({
        productResponses: new Map([[productWithOption.id, productWithOption]]),
        createFromCheckout,
      });
      saveDirectPaymentIntent();
      renderPaymentPage();

      await agreeAndPay(user);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        '이전 주문 시도의 확인이 필요합니다. 주문 내역에서 확인해 주세요',
      );
      expect(screen.getByRole('button', { name: '주문 접수하기 (1)' })).toBeEnabled();
      expect(readMemberRecord(orderRetryStorageKey(member.id))).toMatchObject({ inFlight: true });
    } finally {
      Reflect.deleteProperty(window.navigator, 'locks');
    }
  });

  it.each([
    ['네트워크 실패', () => new TypeError('Failed to fetch')],
    ['502 게이트웨이 오류', () => new ApiError('HTTP', '요청에 실패했습니다.', { status: 502 })],
    ['429 요청 제한', () => new ApiError('HTTP', '요청에 실패했습니다.', { status: 429 })],
    ['401 인증 실패', () => new ApiError('HTTP', '요청에 실패했습니다.', { status: 401 })],
    ['403 권한 실패', () => new ApiError('HTTP', '요청에 실패했습니다.', { status: 403 })],
    ['500 서버 오류', () => new ApiError('HTTP', '요청에 실패했습니다.', { status: 500 })],
    ['응답 형식 오류', () => new SyntaxError('응답을 읽지 못했습니다.')],
  ])(
    '%s 뒤에는 보낸 시각부터 2분 동안 답변을 막고, 2분이 지나면 답변할 수 있다',
    async (_label, makeFailure) => {
      const user = userEvent.setup();
      const createFromCheckout = vi.fn(
        async (_input: CheckoutOrderInput): Promise<OrderReceipt> => {
          throw makeFailure();
        },
      );
      configureApi({
        productResponses: new Map([[productWithOption.id, productWithOption]]),
        createFromCheckout,
      });
      saveDirectPaymentIntent();
      renderPaymentPage();

      await agreeAndPay(user);

      const failure = makeFailure();
      const expectedNotice =
        failure instanceof ApiError && failure.status === 401
          ? '세션이 만료되어 확인이 필요합니다. 주문 내역에서 확인해 주세요'
          : acceptanceCheckMessage;
      expect(await screen.findByRole('alert')).toHaveTextContent(expectedNotice);
      const record = readMemberRecord(orderRetryStorageKey(member.id));
      const sentMs = Date.parse(String(record?.sentAt));
      const twoMinutesMs = 2 * 60 * 1000;
      expect(readUnconfirmedOrderState(member.id, sentMs + 60 * 1000)).toEqual({
        kind: 'unverified',
        attemptedAt: record?.attemptedAt,
        answerLockedUntil: sentMs + twoMinutesMs,
      });
      expect(readUnconfirmedOrderState(member.id, sentMs + twoMinutesMs + 1000)).toEqual({
        kind: 'unverified',
        attemptedAt: record?.attemptedAt,
        answerLockedUntil: null,
      });
    },
  );

  it('전송 뒤 미확인 상태에서 표식 기록 잠금이 실패하면 접수 확인 안내와 확인 필요 알림을 보여 준다', async () => {
    const user = userEvent.setup();
    let isOrderSent = false;
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput): Promise<OrderReceipt> => {
      isOrderSent = true;
      throw new ApiError('HTTP', '요청에 실패했습니다.', { status: 502 });
    });
    // 전송 뒤의 잠금 호출(미확인 표식 기록)만 실패하게 합니다. 전송 전 잠금은 정상입니다.
    const failingLocks = {
      request: (_name: string, callback: () => unknown) =>
        isOrderSent ? Promise.reject(new Error('lock unavailable')) : Promise.resolve(callback()),
    };
    Object.defineProperty(window.navigator, 'locks', { configurable: true, value: failingLocks });
    try {
      configureApi({
        productResponses: new Map([[productWithOption.id, productWithOption]]),
        createFromCheckout,
      });
      saveDirectPaymentIntent();
      renderPaymentPage();

      await agreeAndPay(user);

      expect(await screen.findByRole('alert')).toHaveTextContent(acceptanceCheckMessage);
      expect(screen.queryByText(generalFailureMessage)).not.toBeInTheDocument();
      expect(readMemberRecord(acceptedOrderNoticeStorageKey(member.id))).toMatchObject({
        kind: 'unverified',
        memberId: member.id,
      });
    } finally {
      Reflect.deleteProperty(window.navigator, 'locks');
    }
  });

  it('클라이언트를 늦게 얻어도 타임아웃은 시도 시각부터 90초에 걸리고, 가드는 시도 시각부터 2분까지 남는다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const createFromCheckout = vi.fn(
        (_input: CheckoutOrderInput, _idempotencyKey: string, options?: { signal?: AbortSignal }) =>
          new Promise<OrderReceipt>((_resolve, reject) => {
            options?.signal?.addEventListener('abort', () =>
              reject(new DOMException('요청이 취소되었습니다.', 'AbortError')),
            );
          }),
      );
      configureApi({
        productResponses: new Map([[productWithOption.id, productWithOption]]),
        createFromCheckout,
      });
      saveDirectPaymentIntent();
      renderPaymentPage();
      await expectPaymentIntegrationNotice();

      // 주문 클라이언트 얻기를 테스트가 풀 때까지 막아, 시도 시각 뒤에 늦게 얻는 상황을 흉내 냅니다.
      const resolveShopApi = vi.mocked(getShopApi).getMockImplementation();
      if (!resolveShopApi) throw new Error('getShopApi 목이 설정되지 않았습니다.');
      let releaseShopApi = () => {};
      const shopApiGate = new Promise<void>((resolve) => {
        releaseShopApi = resolve;
      });
      vi.mocked(getShopApi).mockImplementationOnce(async () => {
        await shopApiGate;
        return resolveShopApi();
      });

      await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
      await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));
      const attemptedAt = await waitFor(() => {
        const attemptedRecord = readMemberRecord(orderRetryStorageKey(member.id));
        expect(attemptedRecord).toBeDefined();
        return String(attemptedRecord?.attemptedAt);
      });
      const attemptedMs = Date.parse(attemptedAt);

      // 클라이언트를 60초 뒤에 얻습니다. 타임아웃 시계는 시도 시각 기준이라 그대로 흐릅니다.
      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });
      await act(async () => {
        releaseShopApi();
      });
      await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(1));
      const signal = createFromCheckout.mock.calls[0]?.[2]?.signal;

      await act(async () => {
        vi.advanceTimersByTime(25_000);
      });
      expect(signal?.aborted).toBe(false);
      await act(async () => {
        vi.advanceTimersByTime(5_000);
      });
      expect(signal?.aborted).toBe(true);

      expect(await screen.findByRole('alert')).toHaveTextContent(acceptanceCheckMessage);
      expect(readMemberRecord(orderRetryStorageKey(member.id))).toMatchObject({
        attemptedAt,
        sentAt: attemptedAt,
        inFlight: true,
      });
      // 시도 시각 기준 90초 시점에도 답변 잠금이 30초 이상 남아 있어야 합니다.
      expect(readUnconfirmedOrderState(member.id, attemptedMs + 90_000)).toEqual({
        kind: 'unverified',
        attemptedAt,
        answerLockedUntil: attemptedMs + 120_000,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('접수가 확정되면 주문 목록 쿼리를 무효화한다', async () => {
    const user = userEvent.setup();
    const invalidateSpy = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout: vi.fn(async (_input: CheckoutOrderInput) => receipt),
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);

    await waitFor(() => expect(apiMocks.routerPush).toHaveBeenCalledWith('/checkout/complete'));
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.orders.byMember(member.id),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.myPage.byMember(member.id),
    });
  });

  it('장바구니 주문은 접수 뒤에도 cart를 자동으로 정리하지 않고 실패 시에도 줄을 남긴다', async () => {
    const user = userEvent.setup();
    configureApi({ createFromCheckout: vi.fn(async (_input: CheckoutOrderInput) => receipt) });
    savePaymentCart(1);
    const acceptedView = renderPaymentPage();

    await agreeAndPay(user);

    await waitFor(() => expect(apiMocks.routerPush).toHaveBeenCalledWith('/checkout/complete'));
    expect(parseStoredCart(window.localStorage.getItem(CART_STORAGE_KEY))).toEqual([
      { productId: product.id, quantity: 1, optionId: null, optionLabel: null },
    ]);
    acceptedView.unmount();

    window.localStorage.clear();
    window.sessionStorage.clear();
    apiMocks.routerPush.mockClear();
    configureApi({
      createFromCheckout: vi.fn(async (_input: CheckoutOrderInput) => {
        throw new ApiError('HTTP', '입력값이 올바르지 않습니다.', { status: 400 });
      }),
    });
    savePaymentCart(1);
    renderPaymentPage();

    await agreeAndPay(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(acceptanceCheckMessage);
    expect(parseStoredCart(window.localStorage.getItem(CART_STORAGE_KEY))).toHaveLength(1);
  });

  it('장바구니 주문이 접수 확인 필요 상태가 되면 주문 줄을 지우지 않는다', async () => {
    const user = userEvent.setup();
    configureApi({
      createFromCheckout: vi.fn(async (_input: CheckoutOrderInput) => {
        throw new ApiError('HTTP', '일시적 오류', { status: 500 });
      }),
    });
    savePaymentCart(1);
    renderPaymentPage();

    await agreeAndPay(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(acceptanceCheckMessage);
    expect(parseStoredCart(window.localStorage.getItem(CART_STORAGE_KEY))).toHaveLength(1);
    expect(apiMocks.routerPush).not.toHaveBeenCalled();
  });

  it('요청을 보내기 직전에 남긴 확인 필요 기록은 응답 전에 화면을 닫아도 같은 회원의 다른 주문을 막는다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi.fn(
      (_input: CheckoutOrderInput) => new Promise<OrderReceipt>(() => {}),
    );
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    const firstView = renderPaymentPage();

    await agreeAndPay(user);
    await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(1));
    expect(readMemberRecord(orderRetryStorageKey(member.id))).toMatchObject({
      state: 'unknown',
      inFlight: true,
    });
    firstView.unmount();

    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('button', { name: '테스트용 배송지 변경' }));
    await agreeAndPay(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(orderListCheckMessage);
    expect(createFromCheckout).toHaveBeenCalledTimes(1);
  });

  it('해시를 구하지 못한 환경에서는 접수 확인 필요 주문 뒤의 모든 새 주문을 막고 원문을 저장하지 않는다', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis.crypto, 'subtle', 'get').mockReturnValue(
      undefined as unknown as SubtleCrypto,
    );
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => {
      throw new ApiError('HTTP', '일시적 오류', { status: 500 });
    });
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    const firstView = renderPaymentPage();

    await agreeAndPay(user);
    await screen.findByRole('alert');
    const storedRetry = readMemberRecord(orderRetryStorageKey(member.id));
    expect(storedRetry).toMatchObject({ state: 'unknown' });
    expect(storedRetry).not.toHaveProperty('key');
    expect(JSON.stringify(storedRetry)).not.toContain(shippingAddress.address1);
    firstView.unmount();

    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('button', { name: '테스트용 배송지 변경' }));
    await agreeAndPay(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(orderListCheckMessage);
    expect(createFromCheckout).toHaveBeenCalledTimes(1);
  });

  it('주문 클라이언트를 얻지 못한 요청 전 실패는 주문을 보내지 않고 확인 필요 기록을 남기지 않는다', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => receipt);
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await expectPaymentIntegrationNotice();
    vi.mocked(getShopApi).mockRejectedValueOnce(new Error('shop api unavailable'));
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(generalFailureMessage);
    expect(createFromCheckout).not.toHaveBeenCalled();
    // 진행 중 확인 표식은 되돌리고, 전송하지 않은 일반 키는 남겨도 재사용이 안전합니다.
    expect(readMemberRecord(orderRetryStorageKey(member.id))).toBeUndefined();
  });

  /** 같은 회원의 다른 탭이 다른 시도의 확인 필요 표식을 남긴 상황을 흉내 냅니다. */
  function writeOtherTabUnknownAttempt(attemptedAt: string) {
    window.localStorage.setItem(
      orderRetryStorageKey(member.id),
      JSON.stringify({ memberId: member.id, state: 'unknown', attemptedAt }),
    );
  }

  it('요청 직전 확인 필요 기록은 주문 클라이언트를 기다리기 전에 이미 남아 있다', async () => {
    const user = userEvent.setup();
    const unknownSeenAtClientRequest: unknown[] = [];
    let unknownSeenAtOrderCreate: unknown = 'not-created';
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => {
      unknownSeenAtOrderCreate = unknownSeenAtClientRequest.at(-1);
      return receipt;
    });
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    const resolveShopApi = vi.mocked(getShopApi).getMockImplementation();
    vi.mocked(getShopApi).mockImplementation(() => {
      unknownSeenAtClientRequest.push(readMemberRecord(orderRetryStorageKey(member.id)));
      return resolveShopApi?.() ?? Promise.reject(new Error('shop api is not configured'));
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);

    await waitFor(() => expect(apiMocks.routerPush).toHaveBeenCalledWith('/checkout/complete'));
    // 주문 생성 직전의 주문 클라이언트 요청 시점에 이미 이 시도의 확인 필요 표식이 있었습니다.
    expect(unknownSeenAtOrderCreate).toEqual({
      memberId: member.id,
      state: 'unknown',
      attemptedAt: expect.any(String),
      inFlight: true,
      sentAt: expect.any(String),
    });
  });

  it('접수가 확정돼도 다른 탭이 남긴 다른 시도의 확인 필요 표식은 지우지 않는다', async () => {
    const user = userEvent.setup();
    const otherTabAttemptedAt = '2026-12-01T09:00:00.000Z';
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => {
      writeOtherTabUnknownAttempt(otherTabAttemptedAt);
      return receipt;
    });
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);

    await waitFor(() => expect(apiMocks.routerPush).toHaveBeenCalledWith('/checkout/complete'));
    expect(readMemberRecord(orderRetryStorageKey(member.id))).toEqual({
      memberId: member.id,
      state: 'unknown',
      attemptedAt: otherTabAttemptedAt,
    });
  });

  it('거절이 확정돼도 다른 탭이 남긴 다른 시도의 확인 필요 표식은 지우지 않는다', async () => {
    const user = userEvent.setup();
    const otherTabAttemptedAt = '2026-12-01T09:00:00.000Z';
    const createFromCheckout = vi.fn(async (_input: CheckoutOrderInput) => {
      writeOtherTabUnknownAttempt(otherTabAttemptedAt);
      throw new ApiError('HTTP', '입력값이 올바르지 않습니다.', { status: 400 });
    });
    configureApi({
      productResponses: new Map([[productWithOption.id, productWithOption]]),
      createFromCheckout,
    });
    saveDirectPaymentIntent();
    renderPaymentPage();

    await agreeAndPay(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(acceptanceCheckMessage);
    expect(readMemberRecord(orderRetryStorageKey(member.id))).toEqual({
      memberId: member.id,
      state: 'unknown',
      attemptedAt: otherTabAttemptedAt,
    });
  });
});

describe('ShippingPageView 저장 배송지 목록', () => {
  // packages/api/src/mock/members.ts의 mem-001과 같은 값입니다(mock 패키지 하위 경로는 export되지 않음).
  const mockBuyer: Member = {
    id: 'mem-001',
    email: 'buyer@example.com',
    name: '김구매',
    phone: '010-0000-0001',
    joinedAt: '2026-03-02T09:00:00+09:00',
    pointBalance: 3200,
  };
  const mockApiConfig: MockApiConfig = {
    mode: 'mock',
    baseUrl: '',
    mockLatencyMs: 0,
    mockScenario: 'normal',
    isProduction: false,
    isMockAllowedInProduction: false,
  };

  function renderShippingPageOnly() {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <MemberSessionProvider>
          <CheckoutProvider>
            <CartProvider>
              <ShippingPageView />
            </CartProvider>
          </CheckoutProvider>
        </MemberSessionProvider>
      </QueryClientProvider>,
    );
  }

  it('shows both mock addresses of mem-001 in the saved address list', async () => {
    const user = userEvent.setup();
    apiMocks.getCurrentUser.mockResolvedValue(mockBuyer);
    // 목 API가 로그인 회원(mem-001) 기준으로 돌려주는 배송지를 그대로 씁니다.
    const mockApi = createMockApi(mockApiConfig, { getCurrentMember: async () => mockBuyer });
    configureApi({ listAddresses: () => mockApi.addresses.list() });
    savePaymentCart();
    renderShippingPageOnly();

    await user.click(await screen.findByRole('button', { name: '변경' }));
    const savedAddressGroup = await screen.findByRole('group', { name: '저장 배송지' });

    // packages/api/src/mock/addresses.ts의 addr-001(본사, 기본 배송지)과 addr-002(현장 사무소)
    const savedAddressRadios = within(savedAddressGroup).getAllByRole('radio');
    expect(savedAddressRadios).toHaveLength(2);
    expect(within(savedAddressGroup).getByRole('radio', { name: /김구매/ })).toBeChecked();
    expect(within(savedAddressGroup).getByText('김구매')).toBeInTheDocument();
    expect(within(savedAddressGroup).getByText('010-0000-0001')).toBeInTheDocument();
    expect(
      within(savedAddressGroup).getByText('서울특별시 예시구 예시로 1', { exact: false }),
    ).toBeInTheDocument();
    expect(within(savedAddressGroup).getByText('이현장')).toBeInTheDocument();
    expect(within(savedAddressGroup).getByText('010-0000-0002')).toBeInTheDocument();
    expect(
      within(savedAddressGroup).getByText('경기도 예시시 현장길 22', { exact: false }),
    ).toBeInTheDocument();
  });
});

describe('PaymentPageView order coupons and discount rows', () => {
  const lockedCoupon: OrderPreviewCoupon = {
    ...orderCoupon,
    memberCouponId: 12,
    name: '조건 미달 쿠폰',
    minOrderAmount: 50_000,
    expectedDiscountAmount: 0,
    applicable: false,
    unavailableReason: 'COUPON_MINIMUM_ORDER_NOT_MET',
  };
  const bigCoupon: OrderPreviewCoupon = {
    ...orderCoupon,
    memberCouponId: 13,
    name: '큰 쿠폰',
    expectedDiscountAmount: 3000,
  };
  const productCoupon: OrderPreviewCoupon = {
    ...orderCoupon,
    memberCouponId: 14,
    name: '상품 쿠폰',
    couponType: 'PRODUCT',
  };

  function previewWith(overrides: Partial<OrderPreview> = {}): OrderPreview {
    return { ...orderPreview, pointBalance: 5000, maxUsablePoints: 5000, ...overrides };
  }

  it('lists only order coupons sorted by applicability and expected discount, with local reasons', async () => {
    configureApi({
      previewOrder: async () =>
        previewWith({ availableCoupons: [lockedCoupon, orderCoupon, productCoupon, bigCoupon] }),
    });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();

    const select = await screen.findByLabelText('주문 쿠폰');
    const labels = within(select)
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(labels).toEqual([
      '쿠폰 사용 안 함',
      '큰 쿠폰 · 약 ₩3,000 할인 예상',
      '테스트 쿠폰 · 약 ₩1,000 할인 예상',
      '조건 미달 쿠폰 · 사용 불가 (₩50,000 이상 주문 시 사용)',
    ]);
    expect(screen.getByRole('option', { name: /조건 미달 쿠폰/ })).toBeDisabled();
    expect(within(select).queryByRole('option', { name: /상품 쿠폰/ })).not.toBeInTheDocument();
  });

  it('shows the server discount for the chosen coupon and keeps options while refetching', async () => {
    const user = userEvent.setup();
    let pendingResolve: ((preview: OrderPreview) => void) | undefined;
    const previewOrder = vi.fn(async (input?: OrderPreviewInput) => {
      if (input?.memberCouponId === 11)
        return new Promise<OrderPreview>((resolve) => {
          pendingResolve = resolve;
        });
      return previewWith({ availableCoupons: [orderCoupon] });
    });
    configureApi({ previewOrder });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();

    const select = await screen.findByLabelText('주문 쿠폰');
    await waitFor(() => expect(select).toBeEnabled());
    await user.selectOptions(select, '11');

    expect(await screen.findByText('할인액 확인 중…')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /테스트 쿠폰/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /주문 접수하기/ })).toBeDisabled();
    await act(async () =>
      pendingResolve?.(
        previewWith({
          availableCoupons: [orderCoupon],
          discountAmount: 1000,
          couponDiscountAmount: 1000,
          totalAmount: 20_000,
        }),
      ),
    );
    expect(await screen.findByText('쿠폰 할인 ₩1,000 적용')).toBeInTheDocument();
    expect(previewOrder.mock.calls.at(-1)?.[0]).toMatchObject({ memberCouponId: 11 });
  });

  it('releases a selected coupon that is no longer applicable and says so', async () => {
    const user = userEvent.setup();
    configureApi({
      previewOrder: async (input) =>
        input?.memberCouponId === 11
          ? previewWith({ availableCoupons: [{ ...orderCoupon, applicable: false }] })
          : previewWith({ availableCoupons: [orderCoupon] }),
    });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    const select = await screen.findByLabelText('주문 쿠폰');
    await waitFor(() => expect(select).toBeEnabled());
    await user.selectOptions(select, '11');

    expect(
      await screen.findByText('선택한 쿠폰을 사용할 수 없게 되어 해제했어요.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('주문 쿠폰')).toHaveValue(''));
  });

  it('shows an empty state when there is no order coupon', async () => {
    configureApi({ previewOrder: async () => previewWith({ availableCoupons: [productCoupon] }) });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    const select = await screen.findByLabelText('주문 쿠폰');
    await waitFor(() => expect(select).toBeDisabled());
    expect(screen.getByRole('option', { name: '사용 가능한 주문 쿠폰이 없어요' })).toBeVisible();
  });

  it('locks points when coupons cannot be combined with points and clears the typed amount', async () => {
    const user = userEvent.setup();
    const previewOrder = vi.fn(async (_input?: OrderPreviewInput) =>
      previewWith({ availableCoupons: [orderCoupon], couponWithPointsAllowed: false }),
    );
    configureApi({ previewOrder });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    const select = await screen.findByLabelText('주문 쿠폰');
    await waitFor(() => expect(select).toBeEnabled());
    const points = screen.getByLabelText('적립금');
    await user.clear(points);
    await user.type(points, '500');
    await user.selectOptions(select, '11');

    expect(await screen.findByText('쿠폰을 선택해 적립금 사용이 해제됐어요.')).toBeInTheDocument();
    expect(points).toBeDisabled();
    expect(points).toHaveValue(0);
    expect(
      screen.getByText('쿠폰과 적립금은 함께 쓸 수 없어요. 쿠폰을 해제하면 적립금을 쓸 수 있어요.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '전액 사용' })).toBeDisabled();
    expect(previewOrder.mock.calls.at(-1)?.[0]).toMatchObject({
      memberCouponId: 11,
      pointsToUse: 0,
    });
  });

  it('shows the discount total with server item breakdown, or only the total when they disagree', async () => {
    configureApi({
      previewOrder: async () =>
        previewWith({
          discountAmount: 2800,
          couponDiscountAmount: 1000,
          businessDiscountAmount: 1800,
          firstPurchaseDiscountAmount: 0,
          totalAmount: 18_200,
        }),
    });
    savePaymentCart();
    const { unmount } = renderPaymentPage();
    await expectPaymentIntegrationNotice();
    expect(await screen.findByText('-₩2,800')).toBeInTheDocument();
    expect(screen.getByText('쿠폰 할인')).toBeInTheDocument();
    expect(screen.getByText('사업자 할인')).toBeInTheDocument();
    expect(screen.queryByText('첫 구매 할인')).not.toBeInTheDocument();
    unmount();

    configureApi({
      previewOrder: async () =>
        previewWith({
          discountAmount: 2800,
          couponDiscountAmount: 1000,
          businessDiscountAmount: 0,
        }),
    });
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    expect(await screen.findByText('-₩2,800')).toBeInTheDocument();
    expect(screen.queryByText('쿠폰 할인')).not.toBeInTheDocument();
    expect(screen.queryByText('사업자 할인')).not.toBeInTheDocument();
  });

  it('recovers from a documented 409 rejection: refetches the preview, warns, and allows ordering again', async () => {
    const user = userEvent.setup();
    const previewOrder = vi.fn(async (_input?: OrderPreviewInput) => previewWith());
    const createFromCheckout = vi
      .fn<ShopApi['orders']['createFromCheckout']>()
      .mockRejectedValueOnce(
        new ApiError('HTTP', '서버 원문', {
          status: 409,
          serverCode: 'FIRST_PURCHASE_DISCOUNT_UNAVAILABLE',
        }),
      )
      .mockResolvedValue(receipt);
    configureApi({ previewOrder, createFromCheckout });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    const callsBefore = previewOrder.mock.calls.length;
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));

    expect(
      await screen.findByText(
        '주문서 금액을 다시 불러왔어요. 할인이 달라졌을 수 있으니 확인 후 다시 주문해 주세요.',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(previewOrder.mock.calls.length).toBeGreaterThan(callsBefore));
    const retryButton = screen.getByRole('button', { name: '주문 접수하기 (1)' });
    await waitFor(() => expect(retryButton).toBeEnabled());
    await user.click(retryButton);
    await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(2));
    // 확정 거절 뒤 재주문은 새 Idempotency-Key를 씁니다.
    expect(createFromCheckout.mock.calls[1]?.[1]).not.toBe(createFromCheckout.mock.calls[0]?.[1]);
  });

  it('uses a new Idempotency-Key after the coupon selection changes', async () => {
    const user = userEvent.setup();
    const createFromCheckout = vi
      .fn<ShopApi['orders']['createFromCheckout']>()
      .mockRejectedValueOnce(new ApiError('INVALID_CREDENTIALS', '로그인 필요'))
      .mockResolvedValue(receipt);
    configureApi({
      previewOrder: async () => previewWith({ availableCoupons: [orderCoupon] }),
      createFromCheckout,
    });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    const orderButton = screen.getByRole('button', { name: '주문 접수하기 (1)' });
    await waitFor(() => expect(orderButton).toBeEnabled());
    await user.click(orderButton);
    await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(1));

    const select = screen.getByLabelText('주문 쿠폰');
    await waitFor(() => expect(select).toBeEnabled());
    await user.selectOptions(select, '11');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '주문 접수하기 (1)' })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: '주문 접수하기 (1)' }));
    await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(2));
    expect(createFromCheckout.mock.calls[1]?.[1]).not.toBe(createFromCheckout.mock.calls[0]?.[1]);
    expect(createFromCheckout.mock.calls[1]?.[0]).toMatchObject({ memberCouponId: 11 });
  });

  it('shows a local message and releases coupons when the preview is rejected with a documented coupon code', async () => {
    const user = userEvent.setup();
    const previewOrder = vi.fn(async (input?: OrderPreviewInput) => {
      if (input?.memberCouponId === 11)
        throw new ApiError('HTTP', '서버 원문 노출 금지', {
          status: 409,
          serverCode: 'COUPON_NOT_COMBINABLE',
        });
      return previewWith({ availableCoupons: [orderCoupon] });
    });
    configureApi({ previewOrder });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    const select = await screen.findByLabelText('주문 쿠폰');
    await waitFor(() => expect(select).toBeEnabled());
    await user.selectOptions(select, '11');

    expect(
      await screen.findByText('선택한 쿠폰은 함께 사용할 수 없습니다. 쿠폰을 다시 선택해 주세요.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('서버 원문 노출 금지')).not.toBeInTheDocument();
    // 구체 문구가 있으면 일반 오류 문구는 중복으로 보이지 않습니다.
    expect(screen.queryByText('주문 금액을 확인하지 못했습니다.')).not.toBeInTheDocument();
    expect(
      screen.queryByText('쿠폰 정보를 불러오지 못했어요. 다시 시도해 주세요.'),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('주문 쿠폰')).toHaveValue(''));
    // 해제 뒤 쿠폰 없이 다시 조회돼 주문서를 계속 쓸 수 있습니다.
    await waitFor(() =>
      expect(previewOrder.mock.calls.at(-1)?.[0]?.memberCouponId ?? null).toBeNull(),
    );
    expect(screen.getByLabelText('주문 쿠폰')).toBeEnabled();
  });
});

describe('PaymentPageView item (product) coupons', () => {
  const productCouponA: OrderPreviewCoupon = {
    ...orderCoupon,
    memberCouponId: 21,
    name: '첫째 상품 쿠폰',
    couponType: 'PRODUCT',
    expectedDiscountAmount: 2000,
    applicableSkuIds: [123],
  };
  const productCouponOtherSku: OrderPreviewCoupon = {
    ...productCouponA,
    memberCouponId: 22,
    name: '다른 옵션 전용 쿠폰',
    applicableSkuIds: [456],
  };
  const sharedProductCoupon: OrderPreviewCoupon = {
    ...productCouponA,
    memberCouponId: 23,
    name: '공용 상품 쿠폰',
    applicableSkuIds: [123, 456],
  };
  const secondProduct: Product = {
    ...product,
    id: '3',
    name: '둘째 상품',
    skus: [{ ...product.skus![0]!, id: '456' }],
  };

  function previewWith(overrides: Partial<OrderPreview> = {}): OrderPreview {
    return { ...orderPreview, pointBalance: 5000, maxUsablePoints: 5000, ...overrides };
  }

  function saveTwoItemCart() {
    const secondItem = {
      ...serverCart.items[0]!,
      skuId: 456,
      productId: 3,
      productName: '둘째 상품',
    };
    activeServerCart = {
      ...serverCart,
      items: [serverCart.items[0]!, secondItem],
      orderableCount: 2,
    };
    window.sessionStorage.setItem(
      CHECKOUT_SELECTION_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        cartItemIds: ['server-cart-123', 'server-cart-456'],
        selectionMode: 'explicit',
        checkoutStarted: true,
      }),
    );
  }

  async function findItemSelect(name: string) {
    return screen.findByLabelText(`${name} 상품 쿠폰`);
  }

  it('shows only coupons that fit the item and no select when none fit', async () => {
    configureApi({
      previewOrder: async () =>
        previewWith({ availableCoupons: [productCouponA, productCouponOtherSku, orderCoupon] }),
    });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();

    const select = await findItemSelect('테스트 상품');
    expect(
      within(select).getByRole('option', { name: /첫째 상품 쿠폰 · 최대 약 ₩2,000 할인 예상/ }),
    ).toBeInTheDocument();
    expect(
      within(select).queryByRole('option', { name: /다른 옵션 전용/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('상품 보기').closest('details')).toHaveAttribute('open');
  });

  it('renders no item select when the preview has no product coupon', async () => {
    configureApi({ previewOrder: async () => previewWith({ availableCoupons: [orderCoupon] }) });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    await screen.findByLabelText('주문 쿠폰');
    expect(screen.queryByLabelText('테스트 상품 상품 쿠폰')).not.toBeInTheDocument();
  });

  it('sends the chosen item coupon in the preview and the same items in the order request', async () => {
    const user = userEvent.setup();
    const previewOrder = vi.fn(async (_input?: OrderPreviewInput) =>
      previewWith({ availableCoupons: [productCouponA] }),
    );
    const createFromCheckout = configureApi({ previewOrder });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    await user.selectOptions(await findItemSelect('테스트 상품'), '21');

    expect(await screen.findByText('상품 쿠폰 첫째 상품 쿠폰 적용')).toBeInTheDocument();
    await waitFor(() =>
      expect(previewOrder.mock.calls.at(-1)?.[0]?.items).toEqual([
        { skuId: 123, quantity: 1, memberCouponId: 21 },
      ]),
    );
    await user.click(screen.getByRole('checkbox', { name: '전체 동의' }));
    const orderButton = screen.getByRole('button', { name: '주문 접수하기 (1)' });
    await waitFor(() => expect(orderButton).toBeEnabled());
    await user.click(orderButton);
    await waitFor(() => expect(createFromCheckout).toHaveBeenCalledTimes(1));
    expect(createFromCheckout.mock.calls[0]?.[0].items).toEqual(
      previewOrder.mock.calls.at(-1)?.[0]?.items,
    );
  });

  it('works on the direct checkout path too', async () => {
    const user = userEvent.setup();
    const previewOrder = vi.fn(async (_input?: OrderPreviewInput) =>
      previewWith({ availableCoupons: [productCouponA] }),
    );
    configureApi({
      previewOrder,
      productResponses: new Map([[productWithOption.id, productWithOption]]),
    });
    saveDirectPaymentIntent();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    await user.selectOptions(await findItemSelect(productWithOption.name), '21');
    await waitFor(() =>
      expect(previewOrder.mock.calls.at(-1)?.[0]?.items?.[0]).toMatchObject({
        skuId: 123,
        memberCouponId: 21,
      }),
    );
  });

  it('disables a coupon already used on another item', async () => {
    const user = userEvent.setup();
    configureApi({
      previewOrder: async () => previewWith({ availableCoupons: [sharedProductCoupon] }),
      productResponses: new Map([[secondProduct.id, secondProduct]]),
    });
    saveTwoItemCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    await user.selectOptions(await findItemSelect('테스트 상품'), '23');

    const otherSelect = await findItemSelect('둘째 상품');
    await waitFor(() =>
      expect(
        within(otherSelect).getByRole('option', { name: /다른 상품에 적용 중/ }),
      ).toBeDisabled(),
    );
  });

  it('blocks order and item coupons against each other when the policy is exclusive, without auto-clearing', async () => {
    const user = userEvent.setup();
    configureApi({
      previewOrder: async () =>
        previewWith({
          availableCoupons: [productCouponA, orderCoupon],
          productAndOrderCouponAllowed: false,
        }),
    });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    expect(
      await screen.findByText('상품 쿠폰과 주문 쿠폰은 둘 중 하나만 쓸 수 있어요.'),
    ).toBeInTheDocument();

    const itemSelect = await findItemSelect('테스트 상품');
    await user.selectOptions(itemSelect, '21');
    await waitFor(() => expect(screen.getByLabelText('주문 쿠폰')).toBeDisabled());
    expect(
      screen.getByText('상품 쿠폰을 사용 중이라 주문 쿠폰은 함께 쓸 수 없어요.'),
    ).toBeInTheDocument();
    expect(itemSelect).toHaveValue('21');

    await user.selectOptions(itemSelect, '');
    await waitFor(() => expect(screen.getByLabelText('주문 쿠폰')).toBeEnabled());
    await user.selectOptions(screen.getByLabelText('주문 쿠폰'), '11');
    await waitFor(() => expect(itemSelect).toBeDisabled());
    expect(
      screen.getByText('주문 쿠폰을 사용 중이라 상품 쿠폰은 함께 쓸 수 없어요.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('주문 쿠폰')).toHaveValue('11');
  });

  it('shows no exclusivity notice when both coupon kinds are allowed together', async () => {
    configureApi({
      previewOrder: async () => previewWith({ availableCoupons: [productCouponA, orderCoupon] }),
    });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    await findItemSelect('테스트 상품');
    expect(screen.queryByText(/둘 중 하나만 쓸 수 있어요/)).not.toBeInTheDocument();
  });

  it('releases an item coupon the server no longer offers and says so', async () => {
    const user = userEvent.setup();
    configureApi({
      previewOrder: async (input) =>
        input?.items[0]?.memberCouponId === 21
          ? previewWith({ availableCoupons: [{ ...productCouponA, applicable: false }] })
          : previewWith({ availableCoupons: [productCouponA] }),
    });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    const select = await findItemSelect('테스트 상품');
    await user.selectOptions(select, '21');

    expect(
      await screen.findByText('선택한 상품 쿠폰을 사용할 수 없게 되어 해제했어요.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('테스트 상품 상품 쿠폰')).toHaveValue(''));
  });

  it('locks points when an item coupon is chosen and points cannot be combined with coupons', async () => {
    const user = userEvent.setup();
    const previewOrder = vi.fn(async (_input?: OrderPreviewInput) =>
      previewWith({ availableCoupons: [productCouponA], couponWithPointsAllowed: false }),
    );
    configureApi({ previewOrder });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    const select = await findItemSelect('테스트 상품');
    const points = screen.getByLabelText('적립금');
    await user.clear(points);
    await user.type(points, '500');
    await user.selectOptions(select, '21');

    expect(await screen.findByText('쿠폰을 선택해 적립금 사용이 해제됐어요.')).toBeInTheDocument();
    expect(points).toBeDisabled();
    expect(previewOrder.mock.calls.at(-1)?.[0]).toMatchObject({ pointsToUse: 0 });
  });
});

describe('PaymentPageView preview rejection recovery branches', () => {
  const productCoupon: OrderPreviewCoupon = {
    ...orderCoupon,
    memberCouponId: 21,
    name: '품목 쿠폰',
    couponType: 'PRODUCT',
    applicableSkuIds: [123],
  };
  const base = (overrides: Partial<OrderPreview> = {}): OrderPreview => ({
    ...orderPreview,
    pointBalance: 5000,
    maxUsablePoints: 5000,
    ...overrides,
  });

  it.each([
    ['POINTS_INSUFFICIENT', 409, '보유 적립금이 부족합니다. 사용할 적립금을 줄여 주세요.'],
    ['POINTS_EXCEED_ORDER', 400, '쿠폰 할인 후 상품 금액보다 많은 적립금을 사용할 수 없습니다.'],
  ])('resets points to 0 with a local message on %s', async (serverCode, status, message) => {
    const user = userEvent.setup();
    configureApi({
      previewOrder: async (input) => {
        if ((input?.pointsToUse ?? 0) > 0)
          throw new ApiError('HTTP', '서버 원문 노출 금지', { status, serverCode });
        return base();
      },
    });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    const points = screen.getByLabelText('적립금');
    await waitFor(() => expect(points).toBeEnabled());
    await user.clear(points);
    await user.type(points, '500');

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText('서버 원문 노출 금지')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('적립금')).toHaveValue(0));
  });

  it('releases a chosen item coupon when the preview is rejected with a coupon code', async () => {
    const user = userEvent.setup();
    configureApi({
      previewOrder: async (input) => {
        if (input?.items[0]?.memberCouponId === 21)
          throw new ApiError('HTTP', '서버 원문 노출 금지', {
            status: 409,
            serverCode: 'COUPON_TARGET_MISMATCH',
          });
        return base({ availableCoupons: [productCoupon] });
      },
    });
    savePaymentCart();
    renderPaymentPage();
    await expectPaymentIntegrationNotice();
    await user.selectOptions(await screen.findByLabelText('테스트 상품 상품 쿠폰'), '21');

    expect(
      await screen.findByText(
        '선택한 쿠폰을 쓸 수 없는 상품이 있습니다. 쿠폰을 다시 선택해 주세요.',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('테스트 상품 상품 쿠폰')).toHaveValue(''));
  });
});
