'use client';

import { formatKrw } from '@eum/api/price';
import type { CartItem, CheckoutOptions, OrderPreview } from '@eum/api/types';
import { Button } from '@eum/ui/components/Button';
import { Icon } from '@eum/ui/components/Icon';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { cx } from '@eum/ui/lib/cx';
import { CircleAlert } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageContainer } from '@/components/page-container';
import { useCartActions, useCartStatus } from '@/features/cart/cart-context';
import { useCheckout } from './checkout-context';

export function CheckoutPageTitle({ children }: { children: ReactNode }) {
  const { isOrderPending: isCheckoutPending } = useCheckout();
  const { isOrderPending: isCartPending } = useCartStatus();
  const isOrderPending = isCheckoutPending || isCartPending;
  return (
    <div className="mb-24 flex flex-wrap items-center justify-between gap-16">
      <h1 className="text-h1">{children}</h1>
      {isOrderPending ? (
        <span aria-disabled="true" className="rounded-4 text-label-s text-text-3">
          장바구니로 돌아가기
        </span>
      ) : (
        <Link href="/cart" className="rounded-4 text-label-s text-text-2 underline focus-ring">
          장바구니로 돌아가기
        </Link>
      )}
    </div>
  );
}

export function CheckoutSection({
  title,
  aside,
  children,
  className,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx('rounded-12 border border-line p-24', className)}>
      <div className="mb-20 flex items-center justify-between gap-16">
        <h2 className="text-h3">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function CheckoutNotice({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-8 rounded-12 bg-warning-tint px-16 py-12 text-body-s text-warning">
      <Icon icon={CircleAlert} size={20} className="mt-1 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function CheckoutOrderSummary({
  cartItems,
  selectedCartItemIds,
  serverPreview,
  showPointsRow = true,
  amountsStatus = 'ready',
  buttonLabel,
  buttonDisabled = false,
  isPending = false,
  onSubmit,
  caption,
}: {
  cartItems: readonly CartItem[];
  selectedCartItemIds: readonly string[];
  options: CheckoutOptions;
  serverPreview?: OrderPreview;
  pointsToUse?: number;
  showPointsRow?: boolean;
  amountsStatus?: 'ready' | 'loading' | 'error';
  buttonLabel: string;
  buttonDisabled?: boolean;
  isPending?: boolean;
  onSubmit?: () => void;
  caption: string;
}) {
  const amounts = serverPreview
    ? {
        itemAmount: serverPreview.itemAmount,
        discountAmount: serverPreview.discountAmount,
        couponDiscountAmount: serverPreview.couponDiscountAmount,
        businessDiscountAmount: serverPreview.businessDiscountAmount,
        firstPurchaseDiscountAmount: serverPreview.firstPurchaseDiscountAmount,
        pointsUsed: serverPreview.pointsUsed,
        shippingFee: amountsStatus === 'ready' ? serverPreview.shippingFee : null,
        paymentTotal: serverPreview.totalAmount,
      }
    : null;
  const selectedCount = cartItems.filter((item) => selectedCartItemIds.includes(item.id)).length;
  const unresolvedAmountLabel = amountsStatus === 'loading' ? '확인 중' : '확인 필요';
  return (
    <aside className="h-fit rounded-12 border border-line bg-bg-subtle p-24 lg:sticky lg:top-96">
      <h2 className="text-h3">결제 금액</h2>
      <dl className="mt-20 flex flex-col gap-12">
        <OrderAmountRows
          amounts={amounts}
          showPointsRow={showPointsRow}
          unavailableLabel={unresolvedAmountLabel}
        />
      </dl>
      <div className="my-20 border-t border-line-strong" />
      <div className="flex items-center justify-between gap-12">
        <span className="text-label-l">
          {buttonLabel.includes('결제') ? '최종 결제금액' : '결제예정금액'}
        </span>
        <strong className="text-price-l">
          {amountsStatus === 'ready' && amounts
            ? formatKrw(amounts.paymentTotal)
            : unresolvedAmountLabel}
        </strong>
      </div>
      <Button
        type={onSubmit ? 'button' : 'button'}
        className="mt-24"
        isFullWidth
        size="l"
        disabled={buttonDisabled || isPending}
        onClick={onSubmit}
      >
        {isPending ? '처리 중…' : `${buttonLabel} (${selectedCount})`}
      </Button>
      <p className="mt-12 text-caption text-text-3">{caption}</p>
    </aside>
  );
}

export function MoneyRow({
  label,
  amount,
  unavailableLabel = '확인 필요',
  variant = 'default',
}: {
  label: string;
  amount: number | null;
  unavailableLabel?: string;
  /** sub는 합계 아래에 들여써서 보이는 항목별 내역입니다. */
  variant?: 'default' | 'sub';
}) {
  const isDiscount = amount !== null && amount < 0;
  if (variant === 'sub') {
    return (
      <div className="flex items-center justify-between gap-12 pl-12 text-caption text-text-3">
        <dt>{label}</dt>
        <dd>
          {amount === null
            ? unavailableLabel
            : isDiscount
              ? `-${formatKrw(Math.abs(amount))}`
              : formatKrw(amount)}
        </dd>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-12 text-body-s">
      <dt className="text-text-2">{label}</dt>
      <dd className={cx('text-label-m', isDiscount && 'text-text-1')}>
        {amount === null
          ? unavailableLabel
          : isDiscount
            ? `-${formatKrw(Math.abs(amount))}`
            : formatKrw(amount)}
      </dd>
    </div>
  );
}

export function CheckoutPageShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const { orderCleanupError } = useCartStatus();
  const { retryRestore } = useCartActions();

  return (
    <PageContainer className={cx('py-40 lg:py-48', className)}>
      {orderCleanupError ? (
        <div className="mb-20 max-w-720">
          <NoticeInline tone="danger" role="alert">
            주문은 완료됐지만 주문한 수량을 장바구니에서 정리하지 못했습니다. 중복 주문을 막기 위해
            장바구니 정리가 끝날 때까지 주문할 수 없습니다.
          </NoticeInline>
          <Button variant="secondary" className="mt-12" onClick={retryRestore}>
            주문 후 장바구니 정리 다시 시도
          </Button>
        </div>
      ) : null}
      {children}
    </PageContainer>
  );
}

export interface OrderAmountRowsInput {
  itemAmount?: number | null;
  /** 쿠폰·사업자·첫 구매 할인의 서버 합계 */
  discountAmount?: number | null;
  couponDiscountAmount?: number | null;
  businessDiscountAmount?: number | null;
  firstPurchaseDiscountAmount?: number | null;
  pointsUsed?: number | null;
  shippingFee?: number | null;
}

/**
 * 주문 금액 행(상품 금액·할인과 항목별 내역·적립금·배송비). 모든 값은 서버 응답 그대로이고 여기서 계산하지 않습니다.
 * `amounts`가 null이거나 값이 비어 있을 때 unavailableLabel을 주면 그 자리에 문구를 보이고, 주지 않으면 그 행을 숨깁니다.
 * 부모는 `<dl>` 안에 둡니다.
 */
export function OrderAmountRows({
  amounts,
  showPointsRow = true,
  unavailableLabel,
}: {
  amounts: OrderAmountRowsInput | null;
  showPointsRow?: boolean;
  unavailableLabel?: string;
}) {
  const isPlaceholderMode = unavailableLabel !== undefined;
  const hasValue = (value: number | null | undefined): value is number =>
    value !== null && value !== undefined;
  const fallbackLabel = unavailableLabel ?? '확인 필요';
  const itemAmount = amounts?.itemAmount;
  const discountAmount = amounts?.discountAmount;
  const pointsUsed = amounts?.pointsUsed;
  const shippingFee = amounts?.shippingFee;
  const subRows = [
    { label: '쿠폰 할인', amount: amounts?.couponDiscountAmount },
    { label: '사업자 할인', amount: amounts?.businessDiscountAmount },
    { label: '첫 구매 할인', amount: amounts?.firstPurchaseDiscountAmount },
  ].filter((row): row is { label: string; amount: number } => hasValue(row.amount));
  // 항목 합이 서버 합계와 다르면 어느 쪽이 맞는지 알 수 없으므로 합계만 보입니다.
  const isBreakdownConsistent =
    hasValue(discountAmount) &&
    subRows.reduce((sum, row) => sum + row.amount, 0) === discountAmount;
  const isDiscountVisible = hasValue(discountAmount) ? discountAmount > 0 : isPlaceholderMode;
  const isPointsVisible =
    showPointsRow && (hasValue(pointsUsed) ? pointsUsed > 0 : isPlaceholderMode);
  return (
    <>
      {hasValue(itemAmount) || isPlaceholderMode ? (
        <MoneyRow
          label="상품 금액"
          amount={hasValue(itemAmount) ? itemAmount : null}
          unavailableLabel={fallbackLabel}
        />
      ) : null}
      {isDiscountVisible ? (
        <MoneyRow
          label="할인"
          amount={hasValue(discountAmount) ? -discountAmount : null}
          unavailableLabel={fallbackLabel}
        />
      ) : null}
      {isDiscountVisible && isBreakdownConsistent
        ? subRows
            .filter((row) => row.amount > 0)
            .map((row) => (
              <MoneyRow key={row.label} variant="sub" label={row.label} amount={-row.amount} />
            ))
        : null}
      {isPointsVisible ? (
        <MoneyRow
          label="적립금"
          amount={hasValue(pointsUsed) ? -pointsUsed : null}
          unavailableLabel={fallbackLabel}
        />
      ) : null}
      {hasValue(shippingFee) || isPlaceholderMode ? (
        <MoneyRow
          label="배송비"
          amount={hasValue(shippingFee) ? shippingFee : null}
          unavailableLabel={fallbackLabel}
        />
      ) : null}
    </>
  );
}
