import { ChevronDown } from 'lucide-react';
import { useId } from 'react';
import type { OrderPreviewCoupon } from '@eum/api/types';
import { cx } from '@eum/ui/lib/cx';
import { formatOrderCouponOptionLabel } from './order-coupon-options';

/**
 * 주문 쿠폰·품목 쿠폰이 함께 쓰는 쿠폰 select. 옵션 문구·사유는 서버 값과 order-coupon-options 규칙을 따릅니다.
 * `blockedCouponIds`는 다른 품목에서 이미 고른 쿠폰이라 여기서는 고를 수 없는 ID입니다.
 */
export function OrderCouponSelect({
  label,
  coupons,
  value,
  onChange,
  disabled = false,
  isLoading = false,
  isBusy = false,
  emptyLabel = '사용 가능한 쿠폰이 없어요',
  blockedCouponIds,
  helperText,
  size = 'order',
}: {
  label: string;
  coupons: readonly OrderPreviewCoupon[];
  value: string | null;
  onChange: (nextValue: string | null) => void;
  disabled?: boolean;
  isLoading?: boolean;
  isBusy?: boolean;
  emptyLabel?: string;
  blockedCouponIds?: ReadonlySet<string>;
  helperText?: string;
  size?: 'order' | 'item';
}) {
  const helperId = useId();
  const isEmpty = !isLoading && coupons.length === 0;
  return (
    <div>
      <label
        className={cx(
          'flex flex-col gap-8',
          size === 'order' ? 'text-label-m' : 'text-caption text-text-2',
        )}
      >
        {label}
        <div className="relative">
          <select
            disabled={disabled || isLoading || isEmpty}
            aria-busy={isLoading || isBusy}
            aria-describedby={helperText ? helperId : undefined}
            value={value ?? ''}
            onChange={(event) => onChange(event.target.value || null)}
            className={cx(
              'w-full appearance-none rounded-8 border border-line-strong bg-bg pr-40 pl-14 text-text-1 focus-ring disabled:cursor-not-allowed disabled:border-surface disabled:bg-surface disabled:text-text-disabled',
              size === 'order' ? 'h-48 text-body-m' : 'h-48 text-body-s sm:h-40',
            )}
          >
            {isLoading ? (
              <option value="">쿠폰을 불러오는 중이에요</option>
            ) : isEmpty ? (
              <option value="">{emptyLabel}</option>
            ) : (
              <>
                <option value="">쿠폰 사용 안 함</option>
                {coupons.map((coupon) => {
                  const optionValue = String(coupon.memberCouponId);
                  const isBlocked = optionValue !== value && blockedCouponIds?.has(optionValue);
                  return (
                    <option
                      key={coupon.memberCouponId}
                      value={optionValue}
                      disabled={!coupon.applicable || isBlocked}
                    >
                      {isBlocked
                        ? `${coupon.name} · 다른 상품에 적용 중`
                        : formatOrderCouponOptionLabel(coupon)}
                    </option>
                  );
                })}
              </>
            )}
          </select>
          <ChevronDown
            size={20}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-14 -translate-y-1/2 text-text-1"
          />
        </div>
      </label>
      {helperText ? (
        <p id={helperId} className="mt-4 text-caption text-text-2">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
