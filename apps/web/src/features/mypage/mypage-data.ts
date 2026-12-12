'use client';

import type {
  Address,
  Claim,
  Coupon,
  CouponOffer,
  BuyerSessionMember,
  BuyerOrderDetail,
  BuyerOrderSummary,
  Order,
  Point,
  Product,
  PagedResult,
} from '@eum/api/types';

export type MyPageDataScope =
  | 'dashboard'
  | 'orders'
  | 'reviews'
  | 'order-detail'
  | 'claims'
  | 'claim-new'
  | 'wishlist'
  | 'recent'
  | 'coupons'
  | 'points'
  | 'profile'
  | 'profile-edit'
  | 'addresses';

export interface MyPageData {
  member: BuyerSessionMember | null;
  buyerOrders?: BuyerOrderSummary[] | PagedResult<BuyerOrderSummary>;
  buyerOrderDetail?: BuyerOrderDetail | null;
  buyerOrderPage?: PagedResult<Order>;
  claimsPage?: PagedResult<Claim>;
  pointsPage?: PagedResult<Point>;
  orders: Order[];
  claims: Claim[];
  coupons: Coupon[];
  couponOffers: CouponOffer[];
  points: Point[];
  pointsBalance?: number;
  addresses: Address[];
  products: Product[];
  /** 일시 실패로 불러오지 못한 상품 ID. 다시 시도할 수 있습니다. */
  unavailableProductIds: string[];
  /** 재조회까지 404인 삭제·판매 중지 후보 ID. 화면이 안내하고, 사용자가 정리를 누를 때만 목록에서 뺍니다. */
  deletedProductIds?: string[];
  loadWarnings: string[];
}

/** 컬렉션 화면은 현재 활성 탭의 상품만 조회합니다. */
export function getCollectionProductIds(
  scope: MyPageDataScope,
  wishlistIds: string[],
  recentIds: string[],
) {
  if (scope === 'wishlist') return wishlistIds;
  if (scope === 'recent') return recentIds;
  return [];
}

export function formatMyPageDate(dateValue: string, options: Intl.DateTimeFormatOptions = {}) {
  const parsedDate = new Date(dateValue);
  if (Number.isNaN(parsedDate.getTime())) return '—';
  return new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...options,
  }).format(parsedDate);
}

export function formatMyPagePrice(amount: number) {
  return new Intl.NumberFormat('ko-KR', {
    style: 'currency',
    currency: 'KRW',
    maximumFractionDigits: 0,
  }).format(amount);
}

export { useMyPageData } from './use-mypage-query';
