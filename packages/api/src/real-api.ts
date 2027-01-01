import type { ApiConfig } from './config';
import { ApiError, INQUIRY_EMAIL_PATTERN, InquirySubmitUnconfirmedError } from './errors';
import {
  createApiClient,
  withAuthorizationHeader,
  type ApiClient,
  type ApiRequestOptions,
} from './http-client';
import type {
  AdminBrandInput,
  AdminFaqInput,
  AdminNoticeInput,
  AdminSupplierInput,
  AdminProductListParams,
  AdminProductCreateInput,
  AdminProductUpdateInput,
  AdminProductSkuCreateInput,
  AdminProductSkuUpdateInput,
  AdminProductStockAdjustmentInput,
  ProductLimitParams,
  ProductListParams,
  RequestOptions,
  ShopApi,
  AddressInput,
  InquirySubmitInput,
  InquirySubmitResult,
  AdminClaimListParams,
  AdminLedgerPageParams,
  FixedContent,
  AdminAuditLogListParams,
  AdminOrderCancelInput,
  AdminOrderUpdate,
  PaymentConfirmInput,
  PurchaseMarkSentInput,
  PurchaseMarkSentResult,
  PurchaseSkipReason,
  AdminReviewReportListParams,
  AdminReviewReportUpdate,
  PresignedUrlRequest,
} from './shop-api';
import { MAX_ORDER_DEADLINE_DAYS, MIN_ORDER_DEADLINE_DAYS } from './supplier-order-grouping';
import type {
  AdminBannerCreateInput,
  AdminBannerUpdateInput,
  Address,
  AdminFaq,
  AdminInquiry,
  AdminInquirySummary,
  AdminClaim,
  AdminCoupon,
  AdminCouponStatus,
  AdminPoint,
  AdminPointIdempotencyResponse,
  AdminReviewReportResponse,
  CustomerUploadResponse,
  PresignedUrlResponse,
  ReviewReportReason,
  ReviewReportResponse,
  ReviewReportStatus,
  Inquiry,
  AdminNotice,
  AdminProductQuestion,
  AdminProductReview,
  AdminBrand,
  AdminBanner,
  AdminHomeContentInput,
  AdminPopup,
  AdminLegalDocument,
  CompanyInfo,
  AdminApiPage,
  AdminOrderApiStatus,
  PurchaseLine,
  OrderStatus,
  PurchaseLineKey,
  PurchaseOrderStatus,
  PurchaseStage,
  PurchaseSupplierGroup,
  PurchaseWindowState,
  AdminOrderSummaryDto,
  AdminOrderDetailDto,
  AdminMemberSummaryDto,
  AdminMemberRole,
  AdminMemberStatus,
  AdminMemberDetailDto,
  AdminProductDetailResponse,
  AdminProductSkuResponse,
  AdminProductStatus,
  AdminProductSummaryResponse,
  AdminSupplier,
  ApiProductDetail,
  ApiProductDetailSku,
  AdminDashboardPeriod,
  AdminDashboardSummary,
  Brand,
  BrandImageSettings,
  BrandSummary,
  BuyerSessionMember,
  BuyerOrderDetail,
  BuyerOrderTracking,
  BuyerOrderSummary,
  Claim,
  Coupon,
  CouponKind,
  CouponMemberTarget,
  CouponOffer,
  CouponTargetType,
  Point,
  ShopEvent,
  Order,
  CheckoutOptions,
  CreateOrderInput,
  OrderReceipt,
  ShippingPolicy,
  ServerCart,
  ServerCartItem,
  CartItemInput,
  CartItemUpdateInput,
  OrderPreview,
  OrderPreviewCoupon,
  ProductShippingFeeType,
  ServerOrderCreateInput,
  MemberCheckoutCoupon,
  AdminShippingPolicy,
  LegalDocumentId,
  Category,
  FacetCount,
  PagedResult,
  WishlistItem,
  ProductFacets,
  ProductImage,
  ProductQuestion,
  ProductReview,
  ProductReviewSummary,
  ProductListItem,
  ProductSpecification,
  ProductSummary,
  ProductSuggestion,
  HomeContent,
  Faq,
  Notice,
  InquiryStatus,
  ProductQuestionStatus,
  ShopPopup,
  AdminAuditLog,
  AdminLegalDocumentVersion,
  LegalDocumentVersion,
  PaymentConfirmResult,
} from './types';
import { isValidOrderNo } from './order-no';
import { sanitizeRedirectPath } from './redirect';

type JsonRecord = Record<string, unknown>;

function asRecord(input: unknown, field: string): JsonRecord {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  return input as JsonRecord;
}

function asString(input: unknown, field: string): string {
  if (typeof input !== 'string') {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  return input;
}

function asOffsetDateTime(input: unknown, field: string): string {
  const value = asString(input, field);
  if (!/(?:[zZ]|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new ApiError(
      'INVALID_RESPONSE',
      `실제 API 응답(${field}) 날짜 형식이 올바르지 않습니다.`,
    );
  }
  return value;
}

function asNullableString(input: unknown, field: string): string | null {
  return input === null ? null : asString(input, field);
}

function asNumber(input: unknown, field: string): number {
  if (typeof input !== 'number' || !Number.isFinite(input)) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  return input;
}

function asNonNegativeSafeInteger(input: unknown, field: string): number {
  const value = asNumber(input, field);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  return value;
}

function asOptionalNonNegativeSafeInteger(input: unknown, field: string): number | null {
  return input === undefined || input === null ? null : asNonNegativeSafeInteger(input, field);
}

function asPositiveSafeInteger(input: unknown, field: string): number {
  const value = asNonNegativeSafeInteger(input, field);
  if (value < 1) throw new ApiError('INVALID_RESPONSE', `${field} 응답 형식이 올바르지 않습니다.`);
  return value;
}

function asInt32(input: unknown, field: string): number {
  const value = asNumber(input, field);
  if (!Number.isInteger(value) || value < -2_147_483_648 || value > 2_147_483_647) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  return value;
}

function isAdminDashboardPeriod(value: string): value is AdminDashboardPeriod {
  return value === 'TODAY' || value === 'WEEK' || value === 'MONTH';
}

function mapAdminDashboardSummary(
  input: unknown,
  requestedPeriod: AdminDashboardPeriod,
): AdminDashboardSummary {
  const summary = asRecord(input, '관리자 대시보드');
  const period = asString(summary.period, '대시보드 기간');
  const fromInput = summary.from;
  const from =
    fromInput === undefined || fromInput === null ? null : asString(fromInput, '대시보드 시작일');
  if (
    !isAdminDashboardPeriod(period) ||
    period !== requestedPeriod ||
    (from !== null && !Number.isFinite(Date.parse(from)))
  ) {
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답(관리자 대시보드) 형식이 올바르지 않습니다.',
    );
  }

  return {
    period,
    from,
    paidOrderCount: asOptionalNonNegativeSafeInteger(summary.paidOrderCount, '결제 완료 주문 수'),
    salesAmount: asOptionalNonNegativeSafeInteger(summary.salesAmount, '매출'),
    newMemberCount: asOptionalNonNegativeSafeInteger(summary.newMemberCount, '신규 회원 수'),
    pendingInquiryCount: asOptionalNonNegativeSafeInteger(
      summary.pendingInquiryCount,
      '대기 문의 수',
    ),
  };
}

function asNullableNumber(input: unknown, field: string): number | null {
  return input === null ? null : asNumber(input, field);
}

function mapCheckoutOptions(input: unknown): CheckoutOptions {
  const options = asRecord(input, '주문 선택지');
  if (
    !Array.isArray(options.deliveryRequests) ||
    !Array.isArray(options.shippingMethods) ||
    !Array.isArray(options.paymentMethods)
  ) {
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답(주문 선택지 목록) 형식이 올바르지 않습니다.',
    );
  }
  const mapOption = (entry: unknown, label: string) => {
    const option = asRecord(entry, label);
    return {
      id: asString(option.id, `${label} ID`),
      label: asString(option.label, `${label} 이름`),
    };
  };
  const allowedPayments = [
    'creditCard',
    'bankTransfer',
    'virtualAccount',
    'simpleA',
    'simpleB',
    'mobile',
  ] as const;
  const paymentMethods = options.paymentMethods.map((entry) => {
    const option = mapOption(entry, '결제 수단');
    if (!allowedPayments.some((payment) => payment === option.id)) {
      throw new ApiError('INVALID_RESPONSE', '실제 API 응답(결제 수단)을 처리할 수 없습니다.');
    }
    return {
      ...option,
      id: option.id as CheckoutOptions['paymentMethods'][number]['id'],
    };
  });
  const shippingMethods = options.shippingMethods.map((entry) => {
    const method = asRecord(entry, '배송 방법');
    return {
      id: asString(method.id, '배송 방법 ID'),
      label: asString(method.label, '배송 방법 이름'),
      description: asString(method.description, '배송 방법 안내'),
    };
  });
  const threshold = asNullableNumber(options.freeShippingThreshold, '무료 배송 기준');
  if (threshold !== null) asNonNegativeSafeInteger(threshold, '무료 배송 기준');
  const shippingFee = asNonNegativeSafeInteger(options.shippingFee, '기본 배송비');
  const scope = asString(options.freeShippingScope, '무료 배송 범위');
  const feeMode = asString(options.baseFeeMode, '배송비 부담');
  if ((scope !== 'cart' && scope !== 'all') || (feeMode !== 'customer' && feeMode !== 'included')) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(배송 정책) 형식이 올바르지 않습니다.');
  }
  return {
    shippingFee,
    freeShippingThreshold: threshold,
    freeShippingScope: scope,
    baseFeeMode: feeMode,
    deliveryRequests: options.deliveryRequests.map((entry) => mapOption(entry, '배송 요청')),
    shippingMethods,
    paymentMethods,
  };
}

function mapServerCart(input: unknown): ServerCart {
  const cart = asRecord(input, '장바구니');
  if (!Array.isArray(cart.items))
    throw new ApiError('INVALID_RESPONSE', '장바구니 항목 형식이 올바르지 않습니다.');
  const statuses = ['ORDERABLE', 'PRICE_HIDDEN', 'NOT_ON_SALE', 'OUT_OF_STOCK'] as const;
  const items: ServerCartItem[] = cart.items.map((entry) => {
    const item = asRecord(entry, '장바구니 항목');
    const priceVisible = asBoolean(item.priceVisible, '가격 표시 여부');
    const price = item.price === null ? null : asNonNegativeSafeInteger(item.price, '상품 가격');
    const amount = item.amount === null ? null : asNonNegativeSafeInteger(item.amount, '상품 합계');
    const quantity = asNonNegativeSafeInteger(item.quantity, '수량');
    const status = asString(item.status, '상품 상태');
    if (
      !statuses.includes(status as (typeof statuses)[number]) ||
      quantity < 1 ||
      (priceVisible && (price === null || amount === null))
    )
      throw new ApiError(
        'INVALID_RESPONSE',
        '장바구니 항목 상태 또는 가격 형식이 올바르지 않습니다.',
      );
    return {
      skuId: asNonNegativeSafeInteger(item.skuId, 'SKU ID'),
      productId: asNonNegativeSafeInteger(item.productId, '상품 ID'),
      productName: asString(item.productName, '상품명'),
      optionName: asString(item.optionName, '옵션명'),
      imageUrl: asNullableString(item.imageUrl, '상품 이미지'),
      priceVisible,
      price,
      quantity,
      amount,
      selected: asBoolean(item.selected, '선택 여부'),
      status: status as ServerCartItem['status'],
    };
  });
  return {
    items,
    orderableCount: asNonNegativeSafeInteger(cart.orderableCount, '주문 가능 항목 수'),
    itemAmount: asNonNegativeSafeInteger(cart.itemAmount, '상품 금액'),
    shippingFee: asNonNegativeSafeInteger(cart.shippingFee, '배송비'),
    paymentAmount: asNonNegativeSafeInteger(cart.paymentAmount, '결제 금액'),
    totalAmount: asNonNegativeSafeInteger(cart.totalAmount, '총 금액'),
  };
}

const COUPON_KINDS: readonly CouponKind[] = ['PRODUCT', 'ORDER'];
const COUPON_TARGET_TYPES: readonly CouponTargetType[] = ['ALL', 'PRODUCTS', 'CATEGORIES'];
const COUPON_MEMBER_TARGETS: readonly CouponMemberTarget[] = ['ALL', 'BUSINESS', 'PERSONAL'];

function asEnumValue<Value extends string>(
  input: unknown,
  allowed: readonly Value[],
  field: string,
): Value {
  const value = asString(input, field);
  const matched = allowed.find((candidate) => candidate === value);
  if (matched === undefined)
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 값이 올바르지 않습니다.`);
  return matched;
}

function asSafeIdList(input: unknown, field: string): string[] {
  if (!Array.isArray(input))
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  return input.map((entry) => asSafeId(entry, field));
}

/** 쿠폰 응답이 공통으로 가지는 대상 범위 필드 */
function mapCouponScope(coupon: JsonRecord) {
  return {
    couponType: asEnumValue(coupon.couponType, COUPON_KINDS, '쿠폰 유형'),
    targetType: asEnumValue(coupon.targetType, COUPON_TARGET_TYPES, '쿠폰 적용 대상'),
    memberTarget: asEnumValue(coupon.memberTarget, COUPON_MEMBER_TARGETS, '쿠폰 회원 대상'),
    productIds: asSafeIdList(coupon.productIds, '쿠폰 대상 상품'),
    categoryIds: asSafeIdList(coupon.categoryIds, '쿠폰 대상 카테고리'),
  };
}

function mapOrderPreviewCoupon(input: unknown): OrderPreviewCoupon {
  const coupon = asRecord(input, '주문서 쿠폰');
  const discountType = asEnumValue(
    coupon.discountType,
    ['RATE', 'AMOUNT'] as const,
    '쿠폰 할인 종류',
  );
  const expiresAt = asString(coupon.expiresAt, '쿠폰 만료 시각');
  if (Number.isNaN(Date.parse(expiresAt)))
    throw new ApiError('INVALID_RESPONSE', '쿠폰 만료일 형식이 올바르지 않습니다.');
  if (!Array.isArray(coupon.applicableSkuIds))
    throw new ApiError('INVALID_RESPONSE', '쿠폰 적용 가능 옵션 형식이 올바르지 않습니다.');
  return {
    memberCouponId: asNonNegativeSafeInteger(coupon.memberCouponId, '보유 쿠폰 ID'),
    couponId: asNonNegativeSafeInteger(coupon.couponId, '쿠폰 ID'),
    name: asString(coupon.name, '쿠폰명'),
    couponType: asEnumValue(coupon.couponType, COUPON_KINDS, '쿠폰 유형'),
    discountType,
    discountValue: asNonNegativeSafeInteger(coupon.discountValue, '쿠폰 할인 값'),
    minOrderAmount: asNonNegativeSafeInteger(coupon.minOrderAmount, '최소 주문 금액'),
    maxDiscountAmount:
      coupon.maxDiscountAmount === null
        ? null
        : asNonNegativeSafeInteger(coupon.maxDiscountAmount, '최대 할인 금액'),
    expectedDiscountAmount: asNonNegativeSafeInteger(
      coupon.expectedDiscountAmount,
      '쿠폰 예상 할인 금액',
    ),
    expiresAt,
    applicable: asBoolean(coupon.applicable, '쿠폰 적용 가능 여부'),
    // 사유 코드는 서버에서 늘어날 수 있어 문자열 그대로 보관합니다. 사용자 문구는 화면이 로컬에서 고릅니다.
    unavailableReason: asNullableString(coupon.unavailableReason, '쿠폰 적용 불가 사유'),
    applicableSkuIds: coupon.applicableSkuIds.map((skuId) =>
      asNonNegativeSafeInteger(skuId, '쿠폰 적용 가능 옵션'),
    ),
  };
}

/**
 * 쿠폰 목록처럼 항목 하나가 깨져도 나머지가 의미 있는 목록용입니다.
 * 형식이 이상한 항목은 값을 고쳐 쓰지 않고 목록에서 제외합니다(조용히 숨기는 동작이므로 테스트로 고정).
 * 금액 필드처럼 틀리면 안 되는 값에는 쓰지 않습니다.
 */
function mapListSkippingInvalid<T>(items: readonly unknown[], mapItem: (item: unknown) => T): T[] {
  const mapped: T[] = [];
  for (const item of items) {
    try {
      mapped.push(mapItem(item));
    } catch {
      // 형식이 이상한 항목만 제외합니다.
    }
  }
  // 전부 제외됐다면 일부 항목 문제가 아니라 응답 계약이 바뀐 것이므로 숨기지 않고 실패시킵니다.
  if (items.length > 0 && mapped.length === 0)
    throw new ApiError('INVALID_RESPONSE', '목록의 모든 항목 형식이 올바르지 않습니다.');
  return mapped;
}

function mapOrderPreview(input: unknown): OrderPreview {
  const value = asRecord(input, '주문 미리보기');
  if (!Array.isArray(value.availableCoupons))
    throw new ApiError('INVALID_RESPONSE', '주문서 쿠폰 목록 형식이 올바르지 않습니다.');
  return {
    itemAmount: asNonNegativeSafeInteger(value.itemAmount, '상품 금액'),
    discountAmount: asNonNegativeSafeInteger(value.discountAmount, '할인 금액'),
    couponDiscountAmount: asNonNegativeSafeInteger(value.couponDiscountAmount, '쿠폰 할인 금액'),
    firstPurchaseDiscountAmount: asNonNegativeSafeInteger(
      value.firstPurchaseDiscountAmount,
      '첫 구매 할인 금액',
    ),
    availableCoupons: mapListSkippingInvalid(value.availableCoupons, mapOrderPreviewCoupon),
    couponWithPointsAllowed: asBoolean(value.couponWithPointsAllowed, '쿠폰·적립금 동시 사용 여부'),
    productAndOrderCouponAllowed: asBoolean(
      value.productAndOrderCouponAllowed,
      '상품·주문 쿠폰 동시 사용 여부',
    ),
    shippingFee: asNonNegativeSafeInteger(value.shippingFee, '배송비'),
    remoteAreaFee: asNonNegativeSafeInteger(value.remoteAreaFee, '도서산간 배송비'),
    pointsUsed: asNonNegativeSafeInteger(value.pointsUsed, '사용 포인트'),
    totalAmount: asNonNegativeSafeInteger(value.totalAmount, '결제 금액'),
    pointBalance: asNonNegativeSafeInteger(value.pointBalance, '포인트 잔액'),
    maxUsablePoints: asNonNegativeSafeInteger(value.maxUsablePoints, '최대 사용 포인트'),
  };
}

function mapCheckoutCoupon(input: unknown): MemberCheckoutCoupon {
  const coupon = asRecord(input, '보유 쿠폰');
  const discountType = asString(coupon.discountType, '쿠폰 할인 유형');
  const status = asString(coupon.status, '쿠폰 상태');
  if (
    (discountType !== 'AMOUNT' && discountType !== 'RATE') ||
    !['AVAILABLE', 'PAUSED', 'USED', 'EXPIRED'].includes(status)
  )
    throw new ApiError('INVALID_RESPONSE', '쿠폰 유형 또는 상태 형식이 올바르지 않습니다.');
  const expiresAt = asString(coupon.expiresAt, '쿠폰 만료일');
  if (Number.isNaN(Date.parse(expiresAt)))
    throw new ApiError('INVALID_RESPONSE', '쿠폰 만료일 형식이 올바르지 않습니다.');
  return {
    ...mapCouponScope(coupon),
    id: asNonNegativeSafeInteger(coupon.id, '쿠폰 ID'),
    name: asString(coupon.name, '쿠폰명'),
    discountType,
    discountValue: asNonNegativeSafeInteger(coupon.discountValue, '쿠폰 할인 값'),
    maxDiscountAmount:
      coupon.maxDiscountAmount === null
        ? null
        : asNonNegativeSafeInteger(coupon.maxDiscountAmount, '최대 할인 금액'),
    minOrderAmount: asNonNegativeSafeInteger(coupon.minOrderAmount, '최소 주문 금액'),
    expiresAt,
    status: status as MemberCheckoutCoupon['status'],
  };
}

function mapPublishedLegalDocument(input: unknown, expectedId: LegalDocumentId) {
  const document = asRecord(input, '공개 문서');
  const id = asString(document.type, '문서 종류');
  if (id !== expectedId)
    throw new ApiError('INVALID_RESPONSE', '요청한 문서와 응답 문서가 다릅니다.');
  const effectiveAt = asString(document.effectiveAt, '문서 시행일');
  if (Number.isNaN(Date.parse(effectiveAt)))
    throw new ApiError('INVALID_RESPONSE', '문서 시행일 형식이 올바르지 않습니다.');
  return {
    id: expectedId,
    title: asString(document.title, '문서명'),
    version: asString(document.version, '문서 버전'),
    effectiveAt,
    body: asString(document.body, '문서 본문'),
    isPublished: true,
  };
}

function mapBuyerProductReview(input: unknown, productId: string): ProductReview {
  const review = asRecord(input, '상품 리뷰');
  const rating = asNonNegativeSafeInteger(review.rating, '리뷰 평점');
  if (rating < 1 || rating > 5)
    throw new ApiError('INVALID_RESPONSE', '리뷰 평점 형식이 올바르지 않습니다.');
  const createdAt = asString(review.createdAt, '리뷰 작성 시각');
  if (Number.isNaN(Date.parse(createdAt)))
    throw new ApiError('INVALID_RESPONSE', '리뷰 작성 시각 형식이 올바르지 않습니다.');
  const adminReply = asNullableString(review.adminReply, '관리자 답글');
  return {
    id: asSafeId(review.id, '리뷰'),
    productId,
    authorName: asString(review.authorName, '리뷰 작성자'),
    rating,
    content: asString(review.content, '리뷰 내용'),
    optionLabel: asNullableString(review.optionLabel, '리뷰 옵션'),
    createdAt,
    ...(adminReply === null ? {} : { adminReply }),
    // 본인 판별은 표시용입니다. 남의 리뷰 수정·삭제는 서버가 404로 거절합니다.
    isMine: review.isMine === true,
  };
}

function mapBuyerProductQuestion(input: unknown, productId: string): ProductQuestion {
  const question = asRecord(input, '상품 문의');
  const status = asString(question.status, '상품 문의 상태');
  if (status !== 'WAITING' && status !== 'ANSWERED')
    throw new ApiError('INVALID_RESPONSE', '상품 문의 상태 형식이 올바르지 않습니다.');
  const createdAt = asString(question.createdAt, '상품 문의 시각');
  if (Number.isNaN(Date.parse(createdAt)))
    throw new ApiError('INVALID_RESPONSE', '상품 문의 시각 형식이 올바르지 않습니다.');
  const isPrivate = asBoolean(question.isPrivate, '비밀 문의 여부');
  const isMine = question.isMine === true;
  const redacted = isPrivate && !isMine;
  return {
    id: asSafeId(question.id, '상품 문의'),
    productId,
    authorName: asString(question.authorName, '상품 문의 작성자'),
    title: redacted ? '비밀 문의입니다.' : asString(question.title, '상품 문의 제목'),
    body: redacted ? '' : typeof question.content === 'string' ? question.content : '',
    isPrivate,
    status: status === 'WAITING' ? 'waiting' : 'answered',
    createdAt,
    answer: redacted ? null : asNullableString(question.answer, '상품 문의 답변'),
    isMine,
  };
}

function mapWishlistItem(input: unknown): WishlistItem {
  const item = asRecord(input, '찜 항목');
  const wishedAt = asString(item.wishedAt, '찜한 시각');
  if (Number.isNaN(Date.parse(wishedAt)))
    throw new ApiError('INVALID_RESPONSE', '찜한 시각 형식이 올바르지 않습니다.');
  return { product: mapProductSummary(item.product), wishedAt };
}

function mapWishlistProductIds(input: unknown): string[] {
  if (!Array.isArray(input))
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답(찜 상품 ID 목록) 형식이 올바르지 않습니다.',
    );
  return [...new Set(input.map((entry) => asSafeId(entry, '찜 상품')))];
}

function mapBuyerPage<T>(
  input: unknown,
  field: string,
  mapItem: (item: unknown) => T,
): PagedResult<T> {
  const page = asRecord(input, field);
  if (!Array.isArray(page.content))
    throw new ApiError(
      'INVALID_RESPONSE',
      `실제 API 응답(${field}) 목록 형식이 올바르지 않습니다.`,
    );
  return {
    items: page.content.map(mapItem),
    page: asNonNegativeSafeInteger(page.page, `${field} 페이지`),
    pageSize: asPositiveSafeInteger(page.size, `${field} 페이지 크기`),
    totalCount: asNonNegativeSafeInteger(page.totalElements, `${field} 전체 수`),
  };
}

function buildBuyerPageQuery(page: number, size: number, sort?: string): string {
  if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1)
    throw new ApiError('VALIDATION', '페이지 번호와 크기를 확인해 주세요.');
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  if (sort) query.set('sort', sort);
  return query.toString();
}

function assertBuyerPageRequest(
  page: PagedResult<unknown>,
  requestedPage: number,
  requestedSize: number,
  label: string,
) {
  if (page.page !== requestedPage || page.pageSize !== requestedSize)
    throw new ApiError(
      'INVALID_RESPONSE',
      `실제 API 응답(${label}) 페이지 정보가 요청과 일치하지 않습니다.`,
    );
}

function mapBuyerInquiry(input: unknown, memberId: string): Inquiry {
  const inquiry = asRecord(input, '1:1 문의');
  const status = asString(inquiry.status, '문의 상태');
  if (status !== 'RECEIVED' && status !== 'ANSWERED')
    throw new ApiError('INVALID_RESPONSE', '문의 상태 형식이 올바르지 않습니다.');
  const createdAt = asString(inquiry.createdAt, '문의 시각');
  if (Number.isNaN(Date.parse(createdAt)))
    throw new ApiError('INVALID_RESPONSE', '문의 시각 형식이 올바르지 않습니다.');
  return {
    id: asSafeId(inquiry.id, '문의'),
    memberId,
    title: asString(inquiry.title, '문의 제목'),
    body: asString(inquiry.content, '문의 내용'),
    answer: asNullableString(inquiry.answer, '문의 답변'),
    status: status === 'RECEIVED' ? 'waiting' : 'answered',
    createdAt,
  };
}

/**
 * 비회원 문의 접수 허용 여부(컴파일 상수). 2026-12-07 사용자 지시로 기존 동의 문구를 재사용해 true입니다.
 * 끄려면 이 값을 false로 바꾸고 재배포해야 합니다. 원격 차단 스위치는 아직 없습니다.
 */
const GUEST_INQUIRY_ENABLED = true;

/** 서버 계약(InquiryCreateRequest)을 전송 전에 확인하고 요청 본문을 만듭니다. memberId는 본문에 넣지 않습니다. 길이 기준은 errors.ts 주석을 따릅니다. */
function toInquirySubmitRequest(input: InquirySubmitInput): JsonRecord {
  // 비회원 접수는 개인정보 동의 문구가 확정될 때까지 제출 단계에서도 막습니다(화면 게이트와 함께 이중 방어).
  if (!GUEST_INQUIRY_ENABLED && input.memberId === undefined) {
    throw new ApiError(
      'VALIDATION',
      '비회원 문의는 아직 지원하지 않습니다. 회원으로 로그인해 주세요.',
    );
  }
  const inquiryType = (input.inquiryType ?? '').trim();
  const title = input.title.trim();
  const content = input.body.trim();
  if (!inquiryType || inquiryType.length > 50) {
    throw new ApiError('VALIDATION', '문의 유형을 선택해 주세요.');
  }
  if (!title || title.length > 200) {
    throw new ApiError('VALIDATION', '제목은 1~200자로 입력해 주세요.');
  }
  if (!content || content.length > 5000) {
    throw new ApiError('VALIDATION', '문의 내용은 1~5,000자로 입력해 주세요.');
  }
  // 회원 접수는 개인정보 동의 필드를 보내지 않습니다(회원 선택 동의는 확정 문구 이후 설계).
  if (input.memberId !== undefined) {
    return { inquiryType, title, content };
  }
  // 서버 계약: 비회원은 답변 받을 이메일이 필수입니다. 전화 입력은 사용자 결정으로 제외했습니다.
  const contactEmail = (input.contactEmail ?? '').trim();
  if (!contactEmail) {
    throw new ApiError('VALIDATION', '답변 받을 이메일을 입력해 주세요.');
  }
  if (contactEmail.length > 255 || !INQUIRY_EMAIL_PATTERN.test(contactEmail)) {
    throw new ApiError('VALIDATION', '답변 받을 이메일을 확인해 주세요.');
  }
  if (input.privacyAgreed !== true) {
    throw new ApiError('VALIDATION', '개인정보 수집·이용에 동의해 주세요.');
  }
  return { inquiryType, title, content, contactEmail, privacyAgreed: true };
}

/**
 * fetch 호출 뒤의 실패 중 접수 여부를 확인할 수 없는 실패인지 판단합니다(잠금 대상).
 * - 잠금: 모든 NETWORK(응답 헤더 전 포함, 요청이 서버에 닿았을 수 있음), AbortError(취소),
 *   상태가 있는 INVALID_RESPONSE(응답 형식 오류), 5xx, 분류되지 않은 오류
 * - 잠금 제외: 요청 전 실패(인증 없음 INVALID_CREDENTIALS, 설정 오류처럼 상태 없는 INVALID_RESPONSE),
 *   서버가 응답으로 거절한 4xx(400·401·429 등, 상태가 있음)
 * 요청 전 검증 실패(VALIDATION)는 이 함수에 도달하지 않습니다(toInquirySubmitRequest에서 fetch 전에 던짐).
 */
function mayHaveReachedServer(error: unknown): boolean {
  // 상태 없는 실패(NETWORK, AbortError, 상태 없는 오류)는 요청이 나갔을 수 있으므로 잠급니다.
  // 단 fetch 호출 전에 끝나는 검증 실패와 인증 없음은 요청이 나가지 않으므로 잠그지 않습니다.
  if (!(error instanceof ApiError)) return true;
  if (error.status === undefined) {
    return error.code !== 'VALIDATION' && error.code !== 'INVALID_CREDENTIALS';
  }
  // 상태가 있으면 상태 기준입니다. 2xx·3xx는 envelope의 success:false여도 서버가 처리했을 수 있으므로 잠급니다.
  // 4xx는 서버의 명시적 거절이므로 재시도를 허용합니다. 5xx는 잠급니다.
  return error.status < 400 || error.status >= 500;
}

/** 문의 등록 실패 상태를 화면 문구로 바꿉니다. 요청 본문이나 이메일은 메시지에 넣지 않습니다. */
/**
 * 문의 등록 실패를 화면에 보일 고정 문구의 ApiError로 바꿉니다.
 * 서버의 message와 fieldErrors reason 원문은 화면 문구로 쓰지 않습니다. 필드 이름만 전달합니다.
 * 분기는 상태 코드로 합니다. 4xx 비JSON 본문(code INVALID_RESPONSE)도 같은 문구로 나옵니다.
 */
function toInquirySubmitError(error: unknown): unknown {
  if (mayHaveReachedServer(error)) return new InquirySubmitUnconfirmedError();
  if (!(error instanceof ApiError)) return error;
  // fetch 호출 전 실패(인증 없음 등)는 상태가 없으므로 고정 문구를 그대로 둡니다.
  if (error.status === undefined) return error;
  if (error.status === 400) {
    return new ApiError('VALIDATION', '입력 내용을 확인해 주세요.', {
      status: 400,
      serverCode: error.serverCode,
      fieldErrors: error.fieldErrors?.map(({ field }) => ({
        field,
        reason: '',
      })),
    });
  }
  if (error.status === 401) {
    return new ApiError('INVALID_CREDENTIALS', '로그인 상태를 확인한 뒤 다시 시도해 주세요.', {
      status: 401,
      serverCode: error.serverCode,
    });
  }
  if (error.status === 429) {
    return new ApiError('HTTP', '요청이 많습니다. 잠시 후 다시 시도해 주세요.', {
      status: 429,
      serverCode: error.serverCode,
    });
  }
  return new ApiError('HTTP', '문의 접수에 실패했습니다. 다시 시도해 주세요.', {
    status: error.status,
    serverCode: error.serverCode,
  });
}

function mapCreatedInquiry(input: unknown): InquirySubmitResult {
  const inquiry = asRecord(input, '1:1 문의 접수');
  const status = asString(inquiry.status, '문의 상태');
  if (status !== 'RECEIVED' && status !== 'ANSWERED')
    throw new ApiError('INVALID_RESPONSE', '문의 상태 형식이 올바르지 않습니다.');
  const createdAt = asString(inquiry.createdAt, '문의 시각');
  if (Number.isNaN(Date.parse(createdAt)))
    throw new ApiError('INVALID_RESPONSE', '문의 시각 형식이 올바르지 않습니다.');
  return {
    id: asSafeId(inquiry.id, '문의'),
    title: asString(inquiry.title, '문의 제목'),
    body: asString(inquiry.content, '문의 내용'),
    answer: asNullableString(inquiry.answer, '문의 답변'),
    status: status === 'RECEIVED' ? 'waiting' : 'answered',
    createdAt,
  };
}

function mapMemberAddress(input: unknown): Address {
  const address = asRecord(input, '배송지');
  return {
    id: asSafeId(address.id, '배송지'),
    label: asString(address.label, '배송지 이름'),
    recipientName: asString(address.recipient, '받는 분'),
    phone: asString(address.recipientPhone, '배송지 연락처'),
    postalCode: asString(address.zipCode, '우편번호'),
    address1: asString(address.address, '주소'),
    address2:
      address.addressDetail === undefined || address.addressDetail === null
        ? ''
        : asString(address.addressDetail, '상세 주소'),
    isDefault: asBoolean(address.isDefault, '기본 배송지 여부'),
  };
}

function mapBuyerNotice(input: unknown): Notice {
  const notice = asRecord(input, '공지');
  const publishedAt = asString(notice.publishedAt, '공지 게시 시각');
  if (Number.isNaN(Date.parse(publishedAt)))
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답(공지 게시 시각) 형식이 올바르지 않습니다.',
    );
  return {
    id: asSafeId(notice.id, '공지'),
    title: asString(notice.title, '공지 제목'),
    body: typeof notice.content === 'string' ? notice.content : '',
    isPinned: asBoolean(notice.pinned, '공지 고정 여부'),
    publishedAt,
  };
}

function toMemberAddressRequest(input: AddressInput): Record<string, unknown> {
  return {
    label: input.label,
    recipient: input.recipientName,
    recipientPhone: input.phone,
    zipCode: input.postalCode,
    address: input.address1,
    ...(input.address2.trim() ? { addressDetail: input.address2 } : {}),
    isDefault: input.isDefault,
  };
}

const BUYER_ORDER_STATUSES = [
  'PENDING',
  'PAYMENT_PROCESSING',
  'WAITING_DEPOSIT',
  'PAID',
  'PREPARING',
  'CANCEL_REQUESTED',
  'SHIPPED',
  'DELIVERED',
  'CANCELED',
  'EXPIRED',
] as const;

function mapBuyerOrderSummary(input: unknown): BuyerOrderSummary {
  const order = asRecord(input, '주문 요약');
  const status = asString(order.status, '주문 상태');
  if (!BUYER_ORDER_STATUSES.some((candidate) => candidate === status)) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(주문 상태)을 처리할 수 없습니다.');
  }
  const createdAt = asString(order.createdAt, '주문 시각');
  if (Number.isNaN(Date.parse(createdAt)))
    throw new ApiError('INVALID_RESPONSE', '주문 시각 형식이 올바르지 않습니다.');
  return {
    orderNo: asString(order.orderNo, '주문번호'),
    status: status as BuyerOrderSummary['status'],
    orderName: asString(order.orderName, '주문명'),
    totalAmount: asNonNegativeSafeInteger(order.totalAmount, '주문 금액'),
    createdAt,
    cancellable: asBoolean(order.cancellable, '주문 취소 가능 여부'),
  };
}

function mapBuyerOrderTracking(input: unknown): BuyerOrderTracking {
  const tracking = asRecord(input, '배송 조회');
  if (!Array.isArray(tracking.details)) {
    throw new ApiError('INVALID_RESPONSE', '배송 이력 형식이 올바르지 않습니다.');
  }
  return {
    level: asNonNegativeSafeInteger(tracking.level, '배송 단계'),
    complete: asBoolean(tracking.complete, '배송 완료 여부'),
    details: tracking.details.map((entry: unknown) => {
      const detail = asRecord(entry, '배송 이력');
      return {
        level: asNonNegativeSafeInteger(detail.level, '배송 이력 단계'),
        time: asNullableString(detail.time, '배송 시각'),
        location: asNullableString(detail.location, '배송 위치'),
        description: asNullableString(detail.description, '배송 설명'),
      };
    }),
  };
}

function mapBuyerOrderDetail(input: unknown): BuyerOrderDetail {
  const order = asRecord(input, '주문 상세');
  const summary = mapBuyerOrderSummary(order);
  if (!Array.isArray(order.items))
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(주문 품목) 형식이 올바르지 않습니다.');
  const address =
    order.shippingAddress === null ? null : asRecord(order.shippingAddress, '주문 배송지');
  return {
    ...summary,
    refundAccountRequired: asBoolean(order.refundAccountRequired, '환불 계좌 필요 여부'),
    itemAmount: asNonNegativeSafeInteger(order.itemAmount, '상품 금액'),
    discountAmount: asNonNegativeSafeInteger(order.discountAmount, '할인 금액'),
    couponDiscountAmount: asNonNegativeSafeInteger(order.couponDiscountAmount, '쿠폰 할인 금액'),
    firstPurchaseDiscountAmount: asNonNegativeSafeInteger(
      order.firstPurchaseDiscountAmount,
      '첫 구매 할인 금액',
    ),
    pointsUsed: asNonNegativeSafeInteger(order.pointsUsed, '사용 적립금'),
    shippingFee: asNonNegativeSafeInteger(order.shippingFee, '배송비'),
    shippingAddress:
      address === null
        ? null
        : {
            recipient: asString(address.recipient, '받는 분'),
            recipientPhone: asString(address.recipientPhone, '수령인 연락처'),
            zipCode: asString(address.zipCode, '우편번호'),
            address: asString(address.address, '주소'),
            addressDetail: asNullableString(address.addressDetail, '상세 주소'),
            deliveryRequest: asNullableString(address.deliveryRequest, '배송 요청'),
          },
    courier: asNullableString(order.courier, '택배사'),
    trackingNumber: asNullableString(order.trackingNumber, '운송장 번호'),
    items: order.items.map((entry) => {
      const item = asRecord(entry, '주문 품목');
      return {
        id: asSafeId(item.id, '주문 품목'),
        skuId: asSafeId(item.skuId, 'SKU'),
        productName: asString(item.productName, '주문 상품명'),
        optionName: asString(item.optionName, '주문 옵션'),
        orderPrice: asNonNegativeSafeInteger(item.orderPrice, '주문 단가'),
        quantity: asNonNegativeSafeInteger(item.quantity, '주문 수량'),
        returnedQuantity: asNonNegativeSafeInteger(item.returnedQuantity, '반품 완료 수량'),
      };
    }),
  };
}

/** 관리자 회원 역할 변경에서 서버가 받는 값입니다. */
const ADMIN_ASSIGNABLE_ROLES: readonly string[] = ['USER', 'ADMIN'];

function toRefundAccountRequest(input: {
  bankCode: string;
  accountNumber: string;
  holderName: string;
}): JsonRecord {
  const bankCode = input.bankCode.trim();
  const accountNumber = input.accountNumber.trim();
  const holderName = input.holderName.trim();
  if (
    !bankCode ||
    !/^[0-9](-?[0-9]){5,19}$/.test(accountNumber) ||
    !holderName ||
    holderName.length > 50
  )
    throw new ApiError('VALIDATION', '환불 계좌 정보를 확인해 주세요.');
  return { bankCode, accountNumber, holderName };
}

function mapBuyerClaim(input: unknown): Claim {
  const claim = asRecord(input, '취소·반품·교환 신청');
  const type = asString(claim.type, '신청 종류');
  const status = asString(claim.status, '신청 상태');
  const requestedAt = asString(claim.requestedAt, '신청 시각');
  if (
    !['CANCEL', 'RETURN', 'EXCHANGE'].includes(type) ||
    !['REQUESTED', 'PROCESSING', 'COMPLETED', 'REJECTED', 'WITHDRAWN'].includes(status) ||
    Number.isNaN(Date.parse(requestedAt))
  )
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(신청 정보) 형식이 올바르지 않습니다.');
  return {
    id: asSafeId(claim.id, '신청'),
    orderId: asString(claim.orderNo, '주문번호'),
    type: type === 'CANCEL' ? 'cancel' : type === 'RETURN' ? 'return' : 'exchange',
    status:
      status === 'REQUESTED'
        ? 'requested'
        : status === 'PROCESSING'
          ? 'processing'
          : status === 'COMPLETED'
            ? 'completed'
            : status === 'REJECTED'
              ? 'rejected'
              : 'withdrawn',
    reason: asString(claim.reason, '신청 사유'),
    description: asString(claim.description, '신청 내용'),
    items: Array.isArray(claim.items)
      ? claim.items.map((entry) => {
          const item = asRecord(entry, '신청 품목');
          return {
            productId: asSafeId(item.productId, '상품'),
            ...(item.orderItemId == null
              ? {}
              : { orderItemId: asSafeId(item.orderItemId, '주문 품목') }),
            quantity: asNonNegativeSafeInteger(item.quantity, '신청 수량'),
            ...(item.skuId === null || item.skuId === undefined
              ? {}
              : { skuId: asSafeId(item.skuId, 'SKU') }),
            ...(item.productName === undefined
              ? {}
              : { productName: asString(item.productName, '신청 상품명') }),
            ...(item.optionName === undefined
              ? {}
              : { optionName: asString(item.optionName, '신청 옵션명') }),
            ...(item.orderPrice === undefined
              ? {}
              : {
                  unitPrice: asNonNegativeSafeInteger(item.orderPrice, '신청 단가'),
                }),
          };
        })
      : [],
    returnMethod:
      claim.returnMethod === 'PICKUP'
        ? 'pickup'
        : claim.returnMethod === 'DIRECT'
          ? 'direct'
          : undefined,
    returnAddress:
      claim.returnAddress === null || claim.returnAddress === undefined
        ? undefined
        : (() => {
            const address = asRecord(claim.returnAddress, '회수 주소');
            return {
              recipientName: asString(address.recipient, '받는 분'),
              phone: asString(address.recipientPhone, '연락처'),
              postalCode: asString(address.zipCode, '우편번호'),
              address1: asString(address.address, '주소'),
              address2: asNullableString(address.addressDetail, '상세 주소') ?? '',
            };
          })(),
    attachments: Array.isArray(claim.attachments)
      ? claim.attachments.map((entry) => {
          const attachment = asRecord(entry, '첨부 정보');
          return {
            fileName: asString(attachment.fileName, '파일 이름'),
            mimeType: asString(attachment.mimeType, '파일 형식'),
            sizeBytes: asNonNegativeSafeInteger(attachment.sizeBytes, '파일 크기'),
          };
        })
      : [],
    requestedAt,
  };
}

function mapMemberCoupon(input: unknown): Coupon {
  const coupon = asRecord(input, '회원 쿠폰');
  const discountType = asString(coupon.discountType, '쿠폰 할인 종류');
  if (discountType !== 'RATE' && discountType !== 'AMOUNT')
    throw new ApiError('INVALID_RESPONSE', '쿠폰 할인 종류가 올바르지 않습니다.');
  const status = asString(coupon.status, '쿠폰 상태');
  if (!['AVAILABLE', 'PAUSED', 'USED', 'EXPIRED'].includes(status))
    throw new ApiError('INVALID_RESPONSE', '쿠폰 상태가 올바르지 않습니다.');
  const issuedAt = asString(coupon.issuedAt, '쿠폰 발급 시각');
  return {
    ...mapCouponScope(coupon),
    issuedAt,
    usedAt: asNullableString(coupon.usedAt, '쿠폰 사용 시각'),
    id: asSafeId(coupon.id, '쿠폰'),
    adminCouponId: asSafeId(coupon.couponId, '쿠폰 카탈로그'),
    name: asString(coupon.name, '쿠폰 이름'),
    discountType: discountType === 'RATE' ? 'rate' : 'amount',
    discountValue: asNonNegativeSafeInteger(coupon.discountValue, '쿠폰 할인 값'),
    maxDiscountAmount:
      coupon.maxDiscountAmount === null
        ? undefined
        : asNonNegativeSafeInteger(coupon.maxDiscountAmount, '최대 할인 금액'),
    minOrderAmount: asNonNegativeSafeInteger(coupon.minOrderAmount, '최소 주문 금액'),
    expiresAt: asString(coupon.expiresAt, '쿠폰 만료 시각'),
    isUsed: status === 'USED',
    status:
      status === 'AVAILABLE'
        ? 'available'
        : status === 'PAUSED'
          ? 'paused'
          : status === 'USED'
            ? 'used'
            : 'expired',
  };
}

function mapCouponOffer(input: unknown): CouponOffer {
  const offer = asRecord(input, '쿠폰 제안');
  const discountType = asString(offer.discountType, '쿠폰 할인 종류');
  const issueMethod = asString(offer.issueMethod, '쿠폰 발급 방법');
  if (
    (discountType !== 'RATE' && discountType !== 'AMOUNT') ||
    !['AUTOMATIC', 'DOWNLOAD', 'CODE', 'ADMIN'].includes(issueMethod)
  )
    throw new ApiError('INVALID_RESPONSE', '쿠폰 제안 형식이 올바르지 않습니다.');
  return {
    ...mapCouponScope(offer),
    id: asSafeId(offer.id, '쿠폰'),
    name: asString(offer.name, '쿠폰 이름'),
    discountType: discountType === 'RATE' ? 'rate' : 'amount',
    discountValue: asNonNegativeSafeInteger(offer.discountValue, '쿠폰 할인 값'),
    maxDiscountAmount:
      offer.maxDiscountAmount === null
        ? undefined
        : asNonNegativeSafeInteger(offer.maxDiscountAmount, '최대 할인 금액'),
    minOrderAmount: asNonNegativeSafeInteger(offer.minOrderAmount, '최소 주문 금액'),
    expiresAt: asString(offer.expiresAt, '쿠폰 만료 시각'),
    issueMethod:
      issueMethod === 'AUTOMATIC'
        ? 'automatic'
        : issueMethod === 'DOWNLOAD'
          ? 'download'
          : issueMethod === 'ADMIN'
            ? 'admin'
            : 'code',
    isAcquired: asBoolean(offer.acquired, '쿠폰 발급 여부'),
  };
}

function mapBuyerEvent(input: unknown): ShopEvent {
  const event = asRecord(input, '이벤트');
  const status = asString(event.status, '이벤트 상태');
  if (!['ONGOING', 'UPCOMING', 'ENDED'].includes(status))
    throw new ApiError('INVALID_RESPONSE', '이벤트 상태가 올바르지 않습니다.');
  if (!Array.isArray(event.heroTitle) || !Array.isArray(event.sections))
    throw new ApiError('INVALID_RESPONSE', '이벤트 상세 형식이 올바르지 않습니다.');
  const startAt = asString(event.startAt, '이벤트 시작 시각');
  const endAt = asString(event.endAt, '이벤트 종료 시각');
  if (Number.isNaN(Date.parse(startAt)) || Number.isNaN(Date.parse(endAt)))
    throw new ApiError('INVALID_RESPONSE', '이벤트 기간 형식이 올바르지 않습니다.');
  return {
    id: asSafeId(event.id, '이벤트'),
    title: asString(event.title, '이벤트 이름'),
    subtitle: asString(event.subtitle, '이벤트 부제'),
    status: status === 'ONGOING' ? 'ongoing' : status === 'UPCOMING' ? 'upcoming' : 'ended',
    startAt,
    endAt,
    eyebrow: asString(event.eyebrow, '이벤트 소제목'),
    heroTitle: event.heroTitle.map((line) => asString(line, '이벤트 제목')),
    heroDescription: asString(event.heroDescription, '이벤트 설명'),
    body: asString(event.body, '이벤트 본문'),
    sections: event.sections.map((entry) => {
      const section = asRecord(entry, '이벤트 섹션');
      return {
        heading: asString(section.heading, '섹션 제목'),
        body: asString(section.body, '섹션 본문'),
      };
    }),
    searchKeyword: asString(event.searchKeyword, '이벤트 검색어'),
  };
}

function mapBuyerDetailToOrder(detail: BuyerOrderDetail): Order {
  const statuses: Record<BuyerOrderDetail['status'], Order['status']> = {
    PENDING: 'paymentPending',
    PAYMENT_PROCESSING: 'paymentPending',
    WAITING_DEPOSIT: 'paymentPending',
    PAID: 'paid',
    PREPARING: 'preparing',
    CANCEL_REQUESTED: 'preparing',
    SHIPPED: 'shipping',
    DELIVERED: 'delivered',
    CANCELED: 'canceled',
    EXPIRED: 'canceled',
  };
  const address = detail.shippingAddress;
  return {
    id: detail.orderNo,
    orderNumber: detail.orderNo,
    orderedAt: detail.createdAt,
    status: statuses[detail.status],
    lines: detail.items.map((item) => ({
      orderItemId: item.id,
      remainingQuantity: Math.max(0, item.quantity - item.returnedQuantity),
      productName: item.productName,
      unitPrice: item.orderPrice,
      quantity: item.quantity,
      skuId: item.skuId,
      optionLabel: item.optionName,
    })),
    productTotal: detail.itemAmount,
    shippingFee: detail.shippingFee,
    discountTotal: detail.discountAmount,
    couponDiscountAmount: detail.couponDiscountAmount,
    firstPurchaseDiscountAmount: detail.firstPurchaseDiscountAmount,
    pointUsed: detail.pointsUsed,
    paymentTotal: detail.totalAmount,
    refundAccountRequired: detail.refundAccountRequired,
    claimCancelEligible: ['PENDING', 'WAITING_DEPOSIT', 'PAID', 'PREPARING'].includes(
      detail.status,
    ),
    claimReturnEligible: ['SHIPPED', 'DELIVERED'].includes(detail.status),
    shippingAddress: address
      ? {
          id: `order-${detail.orderNo}`,
          label: '주문 배송지',
          recipientName: address.recipient,
          phone: address.recipientPhone,
          postalCode: address.zipCode,
          address1: address.address,
          address2: address.addressDetail ?? '',
          isDefault: false,
        }
      : {
          id: `order-${detail.orderNo}`,
          label: '주문 배송지',
          recipientName: '',
          phone: '',
          postalCode: '',
          address1: '',
          address2: '',
          isDefault: false,
        },
    trackingCarrier: detail.courier,
    trackingNumber: detail.trackingNumber,
  };
}

function asSafeId(input: unknown, field: string): string {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < 0) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) ID가 안전한 정수가 아닙니다.`);
  }
  return String(input);
}

function asBoolean(input: unknown, field: string): boolean {
  if (typeof input !== 'boolean') {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  return input;
}

/** 서버 OrderCreateRequest 제약과 맞춘 주문 생성 한도 */
const ORDER_CREATE_MAX_ITEMS = 50;
const ORDER_CREATE_MAX_QUANTITY = 1_000_000_000;
const ORDER_CREATE_RECIPIENT_MAX_LENGTH = 50;
const ORDER_CREATE_TEXT_MAX_LENGTH = 200;
const ORDER_CREATE_PHONE_PATTERN = /^\d{2,3}-?\d{3,4}-?\d{4}$/;
const ORDER_CREATE_ZIP_CODE_PATTERN = /^\d{5}$/;

/** 서버로 보내는 주문 생성 본문. 쿠폰·적립금·결제 수단·주소록 식별자는 서버 계약에 없어 넣지 않습니다. */
interface OrderCreateRequestBody {
  items: { skuId: number; quantity: number }[];
  delivery: {
    recipient: string;
    recipientPhone: string;
    zipCode: string;
    address: string;
    addressDetail?: string;
    deliveryRequest?: string;
  };
}

interface OrderCreateResult {
  orderNo: string;
  amount: number;
  expiresAt: string;
}

/** 서버 호출 전 검증 실패. 메시지와 필드 사유에는 주소·연락처·서버 응답 본문을 넣지 않습니다. */
function orderValidationError(field: string, message: string): ApiError {
  return new ApiError('VALIDATION', message, {
    fieldErrors: [{ field, reason: message }],
  });
}

/**
 * 구매자 주문 상세·취소 경로를 만듭니다. 주문번호 형식이 어긋나면(예: "." 또는 "..") fetch 전에 막아
 * 다른 API 경로로 정규화되지 않게 합니다.
 */
function buildBuyerOrderPath(orderNo: string, suffix = ''): string {
  if (!isValidOrderNo(orderNo))
    throw orderValidationError('orderNo', '주문번호 형식을 확인해 주세요.');
  return `/api/v1/orders/${encodeURIComponent(orderNo)}${suffix}`;
}

/** 양의 정수 문자열만 SKU ID 숫자로 바꿉니다. 장바구니 optionId를 SKU로 바꾸는 일은 하지 않습니다. */
function parseOrderSkuId(value: string | null | undefined): number | null {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  const skuId = Number(value);
  return Number.isSafeInteger(skuId) ? skuId : null;
}

/**
 * 주문 생성 입력을 서버 계약 본문으로 바꿉니다. 실패는 모두 fetch 전에 던집니다.
 * 쿠폰·적립금은 서버 계약이 없으므로 값이 있으면 실패시킵니다(fail-closed).
 */
function buildOrderCreateRequestBody(input: CreateOrderInput): OrderCreateRequestBody {
  if (input.couponId !== null)
    throw orderValidationError('couponId', '쿠폰 주문은 아직 지원되지 않습니다.');
  if (input.pointsToUse !== 0)
    throw orderValidationError('pointsToUse', '적립금 주문은 아직 지원되지 않습니다.');
  if (input.lines.length === 0 || input.lines.length > ORDER_CREATE_MAX_ITEMS)
    throw orderValidationError(
      'items',
      `주문 상품은 1개 이상 ${ORDER_CREATE_MAX_ITEMS}개 이하여야 합니다.`,
    );

  const seenSkuIds = new Set<number>();
  const items = input.lines.map((line, index) => {
    const skuField = `items[${index}].skuId`;
    const skuId = parseOrderSkuId(line.skuId);
    if (skuId === null)
      throw orderValidationError(skuField, '주문 옵션 정보가 없어 주문할 수 없습니다.');
    if (seenSkuIds.has(skuId))
      throw orderValidationError(skuField, '같은 옵션은 한 줄로 합쳐서 주문해 주세요.');
    seenSkuIds.add(skuId);
    if (
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > ORDER_CREATE_MAX_QUANTITY
    )
      throw orderValidationError(
        `items[${index}].quantity`,
        `수량은 1 이상 ${ORDER_CREATE_MAX_QUANTITY.toLocaleString('en-US')} 이하여야 합니다.`,
      );
    return { skuId, quantity: line.quantity };
  });

  const address = input.shippingAddress;
  const recipient = address.recipientName.trim();
  if (recipient === '' || recipient.length > ORDER_CREATE_RECIPIENT_MAX_LENGTH)
    throw orderValidationError(
      'delivery.recipient',
      `받는 분 이름을 1자 이상 ${ORDER_CREATE_RECIPIENT_MAX_LENGTH}자 이하로 입력해 주세요.`,
    );
  const recipientPhone = address.phone.trim();
  if (!ORDER_CREATE_PHONE_PATTERN.test(recipientPhone))
    throw orderValidationError('delivery.recipientPhone', '연락처 형식을 확인해 주세요.');
  const zipCode = address.postalCode.trim();
  if (!ORDER_CREATE_ZIP_CODE_PATTERN.test(zipCode))
    throw orderValidationError('delivery.zipCode', '우편번호 5자리를 확인해 주세요.');
  const street = address.address1.trim();
  if (street === '' || street.length > ORDER_CREATE_TEXT_MAX_LENGTH)
    throw orderValidationError(
      'delivery.address',
      `주소를 1자 이상 ${ORDER_CREATE_TEXT_MAX_LENGTH}자 이하로 입력해 주세요.`,
    );
  const addressDetail = address.address2.trim();
  if (addressDetail.length > ORDER_CREATE_TEXT_MAX_LENGTH)
    throw orderValidationError(
      'delivery.addressDetail',
      `상세 주소는 ${ORDER_CREATE_TEXT_MAX_LENGTH}자 이하로 입력해 주세요.`,
    );
  const deliveryRequest = input.deliveryRequest.trim();
  if (deliveryRequest.length > ORDER_CREATE_TEXT_MAX_LENGTH)
    throw orderValidationError(
      'delivery.deliveryRequest',
      `배송 요청은 ${ORDER_CREATE_TEXT_MAX_LENGTH}자 이하로 입력해 주세요.`,
    );

  return {
    items,
    delivery: {
      recipient,
      recipientPhone,
      zipCode,
      address: street,
      ...(addressDetail ? { addressDetail } : {}),
      ...(deliveryRequest ? { deliveryRequest } : {}),
    },
  };
}

/**
 * 주문 POST 뒤 응답을 읽지 못했을 때 붙이는 표식입니다. 서버는 이미 접수했을 수 있으므로
 * 화면은 주문 실패가 아니라 "주문 내역에서 확인" 안내를 보여 줘야 합니다.
 */
const ORDER_ACCEPTED_UNVERIFIED_CODE = 'ORDER_ACCEPTED_UNVERIFIED';

/** 201 응답 data를 unknown에서 좁힙니다. 형식이 어긋나면 INVALID_RESPONSE입니다. */
function mapOrderCreateResponse(input: unknown): OrderCreateResult {
  const created = asRecord(input, '주문 생성');
  const orderNo = asString(created.orderNo, '주문번호');
  if (!isValidOrderNo(orderNo))
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(주문번호) 형식이 올바르지 않습니다.');
  asString(created.orderName, '주문명');
  const amount = asNonNegativeSafeInteger(created.amount, '결제 금액');
  const expiresAt = asString(created.expiresAt, '결제 기한');
  if (Number.isNaN(Date.parse(expiresAt)))
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(결제 기한) 형식이 올바르지 않습니다.');
  return { orderNo, amount, expiresAt };
}

const ADMIN_ORDER_STATUSES = [
  'PENDING',
  'PAYMENT_PROCESSING',
  'WAITING_DEPOSIT',
  'PAID',
  'PREPARING',
  'CANCEL_REQUESTED',
  'SHIPPED',
  'DELIVERED',
  'CANCELED',
  'EXPIRED',
] as const;

function adminStatus(input: unknown, field: string): AdminOrderApiStatus {
  const value = asString(input, field);
  if (!(ADMIN_ORDER_STATUSES as readonly string[]).includes(value)) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  return value as AdminOrderApiStatus;
}

function mapAdminApiPage<T>(
  input: unknown,
  field: string,
  mapItem: (value: unknown) => T,
): AdminApiPage<T> {
  const page = asRecord(input, field);
  if (!Array.isArray(page.content)) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  return {
    content: page.content.map(mapItem),
    page: asNonNegativeSafeInteger(page.page, '페이지'),
    size: asNonNegativeSafeInteger(page.size, '페이지 크기'),
    totalElements: asNonNegativeSafeInteger(page.totalElements, '전체 항목 수'),
    totalPages: asNonNegativeSafeInteger(page.totalPages, '전체 페이지 수'),
  };
}

function mapAdminOrderSummary(input: unknown): AdminOrderSummaryDto {
  const row = asRecord(input, '관리자 주문');
  const paidAt = row.paidAt === undefined ? undefined : asNullableString(row.paidAt, '결제 시각');
  return {
    id: asSafeId(row.id, '주문'),
    orderNo: asString(row.orderNo, '주문번호'),
    memberId: asSafeId(row.memberId, '회원'),
    status: adminStatus(row.status, '주문 상태'),
    orderName: asString(row.orderName, '주문명'),
    totalAmount: asNonNegativeSafeInteger(row.totalAmount, '주문 금액'),
    createdAt: asString(row.createdAt, '주문 시각'),
    paidAt,
  };
}

const ADMIN_MEMBER_ROLES: readonly AdminMemberRole[] = ['USER', 'ADMIN', 'SUPER_ADMIN'];
const ADMIN_MEMBER_STATUSES: readonly AdminMemberStatus[] = ['ACTIVE', 'SUSPENDED', 'WITHDRAWN'];

/**
 * 관리자 회원 목록 항목을 필드별로 독립 파싱합니다. id만 필수이고, 나머지는 누락·형식 오류 시 null입니다.
 * 한 필드의 오류 때문에 목록 전체가 실패하지 않도록 하며, 화면은 null을 '—'로 표시합니다.
 */
function mapAdminMemberSummary(input: unknown): AdminMemberSummaryDto {
  const row = asRecord(input, '관리자 회원');
  const optionalString = (value: unknown): string | null =>
    typeof value === 'string' ? value : null;
  const optionalEnum = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
    typeof value === 'string' && (allowed as readonly string[]).includes(value)
      ? (value as T)
      : null;
  const createdAt = optionalString(row.createdAt);
  return {
    id: asSafeId(row.id, '회원'),
    email: optionalString(row.email),
    name: optionalString(row.name),
    role: optionalEnum(row.role, ADMIN_MEMBER_ROLES),
    status: optionalEnum(row.status, ADMIN_MEMBER_STATUSES),
    createdAt: createdAt !== null && !Number.isNaN(Date.parse(createdAt)) ? createdAt : null,
  };
}

function mapAdminOrderDetail(input: unknown): AdminOrderDetailDto {
  const row = asRecord(input, '관리자 주문 상세');
  const optionalText = (record: JsonRecord, key: string) =>
    record[key] === undefined ? undefined : asString(record[key], key);
  const optionalId = (key: string, field: string) =>
    row[key] === undefined ? undefined : asSafeId(row[key], field);
  const optionalAmount = (record: JsonRecord, key: string) =>
    record[key] === undefined ? undefined : asNonNegativeSafeInteger(record[key], key);
  const optionalNullableText = (record: JsonRecord, key: string) =>
    record[key] === undefined ? undefined : asNullableString(record[key], key);
  const optionalBoolean = (key: string) =>
    row[key] === undefined || row[key] === null
      ? null
      : typeof row[key] === 'boolean'
        ? row[key]
        : null;
  const detailStatus = row.status === undefined ? undefined : adminStatus(row.status, '주문 상태');
  const address =
    row.shippingAddress === undefined
      ? undefined
      : row.shippingAddress === null
        ? null
        : (() => {
            const value = asRecord(row.shippingAddress, '배송지');
            return {
              recipient: optionalText(value, 'recipient'),
              recipientPhone: optionalText(value, 'recipientPhone'),
              zipCode: optionalText(value, 'zipCode'),
              address: optionalText(value, 'address'),
              addressDetail: optionalText(value, 'addressDetail'),
              deliveryRequest: optionalText(value, 'deliveryRequest'),
            };
          })();
  if (
    (row.items !== undefined && !Array.isArray(row.items)) ||
    (row.statusHistory !== undefined && !Array.isArray(row.statusHistory))
  ) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(주문 상세) 형식이 올바르지 않습니다.');
  }
  const items = row.items?.map((value) => {
    const item = asRecord(value, '주문 품목');
    const status = optionalText(item, 'status');
    if (status !== undefined && !['ORDERED', 'CANCELED', 'RETURNED'].includes(status)) {
      throw new ApiError('INVALID_RESPONSE', '주문 품목 상태가 올바르지 않습니다.');
    }
    return {
      id: item.id === undefined ? undefined : asSafeId(item.id, '주문 품목'),
      skuId:
        item.skuId === undefined
          ? undefined
          : item.skuId === null
            ? null
            : asSafeId(item.skuId, 'SKU'),
      productName: optionalText(item, 'productName'),
      optionName: optionalText(item, 'optionName'),
      orderPrice: optionalAmount(item, 'orderPrice'),
      quantity: optionalAmount(item, 'quantity'),
      status: status as 'ORDERED' | 'CANCELED' | 'RETURNED' | undefined,
    };
  });
  const payment =
    row.payment === undefined
      ? undefined
      : row.payment === null
        ? null
        : (() => {
            const value = asRecord(row.payment, '결제');
            const status = optionalText(value, 'status');
            if (
              status !== undefined &&
              !['READY', 'WAITING_DEPOSIT', 'DONE', 'CANCELED', 'FAILED'].includes(status)
            ) {
              throw new ApiError('INVALID_RESPONSE', '결제 상태가 올바르지 않습니다.');
            }
            const virtualAccount =
              value.virtualAccount === undefined
                ? undefined
                : value.virtualAccount === null
                  ? null
                  : (() => {
                      const account = asRecord(value.virtualAccount, '가상계좌');
                      return {
                        bankCode: optionalText(account, 'bankCode'),
                        accountNumber: optionalText(account, 'accountNumber'),
                        customerName: optionalText(account, 'customerName'),
                        dueDate: optionalText(account, 'dueDate'),
                        expired:
                          account.expired === undefined
                            ? undefined
                            : asBoolean(account.expired, '입금 기한 만료 여부'),
                      };
                    })();
            return {
              method: optionalText(value, 'method'),
              status: status as
                'READY' | 'WAITING_DEPOSIT' | 'DONE' | 'CANCELED' | 'FAILED' | undefined,
              approvedAmount: optionalAmount(value, 'approvedAmount'),
              balanceAmount: optionalAmount(value, 'balanceAmount'),
              approvedAt: optionalNullableText(value, 'approvedAt'),
              virtualAccount,
            };
          })();
  const statusHistory = row.statusHistory?.map((entry) => {
    const history = asRecord(entry, '상태 이력');
    return {
      status: optionalText(history, 'status'),
      occurredAt: optionalText(history, 'occurredAt'),
      note: optionalText(history, 'note'),
    };
  });
  return {
    cancellable: optionalBoolean('cancellable'),
    refundAccountRequired: optionalBoolean('refundAccountRequired'),
    id: optionalId('id', '주문'),
    orderNo: optionalText(row, 'orderNo'),
    memberId: optionalId('memberId', '회원'),
    status: detailStatus,
    orderName: optionalText(row, 'orderName'),
    totalAmount: optionalAmount(row, 'totalAmount'),
    createdAt: optionalText(row, 'createdAt'),
    paidAt: row.paidAt === undefined ? undefined : asNullableString(row.paidAt, '결제 시각'),
    itemAmount: optionalAmount(row, 'itemAmount'),
    discountAmount: optionalAmount(row, 'discountAmount'),
    shippingFee: optionalAmount(row, 'shippingFee'),
    shippingAddress: address,
    courier: optionalNullableText(row, 'courier'),
    trackingNumber: optionalNullableText(row, 'trackingNumber'),
    items,
    payment,
    cancelReason: optionalNullableText(row, 'cancelReason'),
    cancelledByMemberId:
      row.cancelledByMemberId === undefined
        ? undefined
        : row.cancelledByMemberId === null
          ? null
          : asSafeId(row.cancelledByMemberId, '취소 회원'),
    cancelledAt: optionalNullableText(row, 'cancelledAt'),
    adminMemo: optionalNullableText(row, 'adminMemo'),
    statusHistory,
  };
}

function mapAdminMemberDetail(input: unknown): AdminMemberDetailDto {
  const row = asRecord(input, '관리자 회원 상세');
  const optionalText = (record: JsonRecord, key: string) =>
    record[key] === undefined ? undefined : asString(record[key], key);
  const optionalId = (key: string, field: string) =>
    row[key] === undefined ? undefined : asSafeId(row[key], field);
  const role = row.role === undefined ? undefined : asString(row.role, '회원 권한');
  const status = row.status === undefined ? undefined : asString(row.status, '회원 상태');
  if (role !== undefined && !['USER', 'ADMIN', 'SUPER_ADMIN'].includes(role)) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(회원 권한) 형식이 올바르지 않습니다.');
  }
  if (status !== undefined && !['ACTIVE', 'SUSPENDED', 'WITHDRAWN'].includes(status)) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(회원 상태) 형식이 올바르지 않습니다.');
  }
  if (row.recentOrders !== undefined && !Array.isArray(row.recentOrders)) {
    throw new ApiError('INVALID_RESPONSE', '최근 주문 형식이 올바르지 않습니다.');
  }
  const nullable = (key: string) => asNullableString(row[key], key);
  return {
    id: optionalId('id', '회원'),
    email: optionalText(row, 'email'),
    name: optionalText(row, 'name'),
    role: role as AdminMemberSummaryDto['role'] | undefined,
    status: status as AdminMemberSummaryDto['status'] | undefined,
    createdAt: optionalText(row, 'createdAt'),
    phone: row.phone === undefined ? undefined : nullable('phone'),
    withdrawnAt: row.withdrawnAt === undefined ? undefined : nullable('withdrawnAt'),
    withdrawalReason: row.withdrawalReason === undefined ? undefined : nullable('withdrawalReason'),
    withdrawalReasonDetail:
      row.withdrawalReasonDetail === undefined ? undefined : nullable('withdrawalReasonDetail'),
    pointBalance:
      row.pointBalance === undefined
        ? undefined
        : asNonNegativeSafeInteger(row.pointBalance, '적립금 잔액'),
    suspensionReason: row.suspensionReason === undefined ? undefined : nullable('suspensionReason'),
    recentOrders: row.recentOrders?.map((entry) => {
      const order = asRecord(entry, '회원 최근 주문');
      return {
        id: order.id === undefined ? undefined : asSafeId(order.id, '주문'),
        orderNo: optionalText(order, 'orderNo'),
        status: order.status === undefined ? undefined : adminStatus(order.status, '주문 상태'),
        orderName: optionalText(order, 'orderName'),
        totalAmount:
          order.totalAmount === undefined
            ? undefined
            : asNonNegativeSafeInteger(order.totalAmount, '주문 금액'),
        createdAt: optionalText(order, 'createdAt'),
      };
    }),
  };
}

function asImageUrl(input: unknown, field: string): string {
  const imageUrl = asString(input, field);
  if (
    !imageUrl ||
    imageUrl.includes('\\') ||
    Array.from(imageUrl).some((character) => (character.codePointAt(0) ?? 0) < 32)
  )
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) URL 형식이 올바르지 않습니다.`);
  if (imageUrl.startsWith('/') && !imageUrl.startsWith('//')) return imageUrl;
  try {
    const parsedUrl = new URL(imageUrl);
    if (
      (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') &&
      !parsedUrl.username &&
      !parsedUrl.password
    )
      return imageUrl;
  } catch {
    // API 경계에서 브라우저가 처리할 수 없는 이미지 주소를 거부합니다.
  }
  throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) URL 형식이 올바르지 않습니다.`);
}

function asNullableImageUrl(input: unknown, field: string): string | null {
  return input === null ? null : asImageUrl(input, field);
}

function mapProductDetailImage(input: unknown, productId: string, index: number): ProductImage {
  const image = asRecord(input, '상품 상세 이미지');
  return {
    id: `api-${productId}-image-${index}`,
    url: asImageUrl(image.url, '상품 상세 이미지'),
    alt: asString(image.alt, '상품 이미지 대체 텍스트'),
  };
}

function mapProductDetailSpecification(input: unknown): ProductSpecification {
  const specification = asRecord(input, '상품 사양');
  return {
    label: asString(specification.label, '상품 사양 이름'),
    value: asString(specification.value, '상품 사양 값'),
  };
}

function mapProductDetailSku(input: unknown, priceVisible: boolean): ApiProductDetailSku {
  const sku = asRecord(input, '상품 SKU');
  const skuPrice = asNullableNumber(sku.price, 'SKU 판매가');
  if (priceVisible && skuPrice === null) {
    throw new ApiError('INVALID_RESPONSE', '금액 표시 상품의 SKU 판매가가 없습니다.');
  }
  return {
    id: asSafeId(sku.id, 'SKU'),
    optionName: asString(sku.optionName, 'SKU 옵션 이름'),
    price: priceVisible ? skuPrice : null,
    soldOut: asBoolean(sku.soldOut, 'SKU 품절 여부'),
  };
}

const PRODUCT_SHIPPING_FEE_TYPES: readonly ProductShippingFeeType[] = [
  'DEFAULT',
  'FREE',
  'FIXED',
  'CONDITIONAL_FREE',
];

function mapProductDetail(input: unknown, requestedProductId: string): ApiProductDetail {
  const detail = asRecord(input, '상품 상세');
  const productId = asSafeId(detail.id, '상품');
  if (productId !== requestedProductId) {
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답 상품 ID가 요청한 상품과 일치하지 않습니다.',
    );
  }

  const status = asString(detail.status, '상품 상태');
  if (status === 'HIDDEN' || status === 'DELETED') {
    throw new ApiError('NOT_FOUND', '상품을 찾을 수 없습니다.');
  }
  if (status !== 'ON_SALE' && status !== 'SOLD_OUT') {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(상품 상태)을 처리할 수 없습니다.');
  }

  const soldOut = asBoolean(detail.soldOut, '품절 여부');
  if (soldOut !== (status === 'SOLD_OUT')) {
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답(상품 상태와 품절 여부)이 일치하지 않습니다.',
    );
  }

  const priceVisible = asBoolean(detail.priceVisible, '가격 표시 여부');
  const responsePrice = asNullableNumber(detail.price, '판매가');
  const responseListPrice = asNullableNumber(detail.listPrice, '정가');
  if (priceVisible && responsePrice === null) {
    throw new ApiError('INVALID_RESPONSE', '금액 표시 상품에 판매가가 없습니다.');
  }
  if (!Array.isArray(detail.certifications) || !Array.isArray(detail.images)) {
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답(상품 상세 목록) 형식이 올바르지 않습니다.',
    );
  }
  if (!Array.isArray(detail.skus) || !Array.isArray(detail.specifications)) {
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답(상품 상세 목록) 형식이 올바르지 않습니다.',
    );
  }

  const descriptionFormat = asString(detail.descriptionFormat, '상품 상세 서식');
  if (descriptionFormat !== 'PLAIN' && descriptionFormat !== 'RICH_V1') {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(상품 상세 서식)을 처리할 수 없습니다.');
  }
  const reviewCount = asNumber(detail.reviewCount, '리뷰 수');
  if (!Number.isSafeInteger(reviewCount) || reviewCount < 0) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(리뷰 수) 형식이 올바르지 않습니다.');
  }

  const mappedImages = detail.images.map((image, index) =>
    mapProductDetailImage(image, productId, index),
  );
  const certifications = detail.certifications.map((certification) =>
    asString(asRecord(certification, '상품 인증').label, '상품 인증 표시 이름'),
  );
  const skus = detail.skus.map((sku) => mapProductDetailSku(sku, priceVisible));
  return {
    kind: 'api-detail',
    id: productId,
    name: asString(detail.name, '상품명'),
    brand: asNullableString(detail.brand, '브랜드'),
    categoryId: detail.categoryId === null ? null : asSafeId(detail.categoryId, '카테고리'),
    price: priceVisible ? responsePrice : null,
    listPrice: priceVisible ? responseListPrice : null,
    priceVisible,
    stockStatus: soldOut ? 'soldOut' : 'inStock',
    thumbnailUrl: detail.imageUrl === null ? null : asImageUrl(detail.imageUrl, '대표 상품 이미지'),
    summary: asNullableString(detail.summary, '상품 요약'),
    detailDescription: asString(detail.description, '상품 상세 설명'),
    detailDescriptionFormat: descriptionFormat === 'PLAIN' ? 'plain' : 'rich-v1',
    modelName: asNullableString(detail.modelName, '모델명'),
    images: mappedImages,
    skus,
    specifications: detail.specifications.map(mapProductDetailSpecification),
    certifications,
    countryOfOrigin: asNullableString(detail.countryOfOrigin, '원산지'),
    shippingEstimate: asNullableString(detail.shippingEstimate, '배송 예정'),
    rating: asNullableNumber(detail.rating, '평점'),
    reviewCount,
    isFeatured: asBoolean(detail.featured, '추천 상품 여부'),
    todayDeal: asBoolean(detail.todayDeal, '오늘의 상품 여부'),
    // 필드가 없는 응답은 전역 배송 정책을 따르는 DEFAULT로 봅니다. 알 수 없는 값은 거부합니다.
    shippingFeeType:
      detail.shippingFeeType === undefined
        ? 'DEFAULT'
        : asEnumValue(detail.shippingFeeType, PRODUCT_SHIPPING_FEE_TYPES, '상품 배송비 유형'),
    shippingFee:
      detail.shippingFee === undefined || detail.shippingFee === null
        ? null
        : asNonNegativeSafeInteger(detail.shippingFee, '상품 배송비'),
    freeShippingThreshold:
      detail.freeShippingThreshold === undefined || detail.freeShippingThreshold === null
        ? null
        : asNonNegativeSafeInteger(detail.freeShippingThreshold, '상품 무료배송 기준'),
  };
}

function mapProductSummary(input: unknown): ProductSummary {
  const summary = asRecord(input, '상품 목록');
  const status = asString(summary.status, '상품 상태');
  if (status === 'HIDDEN' || status === 'DELETED') {
    throw new ApiError(
      'INVALID_RESPONSE',
      '구매자에게 공개되지 않는 상품이 목록 응답에 포함되었습니다.',
    );
  }
  if (status !== 'ON_SALE' && status !== 'SOLD_OUT') {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(상품 상태)을 처리할 수 없습니다.');
  }
  if (!Array.isArray(summary.certifications)) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(상품 인증) 형식이 올바르지 않습니다.');
  }
  const certifications = summary.certifications.map((entry) =>
    asString(asRecord(entry, '상품 인증').code, '상품 인증 코드'),
  );
  const soldOut = asBoolean(summary.soldOut, '품절 여부');
  if (soldOut !== (status === 'SOLD_OUT')) {
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답(상품 상태와 품절 여부)이 일치하지 않습니다.',
    );
  }
  const imageUrl = asNullableString(summary.imageUrl, '상품 이미지');
  return {
    kind: 'summary',
    id: asSafeId(summary.id, '상품'),
    name: asString(summary.name, '상품명'),
    brand: asNullableString(summary.brand, '브랜드') ?? '',
    categoryId: summary.categoryId === null ? null : asSafeId(summary.categoryId, '카테고리'),
    price: summary.price === null ? null : asNumber(summary.price, '판매가'),
    listPrice: summary.listPrice === null ? null : asNumber(summary.listPrice, '정가'),
    priceVisible: asBoolean(summary.priceVisible, '가격 표시 여부'),
    stockStatus: soldOut ? 'soldOut' : 'inStock',
    thumbnailUrl: imageUrl === null ? null : asImageUrl(imageUrl, '상품 이미지'),
    rating: summary.rating === null ? null : asNumber(summary.rating, '평점'),
    reviewCount: asNumber(summary.reviewCount, '리뷰 수'),
    certifications,
    isFeatured: asBoolean(summary.featured, '추천 상품 여부'),
    todayDeal: asBoolean(summary.todayDeal, '오늘의 상품 여부'),
    optionRequired: asBoolean(summary.optionRequired, '옵션 필수 여부'),
    defaultSkuId:
      summary.defaultSkuId === undefined || summary.defaultSkuId === null
        ? null
        : asSafeId(summary.defaultSkuId, '기본 옵션'),
  };
}

function mapHomeContent(input: unknown): HomeContent {
  const home = asRecord(input, '홈 콘텐츠');
  const readArray = (field: string): unknown[] => {
    const value = home[field];
    if (value === undefined) return [];
    if (!Array.isArray(value))
      throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
    return value;
  };
  const safeDestination = (value: unknown, field: string) => {
    const rawPath = asString(value, field);
    const path = sanitizeRedirectPath(rawPath, '');
    return path === '' ? '' : path;
  };
  const homeContentId = (value: unknown, field: string): string => {
    if (typeof value === 'string' && value.trim().length > 0) return value;
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
      return String(value);
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) ID 형식이 올바르지 않습니다.`);
  };
  const heroSlides = readArray('heroSlides').map((entry) => {
    const slide = asRecord(entry, '히어로 배너');
    const title = slide.title;
    const tagline = slide.tagline === undefined ? [] : slide.tagline;
    if (!Array.isArray(title) || !title.every((line) => typeof line === 'string'))
      throw new ApiError(
        'INVALID_RESPONSE',
        '실제 API 응답(히어로 제목) 형식이 올바르지 않습니다.',
      );
    if (!Array.isArray(tagline) || !tagline.every((line) => typeof line === 'string'))
      throw new ApiError(
        'INVALID_RESPONSE',
        '실제 API 응답(히어로 태그라인) 형식이 올바르지 않습니다.',
      );
    const secondary = slide.secondaryCta;
    const secondaryCta =
      secondary === null
        ? null
        : secondary === undefined
          ? undefined
          : (() => {
              const link = asRecord(secondary, '보조 링크');
              const destination = safeDestination(link.destination, '보조 링크 경로');
              return destination
                ? { label: asString(link.label, '보조 링크 이름'), destination }
                : undefined;
            })();
    const destination = safeDestination(slide.destination, '히어로 링크 경로');
    return {
      id: homeContentId(slide.id, '히어로 배너'),
      eyebrow: asString(slide.eyebrow, '히어로 문구'),
      title: title as string[],
      description:
        slide.description === undefined ? '' : asString(slide.description, '히어로 설명'),
      tagline: tagline as string[],
      imageUrl: asImageUrl(slide.imageUrl, '히어로 이미지'),
      destination,
      ctaLabel: asString(slide.ctaLabel, '히어로 버튼'),
      ...(secondaryCta ? { secondaryCta } : {}),
    };
  });
  const promoBanners = readArray('promoBanners')
    .slice(0, 3)
    .map((entry) => {
      const banner = asRecord(entry, '프로모션 배너');
      const title = banner.title ?? [];
      if (!Array.isArray(title) || !title.every((line) => typeof line === 'string'))
        throw new ApiError(
          'INVALID_RESPONSE',
          '실제 API 응답(프로모션 제목) 형식이 올바르지 않습니다.',
        );
      return {
        id: homeContentId(banner.id, '프로모션 배너'),
        title: title as string[],
        description:
          banner.description === undefined ? '' : asString(banner.description, '프로모션 설명'),
        imageUrl:
          banner.imageUrl === undefined || banner.imageUrl === ''
            ? ''
            : asImageUrl(banner.imageUrl, '프로모션 이미지'),
      };
    })
    .filter(
      (banner) =>
        banner.imageUrl.trim() ||
        banner.title.some((line) => line.trim()) ||
        banner.description.trim(),
    );
  const serviceBenefits = readArray('serviceBenefits').map((entry) => {
    const benefit = asRecord(entry, '서비스 안내');
    return {
      id: homeContentId(benefit.id, '서비스 안내'),
      title: asString(benefit.title, '서비스 안내 제목'),
      description:
        benefit.description === undefined ? '' : asString(benefit.description, '서비스 안내 설명'),
      isVisible:
        benefit.visible === undefined ? true : asBoolean(benefit.visible, '서비스 안내 표시 여부'),
    };
  });
  return {
    heroSlides,
    promoBanners,
    serviceBenefits,
    featuredProducts: readArray('featuredProducts').map(mapProductSummary),
    newProducts: readArray('newProducts').map(mapProductSummary),
  };
}

function adminHomeUrl(input: unknown, field: string): string {
  const value = asString(input, field);
  if (
    value.includes('\\') ||
    Array.from(value).some((character) => (character.codePointAt(0) ?? 0) < 32)
  ) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try {
    const parsedUrl = new URL(value);
    if (
      /^https:\/\//i.test(value) &&
      parsedUrl.protocol === 'https:' &&
      !parsedUrl.username &&
      !parsedUrl.password
    ) {
      return value;
    }
  } catch {
    // The contract accepts only local paths and absolute HTTPS URLs.
  }
  throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
}

function adminHomeArray(input: JsonRecord, field: string, maximum: number): unknown[] {
  const value = input[field];
  if (!Array.isArray(value) || value.length > maximum) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  return value;
}

function adminHomeContentId(input: unknown, field: string): string {
  if (typeof input !== 'string' || !/^[A-Za-z0-9_-]{1,50}$/.test(input)) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) ID 형식이 올바르지 않습니다.`);
  }
  return input;
}

function mapAdminHomeLayout(input: unknown): AdminHomeContentInput {
  const layout = asRecord(input, '관리자 홈 편성');
  const heroSlides = adminHomeArray(layout, 'heroSlides', 5).map((entry) => {
    const slide = asRecord(entry, '히어로 슬라이드');
    const title = slide.title;
    if (!Array.isArray(title) || !title.every((line) => typeof line === 'string')) {
      throw new ApiError(
        'INVALID_RESPONSE',
        '실제 API 응답(히어로 제목) 형식이 올바르지 않습니다.',
      );
    }
    const tagline = slide.tagline;
    if (
      tagline !== undefined &&
      (!Array.isArray(tagline) || !tagline.every((line) => typeof line === 'string'))
    ) {
      throw new ApiError(
        'INVALID_RESPONSE',
        '실제 API 응답(히어로 태그라인) 형식이 올바르지 않습니다.',
      );
    }
    const secondary = slide.secondaryCta;
    let secondaryCta: AdminHomeContentInput['heroSlides'][number]['secondaryCta'];
    if (secondary === null) secondaryCta = null;
    else if (secondary !== undefined) {
      const link = asRecord(secondary, '보조 링크');
      secondaryCta = {
        label: asString(link.label, '보조 링크 이름'),
        destination: adminHomeUrl(link.destination, '보조 링크 경로'),
      };
    }
    return {
      id: adminHomeContentId(slide.id, '히어로 슬라이드'),
      eyebrow: asString(slide.eyebrow, '히어로 문구'),
      title: title as string[],
      ...(slide.description === undefined
        ? {}
        : { description: asString(slide.description, '히어로 설명') }),
      ...(tagline === undefined ? {} : { tagline: tagline as string[] }),
      imageUrl: asImageUrl(slide.imageUrl, '히어로 이미지'),
      destination: adminHomeUrl(slide.destination, '히어로 경로'),
      ctaLabel: asString(slide.ctaLabel, '히어로 버튼'),
      ...(secondary === undefined ? {} : { secondaryCta }),
    };
  });
  const promoBanners = adminHomeArray(layout, 'promoBanners', 3).map((entry) => {
    const banner = asRecord(entry, '프로모션 배너');
    const title = banner.title ?? [];
    if (!Array.isArray(title) || !title.every((line) => typeof line === 'string')) {
      throw new ApiError(
        'INVALID_RESPONSE',
        '실제 API 응답(프로모션 배너) 형식이 올바르지 않습니다.',
      );
    }
    return {
      id: adminHomeContentId(banner.id, '프로모션 배너'),
      title: title as string[],
      ...(banner.description === undefined
        ? {}
        : { description: asString(banner.description, '프로모션 설명') }),
      imageUrl:
        banner.imageUrl === undefined || banner.imageUrl === ''
          ? ''
          : asImageUrl(banner.imageUrl, '프로모션 이미지'),
    };
  });
  const serviceBenefits = adminHomeArray(layout, 'serviceBenefits', 8).map((entry) => {
    const benefit = asRecord(entry, '서비스 혜택');
    if (benefit.visible !== undefined && typeof benefit.visible !== 'boolean') {
      throw new ApiError(
        'INVALID_RESPONSE',
        '실제 API 응답(혜택 표시 여부) 형식이 올바르지 않습니다.',
      );
    }
    return {
      id: adminHomeContentId(benefit.id, '서비스 혜택'),
      title: asString(benefit.title, '서비스 혜택 제목'),
      ...(benefit.description === undefined
        ? {}
        : { description: asString(benefit.description, '서비스 혜택 설명') }),
      ...(benefit.visible === undefined ? {} : { isVisible: benefit.visible }),
    };
  });
  const featuredIds = adminHomeArray(layout, 'featuredProductIds', 100).map((id) => {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0) {
      throw new ApiError(
        'INVALID_RESPONSE',
        '실제 API 응답(추천 상품 ID) 형식이 올바르지 않습니다.',
      );
    }
    return String(id);
  });
  return {
    heroSlides,
    promoBanners,
    serviceBenefits,
    featuredProductIds: featuredIds,
  };
}

function serializeAdminHomeLayout(input: AdminHomeContentInput): JsonRecord {
  return {
    heroSlides: input.heroSlides.map((slide) => ({
      id: slide.id,
      eyebrow: slide.eyebrow,
      title: slide.title,
      ...(slide.description === undefined ? {} : { description: slide.description }),
      ...(slide.tagline === undefined ? {} : { tagline: slide.tagline }),
      imageUrl: slide.imageUrl,
      destination: slide.destination,
      ctaLabel: slide.ctaLabel,
      ...(slide.secondaryCta === undefined ? {} : { secondaryCta: slide.secondaryCta }),
    })),
    promoBanners: input.promoBanners.map((banner) => ({
      id: banner.id,
      title: banner.title,
      ...(banner.description === undefined ? {} : { description: banner.description }),
      imageUrl: banner.imageUrl,
    })),
    serviceBenefits: input.serviceBenefits.map((benefit) => ({
      id: benefit.id,
      title: benefit.title,
      ...(benefit.description === undefined ? {} : { description: benefit.description }),
      ...(benefit.isVisible === undefined ? {} : { visible: benefit.isVisible }),
    })),
    featuredProductIds: input.featuredProductIds.map((id) => {
      if (!/^(0|[1-9]\d*)$/.test(id)) {
        throw new ApiError('INVALID_RESPONSE', '추천 상품 ID는 안전한 숫자 문자열이어야 합니다.');
      }
      const numericId = Number(id);
      if (!Number.isSafeInteger(numericId)) {
        throw new ApiError('INVALID_RESPONSE', '추천 상품 ID는 안전한 숫자 문자열이어야 합니다.');
      }
      return numericId;
    }),
  };
}

function mapPopup(input: unknown): ShopPopup {
  const popup = asRecord(input, '팝업');
  const imageUrl = asNullableString(popup.imageUrl, '팝업 이미지');
  return {
    id: asSafeId(popup.id, '팝업'),
    title: asString(popup.title ?? '', '팝업 제목'),
    imageUrl: imageUrl === null ? null : asImageUrl(imageUrl, '팝업 이미지'),
    body: asString(popup.body ?? '', '팝업 본문'),
  };
}

function mapAdminPopup(input: unknown): AdminPopup {
  const popup = asRecord(input, '관리자 팝업');
  const imageUrl = asNullableString(popup.imageUrl, '팝업 이미지');
  return {
    id: asSafeId(popup.id, '팝업'),
    title: asString(popup.title ?? '', '팝업 제목'),
    imageUrl: imageUrl === null ? null : asImageUrl(imageUrl, '팝업 이미지'),
    body: asString(popup.body ?? '', '팝업 본문'),
    isVisible: asBoolean(popup.visible, '팝업 공개 여부'),
    sortOrder: asInt32(popup.sortOrder, '팝업 정렬 순서'),
  };
}

function mapCompanyInfo(input: unknown): CompanyInfo {
  const company = asRecord(input, '회사 정보');
  const quoteEmail =
    company.quoteEmail === undefined
      ? undefined
      : asNullableString(company.quoteEmail, '견적 문의 이메일');
  const customerCenterTel =
    company.customerCenterTel === undefined
      ? undefined
      : asNullableString(company.customerCenterTel, '고객센터 전화 링크');
  return {
    companyName: asString(company.companyName, '상호'),
    representative: asString(company.representative, '대표자'),
    businessRegistrationNumber: asString(company.businessRegistrationNumber, '사업자 등록번호'),
    mailOrderSalesNumber: asString(company.mailOrderSalesNumber, '통신판매업 신고번호'),
    address: asString(company.address, '주소'),
    email: asString(company.email, '이메일'),
    privacyOfficer: asString(company.privacyOfficer, '개인정보보호책임자'),
    customerCenterPhone: asString(company.customerCenterPhone, '고객센터 전화번호'),
    customerCenterHours: asString(company.customerCenterHours, '고객센터 운영 시간'),
    ...(quoteEmail === undefined ? {} : { quoteEmail }),
    ...(customerCenterTel === undefined ? {} : { customerCenterTel }),
  };
}

function mapAdminLegalDocument(input: unknown): AdminLegalDocument {
  const document = asRecord(input, '관리자 문서');
  const id = asString(document.type, '문서 종류');
  if (!['terms', 'privacy', 'guide', 'shipping'].includes(id))
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(문서 종류) 형식이 올바르지 않습니다.');
  const effectiveAt = asString(document.effectiveAt, '문서 시행일');
  if (Number.isNaN(Date.parse(effectiveAt)))
    throw new ApiError('INVALID_RESPONSE', '문서 시행일 형식이 올바르지 않습니다.');
  return {
    id: id as LegalDocumentId,
    title: asString(document.title, '문서명'),
    version: asString(document.version, '문서 버전'),
    effectiveAt,
    body: asString(document.body, '문서 본문'),
    isPublished: asBoolean(document.published, '문서 공개 여부'),
    locked: asBoolean(document.locked, '문서 잠금 여부'),
  };
}

function mapFacetRows(input: unknown, field: string, numericValue = false): FacetCount[] {
  if (!Array.isArray(input))
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  return input.map((entry) => {
    const row = asRecord(entry, field);
    return {
      value: numericValue ? asSafeId(row.value, `${field} 값`) : asString(row.value, `${field} 값`),
      label: asString(row.label, `${field} 표시 이름`),
      count: asNumber(row.count, `${field} 개수`),
    };
  });
}

function mapProductFacets(input: unknown): ProductFacets {
  const facets = asRecord(input, '상품 필터 개수');
  return {
    totalCount: asNumber(facets.totalCount, '전체 상품 수'),
    keywordTotalCount: asNumber(facets.keywordTotalCount, '검색 상품 수'),
    categories: mapFacetRows(facets.categories, '카테고리 필터', true),
    brands: mapFacetRows(facets.brands, '브랜드 필터'),
    certifications: mapFacetRows(facets.certifications, '인증 필터'),
  };
}

function mapPagedProducts(input: unknown): PagedResult<ProductListItem> {
  const page = asRecord(input, '상품 페이지');
  if (!Array.isArray(page.content))
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(상품 목록) 형식이 올바르지 않습니다.');
  return {
    items: page.content.map(mapProductSummary),
    page: asNumber(page.page, '페이지 번호') + 1,
    pageSize: asNumber(page.size, '페이지 크기'),
    totalCount: asNumber(page.totalElements, '전체 상품 수'),
  };
}

const ADMIN_PRODUCT_STATUSES = ['ON_SALE', 'SOLD_OUT', 'HIDDEN', 'DELETED'] as const;

function mapAdminProductStatus(value: unknown): AdminProductStatus {
  if (typeof value !== 'string' || !ADMIN_PRODUCT_STATUSES.includes(value as AdminProductStatus)) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(상품 상태)이 올바르지 않습니다.');
  }
  return value as AdminProductStatus;
}

function mapAdminProductSummary(input: unknown): AdminProductSummaryResponse {
  const product = asRecord(input, '관리자 상품');
  const createdAt = asString(product.createdAt, '상품 등록 시각');
  if (!Number.isFinite(Date.parse(createdAt))) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(상품 등록 시각)이 올바르지 않습니다.');
  }
  return {
    id: asSafeId(product.id, '상품'),
    categoryId: product.categoryId === null ? null : asSafeId(product.categoryId, '상품 카테고리'),
    name: asString(product.name, '상품명'),
    brand: asNullableString(product.brand, '브랜드명'),
    imageUrl: asNullableString(product.imageUrl, '대표 이미지'),
    basePrice: asNonNegativeSafeInteger(product.basePrice, '대표 판매가'),
    listPrice:
      product.listPrice === null ? null : asNonNegativeSafeInteger(product.listPrice, '정가'),
    priceVisible: asBoolean(product.priceVisible, '금액 공개 상태'),
    status: mapAdminProductStatus(product.status),
    createdAt,
    productCode: asNullableString(product.productCode, '상품 코드'),
    supplierId: product.supplierId === null ? null : asSafeId(product.supplierId, '발주처'),
  };
}

function mapAdminProductSku(input: unknown): AdminProductSkuResponse {
  const sku = asRecord(input, '관리자 SKU');
  const stock = asInt32(sku.stock, 'SKU 재고');
  if (stock < 0) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(SKU 재고)이 올바르지 않습니다.');
  }
  const price = asNonNegativeSafeInteger(sku.price, 'SKU 판매가');
  if (price > 1_000_000_000_000) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(SKU 판매가)이 올바르지 않습니다.');
  }
  return {
    id: asSafeId(sku.id, 'SKU'),
    optionName: asString(sku.optionName, '옵션명'),
    price,
    stock,
    active: asBoolean(sku.active, 'SKU 판매 상태'),
  };
}

function mapAdminProductDetail(
  input: unknown,
  requestedProductId: string,
): AdminProductDetailResponse {
  const product = asRecord(input, '관리자 상품 상세');
  if (!Array.isArray(product.skus)) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(SKU 목록) 형식이 올바르지 않습니다.');
  }
  const summary = mapAdminProductSummary(product);
  if (summary.id !== requestedProductId) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답 상품 ID가 요청과 일치하지 않습니다.');
  }
  const updatedAt = asString(product.updatedAt, '상품 수정 시각');
  if (!Number.isFinite(Date.parse(updatedAt))) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(상품 수정 시각)이 올바르지 않습니다.');
  }
  return {
    ...summary,
    description: asString(product.description, '상품 설명'),
    images: Array.isArray(product.images)
      ? product.images.map((image, index) =>
          mapProductDetailImage(image, requestedProductId, index),
        )
      : [],
    skus: product.skus.map(mapAdminProductSku),
    updatedAt,
    modelName: asNullableString(product.modelName, '모델명'),
    summary: asNullableString(product.summary, '한 줄 요약'),
    countryOfOrigin: asNullableString(product.countryOfOrigin, '원산지'),
    shippingEstimate: asNullableString(product.shippingEstimate, '배송 예정 안내'),
  };
}

function adminProductWriteBody(
  input: AdminProductCreateInput | AdminProductUpdateInput,
  files: readonly File[] = [],
): { json: object } | { body: FormData } {
  const request = { ...input };
  delete request.imageUrl;
  if (!files.length) return { json: request };
  const body = new FormData();
  body.append('request', new Blob([JSON.stringify(request)], { type: 'application/json' }));
  for (const file of files) body.append('images', file);
  return { body };
}

function buildAdminProductQuery(params: AdminProductListParams = {}): URLSearchParams {
  const query = new URLSearchParams();
  if (params.status) {
    if (!ADMIN_PRODUCT_STATUSES.includes(params.status)) {
      throw new ApiError('VALIDATION', '상품 상태 필터가 올바르지 않습니다.');
    }
    query.set('status', params.status);
  }
  if (params.categoryId) query.set('categoryId', encodeAdminId(params.categoryId, '카테고리'));
  if (params.keyword) query.set('keyword', params.keyword);
  const page = params.page ?? 0;
  const pageSize = params.pageSize ?? 20;
  if (!Number.isInteger(page) || page < 0 || page > 2_147_483_647) {
    throw new ApiError('VALIDATION', '상품 페이지 번호는 0 이상의 정수여야 합니다.');
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 2_147_483_647) {
    throw new ApiError('VALIDATION', '상품 페이지 크기는 1 이상의 정수여야 합니다.');
  }
  query.set('page', String(page));
  query.set('size', String(pageSize));
  (params.sort ?? ['id,DESC']).forEach((sort) => query.append('sort', sort));
  return query;
}

function validateSkuNameAndPrice(optionName: string, price: number): void {
  if (
    optionName.length > 100 ||
    !Number.isSafeInteger(price) ||
    price < 0 ||
    price > 1_000_000_000_000
  ) {
    throw new ApiError(
      'VALIDATION',
      'SKU 옵션명은 100자 이내, 최종 판매가는 0~1조 원 사이의 정수여야 합니다.',
    );
  }
}

function validateSkuCreateInput(input: AdminProductSkuCreateInput): void {
  validateSkuNameAndPrice(input.optionName, input.price);
  if (!Number.isInteger(input.stock) || input.stock < 0 || input.stock > 1_000_000_000) {
    throw new ApiError('VALIDATION', 'SKU 초기 재고는 0~10억 사이의 정수여야 합니다.');
  }
}

const ADMIN_PRODUCT_CERTIFICATIONS = ['KCS', 'SELF_CONFIRMATION', 'TYPE_APPROVAL'] as const;
const ADMIN_PRODUCT_DESCRIPTION_FORMATS = ['PLAIN', 'RICH_V1'] as const;
const ADMIN_PRODUCT_IMAGE_URL_PATTERN = /^(https?:\/\/|\/)\S+$/;
const ADMIN_PRODUCT_CODE_PATTERN = /^[0-9A-Za-z][0-9A-Za-z_-]{0,49}$/;

function productValidationError(field: string, message: string): ApiError {
  return new ApiError('VALIDATION', message, {
    fieldErrors: [{ field, reason: message }],
  });
}

function validateAdminProductWriteInput(
  input: AdminProductCreateInput | AdminProductUpdateInput,
  isCreate: boolean,
): void {
  if (isCreate && (!input.name?.trim() || input.basePrice === undefined)) {
    throw productValidationError('name', '상품명과 대표 판매가를 입력해 주세요.');
  }
  if (input.name !== undefined) {
    if (!input.name.trim()) throw productValidationError('name', '상품명을 입력해 주세요.');
    if (input.name.length > 200)
      throw productValidationError('name', '상품명은 200자 이하여야 합니다.');
  }
  if (
    input.basePrice !== undefined &&
    (!Number.isSafeInteger(input.basePrice) ||
      input.basePrice < 0 ||
      input.basePrice > 1_000_000_000_000)
  ) {
    throw productValidationError('basePrice', '대표 판매가는 0~1조 원 사이의 정수여야 합니다.');
  }
  if (
    input.listPrice !== undefined &&
    (!Number.isSafeInteger(input.listPrice) ||
      input.listPrice < 0 ||
      input.listPrice > 1_000_000_000_000)
  ) {
    throw productValidationError('listPrice', '정가는 0~1조 원 사이의 정수여야 합니다.');
  }
  if (
    input.categoryId !== undefined &&
    (!Number.isSafeInteger(input.categoryId) || input.categoryId < 0)
  ) {
    throw productValidationError('categoryId', '카테고리 ID는 0 이상의 안전한 정수여야 합니다.');
  }
  if (
    input.supplierId !== undefined &&
    (!Number.isSafeInteger(input.supplierId) || input.supplierId < 0)
  ) {
    throw productValidationError('supplierId', '발주처 ID는 0 이상의 안전한 정수여야 합니다.');
  }
  if (input.description !== undefined && input.description.length > 20_000)
    throw productValidationError('description', '상품 설명은 20,000자 이하여야 합니다.');
  if (input.brand !== undefined && input.brand.length > 100)
    throw productValidationError('brand', '브랜드명은 100자 이하여야 합니다.');
  if (input.modelName !== undefined && input.modelName.length > 100)
    throw productValidationError('modelName', '모델명은 100자 이하여야 합니다.');
  if (input.summary !== undefined && input.summary.length > 300)
    throw productValidationError('summary', '한 줄 요약은 300자 이하여야 합니다.');
  if (input.countryOfOrigin !== undefined && input.countryOfOrigin.length > 50)
    throw productValidationError('countryOfOrigin', '원산지는 50자 이하여야 합니다.');
  if (input.shippingEstimate !== undefined && input.shippingEstimate.length > 100)
    throw productValidationError('shippingEstimate', '배송 예정 안내는 100자 이하여야 합니다.');
  if (
    input.productCode !== undefined &&
    input.productCode !== '' &&
    !ADMIN_PRODUCT_CODE_PATTERN.test(input.productCode)
  )
    throw productValidationError(
      'productCode',
      '상품 코드는 영문·숫자로 시작하고 50자 이내여야 합니다.',
    );
  if (
    input.imageUrl !== undefined &&
    input.imageUrl !== '' &&
    !ADMIN_PRODUCT_IMAGE_URL_PATTERN.test(input.imageUrl)
  )
    throw productValidationError('imageUrl', '이미지는 업로드 API가 반환한 URL이어야 합니다.');
  if (
    input.descriptionFormat !== undefined &&
    !(ADMIN_PRODUCT_DESCRIPTION_FORMATS as readonly string[]).includes(input.descriptionFormat)
  ) {
    throw productValidationError('descriptionFormat', '상품 설명 서식이 올바르지 않습니다.');
  }
  if (
    input.certifications !== undefined &&
    (input.certifications.length > 10 ||
      input.certifications.some(
        (certification) =>
          !(ADMIN_PRODUCT_CERTIFICATIONS as readonly string[]).includes(certification),
      ))
  ) {
    throw productValidationError(
      'certifications',
      '인증은 Swagger에 정의된 항목을 최대 10개까지 선택해 주세요.',
    );
  }
  if (
    input.recommendScore !== undefined &&
    (!Number.isInteger(input.recommendScore) ||
      input.recommendScore < 0 ||
      input.recommendScore > 1_000_000)
  ) {
    throw productValidationError(
      'recommendScore',
      '추천 점수는 0~1,000,000 사이의 정수여야 합니다.',
    );
  }
  if (
    input.status !== undefined &&
    !(ADMIN_PRODUCT_STATUSES as readonly string[]).includes(input.status)
  ) {
    throw productValidationError('status', '상품 상태가 올바르지 않습니다.');
  }
  if (input.status === 'DELETED') {
    throw productValidationError('status', '삭제된 상태는 상품 등록·수정에서 지정할 수 없습니다.');
  }
  if (
    input.images !== undefined &&
    (input.images.length > 10 ||
      input.images.some(
        (image) =>
          !ADMIN_PRODUCT_IMAGE_URL_PATTERN.test(image.url) || (image.alt?.length ?? 0) > 500,
      ))
  ) {
    throw productValidationError('images', '이미지 URL과 대체 문구를 확인해 주세요.');
  }
  if (
    input.specifications !== undefined &&
    (input.specifications.length > 20 ||
      input.specifications.some(
        (specification) => specification.label.length > 50 || specification.value.length > 200,
      ))
  ) {
    throw productValidationError(
      'specifications',
      '사양은 20줄, 항목명 50자, 값 200자 이내여야 합니다.',
    );
  }
  if (isCreate && 'skus' in input && input.skus !== undefined) {
    if (input.skus.length > 100)
      throw productValidationError('skus', 'SKU는 최대 100개까지 등록할 수 있습니다.');
    input.skus.forEach(validateSkuCreateInput);
  }
}

function validateStockAdjustmentInput(input: AdminProductStockAdjustmentInput): void {
  if (!Number.isInteger(input.delta) || input.delta < -1_000_000 || input.delta > 1_000_000) {
    throw new ApiError('VALIDATION', '재고 조정량은 -1,000,000~1,000,000 사이의 정수여야 합니다.');
  }
  if (input.reason !== undefined && input.reason.length > 200) {
    throw new ApiError('VALIDATION', '재고 조정 사유는 200자 이내여야 합니다.');
  }
}

function mapAdminPage<TItem>(
  input: unknown,
  field: string,
  mapItem: (item: unknown) => TItem,
): PagedResult<TItem> {
  const pageResponse = asRecord(input, field);
  if (!Array.isArray(pageResponse.content)) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  const zeroBasedPage = asNonNegativeSafeInteger(pageResponse.page, `${field} 페이지 번호`);
  const pageSize = asNonNegativeSafeInteger(pageResponse.size, `${field} 페이지 크기`);
  const totalCount = asNonNegativeSafeInteger(pageResponse.totalElements, `${field} 전체 개수`);
  if (
    pageSize === 0 ||
    pageResponse.content.length > pageSize ||
    totalCount < pageResponse.content.length
  ) {
    throw new ApiError(
      'INVALID_RESPONSE',
      `실제 API 응답(${field}) 페이지 정보가 올바르지 않습니다.`,
    );
  }
  return {
    items: pageResponse.content.map(mapItem),
    page: zeroBasedPage + 1,
    pageSize,
    totalCount,
  };
}

function mapAdminClaim(input: unknown): AdminClaim {
  const row = asRecord(input, '관리자 신청');
  const type = asString(row.type, '신청 종류');
  const status = asString(row.status, '신청 상태');
  const requestedAt = asString(row.requestedAt, '신청 시각');
  const statusMap = {
    REQUESTED: 'requested',
    PROCESSING: 'processing',
    COMPLETED: 'completed',
    REJECTED: 'rejected',
    WITHDRAWN: 'withdrawn',
  } as const;
  if (
    !(type === 'CANCEL' || type === 'RETURN' || type === 'EXCHANGE') ||
    !Object.hasOwn(statusMap, status) ||
    Number.isNaN(Date.parse(requestedAt)) ||
    !Array.isArray(row.items) ||
    !(
      Array.isArray(row.statusHistory) ||
      row.statusHistory === null ||
      row.statusHistory === undefined
    )
  )
    throw new ApiError('INVALID_RESPONSE', '관리자 신청 응답 형식이 올바르지 않습니다.');
  const claimItems = row.items.map((entry) => {
    const item = asRecord(entry, '신청 품목');
    return {
      productId: String(asPositiveSafeInteger(item.productId, '상품 ID')),
      quantity: asPositiveSafeInteger(item.quantity, '신청 수량'),
      skuId: item.skuId == null ? null : String(asPositiveSafeInteger(item.skuId, 'SKU ID')),
      orderItemId:
        item.orderItemId === undefined
          ? undefined
          : String(asPositiveSafeInteger(item.orderItemId, '주문 품목 ID')),
      productName:
        item.productName === undefined ? undefined : asString(item.productName, '상품명'),
      optionName: item.optionName === undefined ? undefined : asString(item.optionName, '옵션명'),
      unitPrice:
        item.orderPrice === undefined
          ? undefined
          : asNonNegativeSafeInteger(item.orderPrice, '주문 단가'),
    };
  });
  const history = (row.statusHistory ?? []).map((entry) => {
    const item = asRecord(entry, '신청 상태 이력');
    const itemStatus = asString(item.status, '신청 상태');
    const occurredAt = asString(item.occurredAt, '상태 변경 시각');
    if (!Object.hasOwn(statusMap, itemStatus) || Number.isNaN(Date.parse(occurredAt)))
      throw new ApiError('INVALID_RESPONSE', '신청 상태 이력 형식이 올바르지 않습니다.');
    return {
      status: statusMap[itemStatus as keyof typeof statusMap],
      occurredAt,
      note: item.note === undefined ? '' : asString(item.note, '상태 변경 메모'),
    };
  });
  const address =
    row.returnAddress == null
      ? undefined
      : (() => {
          const value = asRecord(row.returnAddress, '회수 주소');
          return {
            recipientName: value.recipient === undefined ? '' : asString(value.recipient, '수령인'),
            phone:
              value.recipientPhone === undefined ? '' : asString(value.recipientPhone, '연락처'),
            postalCode: value.zipCode === undefined ? '' : asString(value.zipCode, '우편번호'),
            address1: value.address === undefined ? '' : asString(value.address, '주소'),
            address2: value.addressDetail == null ? '' : asString(value.addressDetail, '상세 주소'),
          };
        })();
  const attachments =
    row.attachments === undefined
      ? []
      : Array.isArray(row.attachments)
        ? row.attachments.map((entry) => {
            const item = asRecord(entry, '첨부 파일');
            return {
              fileName: asString(item.fileName, '첨부 파일명'),
              mimeType: asString(item.mimeType, '첨부 파일 형식'),
              sizeBytes: asNonNegativeSafeInteger(item.sizeBytes, '첨부 파일 크기'),
            };
          })
        : (() => {
            throw new ApiError('INVALID_RESPONSE', '첨부 파일 목록 형식이 올바르지 않습니다.');
          })();
  return {
    id: asSafeId(row.id, '신청'),
    orderId: asString(row.orderNo, '주문번호'),
    type: type === 'CANCEL' ? 'cancel' : type === 'RETURN' ? 'return' : 'exchange',
    status: statusMap[status as keyof typeof statusMap],
    reason: asString(row.reason, '신청 사유'),
    description: row.description === undefined ? '' : asString(row.description, '신청 설명'),
    items: claimItems,
    ...(row.returnMethod === 'PICKUP' || row.returnMethod === 'DIRECT'
      ? {
          returnMethod: row.returnMethod === 'PICKUP' ? ('pickup' as const) : ('direct' as const),
        }
      : {}),
    ...(address === undefined ? {} : { returnAddress: address }),
    attachments,
    requestedAt,
    adminMemo: row.adminMemo === undefined ? '' : asString(row.adminMemo, '관리자 메모'),
    ...(row.returnCourier === undefined
      ? {}
      : { returnCourier: asNullableString(row.returnCourier, '회수 택배사') }),
    ...(row.returnTrackingNumber === undefined
      ? {}
      : {
          returnTrackingNumber: asNullableString(row.returnTrackingNumber, '회수 운송장'),
        }),
    ...(row.exchangeCourier === undefined
      ? {}
      : {
          exchangeCourier: asNullableString(row.exchangeCourier, '교환 택배사'),
        }),
    ...(row.exchangeTrackingNumber === undefined
      ? {}
      : {
          exchangeTrackingNumber: asNullableString(row.exchangeTrackingNumber, '교환 운송장'),
        }),
    statusHistory: history,
  };
}

function mapAdminCoupon(input: unknown): AdminCoupon {
  const row = asRecord(input, '관리자 쿠폰');
  const benefit = asString(row.benefitType, '쿠폰 할인 방식');
  const issue = asString(row.issueMethod, '쿠폰 발급 방식');
  const validity = asString(row.validityMode, '쿠폰 유효기간 방식');
  const status = asString(row.status, '쿠폰 상태');
  if (
    !['RATE', 'AMOUNT'].includes(benefit) ||
    !['AUTOMATIC', 'DOWNLOAD', 'CODE'].includes(issue) ||
    !['PERIOD', 'ISSUE_DAYS'].includes(validity) ||
    !['ACTIVE', 'SCHEDULED', 'PAUSED', 'ENDED'].includes(status)
  )
    throw new ApiError('INVALID_RESPONSE', '관리자 쿠폰 응답 형식이 올바르지 않습니다.');
  const maxDiscount =
    row.maxDiscountAmount === null
      ? null
      : asNonNegativeSafeInteger(row.maxDiscountAmount, '최대 할인 금액');
  const limit =
    row.issueLimit === null
      ? null
      : row.issueLimit === undefined
        ? null
        : asNonNegativeSafeInteger(row.issueLimit, '발급 한도');
  const days =
    row.validityDays === null || row.validityDays === undefined
      ? null
      : asNonNegativeSafeInteger(row.validityDays, '유효 기간');
  const startsAt = asString(row.startsAt, '시작일');
  const endsAt = asString(row.endsAt, '종료일');
  if (Number.isNaN(Date.parse(startsAt)) || Number.isNaN(Date.parse(endsAt)))
    throw new ApiError('INVALID_RESPONSE', '쿠폰 기간 형식이 올바르지 않습니다.');
  return {
    id: asSafeId(row.id, '쿠폰'),
    name: asString(row.name, '쿠폰 이름'),
    code: asString(row.code, '쿠폰 코드'),
    benefitType: benefit === 'RATE' ? 'rate' : 'amount',
    benefitValue: asNonNegativeSafeInteger(row.benefitValue, '할인 값'),
    maxDiscountAmount: maxDiscount,
    minimumOrderAmount: asNonNegativeSafeInteger(row.minimumOrderAmount, '최소 주문 금액'),
    issueMethod: issue === 'AUTOMATIC' ? 'automatic' : issue === 'DOWNLOAD' ? 'download' : 'code',
    issueLimit: limit,
    validityMode: validity === 'PERIOD' ? 'period' : 'issueDays',
    validityDays: days,
    startsAt,
    endsAt,
    issuedCount: asNonNegativeSafeInteger(row.issuedCount, '발급 수'),
    usedCount: asNonNegativeSafeInteger(row.usedCount, '사용 수'),
    status: status.toLowerCase() as AdminCouponStatus,
    notice: row.notice == null ? null : asString(row.notice, '안내 문구'),
  };
}

function mapAdminPoint(input: unknown): AdminPoint {
  const row = asRecord(input, '관리자 적립금');
  const occurredAt = asString(row.occurredAt, '적립금 시각');
  const expiresAt = row.expiresAt === null ? null : asString(row.expiresAt, '적립금 만료 시각');
  if (
    Number.isNaN(Date.parse(occurredAt)) ||
    (expiresAt !== null && Number.isNaN(Date.parse(expiresAt)))
  )
    throw new ApiError('INVALID_RESPONSE', '적립금 시각 형식이 올바르지 않습니다.');
  const amount = asNumber(row.amount, '적립금 금액');
  if (!Number.isSafeInteger(amount))
    throw new ApiError('INVALID_RESPONSE', '적립금 금액 형식이 올바르지 않습니다.');
  return {
    id: asSafeId(row.id, '적립금'),
    memberId: String(asPositiveSafeInteger(row.memberId, '회원 ID')),
    amount,
    description: row.description === null ? null : asString(row.description, '적립금 설명'),
    occurredAt,
    expiresAt,
    reason: asString(row.reason, '조정 사유'),
    orderId: row.orderId == null ? null : String(asPositiveSafeInteger(row.orderId, '주문 ID')),
  };
}

const REVIEW_REPORT_REASONS = [
  'SPAM',
  'ABUSE',
  'OBSCENE',
  'PRIVACY',
  'IRRELEVANT',
  'OTHER',
] as const satisfies readonly ReviewReportReason[];

const REVIEW_REPORT_STATUSES = [
  'RECEIVED',
  'RESOLVED',
  'REJECTED',
] as const satisfies readonly ReviewReportStatus[];

function asReviewReportReason(input: unknown, field: string): ReviewReportReason {
  const value = asString(input, field);
  const reason = REVIEW_REPORT_REASONS.find((candidate) => candidate === value);
  if (reason === undefined)
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  return reason;
}

function asReviewReportStatus(input: unknown, field: string): ReviewReportStatus {
  const value = asString(input, field);
  const status = REVIEW_REPORT_STATUSES.find((candidate) => candidate === value);
  if (status === undefined)
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  return status;
}

function asDateTimeString(input: unknown, field: string): string {
  const value = asString(input, field);
  if (Number.isNaN(Date.parse(value)))
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  return value;
}

function asAbsoluteHttpUrl(input: unknown, field: string): string {
  const value = asString(input, field);
  try {
    const parsedUrl = new URL(value);
    if (
      (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') &&
      !parsedUrl.username &&
      !parsedUrl.password
    )
      return value;
  } catch {
    // 아래 공통 오류로 거절합니다.
  }
  throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) URL 형식이 올바르지 않습니다.`);
}

function mapReviewReportResponse(input: unknown): ReviewReportResponse {
  const row = asRecord(input, '리뷰 신고 응답');
  return {
    id: asSafeId(row.id, '리뷰 신고'),
    reviewId: asSafeId(row.reviewId, '리뷰'),
    reason: asReviewReportReason(row.reason, '신고 사유'),
    detail: asNullableString(row.detail, '신고 상세'),
    status: asReviewReportStatus(row.status, '신고 상태'),
    createdAt: asDateTimeString(row.createdAt, '신고 시각'),
  };
}

function mapAdminReviewReport(input: unknown): AdminReviewReportResponse {
  const row = asRecord(input, '관리자 리뷰 신고');
  return {
    id: asSafeId(row.id, '리뷰 신고'),
    reviewId: asSafeId(row.reviewId, '리뷰'),
    productId: asSafeId(row.productId, '상품'),
    productName: asNullableString(row.productName, '상품명'),
    reviewAuthorId: asSafeId(row.reviewAuthorId, '리뷰 작성자'),
    reviewContent: asString(row.reviewContent, '리뷰 내용'),
    reviewVisible: row.reviewVisible === null ? null : asBoolean(row.reviewVisible, '리뷰 공개'),
    reviewDeleted: asBoolean(row.reviewDeleted, '리뷰 삭제 여부'),
    reporterId: asSafeId(row.reporterId, '신고자'),
    reporterName: asNullableString(row.reporterName, '신고자 이름'),
    reason: asReviewReportReason(row.reason, '신고 사유'),
    detail: asNullableString(row.detail, '신고 상세'),
    status: asReviewReportStatus(row.status, '신고 상태'),
    adminMemo: asNullableString(row.adminMemo, '관리자 메모'),
    createdAt: asDateTimeString(row.createdAt, '신고 시각'),
    handledAt: row.handledAt === null ? null : asDateTimeString(row.handledAt, '처리 시각'),
    handledBy: row.handledBy === null ? null : asSafeId(row.handledBy, '처리 관리자'),
  };
}

function mapAdminPointIdempotencyResponse(input: unknown): AdminPointIdempotencyResponse {
  const row = asRecord(input, '적립금 멱등 처리 결과');
  return {
    idempotencyKey: asString(row.idempotencyKey, '멱등 키'),
    result: mapAdminPoint(row.result),
    processedAt: asDateTimeString(row.processedAt, '처리 시각'),
    expiresAt: asDateTimeString(row.expiresAt, '멱등 키 만료 시각'),
  };
}

function mapPresignedUrlResponse(input: unknown): PresignedUrlResponse {
  const row = asRecord(input, 'presigned URL');
  const headers = asRecord(row.headers, '업로드 헤더');
  // fromEntries는 __proto__ 같은 키를 프로토타입이 아닌 일반 속성으로 만듭니다.
  return {
    presignedUrl: asAbsoluteHttpUrl(row.presignedUrl, '업로드 URL'),
    fileKey: asString(row.fileKey, '파일 키'),
    headers: Object.fromEntries(
      Object.entries(headers).map(([name, value]) => [name, asString(value, '업로드 헤더 값')]),
    ),
    expiresAt: asDateTimeString(row.expiresAt, '업로드 URL 만료 시각'),
  };
}

function mapCustomerUploadResponse(input: unknown): CustomerUploadResponse {
  const row = asRecord(input, '회원 업로드');
  const fileKey = asString(row.fileKey, '파일 키');
  if (!fileKey.trim())
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(파일 키) 형식이 올바르지 않습니다.');
  return {
    fileKey,
    url: asImageUrl(row.url, '업로드 이미지 주소'),
  };
}

function mapAdminResponsePage<T>(
  input: unknown,
  field: string,
  mapItem: (item: unknown) => T,
): AdminApiPage<T> {
  const row = asRecord(input, field);
  if (!Array.isArray(row.content))
    throw new ApiError(
      'INVALID_RESPONSE',
      `실제 API 응답(${field}) 목록 형식이 올바르지 않습니다.`,
    );
  const page = asNonNegativeSafeInteger(row.page, `${field} 페이지`);
  const size = asPositiveSafeInteger(row.size, `${field} 페이지 크기`);
  const totalElements = asNonNegativeSafeInteger(row.totalElements, `${field} 전체 개수`);
  const totalPages = asNonNegativeSafeInteger(row.totalPages, `${field} 전체 페이지`);
  if (row.content.length > size || (totalElements === 0 ? totalPages !== 0 : totalPages < 1))
    throw new ApiError(
      'INVALID_RESPONSE',
      `실제 API 응답(${field}) 페이지 정보가 올바르지 않습니다.`,
    );
  return {
    content: row.content.map(mapItem),
    page,
    size,
    totalElements,
    totalPages,
  };
}

function buildAdminPageQuery(params: { page?: number; pageSize?: number } = {}): URLSearchParams {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 20;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw new ApiError('VALIDATION', '페이지 번호와 페이지 크기를 확인해 주세요.');
  }
  return new URLSearchParams({
    page: String(page - 1),
    size: String(pageSize),
  });
}

function mapInquiryStatus(input: unknown, field: string): InquiryStatus {
  const status = asString(input, field);
  if (status === 'RECEIVED') return 'waiting';
  if (status === 'ANSWERED') return 'answered';
  throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 상태를 처리할 수 없습니다.`);
}

function mapProductQuestionStatus(input: unknown, field: string): ProductQuestionStatus {
  const status = asString(input, field);
  if (status === 'WAITING') return 'waiting';
  if (status === 'ANSWERED') return 'answered';
  throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 상태를 처리할 수 없습니다.`);
}

function mapAdminStatusHistory(input: unknown, field: string) {
  if (!Array.isArray(input)) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  return input.map((entry) => {
    const history = asRecord(entry, field);
    return {
      status: asString(history.status, `${field} 상태`),
      occurredAt: asString(history.occurredAt, `${field} 변경 시각`),
      note: asString(history.note, `${field} 메모`),
    };
  });
}

function mapAdminInquirySummary(input: unknown): AdminInquirySummary {
  const inquiry = asRecord(input, '관리자 1:1 문의 요약');
  const inquiryType = asString(inquiry.inquiryType, '문의 유형');
  return {
    id: asSafeId(inquiry.id, '1:1 문의'),
    memberId: inquiry.memberId === null ? null : asSafeId(inquiry.memberId, '회원'),
    inquiryType,
    title: asString(inquiry.title, '문의 제목'),
    status: mapInquiryStatus(inquiry.status, '1:1 문의'),
    createdAt: asString(inquiry.createdAt, '문의 접수 시각'),
  };
}

function mapAdminInquiry(input: unknown, requestedId: string): AdminInquiry {
  const inquiry = asRecord(input, '관리자 1:1 문의 상세');
  const id = asSafeId(inquiry.id, '1:1 문의');
  if (id !== requestedId) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답 1:1 문의 ID가 요청과 일치하지 않습니다.');
  }
  return {
    id,
    memberId: inquiry.memberId === null ? null : asSafeId(inquiry.memberId, '회원'),
    inquiryType: asString(inquiry.inquiryType, '문의 유형'),
    title: asString(inquiry.title, '문의 제목'),
    body: asString(inquiry.content, '문의 내용'),
    status: mapInquiryStatus(inquiry.status, '1:1 문의'),
    createdAt: asString(inquiry.createdAt, '문의 접수 시각'),
    answer: asNullableString(inquiry.answer, '공개 답변'),
    adminMemo: asString(inquiry.adminMemo, '내부 메모'),
    statusHistory: mapAdminStatusHistory(inquiry.statusHistory, '1:1 문의 상태 이력'),
  };
}

function mapAdminProductQuestion(input: unknown, historyRequired: boolean): AdminProductQuestion {
  const question = asRecord(input, '관리자 상품 문의');
  const statusHistory = question.statusHistory;
  const mappedQuestion: AdminProductQuestion = {
    id: asSafeId(question.id, '상품 문의'),
    productId: asSafeId(question.productId, '상품'),
    productName: asString(question.productName, '상품명'),
    authorName: asString(question.authorName, '문의 작성자 표시명'),
    title: asString(question.title, '문의 제목'),
    body: asString(question.content, '문의 내용'),
    isPrivate: asBoolean(question.isPrivate, '비밀 문의 여부'),
    status: mapProductQuestionStatus(question.status, '상품 문의'),
    createdAt: asString(question.createdAt, '문의 접수 시각'),
    answer: asNullableString(question.answer, '공개 답변'),
    adminMemo: asString(question.adminMemo, '내부 메모'),
    ...(statusHistory === null
      ? {}
      : {
          statusHistory: mapAdminStatusHistory(statusHistory, '상품 문의 상태 이력'),
        }),
  };
  if (
    (historyRequired && !Array.isArray(statusHistory)) ||
    (!historyRequired && statusHistory !== null)
  ) {
    throw new ApiError('INVALID_RESPONSE', '상품 문의 상세에 상태 이력이 없습니다.');
  }
  return mappedQuestion;
}

function mapAdminProductReview(input: unknown): AdminProductReview {
  const review = asRecord(input, '관리자 상품 리뷰');
  const rating = asNonNegativeSafeInteger(review.rating, '리뷰 평점');
  if (rating < 1 || rating > 5) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(리뷰 평점)이 범위를 벗어났습니다.');
  }
  const optionLabel = review.optionLabel;
  if (optionLabel !== undefined && typeof optionLabel !== 'string') {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(리뷰 옵션명) 형식이 올바르지 않습니다.');
  }
  return {
    id: asSafeId(review.id, '리뷰'),
    productId: asSafeId(review.productId, '상품'),
    productName: asString(review.productName, '상품명'),
    authorName: asString(review.authorName, '리뷰 작성자 표시명'),
    rating,
    content: asString(review.content, '리뷰 내용'),
    ...(optionLabel === undefined ? {} : { optionLabel }),
    createdAt: asString(review.createdAt, '리뷰 작성 시각'),
    isVisible: asBoolean(review.visible, '리뷰 공개 여부'),
    adminReply: asNullableString(review.adminReply, '관리자 공개 답변') ?? '',
    adminMemo: asString(review.adminMemo, '내부 메모'),
  };
}

function mapAdminFaq(input: unknown): AdminFaq {
  const faq = asRecord(input, '관리자 FAQ');
  return {
    id: asSafeId(faq.id, 'FAQ'),
    category: asString(faq.category, 'FAQ 분류'),
    question: asString(faq.question, 'FAQ 질문'),
    answer: asString(faq.answer, 'FAQ 답변'),
    sortOrder: asInt32(faq.sortOrder, 'FAQ 정렬 순서'),
    isVisible: asBoolean(faq.visible, 'FAQ 공개 여부'),
  };
}

// 관리자 공지 응답의 publishedAt이 시간대 없는 로컬 시각(예: 2026-11-10T11:45:19.702455)으로 올 때만 KST(+09:00)로 간주한다.
// asOffsetDateTime 자체는 바꾸지 않아 다른 엔드포인트의 검증은 그대로 유지된다.
const LOCAL_DATE_TIME_WITHOUT_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
const ASSUMED_NOTICE_TIME_OFFSET = '+09:00';

function mapAdminNotice(input: unknown): AdminNotice {
  const notice = asRecord(input, '관리자 공지');
  const status =
    notice.status === undefined
      ? undefined
      : asOneOf(notice.status, ['PUBLISHED', 'SCHEDULED', 'HIDDEN'], '공지 게시 상태');
  return {
    id: asSafeId(notice.id, '공지'),
    title: asString(notice.title, '공지 제목'),
    body: asString(notice.content, '공지 본문'),
    isPinned: asBoolean(notice.pinned, '공지 상단 고정 여부'),
    isVisible: asBoolean(notice.visible, '공지 공개 여부'),
    sortOrder: asInt32(notice.sortOrder, '공지 정렬 순서'),
    createdAt: asString(notice.createdAt, '공지 생성 시각'),
    updatedAt: asString(notice.updatedAt, '공지 수정 시각'),
    publishedAt:
      notice.publishedAt === undefined
        ? undefined
        : notice.publishedAt === null
          ? undefined
          : asOffsetDateTime(
              LOCAL_DATE_TIME_WITHOUT_OFFSET.test(String(notice.publishedAt))
                ? `${notice.publishedAt}${ASSUMED_NOTICE_TIME_OFFSET}`
                : notice.publishedAt,
              '공지 게시 시각',
            ),
    ...(status === undefined ? {} : { status }),
  };
}

function mapCategory(input: unknown): Category {
  const category = asRecord(input, '카테고리');
  const id = asSafeId(category.id, '카테고리');
  const parentId = category.parentId === null ? null : asSafeId(category.parentId, '상위 카테고리');
  return {
    id,
    slug: asString(category.slug, '카테고리 경로'),
    name: asString(category.name, '카테고리명'),
    parentId,
    description:
      category.description === undefined
        ? null
        : asNullableString(category.description, '카테고리 소개'),
    iconKey:
      category.iconKey === undefined ? null : asNullableString(category.iconKey, '카테고리 아이콘'),
  };
}

function mapAdminCategory(input: unknown): Category {
  const category = asRecord(input, '관리자 카테고리');
  return {
    ...mapCategory(input),
    isVisible: asBoolean(category.active, '카테고리 노출 상태'),
    sortOrder: asInt32(category.sortOrder, '카테고리 정렬 순서'),
    filterAttributes: [],
  };
}

function mapBrand(input: unknown): BrandSummary {
  const brand = asRecord(input, '브랜드');
  const mappedBrand: BrandSummary = {
    id: asSafeId(brand.id, '브랜드'),
    name: asString(brand.name, '브랜드명'),
    englishName:
      brand.englishName === undefined ? null : asNullableString(brand.englishName, '영문 브랜드명'),
    logoUrl: brand.logoUrl === undefined ? null : asNullableImageUrl(brand.logoUrl, '브랜드 로고'),
    tagline: brand.tagline === undefined ? null : asNullableString(brand.tagline, '브랜드 소개'),
    productCount: asNumber(brand.productCount, '브랜드 상품 수'),
  };
  if (brand.accentColor !== undefined)
    mappedBrand.accentColor = asString(brand.accentColor, '브랜드 강조 색상');
  if (brand.logoSettings !== undefined) {
    const logoSettings = asRecord(brand.logoSettings, '브랜드 로고 설정');
    const fit = asString(logoSettings.fit, '브랜드 로고 맞춤 방식');
    if (fit !== 'contain' && fit !== 'cover')
      throw new ApiError(
        'INVALID_RESPONSE',
        '실제 API 응답(브랜드 로고 맞춤 방식)이 올바르지 않습니다.',
      );
    mappedBrand.logoSettings = {
      fit,
      width: asNumber(logoSettings.width, '브랜드 로고 너비'),
      height: asNumber(logoSettings.height, '브랜드 로고 높이'),
    };
  }
  return mappedBrand;
}

function mapAdminBrand(input: unknown): AdminBrand {
  const brand = asRecord(input, '관리자 브랜드');
  const summary = mapBrand(brand);
  const storyTitle =
    brand.storyTitle === undefined
      ? null
      : asNullableString(brand.storyTitle, '브랜드 스토리 제목');
  const storyBody =
    brand.storyBody === undefined ? null : asNullableString(brand.storyBody, '브랜드 스토리 본문');
  if ((storyTitle === null) !== (storyBody === null)) {
    throw new ApiError('INVALID_RESPONSE', '실제 API 응답(브랜드 스토리)이 올바르지 않습니다.');
  }
  const mapped: AdminBrand = {
    ...summary,
    coverImageUrl:
      brand.coverImageUrl === undefined
        ? null
        : asNullableImageUrl(brand.coverImageUrl, '브랜드 커버 이미지'),
    mainField:
      brand.mainField === undefined ? null : asNullableString(brand.mainField, '브랜드 주력 분야'),
    originCountry:
      brand.originCountry === undefined
        ? null
        : asNullableString(brand.originCountry, '브랜드 원산지'),
    certification:
      brand.certification === undefined
        ? null
        : asNullableString(brand.certification, '브랜드 인증 문구'),
    story:
      storyTitle !== null && storyBody !== null ? { title: storyTitle, body: storyBody } : null,
    isVisible: asBoolean(brand.visible, '브랜드 노출 상태'),
    sortOrder: asInt32(brand.sortOrder, '브랜드 정렬 순서'),
  };
  if (brand.coverSettings !== undefined) {
    const settings = asRecord(brand.coverSettings, '브랜드 커버 설정');
    const fit = asString(settings.fit, '브랜드 커버 맞춤 방식');
    if (fit !== 'contain' && fit !== 'cover') {
      throw new ApiError(
        'INVALID_RESPONSE',
        '실제 API 응답(브랜드 커버 맞춤 방식)이 올바르지 않습니다.',
      );
    }
    mapped.coverSettings = {
      fit,
      width: asNumber(settings.width, '브랜드 커버 너비'),
      height: asNumber(settings.height, '브랜드 커버 높이'),
    };
  }
  return mapped;
}

function mapAdminBanner(input: unknown): AdminBanner {
  const banner = asRecord(input, '관리자 배너');
  const imageUrl = asString(banner.imageUrl, '배너 이미지 주소');
  if (!isSafeBannerImageUrl(imageUrl))
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답(배너 이미지 주소) URL 형식이 올바르지 않습니다.',
    );
  return {
    id: String(asPositiveSafeInteger(banner.id, '배너 ID')),
    imageUrl,
    linkUrl: asNullableString(banner.linkUrl, '배너 연결 주소'),
    sortOrder: asInt32(banner.sortOrder, '배너 정렬 순서'),
    visible: asBoolean(banner.visible, '배너 노출 상태'),
  };
}

function validateRecommendedKeywords(keywords: string[]): void {
  if (
    !Array.isArray(keywords) ||
    keywords.length > 10 ||
    keywords.some((keyword) => typeof keyword !== 'string' || keyword.length > 30)
  )
    throw new ApiError('VALIDATION', '추천 검색어는 30자 이하로 최대 10개까지 등록할 수 있습니다.');
}

function validateBannerInput(
  input: AdminBannerCreateInput | AdminBannerUpdateInput,
  allowEmptyLink: boolean,
): void {
  const validUrl = (value: string): boolean => value.length <= 500 && isSafeBannerImageUrl(value);
  if (!allowEmptyLink && (!('imageUrl' in input) || !input.imageUrl))
    throw new ApiError('VALIDATION', '배너 이미지 주소를 입력해 주세요.');
  if ('imageUrl' in input && input.imageUrl !== undefined && !validUrl(input.imageUrl))
    throw new ApiError('VALIDATION', '배너 이미지 주소를 확인해 주세요.');
  if (
    'linkUrl' in input &&
    input.linkUrl !== undefined &&
    !(allowEmptyLink && input.linkUrl === '') &&
    !validUrl(input.linkUrl)
  )
    throw new ApiError('VALIDATION', '배너 연결 주소를 확인해 주세요.');
  if (input.sortOrder !== undefined && (!Number.isInteger(input.sortOrder) || input.sortOrder < 0))
    throw new ApiError('VALIDATION', '배너 정렬 순서를 확인해 주세요.');
  if ('visible' in input && input.visible !== undefined && typeof input.visible !== 'boolean')
    throw new ApiError('VALIDATION', '배너 노출 상태를 확인해 주세요.');
  if (!Object.keys(input).length) throw new ApiError('VALIDATION', '변경할 배너 정보가 없습니다.');
}

function isSafeBannerImageUrl(imageUrl: string): boolean {
  if (
    !imageUrl ||
    imageUrl.includes('\\') ||
    /\s/u.test(imageUrl) ||
    Array.from(imageUrl).some((character) => (character.codePointAt(0) ?? 0) < 32)
  )
    return false;
  if (imageUrl.startsWith('/') && !imageUrl.startsWith('//')) return true;
  try {
    const parsedUrl = new URL(imageUrl.startsWith('//') ? `https:${imageUrl}` : imageUrl);
    return (
      (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') &&
      !parsedUrl.username &&
      !parsedUrl.password
    );
  } catch {
    return false;
  }
}

function validateAdminUploadFile(file: File): void {
  const acceptedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
  if (!acceptedMimeTypes.has(file.type))
    throw new ApiError('VALIDATION', 'JPG, PNG, GIF, WEBP 이미지 파일만 올릴 수 있습니다.');
  if (file.size > 5 * 1024 * 1024)
    throw new ApiError('VALIDATION', '5MB 이하의 이미지만 올릴 수 있습니다.');
}

/** 상세 전용 이미지 설정. 값이 없으면 호출 측이 화면 기본값을 씁니다. */
function asBrandImageSettings(input: unknown, label: string): BrandImageSettings {
  const settings = asRecord(input, label);
  const fit = asString(settings.fit, `${label} 맞춤 방식`);
  if (fit !== 'contain' && fit !== 'cover') {
    throw new ApiError(
      'INVALID_RESPONSE',
      `실제 API 응답(${label} 맞춤 방식)이 올바르지 않습니다.`,
    );
  }
  return {
    fit,
    width: asNumber(settings.width, `${label} 너비`),
    height: asNumber(settings.height, `${label} 높이`),
  };
}

/** 스토리는 제목과 본문이 모두 있을 때만 보여 줍니다. 형식이 어긋나도 상세 화면을 막지 않습니다. */
function mapBrandStory(input: unknown): Brand['story'] {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const story = input as JsonRecord;
  const title = story.title;
  const body = story.body;
  if (typeof title !== 'string' || typeof body !== 'string') return null;
  if (!title.trim() || !body.trim()) return null;
  return { title, body };
}

/** 구매자 브랜드 상세(W-33) 응답을 매핑합니다. 목록용 mapBrand를 감싸고 상세 필드를 채웁니다. */
function mapBrandDetail(input: unknown): Brand {
  const brand = asRecord(input, '브랜드 상세');
  return {
    ...mapBrand(brand),
    coverImageUrl:
      brand.coverImageUrl === undefined
        ? null
        : asNullableImageUrl(brand.coverImageUrl, '브랜드 커버 이미지'),
    ...(brand.coverSettings === undefined || brand.coverSettings === null
      ? {}
      : {
          coverSettings: asBrandImageSettings(brand.coverSettings, '브랜드 커버 설정'),
        }),
    mainField:
      brand.mainField === undefined ? null : asNullableString(brand.mainField, '브랜드 주력 분야'),
    originCountry:
      brand.originCountry === undefined
        ? null
        : asNullableString(brand.originCountry, '브랜드 원산지'),
    certification:
      brand.certification === undefined
        ? null
        : asNullableString(brand.certification, '브랜드 인증 문구'),
    story: mapBrandStory(brand.story),
  };
}

/** 브랜드 ID는 안전한 숫자 형식만 서버에 보냅니다. 그 밖의 값은 없는 브랜드로 봅니다. */
function isSafeNumericId(id: string): boolean {
  return /^(0|[1-9]\d*)$/.test(id) && Number.isSafeInteger(Number(id));
}

function mapAdminSupplier(input: unknown): AdminSupplier {
  const supplier = asRecord(input, '발주처');
  const orderChannel = asString(supplier.orderChannel, '발주처 주문 수신 방식');
  if (orderChannel !== 'EMAIL' && orderChannel !== 'FAX') {
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답(발주처 주문 수신 방식)이 올바르지 않습니다.',
    );
  }
  return {
    id: asSafeId(supplier.id, '발주처'),
    companyName: asString(supplier.companyName, '발주처 회사명'),
    contactName: asString(supplier.contactName, '발주처 담당자'),
    contactPhone: asString(supplier.contactPhone, '발주처 연락처'),
    contactEmail: asString(supplier.contactEmail, '발주처 이메일'),
    orderChannel: orderChannel === 'EMAIL' ? 'email' : 'fax',
    orderEmail:
      supplier.orderEmail === undefined
        ? null
        : asNullableString(supplier.orderEmail, '주문 수신 이메일'),
    orderFax:
      supplier.orderFax === undefined
        ? null
        : asNullableString(supplier.orderFax, '주문 수신 팩스'),
    address: asString(supplier.address, '발주처 주소'),
    memo: asString(supplier.memo, '발주처 메모'),
    ...(supplier.orderDeadlineDays === undefined
      ? {}
      : { orderDeadlineDays: asOrderDeadlineDays(supplier.orderDeadlineDays, '발주 마감 기한') }),
    ...(supplier.autoOrderEnabled === undefined
      ? {}
      : { autoOrderEnabled: asBoolean(supplier.autoOrderEnabled, '자동 발주 여부') }),
  };
}

function isOrderDeadlineDays(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_ORDER_DEADLINE_DAYS &&
    value <= MAX_ORDER_DEADLINE_DAYS
  );
}

function asOrderDeadlineDays(input: unknown, field: string): number {
  if (!isOrderDeadlineDays(input)) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  return input;
}

function encodeAdminId(id: string, field: string): string {
  if (!/^(0|[1-9]\d*)$/.test(id) || !Number.isSafeInteger(Number(id))) {
    throw new ApiError('VALIDATION', `${field} ID는 안전한 숫자 형식이어야 합니다.`);
  }
  return encodeURIComponent(id);
}

type ExistingAdminBrandWriteState = Pick<AdminBrand, 'logoUrl' | 'coverImageUrl'> & {
  featured: boolean;
};

async function uploadBrandImage(
  client: ApiClient,
  imageUrl: string | null,
  signal?: AbortSignal,
): Promise<string | null> {
  if (!imageUrl?.startsWith('data:')) return imageUrl;
  const match = /^data:(image\/(?:jpeg|png|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(
    imageUrl,
  );
  if (!match) {
    throw new ApiError('VALIDATION', '브랜드 이미지는 JPG, PNG, GIF, WEBP 형식이어야 합니다.');
  }
  const mimeType = match[1];
  const base64Data = match[2];
  if (!mimeType || !base64Data) {
    throw new ApiError('VALIDATION', '브랜드 이미지 파일 형식이 올바르지 않습니다.');
  }
  if (base64Data.length > Math.ceil((5 * 1024 * 1024 * 4) / 3) + 4) {
    throw new ApiError('VALIDATION', '5MB 이하의 이미지만 올릴 수 있습니다.');
  }
  let binary: string;
  try {
    binary = atob(base64Data);
  } catch {
    throw new ApiError('VALIDATION', '브랜드 이미지 파일 형식이 올바르지 않습니다.');
  }
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const file = new Blob([bytes], { type: mimeType });
  if (file.size > 5 * 1024 * 1024) {
    throw new ApiError('VALIDATION', '5MB 이하의 이미지만 올릴 수 있습니다.');
  }
  const form = new FormData();
  form.append('file', file, `brand-image.${mimeType.split('/')[1]}`);
  const uploaded = asRecord(
    await client.request('/api/v1/uploads', {
      method: 'POST',
      body: form,
      signal,
    }),
    '이미지 업로드',
  );
  return asImageUrl(uploaded.url, '업로드 이미지 주소');
}

/**
 * 브랜드 이미지 URL을 저장용 값으로 고릅니다.
 * - data: URL은 여기서 업로드합니다(기존 호환 경로).
 * - 기존 브랜드의 URL을 그대로 보내면 재업로드 없이 유지합니다.
 * - 관리자 업로드 API가 이 클라이언트에서 실제로 돌려준 https URL만 허용합니다. 임의 URL은 거부합니다.
 */
async function resolveBrandImage(
  client: ApiClient,
  imageUrl: string | null,
  existingImageUrl: string | null,
  trustedUploadUrls: ReadonlySet<string>,
  signal?: AbortSignal,
): Promise<string> {
  if (imageUrl === null || imageUrl.trim() === '') return '';
  if (imageUrl.startsWith('data:')) {
    const uploadedImageUrl = await uploadBrandImage(client, imageUrl, signal);
    if (uploadedImageUrl === null) {
      throw new ApiError('INVALID_RESPONSE', '이미지 업로드 응답에 URL이 없습니다.');
    }
    return uploadedImageUrl;
  }
  if (existingImageUrl !== null && imageUrl === existingImageUrl) return imageUrl;
  if (trustedUploadUrls.has(imageUrl) && isHttpsUrl(imageUrl)) return imageUrl;
  throw new ApiError(
    'VALIDATION',
    '이미지 주소를 저장할 수 없습니다. 새 이미지는 파일로 업로드해 주세요. 기존 이미지는 그대로 두면 유지됩니다.',
  );
}

// 값을 생략하면 서버 기본값(새 발주처 2일·false, 수정은 기존 값 유지)을 따르도록 필드를 보내지 않습니다.
function toSupplierRequest(input: AdminSupplierInput) {
  return {
    companyName: input.companyName,
    contactName: input.contactName,
    contactPhone: input.contactPhone,
    contactEmail: input.contactEmail,
    orderChannel: input.orderChannel === 'email' ? 'EMAIL' : 'FAX',
    orderEmail: input.orderChannel === 'email' ? (input.orderEmail ?? '') : '',
    orderFax: input.orderChannel === 'fax' ? (input.orderFax ?? '') : '',
    address: input.address,
    memo: input.memo,
    ...(input.orderDeadlineDays === undefined
      ? {}
      : { orderDeadlineDays: toOrderDeadlineDaysRequest(input.orderDeadlineDays) }),
    ...(input.autoOrderEnabled === undefined ? {} : { autoOrderEnabled: input.autoOrderEnabled }),
  };
}

function toOrderDeadlineDaysRequest(value: number): number {
  if (!isOrderDeadlineDays(value)) {
    throw new ApiError(
      'VALIDATION',
      `발주 마감 기한은 ${MIN_ORDER_DEADLINE_DAYS}일에서 ${MAX_ORDER_DEADLINE_DAYS}일 사이의 정수여야 합니다.`,
    );
  }
  return value;
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

async function toBrandRequest(
  client: ApiClient,
  input: AdminBrandInput,
  existingBrand: ExistingAdminBrandWriteState | null,
  trustedUploadUrls: ReadonlySet<string>,
  signal?: AbortSignal,
) {
  const sortOrder = input.sortOrder ?? 0;
  if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
    throw new ApiError('VALIDATION', '브랜드 정렬 순서는 0에서 9999 사이의 정수여야 합니다.');
  }
  return {
    name: input.name,
    englishName: input.englishName ?? '',
    logoUrl: await resolveBrandImage(
      client,
      input.logoUrl,
      existingBrand?.logoUrl ?? null,
      trustedUploadUrls,
      signal,
    ),
    tagline: input.tagline ?? '',
    coverImageUrl: await resolveBrandImage(
      client,
      input.coverImageUrl,
      existingBrand?.coverImageUrl ?? null,
      trustedUploadUrls,
      signal,
    ),
    mainField: input.mainField ?? '',
    originCountry: input.originCountry ?? '',
    certification: input.certification ?? '',
    storyTitle: input.story?.title ?? '',
    storyBody: input.story?.body ?? '',
    visible: input.isVisible,
    featured: existingBrand?.featured ?? false,
    sortOrder,
    accentColor: input.accentColor,
    logoSettings: input.logoSettings,
    coverSettings: input.coverSettings,
  };
}

function buildProductQuery(params: ProductListParams = {}): URLSearchParams {
  const query = new URLSearchParams();
  if (params.categoryId) query.set('categoryId', params.categoryId);
  if (params.keyword) query.set('query', params.keyword);
  params.brand?.forEach((brand) => query.append('brand', brand));
  if (params.minPrice !== undefined) query.set('minPrice', String(params.minPrice));
  if (params.maxPrice !== undefined) query.set('maxPrice', String(params.maxPrice));
  params.certification?.forEach((certification) => query.append('certification', certification));
  if (params.excludeSoldOut !== undefined)
    query.set('excludeSoldOut', String(params.excludeSoldOut));
  if (params.collection) query.set('collection', params.collection);
  const sort = params.sortBy ?? 'recommended';
  const sortMap = {
    recommended: 'recommended',
    newest: 'newest',
    priceAsc: 'price_asc',
    priceDesc: 'price_desc',
    popular: 'popular',
    ratingDesc: 'popular',
  };
  query.set('sort', sortMap[sort]);
  query.set('page', String(Math.max(0, (params.page ?? 1) - 1)));
  query.set('size', String(params.pageSize ?? 24));
  return query;
}

function buildProductLimit(params?: ProductLimitParams): number {
  const requestedLimit = params?.limit ?? 10;
  return Number.isFinite(requestedLimit)
    ? Math.min(20, Math.max(1, Math.trunc(requestedLimit)))
    : 10;
}

/** 고정 콘텐츠 응답(ContentResponse)을 공개 모델로 바꿉니다. 수정 시각은 선택 항목입니다. */
function mapFixedContent(input: unknown): FixedContent {
  const row = asRecord(input, '고정 콘텐츠');
  // 서버는 수정 이력이 없는 콘텐츠에 updatedAt: null을 보내므로 undefined와 같이 선택 항목으로 취급합니다.
  const updatedAt =
    row.updatedAt === undefined || row.updatedAt === null
      ? undefined
      : asString(row.updatedAt, '수정 시각');
  if (updatedAt !== undefined && Number.isNaN(Date.parse(updatedAt)))
    throw new ApiError('INVALID_RESPONSE', '콘텐츠 수정 시각 형식이 올바르지 않습니다.');
  return {
    code: asString(row.code, '콘텐츠 코드'),
    title: asString(row.title, '콘텐츠 제목'),
    body: asString(row.body, '콘텐츠 본문'),
    ...(updatedAt === undefined ? {} : { updatedAt }),
  };
}

/** 관리자 고정 콘텐츠 저장 범위. terms·privacy-policy는 legalDocuments가 관리하므로 여기서 다루지 않습니다. */
const ADMIN_CONTENT_CODES: readonly string[] = ['company'];
const ADMIN_CONTENT_BODY_MAX_LENGTH = 100_000;
const ADMIN_CONTENT_TITLE_MAX_LENGTH = 200;

function assertAdminContentCode(code: string): void {
  if (!ADMIN_CONTENT_CODES.includes(code))
    throw new ApiError('VALIDATION', '지원하지 않는 콘텐츠 코드입니다.');
}

function encodeProductId(productId: string): string {
  if (!/^(0|[1-9]\d*)$/.test(productId) || !Number.isSafeInteger(Number(productId))) {
    throw new ApiError('VALIDATION', '상품 ID는 안전한 숫자 형식이어야 합니다.');
  }
  return encodeURIComponent(productId);
}

const LEGAL_DOCUMENT_IDS: readonly LegalDocumentId[] = ['terms', 'privacy', 'guide', 'shipping'];

/** 법률 문서 종류를 fetch 전에 허용 목록으로 검사합니다(경로에 임의 값이 들어가지 않게 합니다). */
function assertLegalDocumentId(documentId: LegalDocumentId): void {
  if (!LEGAL_DOCUMENT_IDS.includes(documentId))
    throw new ApiError('VALIDATION', '문서 종류를 확인해 주세요.');
}

function mapResponseArray<T>(input: unknown, field: string, mapItem: (item: unknown) => T): T[] {
  if (!Array.isArray(input))
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  return input.map((item) => mapItem(item));
}

function mapLegalDocumentVersion(input: unknown): LegalDocumentVersion {
  const row = asRecord(input, '문서 버전');
  const effectiveAt = asString(row.effectiveAt, '문서 시행일');
  if (Number.isNaN(Date.parse(effectiveAt)))
    throw new ApiError('INVALID_RESPONSE', '문서 시행일 형식이 올바르지 않습니다.');
  return {
    version: asString(row.version, '문서 버전'),
    title: asString(row.title, '문서명'),
    effectiveAt,
    isCurrent: asBoolean(row.current, '문서 시행 여부'),
  };
}

function mapAdminLegalDocumentVersion(
  input: unknown,
  expectedId: LegalDocumentId,
): AdminLegalDocumentVersion {
  const row = asRecord(input, '관리자 문서 버전');
  if (asString(row.type, '문서 종류') !== expectedId)
    throw new ApiError('INVALID_RESPONSE', '요청한 문서와 응답 문서가 다릅니다.');
  const effectiveAt = asString(row.effectiveAt, '문서 시행일');
  const updatedAt = asString(row.updatedAt, '문서 수정 시각');
  if (Number.isNaN(Date.parse(effectiveAt)) || Number.isNaN(Date.parse(updatedAt)))
    throw new ApiError('INVALID_RESPONSE', '문서 날짜 형식이 올바르지 않습니다.');
  return {
    id: asSafeId(row.id, '문서 버전'),
    documentId: expectedId,
    version: asString(row.version, '문서 버전'),
    title: asString(row.title, '문서명'),
    effectiveAt,
    body: asString(row.body, '문서 본문'),
    isPublished: asBoolean(row.published, '문서 공개 여부'),
    locked: asBoolean(row.locked, '문서 잠금 여부'),
    updatedAt,
  };
}

function mapAdminAuditLog(input: unknown): AdminAuditLog {
  const row = asRecord(input, '관리자 감사 로그');
  return {
    id: asSafeId(row.id, '감사 로그'),
    actorMemberId: row.actorMemberId === null ? null : asSafeId(row.actorMemberId, '관리자 회원'),
    createdAt: asString(row.createdAt, '기록 시각'),
    ipAddress: asString(row.ipAddress, 'IP 주소'),
    action: asString(row.action, '행위 값'),
    targetType: asString(row.targetType, '대상 종류'),
    targetId: asNullableString(row.targetId, '대상 ID'),
    summary: asString(row.summary, '요약'),
    details: asString(row.details, '상세'),
    responseStatus: asNonNegativeSafeInteger(row.responseStatus, '응답 상태 코드'),
  };
}

const PURCHASE_MARK_SENT_MAX_LINE_KEYS = 500;
const PURCHASE_WINDOW_STATES: readonly PurchaseWindowState[] = [
  'waiting',
  'closed',
  'auto_target',
  'empty',
];
const PURCHASE_ORDER_STATUSES: readonly PurchaseOrderStatus[] = [
  'paid',
  'preparing',
  'shipping',
  'delivered',
];
const PURCHASE_STAGES: readonly PurchaseStage[] = ['waiting', 'sent', 'shipping', 'delivered'];
const PURCHASE_SKIP_REASONS: readonly PurchaseSkipReason[] = [
  'ALREADY_SENT',
  'NOT_WAITING',
  'SUPPLIER_UNASSIGNED',
  'SUPPLIER_MISMATCH',
  'NOT_FOUND',
];

/** 허용된 값 목록에 없는 응답은 형식 오류로 봅니다. */
function asOneOf<T extends string>(input: unknown, allowed: readonly T[], field: string): T {
  const matched = allowed.find((value) => value === input);
  if (matched === undefined) {
    throw new ApiError('INVALID_RESPONSE', `실제 API 응답(${field}) 형식이 올바르지 않습니다.`);
  }
  return matched;
}

function mapPurchaseLineKey(input: unknown): PurchaseLineKey {
  const key = asRecord(input, '발주 라인 키');
  return {
    orderId: asSafeId(key.orderId, '주문'),
    lineIndex: asNonNegativeSafeInteger(key.lineIndex, '주문 라인 번호'),
  };
}

function mapPurchaseLine(input: unknown): PurchaseLine {
  const line = asRecord(input, '발주 라인');
  return {
    key: mapPurchaseLineKey(line),
    orderNumber: asString(line.orderNumber, '주문번호'),
    orderedAt: asString(line.orderedAt, '주문 시각'),
    productName: asString(line.productName, '상품명'),
    optionName: asString(line.optionName, '옵션명'),
    quantity: asNonNegativeSafeInteger(line.quantity, '수량'),
    orderStatus: asOneOf(line.orderStatus, PURCHASE_ORDER_STATUSES, '발주 주문 상태'),
    sentAt: asNullableString(line.sentAt, '발주 전송 시각'),
    purchaseStage: asOneOf(line.purchaseStage, PURCHASE_STAGES, '발주 단계'),
  };
}

function mapPurchaseSupplierGroup(input: unknown): PurchaseSupplierGroup {
  const group = asRecord(input, '발주 묶음');
  if (!Array.isArray(group.lines)) {
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답(발주 묶음 라인) 형식이 올바르지 않습니다.',
    );
  }
  return {
    supplierId: group.supplierId === null ? null : asSafeId(group.supplierId, '발주처'),
    supplierName: asString(group.supplierName, '발주처 회사명'),
    orderDeadlineDays:
      group.orderDeadlineDays === null
        ? null
        : asOrderDeadlineDays(group.orderDeadlineDays, '발주 마감 기한'),
    autoOrderEnabled: asBoolean(group.autoOrderEnabled, '자동 발주 여부'),
    windowStartedAt: asNullableString(group.windowStartedAt, '수집 창 시작 시각'),
    windowClosesAt: asNullableString(group.windowClosesAt, '수집 창 마감 시각'),
    windowState: asOneOf(group.windowState, PURCHASE_WINDOW_STATES, '발주 수집 창 상태'),
    lines: group.lines.map(mapPurchaseLine),
  };
}

function mapPurchaseMarkSentResult(input: unknown): PurchaseMarkSentResult {
  const result = asRecord(input, '발주 전송 결과');
  if (!Array.isArray(result.updatedLines) || !Array.isArray(result.skippedLines)) {
    throw new ApiError(
      'INVALID_RESPONSE',
      '실제 API 응답(발주 전송 결과) 형식이 올바르지 않습니다.',
    );
  }
  return {
    updated: asNonNegativeSafeInteger(result.updated, '발주 전송 기록 수'),
    skipped: asNonNegativeSafeInteger(result.skipped, '발주 전송 건너뜀 수'),
    sentAt: asNullableString(result.sentAt, '발주 전송 시각'),
    updatedLines: result.updatedLines.map(mapPurchaseLineKey),
    skippedLines: result.skippedLines.map((item) => {
      const skipped = asRecord(item, '건너뛴 발주 라인');
      return {
        key: mapPurchaseLineKey(skipped),
        reason: asOneOf(skipped.reason, PURCHASE_SKIP_REASONS, '건너뛴 사유'),
      };
    }),
  };
}

/** 관리자 ID 문자열을 서버 정수 ID로 바꿉니다. 안전한 정수가 아니면 요청 전에 막습니다. */
function toAdminNumericId(id: string, field: string): number {
  if (!isSafeNumericId(id)) {
    throw new ApiError('VALIDATION', `${field} ID는 안전한 숫자 형식이어야 합니다.`);
  }
  return Number(id);
}

function toPurchaseLineKeyRequest(key: PurchaseLineKey) {
  const lineIndex = key.lineIndex;
  if (!Number.isSafeInteger(lineIndex) || lineIndex < 0) {
    throw new ApiError('VALIDATION', '주문 라인 번호는 0 이상의 정수여야 합니다.');
  }
  return { orderId: toAdminNumericId(key.orderId, '주문'), lineIndex };
}

/** 주문 상태 화면 값을 서버 enum으로 바꿉니다. 서버가 허용하는 전이 목표(준비중·배송중·배송완료)만 보냅니다. */
const ADMIN_ORDER_UPDATE_STATUS_REQUEST = {
  preparing: 'PREPARING',
  shipping: 'SHIPPED',
  delivered: 'DELIVERED',
} as const satisfies Partial<Record<OrderStatus, string>>;
type AdminOrderUpdateStatus = keyof typeof ADMIN_ORDER_UPDATE_STATUS_REQUEST;

/** 상속된 키(constructor, __proto__, toString 등)가 통과하지 않도록 객체 자기 키만 허용합니다. */
function isAdminOrderUpdateStatus(value: string): value is AdminOrderUpdateStatus {
  return Object.hasOwn(ADMIN_ORDER_UPDATE_STATUS_REQUEST, value);
}

const ADMIN_ORDER_INVOICE_MAX_LENGTH = 50;

/** 주문 수정 요청 본문을 만듭니다. 허용하지 않은 키와 빈 요청은 보내기 전에 거절합니다. */
function toAdminOrderUpdateRequest(update: AdminOrderUpdate): JsonRecord {
  const allowedKeys: readonly string[] = ['status', 'courier', 'trackingNumber', 'adminMemo'];
  const unsupportedKey = Object.keys(update).find(
    (key) => !allowedKeys.includes(key) && (update as JsonRecord)[key] !== undefined,
  );
  if (unsupportedKey !== undefined) {
    throw new ApiError('VALIDATION', '이 화면에서 변경할 수 없는 주문 항목이 포함되어 있습니다.');
  }
  const body: JsonRecord = {};
  if (update.status !== undefined) {
    const screenStatus: string = update.status;
    if (!isAdminOrderUpdateStatus(screenStatus)) {
      throw new ApiError(
        'VALIDATION',
        '이 화면에서는 준비중·배송중·배송완료 변경만 할 수 있습니다.',
      );
    }
    body.status = ADMIN_ORDER_UPDATE_STATUS_REQUEST[screenStatus];
    // 서버는 PREPARING→SHIPPED 전이에 택배사·송장번호가 없으면 INVOICE_REQUIRED(400)를 돌려주므로 보내기 전에 거절합니다.
    if (
      screenStatus === 'shipping' &&
      (!update.courier?.trim() || !update.trackingNumber?.trim())
    ) {
      throw new ApiError('VALIDATION', '배송중으로 바꾸려면 택배사와 송장번호를 입력해 주세요.');
    }
  }
  for (const invoiceField of ['courier', 'trackingNumber'] as const) {
    const value = update[invoiceField];
    if (value === undefined) continue;
    if (value === null || value.trim() === '' || value.length > ADMIN_ORDER_INVOICE_MAX_LENGTH) {
      throw new ApiError(
        'VALIDATION',
        `${invoiceField === 'courier' ? '택배사' : '송장번호'}는 공백만 입력할 수 없고 ${ADMIN_ORDER_INVOICE_MAX_LENGTH}자 이하여야 합니다.`,
      );
    }
    body[invoiceField] = value;
  }
  if (update.adminMemo !== undefined) {
    if (update.adminMemo.length > 2000) {
      throw new ApiError('VALIDATION', '관리자 메모는 2000자 이하로 입력해 주세요.');
    }
    body.adminMemo = update.adminMemo;
  }
  if (!Object.keys(body).length) throw new ApiError('VALIDATION', '변경할 주문 정보가 없습니다.');
  return body;
}

// 아직 연결되지 않은 엔드포인트를 호출하면 바로 실패시키는 함수
function notImplemented(endpointName: string): () => Promise<never> {
  return () =>
    Promise.reject(
      new ApiError('NOT_IMPLEMENTED', `실제 API(${endpointName})는 아직 연결되지 않았습니다.`),
    );
}

/**
 * 실제 서버용 ShopApi. 연결되지 않은 엔드포인트는 명시적으로 실패시킵니다.
 */
export function createRealApi(
  config: ApiConfig,
  options: {
    getCurrentMember?: (options?: RequestOptions) => Promise<BuyerSessionMember>;
    getAuthorizationHeader?: (options?: RequestOptions) => Promise<string | null>;
    withAuthorization?: <T>(
      request: (authorization: string) => Promise<T>,
      options?: RequestOptions,
    ) => Promise<T>;
    getAdminAuthorizationHeader?: (options?: RequestOptions) => Promise<string | null>;
    withAdminAuthorization?: <T>(
      request: (authorization: string) => Promise<T>,
      options?: RequestOptions,
    ) => Promise<T>;
  } = {},
): ShopApi {
  const rawClient = createApiClient(config.baseUrl);
  const adminAuthBypass = [
    '/api/v1/admin/auth/login',
    '/api/v1/admin/auth/refresh',
    '/api/v1/admin/auth/logout',
    '/api/v1/admin/auth/mfa/',
  ];
  /** 관리자 경로에는 관리자 토큰을 붙이고, 호출자 헤더는 복사해 보존합니다(Headers 인스턴스는 spread하면 비어 버립니다). */
  const sendWithAdminAuthorization = async <T>(
    path: string,
    init: ApiRequestOptions,
    send: (path: string, init: ApiRequestOptions) => Promise<T>,
  ): Promise<T> => {
    if (
      (!path.startsWith('/api/v1/admin/') && path !== '/api/v1/uploads') ||
      adminAuthBypass.some((prefix) => path.startsWith(prefix))
    )
      return send(path, init);
    if (!options.withAdminAuthorization && !options.getAdminAuthorizationHeader)
      throw new ApiError('INVALID_CREDENTIALS', '관리자 인증 연결이 필요합니다.');
    const invoke = (authorization: string) => {
      const headers = new Headers(init.headers);
      headers.set('Authorization', authorization);
      return send(path, { ...init, headers, credentials: 'omit' });
    };
    if (options.withAdminAuthorization)
      return options.withAdminAuthorization(invoke, { signal: init.signal });
    const authorization = await options.getAdminAuthorizationHeader?.({ signal: init.signal });
    if (!authorization) throw new ApiError('INVALID_CREDENTIALS', '관리자 로그인이 필요합니다.');
    return invoke(authorization);
  };
  const client = new Proxy(rawClient, {
    get(target, property, receiver) {
      if (property === 'request')
        return (path: string, init: ApiRequestOptions = {}) =>
          sendWithAdminAuthorization(path, init, (sendPath, sendInit) =>
            target.request(sendPath, sendInit),
          );
      if (property === 'requestWithStatus')
        return (path: string, init: ApiRequestOptions = {}) =>
          sendWithAdminAuthorization(path, init, (sendPath, sendInit) =>
            target.requestWithStatus(sendPath, sendInit),
          );
      return Reflect.get(target, property, receiver) as unknown;
    },
  });
  // adminUploads.uploadImage가 이 클라이언트 세션에서 돌려준 https 절대 URL만 누적합니다.
  // 브랜드 저장은 이 목록에 있는 URL만 신뢰하며, 목록은 요청 사이에 비우지 않습니다.
  // 업로드 종류(배너·홈·팝업·브랜드)와 로고·커버 구분은 하지 않습니다. 종류별 검증이 필요해지면 나눠야 합니다.
  const trustedAdminImageUploadUrls = new Set<string>();
  const get = (path: string, signal?: AbortSignal, requireEnvelope = false) =>
    client.request(path, { signal, requireEnvelope });
  const getCatalogPriceBatch = async (path: string, signal?: AbortSignal): Promise<unknown> => {
    if (signal?.aborted) throw signal.reason;
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let handleAbort: (() => void) | undefined;
    try {
      const interrupted = new Promise<never>((_, reject) => {
        handleAbort = () => {
          reject(signal?.reason);
          controller.abort(signal?.reason);
        };
        signal?.addEventListener('abort', handleAbort, { once: true });
        timeout = setTimeout(() => {
          const error = new Error('상품 판매가 조회 시간이 초과되었습니다.');
          reject(error);
          controller.abort(error);
        }, 2000);
      });
      return await Promise.race([get(path, controller.signal), interrupted]);
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
      if (handleAbort) signal?.removeEventListener('abort', handleAbort);
    }
  };
  // 목록의 기본가는 주문 단가와 다를 수 있어 단일 SKU 가격을 상세 배치 응답에서 확인합니다.
  const withCatalogSalePrices = async <T extends ProductListItem>(
    products: T[],
    signal?: AbortSignal,
  ): Promise<T[]> => {
    const ids = [
      ...new Set(
        products.flatMap((product) =>
          'kind' in product &&
          product.kind === 'summary' &&
          product.priceVisible &&
          !product.optionRequired &&
          product.defaultSkuId
            ? [product.id]
            : [],
        ),
      ),
    ];
    const prices = new Map<string, { skuId: string; price: number | null }>();
    await Promise.all(
      Array.from({ length: Math.ceil(ids.length / 50) }, async (_, index) => {
        const batch = ids.slice(index * 50, (index + 1) * 50);
        const query = new URLSearchParams({ ids: batch.join(',') });
        try {
          const response = await getCatalogPriceBatch(`/api/v1/products/details?${query}`, signal);
          if (!Array.isArray(response)) return;
          for (const entry of response) {
            const detail = asRecord(entry, '상품 가격');
            const id = asSafeId(detail.id, '상품');
            if (
              !batch.includes(id) ||
              !asBoolean(detail.priceVisible, '가격 표시 여부') ||
              !Array.isArray(detail.skus) ||
              detail.skus.length !== 1
            )
              continue;
            const sku = mapProductDetailSku(detail.skus[0], true);
            prices.set(id, { skuId: sku.id, price: sku.price });
          }
        } catch (error) {
          if (signal?.aborted) throw error;
          // 가격 확인이 실패해도 목록은 유지하고 기본가를 판매가로 표시하지 않습니다.
        }
      }),
    );
    return products.map((product) => {
      if (!('kind' in product) || product.kind !== 'summary' || !product.priceVisible)
        return product;
      const price = prices.get(product.id);
      const salePrice = price?.skuId === product.defaultSkuId ? price.price : null;
      return {
        ...product,
        price: salePrice,
        listPrice: product.price === salePrice ? product.listPrice : null,
        priceDisplayState:
          salePrice !== null ? undefined : product.optionRequired ? 'options' : 'unavailable',
      };
    });
  };
  const requestWithAuthorization = async <T>(
    request: (authorization: string) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> => {
    if (options.withAuthorization) return options.withAuthorization(request, { signal });
    const authorization = await options.getAuthorizationHeader?.({ signal });
    if (!authorization) throw new ApiError('INVALID_CREDENTIALS', '로그인이 필요합니다.');
    return request(authorization);
  };
  const getAuthenticated = async (path: string, signal?: AbortSignal, requireEnvelope = false) => {
    return requestWithAuthorization(
      (authorization) =>
        client.request(path, {
          headers: { Authorization: authorization },
          credentials: 'omit',
          signal,
          requireEnvelope,
        }),
      signal,
    );
  };
  const requestAuthenticated = async (
    path: string,
    init: Parameters<typeof client.request>[1] = {},
  ) => {
    return requestWithAuthorization(
      (authorization) =>
        client.request(path, {
          ...init,
          headers: withAuthorizationHeader(init.headers, authorization),
          credentials: 'omit',
        }),
      init.signal,
    );
  };
  const getOptionalAuthenticated = async (
    path: string,
    signal?: AbortSignal,
    requireEnvelope = false,
  ) => {
    const authorization = await options.getAuthorizationHeader?.({ signal });
    if (!authorization) return get(path, signal, requireEnvelope);
    return requestWithAuthorization(
      (freshAuthorization) =>
        client.request(path, {
          headers: { Authorization: freshAuthorization },
          credentials: 'omit',
          signal,
          requireEnvelope,
        }),
      signal,
    );
  };
  const listBuyerDetailsPage = async (page = 0, size = 20, requestOptions?: RequestOptions) => {
    const summaries = mapBuyerPage(
      await getAuthenticated(
        `/api/v1/orders?${buildBuyerPageQuery(page, size, 'createdAt,desc')}`,
        requestOptions?.signal,
        true,
      ),
      '구매자 주문 목록',
      mapBuyerOrderSummary,
    );
    assertBuyerPageRequest(summaries, page, size, '주문');
    const details = await Promise.all(
      summaries.items.map((summary) =>
        getAuthenticated(buildBuyerOrderPath(summary.orderNo), requestOptions?.signal, true).then(
          mapBuyerOrderDetail,
        ),
      ),
    );
    return { ...summaries, items: details.map(mapBuyerDetailToOrder) };
  };
  const listBuyerClaimPage = async (page = 0, size = 20, requestOptions?: RequestOptions) => {
    const result = mapBuyerPage(
      await getAuthenticated(
        `/api/v1/me/claims?${buildBuyerPageQuery(page, size, 'requestedAt,desc')}`,
        requestOptions?.signal,
        true,
      ),
      '회원 신청 페이지',
      mapBuyerClaim,
    );
    assertBuyerPageRequest(result, page, size, '클레임');
    return result;
  };
  const getBuyerClaimById = async (claimId: string, requestOptions?: RequestOptions) => {
    const firstPage = await listBuyerClaimPage(0, 20, requestOptions);
    const firstMatch = firstPage.items.find((claim) => claim.id === claimId);
    if (firstMatch) return firstMatch;
    const totalPages = Math.ceil(firstPage.totalCount / firstPage.pageSize);
    for (let page = 1; page < totalPages; page += 1) {
      const result = await listBuyerClaimPage(page, firstPage.pageSize, requestOptions);
      const match = result.items.find((claim) => claim.id === claimId);
      if (match) return match;
    }
    return null;
  };
  const mapBuyerPoint = (entry: unknown): Point => {
    const point = asRecord(entry, '적립금');
    const occurredAt = asString(point.occurredAt, '적립 시각');
    if (Number.isNaN(Date.parse(occurredAt)))
      throw new ApiError('INVALID_RESPONSE', '적립 시각 형식이 올바르지 않습니다.');
    return {
      id: asSafeId(point.id, '적립금'),
      description: asString(point.description, '적립 내역'),
      amount: asNumber(point.amount, '적립 금액'),
      occurredAt,
      expiresAt: asNullableString(point.expiresAt, '적립금 만료 시각'),
    };
  };
  const listBuyerPointPage = async (page = 0, size = 20, requestOptions?: RequestOptions) => {
    const response = asRecord(
      await getAuthenticated(
        `/api/v1/me/points?${buildBuyerPageQuery(page, size, 'occurredAt,desc')}`,
        requestOptions?.signal,
        true,
      ),
      '회원 적립금',
    );
    const result = mapBuyerPage(
      asRecord(response.history, '적립금 내역'),
      '적립금 내역',
      mapBuyerPoint,
    );
    assertBuyerPageRequest(result, page, size, '적립금');
    return result;
  };
  const listAdminClaimsPage = async (
    params: AdminClaimListParams = {},
    requestOptions?: RequestOptions,
  ) => {
    const page = params.page ?? 0;
    const size = params.size ?? 20;
    if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1)
      throw new ApiError('VALIDATION', '페이지 번호와 크기를 확인해 주세요.');
    const query = new URLSearchParams({
      page: String(page),
      size: String(size),
    });
    if (params.type) query.set('type', params.type);
    if (params.status) query.set('status', params.status);
    if (params.orderNo?.trim()) query.set('orderNo', params.orderNo.trim());
    if (params.memberId) query.set('memberId', encodeAdminId(params.memberId, '회원'));
    if (params.sort) query.set('sort', params.sort);
    return mapAdminResponsePage(
      await get(`/api/v1/admin/claims?${query}`, requestOptions?.signal, true),
      '관리자 신청 페이지',
      mapAdminClaim,
    );
  };
  const listAdminCouponsPage = async (
    params: { page?: number; size?: number; sort?: string } = {},
    requestOptions?: RequestOptions,
  ) => {
    const page = params.page ?? 0;
    const size = params.size ?? 20;
    if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1)
      throw new ApiError('VALIDATION', '페이지 번호와 크기를 확인해 주세요.');
    const query = new URLSearchParams({
      page: String(page),
      size: String(size),
    });
    if (params.sort) query.set('sort', params.sort);
    return mapAdminResponsePage(
      await get(`/api/v1/admin/coupons?${query}`, requestOptions?.signal, true),
      '관리자 쿠폰 페이지',
      mapAdminCoupon,
    );
  };
  const listAdminPointsPage = async (
    params: AdminLedgerPageParams = {},
    requestOptions?: RequestOptions,
  ) => {
    const page = params.page ?? 0;
    const size = params.size ?? 20;
    if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1)
      throw new ApiError('VALIDATION', '페이지 번호와 크기를 확인해 주세요.');
    const query = new URLSearchParams({
      page: String(page),
      size: String(size),
    });
    if (params.memberId) query.set('memberId', encodeAdminId(params.memberId, '회원'));
    if (params.sort) query.set('sort', params.sort);
    return mapAdminResponsePage(
      await get(`/api/v1/admin/points?${query}`, requestOptions?.signal, true),
      '관리자 적립금 페이지',
      mapAdminPoint,
    );
  };
  return {
    dashboard: {
      getAdminSummary: async (period, options): Promise<AdminDashboardSummary> => {
        const query = new URLSearchParams({ period });
        const response = await client.request(`/api/v1/admin/dashboard?${query}`, {
          signal: options?.signal,
          requireEnvelope: true,
        });
        return mapAdminDashboardSummary(response, period);
      },
    },
    suppliers: {
      adminList: async (options): Promise<AdminSupplier[]> => {
        const response = await get('/api/v1/admin/suppliers', options?.signal, true);
        if (!Array.isArray(response)) {
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(발주처 목록) 형식이 올바르지 않습니다.',
          );
        }
        return response.map(mapAdminSupplier);
      },
      saveAdmin: async (input, options): Promise<AdminSupplier> => {
        const id = input.id ? encodeAdminId(input.id, '발주처') : null;
        const response = await client.request(
          id ? `/api/v1/admin/suppliers/${id}` : '/api/v1/admin/suppliers',
          {
            method: id ? 'PUT' : 'POST',
            json: toSupplierRequest(input),
            signal: options?.signal,
            requireEnvelope: true,
          },
        );
        return mapAdminSupplier(response);
      },
      deleteAdmin: async (supplierId, options): Promise<void> => {
        await client.request(`/api/v1/admin/suppliers/${encodeAdminId(supplierId, '발주처')}`, {
          method: 'DELETE',
          signal: options?.signal,
          requireEnvelope: true,
        });
      },
    },
    purchaseOrders: {
      getCollection: async (options): Promise<PurchaseSupplierGroup[]> => {
        const response = await get('/api/v1/admin/purchase-orders', options?.signal, true);
        if (!Array.isArray(response)) {
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(발주 묶음 목록) 형식이 올바르지 않습니다.',
          );
        }
        // 묶음 계산은 서버가 합니다. 응답 순서를 그대로 보여 주므로 클라이언트에서 다시 묶지 않습니다.
        return response.map(mapPurchaseSupplierGroup);
      },
      markSent: async (input: PurchaseMarkSentInput, options): Promise<PurchaseMarkSentResult> => {
        if (input.lineKeys.length === 0) {
          throw new ApiError('VALIDATION', '발주 전송할 품목을 선택해 주세요.');
        }
        if (input.lineKeys.length > PURCHASE_MARK_SENT_MAX_LINE_KEYS) {
          throw new ApiError(
            'VALIDATION',
            `발주 전송은 한 번에 ${PURCHASE_MARK_SENT_MAX_LINE_KEYS}개 품목까지 처리할 수 있습니다.`,
          );
        }
        const response = await client.request('/api/v1/admin/purchase-orders/mark-sent', {
          method: 'POST',
          json: {
            supplierId: toAdminNumericId(input.supplierId, '발주처'),
            lineKeys: input.lineKeys.map(toPurchaseLineKeyRequest),
          },
          signal: options?.signal,
          requireEnvelope: true,
        });
        return mapPurchaseMarkSentResult(response);
      },
    },
    products: {
      listCatalog: async (params, options): Promise<PagedResult<ProductListItem>> => {
        const page = mapPagedProducts(
          await get(`/api/v1/products?${buildProductQuery(params)}`, options?.signal),
        );
        return { ...page, items: await withCatalogSalePrices(page.items, options?.signal) };
      },
      getById: notImplemented('products.getById'),
      getDetailById: async (productId, options): Promise<ApiProductDetail> => {
        const encodedProductId = encodeProductId(productId);
        const response = await get(`/api/v1/products/${encodedProductId}`, options?.signal);
        return mapProductDetail(response, productId);
      },
      suggest: async (keyword, options): Promise<ProductSuggestion[]> => {
        const query = new URLSearchParams({ query: keyword });
        const response = await get(`/api/v1/products/suggestions?${query}`, options?.signal);
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(검색 제안) 형식이 올바르지 않습니다.',
          );
        return response.slice(0, 5).map((entry) => {
          const suggestion = asRecord(entry, '검색 제안');
          return {
            productId: asSafeId(suggestion.productId, '상품'),
            name: asString(suggestion.name, '상품명'),
            brand: asNullableString(suggestion.brand, '브랜드') ?? '',
          };
        });
      },
      facets: async (params, options): Promise<ProductFacets> => {
        const query = new URLSearchParams();
        if (params?.categoryId) query.set('categoryId', params.categoryId);
        if (params?.keyword) query.set('query', params.keyword);
        return mapProductFacets(await get(`/api/v1/products/facets?${query}`, options?.signal));
      },
      listReviews: async (productId, params = {}, options) => {
        const query = new URLSearchParams({
          page: String(Math.max(0, (params.page ?? 1) - 1)),
          size: String(params.pageSize ?? 20),
        });
        // photoOnly는 true일 때만 붙입니다. 지정하지 않은 호출의 URL·쿼리는 예전과 같습니다.
        if (params.photoOnly === true) query.set('photoOnly', 'true');
        const page = await get(
          `/api/v1/products/${encodeAdminId(productId, '상품')}/reviews?${query}`,
          options?.signal,
          true,
        );
        return mapBuyerPage(page, '상품 리뷰 페이지', (entry) =>
          mapBuyerProductReview(entry, productId),
        );
      },
      getReviewSummary: async (productId, options): Promise<ProductReviewSummary> => {
        const summary = asRecord(
          await get(
            `/api/v1/products/${encodeAdminId(productId, '상품')}/reviews/summary`,
            options?.signal,
            true,
          ),
          '상품 리뷰 요약',
        );
        const ratings = asRecord(summary.ratingCounts, '별점별 리뷰 수');
        return {
          productId: asSafeId(summary.productId, '상품'),
          averageRating: asNullableNumber(summary.averageRating, '평균 평점'),
          totalCount: asNonNegativeSafeInteger(summary.totalCount, '리뷰 수'),
          ratingCounts: {
            1: asNonNegativeSafeInteger(ratings['1'], '별점 1 리뷰 수'),
            2: asNonNegativeSafeInteger(ratings['2'], '별점 2 리뷰 수'),
            3: asNonNegativeSafeInteger(ratings['3'], '별점 3 리뷰 수'),
            4: asNonNegativeSafeInteger(ratings['4'], '별점 4 리뷰 수'),
            5: asNonNegativeSafeInteger(ratings['5'], '별점 5 리뷰 수'),
          },
          photoReviewCount: asNonNegativeSafeInteger(summary.photoReviewCount, '사진 리뷰 수'),
        };
      },
      adminListReviewsPage: async (params, options): Promise<PagedResult<AdminProductReview>> => {
        const query = buildAdminPageQuery(params);
        query.set('sort', params?.sort ?? 'id,DESC');
        if (params?.productId) query.set('productId', encodeAdminId(params.productId, '상품'));
        if (params?.isVisible !== undefined) query.set('visible', String(params.isVisible));
        if (params?.rating !== undefined) query.set('rating', String(params.rating));
        return mapAdminPage(
          await get(`/api/v1/admin/reviews?${query}`, options?.signal, true),
          '관리자 리뷰 페이지',
          mapAdminProductReview,
        );
      },
      updateReviewAdmin: async (reviewId, update, options): Promise<AdminProductReview> => {
        const body = {
          ...(update.isVisible === undefined ? {} : { visible: update.isVisible }),
          ...(update.adminReply === undefined ? {} : { adminReply: update.adminReply }),
          ...(update.adminMemo === undefined ? {} : { adminMemo: update.adminMemo }),
        };
        const response = await client.request(
          `/api/v1/admin/reviews/${encodeAdminId(reviewId, '리뷰')}`,
          {
            method: 'PATCH',
            json: body,
            signal: options?.signal,
            requireEnvelope: true,
          },
        );
        return mapAdminProductReview(response);
      },
      listQuestions: async (productId, options) => {
        const query = new URLSearchParams({
          page: '0',
          size: '20',
          sort: 'createdAt,desc',
        });
        return mapBuyerPage(
          await getOptionalAuthenticated(
            `/api/v1/products/${encodeAdminId(productId, '상품')}/questions?${query}`,
            options?.signal,
            true,
          ),
          '상품 문의 목록',
          (entry) => mapBuyerProductQuestion(entry, productId),
        );
      },
      createQuestion: async (productId, input, options) => {
        const title = input.title.trim();
        const content = input.content.trim();
        if (!title || title.length > 100 || !content || content.length > 2000)
          throw new ApiError('VALIDATION', '문의 제목과 내용을 확인해 주세요.');
        await requestAuthenticated(
          `/api/v1/products/${encodeAdminId(productId, '상품')}/questions`,
          {
            method: 'POST',
            json: { title, content, isPrivate: input.isPrivate ?? false },
            signal: options?.signal,
            requireEnvelope: true,
            allowVoidEnvelope: true,
          },
        );
      },
      listReviewableItems: async (options) => {
        const response = await getAuthenticated(
          '/api/v1/me/reviewable-items',
          options?.signal,
          true,
        );
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '리뷰 작성 가능 상품 목록 형식이 올바르지 않습니다.',
          );
        return response.map((entry) => {
          const row = asRecord(entry, '리뷰 작성 가능 상품');
          const orderedAt = asString(row.orderedAt, '주문 시각');
          if (Number.isNaN(Date.parse(orderedAt)))
            throw new ApiError('INVALID_RESPONSE', '주문 시각 형식이 올바르지 않습니다.');
          return {
            orderItemId: asPositiveSafeInteger(row.orderItemId, '주문 품목 ID'),
            orderNo: asString(row.orderNo, '주문번호'),
            orderedAt,
            productId: String(asPositiveSafeInteger(row.productId, '상품 ID')),
            productName: asString(row.productName, '상품명'),
            optionLabel: asNullableString(row.optionLabel, '옵션명'),
            imageUrl: asNullableString(row.imageUrl, '상품 이미지'),
          };
        });
      },
      createReview: async (productId, input, options) => {
        if (
          !Number.isSafeInteger(input.orderItemId) ||
          input.orderItemId < 1 ||
          !Number.isInteger(input.rating) ||
          input.rating < 1 ||
          input.rating > 5 ||
          !input.content.trim() ||
          input.content.length > 2000 ||
          (input.imageKeys !== undefined &&
            (input.imageKeys.length > 5 || input.imageKeys.some((key) => !key.trim())))
        )
          throw new ApiError('VALIDATION', '리뷰 내용을 확인해 주세요.');
        await requestAuthenticated(`/api/v1/products/${encodeAdminId(productId, '상품')}/reviews`, {
          method: 'POST',
          json: {
            orderItemId: input.orderItemId,
            rating: input.rating,
            content: input.content.trim(),
            // imageKeys가 없으면 본문에서 생략합니다(사진 없는 리뷰 요청과 같은 본문).
            ...(input.imageKeys === undefined ? {} : { imageKeys: input.imageKeys }),
          },
          signal: options?.signal,
          requireEnvelope: true,
          allowVoidEnvelope: true,
        });
      },
      updateReview: async (productId, reviewId, input, options): Promise<void> => {
        // 생략한 항목은 본문에 싣지 않습니다(서버는 보낸 항목만 바꿉니다).
        if (input.rating === undefined && input.content === undefined)
          throw new ApiError('VALIDATION', '수정할 별점 또는 리뷰 내용을 입력해 주세요.');
        const body: { rating?: number; content?: string } = {};
        if (input.rating !== undefined) {
          if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5)
            throw new ApiError('VALIDATION', '별점은 1~5 사이의 정수로 선택해 주세요.');
          body.rating = input.rating;
        }
        if (input.content !== undefined) {
          const content = input.content.trim();
          if (!content || content.length > 2000)
            throw new ApiError('VALIDATION', '리뷰 내용은 1~2,000자로 입력해 주세요.');
          body.content = content;
        }
        await requestAuthenticated(
          `/api/v1/products/${encodeAdminId(productId, '상품')}/reviews/${encodeAdminId(reviewId, '리뷰')}`,
          {
            method: 'PATCH',
            json: body,
            signal: options?.signal,
            requireEnvelope: true,
            allowVoidEnvelope: true,
          },
        );
      },
      deleteReview: async (productId, reviewId, options): Promise<void> => {
        await requestAuthenticated(
          `/api/v1/products/${encodeAdminId(productId, '상품')}/reviews/${encodeAdminId(reviewId, '리뷰')}`,
          {
            method: 'DELETE',
            signal: options?.signal,
            requireEnvelope: true,
            allowVoidEnvelope: true,
          },
        );
      },
      deleteQuestion: async (productId, questionId, options): Promise<void> => {
        await requestAuthenticated(
          `/api/v1/products/${encodeAdminId(productId, '상품')}/questions/${encodeAdminId(questionId, '상품 문의')}`,
          {
            method: 'DELETE',
            signal: options?.signal,
            requireEnvelope: true,
            allowVoidEnvelope: true,
          },
        );
      },
      reportReview: async (productId, reviewId, input, options): Promise<ReviewReportResponse> =>
        mapReviewReportResponse(
          await requestAuthenticated(
            `/api/v1/products/${encodeAdminId(productId, '상품')}/reviews/${encodeAdminId(reviewId, '리뷰')}/reports`,
            {
              method: 'POST',
              json: {
                reason: input.reason,
                ...(input.detail === undefined ? {} : { detail: input.detail }),
              },
              signal: options?.signal,
              requireEnvelope: true,
            },
          ),
        ),
      adminListQuestionsPage: async (
        params,
        options,
      ): Promise<PagedResult<AdminProductQuestion>> => {
        const query = buildAdminPageQuery(params);
        if (params?.status)
          query.set('status', params.status === 'answered' ? 'ANSWERED' : 'WAITING');
        if (params?.productId) query.set('productId', encodeAdminId(params.productId, '상품'));
        return mapAdminPage(
          await get(`/api/v1/admin/product-questions?${query}`, options?.signal, true),
          '관리자 상품 문의 페이지',
          (item) => mapAdminProductQuestion(item, false),
        );
      },
      adminGetQuestionById: async (questionId, options): Promise<AdminProductQuestion> => {
        const requestedId = encodeAdminId(questionId, '상품 문의');
        const question = mapAdminProductQuestion(
          await get(`/api/v1/admin/product-questions/${requestedId}`, options?.signal, true),
          true,
        );
        if (question.id !== requestedId) {
          throw new ApiError('INVALID_RESPONSE', '상품 문의 응답 ID가 요청한 항목과 다릅니다.');
        }
        return question;
      },
      updateQuestionAdmin: async (questionId, update, options): Promise<AdminProductQuestion> => {
        const body = {
          ...(update.answer === undefined ? {} : { answer: update.answer ?? '' }),
          ...(update.adminMemo === undefined ? {} : { adminMemo: update.adminMemo }),
        };
        return mapAdminProductQuestion(
          await client.request(
            `/api/v1/admin/product-questions/${encodeAdminId(questionId, '상품 문의')}`,
            {
              method: 'PATCH',
              json: body,
              signal: options?.signal,
              requireEnvelope: true,
            },
          ),
          true,
        );
      },
      listRelated: async (productId, params, options): Promise<ProductListItem[]> => {
        const query = new URLSearchParams({
          limit: String(buildProductLimit(params)),
        });
        const response = await get(
          `/api/v1/products/${encodeProductId(productId)}/related?${query}`,
          options?.signal,
        );
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(관련 상품) 형식이 올바르지 않습니다.',
          );
        return withCatalogSalePrices(response.map(mapProductSummary), options?.signal);
      },
      listCatalogRecommended: async (params, options): Promise<ProductListItem[]> => {
        const query = new URLSearchParams({
          limit: String(buildProductLimit(params)),
        });
        const response = await get(`/api/v1/products/recommended?${query}`, options?.signal);
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(추천 상품) 형식이 올바르지 않습니다.',
          );
        return withCatalogSalePrices(response.map(mapProductSummary), options?.signal);
      },
      adminList: notImplemented('products.adminList'),
      adminPage: async (params, options): Promise<PagedResult<AdminProductSummaryResponse>> => {
        const query = buildAdminProductQuery(params);
        const response = asRecord(
          await get(`/api/v1/admin/products?${query}`, options?.signal, true),
          '관리자 상품 페이지',
        );
        if (!Array.isArray(response.content)) {
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(관리자 상품 목록)이 올바르지 않습니다.',
          );
        }
        const page = asNonNegativeSafeInteger(response.page, '상품 페이지 번호');
        return {
          items: response.content.map(mapAdminProductSummary),
          page: page + 1,
          pageSize: asNonNegativeSafeInteger(response.size, '상품 페이지 크기'),
          totalCount: asNonNegativeSafeInteger(response.totalElements, '전체 상품 수'),
        };
      },
      getAdminById: async (productId, options): Promise<AdminProductDetailResponse> =>
        mapAdminProductDetail(
          await get(`/api/v1/admin/products/${encodeProductId(productId)}`, options?.signal, true),
          productId,
        ),
      createAdmin: async (
        input: AdminProductCreateInput,
        options,
      ): Promise<AdminProductDetailResponse> => {
        validateAdminProductWriteInput(input, true);
        const response = await client.request('/api/v1/admin/products', {
          method: 'POST',
          ...adminProductWriteBody(input, options?.imageFiles),
          signal: options?.signal,
          requireEnvelope: true,
        });
        const createdProduct = asRecord(response, '상품 등록');
        return mapAdminProductDetail(response, asSafeId(createdProduct.id, '상품'));
      },
      updateAdmin: async (
        productId: string,
        input: AdminProductUpdateInput,
        options,
      ): Promise<AdminProductDetailResponse> => {
        validateAdminProductWriteInput(input, false);
        return mapAdminProductDetail(
          await client.request(`/api/v1/admin/products/${encodeProductId(productId)}`, {
            method: 'PATCH',
            ...adminProductWriteBody(input, options?.imageFiles),
            signal: options?.signal,
            requireEnvelope: true,
          }),
          productId,
        );
      },
      createAdminSku: async (
        productId,
        input: AdminProductSkuCreateInput,
        options,
      ): Promise<AdminProductDetailResponse> => {
        validateSkuCreateInput(input);
        return mapAdminProductDetail(
          await client.request(`/api/v1/admin/products/${encodeProductId(productId)}/skus`, {
            method: 'POST',
            json: input,
            signal: options?.signal,
            requireEnvelope: true,
          }),
          productId,
        );
      },
      updateAdminSku: async (
        productId,
        skuId,
        input: AdminProductSkuUpdateInput,
        options,
      ): Promise<AdminProductDetailResponse> => {
        validateSkuNameAndPrice(input.optionName, input.price);
        return mapAdminProductDetail(
          await client.request(
            `/api/v1/admin/products/${encodeProductId(productId)}/skus/${encodeProductId(skuId)}`,
            {
              method: 'PATCH',
              json: input,
              signal: options?.signal,
              requireEnvelope: true,
            },
          ),
          productId,
        );
      },
      deactivateAdminSku: async (productId, skuId, options): Promise<AdminProductDetailResponse> =>
        mapAdminProductDetail(
          await client.request(
            `/api/v1/admin/products/${encodeProductId(productId)}/skus/${encodeProductId(skuId)}`,
            {
              method: 'DELETE',
              signal: options?.signal,
              requireEnvelope: true,
            },
          ),
          productId,
        ),
      adjustAdminSkuStock: async (
        productId,
        skuId,
        input: AdminProductStockAdjustmentInput,
        options,
      ): Promise<AdminProductDetailResponse> => {
        validateStockAdjustmentInput(input);
        return mapAdminProductDetail(
          await client.request(
            `/api/v1/admin/products/${encodeProductId(productId)}/skus/${encodeProductId(skuId)}/stock-adjustments`,
            {
              method: 'POST',
              json: input,
              signal: options?.signal,
              requireEnvelope: true,
            },
          ),
          productId,
        );
      },
      saveAdmin: notImplemented('products.saveAdmin'),
      deleteAdmin: async (productId, options): Promise<void> => {
        await client.request(`/api/v1/admin/products/${encodeProductId(productId)}`, {
          method: 'DELETE',
          signal: options?.signal,
          requireEnvelope: true,
          allowVoidEnvelope: true,
        });
      },
    },
    contents: {
      get: async (code, options) => {
        const allowedCodes = new Set(['company', 'terms', 'privacy-policy']);
        if (!allowedCodes.has(code))
          throw new ApiError('VALIDATION', '지원하지 않는 콘텐츠 코드입니다.');
        return mapFixedContent(
          await get(`/api/v1/contents/${encodeURIComponent(code)}`, options?.signal, true),
        );
      },
    },
    adminContents: {
      list: async (options): Promise<FixedContent[]> => {
        const response = await get('/api/v1/admin/contents', options?.signal, true);
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(관리자 콘텐츠 목록) 형식이 올바르지 않습니다.',
          );
        return response
          .map((entry) => mapFixedContent(entry))
          .filter((content) => ADMIN_CONTENT_CODES.includes(content.code));
      },
      get: async (code, options): Promise<FixedContent> => {
        assertAdminContentCode(code);
        return mapFixedContent(
          await get(`/api/v1/admin/contents/${encodeURIComponent(code)}`, options?.signal, true),
        );
      },
      save: async (code, input, options): Promise<FixedContent> => {
        assertAdminContentCode(code);
        const title = input.title.trim();
        if (title.length > ADMIN_CONTENT_TITLE_MAX_LENGTH)
          throw new ApiError('VALIDATION', '제목은 200자 이하로 입력해 주세요.');
        if (input.body.length > ADMIN_CONTENT_BODY_MAX_LENGTH)
          throw new ApiError('VALIDATION', '본문은 100,000자 이하로 입력해 주세요.');
        // 서버는 평문만 받습니다. HTML 태그 사전 거부는 입력 실수를 줄이는 보조 검사일 뿐입니다.
        if (/<\/?[A-Za-z][^>]*>/.test(input.body))
          throw new ApiError(
            'VALIDATION',
            '본문에는 HTML 태그를 넣을 수 없습니다. 평문으로 입력해 주세요.',
          );
        return mapFixedContent(
          await client.request(`/api/v1/admin/contents/${encodeURIComponent(code)}`, {
            method: 'PUT',
            json: { title, body: input.body },
            signal: options?.signal,
            requireEnvelope: true,
          }),
        );
      },
    },
    brands: {
      list: async (options): Promise<BrandSummary[]> => {
        const response = await get('/api/v1/brands', options?.signal);
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(브랜드 목록) 형식이 올바르지 않습니다.',
          );
        return response.map(mapBrand);
      },
      getById: async (brandId, options): Promise<Brand> => {
        // 숫자가 아닌 ID는 서버 호출 없이 NOT_FOUND로 처리해 "다시 시도" 대신 없음 안내를 띄웁니다.
        if (!isSafeNumericId(brandId))
          throw new ApiError('NOT_FOUND', '브랜드를 찾을 수 없습니다.');
        // 브랜드 상세는 익명 공개 API이므로 토큰을 붙이지 않습니다.
        const response = await get(
          `/api/v1/brands/${encodeAdminId(brandId, '브랜드')}`,
          options?.signal,
          true,
        );
        return mapBrandDetail(response);
      },
      // 대표 브랜드는 data가 null일 수 있습니다(설정 없음). 토큰이 있으면 회원으로 처리됩니다.
      featured: async (options): Promise<Brand | null> => {
        // 공개 조회이므로 토큰을 붙이지 않습니다(getPublished와 같은 방식).
        const response = await get('/api/v1/brands/featured', options?.signal, true);
        return response === null ? null : mapBrandDetail(response);
      },
      adminList: async (options): Promise<AdminBrand[]> => {
        const response = await get('/api/v1/admin/brands', options?.signal, true);
        if (!Array.isArray(response)) {
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(브랜드 목록) 형식이 올바르지 않습니다.',
          );
        }
        return response.map(mapAdminBrand);
      },
      saveAdmin: async (input, options): Promise<AdminBrand> => {
        const id = input.id ? encodeAdminId(input.id, '브랜드') : null;
        let existingBrand: ExistingAdminBrandWriteState | null = null;
        if (id) {
          const response = await client.request('/api/v1/admin/brands', {
            signal: options?.signal,
            requireEnvelope: true,
          });
          if (!Array.isArray(response)) {
            throw new ApiError(
              'INVALID_RESPONSE',
              '실제 API 응답(브랜드 목록) 형식이 올바르지 않습니다.',
            );
          }
          const existingEntry = response
            .map((entry) => {
              const rawBrand = asRecord(entry, '관리자 브랜드');
              return { rawBrand, brand: mapAdminBrand(rawBrand) };
            })
            .find(({ brand }) => brand.id === input.id);
          if (!existingEntry) {
            throw new ApiError('NOT_FOUND', '수정할 브랜드를 서버 목록에서 찾지 못했습니다.');
          }
          existingBrand = {
            logoUrl: existingEntry.brand.logoUrl,
            coverImageUrl: existingEntry.brand.coverImageUrl,
            featured: asBoolean(existingEntry.rawBrand.featured, '브랜드 대표 노출 상태'),
          };
        }
        const body = await toBrandRequest(
          client,
          input,
          existingBrand,
          trustedAdminImageUploadUrls,
          options?.signal,
        );
        const response = await client.request(
          id ? `/api/v1/admin/brands/${id}` : '/api/v1/admin/brands',
          {
            method: id ? 'PUT' : 'POST',
            json: body,
            signal: options?.signal,
            requireEnvelope: true,
          },
        );
        return mapAdminBrand(response);
      },
      deleteAdmin: async (brandId, options): Promise<void> => {
        await client.request(`/api/v1/admin/brands/${encodeAdminId(brandId, '브랜드')}`, {
          method: 'DELETE',
          signal: options?.signal,
          requireEnvelope: true,
        });
      },
    },
    search: {
      recommendedKeywords: async (options): Promise<string[]> => {
        const response = await get('/api/v1/search/recommended-keywords', options?.signal);
        if (!Array.isArray(response) || response.some((entry) => typeof entry !== 'string'))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(추천 검색어) 형식이 올바르지 않습니다.',
          );
        return response;
      },
      getAdminRecommendedKeywords: async (options): Promise<string[]> => {
        const response = asRecord(
          await get('/api/v1/admin/search/recommended-keywords', options?.signal, true),
          '관리자 추천 검색어',
        );
        if (
          !Array.isArray(response.keywords) ||
          response.keywords.some((item) => typeof item !== 'string')
        )
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(관리자 추천 검색어) 형식이 올바르지 않습니다.',
          );
        validateRecommendedKeywords(response.keywords);
        return response.keywords;
      },
      saveAdminRecommendedKeywords: async (keywords, options): Promise<string[]> => {
        validateRecommendedKeywords(keywords);
        const response = asRecord(
          await client.request('/api/v1/admin/search/recommended-keywords', {
            method: 'PUT',
            json: { keywords },
            signal: options?.signal,
            requireEnvelope: true,
          }),
          '관리자 추천 검색어',
        );
        if (
          !Array.isArray(response.keywords) ||
          response.keywords.some((item) => typeof item !== 'string')
        )
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(관리자 추천 검색어) 형식이 올바르지 않습니다.',
          );
        validateRecommendedKeywords(response.keywords);
        return response.keywords;
      },
    },
    adminBanners: {
      list: async (options): Promise<AdminBanner[]> => {
        const response = await get('/api/v1/admin/banners', options?.signal, true);
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(관리자 배너) 목록 형식이 올바르지 않습니다.',
          );
        return response.map(mapAdminBanner);
      },
      create: async (input: AdminBannerCreateInput, options): Promise<AdminBanner> => {
        validateBannerInput(input, false);
        return mapAdminBanner(
          await client.request('/api/v1/admin/banners', {
            method: 'POST',
            json: input,
            signal: options?.signal,
            requireEnvelope: true,
          }),
        );
      },
      update: async (bannerId, input: AdminBannerUpdateInput, options): Promise<AdminBanner> => {
        validateBannerInput(input, true);
        return mapAdminBanner(
          await client.request(`/api/v1/admin/banners/${encodeAdminId(bannerId, '배너')}`, {
            method: 'PATCH',
            json: input,
            signal: options?.signal,
            requireEnvelope: true,
          }),
        );
      },
      delete: async (bannerId, options): Promise<void> => {
        await client.request(`/api/v1/admin/banners/${encodeAdminId(bannerId, '배너')}`, {
          method: 'DELETE',
          signal: options?.signal,
          requireEnvelope: true,
        });
      },
    },
    reviewReports: {
      adminListPage: async (
        params?: AdminReviewReportListParams,
        options?: RequestOptions,
      ): Promise<PagedResult<AdminReviewReportResponse>> => {
        const query = buildAdminPageQuery(params);
        if (params?.status) query.set('status', params.status);
        if (params?.sort) query.set('sort', params.sort);
        return mapAdminPage(
          await get(`/api/v1/admin/review-reports?${query}`, options?.signal, true),
          '관리자 리뷰 신고 페이지',
          mapAdminReviewReport,
        );
      },
      adminUpdate: async (reportId, update, options): Promise<AdminReviewReportResponse> => {
        // 보낸 항목만 본문에 싣습니다(서버는 보낸 항목만 바꿉니다).
        const body: Partial<AdminReviewReportUpdate> = {
          ...(update.status === undefined ? {} : { status: update.status }),
          ...(update.adminMemo === undefined ? {} : { adminMemo: update.adminMemo }),
        };
        if (Object.keys(body).length === 0)
          throw new ApiError('VALIDATION', '변경할 처리 상태 또는 관리자 메모를 입력해 주세요.');
        return mapAdminReviewReport(
          await client.request(
            `/api/v1/admin/review-reports/${encodeAdminId(reportId, '리뷰 신고')}`,
            {
              method: 'PATCH',
              json: body,
              signal: options?.signal,
              requireEnvelope: true,
            },
          ),
        );
      },
    },
    adminUploads: {
      uploadImage: async (file, options): Promise<string> => {
        validateAdminUploadFile(file);
        const form = new FormData();
        form.append('file', file, file.name);
        const uploaded = asRecord(
          await client.request('/api/v1/uploads', {
            method: 'POST',
            body: form,
            signal: options?.signal,
            requireEnvelope: true,
          }),
          '배너 이미지 업로드',
        );
        const imageUrl = asImageUrl(uploaded.url, '업로드 이미지 주소');
        trustedAdminImageUploadUrls.add(imageUrl);
        return imageUrl;
      },
      // 주의: presigned 두 경로는 관리자 토큰 자동 첨부 대상이 아닙니다(Proxy 허용 목록 밖).
      // Swagger에 인증 요구가 명시되지 않아 토큰을 추정해 붙이지 않았습니다. 확인 필요.
      getPresignedUrl: async (input: PresignedUrlRequest, options) => {
        if (
          input.contentType.trim() === '' ||
          !Number.isSafeInteger(input.contentLength) ||
          input.contentLength < 0
        )
          throw new ApiError('VALIDATION', '업로드할 파일 형식과 크기를 확인해 주세요.');
        return mapPresignedUrlResponse(
          await client.request('/api/v1/uploads/presigned-url', {
            method: 'POST',
            json: { contentType: input.contentType, contentLength: input.contentLength },
            signal: options?.signal,
            requireEnvelope: true,
          }),
        );
      },
      completePresignedUpload: async (fileKey, options): Promise<string> => {
        if (fileKey.trim() === '') throw new ApiError('VALIDATION', '파일 키가 없습니다.');
        const completed = asRecord(
          await client.request('/api/v1/uploads/complete', {
            method: 'POST',
            json: { fileKey },
            signal: options?.signal,
            requireEnvelope: true,
          }),
          '업로드 완료 응답',
        );
        return asImageUrl(completed.url, '업로드 이미지 주소');
      },
    },
    checkout: {
      getOptions: async (options): Promise<CheckoutOptions> =>
        mapCheckoutOptions(await get('/api/v1/checkout/options', options?.signal, true)),
      preview: async (input, options) =>
        mapOrderPreview(
          await requestAuthenticated('/api/v1/orders/preview', {
            method: 'POST',
            json: input,
            signal: options?.signal,
            requireEnvelope: true,
          }),
        ),
    },
    cart: {
      get: async (options) =>
        mapServerCart(await getAuthenticated('/api/v1/cart', options?.signal, true)),
      add: async (input: CartItemInput, options) =>
        mapServerCart(
          await requestAuthenticated('/api/v1/cart/items', {
            method: 'POST',
            json: input,
            signal: options?.signal,
            requireEnvelope: true,
          }),
        ),
      update: async (skuId: number, input: CartItemUpdateInput, options) =>
        mapServerCart(
          await requestAuthenticated(`/api/v1/cart/items/${encodeURIComponent(String(skuId))}`, {
            method: 'PATCH',
            json: input,
            signal: options?.signal,
            requireEnvelope: true,
          }),
        ),
      delete: async (skuId: number, options) =>
        mapServerCart(
          await requestAuthenticated(`/api/v1/cart/items/${encodeURIComponent(String(skuId))}`, {
            method: 'DELETE',
            signal: options?.signal,
            requireEnvelope: true,
          }),
        ),
    },
    wishlist: {
      listProductIds: async (requestOptions) =>
        mapWishlistProductIds(
          await getAuthenticated('/api/v1/me/wishlist/product-ids', requestOptions?.signal, true),
        ),
      list: async (page = 0, size = 20, requestOptions) => {
        const result = mapBuyerPage(
          await getAuthenticated(
            `/api/v1/me/wishlist?${buildBuyerPageQuery(page, size)}`,
            requestOptions?.signal,
            true,
          ),
          '찜 목록',
          mapWishlistItem,
        );
        assertBuyerPageRequest(result, page, size, '찜 목록');
        const products = await withCatalogSalePrices(
          result.items.map((item) => item.product),
          requestOptions?.signal,
        );
        return {
          ...result,
          items: result.items.map((item, index) => ({
            ...item,
            product: products[index] ?? item.product,
          })),
        };
      },
      add: async (productId, requestOptions) => {
        await requestAuthenticated(`/api/v1/me/wishlist/${encodeAdminId(productId, '상품')}`, {
          method: 'PUT',
          signal: requestOptions?.signal,
          requireEnvelope: true,
          allowVoidEnvelope: true,
        });
      },
      remove: async (productId, requestOptions) => {
        await requestAuthenticated(`/api/v1/me/wishlist/${encodeAdminId(productId, '상품')}`, {
          method: 'DELETE',
          signal: requestOptions?.signal,
          requireEnvelope: true,
          allowVoidEnvelope: true,
        });
      },
    },
    shippingPolicy: {
      get: async (requestOptions): Promise<ShippingPolicy> => {
        const response = asRecord(
          await get('/api/v1/shipping-policy', requestOptions?.signal, true),
          '배송비 정책',
        );
        const freeShippingThreshold = asNullableNumber(
          response.freeShippingThreshold,
          '무료배송 기준',
        );
        const updatedAt = asNullableString(response.updatedAt, '배송 정책 변경 시각');
        if (updatedAt !== null && Number.isNaN(Date.parse(updatedAt)))
          throw new ApiError('INVALID_RESPONSE', '배송 정책 변경 시각 형식이 올바르지 않습니다.');
        return {
          shippingFee: asNonNegativeSafeInteger(response.shippingFee, '기본 배송비'),
          freeShippingThreshold,
          updatedAt,
        };
      },
      getRemoteArea: async (zipCode, options) => {
        if (!/^\d{5}$/.test(zipCode))
          throw orderValidationError('zipCode', '우편번호는 숫자 5자리여야 합니다.');
        const response = asRecord(
          await get(
            `/api/v1/shipping-policy/remote-area?zipCode=${encodeURIComponent(zipCode)}`,
            options?.signal,
            true,
          ),
          '도서산간 배송 정책',
        );
        const area = asString(response.area, '배송 지역');
        if (area !== 'NONE' && area !== 'JEJU' && area !== 'ISLAND')
          throw new ApiError('INVALID_RESPONSE', '배송 지역 형식이 올바르지 않습니다.');
        return {
          zipCode: asString(response.zipCode, '우편번호'),
          area,
          extraFee: asNonNegativeSafeInteger(response.extraFee, '추가 배송비'),
        };
      },
      adminGet: async (requestOptions): Promise<AdminShippingPolicy> => {
        const value = asRecord(
          await get('/api/v1/admin/shipping-policy', requestOptions?.signal, true),
          '배송 정책',
        );
        const updatedAt = asNullableString(value.updatedAt, '정책 변경 시각');
        return {
          shippingFee: asNonNegativeSafeInteger(value.shippingFee, '기본 배송비'),
          freeShippingThreshold: asNullableNumber(value.freeShippingThreshold, '무료배송 기준'),
          remoteAreaFeeEnabled: asBoolean(value.remoteAreaFeeEnabled, '지역 추가 배송비 설정'),
          jejuExtraFee: asNonNegativeSafeInteger(value.jejuExtraFee, '제주 추가 배송비'),
          islandExtraFee: asNonNegativeSafeInteger(value.islandExtraFee, '도서산간 추가 배송비'),
          islandZipRanges: asString(value.islandZipRanges, '도서산간 우편번호'),
          returnShippingFee: asNonNegativeSafeInteger(value.returnShippingFee, '반품 배송비'),
          exchangeShippingFee: asNonNegativeSafeInteger(value.exchangeShippingFee, '교환 배송비'),
          combineReturnShipping: asBoolean(value.combineReturnShipping, '반품 합산 설정'),
          updatedAt,
        };
      },
      saveAdmin: async (input, requestOptions): Promise<AdminShippingPolicy> => {
        const body = {
          shippingFee: input.shippingFee,
          freeShippingThreshold: input.freeShippingThreshold,
          remoteAreaFeeEnabled: input.remoteAreaFeeEnabled,
          jejuExtraFee: input.jejuExtraFee,
          islandExtraFee: input.islandExtraFee,
          islandZipRanges: input.islandZipRanges,
          returnShippingFee: input.returnShippingFee,
          exchangeShippingFee: input.exchangeShippingFee,
          combineReturnShipping: input.combineReturnShipping,
        };
        const value = asRecord(
          await client.request('/api/v1/admin/shipping-policy', {
            method: 'PUT',
            json: body,
            signal: requestOptions?.signal,
            requireEnvelope: true,
          }),
          '배송 정책',
        );
        const updatedAt = asNullableString(value.updatedAt, '정책 변경 시각');
        return {
          ...body,
          shippingFee: asNonNegativeSafeInteger(value.shippingFee, '기본 배송비'),
          freeShippingThreshold: asNullableNumber(value.freeShippingThreshold, '무료배송 기준'),
          remoteAreaFeeEnabled: asBoolean(value.remoteAreaFeeEnabled, '지역 추가 배송비 설정'),
          jejuExtraFee: asNonNegativeSafeInteger(value.jejuExtraFee, '제주 추가 배송비'),
          islandExtraFee: asNonNegativeSafeInteger(value.islandExtraFee, '도서산간 추가 배송비'),
          returnShippingFee: asNonNegativeSafeInteger(value.returnShippingFee, '반품 배송비'),
          exchangeShippingFee: asNonNegativeSafeInteger(value.exchangeShippingFee, '교환 배송비'),
          combineReturnShipping: asBoolean(value.combineReturnShipping, '반품 합산 설정'),
          updatedAt,
        };
      },
    },
    settings: {
      getAdmin: notImplemented('settings.getAdmin'),
      saveAdmin: notImplemented('settings.saveAdmin'),
    },
    categories: {
      list: async (options): Promise<Category[]> => {
        const response = await get('/api/v1/categories', options?.signal);
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(카테고리 목록) 형식이 올바르지 않습니다.',
          );
        return response.map(mapCategory);
      },
      adminList: async (options): Promise<Category[]> => {
        const response = await get('/api/v1/admin/categories', options?.signal, true);
        if (!Array.isArray(response)) {
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(관리자 카테고리 목록) 형식이 올바르지 않습니다.',
          );
        }
        return response.map(mapAdminCategory);
      },
    },
    home: {
      getContent: async (options): Promise<HomeContent> => {
        const home = mapHomeContent(await get('/api/v1/home', options?.signal, true));
        const featuredCount = home.featuredProducts.length;
        const products = await withCatalogSalePrices(
          [...home.featuredProducts, ...home.newProducts],
          options?.signal,
        );
        return {
          ...home,
          featuredProducts: products.slice(0, featuredCount),
          newProducts: products.slice(featuredCount),
        };
      },
      getAdminContent: async (options): Promise<AdminHomeContentInput> =>
        mapAdminHomeLayout(await get('/api/v1/admin/home', options?.signal, true)),
      saveAdminContent: async (input, options): Promise<AdminHomeContentInput> => {
        const body = serializeAdminHomeLayout(input);
        mapAdminHomeLayout(body);
        const response = await client.request('/api/v1/admin/home', {
          method: 'PUT',
          json: body,
          signal: options?.signal,
          requireEnvelope: true,
        });
        return mapAdminHomeLayout(response);
      },
    },
    company: {
      getInfo: async (options) =>
        mapCompanyInfo(await get('/api/v1/company', options?.signal, true)),
      getAdminInfo: async (options) => {
        const response = await get('/api/v1/admin/company', options?.signal, true);
        return response === null ? null : mapCompanyInfo(response);
      },
      saveAdminInfo: async (input, options) => {
        return mapCompanyInfo(
          await client.request('/api/v1/admin/company', {
            method: 'PUT',
            json: {
              companyName: input.companyName,
              representative: input.representative,
              businessRegistrationNumber: input.businessRegistrationNumber,
              mailOrderSalesNumber: input.mailOrderSalesNumber,
              address: input.address,
              email: input.email,
              privacyOfficer: input.privacyOfficer,
              customerCenterPhone: input.customerCenterPhone,
              customerCenterHours: input.customerCenterHours,
              ...(input.customerCenterTel === undefined
                ? {}
                : {
                    customerCenterTel: input.customerCenterTel?.trim() || null,
                  }),
              ...(input.quoteEmail === undefined
                ? {}
                : { quoteEmail: input.quoteEmail?.trim() || null }),
            },
            signal: options?.signal,
            requireEnvelope: true,
          }),
        );
      },
    },
    legalDocuments: {
      listVersions: async (documentId, options) => {
        assertLegalDocumentId(documentId);
        return mapResponseArray(
          await get(
            `/api/v1/legal-documents/${encodeURIComponent(documentId)}/versions`,
            options?.signal,
            true,
          ),
          '공개 문서 버전 목록',
          mapLegalDocumentVersion,
        );
      },
      adminListVersions: async (documentId, options) => {
        assertLegalDocumentId(documentId);
        return mapResponseArray(
          await get(
            `/api/v1/admin/legal-documents/${encodeURIComponent(documentId)}/versions`,
            options?.signal,
            true,
          ),
          '관리자 문서 버전 목록',
          (item) => mapAdminLegalDocumentVersion(item, documentId),
        );
      },
      getPublished: async (documentId, options) =>
        mapPublishedLegalDocument(
          await get(
            `/api/v1/legal-documents/${encodeURIComponent(documentId)}`,
            options?.signal,
            true,
          ),
          documentId,
        ),
      adminList: async (options) => {
        const response = await get('/api/v1/admin/legal-documents', options?.signal, true);
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(관리자 문서 목록) 형식이 올바르지 않습니다.',
          );
        return response.map(mapAdminLegalDocument);
      },
      saveAdmin: async (input, options) =>
        mapAdminLegalDocument(
          await client.request(`/api/v1/admin/legal-documents/${encodeURIComponent(input.id)}`, {
            method: 'PUT',
            json: {
              version: input.version,
              title: input.title,
              body: input.body,
              effectiveAt: input.effectiveAt.slice(0, 10),
              published: input.isPublished,
            },
            signal: options?.signal,
            requireEnvelope: true,
          }),
        ),
    },
    adminOrders: {
      list: async (params, options) => {
        const query = new URLSearchParams({
          page: String(params.page),
          size: String(params.size),
          sort: 'id,DESC',
        });
        if (params.status) query.set('status', params.status);
        if (params.memberId) query.set('memberId', encodeAdminId(params.memberId, '회원'));
        if (params.orderNo?.trim()) query.set('orderNo', params.orderNo.trim());
        return mapAdminApiPage(
          await get(`/api/v1/admin/orders?${query}`, options?.signal, true),
          '관리자 주문 목록',
          mapAdminOrderSummary,
        );
      },
      getById: async (id, options) =>
        mapAdminOrderDetail(
          await get(`/api/v1/admin/orders/${encodeAdminId(id, '주문')}`, options?.signal, true),
        ),
      update: async (id, update, options) => {
        const body = toAdminOrderUpdateRequest(update);
        return mapAdminOrderDetail(
          await client.request(`/api/v1/admin/orders/${encodeAdminId(id, '주문')}`, {
            method: 'PATCH',
            json: body,
            signal: options?.signal,
            requireEnvelope: true,
          }),
        );
      },
      cancel: async (orderId, input: AdminOrderCancelInput, options) => {
        const reason = input.reason.trim();
        if (!reason) throw new ApiError('VALIDATION', '취소 사유를 입력해 주세요.');
        if (reason.length > 200)
          throw new ApiError('VALIDATION', '취소 사유는 200자 이하로 입력해 주세요.');
        // 금액·환불 가능 여부는 서버가 판단합니다. refundAccount는 가상계좌 입금 완료 주문에만 필요합니다.
        const body: JsonRecord = { reason };
        // 구매자 경로와 같은 검증·허용 필드 정리를 거칩니다(fetch 전에 거절).
        if (input.refundAccount !== undefined)
          body.refundAccount = toRefundAccountRequest(input.refundAccount);
        const result = await client.requestWithStatus(
          `/api/v1/admin/orders/${encodeAdminId(orderId, '주문')}/cancel`,
          {
            method: 'POST',
            json: body,
            signal: options?.signal,
            requireEnvelope: true,
          },
        );
        // 202는 서버가 취소 결과를 아직 확정하지 못한 상태입니다. 성공으로 보지 않고 확인 대기 오류로 돌려줍니다.
        if (result.status === 202)
          throw new ApiError('HTTP', '주문 취소 결과 확인이 필요합니다.', {
            status: 202,
            serverCode: 'CANCEL_PENDING_CONFIRMATION',
          });
        // 200~299 중 202를 뺀 성공 응답(200·201·204 등)은 취소 완료로 매핑합니다.
        if (result.status < 200 || result.status > 299)
          throw new ApiError('INVALID_RESPONSE', '주문 취소 응답 상태가 올바르지 않습니다.', {
            status: result.status,
          });
        return mapAdminOrderDetail(result.data);
      },
    },
    orders: {
      adminList: notImplemented('orders.adminList'),
      adminGetById: notImplemented('orders.adminGetById'),
      updateAdmin: notImplemented('orders.updateAdmin'),
      listByMember: async (_memberId, options) =>
        (await listBuyerDetailsPage(0, 20, options)).items,
      listBuyerDetailsPage,
      getById: async (orderId, options) =>
        mapBuyerDetailToOrder(
          await mapBuyerOrderDetail(
            await getAuthenticated(buildBuyerOrderPath(orderId), options?.signal, true),
          ),
        ),
      create: async (input: CreateOrderInput, options): Promise<OrderReceipt> => {
        // 키·items·배송지 검증은 모두 fetch 전에 끝냅니다. 실패하면 서버 호출 0회입니다.
        const idempotencyKey = input.idempotencyKey;
        if (typeof idempotencyKey !== 'string' || idempotencyKey.trim() === '')
          throw orderValidationError('idempotencyKey', '주문 재시도 키가 없어 주문할 수 없습니다.');
        const body = buildOrderCreateRequestBody(input);
        // Idempotency-Key를 같은 요청에 직접 싣기 위해 client.request를 씁니다(401 재시도 시 같은 키 재사용).
        // 401 재시도 시 같은 클로저가 다시 실행되므로 같은 키가 전송됩니다. 자동 재시도는 하지 않습니다.
        const created = await requestWithAuthorization(async (authorization) => {
          const response = await client.request('/api/v1/orders', {
            method: 'POST',
            json: body,
            headers: {
              Authorization: authorization,
              'Idempotency-Key': idempotencyKey,
            },
            credentials: 'omit',
            requireEnvelope: true,
            signal: options?.signal,
          });
          try {
            return mapOrderCreateResponse(response);
          } catch {
            // 201 뒤 응답 형식이 어긋난 경우입니다. 접수 여부를 확인할 수 없음을 표식으로 남깁니다.
            throw new ApiError('INVALID_RESPONSE', '주문 접수 응답을 확인할 수 없습니다.', {
              serverCode: ORDER_ACCEPTED_UNVERIFIED_CODE,
            });
          }
        }, options?.signal);

        // 201 응답이 주문 성공의 기준입니다. 상세 조회는 금액 내역 표시용이므로 실패해도 주문을 실패로 바꾸지 않습니다.
        let amountBreakdown: {
          productTotal: number;
          discountTotal: number;
          shippingFee: number;
        } | null = null;
        try {
          const detail = mapBuyerOrderDetail(
            await getAuthenticated(buildBuyerOrderPath(created.orderNo), options?.signal, true),
          );
          if (detail.orderNo === created.orderNo && detail.totalAmount === created.amount) {
            amountBreakdown = {
              productTotal: detail.itemAmount,
              discountTotal: detail.discountAmount,
              shippingFee: detail.shippingFee,
            };
          }
        } catch {
          // 상세 조회 실패는 금액 내역만 비웁니다. 응답 본문과 오류 내용은 기록하지 않습니다.
        }

        return {
          orderNumber: created.orderNo,
          paymentTotal: created.amount,
          expiresAt: created.expiresAt,
          pointsUsed: 0,
          ...(amountBreakdown ?? {}),
        };
      },
      createFromCheckout: async (
        input: ServerOrderCreateInput,
        idempotencyKey: string,
        options,
      ): Promise<OrderReceipt> => {
        if (
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            idempotencyKey,
          )
        )
          throw orderValidationError('idempotencyKey', '주문 재시도 키는 UUID 형식이어야 합니다.');
        const response = await requestWithAuthorization(
          (authorization) =>
            client.request('/api/v1/orders', {
              method: 'POST',
              json: input,
              headers: {
                Authorization: authorization,
                'Idempotency-Key': idempotencyKey,
              },
              credentials: 'omit',
              requireEnvelope: true,
              signal: options?.signal,
            }),
          options?.signal,
        );
        const created = mapOrderCreateResponse(response);
        return {
          orderNumber: created.orderNo,
          paymentTotal: created.amount,
          expiresAt: created.expiresAt,
          pointsUsed: input.pointsToUse ?? 0,
        };
      },
      listBuyerSummaries: async (page = 0, options) => {
        const query = buildBuyerPageQuery(page, 20);
        const result = mapBuyerPage(
          await getAuthenticated(`/api/v1/orders?${query}`, options?.signal, true),
          '구매자 주문 목록',
          mapBuyerOrderSummary,
        );
        assertBuyerPageRequest(result, page, 20, '주문');
        return result;
      },
      getBuyerTracking: async (orderNo, options) =>
        mapBuyerOrderTracking(
          await getAuthenticated(buildBuyerOrderPath(orderNo, '/tracking'), options?.signal, true),
        ),
      getBuyerDetail: async (orderNo, options) =>
        mapBuyerOrderDetail(
          await getAuthenticated(buildBuyerOrderPath(orderNo), options?.signal, true),
        ),
      cancelBuyerOrder: async (orderNo, options) =>
        mapBuyerOrderDetail(
          await requestAuthenticated(buildBuyerOrderPath(orderNo, '/cancel'), {
            method: 'POST',
            signal: options?.signal,
            requireEnvelope: true,
          }),
        ),
      cancelBuyerOrderWithRefundAccount: async (orderNo, account, options) =>
        mapBuyerOrderDetail(
          await requestAuthenticated(buildBuyerOrderPath(orderNo, '/cancel'), {
            method: 'POST',
            json: { refundAccount: toRefundAccountRequest(account) },
            signal: options?.signal,
            requireEnvelope: true,
          }),
        ),
      listRefundBanks: async (options) => {
        const result = await get('/api/v1/refund-banks', options?.signal, true);
        if (!Array.isArray(result))
          throw new ApiError('INVALID_RESPONSE', '환불 은행 목록 형식이 올바르지 않습니다.');
        return result.map((entry) => {
          const bank = asRecord(entry, '환불 은행');
          return {
            code: asString(bank.code, '은행 코드'),
            name: asString(bank.name, '은행 이름'),
          };
        });
      },
      verifyRefundAccount: async (orderNo, account, options) => {
        const result = asRecord(
          await requestAuthenticated(buildBuyerOrderPath(orderNo, '/refund-account/verify'), {
            method: 'POST',
            json: toRefundAccountRequest(account),
            signal: options?.signal,
            requireEnvelope: true,
          }),
          '환불 계좌 확인',
        );
        return asBoolean(result.valid, '환불 계좌 확인 결과');
      },
    },
    claims: {
      adminList: async (options) => (await listAdminClaimsPage({}, options)).content,
      adminListPage: listAdminClaimsPage,
      adminGetById: async (claimId, options) =>
        mapAdminClaim(
          await get(
            `/api/v1/admin/claims/${encodeAdminId(claimId, '신청')}`,
            options?.signal,
            true,
          ),
        ),
      getAdminRefundPreview: async (claimId, buyerPaysShipping = true, options) => {
        const value = asRecord(
          await get(
            `/api/v1/admin/claims/${encodeAdminId(claimId, '신청')}/refund-preview?buyerPaysShipping=${String(buyerPaysShipping)}`,
            options?.signal,
            true,
          ),
          '환불 미리보기',
        );
        return {
          refundAmount: asNonNegativeSafeInteger(value.refundAmount, '환불 금액'),
          refundPoints: asNonNegativeSafeInteger(value.refundPoints, '환불 적립금'),
          pointsShare: asNonNegativeSafeInteger(value.pointsShare, '적립금 배분'),
          couponDiscountShare: asNonNegativeSafeInteger(
            value.couponDiscountShare,
            '쿠폰 할인 배분',
          ),
          returnShippingFee: asNonNegativeSafeInteger(value.returnShippingFee, '반품 배송비'),
          shippingFeeRefund: asNonNegativeSafeInteger(value.shippingFeeRefund, '배송비 환불'),
          couponRestored: asBoolean(value.couponRestored, '쿠폰 복원 여부'),
          refundAccountRequired: asBoolean(value.refundAccountRequired, '환불 계좌 필요 여부'),
          refundAccountSaved: asBoolean(value.refundAccountSaved, '환불 계좌 저장 여부'),
        };
      },
      updateAdmin: async (claimId, update, options) => {
        const body: JsonRecord = {};
        if (update.status !== undefined)
          body.status =
            update.status === 'processing'
              ? 'PROCESSING'
              : update.status === 'rejected'
                ? 'REJECTED'
                : (() => {
                    throw new ApiError('VALIDATION', '지원하지 않는 신청 상태입니다.');
                  })();
        for (const field of [
          'adminMemo',
          'returnCourier',
          'returnTrackingNumber',
          'exchangeCourier',
          'exchangeTrackingNumber',
        ] as const)
          if (update[field] !== undefined) body[field] = update[field];
        return mapAdminClaim(
          await client.request(`/api/v1/admin/claims/${encodeAdminId(claimId, '신청')}`, {
            method: 'PATCH',
            json: body,
            signal: options?.signal,
            requireEnvelope: true,
          }),
        );
      },
      completeAdmin: async (claimId, input, options) => {
        const encodedClaimId = encodeAdminId(claimId, '신청');
        const currentClaim = mapAdminClaim(
          await get(`/api/v1/admin/claims/${encodedClaimId}`, options?.signal, true),
        );
        if (input.claimType !== currentClaim.type)
          throw new ApiError(
            'VALIDATION',
            '신청 유형이 서버 응답과 일치하지 않습니다. 다시 확인해 주세요.',
          );
        const body: JsonRecord = {};
        if (input.reason !== undefined) body.reason = input.reason;
        if (input.buyerPaysShipping !== undefined) body.buyerPaysShipping = input.buyerPaysShipping;
        if (input.restock !== undefined) body.restock = input.restock;
        if (input.refundAccount) body.refundAccount = toRefundAccountRequest(input.refundAccount);
        const result = await client.requestWithStatus(
          `/api/v1/admin/claims/${encodedClaimId}/complete`,
          {
            method: 'POST',
            json: body,
            signal: options?.signal,
            requireEnvelope: true,
          },
        );
        if (result.status === 202) {
          if (input.claimType === 'cancel')
            throw new ApiError('HTTP', '취소 처리 결과 확인이 필요합니다.', {
              status: 202,
              serverCode: 'CANCEL_PENDING_CONFIRMATION',
            });
          throw new ApiError('HTTP', '클레임 처리 결과 확인이 필요합니다.', {
            status: 202,
            serverCode: 'CLAIM_COMPLETION_PENDING',
          });
        }
        try {
          return mapAdminClaim(result.data);
        } catch {
          throw new ApiError('INVALID_RESPONSE', '처리 접수 여부를 확인할 수 없습니다.', {
            serverCode: 'CLAIM_COMPLETION_UNVERIFIED',
          });
        }
      },
      submit: notImplemented('claims.submit'),
      completeOrderCancellation: notImplemented('claims.completeOrderCancellation'),
      listByMember: async (_memberId, options) => (await listBuyerClaimPage(0, 20, options)).items,
      listBuyerPage: listBuyerClaimPage,
      getBuyerById: getBuyerClaimById,
      submitBuyer: async (orderNo, input, refundAccount, options) => {
        const type =
          input.type === 'cancel' ? 'CANCEL' : input.type === 'return' ? 'RETURN' : 'EXCHANGE';
        const body: JsonRecord = {
          type,
          reason: input.reason.trim(),
          description: input.description.trim(),
        };
        if (type !== 'CANCEL') {
          if (!input.items.length || input.items.some((item) => !item.orderItemId))
            throw new ApiError('VALIDATION', '주문 품목을 확인하지 못해 신청할 수 없습니다.');
          if (!input.returnMethod || !input.returnAddress)
            throw new ApiError('VALIDATION', '회수 방법과 회수지를 입력해 주세요.');
          body.items = input.items.map((item) => ({
            orderItemId: Number(item.orderItemId),
            quantity: item.quantity,
          }));
          body.returnMethod = input.returnMethod === 'pickup' ? 'PICKUP' : 'DIRECT';
          body.returnAddress = {
            recipient: input.returnAddress.recipientName,
            recipientPhone: input.returnAddress.phone,
            zipCode: input.returnAddress.postalCode,
            address: input.returnAddress.address1,
            addressDetail: input.returnAddress.address2 || null,
          };
        }
        if (input.attachments?.length)
          body.attachments = input.attachments.map((attachment) => ({
            fileName: attachment.fileName,
            mimeType: attachment.mimeType,
            sizeBytes: attachment.sizeBytes,
            ...(attachment.fileKey ? { fileKey: attachment.fileKey } : {}),
          }));
        if (refundAccount) body.refundAccount = toRefundAccountRequest(refundAccount);
        const response = await requestAuthenticated(buildBuyerOrderPath(orderNo, '/claims'), {
          method: 'POST',
          json: body,
          signal: options?.signal,
          requireEnvelope: true,
        });
        try {
          return mapBuyerClaim(response);
        } catch {
          throw new ApiError('INVALID_RESPONSE', '신청 접수 여부를 확인할 수 없습니다.', {
            serverCode: 'CLAIM_ACCEPTED_UNVERIFIED',
          });
        }
      },
      withdrawBuyer: async (claimId, options) => {
        await requestAuthenticated(`/api/v1/me/claims/${encodeAdminId(claimId, '신청')}/withdraw`, {
          method: 'POST',
          signal: options?.signal,
          requireEnvelope: true,
          allowVoidEnvelope: true,
        });
      },
      submitReturnInvoice: async (claimId, input, options) => {
        const courier = input.courier.trim();
        const trackingNumber = input.trackingNumber.trim();
        if (!courier || !trackingNumber || courier.length > 50 || trackingNumber.length > 50)
          throw new ApiError('VALIDATION', '택배사와 운송장 번호를 입력해 주세요.');
        await requestAuthenticated(
          `/api/v1/me/claims/${encodeAdminId(claimId, '신청')}/return-invoice`,
          {
            method: 'PUT',
            json: { courier, trackingNumber },
            signal: options?.signal,
            requireEnvelope: true,
            allowVoidEnvelope: true,
          },
        );
      },
    },
    coupons: {
      listCheckoutAvailable: async (options) => {
        const response = await getAuthenticated(
          '/api/v1/me/coupons?status=AVAILABLE',
          options?.signal,
          true,
        );
        if (!Array.isArray(response))
          throw new ApiError('INVALID_RESPONSE', '보유 쿠폰 목록 형식이 올바르지 않습니다.');
        return mapListSkippingInvalid(response, mapCheckoutCoupon);
      },
      list: async (options) => {
        const result = await getAuthenticated(
          '/api/v1/me/coupons?status=AVAILABLE',
          options?.signal,
          true,
        );
        if (!Array.isArray(result))
          throw new ApiError('INVALID_RESPONSE', '쿠폰 목록 형식이 올바르지 않습니다.');
        return mapListSkippingInvalid(result, mapMemberCoupon);
      },
      historyList: async (options) => {
        const result = await getAuthenticated('/api/v1/me/coupons', options?.signal, true);
        if (!Array.isArray(result))
          throw new ApiError('INVALID_RESPONSE', '쿠폰 목록 형식이 올바르지 않습니다.');
        return mapListSkippingInvalid(result, mapMemberCoupon);
      },
      availableList: async (options) => {
        const result = await getAuthenticated('/api/v1/me/coupons/offers', options?.signal, true);
        if (!Array.isArray(result))
          throw new ApiError('INVALID_RESPONSE', '쿠폰 제안 목록 형식이 올바르지 않습니다.');
        return mapListSkippingInvalid(result, mapCouponOffer);
      },
      acquire: async (couponId, options) =>
        mapMemberCoupon(
          await requestAuthenticated(
            `/api/v1/me/coupons/${encodeAdminId(couponId, '쿠폰')}/download`,
            { method: 'POST', signal: options?.signal, requireEnvelope: true },
          ),
        ),
      redeemCode: async (code, options) =>
        mapMemberCoupon(
          await requestAuthenticated('/api/v1/me/coupons/redeem', {
            method: 'POST',
            json: { code },
            signal: options?.signal,
            requireEnvelope: true,
          }),
        ),
      adminList: async (options) => (await listAdminCouponsPage({}, options)).content,
      adminListPage: listAdminCouponsPage,
      saveAdmin: async (input, options) => {
        if (
          ('target' in input && input.target !== 'all') ||
          ('productScope' in input && input.productScope !== 'all') ||
          ('allowStacking' in input && input.allowStacking !== false)
        )
          throw new ApiError(
            'VALIDATION',
            '쿠폰 대상·상품 범위·중복 사용은 Swagger 계약에서 지원하지 않습니다.',
          );
        const body = {
          name: input.name,
          code: input.code,
          benefitType: input.benefitType === 'rate' ? 'RATE' : 'AMOUNT',
          benefitValue: input.benefitValue,
          maxDiscountAmount: input.maxDiscountAmount,
          minimumOrderAmount: input.minimumOrderAmount,
          issueMethod:
            input.issueMethod === 'automatic'
              ? 'AUTOMATIC'
              : input.issueMethod === 'download'
                ? 'DOWNLOAD'
                : 'CODE',
          issueLimit: input.issueLimit,
          validityMode: input.validityMode === 'period' ? 'PERIOD' : 'ISSUE_DAYS',
          validityDays: input.validityDays,
          startsAt: input.startsAt.slice(0, 10),
          endsAt: input.endsAt.slice(0, 10),
          paused: input.status === 'paused',
          notice: input.notice || null,
        };
        const response = await client.request(
          input.id
            ? `/api/v1/admin/coupons/${encodeAdminId(input.id, '쿠폰')}`
            : '/api/v1/admin/coupons',
          {
            method: input.id ? 'PUT' : 'POST',
            json: body,
            signal: options?.signal,
            requireEnvelope: true,
          },
        );
        return mapAdminCoupon(response);
      },
      deleteAdmin: async (couponId, options) => {
        await client.request(`/api/v1/admin/coupons/${encodeAdminId(couponId, '쿠폰')}`, {
          method: 'DELETE',
          signal: options?.signal,
          requireEnvelope: true,
          allowVoidEnvelope: true,
        });
      },
    },
    points: {
      list: async (options) => (await listBuyerPointPage(0, 20, options)).items,
      listBuyerPage: listBuyerPointPage,
      getBuyerBalance: async (options) =>
        asNonNegativeSafeInteger(
          asRecord(
            await getAuthenticated('/api/v1/me/points?page=0&size=1', options?.signal, true),
            '회원 적립금',
          ).balance,
          '적립금 잔액',
        ),
      adminList: async (options) => (await listAdminPointsPage({}, options)).content,
      adminListPage: listAdminPointsPage,
      adjustAdmin: async (input, options) => {
        if (
          !Number.isSafeInteger(Number(input.memberId)) ||
          Number(input.memberId) < 1 ||
          !Number.isSafeInteger(input.amount) ||
          input.amount === 0 ||
          Math.abs(input.amount) > 1_000_000_000 ||
          !input.reason.trim() ||
          input.reason.length > 200 ||
          (input.description != null && input.description.length > 100) ||
          (input.expiresAt != null && Number.isNaN(Date.parse(input.expiresAt)))
        )
          throw new ApiError('VALIDATION', '회원과 조정 금액을 확인해 주세요.');
        const result = await client.request('/api/v1/admin/points', {
          method: 'POST',
          json: {
            memberId: Number(input.memberId),
            amount: input.amount,
            reason: input.reason,
            ...(input.description === undefined ? {} : { description: input.description }),
            ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
          },
          signal: options?.signal,
          requireEnvelope: true,
        });
        return mapAdminPoint(result);
      },
      adminIdempotencyResult: async (idempotencyKey, options) => {
        if (idempotencyKey.trim() === '')
          throw new ApiError('VALIDATION', '멱등 키를 확인해 주세요.');
        const response = mapAdminPointIdempotencyResponse(
          await get(
            `/api/v1/admin/points/idempotency-keys/${encodeURIComponent(idempotencyKey)}`,
            options?.signal,
            true,
          ),
        );
        if (response.idempotencyKey !== idempotencyKey)
          throw new ApiError('INVALID_RESPONSE', '멱등 키 응답이 요청한 키와 다릅니다.');
        return response;
      },
    },
    addresses: {
      list: async (options) => {
        const response = await getAuthenticated('/api/v1/me/addresses', options?.signal, true);
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(배송지 목록) 형식이 올바르지 않습니다.',
          );
        return response.map(mapMemberAddress);
      },
      create: async (input, options) =>
        mapMemberAddress(
          await requestAuthenticated('/api/v1/me/addresses', {
            method: 'POST',
            json: toMemberAddressRequest(input),
            signal: options?.signal,
            requireEnvelope: true,
          }),
        ),
      update: async (addressId, input, options) =>
        mapMemberAddress(
          await requestAuthenticated(`/api/v1/me/addresses/${encodeAdminId(addressId, '배송지')}`, {
            method: 'PUT',
            json: toMemberAddressRequest(input),
            signal: options?.signal,
            requireEnvelope: true,
          }),
        ),
      delete: async (addressId, options) => {
        await requestAuthenticated(`/api/v1/me/addresses/${encodeAdminId(addressId, '배송지')}`, {
          method: 'DELETE',
          signal: options?.signal,
          requireEnvelope: true,
          allowVoidEnvelope: true,
        });
      },
    },
    notices: {
      list: async (options): Promise<Notice[]> => {
        return mapBuyerPage(
          await get('/api/v1/notices?page=0&size=20', options?.signal, true),
          '공지 페이지',
          mapBuyerNotice,
        ).items;
      },
      listBuyerPage: async (options): Promise<PagedResult<Notice>> =>
        mapBuyerPage(
          await get('/api/v1/notices?page=0&size=20', options?.signal, true),
          '공지 페이지',
          mapBuyerNotice,
        ),
      getById: async (noticeId, options): Promise<Notice> => {
        const id = encodeAdminId(noticeId, '공지');
        const notice = asRecord(
          await get(`/api/v1/notices/${id}`, options?.signal, true),
          '공지 상세',
        );
        const publishedAt = asString(notice.publishedAt, '공지 게시 시각');
        if (Number.isNaN(Date.parse(publishedAt)))
          throw new ApiError('INVALID_RESPONSE', '공지 게시 시각 형식이 올바르지 않습니다.');
        return {
          id: asSafeId(notice.id, '공지'),
          title: asString(notice.title, '공지 제목'),
          body: asString(notice.content, '공지 내용'),
          isPinned: asBoolean(notice.pinned, '공지 고정 여부'),
          publishedAt,
        };
      },
      adminListPage: async (params, options): Promise<PagedResult<AdminNotice>> =>
        mapAdminPage(
          await get(`/api/v1/admin/notices?${buildAdminPageQuery(params)}`, options?.signal, true),
          '관리자 공지 페이지',
          mapAdminNotice,
        ),
      saveAdmin: async (input: AdminNoticeInput, options): Promise<AdminNotice> => {
        const id = input.id ? encodeAdminId(input.id, '공지') : null;
        const response = await client.request(
          id ? `/api/v1/admin/notices/${id}` : '/api/v1/admin/notices',
          {
            method: id ? 'PATCH' : 'POST',
            json: {
              title: input.title,
              content: input.body,
              pinned: input.isPinned,
              visible: input.isVisible,
              sortOrder: input.sortOrder,
              ...(input.publishedAt ? { publishedAt: input.publishedAt } : {}),
            },
            signal: options?.signal,
            requireEnvelope: true,
          },
        );
        return mapAdminNotice(response);
      },
      deleteAdmin: async (noticeId, options): Promise<void> => {
        await client.request(`/api/v1/admin/notices/${encodeAdminId(noticeId, '공지')}`, {
          method: 'DELETE',
          signal: options?.signal,
          requireEnvelope: true,
          allowVoidEnvelope: true,
        });
      },
    },
    popups: {
      list: async (options): Promise<ShopPopup[]> => {
        const response = await get('/api/v1/popups', options?.signal, true);
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(팝업 목록) 형식이 올바르지 않습니다.',
          );
        return response.map(mapPopup);
      },
      adminList: async (options) => {
        const response = await get('/api/v1/admin/popups', options?.signal, true);
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(관리자 팝업 목록) 형식이 올바르지 않습니다.',
          );
        return response.map(mapAdminPopup);
      },
      saveAdmin: async (input, options) => {
        let imageUrl = input.imageUrl;
        if (imageUrl?.startsWith('data:')) {
          const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(
            imageUrl,
          );
          if (!match?.[1] || !match[2])
            throw new ApiError('VALIDATION', '팝업 이미지는 JPG, PNG, WEBP 형식이어야 합니다.');
          let binary: string;
          try {
            binary = atob(match[2]);
          } catch {
            throw new ApiError('VALIDATION', '팝업 이미지 파일 형식이 올바르지 않습니다.');
          }
          const blob = new Blob([Uint8Array.from(binary, (character) => character.charCodeAt(0))], {
            type: match[1],
          });
          if (blob.size > 2 * 1024 * 1024)
            throw new ApiError('VALIDATION', '2MB 이하의 이미지만 올릴 수 있습니다.');
          const form = new FormData();
          form.append('file', blob, `popup-image.${match[1].split('/')[1]}`);
          const upload = asRecord(
            await client.request('/api/v1/uploads', {
              method: 'POST',
              body: form,
              signal: options?.signal,
              requireEnvelope: true,
            }),
            '팝업 이미지 업로드',
          );
          imageUrl = asImageUrl(upload.url, '팝업 이미지 URL');
        }
        const id = input.id ? encodeAdminId(input.id, '팝업') : null;
        const payload = {
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.body === undefined ? {} : { body: input.body }),
          imageUrl,
          visible: input.isVisible,
          sortOrder: input.sortOrder,
        };
        const response = await client.request(
          id ? `/api/v1/admin/popups/${id}` : '/api/v1/admin/popups',
          {
            method: id ? 'PUT' : 'POST',
            json: payload,
            signal: options?.signal,
            requireEnvelope: true,
          },
        );
        return mapAdminPopup(response);
      },
      deleteAdmin: async (popupId, options) => {
        await client.request(`/api/v1/admin/popups/${encodeAdminId(popupId, '팝업')}`, {
          method: 'DELETE',
          signal: options?.signal,
          requireEnvelope: true,
          allowVoidEnvelope: true,
        });
      },
    },
    events: {
      list: async (options) => {
        const response = await get('/api/v1/events', options?.signal, true);
        if (!Array.isArray(response))
          throw new ApiError('INVALID_RESPONSE', '이벤트 목록 형식이 올바르지 않습니다.');
        return response.map(mapBuyerEvent);
      },
      getById: async (eventId, options) =>
        mapBuyerEvent(
          await get(`/api/v1/events/${encodeAdminId(eventId, '이벤트')}`, options?.signal, true),
        ),
    },
    faqs: {
      list: async (options): Promise<Faq[]> => {
        const response = await get('/api/v1/faqs', options?.signal, true);
        if (!Array.isArray(response))
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(FAQ 목록) 형식이 올바르지 않습니다.',
          );
        return response.map((entry) => {
          const faq = asRecord(entry, 'FAQ');
          return {
            id: asSafeId(faq.id, 'FAQ'),
            category: asString(faq.category, 'FAQ 분류'),
            question: asString(faq.question, 'FAQ 질문'),
            answer: asString(faq.answer, 'FAQ 답변'),
          };
        });
      },
      adminList: async (options): Promise<AdminFaq[]> => {
        const response = await get('/api/v1/admin/faqs', options?.signal, true);
        if (!Array.isArray(response)) {
          throw new ApiError(
            'INVALID_RESPONSE',
            '실제 API 응답(관리자 FAQ 목록) 형식이 올바르지 않습니다.',
          );
        }
        return response.map(mapAdminFaq);
      },
      saveAdmin: async (input: AdminFaqInput, options): Promise<AdminFaq> => {
        const id = input.id ? encodeAdminId(input.id, 'FAQ') : null;
        const response = await client.request(
          id ? `/api/v1/admin/faqs/${id}` : '/api/v1/admin/faqs',
          {
            method: id ? 'PATCH' : 'POST',
            json: {
              category: input.category,
              question: input.question,
              answer: input.answer,
              sortOrder: input.sortOrder,
              visible: input.isVisible,
            },
            signal: options?.signal,
            requireEnvelope: true,
          },
        );
        return mapAdminFaq(response);
      },
      deleteAdmin: async (faqId, options): Promise<void> => {
        await client.request(`/api/v1/admin/faqs/${encodeAdminId(faqId, 'FAQ')}`, {
          method: 'DELETE',
          signal: options?.signal,
          requireEnvelope: true,
          allowVoidEnvelope: true,
        });
      },
    },
    inquiries: {
      submit: async (input, options): Promise<InquirySubmitResult> => {
        // 전송 전 검증 실패는 네트워크 호출 없이 끝냅니다.
        const requestBody = toInquirySubmitRequest(input);
        const path = '/api/v1/support/inquiries';
        let response: unknown;
        try {
          response =
            input.memberId === undefined
              ? await client.request(path, {
                  method: 'POST',
                  json: requestBody,
                  signal: options?.signal,
                  credentials: 'omit',
                  requireEnvelope: true,
                })
              : await requestAuthenticated(path, {
                  method: 'POST',
                  json: requestBody,
                  signal: options?.signal,
                  requireEnvelope: true,
                });
        } catch (error) {
          throw toInquirySubmitError(error);
        }
        try {
          return mapCreatedInquiry(response);
        } catch {
          throw new InquirySubmitUnconfirmedError();
        }
      },
      listByMember: async (memberId, options) => {
        const page = await mapBuyerPage(
          await getAuthenticated('/api/v1/support/inquiries?page=0&size=20', options?.signal, true),
          '1:1 문의 페이지',
          (entry) => mapBuyerInquiry(entry, memberId),
        );
        return page.items;
      },
      listBuyerPage: async (options) =>
        mapBuyerPage(
          await getAuthenticated('/api/v1/support/inquiries?page=0&size=20', options?.signal, true),
          '1:1 문의 페이지',
          (entry) => mapBuyerInquiry(entry, ''),
        ),
      getBuyerById: async (inquiryId, memberId, options) =>
        mapBuyerInquiry(
          await getAuthenticated(
            `/api/v1/support/inquiries/${encodeAdminId(inquiryId, '문의')}`,
            options?.signal,
            true,
          ),
          memberId,
        ),
      cancelMine: async (inquiryId, options): Promise<void> => {
        // 405는 취소 API 미구현(준비 중)이고, 그 밖의 실패는 ApiError.status 그대로 화면에서 일반 실패로 처리합니다.
        // 취소 응답은 204·빈 본문일 수 있어 envelope를 요구하지 않습니다. 2xx면 성공이고, 실패 상태와 success:false는 http-client가 던집니다.
        await requestAuthenticated(
          `/api/v1/support/inquiries/${encodeAdminId(inquiryId, '문의')}`,
          {
            method: 'DELETE',
            signal: options?.signal,
          },
        );
      },
      adminList: notImplemented('inquiries.adminList'),
      adminListPage: async (params, options): Promise<PagedResult<AdminInquirySummary>> => {
        const query = buildAdminPageQuery(params);
        if (params?.status)
          query.set('status', params.status === 'answered' ? 'ANSWERED' : 'RECEIVED');
        return mapAdminPage(
          await get(`/api/v1/admin/inquiries?${query}`, options?.signal, true),
          '관리자 1:1 문의 페이지',
          mapAdminInquirySummary,
        );
      },
      adminGetById: async (inquiryId, options): Promise<AdminInquiry> =>
        mapAdminInquiry(
          await get(
            `/api/v1/admin/inquiries/${encodeAdminId(inquiryId, '1:1 문의')}`,
            options?.signal,
            true,
          ),
          inquiryId,
        ),
      updateAdmin: async (inquiryId, update, options): Promise<AdminInquiry> => {
        const body = {
          ...(update.answer === undefined ? {} : { answer: update.answer ?? '' }),
          ...(update.adminMemo === undefined ? {} : { adminMemo: update.adminMemo }),
        };
        const response = await client.request(
          `/api/v1/admin/inquiries/${encodeAdminId(inquiryId, '1:1 문의')}`,
          {
            method: 'PATCH',
            json: body,
            signal: options?.signal,
            requireEnvelope: true,
          },
        );
        return mapAdminInquiry(response, inquiryId);
      },
    },
    adminMembers: {
      list: async (params, options) => {
        const query = new URLSearchParams({
          page: String(params.page),
          size: String(params.size),
          sort: 'id,DESC',
        });
        if (params.keyword?.trim()) query.set('keyword', params.keyword.trim());
        if (params.status) query.set('status', params.status);
        return mapAdminApiPage(
          await get(`/api/v1/admin/users?${query}`, options?.signal, true),
          '관리자 회원 목록',
          mapAdminMemberSummary,
        );
      },
      getById: async (id, options) =>
        mapAdminMemberDetail(
          await get(`/api/v1/admin/users/${encodeAdminId(id, '회원')}`, options?.signal, true),
        ),
      updateStatus: async (id, status, reason, options) => {
        if (status !== 'ACTIVE' && status !== 'SUSPENDED') {
          throw new ApiError('VALIDATION', '회원 상태 변경 값은 ACTIVE 또는 SUSPENDED여야 합니다.');
        }
        if (status === 'SUSPENDED' && !reason?.trim()) {
          throw new ApiError('VALIDATION', '회원 정지 사유를 입력해 주세요.');
        }
        if (reason !== undefined && reason.length > 200) {
          throw new ApiError('VALIDATION', '회원 상태 변경 사유는 200자 이하로 입력해 주세요.');
        }
        const encodedId = encodeAdminId(id, '회원');
        const memberPath = `/api/v1/admin/users/${encodedId}`;
        const currentMember = mapAdminMemberDetail(await get(memberPath, options?.signal, true));
        if (currentMember.id !== encodedId) {
          throw new ApiError(
            'INVALID_RESPONSE',
            '조회한 회원 ID가 요청한 회원과 일치하지 않습니다.',
          );
        }
        if (currentMember.status === undefined) {
          throw new ApiError('VALIDATION', '현재 회원 상태를 확인할 수 없어 변경할 수 없습니다.');
        }
        if (currentMember.status === 'WITHDRAWN') {
          throw new ApiError('VALIDATION', '탈퇴 회원의 상태는 변경할 수 없습니다.');
        }
        return mapAdminMemberDetail(
          await client.request(`${memberPath}/status`, {
            method: 'PATCH',
            json: { status, ...(reason !== undefined ? { reason } : {}) },
            signal: options?.signal,
            requireEnvelope: true,
          }),
        );
      },
      // OTP 초기화는 서버에서 최고 관리자만 호출할 수 있습니다(403 FORBIDDEN). 응답 data는 null입니다.
      resetMfa: async (userId, options): Promise<void> => {
        await client.request(`/api/v1/admin/users/${encodeAdminId(userId, '회원')}/mfa`, {
          method: 'DELETE',
          signal: options?.signal,
          requireEnvelope: true,
          allowVoidEnvelope: true,
        });
      },
      updateRole: async (memberId, role, options) => {
        // 서버가 받는 권한은 USER·ADMIN뿐입니다. 그 밖의 값은 fetch 전에 거절합니다.
        if (!ADMIN_ASSIGNABLE_ROLES.includes(role))
          throw new ApiError('VALIDATION', '변경할 수 없는 권한입니다.');
        return mapAdminMemberDetail(
          await client.request(`/api/v1/admin/users/${encodeAdminId(memberId, '회원')}/role`, {
            method: 'PATCH',
            json: { role },
            signal: options?.signal,
            requireEnvelope: true,
          }),
        );
      },
    },
    members: {
      getCurrent: options.getCurrentMember ?? notImplemented('members.getCurrent'),
      updateCurrentProfile: async (input, requestOptions) => {
        // 허용 목록: 서버가 받는 필드만 전송한다. 호출부가 넘긴 다른 필드(예: phone)는 body에 싣지 않는다.
        await requestAuthenticated('/api/v1/me', {
          method: 'PATCH',
          json: { name: input.name },
          signal: requestOptions?.signal,
          requireEnvelope: true,
        });
      },
      list: notImplemented('members.list'),
      adminList: notImplemented('members.adminList'),
      uploadImage: async (file, options): Promise<CustomerUploadResponse> => {
        const form = new FormData();
        form.append('file', file, file.name);
        return mapCustomerUploadResponse(
          await requestAuthenticated('/api/v1/me/uploads', {
            method: 'POST',
            body: form,
            signal: options?.signal,
            requireEnvelope: true,
          }),
        );
      },
    },
    adminAuditLogs: {
      listPage: async (params: AdminAuditLogListParams = {}, options) => {
        const page = params.page ?? 0;
        const size = params.size ?? 20;
        if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1)
          throw new ApiError('VALIDATION', '페이지 번호와 크기를 확인해 주세요.');
        const query = new URLSearchParams({ page: String(page), size: String(size) });
        if (params.actorMemberId !== undefined)
          query.set('actorMemberId', encodeAdminId(params.actorMemberId, '관리자 회원'));
        const targetType = params.targetType?.trim();
        if (targetType) query.set('targetType', targetType);
        if (params.kind) query.set('kind', params.kind);
        const fromDate = params.fromDate?.trim();
        if (fromDate) query.set('fromDate', fromDate);
        const toDate = params.toDate?.trim();
        if (toDate) query.set('toDate', toDate);
        for (const criterion of params.sort ?? []) query.append('sort', criterion);
        return mapAdminResponsePage(
          await get(`/api/v1/admin/audit-logs?${query}`, options?.signal, true),
          '관리자 감사 로그',
          mapAdminAuditLog,
        );
      },
    },
    payments: {
      // 자동 재시도는 하지 않습니다. 인증 만료에 따른 토큰 갱신 재시도만 기존 withAuthorization 규칙을 따릅니다.
      confirm: async (input: PaymentConfirmInput, options): Promise<PaymentConfirmResult> => {
        const paymentKey = input.paymentKey.trim();
        const orderNo = input.orderId.trim();
        if (!paymentKey || !orderNo)
          throw new ApiError('VALIDATION', '결제 정보가 없어 승인할 수 없습니다.');
        if (!Number.isSafeInteger(input.amount) || input.amount < 0)
          throw new ApiError('VALIDATION', '결제 금액을 확인해 주세요.');
        try {
          const result = await requestWithAuthorization(
            (authorization) =>
              client.requestWithStatus('/api/v1/payments/confirm', {
                method: 'POST',
                // 금액은 서버 주문 금액과 비교하는 검증값입니다. 클라이언트에서 계산해 보내지 않습니다.
                json: { paymentKey, orderId: orderNo, amount: input.amount },
                headers: withAuthorizationHeader(undefined, authorization),
                credentials: 'omit',
                requireEnvelope: true,
                signal: options?.signal,
              }),
            options?.signal,
          );
          // 202(PAYMENT_PENDING_CONFIRMATION): 결과 확인 중입니다. 주문 상세를 다시 조회해 상태를 확인합니다.
          if (result.status === 202) return { state: 'pending', orderNo };
          if (result.status !== 200)
            throw new ApiError('INVALID_RESPONSE', '결제 승인 응답 상태가 올바르지 않습니다.', {
              status: result.status,
            });
          return {
            state: 'confirmed',
            order: mapBuyerDetailToOrder(mapBuyerOrderDetail(result.data)),
          };
        } catch (error) {
          // 202가 오류 envelope(success:false)로 오면 http-client가 ApiError로 던지므로 같은 202로 취급합니다.
          if (error instanceof ApiError && error.status === 202)
            return { state: 'pending', orderNo };
          throw error;
        }
      },
    },
  };
}
