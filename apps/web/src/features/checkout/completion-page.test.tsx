import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { CompletedCheckout } from './checkout-context';
import { CompletionPageView } from './completion-page';

interface CompletionMocks {
  apiMode: string;
  receipt: CompletedCheckout | null;
  checkoutOwnerMemberId: string | null;
  memberId: string | null;
  memberStatus: 'loading' | 'ready' | 'error';
  resetCheckout: Mock;
  routerPush: Mock;
}

const apiMocks: CompletionMocks = vi.hoisted(() => ({
  apiMode: 'mock',
  receipt: null,
  checkoutOwnerMemberId: 'member-a',
  memberId: 'member-a',
  memberStatus: 'ready',
  resetCheckout: vi.fn(),
  routerPush: vi.fn(),
}));

vi.mock('@/lib/api-config', () => ({ getWebApiConfig: () => ({ mode: apiMocks.apiMode }) }));
vi.mock('./checkout-context', () => ({
  useCheckout: () => ({
    receipt: apiMocks.receipt,
    checkoutOwnerMemberId: apiMocks.checkoutOwnerMemberId,
    resetCheckout: apiMocks.resetCheckout,
  }),
}));
vi.mock('@/features/auth/member-session', () => ({
  useMemberSession: () => ({
    member: apiMocks.memberId ? { id: apiMocks.memberId } : null,
    status: apiMocks.memberStatus,
  }),
}));
vi.mock('@/features/cart/cart-context', () => ({
  useCartStatus: () => ({ orderCleanupError: null }),
  useCartActions: () => ({ retryRestore: vi.fn() }),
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

const shippingAddress = {
  id: 'completion-test-address',
  label: '집',
  recipientName: '홍길동',
  phone: '010-1234-5678',
  postalCode: '12345',
  address1: '서울시 강남구',
  address2: '101동',
  isDefault: true,
};

const realReceipt: CompletedCheckout = {
  orderNumber: 'EUM-ORDER-1',
  paymentTotal: 15000,
  expiresAt: '2026-12-02T10:00:00+09:00',
  pointsUsed: 0,
  productTotal: 12000,
  discountTotal: 0,
  shippingFee: 3000,
  paymentMethod: 'bankTransfer',
  paymentMethodLabel: '계좌 이체',
  shippingAddress,
};

const mockReceipt: CompletedCheckout = {
  orderNumber: 'MOCK-ORDER-1',
  productTotal: 18000,
  discountTotal: 0,
  shippingFee: 3000,
  pointsUsed: 0,
  paymentTotal: 21000,
  paymentMethod: 'bankTransfer',
  paymentMethodLabel: '계좌 이체',
  shippingAddress,
};

beforeEach(() => {
  apiMocks.apiMode = 'real';
  apiMocks.receipt = realReceipt;
  apiMocks.checkoutOwnerMemberId = 'member-a';
  apiMocks.memberId = 'member-a';
  apiMocks.memberStatus = 'ready';
  apiMocks.resetCheckout.mockReset();
  apiMocks.routerPush.mockReset();
});

describe('CompletionPageView', () => {
  it('회원 A 영수증은 회원 B 로그인 직후 DOM과 접근성 트리에 표시하지 않는다', () => {
    const { rerender } = render(<CompletionPageView />);

    apiMocks.memberId = 'member-b';
    rerender(<CompletionPageView />);

    expect(
      screen.getByRole('heading', { name: '주문 결과를 확인할 수 없습니다' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('홍길동')).not.toBeInTheDocument();
    expect(screen.queryByText('010-1234-5678')).not.toBeInTheDocument();
    expect(screen.queryByText(/서울시 강남구/)).not.toBeInTheDocument();
    expect(screen.queryByText('12345')).not.toBeInTheDocument();
  });

  it('세션 확인 중 오류가 나면 영수증 개인정보를 숨긴다', () => {
    apiMocks.memberStatus = 'error';
    apiMocks.memberId = null;
    render(<CompletionPageView />);

    expect(
      screen.getByRole('heading', { name: '주문 결과를 확인할 수 없습니다' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('홍길동')).not.toBeInTheDocument();
    expect(screen.queryByText('010-1234-5678')).not.toBeInTheDocument();
    expect(screen.queryByText(/서울시 강남구/)).not.toBeInTheDocument();
    expect(screen.queryByText('12345')).not.toBeInTheDocument();
  });

  it('로그아웃 상태에서는 이전 checkout 영수증을 렌더하지 않는다', () => {
    apiMocks.memberId = null;
    render(<CompletionPageView />);

    expect(
      screen.getByRole('heading', { name: '주문 결과를 확인할 수 없습니다' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('홍길동')).not.toBeInTheDocument();
    expect(screen.queryByText('010-1234-5678')).not.toBeInTheDocument();
    expect(screen.queryByText(/서울시 강남구/)).not.toBeInTheDocument();
  });

  it('세션 복원 중에는 영수증 개인정보 없이 로딩 상태를 표시한다', () => {
    apiMocks.memberStatus = 'loading';
    render(<CompletionPageView />);

    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    expect(screen.queryByText('홍길동')).not.toBeInTheDocument();
    expect(screen.queryByText('010-1234-5678')).not.toBeInTheDocument();
    expect(screen.queryByText(/서울시 강남구/)).not.toBeInTheDocument();
  });

  it('real 모드에서는 주문 접수와 결제 미완료 문구, 결제 기한을 보여 준다', () => {
    render(<CompletionPageView />);

    expect(
      screen.getByText('주문이 접수되었습니다. 결제는 아직 완료되지 않았습니다.'),
    ).toBeInTheDocument();
    expect(screen.getByText('EUM-ORDER-1')).toBeInTheDocument();
    expect(screen.getByText('결제 기한')).toBeInTheDocument();
    expect(screen.getByText('상품 금액')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '주문 상세 보기' })).toHaveAttribute(
      'href',
      '/mypage/orders/EUM-ORDER-1',
    );
  });

  it('real 모드에서는 데모 문구와 결제 수단 행을 보여 주지 않는다', () => {
    render(<CompletionPageView />);

    expect(screen.queryByText(/데모/)).not.toBeInTheDocument();
    expect(screen.queryByText('결제 수단')).not.toBeInTheDocument();
    expect(screen.queryByText('계좌 이체')).not.toBeInTheDocument();
    expect(screen.queryByText('사용 적립금')).not.toBeInTheDocument();
  });

  it('real 모드에서 금액 내역이 없으면 해당 행을 숨기고 결제 예정 금액만 보여 준다', () => {
    apiMocks.receipt = {
      orderNumber: 'EUM-ORDER-1',
      paymentTotal: 15000,
      expiresAt: '2026-12-02T10:00:00+09:00',
      pointsUsed: 0,
      paymentMethod: 'bankTransfer',
      paymentMethodLabel: '계좌 이체',
      shippingAddress,
    };
    render(<CompletionPageView />);

    expect(screen.queryByText('상품 금액')).not.toBeInTheDocument();
    expect(screen.queryByText('할인')).not.toBeInTheDocument();
    expect(screen.queryByText('배송비')).not.toBeInTheDocument();
    expect(screen.getByText('결제 예정 금액')).toBeInTheDocument();
  });

  it('mock 모드에서는 기존 데모 문구와 결제 수단 행을 그대로 보여 준다', () => {
    apiMocks.apiMode = 'mock';
    apiMocks.receipt = mockReceipt;
    render(<CompletionPageView />);

    expect(screen.getByRole('heading', { name: '주문이 완료되었습니다' })).toBeInTheDocument();
    expect(screen.getByText(/데모 주문 내역을 만들었습니다/)).toBeInTheDocument();
    expect(screen.getByText('결제 수단')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '주문 내역 보기' })).toHaveAttribute(
      'href',
      '/mypage/orders',
    );
    expect(screen.queryByText('결제 기한')).not.toBeInTheDocument();
  });

  it('real 모드에서 주문번호 형식이 안전하지 않으면 상세 링크 대신 주문 내역 링크를 보여 준다', () => {
    apiMocks.receipt = { ...realReceipt, orderNumber: '..' };
    render(<CompletionPageView />);

    expect(screen.queryByRole('link', { name: '주문 상세 보기' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '주문 내역 보기' })).toHaveAttribute(
      'href',
      '/mypage/orders',
    );
  });

  it('쇼핑 계속하기 버튼은 checkout을 초기화하고 검색 화면으로 이동한다', async () => {
    const user = userEvent.setup();
    render(<CompletionPageView />);

    await user.click(screen.getByRole('button', { name: '쇼핑 계속하기' }));

    expect(apiMocks.resetCheckout).toHaveBeenCalledTimes(1);
    expect(apiMocks.routerPush).toHaveBeenCalledWith('/search');
  });
});
