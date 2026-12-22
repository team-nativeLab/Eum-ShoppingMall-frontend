import type { Coupon, CouponOffer } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CouponsView } from './mypage-benefit-sections';

vi.mock('@/lib/shop-api', () => ({ getShopApi: vi.fn() }));

const baseCoupon: Coupon = {
  id: 'cpn-1',
  name: '카테고리 쿠폰',
  discountType: 'amount',
  discountValue: 3000,
  minOrderAmount: 10_000,
  expiresAt: '2099-12-31T23:59:59+09:00',
  isUsed: false,
  couponType: 'PRODUCT',
  targetType: 'CATEGORIES',
  memberTarget: 'BUSINESS',
  productIds: [],
  categoryIds: ['7'],
};

const baseOffer: CouponOffer = {
  id: 'offer-1',
  name: '관리자 지급 쿠폰',
  discountType: 'amount',
  discountValue: 1000,
  minOrderAmount: 0,
  expiresAt: '2099-12-31T23:59:59+09:00',
  issueMethod: 'admin',
  isAcquired: false,
  couponType: 'ORDER',
  targetType: 'ALL',
  memberTarget: 'PERSONAL',
  productIds: [],
  categoryIds: [],
};

function renderCoupons(coupons: Coupon[], offers: CouponOffer[]) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <CouponsView coupons={coupons} offers={offers} memberId="mem-1" />
    </QueryClientProvider>,
  );
}

describe('CouponsView', () => {
  it('shows coupon type, member target and target scope without exposing IDs', () => {
    renderCoupons([baseCoupon], []);
    expect(screen.getByText('상품 쿠폰')).toBeInTheDocument();
    // BUSINESS 값은 파싱만 허용하고 전용 배지는 보이지 않습니다.
    expect(screen.queryByText('사업자 전용')).not.toBeInTheDocument();
    expect(screen.getByText('일부 카테고리')).toBeInTheDocument();
    expect(screen.queryByText('7')).not.toBeInTheDocument();
  });

  it('shows the used date, or just a used label when usedAt is missing', async () => {
    const user = userEvent.setup();
    renderCoupons(
      [
        {
          ...baseCoupon,
          id: 'a',
          isUsed: true,
          status: 'used',
          usedAt: '2099-01-02T00:00:00+09:00',
        },
        { ...baseCoupon, id: 'b', name: '날짜 없음', isUsed: true, status: 'used' },
      ],
      [],
    );
    await user.click(screen.getByText('사용 완료 · 만료'));
    expect(screen.getByText(/사용$/, { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('사용 완료', { selector: 'p' })).toBeInTheDocument();
  });

  it('offers no get button for admin-issued coupons and explains why', () => {
    renderCoupons([], [baseOffer, { ...baseOffer, id: 'offer-2', isAcquired: true }]);
    expect(screen.getByText('관리자가 발급하는 쿠폰이에요')).toBeInTheDocument();
    expect(screen.getByText('관리자 발급, 이미 받음')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '쿠폰 받기' })).not.toBeInTheDocument();
  });
});
