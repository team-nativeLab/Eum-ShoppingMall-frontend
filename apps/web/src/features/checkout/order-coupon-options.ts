import { formatKrw } from '@eum/api/price';
import type { CartItemInput, OrderItemInput, OrderPreviewCoupon } from '@eum/api/types';

/** 주문 쿠폰(ORDER)만 골라 적용 가능 → 예상 할인액 큰 순 → 만료 빠른 순으로 정렬합니다. 값은 서버가 준 그대로입니다. */
export function selectOrderCouponOptions(
  coupons: readonly OrderPreviewCoupon[],
): OrderPreviewCoupon[] {
  return coupons
    .filter((coupon) => coupon.couponType === 'ORDER')
    .sort(
      (left, right) =>
        Number(right.applicable) - Number(left.applicable) ||
        right.expectedDiscountAmount - left.expectedDiscountAmount ||
        Date.parse(left.expiresAt) - Date.parse(right.expiresAt),
    );
}

/** 서버 사유 코드를 사용자 문구로 바꿉니다. 모르는 값은 일반 문구로 둡니다. */
export function describeCouponUnavailableReason(coupon: OrderPreviewCoupon): string {
  switch (coupon.unavailableReason) {
    case 'COUPON_TARGET_MISMATCH':
      return '적용 대상 상품이 아니에요';
    case 'COUPON_MINIMUM_ORDER_NOT_MET':
      return `${formatKrw(coupon.minOrderAmount)} 이상 주문 시 사용`;
    // 미리보기 쿠폰에는 회원 대상이 없어 사업자·개인 중 어느 쪽인지 단정하지 않습니다.
    case 'COUPON_MEMBER_TARGET_MISMATCH':
      return '회원 유형이 맞지 않아요';
    default:
      return '지금은 사용할 수 없어요';
  }
}

/** select 옵션에 보여 줄 한 줄 문구 */
export function formatOrderCouponOptionLabel(coupon: OrderPreviewCoupon): string {
  // 상품 쿠폰의 예상 할인액은 서버가 가장 많이 깎이는 옵션 기준으로 주므로 상한으로 표현합니다.
  const expectedLabel = coupon.couponType === 'PRODUCT' ? '최대 약' : '약';
  return coupon.applicable
    ? `${coupon.name} · ${expectedLabel} ${formatKrw(coupon.expectedDiscountAmount)} 할인 예상`
    : `${coupon.name} · 사용 불가 (${describeCouponUnavailableReason(coupon)})`;
}

/** 이 옵션(SKU)에 쓸 수 있는 상품 쿠폰(PRODUCT)만 골라 주문 쿠폰과 같은 규칙으로 정렬합니다. */
export function selectProductCouponOptions(
  coupons: readonly OrderPreviewCoupon[],
  skuId: number,
): OrderPreviewCoupon[] {
  return coupons
    .filter((coupon) => coupon.couponType === 'PRODUCT' && coupon.applicableSkuIds.includes(skuId))
    .sort(
      (left, right) =>
        Number(right.applicable) - Number(left.applicable) ||
        right.expectedDiscountAmount - left.expectedDiscountAmount ||
        Date.parse(left.expiresAt) - Date.parse(right.expiresAt),
    );
}

/** 옵션(SKU)별 상품 쿠폰 선택. 값은 서버 memberCouponId 문자열입니다. */
export type ItemCouponSelection = Readonly<Record<number, string>>;

/**
 * 미리보기와 주문 생성이 같은 요청 품목을 쓰도록 한 곳에서 만듭니다.
 * 선택이 없는 품목에는 memberCouponId 필드를 넣지 않아 기존 요청과 같습니다.
 */
export function applyItemCoupons(
  items: readonly CartItemInput[],
  selection: ItemCouponSelection,
): OrderItemInput[] {
  return items.map((item) => {
    const selectedId = selection[item.skuId];
    return selectedId && /^\d+$/.test(selectedId)
      ? { ...item, memberCouponId: Number(selectedId) }
      : { ...item };
  });
}
