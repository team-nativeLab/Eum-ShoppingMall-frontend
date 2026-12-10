import { render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ShippingPageView } from './shipping-page';

const shippingMocks = vi.hoisted(() => ({
  routerPush: vi.fn(),
  setShipping: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: shippingMocks.routerPush }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/features/auth/member-session', () => ({
  useMemberSession: () => ({
    member: { id: 'member-1', name: '테스트 회원', email: 'member@example.com' },
    status: 'ready',
    refreshMember: vi.fn(),
  }),
}));
vi.mock('@/features/cart/cart-context', () => ({
  useCartStatus: () => ({ isOrderPending: false, orderCleanupError: null }),
  useCartActions: () => ({ retryRestore: vi.fn(), addToCart: vi.fn() }),
  useCart: () => ({
    cartItems: [{ id: 'cart-item-1', product: { name: '테스트 상품' }, quantity: 1 }],
    cartGroups: { orderableItems: [{ id: 'cart-item-1' }] },
    hasRestored: true,
    restoreError: null,
    orderCleanupError: null,
    isOrderPending: false,
    retryRestore: vi.fn(),
    serverCart: null,
  }),
}));
vi.mock('./checkout-context', () => ({
  useCheckout: () => ({
    isSelectionReady: true,
    checkoutOwnerMemberId: 'member-1',
    isOrderPending: false,
    shippingAddress: null,
    deliveryRequest: '',
    selectionSource: 'cart',
    checkoutStarted: true,
    cartItemIds: ['cart-item-1'],
    directLines: [],
    setShipping: shippingMocks.setShipping,
  }),
}));
vi.mock('./use-direct-checkout-items', () => ({
  useDirectCheckoutItems: () => ({ data: undefined, isPending: false, isFetching: false }),
}));
vi.mock('./use-checkout-queries', () => ({
  useAddressesQuery: () => ({
    data: [],
    isPending: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useCheckoutOptionsQuery: () => ({
    data: {},
    isError: false,
    isSuccess: true,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useOrderPreviewQuery: () => ({
    data: {
      itemAmount: 1000,
      pointsUsed: 0,
      shippingFee: 0,
      totalAmount: 1000,
      discountAmount: 0,
    },
    isError: false,
    isFetching: false,
  }),
  useRemoteAreaQuery: () => ({
    data: undefined,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('./checkout-utils', () => ({
  resolveCheckoutOptions: () => ({
    options: {
      freeShippingThreshold: 0,
      shippingFee: 0,
      deliveryRequests: [],
      shippingMethods: [{ id: 'parcel', label: '택배', description: '일반 배송' }],
      paymentMethods: [],
    },
  }),
}));
vi.mock('./direct-checkout-items', () => ({ buildServerCheckoutItems: () => null }));
// 주문 요약 패널은 제출 버튼만 대신 그려서, 이 테스트는 배송지 단계의 검증만 봅니다.
vi.mock('./checkout-common', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    CheckoutOrderSummary: ({
      buttonLabel,
      buttonDisabled,
      onSubmit,
    }: {
      buttonLabel: string;
      buttonDisabled: boolean;
      onSubmit: () => void;
    }) => (
      <button type="button" disabled={buttonDisabled} onClick={onSubmit}>
        {buttonLabel}
      </button>
    ),
  };
});

async function openNewAddressForm() {
  const user = userEvent.setup();
  render(<ShippingPageView />);
  await user.click(await screen.findByRole('button', { name: '새 배송지 입력' }));
  return user;
}

describe('ShippingPageView new address validation', () => {
  beforeEach(() => {
    shippingMocks.routerPush.mockReset();
    shippingMocks.setShipping.mockReset();
    shippingMocks.setShipping.mockReturnValue(true);
  });

  it('shows a field error on each invalid field and blocks progress', async () => {
    const user = await openNewAddressForm();

    await user.click(screen.getByRole('button', { name: '결제 단계로' }));

    const recipientInput = screen.getByLabelText('받는 분');
    expect(recipientInput).toHaveAttribute('aria-invalid', 'true');
    expect(recipientInput).toHaveAccessibleDescription('받는 분 이름을 입력해 주세요.');
    expect(screen.getByLabelText('연락처')).toHaveAccessibleDescription(
      '휴대폰 번호를 입력해 주세요.',
    );
    expect(screen.getByLabelText('우편번호')).toHaveAccessibleDescription(
      '우편번호를 입력해 주세요.',
    );
    expect(screen.getByLabelText('기본 주소')).toHaveAccessibleDescription('주소를 입력해 주세요.');
    expect(screen.getByLabelText('상세 주소')).not.toHaveAttribute('aria-invalid');
    expect(shippingMocks.setShipping).not.toHaveBeenCalled();
    expect(shippingMocks.routerPush).not.toHaveBeenCalled();
  });

  it('moves focus to the first invalid field in form order', async () => {
    const user = await openNewAddressForm();

    await user.type(screen.getByLabelText('받는 분'), '홍길동');
    await user.type(screen.getByLabelText('연락처'), '123');
    await user.type(screen.getByLabelText('우편번호'), '1234');
    await user.type(screen.getByLabelText('기본 주소'), '서울시 강남구');
    await user.click(screen.getByRole('button', { name: '결제 단계로' }));

    const phoneInput = screen.getByLabelText('연락처');
    expect(phoneInput).toHaveAccessibleDescription(
      '휴대폰 번호 형식을 확인해 주세요. 예: 010-1234-5678',
    );
    await waitFor(() => expect(phoneInput).toHaveFocus());
    expect(screen.getByLabelText('우편번호')).toHaveAccessibleDescription(
      '우편번호는 숫자 5자리로 입력해 주세요.',
    );
    expect(screen.getByLabelText('받는 분')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByRole('alert')).toHaveTextContent('배송지 입력 내용을 확인해 주세요.');
  });

  it('clears a field error as soon as that field is edited and proceeds when all fields are valid', async () => {
    const user = await openNewAddressForm();
    await user.click(screen.getByRole('button', { name: '결제 단계로' }));
    expect(screen.getByLabelText('받는 분')).toHaveAttribute('aria-invalid', 'true');

    await user.type(screen.getByLabelText('받는 분'), '홍길동');
    expect(screen.getByLabelText('받는 분')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('받는 분')).not.toHaveAccessibleDescription();

    await user.type(screen.getByLabelText('연락처'), '010-1234-5678');
    await user.type(screen.getByLabelText('우편번호'), '06236');
    await user.type(screen.getByLabelText('기본 주소'), '서울시 강남구 테헤란로');
    await user.click(screen.getByRole('button', { name: '결제 단계로' }));

    await waitFor(() => expect(shippingMocks.routerPush).toHaveBeenCalledWith('/checkout/payment'));
    expect(shippingMocks.setShipping).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientName: '홍길동',
        phone: '010-1234-5678',
        postalCode: '06236',
        address1: '서울시 강남구 테헤란로',
      }),
      '',
    );
    expect(within(document.body).queryByRole('alert')).not.toBeInTheDocument();
  });
});
