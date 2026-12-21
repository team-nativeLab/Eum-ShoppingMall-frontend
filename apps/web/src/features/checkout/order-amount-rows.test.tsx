import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OrderAmountRows } from './checkout-common';

function renderRows(props: Parameters<typeof OrderAmountRows>[0]) {
  return render(
    <dl>
      <OrderAmountRows {...props} />
    </dl>,
  );
}

describe('OrderAmountRows', () => {
  it('shows server breakdown rows that add up to the discount total and hides zero rows', () => {
    renderRows({
      amounts: {
        itemAmount: 20_000,
        discountAmount: 3000,
        couponDiscountAmount: 1000,
        businessDiscountAmount: 2000,
        firstPurchaseDiscountAmount: 0,
        pointsUsed: 0,
        shippingFee: 0,
      },
    });
    expect(screen.getByText('할인')).toBeInTheDocument();
    expect(screen.getByText('쿠폰 할인')).toBeInTheDocument();
    expect(screen.getByText('사업자 할인')).toBeInTheDocument();
    expect(screen.queryByText('첫 구매 할인')).not.toBeInTheDocument();
    expect(screen.queryByText('적립금')).not.toBeInTheDocument();
    expect(screen.getByText('배송비')).toBeInTheDocument();
  });

  it('shows only the total when the breakdown does not add up', () => {
    renderRows({
      amounts: { itemAmount: 20_000, discountAmount: 3000, couponDiscountAmount: 1000 },
    });
    expect(screen.getByText('할인')).toBeInTheDocument();
    expect(screen.queryByText('쿠폰 할인')).not.toBeInTheDocument();
  });

  it('hides the discount row when everything is zero and ignores undefined values', () => {
    renderRows({ amounts: { itemAmount: 20_000, discountAmount: 0, shippingFee: 3000 } });
    expect(screen.queryByText('할인')).not.toBeInTheDocument();
    expect(screen.getByText('상품 금액')).toBeInTheDocument();
  });

  it('uses the placeholder for missing values only when a label is given', () => {
    const { unmount } = renderRows({ amounts: null, unavailableLabel: '확인 중' });
    expect(screen.getAllByText('확인 중').length).toBeGreaterThanOrEqual(3);
    unmount();
    renderRows({ amounts: null });
    expect(screen.queryByText('상품 금액')).not.toBeInTheDocument();
  });
});
