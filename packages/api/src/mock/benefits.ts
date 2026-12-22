import type { AdminCoupon, AdminPoint, Coupon, Point } from '../types';

/** 대상 설정이 없는 목 쿠폰은 전체 주문에 쓰는 주문 쿠폰입니다. */
const MOCK_ORDER_COUPON_SCOPE: Pick<
  Coupon,
  'couponType' | 'targetType' | 'memberTarget' | 'productIds' | 'categoryIds'
> = {
  couponType: 'ORDER',
  targetType: 'ALL',
  memberTarget: 'ALL',
  productIds: [],
  categoryIds: [],
};

/** 목 쿠폰 */
export const mockCoupons: Coupon[] = [
  {
    id: 'cpn-001',
    adminCouponId: 'coupon-demo-001',
    name: '신규 회원 5천원 할인',
    discountType: 'amount',
    discountValue: 5000,
    minOrderAmount: 50000,
    expiresAt: '2026-12-31T23:59:59+09:00',
    isUsed: false,
    ...MOCK_ORDER_COUPON_SCOPE,
  },
  {
    id: 'cpn-002',
    adminCouponId: 'coupon-demo-002',
    name: '안전화 10% 할인',
    discountType: 'rate',
    discountValue: 10,
    minOrderAmount: 30000,
    expiresAt: '2026-11-30T23:59:59+09:00',
    isUsed: true,
    ...MOCK_ORDER_COUPON_SCOPE,
  },
  {
    // 품목 쿠폰 시드: 특정 상품에만 적용되며 주문 쿠폰과 함께 쓸 수 있는지 시험할 때 씁니다.
    id: 'cpn-003',
    adminCouponId: 'coupon-demo-004',
    name: '지정 상품 3천원 할인',
    discountType: 'amount',
    discountValue: 3000,
    minOrderAmount: 0,
    expiresAt: '2026-12-31T23:59:59+09:00',
    isUsed: false,
    couponType: 'PRODUCT',
    targetType: 'PRODUCTS',
    memberTarget: 'ALL',
    productIds: ['prd-1001'],
    categoryIds: [],
  },
];

/** 합성 운영 쿠폰 카탈로그. 개인 보유 쿠폰과 별도 상태입니다. */
export const mockAdminCoupons: AdminCoupon[] = [
  {
    id: 'coupon-demo-001',
    name: '신규 가입 쿠폰',
    code: 'DEMOJOIN10',
    benefitType: 'rate',
    benefitValue: 10,
    maxDiscountAmount: 5000,
    minimumOrderAmount: 30000,
    issueMethod: 'automatic',
    issueLimit: 1000,
    validityMode: 'period',
    validityDays: null,
    startsAt: '2026-10-01',
    endsAt: '2026-12-31',
    issuedCount: 0,
    usedCount: 0,
    status: 'active',
    notice: '',
  },
  {
    id: 'coupon-demo-002',
    name: '사업자 첫 주문',
    code: 'DEMOBIZ',
    benefitType: 'amount',
    benefitValue: 5000,
    maxDiscountAmount: 5000,
    minimumOrderAmount: 100000,
    issueMethod: 'download',
    issueLimit: 300,
    validityMode: 'period',
    validityDays: null,
    startsAt: '2026-11-01',
    endsAt: '2026-12-31',
    issuedCount: 0,
    usedCount: 0,
    status: 'scheduled',
    notice: '',
  },
  {
    id: 'coupon-demo-003',
    name: '여름 안전용품',
    code: 'DEMOSUMMER',
    benefitType: 'rate',
    benefitValue: 5,
    maxDiscountAmount: 10000,
    minimumOrderAmount: 0,
    issueMethod: 'code',
    issueLimit: null,
    validityMode: 'period',
    validityDays: null,
    startsAt: '2026-06-01',
    endsAt: '2026-08-31',
    issuedCount: 0,
    usedCount: 0,
    status: 'ended',
    notice: '',
  },
  {
    // 특정 상품에만 쓰는 상품 쿠폰 카탈로그. 보유 쿠폰 cpn-003이 이 정의를 가리킵니다.
    id: 'coupon-demo-004',
    name: '지정 상품 3천원 할인',
    code: 'DEMOITEM',
    benefitType: 'amount',
    benefitValue: 3000,
    maxDiscountAmount: 3000,
    minimumOrderAmount: 0,
    issueMethod: 'code',
    issueLimit: null,
    validityMode: 'period',
    validityDays: null,
    startsAt: '2026-01-01',
    endsAt: '2026-12-31',
    issuedCount: 0,
    usedCount: 0,
    status: 'active',
    notice: '',
    couponType: 'PRODUCT',
    targetType: 'PRODUCTS',
    memberTarget: 'ALL',
    productIds: ['prd-1001'],
    categoryIds: [],
  },
];

/** 목 적립금 내역 */
export const mockPoints: Point[] = [
  {
    id: 'pt-001',
    description: '회원가입 적립',
    amount: 3000,
    occurredAt: '2026-03-02T09:00:00+09:00',
    expiresAt: '2027-03-02T23:59:59+09:00',
  },
  {
    id: 'pt-002',
    description: '주문 사용',
    amount: -1000,
    occurredAt: '2026-10-01T10:12:00+09:00',
    expiresAt: null,
  },
];

export const mockAdminPoints: AdminPoint[] = mockPoints.map((point) => ({
  ...point,
  memberId: 'mem-001',
  reason: point.description,
}));
