import { collectCategoryIdsWithDescendants } from './category-tree';
import { resolveCartOption } from './cart';
import { canBuyNow } from './price';
import { assertMockAllowed, type MockApiConfig } from './config';
import { ApiError } from './errors';
import { DEFAULT_BRAND_ACCENT_COLOR } from './brand-defaults';
import { mockAddresses } from './mock/addresses';
import { mockAdminCoupons, mockAdminPoints, mockCoupons } from './mock/benefits';
import { mockBrands, type MockBrandRecord } from './mock/brands';
import { mockCategories } from './mock/categories';
import { mockCheckoutOptions } from './mock/checkout';
import { mockAdminShopSettings } from './mock/settings';
import { mockCompanyInfo } from './mock/company';
import { mockHeroSlides, mockPromoBanners, mockServiceBenefits } from './mock/home';
import { mockMembers } from './mock/members';
import { mockClaims, mockOrders } from './mock/orders';
import { mockProducts } from './mock/products';
import { mockReviews } from './mock/reviews';
import { mockSuppliers } from './mock/suppliers';
import {
  buildPurchaseLineKey,
  DEFAULT_ORDER_DEADLINE_DAYS,
  getPurchaseStage,
  groupPurchaseLinesBySupplier,
  MAX_ORDER_DEADLINE_DAYS,
  MIN_ORDER_DEADLINE_DAYS,
} from './supplier-order-grouping';
import { mockRecommendedKeywords } from './mock/search';
import { HOME_SERVICE_BENEFITS_STORAGE_KEY, type KeyValueStore } from './auth';
import {
  mockEvents,
  mockFaqs,
  mockInquiries,
  mockNotices,
  mockProductQuestions,
} from './mock/support';
import type {
  AdminBrandInput,
  AdminCouponInput,
  AdminFaqInput,
  AdminInquiryUpdate,
  AdminInquiryListParams,
  AdminProductQuestionListParams,
  AdminProductReviewListParams,
  AdminProductReviewUpdate,
  AdminReviewReportListParams,
  AdminReviewReportUpdate,
  AdminProductQuestionUpdate,
  AdminProductCreateInput,
  AdminProductUpdateInput,
  AdminNoticeInput,
  AdminPopupInput,
  AdminProductInput,
  AdminSupplierInput,
  PurchaseMarkSentInput,
  PurchaseMarkSentSkippedLine,
  PurchaseSkipReason,
  ProductFacetParams,
  PageParams,
  FixedContent,
  RequestOptions,
  ShopApi,
} from './shop-api';
import type {
  OrderLine,
  AdminBanner,
  AdminBannerCreateInput,
  AdminBannerUpdateInput,
  AdminProduct,
  AdminProductDetailResponse,
  AdminProductStatus,
  AdminSupplier,
  AdminCoupon,
  AdminPoint,
  AdminHomeContentInput,
  AdminOrder,
  AdminClaim,
  ClaimStatus,
  Claim,
  ClaimSubmitInput,
  AdminShopSettings,
  AdminFaq,
  AdminNotice,
  AdminPopup,
  AdminInquiry,
  AdminInquirySummary,
  AdminProductReview,
  AdminReviewReportResponse,
  AdminProductQuestion,
  AdminLegalDocument,
  LegalDocumentId,
  CompanyInfo,
  Brand,
  BrandSummary,
  BrandImageSettings,
  Category,
  ShopPopup,
  CheckoutOptions,
  ServerCart,
  CartItemInput,
  CartItemUpdateInput,
  OrderPreview,
  OrderPreviewCoupon,
  BuyerOrderDetail,
  ServerOrderCreateInput,
  RemoteAreaPolicy,
  CreateOrderInput,
  FacetCount,
  HomeContent,
  OrderReceipt,
  Order,
  BuyerSessionMember,
  Member,
  PagedResult,
  WishlistItem,
  Product,
  Coupon,
  CouponOffer,
  ProductFacets,
  ProductReview,
  ProductReviewSummary,
  ShopEvent,
  ServiceBenefit,
  PurchaseLineKey,
  PurchaseSupplierGroup,
} from './types';

const mockBuyerPopup: ShopPopup = {
  id: 'popup-home-sample',
  title: '현장에 필요한 안전용품을 확인해 보세요',
  imageUrl: '/assets/web/promo-concrete-v2.webp',
  body: '안전모와 보호구부터 작업 환경에 필요한 제품까지 안전맛집에서 살펴보세요.',
};
const MAX_POPUP_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_POPUP_IMAGE_URL_LENGTH = 2048;
const POPUP_DATA_URL_PREFIXES = [
  'data:image/jpeg;base64,',
  'data:image/png;base64,',
  'data:image/webp;base64,',
];

// 목 회원 가드는 화면이 쓰는 필드(가입일·포인트)만 봅니다. 휴대폰은 UI에서 쓰지 않아 조건에서 뺍니다.
type MockMember = Omit<Member, 'phone'> & {
  joinedAt: string;
  pointBalance: number;
};

function isMockMember(member: BuyerSessionMember): member is MockMember {
  return typeof member.joinedAt === 'string' && typeof member.pointBalance === 'number';
}

// Member 계약(회원 목록·관리자 회원 목록)은 휴대폰 필드를 요구합니다. MockMember 타입은 휴대폰을 빼지만,
// 목 픽스처 회원은 structuredClone과 전개 복사를 거치며 런타임 객체에 휴대폰이 그대로 남아 있습니다.
// 그래서 픽스처에서 값을 다시 찾아 넣고, 가입으로 만든 목 회원은 픽스처에 없으므로 빈 값을 넣습니다.
function toMemberContract(member: MockMember): Member {
  const fixtureMember = mockMembers.find((candidate) => candidate.id === member.id);
  return { ...member, phone: fixtureMember?.phone ?? '' };
}

function requireMockMember(member: BuyerSessionMember): MockMember {
  if (!isMockMember(member))
    throw new ApiError('INVALID_RESPONSE', '목 회원 정보 형식이 올바르지 않습니다.');
  return member;
}

function normalizeServiceBenefits(value: unknown): ServiceBenefit[] | null {
  if (!Array.isArray(value)) return null;
  const ids = new Set<string>();
  const benefits: ServiceBenefit[] = [];

  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const record = item as Record<string, unknown>;
    const { id, title, description } = record;
    const isVisible = record.isVisible === undefined ? true : record.isVisible;
    if (
      typeof id !== 'string' ||
      !id.trim() ||
      ids.has(id) ||
      typeof title !== 'string' ||
      typeof description !== 'string' ||
      typeof isVisible !== 'boolean'
    ) {
      return null;
    }
    ids.add(id);
    benefits.push({ id, title, description, isVisible });
  }

  return benefits;
}

function isValidPopupImageUrl(imageUrl: string | null): boolean {
  if (imageUrl === null || imageUrl === '') return true;
  if (/^https?:\/\//i.test(imageUrl) || /^\/(?!\/)/.test(imageUrl))
    return imageUrl.length <= MAX_POPUP_IMAGE_URL_LENGTH;

  const dataUrlPrefix = POPUP_DATA_URL_PREFIXES.find(
    (prefix) => imageUrl.slice(0, prefix.length).toLowerCase() === prefix,
  );
  if (!dataUrlPrefix) return false;
  const maxDataUrlLength = dataUrlPrefix.length + 4 * Math.ceil(MAX_POPUP_IMAGE_BYTES / 3);
  if (imageUrl.length > maxDataUrlLength) return false;
  const dataUrlMatch = imageUrl.match(
    /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]*={0,2})$/i,
  );
  if (!dataUrlMatch) return false;
  const payload = dataUrlMatch[1] ?? '';
  const paddingLength = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
  const decodedBytes = Math.floor((payload.length * 3) / 4) - paddingLength;
  return decodedBytes <= MAX_POPUP_IMAGE_BYTES;
}

const DEFAULT_BRAND_LOGO_SETTINGS: BrandImageSettings = {
  fit: 'contain',
  width: 240,
  height: 96,
};
const DEFAULT_BRAND_COVER_SETTINGS: BrandImageSettings = {
  fit: 'cover',
  width: 1200,
  height: 704,
};
const BRAND_ACCENT_COLOR_PATTERN = /^#[0-9A-F]{6}$/i;

function isValidBrandImageSettings(
  settings: BrandImageSettings,
  maxWidth: number,
  maxHeight: number,
): boolean {
  return (
    (settings.fit === 'contain' || settings.fit === 'cover') &&
    Number.isInteger(settings.width) &&
    settings.width >= 24 &&
    settings.width <= maxWidth &&
    Number.isInteger(settings.height) &&
    settings.height >= 24 &&
    settings.height <= maxHeight
  );
}

const DEFAULT_PAGE_SIZE = 20;
/** 관련·추천 상품 기본 개수 */
const DEFAULT_COLLECTION_LIMIT = 10;

interface MockOwnedCoupon extends Coupon {
  memberId: string;
}

/** 관리자 목 원본에서 실제 가격을 구매자 응답으로 복사하지 않는 변환 함수 */
function toBuyerProduct(product: AdminProduct): Product {
  const {
    productCode: _productCode,
    stockCount: _stockCount,
    autoSoldOut: _autoSoldOut,
    salesStatus: _salesStatus,
    isVisible: _isVisible,
    manufacturer: _manufacturer,
    material: _material,
    dimensions: _dimensions,
    weight: _weight,
    skus: adminSkus,
    supplierId: _supplierId,
    ...buyerFields
  } = product;
  return {
    ...buyerFields,
    price: product.priceVisible ? product.price : null,
    listPrice: product.priceVisible ? product.listPrice : null,
    stockStatus:
      product.autoSoldOut !== false &&
      product.skus?.length &&
      product.skus.every((sku) => sku.salesStatus !== 'active' || sku.stockCount < 1)
        ? 'soldOut'
        : product.stockStatus,
    ...(adminSkus?.length
      ? {
          skus: adminSkus.map(({ productCode: _productCode, imageId, ...sku }) => ({
            id: sku.id,
            optionLabels: [...sku.optionLabels],
            priceDelta: sku.priceDelta,
            isAvailable: sku.salesStatus === 'active' && sku.stockCount > 0,
            imageUrl: product.images.find((image) => image.id === imageId)?.url ?? null,
          })),
        }
      : {}),
  };
}

/** 상위 카테고리를 조회할 때 그 하위 카테고리까지 포함합니다. */
function getCategoryIds(
  categories: readonly Category[],
  categoryId: string | undefined,
): Set<string> | null {
  if (categoryId === undefined) return null;
  return collectCategoryIdsWithDescendants(categories, categoryId);
}

/** 검색어가 상품명·브랜드에 들어 있는지 확인하는 함수(대소문자 무시) */
function matchesKeyword(product: AdminProduct, normalizedKeyword: string): boolean {
  return (
    normalizedKeyword === '' ||
    `${product.name} ${product.brand}`.toLowerCase().includes(normalizedKeyword)
  );
}

/**
 * 구매자 목록·검색·상세에 보이는 상품인지 확인합니다. 테스트가 개수를 셀 때도 이 함수를 씁니다(기준 동기화).
 */
export function isBuyerVisibleProduct(product: AdminProduct): boolean {
  return (
    product.isVisible !== false &&
    product.salesStatus !== 'paused' &&
    product.salesStatus !== 'ended'
  );
}

/** 카테고리 ID → 최상위 카테고리 ID 표. 검색 결과의 카테고리별 개수를 셀 때 씁니다. */
function buildTopLevelCategoryMap(categories: readonly Category[]): Map<string, string> {
  const parentIdByCategoryId = new Map(
    categories.map((category) => [category.id, category.parentId]),
  );
  const topLevelIdByCategoryId = new Map<string, string>();
  for (const category of categories) {
    let currentId = category.id;
    const visitedIds = new Set<string>();
    // 순환 참조가 있어도 끝나도록 방문한 ID를 기록합니다.
    while (!visitedIds.has(currentId)) {
      visitedIds.add(currentId);
      const parentId = parentIdByCategoryId.get(currentId);
      if (parentId === null || parentId === undefined) break;
      currentId = parentId;
    }
    topLevelIdByCategoryId.set(category.id, currentId);
  }
  return topLevelIdByCategoryId;
}

/** 값 목록을 개수와 함께 모으는 함수. 많은 순, 같으면 이름순으로 정렬합니다. */
function countValues(values: readonly string[]): FacetCount[] {
  const countByValue = new Map<string, number>();
  for (const facetValue of values) {
    countByValue.set(facetValue, (countByValue.get(facetValue) ?? 0) + 1);
  }
  return [...countByValue.entries()]
    .map(([facetValue, count]) => ({ value: facetValue, count }))
    .sort((left, right) => right.count - left.count || left.value.localeCompare(right.value, 'ko'));
}

/** 카테고리·검색어 범위의 필터 개수를 계산하는 함수 */
function buildFacets(
  products: readonly AdminProduct[],
  categories: readonly Category[],
  params: ProductFacetParams,
): ProductFacets {
  const normalizedKeyword = params.keyword?.trim().toLowerCase() ?? '';
  const keywordProducts = products.filter(
    (product) => isBuyerVisibleProduct(product) && matchesKeyword(product, normalizedKeyword),
  );
  const categoryIds = getCategoryIds(categories, params.categoryId);
  const scopedProducts = keywordProducts.filter(
    (product) => categoryIds === null || categoryIds.has(product.categoryId),
  );
  const topLevelIdByCategoryId = buildTopLevelCategoryMap(categories);
  return {
    totalCount: scopedProducts.length,
    keywordTotalCount: keywordProducts.length,
    // 카테고리 칩은 현재 카테고리 선택과 무관하게 검색어 범위 전체에서 셉니다.
    categories: countValues(
      keywordProducts.map(
        (product) => topLevelIdByCategoryId.get(product.categoryId) ?? product.categoryId,
      ),
    ),
    brands: countValues(scopedProducts.map((product) => product.brand)),
    certifications: countValues(scopedProducts.flatMap((product) => product.certifications)),
  };
}

/**
 * 관련 상품 목 규칙: 같은 상위 카테고리 상품을 먼저, 모자라면 베스트(isFeatured) 상품으로 채웁니다.
 * 기준 상품은 빼고, 기준 상품이 없으면 빈 목록입니다.
 */
function selectRelatedProducts(
  products: readonly AdminProduct[],
  categories: readonly Category[],
  productId: string,
  limit: number,
): AdminProduct[] {
  const baseProduct = products.find(
    (product) => product.id === productId && isBuyerVisibleProduct(product),
  );
  if (!baseProduct) return [];
  const topLevelIdByCategoryId = buildTopLevelCategoryMap(categories);
  const baseTopLevelId = topLevelIdByCategoryId.get(baseProduct.categoryId);
  const otherProducts = products.filter(
    (product) => product.id !== productId && isBuyerVisibleProduct(product),
  );
  const sameCategoryProducts = otherProducts.filter(
    (product) => topLevelIdByCategoryId.get(product.categoryId) === baseTopLevelId,
  );
  const fillerProducts = otherProducts.filter(
    (product) => product.isFeatured && !sameCategoryProducts.includes(product),
  );
  return [...sameCategoryProducts, ...fillerProducts].slice(0, limit);
}

/** 추천 상품 목 규칙: 베스트(isFeatured) 상품을 먼저, 모자라면 최신 상품으로 채웁니다. */
function selectRecommendedProducts(
  products: readonly AdminProduct[],
  limit: number,
): AdminProduct[] {
  const featuredProducts = products.filter(
    (product) => product.isFeatured && isBuyerVisibleProduct(product),
  );
  const newestProducts = products
    .filter((product) => !product.isFeatured && isBuyerVisibleProduct(product))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  return [...featuredProducts, ...newestProducts].slice(0, limit);
}

/** 개수 조건을 1 이상의 정수로 맞추는 함수 */
function normalizeLimit(limit: number | undefined): number {
  return Math.max(1, Math.floor(limit ?? DEFAULT_COLLECTION_LIMIT));
}

/** 브랜드의 상품 수. 기존 상품 목록의 브랜드 이름 필터와 같은 기준으로 셉니다. */
function countBrandProducts(products: readonly AdminProduct[], brandName: string): number {
  return products.filter((product) => product.brand === brandName).length;
}

/** 관리자 설정 필드를 제외하고 상품 수를 붙여 구매자 상세 응답으로 바꿉니다. */
function toBuyerBrand(brandRecord: MockBrandRecord, products: readonly AdminProduct[]): Brand {
  const { isVisible: _isVisible, sortOrder: _sortOrder, ...brandFields } = brandRecord;
  return {
    ...brandFields,
    logoSettings: brandRecord.logoSettings ?? DEFAULT_BRAND_LOGO_SETTINGS,
    accentColor: brandRecord.accentColor ?? DEFAULT_BRAND_ACCENT_COLOR,
    coverSettings: brandRecord.coverSettings ?? DEFAULT_BRAND_COVER_SETTINGS,
    productCount: countBrandProducts(products, brandRecord.name),
  };
}

/** 구매자 목록 항목으로 줄입니다. */
function toBrandSummary(
  brandRecord: MockBrandRecord,
  products: readonly AdminProduct[],
): BrandSummary {
  return {
    id: brandRecord.id,
    name: brandRecord.name,
    englishName: brandRecord.englishName,
    logoUrl: brandRecord.logoUrl,
    logoSettings: brandRecord.logoSettings ?? DEFAULT_BRAND_LOGO_SETTINGS,
    accentColor: brandRecord.accentColor ?? DEFAULT_BRAND_ACCENT_COLOR,
    tagline: brandRecord.tagline,
    productCount: countBrandProducts(products, brandRecord.name),
  };
}

/** 구매자에게 노출하는 브랜드만 반환합니다. */
function getVisibleBrands(brands: readonly MockBrandRecord[]): MockBrandRecord[] {
  return brands.filter((brandRecord) => brandRecord.isVisible);
}

function isAdminInquiry(value: unknown): value is AdminInquiry {
  if (typeof value !== 'object' || value === null) return false;
  const inquiry = value as Record<string, unknown>;
  return (
    typeof inquiry.id === 'string' &&
    typeof inquiry.memberId === 'string' &&
    typeof inquiry.title === 'string' &&
    typeof inquiry.body === 'string' &&
    (inquiry.status === 'waiting' || inquiry.status === 'answered') &&
    typeof inquiry.createdAt === 'string' &&
    (typeof inquiry.answer === 'string' || inquiry.answer === null) &&
    typeof inquiry.adminMemo === 'string' &&
    Array.isArray(inquiry.statusHistory) &&
    inquiry.statusHistory.every(
      (entry: unknown) =>
        typeof entry === 'object' &&
        entry !== null &&
        ((entry as Record<string, unknown>).status === 'waiting' ||
          (entry as Record<string, unknown>).status === 'answered') &&
        typeof (entry as Record<string, unknown>).occurredAt === 'string' &&
        typeof (entry as Record<string, unknown>).note === 'string',
    )
  );
}

function toBuyerOrder(order: AdminOrder): Order {
  const {
    adminMemo: _adminMemo,
    statusHistory: _statusHistory,
    usedCouponId: _usedCouponId,
    usedCouponIds: _usedCouponIds,
    memberId: _memberId,
    ...buyerOrder
  } = order;
  const { memberId: _addressMemberId, ...shippingAddress } =
    order.shippingAddress as Order['shippingAddress'] & { memberId?: string };
  return { ...buyerOrder, shippingAddress };
}

const MOCK_BUYER_ORDER_STATUSES: Record<Order['status'], BuyerOrderDetail['status']> = {
  paymentPending: 'PENDING',
  paid: 'PAID',
  preparing: 'PREPARING',
  shipping: 'SHIPPED',
  delivered: 'DELIVERED',
  canceled: 'CANCELED',
};

// 저장된 목 주문을 서버 구매자 주문 상세 형식으로 읽어 오는 함수. 금액은 주문에 저장된 값 그대로입니다.
function toBuyerOrderDetail(order: AdminOrder): BuyerOrderDetail {
  const [firstLine] = order.lines;
  const address = order.shippingAddress;
  return {
    orderNo: order.orderNumber,
    status: MOCK_BUYER_ORDER_STATUSES[order.status],
    orderName: firstLine
      ? order.lines.length > 1
        ? `${firstLine.productName} 외 ${order.lines.length - 1}건`
        : firstLine.productName
      : '',
    totalAmount: order.paymentTotal,
    createdAt: order.orderedAt,
    cancellable: ['paymentPending', 'paid', 'preparing'].includes(order.status),
    refundAccountRequired: false,
    itemAmount: order.productTotal,
    discountAmount: order.discountTotal,
    couponDiscountAmount: order.couponDiscountAmount ?? 0,
    firstPurchaseDiscountAmount: order.firstPurchaseDiscountAmount ?? 0,
    pointsUsed: order.pointUsed,
    shippingFee: order.shippingFee,
    shippingAddress: {
      recipient: address.recipientName,
      recipientPhone: address.phone,
      zipCode: address.postalCode,
      address: address.address1,
      addressDetail: address.address2 === '' ? null : address.address2,
      deliveryRequest: null,
    },
    courier: order.trackingCarrier ?? null,
    trackingNumber: order.trackingNumber ?? null,
    items: order.lines.map((line, lineIndex) => ({
      id: line.orderItemId ?? `${order.orderNumber}-${lineIndex + 1}`,
      skuId: line.skuId ?? `mock-sku-${order.id}-${lineIndex + 1}`,
      productName: line.productName,
      optionName: line.optionLabel ?? '',
      orderPrice: line.unitPrice,
      quantity: line.quantity,
      returnedQuantity: line.quantity - (line.remainingQuantity ?? line.quantity),
    })),
  };
}

// 취소 신호를 fetch와 같은 AbortError로 바꾸는 함수
function createAbortError(): DOMException {
  return new DOMException('요청이 취소되었습니다.', 'AbortError');
}

// 설정한 지연 시간만큼 기다리는 함수. 기다리는 중 취소되면 AbortError로 끝냅니다.
function wait(delayMs: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted) return Promise.reject(createAbortError());
  if (delayMs <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const handleAbort = () => {
      clearTimeout(timerId);
      reject(createAbortError());
    };
    const timerId = setTimeout(() => {
      signal?.removeEventListener('abort', handleAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener('abort', handleAbort, { once: true });
  });
}

function toAdminProductDetailResponse(product: AdminProduct): AdminProductDetailResponse {
  const status: AdminProductStatus =
    product.isVisible === false ||
    product.salesStatus === 'paused' ||
    product.salesStatus === 'ended'
      ? 'HIDDEN'
      : product.stockStatus === 'soldOut'
        ? 'SOLD_OUT'
        : 'ON_SALE';
  return {
    id: product.id,
    categoryId: product.categoryId || null,
    name: product.name,
    brand: product.brand || null,
    imageUrl: product.thumbnailUrl,
    basePrice: product.price,
    listPrice: product.listPrice,
    priceVisible: product.priceVisible,
    status,
    createdAt: product.createdAt,
    productCode: product.productCode ?? null,
    supplierId: product.supplierId ?? null,
    description: product.detailDescription ?? '',
    images: product.images,
    skus: (product.skus ?? []).map((sku) => ({
      id: sku.id,
      optionName: sku.optionLabels.join(' / '),
      price: Math.max(0, product.price + sku.priceDelta),
      stock: sku.stockCount,
      active: sku.salesStatus === 'active',
    })),
    updatedAt: product.createdAt,
    modelName: product.modelName ?? null,
    summary: product.summary || null,
    countryOfOrigin: product.shipping.countryOfOrigin || null,
    shippingEstimate: product.shipping.estimate || null,
  };
}

/**
 * 테스트에서 목 데이터로 ShopApi를 구현하는 함수입니다.
 * 앱 runtime에서는 선택하지 않습니다.
 * 시나리오(normal/empty/error)와 지연 시간으로 로딩·빈·에러 상태를 재현하고,
 * 응답은 structuredClone으로 복사해서 화면이 목 원본을 바꾸지 못하게 합니다.
 */
export function createMockApi(
  config: MockApiConfig,
  options: {
    getCurrentMember?: () => Promise<BuyerSessionMember | null>;
    store?: KeyValueStore;
  } = {},
): ShopApi {
  assertMockAllowed(config);
  let orderSequence = 0;
  let bannerSequence = 1;
  let uploadedImageSequence = 1;
  const adminBanners: AdminBanner[] = [];
  const adminRecommendedKeywords = [...mockRecommendedKeywords];
  const products = structuredClone(mockProducts);
  const checkoutCart = new Map<string, ServerCart['items']>();
  // 회원별 찜(최근 찜 먼저). 서버와 같이 최대 1,000개입니다.
  const wishlistByMember = new Map<string, { productId: string; wishedAt: string }[]>();
  const WISHLIST_LIMIT = 1000;
  const suppliers = structuredClone(mockSuppliers);
  for (const product of products) product.supplierId ??= suppliers[0]?.id;
  const categories = structuredClone(mockCategories);
  const brands = structuredClone(mockBrands);
  const adminCoupons = structuredClone(mockAdminCoupons);
  const ownedCoupons: MockOwnedCoupon[] = structuredClone(mockCoupons).map((coupon) => ({
    ...coupon,
    memberId: 'mem-001',
  }));
  for (const definition of adminCoupons) {
    const seededCoupons = ownedCoupons.filter((coupon) => coupon.adminCouponId === definition.id);
    definition.issuedCount = Math.max(definition.issuedCount, seededCoupons.length);
    definition.usedCount = Math.max(
      definition.usedCount,
      seededCoupons.filter((coupon) => coupon.isUsed).length,
    );
  }
  const members = structuredClone(mockMembers).map(requireMockMember);
  const getCurrentMember = async (): Promise<MockMember> => {
    const sessionMember = options.getCurrentMember
      ? await options.getCurrentMember()
      : (members.find((member) => member.id === 'mem-001') ?? null);
    if (!sessionMember) throw new ApiError('NOT_FOUND', '로그인한 회원 정보를 찾을 수 없습니다.');
    const completeSessionMember = requireMockMember(sessionMember);
    const storedMember = members.find((member) => member.id === completeSessionMember.id);
    if (storedMember) return storedMember;
    const transientMember = structuredClone(completeSessionMember);
    members.push(transientMember);
    return transientMember;
  };
  const assertCurrentMember = async (memberId: string | undefined): Promise<MockMember> => {
    const currentMember = await getCurrentMember();
    if (currentMember.id !== memberId)
      throw new ApiError('NOT_FOUND', '요청한 정보를 찾을 수 없습니다.');
    return currentMember;
  };
  const adminPoints = structuredClone(mockAdminPoints);
  let adminSettings: AdminShopSettings = structuredClone(mockAdminShopSettings);
  const adminNotices: AdminNotice[] = structuredClone(mockNotices).map((notice, index) => ({
    ...notice,
    isVisible: true,
    sortOrder: index,
  }));
  const adminPopups: AdminPopup[] = [];
  let popupSequence = 1;
  const adminFaqs: AdminFaq[] = structuredClone(mockFaqs).map((faq, index) => ({
    ...faq,
    isVisible: true,
    sortOrder: index,
  }));
  const seededInquiries: AdminInquiry[] = structuredClone(mockInquiries).map((inquiry) => ({
    ...inquiry,
    adminMemo: '',
    statusHistory: [
      {
        status: inquiry.status,
        occurredAt: inquiry.createdAt,
        note: '문의 접수',
      },
    ],
  }));
  const inquiryStorageKey = 'eum.mock.inquiries.v1';
  const inquiryRecordKeyPrefix = `${inquiryStorageKey}:record:`;
  const readPersistedInquiries = (): {
    isReadable: boolean;
    supportsRecordKeys: boolean;
    inquiries: AdminInquiry[];
  } => {
    if (!options.store) return { isReadable: false, supportsRecordKeys: false, inquiries: [] };
    try {
      const rawInquiries: unknown = options.store.getItem(inquiryStorageKey);
      let legacyInquiries: AdminInquiry[] = [];
      if (rawInquiries !== null) {
        if (typeof rawInquiries !== 'string')
          return {
            isReadable: false,
            supportsRecordKeys: false,
            inquiries: [],
          };
        const parsedInquiries: unknown = JSON.parse(rawInquiries);
        if (!Array.isArray(parsedInquiries) || !parsedInquiries.every(isAdminInquiry))
          return {
            isReadable: false,
            supportsRecordKeys: false,
            inquiries: [],
          };
        legacyInquiries = parsedInquiries;
      }
      if (!options.store.keys)
        return {
          isReadable: true,
          supportsRecordKeys: false,
          inquiries: legacyInquiries,
        };

      let storageKeys: string[];
      try {
        storageKeys = options.store.keys();
      } catch {
        return {
          isReadable: true,
          supportsRecordKeys: false,
          inquiries: legacyInquiries,
        };
      }
      const recordInquiries: AdminInquiry[] = [];
      for (const storageKey of storageKeys) {
        if (!storageKey.startsWith(inquiryRecordKeyPrefix)) continue;
        const rawRecord: unknown = options.store.getItem(storageKey);
        if (typeof rawRecord !== 'string') continue;
        try {
          const parsedRecord: unknown = JSON.parse(rawRecord);
          const encodedId = storageKey.slice(inquiryRecordKeyPrefix.length);
          if (isAdminInquiry(parsedRecord) && encodeURIComponent(parsedRecord.id) === encodedId) {
            recordInquiries.push(parsedRecord);
          }
        } catch {
          continue;
        }
      }
      return {
        isReadable: true,
        supportsRecordKeys: true,
        inquiries: [...legacyInquiries, ...recordInquiries],
      };
    } catch {
      return { isReadable: false, supportsRecordKeys: false, inquiries: [] };
    }
  };
  const mergeStoredInquiries = (storedInquiries: AdminInquiry[]) => {
    const mergedInquiries = structuredClone(seededInquiries);
    for (const storedInquiry of storedInquiries) {
      const existingIndex = mergedInquiries.findIndex((inquiry) => inquiry.id === storedInquiry.id);
      if (existingIndex >= 0) mergedInquiries[existingIndex] = structuredClone(storedInquiry);
      else mergedInquiries.push(structuredClone(storedInquiry));
    }
    return mergedInquiries;
  };
  const initialInquiryRead = readPersistedInquiries();
  const inquiries: AdminInquiry[] = mergeStoredInquiries(
    initialInquiryRead.isReadable ? initialInquiryRead.inquiries : [],
  );
  const refreshInquiries = () => {
    const latestInquiryRead = readPersistedInquiries();
    if (!latestInquiryRead.isReadable) return inquiries;
    const latestInquiries = mergeStoredInquiries(latestInquiryRead.inquiries);
    inquiries.splice(0, inquiries.length, ...latestInquiries);
    return inquiries;
  };
  const persistInquiryChange = (changedInquiry: AdminInquiry) => {
    const latestInquiryRead = readPersistedInquiries();
    if (options.store && !latestInquiryRead.isReadable) {
      throw new ApiError('NETWORK', '문의 저장에 실패했습니다. 다시 시도해 주세요.');
    }
    const nextInquiries = mergeStoredInquiries(
      latestInquiryRead.isReadable ? latestInquiryRead.inquiries : inquiries,
    );
    const existingIndex = nextInquiries.findIndex((inquiry) => inquiry.id === changedInquiry.id);
    if (existingIndex >= 0) nextInquiries[existingIndex] = structuredClone(changedInquiry);
    else nextInquiries.unshift(structuredClone(changedInquiry));
    try {
      if (options.store) {
        if (latestInquiryRead.supportsRecordKeys) {
          const recordKey = `${inquiryRecordKeyPrefix}${encodeURIComponent(changedInquiry.id)}`;
          options.store.setItem(recordKey, JSON.stringify(changedInquiry));
        } else {
          options.store.setItem(inquiryStorageKey, JSON.stringify(nextInquiries));
        }
      }
    } catch {
      throw new ApiError('NETWORK', '문의 저장에 실패했습니다. 다시 시도해 주세요.');
    }
    inquiries.splice(0, inquiries.length, ...nextInquiries);
  };
  const productReviews: AdminProductReview[] = structuredClone(mockReviews).map((review) => ({
    ...review,
    isVisible: true,
    adminReply: '',
    adminMemo: '',
  }));
  // 리뷰 신고는 목 메모리에만 둡니다. 샘플 데이터는 두지 않아 기본 목록은 비어 있습니다.
  const reviewReportRecords: AdminReviewReportResponse[] = [];
  const productQuestions: AdminProductQuestion[] = structuredClone(mockProductQuestions);
  let companyInfo: CompanyInfo = structuredClone(mockCompanyInfo);
  // 관리자 고정 콘텐츠(company) 저장 결과. 없으면 companyInfo에서 만든 기본값을 씁니다.
  let adminCompanyContent: FixedContent | null = null;
  const legalDocuments: AdminLegalDocument[] = [];
  const orders: AdminOrder[] = structuredClone(mockOrders).map((order) => ({
    ...order,
    memberId: order.memberId ?? 'mem-001',
    trackingCarrier: null,
    trackingNumber: null,
    adminMemo: '',
    statusHistory: [{ status: order.status, occurredAt: order.orderedAt, note: '주문 접수' }],
  }));
  // 주문 생성 시점에 라인별 발주처를 스냅샷으로 남깁니다(키: buildPurchaseLineKey).
  // 구매자 응답 투영(toBuyerOrder)에 새 필드가 새지 않도록 주문 객체 밖의 Map으로 보관합니다.
  const purchaseSupplierSnapshots = new Map<string, string | null>();
  // 라인별 발주 전송 시각. 한 번 기록된 라인은 다시 전송 처리하지 않습니다(멱등).
  const purchaseSentAtByLineKey = new Map<string, string>();
  // 스냅샷이 없는 시드 주문은 현재 상품의 발주처로 대체하고, 상품이 없으면 null입니다.
  const resolvePurchaseLineSupplierId = (
    orderId: string,
    lineIndex: number,
    productId: string,
  ): string | null => {
    const lineKey = buildPurchaseLineKey(orderId, lineIndex);
    if (purchaseSupplierSnapshots.has(lineKey)) {
      return purchaseSupplierSnapshots.get(lineKey) ?? null;
    }
    return products.find((product) => product.id === productId)?.supplierId ?? null;
  };
  // 발주 전송 건너뜀 사유를 서버와 같은 순서로 판정합니다(없음 → 이미 전송 → 대기 아님 → 발주처 미지정 → 발주처 다름).
  const resolveMarkSentSkipReason = ({
    order,
    hasLine,
    lineIndex,
    productId,
    storageKey,
    supplierId,
  }: {
    order: (typeof orders)[number] | undefined;
    hasLine: boolean;
    lineIndex: number;
    productId: string | undefined;
    storageKey: string;
    supplierId: string;
  }): PurchaseSkipReason | null => {
    if (!order || !hasLine || productId === undefined) return 'NOT_FOUND';
    const stage = getPurchaseStage(order.status, purchaseSentAtByLineKey.get(storageKey));
    if (stage === 'sent') return 'ALREADY_SENT';
    if (stage !== 'waiting') return 'NOT_WAITING';
    const lineSupplierId = resolvePurchaseLineSupplierId(order.id, lineIndex, productId);
    if (lineSupplierId === null) return 'SUPPLIER_UNASSIGNED';
    return lineSupplierId === supplierId ? null : 'SUPPLIER_MISMATCH';
  };
  const buildPurchaseCollection = (): PurchaseSupplierGroup[] => {
    const lineSupplierIds = new Map<string, string | null>();
    for (const order of orders) {
      order.lines.forEach((line, lineIndex) => {
        lineSupplierIds.set(
          buildPurchaseLineKey(order.id, lineIndex),
          line.productId
            ? resolvePurchaseLineSupplierId(order.id, lineIndex, line.productId)
            : null,
        );
      });
    }
    return groupPurchaseLinesBySupplier({
      orders,
      lineSupplierIds,
      suppliers,
      sentAtByLineKey: purchaseSentAtByLineKey,
      now: new Date(),
    });
  };
  const claims: AdminClaim[] = structuredClone(mockClaims)
    .filter((claim): claim is Claim & { status: ClaimStatus } => claim.status !== 'withdrawn')
    .map((claim) => ({
      ...claim,
      adminMemo: '',
      statusHistory: [
        {
          status: claim.status,
          occurredAt: claim.requestedAt,
          note: '요청 접수',
        },
      ],
    }));
  const withdrawnBuyerClaims = structuredClone(
    mockClaims.filter((claim) => claim.status === 'withdrawn'),
  );
  const events: ShopEvent[] = structuredClone(mockEvents);
  let homeContent: AdminHomeContentInput = {
    heroSlides: structuredClone(mockHeroSlides),
    promoBanners: structuredClone(mockPromoBanners),
    serviceBenefits: structuredClone(mockServiceBenefits),
    featuredProductIds: products
      .filter((product) => product.isFeatured)
      .map((product) => product.id),
  };
  const previewStore = options.store;
  const readStoredServiceBenefits = (): ServiceBenefit[] | null => {
    try {
      const storedValue = previewStore?.getItem(HOME_SERVICE_BENEFITS_STORAGE_KEY);
      if (storedValue === null || storedValue === undefined) return null;
      const parsedValue: unknown = JSON.parse(storedValue);
      return normalizeServiceBenefits(parsedValue);
    } catch {
      return null;
    }
  };
  const refreshServiceBenefits = (): ServiceBenefit[] => {
    const storedBenefits = readStoredServiceBenefits();
    if (storedBenefits !== null) {
      homeContent = {
        ...homeContent,
        serviceBenefits: storedBenefits.map((benefit) => ({
          ...benefit,
          description: benefit.description ?? '',
        })),
      };
    }
    return homeContent.serviceBenefits.map((benefit) => ({
      ...benefit,
      description: benefit.description ?? '',
    }));
  };
  let productSequence = products.length + 1;
  let supplierSequence = suppliers.length + 1;
  let brandSequence = brands.length + 1;
  let ownedCouponSequence = ownedCoupons.length + 1;
  let adminCouponSequence = adminCoupons.length + 1;
  let pointSequence = adminPoints.length + 1;
  const orderReceiptsByIdempotencyKey = new Map<
    string,
    { fingerprint: string; receipt: OrderReceipt }
  >();
  const inFlightOrdersByIdempotencyKey = new Map<
    string,
    { fingerprint: string; promise: Promise<OrderReceipt> }
  >();
  let claimSequence = claims.length + 1;

  async function prepareMutation(options: RequestOptions | undefined, entityName: string) {
    await wait(config.mockLatencyMs, options?.signal);
    if (config.mockScenario === 'error') {
      throw new ApiError('NETWORK', '목 API 오류 시나리오입니다.');
    }
    if (config.mockScenario === 'empty') {
      throw new ApiError(
        'VALIDATION',
        `${entityName} 목 데이터를 수정할 수 없는 빈 시나리오입니다.`,
      );
    }
  }

  const couponToday = () => new Date().toISOString().slice(0, 10);
  const couponExpiry = (coupon: AdminCoupon) => {
    if (coupon.validityMode === 'issueDays') {
      const expiration = new Date();
      expiration.setDate(expiration.getDate() + Math.max(1, coupon.validityDays ?? 1));
      return `${expiration.toISOString().slice(0, 10)}T23:59:59+09:00`;
    }
    return `${coupon.endsAt}T23:59:59+09:00`;
  };
  const isCouponAvailableToMockBuyer = (coupon: AdminCoupon) => {
    const today = couponToday();
    return (
      coupon.status === 'active' &&
      (coupon.validityMode === 'issueDays' || (coupon.startsAt <= today && coupon.endsAt >= today))
    );
  };
  const findOwnedCoupon = (memberId: string, adminCouponId: string) =>
    ownedCoupons.find(
      (ownedCoupon) =>
        ownedCoupon.memberId === memberId && ownedCoupon.adminCouponId === adminCouponId,
    );
  // 대상 설정이 없는 운영 쿠폰은 전체 주문·전체 상품·전체 회원 대상의 주문 쿠폰입니다.
  const getCouponScope = (coupon: AdminCoupon) => ({
    couponType: coupon.couponType ?? ('ORDER' as const),
    targetType: coupon.targetType ?? ('ALL' as const),
    memberTarget: coupon.memberTarget ?? ('ALL' as const),
    productIds: [...(coupon.productIds ?? [])],
    categoryIds: [...(coupon.categoryIds ?? [])],
  });
  const issueOwnedCoupon = (coupon: AdminCoupon, memberId: string): MockOwnedCoupon => {
    const existing = findOwnedCoupon(memberId, coupon.id);
    if (existing) return existing;
    if (!isCouponAvailableToMockBuyer(coupon))
      throw new ApiError('VALIDATION', '현재 획득할 수 없는 쿠폰입니다.');
    if (coupon.issueLimit !== null && coupon.issuedCount >= coupon.issueLimit)
      throw new ApiError('VALIDATION', '쿠폰 발급 수량이 모두 소진되었습니다.');
    const ownedCoupon: MockOwnedCoupon = {
      id: `cpn-admin-${ownedCouponSequence++}`,
      adminCouponId: coupon.id,
      memberId,
      name: coupon.name,
      discountType: coupon.benefitType,
      discountValue: coupon.benefitValue,
      maxDiscountAmount: coupon.maxDiscountAmount ?? undefined,
      minOrderAmount: coupon.minimumOrderAmount,
      expiresAt: couponExpiry(coupon),
      isUsed: false,
      issuedAt: new Date().toISOString(),
      usedAt: null,
      ...getCouponScope(coupon),
    };
    ownedCoupons.unshift(ownedCoupon);
    toNumericCouponId(ownedCoupon.id);
    coupon.issuedCount += 1;
    return ownedCoupon;
  };
  const grantAutomaticCoupons = (memberId: string) => {
    for (const coupon of adminCoupons) {
      if (coupon.issueMethod === 'automatic' && isCouponAvailableToMockBuyer(coupon))
        issueOwnedCoupon(coupon, memberId);
    }
  };
  const toBuyerCoupon = (ownedCoupon: MockOwnedCoupon, catalogCoupon?: AdminCoupon): Coupon => {
    const { adminCouponId: _adminCouponId, memberId: _memberId, ...publicCoupon } = ownedCoupon;
    if (!catalogCoupon) return publicCoupon;
    return {
      ...publicCoupon,
      name: catalogCoupon.name,
      discountType: catalogCoupon.benefitType,
      discountValue: catalogCoupon.benefitValue,
      ...(catalogCoupon.maxDiscountAmount === null
        ? {}
        : { maxDiscountAmount: catalogCoupon.maxDiscountAmount }),
      minOrderAmount: catalogCoupon.minimumOrderAmount,
      expiresAt: couponExpiry(catalogCoupon),
      ...getCouponScope(catalogCoupon),
    };
  };
  function getOwnedBuyerCoupons(memberId: string): Coupon[] {
    grantAutomaticCoupons(memberId);
    return ownedCoupons
      .filter((ownedCoupon) => ownedCoupon.memberId === memberId)
      .flatMap((ownedCoupon) => {
        const catalogCoupon = adminCoupons.find(
          (coupon) => coupon.id === ownedCoupon.adminCouponId,
        );
        if (!catalogCoupon) return [];
        return [toBuyerCoupon(ownedCoupon, catalogCoupon)];
      });
  }
  function getCheckoutBuyerCoupons(memberId: string): Coupon[] {
    const today = couponToday();
    return getOwnedBuyerCoupons(memberId).filter((ownedCoupon) => {
      const privateOwnedCoupon = ownedCoupons.find((item) => item.id === ownedCoupon.id);
      const catalogCoupon = adminCoupons.find(
        (coupon) => coupon.id === privateOwnedCoupon?.adminCouponId,
      );
      return (
        !ownedCoupon.isUsed &&
        Boolean(catalogCoupon && isCouponAvailableToMockBuyer(catalogCoupon)) &&
        ownedCoupon.expiresAt.slice(0, 10) >= today
      );
    });
  }
  function getAvailableCouponOffers(memberId: string): CouponOffer[] {
    grantAutomaticCoupons(memberId);
    return adminCoupons
      .filter(isCouponAvailableToMockBuyer)
      .filter(
        (coupon) =>
          coupon.issuedCount < (coupon.issueLimit ?? Number.POSITIVE_INFINITY) ||
          Boolean(findOwnedCoupon(memberId, coupon.id)),
      )
      .map((coupon) => ({
        id: coupon.id,
        name: coupon.name,
        discountType: coupon.benefitType,
        discountValue: coupon.benefitValue,
        ...(coupon.maxDiscountAmount === null
          ? {}
          : { maxDiscountAmount: coupon.maxDiscountAmount }),
        minOrderAmount: coupon.minimumOrderAmount,
        expiresAt: couponExpiry(coupon),
        issueMethod: coupon.issueMethod,
        isAcquired: Boolean(findOwnedCoupon(memberId, coupon.id)),
        ...getCouponScope(coupon),
      }));
  }

  // 목록 응답: 지연 → 에러/빈 시나리오 처리 → 복사본 반환
  async function respondList<TItem>(
    items: readonly TItem[],
    options: RequestOptions = {},
  ): Promise<TItem[]> {
    await wait(config.mockLatencyMs, options.signal);
    if (config.mockScenario === 'error') {
      throw new ApiError('NETWORK', '목 API 오류 시나리오입니다.');
    }
    if (config.mockScenario === 'empty') return [];
    return structuredClone([...items]);
  }

  // 단건 응답: 없으면 NOT_FOUND
  async function respondOne<TItem>(
    found: TItem | undefined,
    entityName: string,
    options: RequestOptions = {},
  ): Promise<TItem> {
    await wait(config.mockLatencyMs, options.signal);
    if (config.mockScenario === 'error') {
      throw new ApiError('NETWORK', '목 API 오류 시나리오입니다.');
    }
    if (found === undefined || config.mockScenario === 'empty') {
      throw new ApiError('NOT_FOUND', `${entityName}을(를) 찾을 수 없습니다.`);
    }
    return structuredClone(found);
  }

  function pageItems<TItem>(items: readonly TItem[], params: PageParams = {}): PagedResult<TItem> {
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.max(1, params.pageSize ?? 20);
    return {
      items: structuredClone(items.slice((page - 1) * pageSize, page * pageSize)),
      page,
      pageSize,
      totalCount: items.length,
    };
  }

  // 소유 쿠폰 ID(문자열)를 서버 형식의 숫자 ID로 고정 매핑합니다. 사용·만료 여부와 무관하게 바뀌지 않습니다.
  const ownedCouponNumericIds = new Map<string, number>();
  const toNumericCouponId = (ownedCouponId: string): number => {
    const existing = ownedCouponNumericIds.get(ownedCouponId);
    if (existing !== undefined) return existing;
    const assigned = ownedCouponNumericIds.size + 1;
    ownedCouponNumericIds.set(ownedCouponId, assigned);
    return assigned;
  };
  for (const ownedCoupon of ownedCoupons) toNumericCouponId(ownedCoupon.id);
  const findOwnedCouponByNumericId = (memberId: string, numericId: number) =>
    ownedCoupons.find(
      (ownedCoupon) =>
        ownedCoupon.memberId === memberId &&
        ownedCouponNumericIds.get(ownedCoupon.id) === numericId,
    );

  const catalogCouponNumericIds = new Map<string, number>();
  const toNumericCatalogId = (catalogCouponId: string): number => {
    const existing = catalogCouponNumericIds.get(catalogCouponId);
    if (existing !== undefined) return existing;
    const assigned = catalogCouponNumericIds.size + 1;
    catalogCouponNumericIds.set(catalogCouponId, assigned);
    return assigned;
  };

  const mockCouponError = (status: number, serverCode: string, message: string) =>
    new ApiError('VALIDATION', message, { status, serverCode });

  interface MockPricingLine {
    productId: string;
    categoryId: string | null;
    skuId: string | null;
    amount: number;
    /** 이 품목에 쓸 상품 쿠폰(소유 쿠폰 ID) */
    ownedCouponId: string | null;
  }

  type MockCouponEvaluation =
    | { applicable: true; discount: number; matchedLines: MockPricingLine[] }
    | { applicable: false; reason: string; serverCode: string; message: string };

  // 쿠폰이 대상으로 삼는 품목만 고릅니다. 카테고리 대상은 하위 카테고리까지 포함합니다.
  const selectCouponTargetLines = (definition: AdminCoupon, lines: readonly MockPricingLine[]) => {
    const targetType = definition.targetType ?? 'ALL';
    if (targetType === 'ALL') return [...lines];
    if (targetType === 'PRODUCTS')
      return lines.filter((line) => definition.productIds?.includes(line.productId));
    const categoryIds = new Set(
      (definition.categoryIds ?? []).flatMap((categoryId) => [
        ...collectCategoryIdsWithDescendants(categories, categoryId),
      ]),
    );
    return lines.filter((line) => line.categoryId !== null && categoryIds.has(line.categoryId));
  };

  const calculateMockCouponDiscount = (definition: AdminCoupon, base: number) => {
    const rawDiscount =
      definition.benefitType === 'amount'
        ? definition.benefitValue
        : Math.floor((base * definition.benefitValue) / 100);
    return Math.min(base, rawDiscount, definition.maxDiscountAmount ?? base);
  };

  // 한 쿠폰이 지금 주문에 적용 가능한지와 단독 할인액을 서버 규칙에 맞춰 계산합니다.
  const evaluateMockCoupon = (
    buyerId: string,
    ownedCoupon: MockOwnedCoupon,
    lines: readonly MockPricingLine[],
    itemAmount: number,
    targetLine?: MockPricingLine,
  ): MockCouponEvaluation => {
    const definition = adminCoupons.find((candidate) => candidate.id === ownedCoupon.adminCouponId);
    const unavailable = (serverCode: string, reason: string, message: string) =>
      ({ applicable: false, reason, serverCode, message }) as const;
    if (
      !definition ||
      ownedCoupon.isUsed ||
      !isCouponAvailableToMockBuyer(definition) ||
      ownedCoupon.expiresAt.slice(0, 10) < couponToday()
    )
      return unavailable(
        'COUPON_NOT_APPLICABLE',
        'COUPON_NOT_APPLICABLE',
        '사용할 수 없는 쿠폰입니다.',
      );
    const memberTarget = definition.memberTarget ?? 'ALL';
    // 개인회원만 있는 서비스라 사업자 전용 쿠폰은 누구에게도 적용되지 않습니다.
    if (memberTarget === 'BUSINESS')
      return unavailable(
        'COUPON_MEMBER_TARGET_MISMATCH',
        'COUPON_MEMBER_TARGET_MISMATCH',
        '회원 유형이 맞지 않는 쿠폰입니다.',
      );
    const isProductCoupon = (definition.couponType ?? 'ORDER') === 'PRODUCT';
    const targetLines = selectCouponTargetLines(definition, targetLine ? [targetLine] : lines);
    if (targetLines.length === 0)
      return unavailable(
        'COUPON_TARGET_MISMATCH',
        'COUPON_TARGET_MISMATCH',
        '쿠폰을 쓸 수 있는 상품이 아닙니다.',
      );
    const base = targetLines.reduce((sum, line) => sum + line.amount, 0);
    if ((isProductCoupon ? base : itemAmount) < definition.minimumOrderAmount)
      return unavailable(
        'COUPON_MINIMUM_ORDER_NOT_MET',
        'COUPON_MINIMUM_ORDER_NOT_MET',
        '최소 주문 금액을 채우지 못했습니다.',
      );
    return {
      applicable: true,
      discount: calculateMockCouponDiscount(definition, base),
      matchedLines: targetLines,
    };
  };

  const buildMockPreviewCoupons = (
    buyerId: string,
    lines: readonly MockPricingLine[],
    itemAmount: number,
  ): OrderPreviewCoupon[] =>
    getCheckoutBuyerCoupons(buyerId).flatMap((buyerCoupon) => {
      const ownedCoupon = ownedCoupons.find((candidate) => candidate.id === buyerCoupon.id);
      const definition = adminCoupons.find(
        (candidate) => candidate.id === ownedCoupon?.adminCouponId,
      );
      if (!ownedCoupon || !definition) return [];
      const evaluation = evaluateMockCoupon(buyerId, ownedCoupon, lines, itemAmount);
      return [
        {
          memberCouponId: toNumericCouponId(ownedCoupon.id),
          couponId: toNumericCatalogId(definition.id),
          name: definition.name,
          couponType: definition.couponType ?? 'ORDER',
          discountType: definition.benefitType === 'amount' ? 'AMOUNT' : 'RATE',
          discountValue: definition.benefitValue,
          minOrderAmount: definition.minimumOrderAmount,
          maxDiscountAmount: definition.maxDiscountAmount,
          expectedDiscountAmount: evaluation.applicable ? evaluation.discount : 0,
          expiresAt: couponExpiry(definition),
          applicable: evaluation.applicable,
          unavailableReason: evaluation.applicable ? null : evaluation.reason,
          applicableSkuIds: evaluation.applicable
            ? evaluation.matchedLines.flatMap((line) =>
                line.skuId !== null && /^\d+$/.test(line.skuId) ? [Number(line.skuId)] : [],
              )
            : [],
        } satisfies OrderPreviewCoupon,
      ];
    });

  interface MockPricingInput {
    buyer: MockMember;
    lines: readonly MockPricingLine[];
    orderCouponId: string | null;
    pointsToUse: number;
    /** 미리보기는 적립금을 가능한 만큼으로 줄여 보여 주고, 주문은 초과하면 거절합니다. */
    isPointsClamped: boolean;
  }

  // 주문서 미리보기와 주문 생성이 같은 금액을 내도록 하는 목 전용 계산입니다. 서버 규칙(#283)을 흉내 냅니다.
  const priceMockCheckout = (pricingInput: MockPricingInput) => {
    const { buyer, lines, orderCouponId, pointsToUse, isPointsClamped } = pricingInput;
    const itemAmount = lines.reduce((sum, line) => sum + line.amount, 0);
    const productCouponIds = lines.flatMap((line) =>
      line.ownedCouponId === null ? [] : [line.ownedCouponId],
    );
    const selectedCouponIds = [...productCouponIds, ...(orderCouponId ? [orderCouponId] : [])];
    if (new Set(selectedCouponIds).size !== selectedCouponIds.length)
      throw mockCouponError(400, 'INVALID_INPUT', '같은 쿠폰을 두 곳에 쓸 수 없습니다.');
    if (!Number.isInteger(pointsToUse) || pointsToUse < 0)
      throw new ApiError('VALIDATION', '사용할 적립금을 확인해 주세요.');
    if (
      selectedCouponIds.length > 0 &&
      pointsToUse > 0 &&
      adminSettings.couponWithPointsAllowed === false
    )
      throw mockCouponError(
        409,
        'COUPON_WITH_POINTS_NOT_ALLOWED',
        '쿠폰과 적립금은 함께 쓸 수 없습니다.',
      );
    if (
      productCouponIds.length > 0 &&
      orderCouponId &&
      adminSettings.productAndOrderCouponAllowed === false
    )
      throw mockCouponError(
        409,
        'COUPON_NOT_COMBINABLE',
        '상품 쿠폰과 주문 쿠폰은 함께 쓸 수 없습니다.',
      );

    // 1) 첫 구매 할인 2) 상품 쿠폰 3) 주문 쿠폰 순으로, 남은 금액을 넘지 않게 뺍니다.
    let remaining = itemAmount;
    const hasPriorOrder = orders.some(
      (order) => order.memberId === buyer.id && order.status !== 'canceled',
    );
    const firstPurchaseDiscountAmount =
      adminSettings.firstPurchaseEnabled &&
      !hasPriorOrder &&
      itemAmount >= adminSettings.firstPurchaseMinimumOrder
        ? Math.min(
            remaining,
            adminSettings.firstPurchaseBenefitType === 'amount'
              ? adminSettings.firstPurchaseBenefitValue
              : Math.min(
                  Math.floor((remaining * adminSettings.firstPurchaseBenefitValue) / 100),
                  adminSettings.firstPurchaseMaxDiscount > 0
                    ? adminSettings.firstPurchaseMaxDiscount
                    : remaining,
                ),
          )
        : 0;
    remaining -= firstPurchaseDiscountAmount;

    const findSelectedCoupon = (ownedCouponId: string, couponKind: 'PRODUCT' | 'ORDER') => {
      const ownedCoupon = ownedCoupons.find(
        (candidate) => candidate.id === ownedCouponId && candidate.memberId === buyer.id,
      );
      if (!ownedCoupon) throw mockCouponError(404, 'COUPON_NOT_FOUND', '쿠폰을 찾을 수 없습니다.');
      const definition = adminCoupons.find(
        (candidate) => candidate.id === ownedCoupon.adminCouponId,
      );
      if ((definition?.couponType ?? 'ORDER') !== couponKind)
        throw mockCouponError(
          400,
          'COUPON_TYPE_MISMATCH',
          '상품 쿠폰은 주문 상품에, 주문 쿠폰은 주문에 골라 주세요.',
        );
      return ownedCoupon;
    };
    let couponDiscountAmount = 0;
    for (const line of lines) {
      if (line.ownedCouponId === null) continue;
      const evaluation = evaluateMockCoupon(
        buyer.id,
        findSelectedCoupon(line.ownedCouponId, 'PRODUCT'),
        lines,
        itemAmount,
        line,
      );
      if (!evaluation.applicable)
        throw mockCouponError(409, evaluation.serverCode, evaluation.message);
      const discount = Math.min(remaining, evaluation.discount);
      couponDiscountAmount += discount;
      remaining -= discount;
    }
    if (orderCouponId) {
      const evaluation = evaluateMockCoupon(
        buyer.id,
        findSelectedCoupon(orderCouponId, 'ORDER'),
        lines,
        itemAmount,
      );
      if (!evaluation.applicable)
        throw mockCouponError(409, evaluation.serverCode, evaluation.message);
      const discount = Math.min(remaining, evaluation.discount);
      couponDiscountAmount += discount;
      remaining -= discount;
    }
    const discountAmount = itemAmount - remaining;

    const maxUsablePoints = Math.min(buyer.pointBalance, remaining);
    if (!isPointsClamped && pointsToUse > remaining)
      throw mockCouponError(
        400,
        'POINTS_EXCEED_ORDER',
        '주문 금액보다 많은 적립금을 사용할 수 없습니다.',
      );
    if (!isPointsClamped && pointsToUse > buyer.pointBalance)
      throw mockCouponError(409, 'POINTS_INSUFFICIENT', '보유 적립금이 부족합니다.');
    const pointsUsed = isPointsClamped ? Math.min(pointsToUse, maxUsablePoints) : pointsToUse;
    const shippingBasis = adminSettings.freeShippingScope === 'all' ? itemAmount : remaining;
    const isFreeShipping =
      adminSettings.freeShippingEnabled && shippingBasis >= adminSettings.freeShippingThreshold;
    const shippingFee =
      itemAmount === 0 || isFreeShipping || adminSettings.baseFeeMode === 'included'
        ? 0
        : adminSettings.baseShippingFee;
    return {
      itemAmount,
      discountAmount,
      couponDiscountAmount,
      firstPurchaseDiscountAmount,
      pointsUsed,
      maxUsablePoints,
      shippingFee,
      paymentTotal: Math.max(0, remaining - pointsUsed + shippingFee),
      usedOwnedCouponIds: selectedCouponIds,
    };
  };

  // 목 주문 생성 본문. 주문 생성과 주문서 주문(createFromCheckout)이 같은 금액 계산·사용 처리를 씁니다.
  async function createMockOrder(
    input: CreateOrderInput,
    lineCouponIds: readonly (string | null)[] | undefined,
    options: RequestOptions | undefined,
  ): Promise<OrderReceipt> {
    const buyerMember = await getCurrentMember();
    const key = input.idempotencyKey?.trim();
    if (input.idempotencyKey !== undefined && !key)
      throw new ApiError('VALIDATION', '주문 재시도 키가 비어 있습니다.');
    const { idempotencyKey: _idempotencyKey, ...requestPayload } = input;
    const fingerprint = JSON.stringify(requestPayload);
    const scopedKey = key ? `${buyerMember.id}:${key}` : undefined;
    if (scopedKey) {
      const previousRequest = orderReceiptsByIdempotencyKey.get(scopedKey);
      if (previousRequest) {
        if (previousRequest.fingerprint !== fingerprint) {
          throw new ApiError(
            'VALIDATION',
            '이미 처리된 주문 키를 다른 요청 내용에 사용할 수 없습니다.',
          );
        }
        return structuredClone(previousRequest.receipt);
      }
      const inFlightRequest = inFlightOrdersByIdempotencyKey.get(scopedKey);
      if (inFlightRequest) {
        if (inFlightRequest.fingerprint !== fingerprint) {
          throw new ApiError(
            'VALIDATION',
            '처리 중인 주문 키를 다른 요청 내용에 사용할 수 없습니다.',
          );
        }
        return structuredClone(await inFlightRequest.promise);
      }
    }
    const createOrder = async (): Promise<OrderReceipt> => {
      await wait(config.mockLatencyMs, options?.signal);
      grantAutomaticCoupons(buyerMember.id);
      if (config.mockScenario === 'error') {
        throw new ApiError('NETWORK', '목 API 오류 시나리오입니다.');
      }
      if (input.lines.length === 0) {
        throw new ApiError('VALIDATION', '주문할 상품을 선택해 주세요.');
      }

      let productTotal = 0;
      const skuReservations = new Map<
        string,
        { product: AdminProduct; skuId: string; quantity: number }
      >();
      const orderLines: Order['lines'] = [];
      // orderLines와 같은 인덱스로, 주문 시점의 라인별 발주처 ID를 모읍니다.
      const orderLineSupplierIds: (string | null)[] = [];
      for (const orderLine of input.lines) {
        if (!Number.isInteger(orderLine.quantity) || orderLine.quantity < 1) {
          throw new ApiError('VALIDATION', '상품 수량을 확인해 주세요.');
        }
        const adminProduct = products.find((product) => product.id === orderLine.productId);
        const product = adminProduct ? toBuyerProduct(adminProduct) : undefined;
        if (
          !adminProduct ||
          !isBuyerVisibleProduct(adminProduct) ||
          !product ||
          !canBuyNow(product)
        ) {
          throw new ApiError('VALIDATION', '주문할 수 없는 상품이 포함되어 있습니다.');
        }
        // 주문서 주문은 옵션 ID 없이 SKU ID만 보냅니다. 미리보기와 같은 SKU 금액을 쓰도록 SKU를 직접 찾습니다.
        const requestedSku =
          orderLine.optionId === null && orderLine.skuId
            ? product.skus?.find((candidate) => candidate.id === orderLine.skuId)
            : undefined;
        const option = requestedSku
          ? {
              isAvailable: requestedSku.isAvailable,
              optionLabel: requestedSku.optionLabels.join(' / '),
              priceDelta: requestedSku.priceDelta,
              sku: requestedSku,
            }
          : resolveCartOption(product, orderLine.optionId);
        if (!option.isAvailable) {
          throw new ApiError('VALIDATION', '상품 옵션을 다시 선택해 주세요.');
        }
        if (option.sku) {
          const adminSku = adminProduct.skus?.find((candidate) => candidate.id === option.sku?.id);
          if (!adminSku || adminSku.salesStatus !== 'active' || adminSku.stockCount < 1) {
            throw new ApiError('VALIDATION', '선택한 상품 옵션을 구매할 수 없습니다.');
          }
          const reservationKey = `${adminProduct.id}:${option.sku.id}`;
          const previous = skuReservations.get(reservationKey);
          const reservedQuantity = (previous?.quantity ?? 0) + orderLine.quantity;
          if (reservedQuantity > adminSku.stockCount) {
            throw new ApiError('VALIDATION', '선택한 상품 옵션의 재고가 부족합니다.');
          }
          skuReservations.set(reservationKey, {
            product: adminProduct,
            skuId: option.sku.id,
            quantity: reservedQuantity,
          });
        }
        productTotal += ((product.price ?? 0) + option.priceDelta) * orderLine.quantity;
        orderLineSupplierIds.push(adminProduct.supplierId ?? null);
        orderLines.push({
          productId: product.id,
          productName: product.name,
          unitPrice: (product.price ?? 0) + option.priceDelta,
          quantity: orderLine.quantity,
          optionId: orderLine.optionId,
          skuId: option.sku?.id ?? null,
          optionLabel: option.optionLabel,
        });
      }

      const orderCouponId = input.couponId;
      const pricing = priceMockCheckout({
        buyer: buyerMember,
        lines: orderLines.map((orderLine, lineIndex) => {
          if (!orderLine.productId) throw new ApiError('VALIDATION', '상품 정보를 확인해 주세요.');
          const lineProduct = products.find((candidate) => candidate.id === orderLine.productId);
          return {
            productId: orderLine.productId,
            categoryId: lineProduct?.categoryId ?? null,
            skuId: orderLine.skuId ?? null,
            amount: orderLine.unitPrice * orderLine.quantity,
            ownedCouponId: lineCouponIds?.[lineIndex] ?? null,
          };
        }),
        orderCouponId,
        pointsToUse: input.pointsToUse,
        isPointsClamped: false,
      });
      const {
        discountAmount: discountTotal,
        pointsUsed,
        shippingFee,
        paymentTotal,
        couponDiscountAmount,
        firstPurchaseDiscountAmount,
      } = pricing;
      const now = new Date();
      const timestamp = now
        .toISOString()
        .replace(/[-:TZ.]/g, '')
        .slice(0, 14);
      const orderNumber = `${timestamp}-${String(++orderSequence).padStart(4, '0')}`;
      const newOrder: AdminOrder = {
        id: `ord-${orderNumber}`,
        orderNumber,
        orderedAt: now.toISOString(),
        status: 'paymentPending',
        memberId: buyerMember.id,
        lines: orderLines,
        productTotal,
        shippingFee,
        discountTotal,
        couponDiscountAmount,
        firstPurchaseDiscountAmount,
        pointUsed: pointsUsed,
        paymentTotal,
        shippingAddress: structuredClone(input.shippingAddress),
        trackingCarrier: null,
        trackingNumber: null,
        adminMemo: '',
        statusHistory: [
          {
            status: 'paymentPending',
            occurredAt: now.toISOString(),
            note: '주문 접수',
          },
        ],
        usedCouponId: orderCouponId ?? pricing.usedOwnedCouponIds[0] ?? null,
        usedCouponIds: [...pricing.usedOwnedCouponIds],
      };
      for (const reservation of skuReservations.values()) {
        const sku = reservation.product.skus?.find((item) => item.id === reservation.skuId);
        if (sku) sku.stockCount -= reservation.quantity;
        if (
          reservation.product.autoSoldOut !== false &&
          reservation.product.skus?.length &&
          reservation.product.skus.every(
            (item) => item.salesStatus !== 'active' || item.stockCount < 1,
          )
        ) {
          reservation.product.stockStatus = 'soldOut';
        }
      }
      for (const usedOwnedCouponId of pricing.usedOwnedCouponIds) {
        const usedOwnedCoupon = ownedCoupons.find(
          (candidate) => candidate.id === usedOwnedCouponId,
        );
        const usedDefinition = adminCoupons.find(
          (candidate) => candidate.id === usedOwnedCoupon?.adminCouponId,
        );
        if (!usedOwnedCoupon || !usedDefinition) continue;
        usedOwnedCoupon.isUsed = true;
        usedDefinition.usedCount += 1;
      }
      if (pointsUsed > 0) {
        const point: AdminPoint = {
          id: `pt-order-${pointSequence++}`,
          memberId: buyerMember.id,
          description: '주문 적립금 사용',
          reason: '주문 적립금 사용',
          amount: -pointsUsed,
          occurredAt: now.toISOString(),
          expiresAt: null,
        };
        adminPoints.unshift(point);
        buyerMember.pointBalance -= pointsUsed;
      }
      orders.unshift(newOrder);
      // 주문이 확정된 뒤에만 스냅샷을 남깁니다. 이후 상품 발주처를 바꿔도 이 주문은 원래 발주처로 묶입니다.
      orderLineSupplierIds.forEach((supplierId, lineIndex) => {
        purchaseSupplierSnapshots.set(buildPurchaseLineKey(newOrder.id, lineIndex), supplierId);
      });
      const receipt = {
        orderNumber,
        productTotal,
        discountTotal,
        couponDiscountAmount,
        firstPurchaseDiscountAmount,
        shippingFee,
        pointsUsed,
        paymentTotal,
      };
      return structuredClone(receipt);
    };
    if (!scopedKey) return createOrder();
    const operation = createOrder();
    inFlightOrdersByIdempotencyKey.set(scopedKey, {
      fingerprint,
      promise: operation,
    });
    try {
      const receipt = await operation;
      orderReceiptsByIdempotencyKey.set(scopedKey, {
        fingerprint,
        receipt,
      });
      return structuredClone(receipt);
    } finally {
      inFlightOrdersByIdempotencyKey.delete(scopedKey);
    }
  }

  const api: ShopApi = {
    dashboard: {
      async getAdminSummary(period, options) {
        await wait(config.mockLatencyMs, options?.signal);
        if (config.mockScenario === 'error') {
          throw new ApiError('NETWORK', '목 API 오류 시나리오입니다.');
        }

        const now = new Date();
        const from = new Date(now);
        if (period === 'TODAY') {
          from.setHours(0, 0, 0, 0);
        } else {
          from.setTime(now.getTime() - (period === 'WEEK' ? 7 : 30) * 24 * 60 * 60 * 1000);
        }
        const fromTimestamp = from.getTime();
        const nowTimestamp = now.getTime();
        const isWithinPeriod = (date: string) => {
          const timestamp = Date.parse(date);
          return (
            Number.isFinite(timestamp) && timestamp >= fromTimestamp && timestamp <= nowTimestamp
          );
        };
        const dashboardOrders = orders.map((order, index) => ({
          ...order,
          orderedAt: new Date(nowTimestamp - index * 6 * 24 * 60 * 60 * 1000).toISOString(),
        }));
        const dashboardMembers = members.map((member, index) => ({
          ...member,
          joinedAt: new Date(nowTimestamp - index * 14 * 24 * 60 * 60 * 1000).toISOString(),
        }));
        const periodOrders =
          config.mockScenario === 'empty'
            ? []
            : dashboardOrders.filter((order) => isWithinPeriod(order.orderedAt));
        const paidOrders = periodOrders.filter(
          (order) =>
            order.status === 'paid' ||
            order.status === 'preparing' ||
            order.status === 'shipping' ||
            order.status === 'delivered',
        );
        const periodMembers =
          config.mockScenario === 'empty'
            ? []
            : dashboardMembers.filter((member) => isWithinPeriod(member.joinedAt));
        const pendingInquiries =
          config.mockScenario === 'empty'
            ? []
            : refreshInquiries().filter((inquiry) => inquiry.status === 'waiting');

        return {
          period,
          from: from.toISOString(),
          paidOrderCount: paidOrders.length,
          salesAmount: paidOrders.reduce((total, order) => total + order.paymentTotal, 0),
          newMemberCount: periodMembers.length,
          pendingInquiryCount: pendingInquiries.length,
        };
      },
    },
    suppliers: {
      adminList: (options) => respondList(suppliers, options),
      async saveAdmin(input: AdminSupplierInput, options) {
        await prepareMutation(options, '발주처');
        if (
          !input.companyName.trim() ||
          !input.contactName.trim() ||
          !input.contactPhone.trim() ||
          !input.contactEmail.trim() ||
          (input.orderChannel === 'email' && !input.orderEmail?.trim()) ||
          (input.orderChannel === 'fax' && !input.orderFax?.trim())
        ) {
          throw new ApiError('VALIDATION', '발주처 필수 정보를 입력해 주세요.');
        }
        const orderDeadlineDays = input.orderDeadlineDays ?? DEFAULT_ORDER_DEADLINE_DAYS;
        if (
          !Number.isInteger(orderDeadlineDays) ||
          orderDeadlineDays < MIN_ORDER_DEADLINE_DAYS ||
          orderDeadlineDays > MAX_ORDER_DEADLINE_DAYS
        ) {
          throw new ApiError(
            'VALIDATION',
            `발주 마감 기한은 ${MIN_ORDER_DEADLINE_DAYS}~${MAX_ORDER_DEADLINE_DAYS}일 사이의 정수로 입력해 주세요.`,
          );
        }
        if (input.autoOrderEnabled !== undefined && typeof input.autoOrderEnabled !== 'boolean') {
          throw new ApiError('VALIDATION', '자동 발주 설정 값을 확인해 주세요.');
        }
        const currentIndex = input.id
          ? suppliers.findIndex((supplier) => supplier.id === input.id)
          : -1;
        if (input.id && currentIndex < 0)
          throw new ApiError('NOT_FOUND', '발주처를 찾을 수 없습니다.');
        const nextSupplier: AdminSupplier = {
          ...structuredClone(input),
          id: input.id ?? `sup-${String(supplierSequence++).padStart(3, '0')}`,
          orderDeadlineDays,
          autoOrderEnabled: input.autoOrderEnabled ?? false,
          orderEmail: input.orderChannel === 'email' ? (input.orderEmail?.trim() ?? null) : null,
          orderFax: input.orderChannel === 'fax' ? (input.orderFax?.trim() ?? null) : null,
        };
        if (currentIndex < 0) suppliers.unshift(nextSupplier);
        else suppliers[currentIndex] = nextSupplier;
        return structuredClone(nextSupplier);
      },
      async deleteAdmin(supplierId, options) {
        await prepareMutation(options, '발주처');
        const supplierIndex = suppliers.findIndex((supplier) => supplier.id === supplierId);
        if (supplierIndex < 0) throw new ApiError('NOT_FOUND', '발주처를 찾을 수 없습니다.');
        if (products.some((product) => product.supplierId === supplierId)) {
          throw new ApiError('VALIDATION', '상품에 연결된 발주처는 삭제할 수 없습니다.');
        }
        suppliers.splice(supplierIndex, 1);
      },
    },
    purchaseOrders: {
      getCollection: (options) => respondList(buildPurchaseCollection(), options),
      async markSent(input: PurchaseMarkSentInput, options) {
        await prepareMutation(options, '발주');
        const supplier = suppliers.find((item) => item.id === input.supplierId);
        if (!supplier) throw new ApiError('NOT_FOUND', '발주처를 찾을 수 없습니다.');
        const sentAt = new Date().toISOString();
        const updatedLines: PurchaseLineKey[] = [];
        const skippedLines: PurchaseMarkSentSkippedLine[] = [];
        for (const lineKey of input.lineKeys) {
          const order = orders.find((item) => item.id === lineKey.orderId);
          const line = order?.lines[lineKey.lineIndex];
          const storageKey = buildPurchaseLineKey(lineKey.orderId, lineKey.lineIndex);
          const skipReason = resolveMarkSentSkipReason({
            order,
            hasLine: line !== undefined,
            lineIndex: lineKey.lineIndex,
            productId: line?.productId,
            storageKey,
            supplierId: supplier.id,
          });
          if (skipReason !== null) {
            skippedLines.push({
              key: { orderId: lineKey.orderId, lineIndex: lineKey.lineIndex },
              reason: skipReason,
            });
            continue;
          }
          purchaseSentAtByLineKey.set(storageKey, sentAt);
          updatedLines.push({ orderId: lineKey.orderId, lineIndex: lineKey.lineIndex });
        }
        return {
          updated: updatedLines.length,
          skipped: skippedLines.length,
          sentAt: updatedLines.length > 0 ? sentAt : null,
          updatedLines,
          skippedLines,
        };
      },
    },
    products: {
      async listCatalog(params = {}, options) {
        const keyword = params.keyword?.trim().toLowerCase() ?? '';
        const categoryIds = getCategoryIds(categories, params.categoryId);
        const brandFilters = new Set(params.brand ?? []);
        const certificationFilters = new Set(params.certification ?? []);
        const filteredProducts = products.filter((product) => {
          if (!isBuyerVisibleProduct(product)) return false;
          if (params.collection === 'featured' && !product.isFeatured) return false;
          if (
            params.collection === 'discounted' &&
            (!product.priceVisible ||
              product.listPrice === null ||
              product.price === null ||
              product.listPrice <= product.price)
          ) {
            return false;
          }
          const matchesCategory = categoryIds === null || categoryIds.has(product.categoryId);
          const matchesBrand = brandFilters.size === 0 || brandFilters.has(product.brand);
          const matchesCertification =
            certificationFilters.size === 0 ||
            [...certificationFilters].some((certification) =>
              product.certifications.includes(certification),
            );
          const matchesPrice =
            params.minPrice === undefined && params.maxPrice === undefined
              ? true
              : product.priceVisible &&
                (params.minPrice === undefined || product.price >= params.minPrice) &&
                (params.maxPrice === undefined || product.price <= params.maxPrice);
          const matchesStock = !params.excludeSoldOut || product.stockStatus !== 'soldOut';
          return (
            matchesCategory &&
            matchesKeyword(product, keyword) &&
            matchesBrand &&
            matchesCertification &&
            matchesPrice &&
            matchesStock
          );
        });
        const page = Math.max(1, params.page ?? 1);
        const pageSize = Math.max(1, params.pageSize ?? DEFAULT_PAGE_SIZE);
        const allItems = await respondList(filteredProducts, options);
        const sortedItems = [...allItems];
        sortedItems.sort((left, right) => {
          const leftIsSoldOut = left.stockStatus === 'soldOut';
          const rightIsSoldOut = right.stockStatus === 'soldOut';
          if (leftIsSoldOut !== rightIsSoldOut) return leftIsSoldOut ? 1 : -1;

          if (params.sortBy === 'priceAsc' || params.sortBy === 'priceDesc') {
            const direction = params.sortBy === 'priceAsc' ? 1 : -1;
            const leftPrice = left.priceVisible ? left.price : null;
            const rightPrice = right.priceVisible ? right.price : null;
            if (leftPrice === null) return rightPrice === null ? 0 : 1;
            if (rightPrice === null) return -1;
            return (leftPrice - rightPrice) * direction;
          }
          if (params.sortBy === 'newest') {
            return right.createdAt.localeCompare(left.createdAt);
          }
          if (params.sortBy === 'ratingDesc') {
            if (left.rating === null) return right.rating === null ? 0 : 1;
            if (right.rating === null) return -1;
            return right.rating - left.rating;
          }
          return 0;
        });
        return {
          items: sortedItems.slice((page - 1) * pageSize, page * pageSize).map(toBuyerProduct),
          page,
          pageSize,
          totalCount: sortedItems.length,
        };
      },
      async getById(productId, options) {
        return toBuyerProduct(
          await respondOne(
            products.find((product) => product.id === productId && isBuyerVisibleProduct(product)),
            '상품',
            options,
          ),
        );
      },
      async getDetailById(productId, options) {
        return this.getById(productId, options);
      },
      async suggest(keyword, options) {
        const normalizedKeyword = keyword.trim().toLowerCase();
        if (normalizedKeyword === '') return [];
        const matches = products
          .filter(isBuyerVisibleProduct)
          .filter((product) => matchesKeyword(product, normalizedKeyword))
          .slice(0, 5)
          .map(({ id, name, brand }) => ({ productId: id, name, brand }));
        return respondList(matches, options);
      },
      async facets(params = {}, options): Promise<ProductFacets> {
        await wait(config.mockLatencyMs, options?.signal);
        if (config.mockScenario === 'error') {
          throw new ApiError('NETWORK', '목 API 오류 시나리오입니다.');
        }
        if (config.mockScenario === 'empty') {
          return {
            totalCount: 0,
            keywordTotalCount: 0,
            categories: [],
            brands: [],
            certifications: [],
          };
        }
        return buildFacets(products, categories, params);
      },
      async listRelated(productId, params = {}, options): Promise<Product[]> {
        const relatedProducts = await respondList(
          selectRelatedProducts(products, categories, productId, normalizeLimit(params.limit)),
          options,
        );
        return relatedProducts.map(toBuyerProduct);
      },
      async listCatalogRecommended(params = {}, options) {
        const recommendedProducts = await respondList(
          selectRecommendedProducts(products, normalizeLimit(params.limit)),
          options,
        );
        return recommendedProducts.map(toBuyerProduct);
      },
      async listReviews(productId, params = {}, options): Promise<PagedResult<ProductReview>> {
        const page = Math.max(1, params.page ?? 1);
        const pageSize = Math.max(1, params.pageSize ?? DEFAULT_PAGE_SIZE);
        const productReviewsPage = await respondList(
          productReviews
            .filter((review) => review.isVisible)
            .filter((review) => review.productId === productId)
            // 목 리뷰 데이터에는 사진 필드가 없어 포토 리뷰 필터는 빈 목록을 돌려줍니다.
            .filter(() => params.photoOnly !== true)
            .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
            .map(({ isVisible: _isVisible, adminMemo: _adminMemo, adminReply, ...review }) => ({
              ...review,
              optionLabel: review.optionLabel ?? null,
              ...(adminReply.trim() ? { adminReply } : {}),
            })),
          options,
        );
        return {
          items: productReviewsPage.slice((page - 1) * pageSize, page * pageSize),
          page,
          pageSize,
          totalCount: productReviewsPage.length,
        };
      },
      async getReviewSummary(productId, options): Promise<ProductReviewSummary> {
        const visibleProductReviews = await respondList(
          productReviews.filter((review) => review.isVisible && review.productId === productId),
          options,
        );
        const ratingCounts: ProductReviewSummary['ratingCounts'] = {
          1: 0,
          2: 0,
          3: 0,
          4: 0,
          5: 0,
        };
        let ratingTotal = 0;
        for (const review of visibleProductReviews) {
          switch (review.rating) {
            case 1:
              ratingCounts[1] += 1;
              ratingTotal += 1;
              break;
            case 2:
              ratingCounts[2] += 1;
              ratingTotal += 2;
              break;
            case 3:
              ratingCounts[3] += 1;
              ratingTotal += 3;
              break;
            case 4:
              ratingCounts[4] += 1;
              ratingTotal += 4;
              break;
            case 5:
              ratingCounts[5] += 1;
              ratingTotal += 5;
              break;
          }
        }
        return {
          productId,
          averageRating:
            visibleProductReviews.length === 0
              ? null
              : Math.round((ratingTotal / visibleProductReviews.length) * 10) / 10,
          totalCount: visibleProductReviews.length,
          ratingCounts,
          photoReviewCount: 0,
        };
      },
      adminList(options) {
        return respondList(products, options);
      },
      async adminPage() {
        throw new ApiError('NOT_IMPLEMENTED', 'Swagger 관리자 상품 페이지는 실제 API 전용입니다.');
      },
      async getAdminById() {
        throw new ApiError('NOT_IMPLEMENTED', 'Swagger 관리자 상품 상세는 실제 API 전용입니다.');
      },
      async createAdmin(input: AdminProductCreateInput, options) {
        await prepareMutation(options, '상품');
        const status = input.status ?? 'ON_SALE';
        if (status === 'DELETED') {
          throw new ApiError('VALIDATION', '삭제된 상태는 상품 등록·수정에서 지정할 수 없습니다.');
        }
        if (status !== 'HIDDEN' && !input.skus?.length) {
          throw new ApiError(
            'VALIDATION',
            '고객에게 노출하는 상품은 SKU를 하나 이상 등록해 주세요.',
          );
        }
        const productId = `prd-admin-${String(productSequence++).padStart(4, '0')}`;
        const createdAt = new Date().toISOString();
        const createdProduct: AdminProduct = {
          id: productId,
          name: input.name,
          brand: input.brand ?? '',
          categoryId:
            input.categoryId === undefined ? (categories[0]?.id ?? '') : String(input.categoryId),
          price: input.basePrice,
          listPrice: input.listPrice ?? null,
          priceVisible: input.priceVisible ?? true,
          stockStatus: status === 'SOLD_OUT' ? 'soldOut' : 'inStock',
          thumbnailUrl: input.imageUrl ?? input.images?.[0]?.url ?? null,
          summary: input.summary ?? '',
          detailDescription: input.description ?? '',
          detailDescriptionFormat: input.descriptionFormat === 'RICH_V1' ? 'rich-v1' : 'plain',
          modelName: input.modelName ?? null,
          images: (input.images ?? []).map((image, index) => ({
            id: `${productId}-image-${index + 1}`,
            url: image.url,
            alt: image.alt ?? '',
          })),
          options: [],
          specifications: structuredClone(input.specifications ?? []),
          certifications: [...(input.certifications ?? [])],
          shipping: {
            method: '',
            estimate: input.shippingEstimate ?? '',
            fee: 0,
            countryOfOrigin: input.countryOfOrigin ?? '',
            policy: '',
          },
          purchaseNotices: [],
          rating: null,
          reviewCount: 0,
          createdAt,
          isFeatured: input.featured ?? false,
          supplierId: input.supplierId === undefined ? undefined : String(input.supplierId),
          productCode: input.productCode,
          stockCount: (input.skus ?? []).reduce((total, sku) => total + sku.stock, 0),
          autoSoldOut: true,
          salesStatus: status === 'HIDDEN' ? 'paused' : 'active',
          isVisible: status !== 'HIDDEN',
          skus: (input.skus ?? []).map((sku, index) => ({
            id: `${productId}-sku-${index + 1}`,
            optionLabels: [sku.optionName],
            productCode: input.productCode ?? '',
            priceDelta: sku.price - input.basePrice,
            stockCount: sku.stock,
            salesStatus: 'active',
            imageId: null,
          })),
        };
        products.unshift(createdProduct);
        if (createdProduct.isFeatured) {
          homeContent.featuredProductIds = [...homeContent.featuredProductIds, productId];
        }
        return structuredClone(toAdminProductDetailResponse(createdProduct));
      },
      async updateAdmin(productId, input: AdminProductUpdateInput, options) {
        await prepareMutation(options, '상품');
        if (input.status === 'DELETED') {
          throw new ApiError('VALIDATION', '삭제된 상태는 상품 등록·수정에서 지정할 수 없습니다.');
        }
        const productIndex = products.findIndex((product) => product.id === productId);
        const existingProduct = products[productIndex];
        if (!existingProduct) throw new ApiError('NOT_FOUND', '상품을 찾을 수 없습니다.');
        const status = input.status;
        const nextProduct: AdminProduct = {
          ...existingProduct,
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.categoryId === undefined ? {} : { categoryId: String(input.categoryId) }),
          ...(input.brand === undefined ? {} : { brand: input.brand }),
          ...(input.basePrice === undefined ? {} : { price: input.basePrice }),
          ...(input.listPrice === undefined
            ? {}
            : { listPrice: input.listPrice === 0 ? null : input.listPrice }),
          ...(input.priceVisible === undefined ? {} : { priceVisible: input.priceVisible }),
          ...(input.description === undefined ? {} : { detailDescription: input.description }),
          ...(input.descriptionFormat === undefined
            ? {}
            : {
                detailDescriptionFormat:
                  input.descriptionFormat === 'RICH_V1' ? 'rich-v1' : 'plain',
              }),
          ...(input.imageUrl === undefined
            ? {}
            : { thumbnailUrl: input.imageUrl === '' ? null : input.imageUrl }),
          ...(input.images === undefined
            ? {}
            : {
                images: input.images.map((image, index) => ({
                  id: `${productId}-image-${index + 1}`,
                  url: image.url,
                  alt: image.alt ?? '',
                })),
                thumbnailUrl: input.images[0]?.url ?? null,
              }),
          ...(input.summary === undefined ? {} : { summary: input.summary }),
          ...(input.modelName === undefined ? {} : { modelName: input.modelName || null }),
          shipping: {
            ...existingProduct.shipping,
            ...(input.countryOfOrigin === undefined
              ? {}
              : { countryOfOrigin: input.countryOfOrigin }),
            ...(input.shippingEstimate === undefined ? {} : { estimate: input.shippingEstimate }),
          },
          ...(input.specifications === undefined
            ? {}
            : { specifications: structuredClone(input.specifications) }),
          ...(input.certifications === undefined
            ? {}
            : { certifications: [...input.certifications] }),
          ...(input.productCode === undefined
            ? {}
            : { productCode: input.productCode || undefined }),
          ...(input.supplierId === undefined ? {} : { supplierId: String(input.supplierId) }),
          ...(input.featured === undefined ? {} : { isFeatured: input.featured }),
          ...(status === undefined
            ? {}
            : {
                isVisible: status !== 'HIDDEN',
                salesStatus: status === 'HIDDEN' ? 'paused' : 'active',
                stockStatus: status === 'SOLD_OUT' ? 'soldOut' : 'inStock',
              }),
        };
        products[productIndex] = nextProduct;
        const featuredProductIds = new Set(homeContent.featuredProductIds);
        if (nextProduct.isFeatured) featuredProductIds.add(productId);
        else featuredProductIds.delete(productId);
        homeContent.featuredProductIds = [...featuredProductIds];
        return structuredClone(toAdminProductDetailResponse(nextProduct));
      },
      async createAdminSku() {
        throw new ApiError('NOT_IMPLEMENTED', 'Swagger SKU API는 실제 API 전용입니다.');
      },
      async updateAdminSku() {
        throw new ApiError('NOT_IMPLEMENTED', 'Swagger SKU API는 실제 API 전용입니다.');
      },
      async deactivateAdminSku() {
        throw new ApiError('NOT_IMPLEMENTED', 'Swagger SKU API는 실제 API 전용입니다.');
      },
      async adjustAdminSkuStock() {
        throw new ApiError('NOT_IMPLEMENTED', 'Swagger SKU 재고 API는 실제 API 전용입니다.');
      },
      async adminListReviewsPage(params: AdminProductReviewListParams = {}, options) {
        const reviews = await respondList(
          [...productReviews].sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
          options,
        );
        const filteredReviews = reviews
          .filter(
            (review) => params.productId === undefined || review.productId === params.productId,
          )
          .filter(
            (review) => params.isVisible === undefined || review.isVisible === params.isVisible,
          )
          .filter((review) => params.rating === undefined || review.rating === params.rating);
        return pageItems(filteredReviews, params);
      },
      async updateReviewAdmin(reviewId, update: AdminProductReviewUpdate, options) {
        await prepareMutation(options, '상품 리뷰');
        const review = productReviews.find((item) => item.id === reviewId);
        if (!review) throw new ApiError('NOT_FOUND', '상품 리뷰를 찾을 수 없습니다.');
        if (update.adminReply !== undefined && update.adminReply.length > 2000)
          throw new ApiError('VALIDATION', '공개 답변은 2,000자 이내로 입력해 주세요.');
        if (update.adminMemo !== undefined && update.adminMemo.length > 2000)
          throw new ApiError('VALIDATION', '내부 메모는 2,000자 이내로 입력해 주세요.');
        Object.assign(review, structuredClone(update));
        return structuredClone(review);
      },
      async listQuestions(productId, options) {
        return respondList(
          productQuestions
            .filter((question) => question.productId === productId)
            .filter((question) => !question.isPrivate)
            .map(
              ({ adminMemo: _adminMemo, statusHistory: _statusHistory, ...question }) => question,
            ),
          options,
        );
      },
      async createQuestion(productId, input, options) {
        await prepareMutation(options, '상품 문의');
        const product = products.find((item) => item.id === productId);
        if (!product) throw new ApiError('NOT_FOUND', '상품을 찾을 수 없습니다.');
        if (!input.title.trim() || !input.content.trim())
          throw new ApiError('VALIDATION', '문의 제목과 내용을 입력해 주세요.');
        const question: AdminProductQuestion = {
          id: `question-${productQuestions.length + 1}`,
          productId,
          productName: product.name,
          authorName: (await getCurrentMember()).name,
          title: input.title.trim(),
          body: input.content.trim(),
          isPrivate: input.isPrivate ?? false,
          status: 'waiting',
          createdAt: new Date().toISOString(),
          answer: null,
          adminMemo: '',
          statusHistory: [
            {
              status: 'waiting',
              occurredAt: new Date().toISOString(),
              note: '문의 접수',
            },
          ],
        };
        productQuestions.unshift(question);
      },
      async listReviewableItems(options) {
        const member = await getCurrentMember();
        const result = await respondList(
          orders
            .filter((order) => order.memberId === member.id && order.status === 'delivered')
            .flatMap((order) =>
              order.lines
                .filter((line): line is OrderLine & { productId: string; orderItemId: string } =>
                  Boolean(line.orderItemId && line.productId),
                )
                .map((line) => ({
                  orderItemId: Number(line.orderItemId),
                  orderNo: order.orderNumber,
                  orderedAt: order.orderedAt,
                  productId: line.productId,
                  productName: line.productName,
                  optionLabel: line.optionLabel ?? null,
                  imageUrl:
                    products.find((product) => product.id === line.productId)?.thumbnailUrl ?? null,
                })),
            ),
          options,
        );
        return result.filter(
          (item) => Number.isSafeInteger(item.orderItemId) && item.orderItemId > 0,
        );
      },
      async createReview(productId, input, options) {
        await prepareMutation(options, '상품 리뷰');
        const member = await getCurrentMember();
        if (!products.some((product) => product.id === productId))
          throw new ApiError('NOT_FOUND', '상품을 찾을 수 없습니다.');
        if (
          !Number.isInteger(input.rating) ||
          input.rating < 1 ||
          input.rating > 5 ||
          !input.content.trim()
        )
          throw new ApiError('VALIDATION', '평점과 리뷰 내용을 확인해 주세요.');
        const reviewableLines = orders
          .filter((order) => order.memberId === member.id && order.status === 'delivered')
          .flatMap((order) => order.lines);
        if (
          !reviewableLines.some(
            (line) =>
              line.orderItemId === String(input.orderItemId) && line.productId === productId,
          )
        )
          throw new ApiError('VALIDATION', '리뷰를 작성할 수 있는 주문 상품이 아닙니다.');
        const review: AdminProductReview = {
          id: `review-${productReviews.length + 1}`,
          productId,
          productName: products.find((product) => product.id === productId)?.name,
          authorName: member.name,
          rating: input.rating,
          content: input.content.trim(),
          optionLabel: null,
          createdAt: new Date().toISOString(),
          isVisible: true,
          adminReply: '',
          adminMemo: '',
        };
        productReviews.unshift(review);
      },
      async updateReview(productId, reviewId, input, options) {
        await prepareMutation(options, '상품 리뷰');
        const member = await getCurrentMember();
        // 테스트용 mock: 본인 작성자 이름과 일치하는 리뷰만 수정합니다. 남의 리뷰는 서버처럼 NOT_FOUND입니다.
        const review = productReviews.find(
          (item) =>
            item.id === reviewId && item.productId === productId && item.authorName === member.name,
        );
        if (!review) throw new ApiError('NOT_FOUND', '상품 리뷰를 찾을 수 없습니다.');
        if (
          input.rating !== undefined &&
          (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5)
        )
          throw new ApiError('VALIDATION', '별점은 1~5 사이의 정수로 선택해 주세요.');
        if (input.rating === undefined && input.content === undefined)
          throw new ApiError('VALIDATION', '수정할 별점 또는 리뷰 내용을 입력해 주세요.');
        const content = input.content?.trim();
        if (content !== undefined && (!content || content.length > 2000))
          throw new ApiError('VALIDATION', '리뷰 내용은 1~2,000자로 입력해 주세요.');
        if (input.rating !== undefined) review.rating = input.rating;
        if (content !== undefined) review.content = content;
      },
      async deleteReview(productId, reviewId, options) {
        await prepareMutation(options, '상품 리뷰');
        const member = await getCurrentMember();
        const index = productReviews.findIndex(
          (item) =>
            item.id === reviewId && item.productId === productId && item.authorName === member.name,
        );
        if (index < 0) throw new ApiError('NOT_FOUND', '상품 리뷰를 찾을 수 없습니다.');
        productReviews.splice(index, 1);
      },
      async deleteQuestion(productId, questionId, options) {
        await prepareMutation(options, '상품 문의');
        const member = await getCurrentMember();
        const index = productQuestions.findIndex(
          (item) =>
            item.id === questionId &&
            item.productId === productId &&
            item.authorName === member.name,
        );
        if (index < 0) throw new ApiError('NOT_FOUND', '상품 문의를 찾을 수 없습니다.');
        productQuestions.splice(index, 1);
      },
      async adminListQuestionsPage(params: AdminProductQuestionListParams = {}, options) {
        const questions = await respondList(
          [...productQuestions].sort((left, right) =>
            right.createdAt.localeCompare(left.createdAt),
          ),
          options,
        );
        const filteredQuestions = questions
          .filter(
            (question) => params.productId === undefined || question.productId === params.productId,
          )
          .filter((question) => params.status === undefined || question.status === params.status);
        return pageItems(filteredQuestions, params);
      },
      adminGetQuestionById(questionId, options) {
        return respondOne(
          productQuestions.find((question) => question.id === questionId),
          '상품 문의',
          options,
        );
      },
      async updateQuestionAdmin(questionId, update: AdminProductQuestionUpdate, options) {
        await prepareMutation(options, '상품 문의');
        const question = productQuestions.find((item) => item.id === questionId);
        if (!question) throw new ApiError('NOT_FOUND', '상품 문의를 찾을 수 없습니다.');
        if (typeof update.answer === 'string' && update.answer.length > 5000)
          throw new ApiError('VALIDATION', '공개 답변은 5,000자 이내로 입력해 주세요.');
        if (update.adminMemo !== undefined && update.adminMemo.length > 2000)
          throw new ApiError('VALIDATION', '내부 메모는 2,000자 이내로 입력해 주세요.');
        if (update.status === 'answered' && !(update.answer ?? question.answer)?.trim())
          throw new ApiError('VALIDATION', '답변을 입력한 뒤 완료 처리해 주세요.');
        const previousStatus = question.status;
        Object.assign(question, structuredClone(update));
        if (update.status && update.status !== previousStatus)
          if (question.statusHistory) {
            question.statusHistory.push({
              status: update.status,
              occurredAt: new Date().toISOString(),
              note: update.status === 'answered' ? '답변 등록' : '답변 상태 변경',
            });
          }
        return structuredClone(question);
      },
      async saveAdmin(input: AdminProductInput, options) {
        await prepareMutation(options, '상품');
        if (!input.name.trim() || !input.brand.trim() || !input.categoryId || !input.supplierId) {
          throw new ApiError('VALIDATION', '상품명·브랜드·카테고리·발주처를 입력해 주세요.');
        }
        if (!Number.isFinite(input.price) || input.price < 0) {
          throw new ApiError('VALIDATION', '판매가를 확인해 주세요.');
        }
        if (!categories.some((category) => category.id === input.categoryId)) {
          throw new ApiError('VALIDATION', '존재하는 카테고리를 선택해 주세요.');
        }
        if (!suppliers.some((supplier) => supplier.id === input.supplierId)) {
          throw new ApiError('VALIDATION', '등록된 발주처를 선택해 주세요.');
        }
        const existingProduct = input.id
          ? products.find((product) => product.id === input.id)
          : undefined;
        if (input.id && !existingProduct)
          throw new ApiError('NOT_FOUND', '상품을 찾을 수 없습니다.');
        const nextProduct: AdminProduct = {
          ...structuredClone(input),
          id: input.id ?? `prd-admin-${String(productSequence++).padStart(4, '0')}`,
          createdAt: existingProduct?.createdAt ?? new Date().toISOString(),
          rating: existingProduct?.rating ?? null,
          reviewCount: existingProduct?.reviewCount ?? 0,
          isVisible: input.isVisible ?? true,
          autoSoldOut: input.autoSoldOut ?? true,
          salesStatus: input.salesStatus ?? (input.stockStatus === 'soldOut' ? 'paused' : 'active'),
          stockCount: Math.max(0, Math.floor(input.stockCount ?? 0)),
          productCode: input.productCode?.trim() || input.id || `SKU-${productSequence}`,
          skus: input.skus ?? [],
        };
        const existingIndex = products.findIndex((product) => product.id === nextProduct.id);
        if (existingIndex < 0) products.unshift(nextProduct);
        else products[existingIndex] = nextProduct;
        const featuredProductIds = new Set(homeContent.featuredProductIds);
        if (nextProduct.isFeatured) featuredProductIds.add(nextProduct.id);
        else featuredProductIds.delete(nextProduct.id);
        homeContent.featuredProductIds = [...featuredProductIds];
        return structuredClone(nextProduct);
      },
      async deleteAdmin(productId, options) {
        await prepareMutation(options, '상품');
        const existingIndex = products.findIndex((product) => product.id === productId);
        if (existingIndex < 0) throw new ApiError('NOT_FOUND', '상품을 찾을 수 없습니다.');
        products.splice(existingIndex, 1);
        homeContent.featuredProductIds = homeContent.featuredProductIds.filter(
          (id) => id !== productId,
        );
      },
    },
    adminContents: {
      async list(options) {
        const current = adminCompanyContent ?? {
          code: 'company',
          title: '회사 소개',
          body: JSON.stringify(companyInfo),
        };
        return respondList([structuredClone(current)], options);
      },
      async get(code, options) {
        if (code !== 'company')
          throw new ApiError('VALIDATION', '지원하지 않는 콘텐츠 코드입니다.');
        const current = adminCompanyContent ?? {
          code: 'company',
          title: '회사 소개',
          body: JSON.stringify(companyInfo),
        };
        return respondOne(structuredClone(current), '고정 콘텐츠', options);
      },
      async save(code, input, options) {
        await prepareMutation(options, '고정 콘텐츠');
        if (code !== 'company')
          throw new ApiError('VALIDATION', '지원하지 않는 콘텐츠 코드입니다.');
        if (input.title.trim().length > 200)
          throw new ApiError('VALIDATION', '제목은 200자 이하로 입력해 주세요.');
        if (input.body.length > 100000)
          throw new ApiError('VALIDATION', '본문은 100,000자 이하로 입력해 주세요.');
        adminCompanyContent = {
          code,
          title: input.title.trim(),
          body: input.body,
          updatedAt: new Date().toISOString(),
        };
        return structuredClone(adminCompanyContent);
      },
    },
    contents: {
      async get(code, options) {
        const company =
          code === 'company' ? (await respondList([companyInfo], options))[0] : undefined;
        if (code === 'company' && company)
          return { code, title: '회사 소개', body: JSON.stringify(company) };
        if (code === 'terms' || code === 'privacy-policy') {
          const document = legalDocuments.find((item) => item.id === code && item.isPublished);
          const publishedDocument = await respondOne(document, '공개 콘텐츠', options);
          return {
            code,
            title: publishedDocument.title,
            body: publishedDocument.body,
            updatedAt: publishedDocument.effectiveAt,
          };
        }
        throw new ApiError('NOT_FOUND', '공개 콘텐츠를 찾을 수 없습니다.');
      },
    },
    brands: {
      list: (options) =>
        respondList(
          getVisibleBrands(brands)
            .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0))
            .map((brand) => toBrandSummary(brand, products)),
          options,
        ),
      async getById(brandId, options): Promise<Brand> {
        const brandRecord = await respondOne(
          getVisibleBrands(brands).find((visibleBrand) => visibleBrand.id === brandId),
          '브랜드',
          options,
        );
        return toBuyerBrand(brandRecord, products);
      },
      // 목 데이터에는 대표 브랜드 설정이 없으므로 null(설정 없음)을 돌려줍니다. 실제 값은 real 모드 서버가 정합니다.
      featured: async (options) => {
        await wait(config.mockLatencyMs, options?.signal);
        return null;
      },
      adminList: (options) =>
        respondList(
          brands.map((brand) => ({
            ...brand,
            logoSettings: brand.logoSettings ?? DEFAULT_BRAND_LOGO_SETTINGS,
            accentColor: brand.accentColor ?? DEFAULT_BRAND_ACCENT_COLOR,
            coverSettings: brand.coverSettings ?? DEFAULT_BRAND_COVER_SETTINGS,
            productCount: countBrandProducts(products, brand.name),
          })),
          options,
        ),
      async saveAdmin(input: AdminBrandInput, options) {
        await prepareMutation(options, '브랜드');
        if (!input.name.trim()) throw new ApiError('VALIDATION', '브랜드명을 입력해 주세요.');
        const logoSettings = input.logoSettings ?? DEFAULT_BRAND_LOGO_SETTINGS;
        const coverSettings = input.coverSettings ?? DEFAULT_BRAND_COVER_SETTINGS;
        const accentColor = input.accentColor ?? DEFAULT_BRAND_ACCENT_COLOR;
        if (!BRAND_ACCENT_COLOR_PATTERN.test(accentColor)) {
          throw new ApiError('VALIDATION', '브랜드 대표 색상은 #RRGGBB 형식으로 입력해 주세요.');
        }
        if (
          !isValidBrandImageSettings(logoSettings, 320, 160) ||
          !isValidBrandImageSettings(coverSettings, 1600, 960)
        ) {
          throw new ApiError('VALIDATION', '브랜드 이미지 표시 크기가 허용 범위를 벗어났습니다.');
        }
        if (
          brands.some(
            (brand) =>
              brand.id !== input.id &&
              brand.name.toLocaleLowerCase('ko-KR') ===
                input.name.trim().toLocaleLowerCase('ko-KR'),
          )
        ) {
          throw new ApiError('VALIDATION', '이미 등록된 브랜드명입니다.');
        }
        const currentBrand = brands.find((brand) => brand.id === input.id);
        if (
          currentBrand &&
          currentBrand.name !== input.name.trim() &&
          products.some((product) => product.brand === currentBrand.name)
        ) {
          throw new ApiError('VALIDATION', '상품에 연결된 브랜드명은 변경할 수 없습니다.');
        }
        const existingIndex = brands.findIndex((brand) => brand.id === input.id);
        const nextBrand: MockBrandRecord = {
          ...structuredClone(input),
          id: input.id ?? `brd-admin-${String(brandSequence++).padStart(4, '0')}`,
          isVisible: input.isVisible ?? true,
          logoSettings,
          coverSettings,
          accentColor,
        };
        if (existingIndex < 0) brands.unshift(nextBrand);
        else brands[existingIndex] = nextBrand;
        return structuredClone({
          ...nextBrand,
          productCount: countBrandProducts(products, nextBrand.name),
        });
      },
      async deleteAdmin(brandId, options) {
        await prepareMutation(options, '브랜드');
        const brand = brands.find((record) => record.id === brandId);
        if (!brand) throw new ApiError('NOT_FOUND', '브랜드를 찾을 수 없습니다.');
        if (products.some((product) => product.brand === brand.name)) {
          throw new ApiError('VALIDATION', '상품에 연결된 브랜드는 삭제할 수 없습니다.');
        }
        brands.splice(brands.indexOf(brand), 1);
      },
    },
    search: {
      recommendedKeywords: (options) => respondList(adminRecommendedKeywords, options),
      getAdminRecommendedKeywords: (options) =>
        respondOne(adminRecommendedKeywords, '추천 검색어', options),
      async saveAdminRecommendedKeywords(keywords, options) {
        await prepareMutation(options, '추천 검색어');
        if (
          !Array.isArray(keywords) ||
          keywords.length > 10 ||
          keywords.some((word) => typeof word !== 'string' || word.length > 30)
        )
          throw new ApiError(
            'VALIDATION',
            '추천 검색어는 30자 이하로 최대 10개까지 등록할 수 있습니다.',
          );
        const uniqueKeywords = [...new Set(keywords.map((word) => word.trim()))];
        adminRecommendedKeywords.splice(0, adminRecommendedKeywords.length, ...uniqueKeywords);
        return structuredClone(adminRecommendedKeywords);
      },
    },
    adminBanners: {
      list: (options) => respondList(adminBanners, options),
      async create(input: AdminBannerCreateInput, options) {
        await prepareMutation(options, '배너');
        if (!input.imageUrl?.trim())
          throw new ApiError('VALIDATION', '배너 이미지 주소를 입력해 주세요.');
        const banner: AdminBanner = {
          id: String(bannerSequence++),
          imageUrl: input.imageUrl,
          linkUrl: input.linkUrl ?? null,
          sortOrder: input.sortOrder ?? 0,
          visible: input.visible ?? true,
        };
        adminBanners.push(banner);
        return structuredClone(banner);
      },
      async update(bannerId: string, input: AdminBannerUpdateInput, options) {
        await prepareMutation(options, '배너');
        const banner = adminBanners.find((item) => item.id === bannerId);
        if (!banner) throw new ApiError('NOT_FOUND', '배너를 찾을 수 없습니다.');
        Object.assign(banner, input);
        return structuredClone(banner);
      },
      async delete(bannerId: string, options) {
        await prepareMutation(options, '배너');
        const index = adminBanners.findIndex((item) => item.id === bannerId);
        if (index < 0) throw new ApiError('NOT_FOUND', '배너를 찾을 수 없습니다.');
        adminBanners.splice(index, 1);
      },
    },
    reviewReports: {
      async adminListPage(params: AdminReviewReportListParams = {}, options) {
        const reports = await respondList(
          [...reviewReportRecords].sort((left, right) =>
            right.createdAt.localeCompare(left.createdAt),
          ),
          options,
        );
        return pageItems(
          reports.filter(
            (report) => params.status === undefined || report.status === params.status,
          ),
          params,
        );
      },
      async adminUpdate(reportId, update: AdminReviewReportUpdate, options) {
        await prepareMutation(options, '리뷰 신고');
        const report = reviewReportRecords.find((item) => item.id === reportId);
        if (!report) throw new ApiError('NOT_FOUND', '리뷰 신고를 찾을 수 없습니다.');
        if (update.status === undefined && update.adminMemo === undefined)
          throw new ApiError('VALIDATION', '변경할 처리 상태 또는 관리자 메모를 입력해 주세요.');
        if (update.adminMemo !== undefined && update.adminMemo.length > 2000)
          throw new ApiError('VALIDATION', '관리자 메모는 2,000자 이내로 입력해 주세요.');
        if (update.status !== undefined) {
          report.status = update.status;
          // 처리 완료·반려는 처리 시각을 남기고, 접수로 되돌리면 지웁니다(서버 규칙과 같음).
          report.handledAt = update.status === 'RECEIVED' ? null : new Date().toISOString();
        }
        if (update.adminMemo !== undefined)
          report.adminMemo = update.adminMemo === '' ? null : update.adminMemo;
        return structuredClone(report);
      },
    },
    adminUploads: {
      async uploadImage(file, options) {
        await prepareMutation(options, '이미지 업로드');
        if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type))
          throw new ApiError('VALIDATION', 'JPG, PNG, GIF, WEBP 이미지 파일만 올릴 수 있습니다.');
        if (file.size > 5 * 1024 * 1024)
          throw new ApiError('VALIDATION', '5MB 이하의 이미지만 올릴 수 있습니다.');
        return `/mock/uploads/${uploadedImageSequence++}-${encodeURIComponent(file.name)}`;
      },
    },
    checkout: {
      async getOptions(options): Promise<CheckoutOptions> {
        return respondOne(
          {
            ...mockCheckoutOptions,
            shippingFee: adminSettings.baseShippingFee,
            freeShippingThreshold: adminSettings.freeShippingEnabled
              ? adminSettings.freeShippingThreshold
              : 0,
            freeShippingScope: adminSettings.freeShippingScope,
            baseFeeMode: adminSettings.baseFeeMode,
          },
          '주문서 선택지',
          options,
        );
      },
      async preview(input, options): Promise<OrderPreview> {
        const member = await getCurrentMember();
        const lines = input.items.map((item): MockPricingLine => {
          const product = products.find((candidate) =>
            candidate.skus?.some((sku) => Number(sku.id) === item.skuId),
          );
          const sku = product?.skus?.find((candidate) => Number(candidate.id) === item.skuId);
          if (!product || !sku || !product.priceVisible)
            throw new ApiError('VALIDATION', '주문할 수 없는 상품이 포함되어 있습니다.');
          const lineCoupon =
            item.memberCouponId == null
              ? null
              : findOwnedCouponByNumericId(member.id, item.memberCouponId);
          if (item.memberCouponId != null && !lineCoupon)
            throw mockCouponError(404, 'COUPON_NOT_FOUND', '쿠폰을 찾을 수 없습니다.');
          return {
            productId: product.id,
            categoryId: product.categoryId ?? null,
            skuId: sku.id,
            amount: ((product.price ?? 0) + sku.priceDelta) * item.quantity,
            ownedCouponId: lineCoupon?.id ?? null,
          };
        });
        const orderCoupon =
          input.memberCouponId == null
            ? null
            : findOwnedCouponByNumericId(member.id, input.memberCouponId);
        if (input.memberCouponId != null && !orderCoupon)
          throw mockCouponError(404, 'COUPON_NOT_FOUND', '쿠폰을 찾을 수 없습니다.');
        const pricing = priceMockCheckout({
          buyer: member,
          lines,
          orderCouponId: orderCoupon?.id ?? null,
          pointsToUse: input.pointsToUse ?? 0,
          isPointsClamped: true,
        });
        return respondOne(
          {
            itemAmount: pricing.itemAmount,
            discountAmount: pricing.discountAmount,
            couponDiscountAmount: pricing.couponDiscountAmount,
            firstPurchaseDiscountAmount: pricing.firstPurchaseDiscountAmount,
            shippingFee: pricing.shippingFee,
            remoteAreaFee: 0,
            pointsUsed: pricing.pointsUsed,
            totalAmount: pricing.paymentTotal,
            pointBalance: member.pointBalance,
            maxUsablePoints: pricing.maxUsablePoints,
            availableCoupons: buildMockPreviewCoupons(member.id, lines, pricing.itemAmount),
            couponWithPointsAllowed: adminSettings.couponWithPointsAllowed !== false,
            productAndOrderCouponAllowed: adminSettings.productAndOrderCouponAllowed !== false,
          },
          '주문 미리보기',
          options,
        );
      },
    },
    cart: {
      async get(options) {
        const member = await getCurrentMember();
        const items = checkoutCart.get(member.id) ?? [];
        const itemAmount = items
          .filter((item) => item.selected && item.status === 'ORDERABLE' && item.amount !== null)
          .reduce((sum, item) => sum + (item.amount ?? 0), 0);
        const shippingFee =
          adminSettings.baseFeeMode === 'included' ||
          (adminSettings.freeShippingEnabled && itemAmount >= adminSettings.freeShippingThreshold)
            ? 0
            : adminSettings.baseShippingFee;
        return respondOne(
          {
            items,
            orderableCount: items.filter((item) => item.selected && item.status === 'ORDERABLE')
              .length,
            itemAmount,
            shippingFee,
            paymentAmount: itemAmount + shippingFee,
            totalAmount: itemAmount,
          },
          '장바구니',
          options,
        );
      },
      async add(input: CartItemInput, options) {
        await prepareMutation(options, '장바구니');
        const member = await getCurrentMember();
        const items = checkoutCart.get(member.id) ?? [];
        const item = items.find((candidate) => candidate.skuId === input.skuId);
        if (item) {
          item.quantity += input.quantity;
          item.amount = item.price === null ? null : item.price * item.quantity;
        } else {
          const product = products.find((candidate) =>
            candidate.skus?.some((sku) => Number(sku.id) === input.skuId),
          );
          const sku = product?.skus?.find((candidate) => Number(candidate.id) === input.skuId);
          if (!product || !sku) throw new ApiError('NOT_FOUND', '상품 옵션을 찾을 수 없습니다.');
          items.push({
            skuId: input.skuId,
            productId: Number(product.id),
            productName: product.name,
            optionName: sku.optionLabels.join(' / '),
            imageUrl: product.thumbnailUrl,
            priceVisible: product.priceVisible,
            price: product.priceVisible ? (product.price ?? 0) + sku.priceDelta : null,
            quantity: input.quantity,
            amount: product.priceVisible
              ? ((product.price ?? 0) + sku.priceDelta) * input.quantity
              : null,
            selected: true,
            status: product.priceVisible ? 'ORDERABLE' : 'PRICE_HIDDEN',
          });
        }
        checkoutCart.set(member.id, items);
        return api.cart!.get(options);
      },
      async update(skuId: number, input: CartItemUpdateInput, options) {
        await prepareMutation(options, '장바구니');
        const member = await getCurrentMember();
        const item = (checkoutCart.get(member.id) ?? []).find(
          (candidate) => candidate.skuId === skuId,
        );
        if (!item) throw new ApiError('NOT_FOUND', '장바구니 상품을 찾을 수 없습니다.');
        if (input.quantity !== undefined) item.quantity = input.quantity;
        if (input.selected !== undefined) item.selected = input.selected;
        item.amount = item.price === null ? null : item.price * item.quantity;
        return api.cart!.get(options);
      },
      async delete(skuId: number, options) {
        await prepareMutation(options, '장바구니');
        const member = await getCurrentMember();
        checkoutCart.set(
          member.id,
          (checkoutCart.get(member.id) ?? []).filter((item) => item.skuId !== skuId),
        );
        return api.cart!.get(options);
      },
    },
    wishlist: {
      async listProductIds(options) {
        await wait(config.mockLatencyMs, options?.signal);
        if (config.mockScenario === 'error')
          throw new ApiError('NETWORK', '목 API 오류 시나리오입니다.');
        const member = await getCurrentMember();
        return (wishlistByMember.get(member.id) ?? []).map((entry) => entry.productId);
      },
      async list(page = 0, size = 20, options) {
        await wait(config.mockLatencyMs, options?.signal);
        if (config.mockScenario === 'error')
          throw new ApiError('NETWORK', '목 API 오류 시나리오입니다.');
        if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1)
          throw new ApiError('VALIDATION', '페이지 번호와 크기를 확인해 주세요.');
        const member = await getCurrentMember();
        const visibleItems = (wishlistByMember.get(member.id) ?? []).flatMap((entry) => {
          const product = products.find((candidate) => candidate.id === entry.productId);
          return product && isBuyerVisibleProduct(product)
            ? [{ product: toBuyerProduct(product), wishedAt: entry.wishedAt }]
            : [];
        });
        const result: PagedResult<WishlistItem> = {
          items: visibleItems.slice(page * size, (page + 1) * size),
          page,
          pageSize: size,
          totalCount: visibleItems.length,
        };
        return structuredClone(result);
      },
      async add(productId, options) {
        await prepareMutation(options, '찜');
        const member = await getCurrentMember();
        const product = products.find((candidate) => candidate.id === productId);
        if (!product || !isBuyerVisibleProduct(product))
          throw new ApiError('NOT_FOUND', '상품을 찾을 수 없습니다.', {
            status: 404,
            serverCode: 'PRODUCT_NOT_FOUND',
          });
        const entries = wishlistByMember.get(member.id) ?? [];
        if (entries.some((entry) => entry.productId === productId)) return;
        if (entries.length >= WISHLIST_LIMIT)
          throw new ApiError('VALIDATION', '찜은 최대 1,000개까지 담을 수 있습니다.', {
            status: 400,
            serverCode: 'WISHLIST_LIMIT_EXCEEDED',
          });
        wishlistByMember.set(member.id, [
          { productId, wishedAt: new Date().toISOString() },
          ...entries,
        ]);
      },
      async remove(productId, options) {
        await prepareMutation(options, '찜');
        const member = await getCurrentMember();
        wishlistByMember.set(
          member.id,
          (wishlistByMember.get(member.id) ?? []).filter((entry) => entry.productId !== productId),
        );
      },
    },
    shippingPolicy: {
      get: async (options) =>
        respondOne(
          {
            shippingFee: adminSettings.baseShippingFee,
            freeShippingThreshold: adminSettings.freeShippingEnabled
              ? adminSettings.freeShippingThreshold
              : null,
            updatedAt: null,
          },
          '배송비 정책',
          options,
        ),
      getRemoteArea: async (zipCode: string, options): Promise<RemoteAreaPolicy> => {
        if (!/^\d{5}$/.test(zipCode))
          throw new ApiError('VALIDATION', '우편번호는 숫자 5자리여야 합니다.');
        return respondOne({ zipCode, area: 'NONE', extraFee: 0 }, '도서산간 배송 정책', options);
      },
    },
    settings: {
      getAdmin: (options) => respondOne(adminSettings, '운영 설정', options),
      async saveAdmin(input: AdminShopSettings, options) {
        await prepareMutation(options, '운영 설정');
        const numericValues = [
          input.baseShippingFee,
          input.freeShippingThreshold,
          input.jejuFee,
          input.islandFee,
          input.returnFee,
          input.exchangeFee,
          input.businessDiscountRate,
          input.firstPurchaseBenefitValue,
          input.firstPurchaseMaxDiscount,
          input.firstPurchaseMinimumOrder,
        ];
        if (numericValues.some((value) => !Number.isFinite(value) || value < 0))
          throw new ApiError(
            'VALIDATION',
            '배송·할인 정책의 금액과 비율은 0 이상의 숫자여야 합니다.',
          );
        if (
          input.businessDiscountRate > 100 ||
          (input.firstPurchaseBenefitType === 'rate' && input.firstPurchaseBenefitValue > 100)
        )
          throw new ApiError('VALIDATION', '할인율은 100% 이하여야 합니다.');
        adminSettings = structuredClone(input);
        return structuredClone(adminSettings);
      },
    },
    categories: {
      list: (options) =>
        respondList(
          categories.filter((category) => category.isVisible !== false),
          options,
        ),
      adminList: (options) => respondList(categories, options),
    },
    home: {
      async getContent(options): Promise<HomeContent> {
        await wait(config.mockLatencyMs, options?.signal);
        if (config.mockScenario === 'error') {
          throw new ApiError('NETWORK', '목 API 오류 시나리오입니다.');
        }
        if (config.mockScenario === 'empty') {
          return {
            heroSlides: [],
            promoBanners: [],
            serviceBenefits: [],
            featuredProducts: [],
            newProducts: [],
          };
        }
        const serviceBenefits = refreshServiceBenefits();
        return structuredClone({
          heroSlides: homeContent.heroSlides.map((slide) => ({
            ...slide,
            description: slide.description ?? '',
            tagline: slide.tagline ?? [],
            secondaryCta: slide.secondaryCta ?? undefined,
          })),
          promoBanners: homeContent.promoBanners.map((banner) => ({
            ...banner,
            description: banner.description ?? '',
          })),
          serviceBenefits: serviceBenefits.map((benefit) => ({
            ...benefit,
            description: benefit.description ?? '',
          })),
          featuredProducts: homeContent.featuredProductIds
            .map((productId) => products.find((product) => product.id === productId))
            .filter((product): product is AdminProduct =>
              Boolean(product && isBuyerVisibleProduct(product)),
            )
            .map(toBuyerProduct),
          newProducts: products
            .filter(isBuyerVisibleProduct)
            .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
            .slice(0, DEFAULT_COLLECTION_LIMIT)
            .map(toBuyerProduct),
        });
      },
      async getAdminContent(options) {
        const content = await respondOne(homeContent, '홈 편성', options);
        return { ...content, serviceBenefits: refreshServiceBenefits() };
      },
      async saveAdminContent(input, options) {
        await prepareMutation(options, '홈 편성');
        const heroIds = input.heroSlides.map((slide) => slide.id);
        const promoIds = input.promoBanners.map((banner) => banner.id);
        const serviceBenefits = normalizeServiceBenefits(input.serviceBenefits);
        if (
          new Set(heroIds).size !== heroIds.length ||
          input.promoBanners.length !== 3 ||
          new Set(promoIds).size !== promoIds.length ||
          serviceBenefits === null
        ) {
          throw new ApiError(
            'VALIDATION',
            '홈 콘텐츠 ID, 프로모션 3개 슬롯 또는 배송·서비스 혜택을 확인해 주세요.',
          );
        }
        if (
          input.featuredProductIds.some(
            (productId) => !products.some((product) => product.id === productId),
          )
        ) {
          throw new ApiError('VALIDATION', '홈 추천 상품에 없는 상품 ID가 포함되어 있습니다.');
        }
        const isSafeDestination = (destination: string) =>
          /^\/(?!\/)/.test(destination) || /^https?:\/\//i.test(destination);
        if (
          input.heroSlides.some(
            (slide) =>
              !slide.eyebrow.trim() ||
              !slide.imageUrl.trim() ||
              !isSafeDestination(slide.destination),
          ) ||
          input.promoBanners.some(
            (banner) =>
              banner.title.length > 4 ||
              ((banner.title.some((line) => line.trim()) || banner.description?.trim()) &&
                !banner.imageUrl.trim()),
          )
        ) {
          throw new ApiError('VALIDATION', '홈 배너의 이미지와 대표 문구를 확인해 주세요.');
        }
        const nextHomeContent = { ...structuredClone(input), serviceBenefits };
        try {
          previewStore?.setItem(HOME_SERVICE_BENEFITS_STORAGE_KEY, JSON.stringify(serviceBenefits));
        } catch {
          throw new ApiError(
            'NETWORK',
            '배송·서비스 혜택을 저장하지 못했습니다. 다시 시도해 주세요.',
          );
        }
        homeContent = nextHomeContent;
        products.forEach((product) => {
          product.isFeatured = homeContent.featuredProductIds.includes(product.id);
        });
        return structuredClone(homeContent);
      },
    },
    company: {
      getInfo: (options) => respondOne(companyInfo, '사업자 정보', options),
      getAdminInfo: (options) => respondOne(companyInfo, '사업자 정보', options),
      async saveAdminInfo(input, options) {
        await prepareMutation(options, '사업자 정보');
        const requiredValues = [
          input.companyName,
          input.representative,
          input.businessRegistrationNumber,
          input.address,
          input.email,
          input.customerCenterPhone,
          input.customerCenterHours,
        ];
        if (requiredValues.some((value) => !value.trim()))
          throw new ApiError('VALIDATION', '필수 사업자·고객센터 정보를 입력해 주세요.');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email))
          throw new ApiError('VALIDATION', '사업자 이메일 형식을 확인해 주세요.');
        companyInfo = structuredClone(input);
        return structuredClone(companyInfo);
      },
    },
    legalDocuments: {
      getPublished(documentId: LegalDocumentId, options) {
        return respondOne(
          legalDocuments.find((document) => document.id === documentId && document.isPublished),
          '공개 문서',
          options,
        );
      },
      adminList: (options) => respondList(legalDocuments, options),
      listVersions: async (documentId, options) => {
        const today = new Date().toISOString().slice(0, 10);
        const versions = legalDocuments
          .filter((document) => document.id === documentId && document.isPublished)
          .map((document) => ({
            version: document.version,
            title: document.title,
            effectiveAt: document.effectiveAt,
            isCurrent: document.effectiveAt.slice(0, 10) <= today,
          }));
        return respondList(versions, options);
      },
      adminListVersions: (documentId, options) =>
        respondList(
          legalDocuments
            .filter((document) => document.id === documentId)
            .map((document) => ({
              id: `${document.id}-${document.version}`,
              documentId,
              version: document.version,
              title: document.title,
              effectiveAt: document.effectiveAt,
              body: document.body,
              isPublished: document.isPublished,
              locked: document.locked ?? false,
              updatedAt: document.effectiveAt,
            })),
          options,
        ),
      async saveAdmin(input: AdminLegalDocument, options) {
        await prepareMutation(options, '약관·정책 문서');
        if (
          !input.title.trim() ||
          !input.version.trim() ||
          !input.effectiveAt.trim() ||
          !input.body.trim()
        )
          throw new ApiError('VALIDATION', '문서명, 버전, 시행일, 본문을 입력해 주세요.');
        if (Number.isNaN(Date.parse(input.effectiveAt)))
          throw new ApiError('VALIDATION', '시행일을 확인해 주세요.');
        const current = legalDocuments.find((document) => document.id === input.id);
        const saved = structuredClone(input);
        if (current) legalDocuments[legalDocuments.indexOf(current)] = saved;
        else legalDocuments.push(saved);
        return structuredClone(saved);
      },
    },
    adminOrders: {
      list: async () => {
        throw new ApiError('NOT_IMPLEMENTED', '관리자 계약 API는 real 모드에서만 사용합니다.');
      },
      getById: async () => {
        throw new ApiError('NOT_IMPLEMENTED', '관리자 계약 API는 real 모드에서만 사용합니다.');
      },
      update: async () => {
        throw new ApiError('NOT_IMPLEMENTED', '관리자 계약 API는 real 모드에서만 사용합니다.');
      },
      cancel: async () => {
        throw new ApiError('NOT_IMPLEMENTED', '관리자 계약 API는 real 모드에서만 사용합니다.');
      },
    },
    orders: {
      adminList: (options) => respondList(orders, options),
      adminGetById: (orderId, options) =>
        respondOne(
          orders.find((order) => order.id === orderId),
          '주문',
          options,
        ),
      async updateAdmin(orderId, update, options) {
        await prepareMutation(options, '주문');
        const order = orders.find((item) => item.id === orderId);
        if (!order) throw new ApiError('NOT_FOUND', '주문을 찾을 수 없습니다.');
        const nextCarrier = update.courier?.trim() ?? order.trackingCarrier;
        const nextTracking = update.trackingNumber?.trim() ?? order.trackingNumber;
        const nextStatus = update.status ?? order.status;
        if (nextStatus === 'shipping' && (!nextCarrier || !nextTracking)) {
          throw new ApiError('VALIDATION', '배송중 처리에는 택배사와 송장번호가 필요합니다.');
        }
        if (update.status && update.status !== order.status) {
          order.statusHistory.push({
            status: update.status,
            occurredAt: new Date().toISOString(),
            note: '관리자 상태 변경',
          });
          order.status = update.status;
        }
        if (update.courier !== undefined) order.trackingCarrier = nextCarrier;
        if (update.trackingNumber !== undefined) order.trackingNumber = nextTracking;
        if (update.adminMemo !== undefined) order.adminMemo = update.adminMemo.trim();
        return structuredClone(order);
      },
      async listByMember(memberId, options) {
        await assertCurrentMember(memberId);
        return respondList(
          orders.filter((order) => order.memberId === memberId).map(toBuyerOrder),
          options,
        );
      },
      async getById(orderId, options) {
        const currentMember = await getCurrentMember();
        const order = orders.find(
          (candidate) => candidate.id === orderId && candidate.memberId === currentMember.id,
        );
        return respondOne(order ? toBuyerOrder(order) : undefined, '주문', options);
      },
      async getBuyerDetail(orderNo, options) {
        const currentMember = await getCurrentMember();
        const order = orders.find(
          (candidate) =>
            candidate.orderNumber === orderNo && candidate.memberId === currentMember.id,
        );
        return respondOne(order ? toBuyerOrderDetail(order) : undefined, '주문', options);
      },
      create: (input: CreateOrderInput, options): Promise<OrderReceipt> =>
        createMockOrder(input, undefined, options),
      async createFromCheckout(
        input: ServerOrderCreateInput,
        idempotencyKey: string,
        options,
      ): Promise<OrderReceipt> {
        const member = await getCurrentMember();
        const resolveOwnedCouponId = (memberCouponId: number | null | undefined) => {
          if (memberCouponId == null) return null;
          const ownedCoupon = findOwnedCouponByNumericId(member.id, memberCouponId);
          if (!ownedCoupon)
            throw mockCouponError(404, 'COUPON_NOT_FOUND', '쿠폰을 찾을 수 없습니다.');
          return ownedCoupon.id;
        };
        // 영수증 금액은 주문에 실제 저장된 값 그대로입니다. 미리보기와 같은 계산 함수를 거칩니다.
        return createMockOrder(
          {
            idempotencyKey,
            lines: input.items.map((item) => ({
              productId: String(
                products.find((product) =>
                  product.skus?.some((sku) => Number(sku.id) === item.skuId),
                )?.id ?? item.skuId,
              ),
              quantity: item.quantity,
              optionId: null,
              skuId: String(item.skuId),
            })),
            shippingAddress: {
              id: 'checkout',
              label: '주문 배송지',
              recipientName: input.delivery.recipient,
              phone: input.delivery.recipientPhone,
              postalCode: input.delivery.zipCode,
              address1: input.delivery.address,
              address2: input.delivery.addressDetail ?? '',
              isDefault: false,
            },
            deliveryRequest: input.delivery.deliveryRequest ?? '',
            paymentMethod: 'creditCard',
            couponId: resolveOwnedCouponId(input.memberCouponId),
            pointsToUse: input.pointsToUse ?? 0,
          },
          input.items.map((item) => resolveOwnedCouponId(item.memberCouponId)),
          options,
        );
      },
    },
    claims: {
      adminList: (options) => respondList(claims, options),
      async adminListPage(params = {}, options) {
        const rows = await respondList(
          claims.filter(
            (claim) =>
              (!params.type || claim.type.toUpperCase() === params.type) &&
              (!params.status || claim.status.toUpperCase() === params.status) &&
              (!params.orderNo || claim.orderId.includes(params.orderNo)) &&
              (!params.memberId ||
                orders.find((order) => order.id === claim.orderId)?.memberId === params.memberId),
          ),
          options,
        );
        const page = params.page ?? 0;
        const size = params.size ?? 20;
        if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1)
          throw new ApiError('VALIDATION', '페이지 번호와 크기를 확인해 주세요.');
        const start = page * size;
        return {
          content: rows.slice(start, start + size),
          page,
          size,
          totalElements: rows.length,
          totalPages: Math.ceil(rows.length / size),
        };
      },
      adminGetById(claimId, options) {
        return respondOne(
          claims.find((claim) => claim.id === claimId),
          '신청',
          options,
        );
      },
      async getAdminRefundPreview() {
        throw new ApiError('NOT_IMPLEMENTED', '환불 계산은 실제 서버에서 확인해 주세요.');
      },
      async completeAdmin() {
        throw new ApiError(
          'NOT_IMPLEMENTED',
          '환불·재고 처리는 실제 서버에서만 실행할 수 있습니다.',
        );
      },
      async submit(input: ClaimSubmitInput, options) {
        await prepareMutation(options, '클레임');
        const member = await getCurrentMember();
        const order = orders.find(
          (item) => item.id === input.orderId && item.memberId === member.id,
        );
        if (!order) throw new ApiError('NOT_FOUND', '주문을 찾을 수 없습니다.');
        const eligibleStatus =
          input.type === 'cancel'
            ? ['paymentPending', 'paid', 'preparing'].includes(order.status)
            : ['shipping', 'delivered'].includes(order.status);
        if (!eligibleStatus)
          throw new ApiError('VALIDATION', '현재 주문 상태에서는 신청할 수 없습니다.');
        if (
          claims.some(
            (claim) =>
              claim.orderId === order.id && ['requested', 'processing'].includes(claim.status),
          )
        ) {
          throw new ApiError(
            'VALIDATION',
            '해당 주문에 처리 중인 취소·반품·교환 신청이 있습니다. 기존 신청 처리 후 다시 요청해 주세요.',
          );
        }
        if (!input.reason.trim() || !input.description.trim() || input.items.length === 0) {
          throw new ApiError('VALIDATION', '신청 사유와 상품 정보를 입력해 주세요.');
        }
        if (input.type !== 'cancel' && (!input.returnMethod || !input.returnAddress)) {
          throw new ApiError('VALIDATION', '회수 방법과 회수 주소를 선택해 주세요.');
        }
        if (
          input.attachments?.some(
            (attachment) =>
              !attachment.fileName.trim() ||
              !Number.isInteger(attachment.sizeBytes) ||
              attachment.sizeBytes < 0 ||
              attachment.sizeBytes > 6_000_000,
          )
        ) {
          throw new ApiError('VALIDATION', '첨부 파일 정보를 확인해 주세요.');
        }
        const findClaimLineIndices = (item: {
          orderItemId?: string;
          productId?: string;
          skuId?: string | null;
        }) => {
          return order.lines.flatMap((line, index) =>
            (
              item.orderItemId
                ? line.orderItemId === item.orderItemId
                : Boolean(item.productId) &&
                  line.productId === item.productId &&
                  (item.skuId == null || line.skuId === item.skuId)
            )
              ? [index]
              : [],
          );
        };
        const resolveClaimLineIndex = (item: {
          orderItemId?: string;
          productId?: string;
          skuId?: string | null;
        }) => {
          const matches = findClaimLineIndices(item);
          return matches.length === 1 ? matches[0] : undefined;
        };
        const completedReturnQuantities = new Map<string, number>();
        if (input.type === 'return') {
          for (const previousClaim of claims) {
            if (
              previousClaim.orderId !== order.id ||
              previousClaim.type !== 'return' ||
              previousClaim.status !== 'completed'
            )
              continue;
            for (const previousItem of previousClaim.items ?? []) {
              const matches = findClaimLineIndices(previousItem);
              if (matches.length > 1) {
                throw new ApiError('VALIDATION', '기존 반품의 주문 품목을 확인할 수 없습니다.');
              }
              const index = matches[0];
              if (index === undefined) continue;
              const lineKey = String(index);
              completedReturnQuantities.set(
                lineKey,
                (completedReturnQuantities.get(lineKey) ?? 0) + previousItem.quantity,
              );
            }
          }
        }
        const requestedQuantities = new Map<string, number>();
        for (const item of input.items) {
          const index = resolveClaimLineIndex(item);
          const lineKey = String(index);
          if (!Number.isInteger(item.quantity) || item.quantity < 1 || index === undefined) {
            throw new ApiError('VALIDATION', '신청 상품과 수량을 확인해 주세요.');
          }
          requestedQuantities.set(lineKey, (requestedQuantities.get(lineKey) ?? 0) + item.quantity);
        }
        if (
          [...requestedQuantities].some(([lineKey, quantity]) => {
            const orderedQuantity = order.lines[Number(lineKey)]?.quantity ?? 0;
            const alreadyReturnedQuantity = completedReturnQuantities.get(lineKey) ?? 0;
            return (
              quantity > orderedQuantity - (input.type === 'return' ? alreadyReturnedQuantity : 0)
            );
          })
        ) {
          throw new ApiError('VALIDATION', '신청 수량이 주문 수량을 초과했습니다.');
        }
        const requestedAt = new Date().toISOString();
        const claim: AdminClaim = {
          id: `clm-web-${String(claimSequence++).padStart(4, '0')}`,
          orderId: order.id,
          type: input.type,
          status: 'requested',
          reason: input.reason.trim(),
          description: input.description.trim(),
          items: input.items.map((item) => {
            const index = resolveClaimLineIndex(item);
            const line = index === undefined ? undefined : order.lines[index];
            if (!line?.productId) throw new ApiError('VALIDATION', '상품 정보를 확인해 주세요.');
            return {
              ...item,
              productId: line.productId,
              ...(line.orderItemId ? { orderItemId: line.orderItemId } : {}),
              optionLabel: line.optionLabel ?? null,
            };
          }),
          ...(input.type !== 'cancel' && input.returnMethod && input.returnAddress
            ? {
                returnMethod: input.returnMethod,
                returnAddress: structuredClone(input.returnAddress),
              }
            : {}),
          ...(input.attachments?.length
            ? {
                attachments: input.attachments.map(({ fileName, mimeType, sizeBytes }) => ({
                  fileName,
                  mimeType,
                  sizeBytes,
                })),
              }
            : {}),
          requestedAt,
          adminMemo: '',
          statusHistory: [
            {
              status: 'requested',
              occurredAt: requestedAt,
              note: '구매자 신청 접수',
            },
          ],
        };
        claims.unshift(claim);
        const { adminMemo: _adminMemo, statusHistory: _statusHistory, ...buyerClaim } = claim;
        return structuredClone(buyerClaim);
      },
      async updateAdmin(claimId, update, options) {
        await prepareMutation(options, '클레임');
        const claim = claims.find((item) => item.id === claimId);
        if (!claim) throw new ApiError('NOT_FOUND', '클레임을 찾을 수 없습니다.');
        if (claim.type === 'cancel' && update.status === 'completed') {
          throw new ApiError('VALIDATION', '취소 완료는 주문 취소 전용 처리로 진행해 주세요.');
        }
        if (update.status && update.status !== claim.status) {
          claim.statusHistory.push({
            status: update.status,
            occurredAt: new Date().toISOString(),
            note: '관리자 상태 변경',
          });
          claim.status = update.status;
        }
        if (update.adminMemo !== undefined) claim.adminMemo = update.adminMemo.trim();
        if (update.returnCourier !== undefined) claim.returnCourier = update.returnCourier.trim();
        if (update.returnTrackingNumber !== undefined)
          claim.returnTrackingNumber = update.returnTrackingNumber.trim();
        if (update.exchangeCourier !== undefined)
          claim.exchangeCourier = update.exchangeCourier.trim();
        if (update.exchangeTrackingNumber !== undefined)
          claim.exchangeTrackingNumber = update.exchangeTrackingNumber.trim();
        return structuredClone(claim);
      },
      async completeOrderCancellation(orderId, claimId, reason, options) {
        await prepareMutation(options, '주문 취소');
        const order = orders.find((item) => item.id === orderId);
        const claim = claims.find((item) => item.id === claimId);
        if (!order || !claim || claim.orderId !== orderId || claim.type !== 'cancel') {
          throw new ApiError('NOT_FOUND', '주문 또는 취소 요청을 찾을 수 없습니다.');
        }
        if (!reason.trim()) throw new ApiError('VALIDATION', '취소 사유를 입력해 주세요.');
        if (order.status === 'canceled' && claim.status === 'completed') {
          return {
            order: structuredClone(order),
            claim: structuredClone(claim),
          };
        }
        if (
          claim.status !== 'requested' ||
          !['paymentPending', 'paid', 'preparing'].includes(order.status)
        ) {
          throw new ApiError(
            'VALIDATION',
            '접수된 취소 요청과 취소 가능한 주문만 처리할 수 있습니다.',
          );
        }
        const buyerMember = members.find((member) => member.id === order.memberId);
        if (!buyerMember) throw new ApiError('NOT_FOUND', '주문 회원을 찾을 수 없습니다.');
        const skuRestorations = new Map<
          string,
          { product: AdminProduct; skuId: string; quantity: number }
        >();
        for (const line of order.lines) {
          if (!line.skuId) continue;
          const product = products.find((candidate) => candidate.id === line.productId);
          const sku = product?.skus?.find((candidate) => candidate.id === line.skuId);
          if (!product || !sku) {
            throw new ApiError(
              'VALIDATION',
              '주문 당시 SKU를 찾을 수 없어 취소를 완료할 수 없습니다. 상품 옵션을 복구한 뒤 다시 시도해 주세요.',
            );
          }
          const key = `${line.productId}:${line.skuId}`;
          const previous = skuRestorations.get(key);
          skuRestorations.set(key, {
            product,
            skuId: line.skuId,
            quantity: (previous?.quantity ?? 0) + line.quantity,
          });
        }
        const usedCouponPairs = (
          order.usedCouponIds ?? (order.usedCouponId ? [order.usedCouponId] : [])
        ).map((usedCouponId) => {
          const usedCoupon = ownedCoupons.find(
            (coupon) => coupon.id === usedCouponId && coupon.memberId === order.memberId,
          );
          const usedCouponDefinition = usedCoupon?.adminCouponId
            ? adminCoupons.find((coupon) => coupon.id === usedCoupon.adminCouponId)
            : undefined;
          if (!usedCoupon || !usedCouponDefinition) {
            throw new ApiError('VALIDATION', '주문에 사용한 쿠폰을 찾아 취소할 수 없습니다.');
          }
          return { usedCoupon, usedCouponDefinition };
        });
        const occurredAt = new Date().toISOString();
        for (const restoration of skuRestorations.values()) {
          const sku = restoration.product.skus?.find((item) => item.id === restoration.skuId);
          if (sku) sku.stockCount += restoration.quantity;
          if (
            restoration.product.autoSoldOut !== false &&
            restoration.product.skus?.some(
              (item) => item.salesStatus === 'active' && item.stockCount > 0,
            )
          ) {
            restoration.product.stockStatus = 'inStock';
          }
        }
        if (order.pointUsed > 0) {
          const point: AdminPoint = {
            id: `pt-cancel-${pointSequence++}`,
            memberId: buyerMember.id,
            description: '주문 취소 적립금 복원',
            reason: '주문 취소 적립금 복원',
            amount: order.pointUsed,
            occurredAt,
            expiresAt: null,
          };
          adminPoints.unshift(point);
          buyerMember.pointBalance += order.pointUsed;
        }
        for (const { usedCoupon, usedCouponDefinition } of usedCouponPairs) {
          if (!usedCoupon.isUsed) continue;
          usedCoupon.isUsed = false;
          usedCouponDefinition.usedCount = Math.max(0, usedCouponDefinition.usedCount - 1);
        }
        order.status = 'canceled';
        order.adminMemo = reason.trim();
        order.statusHistory.push({
          status: 'canceled',
          occurredAt,
          note: '취소 요청 처리',
        });
        claim.status = 'completed';
        claim.adminMemo = reason.trim();
        claim.statusHistory.push({
          status: 'completed',
          occurredAt,
          note: '주문 취소와 함께 처리',
        });
        return { order: structuredClone(order), claim: structuredClone(claim) };
      },
      async listByMember(memberId, options) {
        await assertCurrentMember(memberId);
        const memberOrderIds = new Set(
          orders.filter((order) => order.memberId === memberId).map((order) => order.id),
        );
        const buyerClaims = [
          ...claims
            .filter((claim) => memberOrderIds.has(claim.orderId))
            .map(({ adminMemo: _adminMemo, statusHistory: _statusHistory, ...claim }) => claim),
          ...withdrawnBuyerClaims.filter((claim) => memberOrderIds.has(claim.orderId)),
        ];
        return respondList(buyerClaims, options);
      },
      async withdrawBuyer(claimId, options) {
        await prepareMutation(options, '신청 철회');
        const member = await getCurrentMember();
        const claim = claims.find(
          (item) =>
            item.id === claimId &&
            orders.some((order) => order.id === item.orderId && order.memberId === member.id),
        );
        if (!claim || claim.status !== 'requested')
          throw new ApiError('VALIDATION', '접수 상태인 신청만 철회할 수 있습니다.');
        claims.splice(claims.indexOf(claim), 1);
        withdrawnBuyerClaims.push({ ...claim, status: 'withdrawn' });
      },
      async submitReturnInvoice(claimId, input, options) {
        await prepareMutation(options, '반품 운송장');
        const member = await getCurrentMember();
        const claim = claims.find(
          (item) =>
            item.id === claimId &&
            item.type === 'return' &&
            orders.some((order) => order.id === item.orderId && order.memberId === member.id),
        );
        if (!claim) throw new ApiError('NOT_FOUND', '반품 신청을 찾을 수 없습니다.');
        if (!input.courier.trim() || !input.trackingNumber.trim())
          throw new ApiError('VALIDATION', '택배사와 운송장 번호를 입력해 주세요.');
        claim.returnCourier = input.courier.trim();
        claim.returnTrackingNumber = input.trackingNumber.trim();
      },
    },
    coupons: {
      async list(options) {
        const member = await getCurrentMember();
        return respondList(getCheckoutBuyerCoupons(member.id), options);
      },
      async listCheckoutAvailable(options) {
        const member = await getCurrentMember();
        const coupons = getCheckoutBuyerCoupons(member.id).map((coupon) => ({
          // 소유 쿠폰별 고정 숫자 ID. 목록 순서나 다른 쿠폰의 사용·만료로 바뀌지 않습니다.
          id: toNumericCouponId(coupon.id),
          couponType: coupon.couponType,
          targetType: coupon.targetType,
          memberTarget: coupon.memberTarget,
          productIds: coupon.productIds,
          categoryIds: coupon.categoryIds,
          name: coupon.name,
          discountType: coupon.discountType === 'amount' ? ('AMOUNT' as const) : ('RATE' as const),
          discountValue: coupon.discountValue,
          maxDiscountAmount: coupon.maxDiscountAmount ?? null,
          minOrderAmount: coupon.minOrderAmount,
          expiresAt: coupon.expiresAt,
          status: 'AVAILABLE' as const,
        }));
        return respondList(coupons, options);
      },
      async historyList(options) {
        const member = await getCurrentMember();
        return respondList(getOwnedBuyerCoupons(member.id), options);
      },
      async availableList(options) {
        const member = await getCurrentMember();
        return respondList(getAvailableCouponOffers(member.id), options);
      },
      async acquire(couponId, options) {
        await prepareMutation(options, '쿠폰');
        const member = await getCurrentMember();
        const coupon = adminCoupons.find((item) => item.id === couponId);
        if (!coupon || coupon.issueMethod !== 'download')
          throw new ApiError('NOT_FOUND', '다운로드할 쿠폰을 찾을 수 없습니다.');
        const issuedCoupon = issueOwnedCoupon(coupon, member.id);
        return structuredClone(toBuyerCoupon(issuedCoupon, coupon));
      },
      async redeemCode(code, options) {
        await prepareMutation(options, '쿠폰');
        const member = await getCurrentMember();
        const coupon = adminCoupons.find(
          (item) =>
            item.issueMethod === 'code' &&
            item.code.trim().toLocaleLowerCase() === code.trim().toLocaleLowerCase(),
        );
        if (!coupon) throw new ApiError('NOT_FOUND', '등록할 수 있는 쿠폰 코드를 찾지 못했습니다.');
        if (findOwnedCoupon(member.id, coupon.id))
          throw new ApiError('VALIDATION', '이미 등록한 쿠폰 코드입니다.');
        return structuredClone(toBuyerCoupon(issueOwnedCoupon(coupon, member.id), coupon));
      },
      adminList: (options) => respondList(adminCoupons, options),
      async adminListPage(params = {}, options) {
        const rows = await respondList(adminCoupons, options);
        const page = params.page ?? 0;
        const size = params.size ?? 20;
        if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1)
          throw new ApiError('VALIDATION', '페이지 번호와 크기를 확인해 주세요.');
        return {
          content: rows.slice(page * size, (page + 1) * size),
          page,
          size,
          totalElements: rows.length,
          totalPages: Math.ceil(rows.length / size),
        };
      },
      async saveAdmin(input: AdminCouponInput, options) {
        await prepareMutation(options, '운영 쿠폰');
        if (!input.name.trim() || !input.code.trim())
          throw new ApiError('VALIDATION', '쿠폰명과 코드를 입력해 주세요.');
        if (!Number.isFinite(input.benefitValue) || input.benefitValue <= 0)
          throw new ApiError('VALIDATION', '쿠폰 혜택 값을 확인해 주세요.');
        if (input.benefitType === 'rate' && input.benefitValue > 100)
          throw new ApiError('VALIDATION', '할인율은 100% 이하여야 합니다.');
        if (!Number.isFinite(input.minimumOrderAmount) || input.minimumOrderAmount < 0)
          throw new ApiError('VALIDATION', '최소 주문 금액을 확인해 주세요.');
        if (
          adminCoupons.some(
            (coupon) =>
              coupon.code.toLocaleLowerCase() === input.code.trim().toLocaleLowerCase() &&
              coupon.id !== input.id,
          )
        ) {
          throw new ApiError('VALIDATION', '이미 사용 중인 쿠폰 코드입니다.');
        }
        let coupon: AdminCoupon;
        if (input.id) {
          const index = adminCoupons.findIndex((item) => item.id === input.id);
          if (index < 0) throw new ApiError('NOT_FOUND', '운영 쿠폰을 찾을 수 없습니다.');
          const existingCoupon = adminCoupons[index];
          if (!existingCoupon) throw new ApiError('NOT_FOUND', '운영 쿠폰을 찾을 수 없습니다.');
          coupon = {
            ...existingCoupon,
            ...input,
            id: input.id,
          };
          adminCoupons[index] = coupon;
        } else {
          coupon = {
            ...input,
            id: `coupon-admin-${adminCouponSequence++}`,
            issuedCount: 0,
            usedCount: 0,
          };
          adminCoupons.unshift(coupon);
        }
        return structuredClone(coupon);
      },
      async deleteAdmin(couponId, options) {
        await prepareMutation(options, '운영 쿠폰');
        const index = adminCoupons.findIndex((coupon) => coupon.id === couponId);
        if (index < 0) throw new ApiError('NOT_FOUND', '운영 쿠폰을 찾을 수 없습니다.');
        const coupon = adminCoupons[index];
        if (!coupon) throw new ApiError('NOT_FOUND', '운영 쿠폰을 찾을 수 없습니다.');
        if (coupon.issuedCount > 0 || coupon.usedCount > 0)
          throw new ApiError(
            'VALIDATION',
            '발급 또는 사용 이력이 있는 쿠폰은 삭제할 수 없습니다. 상태를 중지해 주세요.',
          );
        adminCoupons.splice(index, 1);
      },
    },
    points: {
      async list(options) {
        const member = await getCurrentMember();
        return respondList(
          adminPoints
            .filter((point) => point.memberId === member.id)
            .map(({ memberId: _memberId, reason: _reason, ...point }) => ({
              ...point,
              description: point.description ?? '',
            })),
          options,
        );
      },
      adminList: (options) => respondList(adminPoints, options),
      async adminListPage(params = {}, options) {
        const rows = await respondList(
          adminPoints.filter((point) => !params.memberId || point.memberId === params.memberId),
          options,
        );
        const page = params.page ?? 0;
        const size = params.size ?? 20;
        if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1)
          throw new ApiError('VALIDATION', '페이지 번호와 크기를 확인해 주세요.');
        return {
          content: rows.slice(page * size, (page + 1) * size),
          page,
          size,
          totalElements: rows.length,
          totalPages: Math.ceil(rows.length / size),
        };
      },
      async adjustAdmin(input, options) {
        await prepareMutation(options, '적립금');
        const member = members.find((item) => item.id === input.memberId);
        if (!member) throw new ApiError('NOT_FOUND', '회원을 찾을 수 없습니다.');
        if (!Number.isInteger(input.amount) || input.amount === 0 || !input.reason.trim())
          throw new ApiError('VALIDATION', '0이 아닌 정수 금액과 조정 사유를 입력해 주세요.');
        if (member.pointBalance + input.amount < 0)
          throw new ApiError('VALIDATION', '회원의 현재 적립금보다 많이 차감할 수 없습니다.');
        const point: AdminPoint = {
          id: `pt-admin-${adminPoints.length + 1}`,
          memberId: input.memberId,
          description: input.description?.trim() || input.reason.trim(),
          reason: input.reason.trim(),
          amount: input.amount,
          occurredAt: new Date().toISOString(),
          expiresAt: input.expiresAt ?? null,
        };
        adminPoints.unshift(point);
        member.pointBalance += input.amount;
        return structuredClone(point);
      },
    },
    addresses: {
      async list(options) {
        const member = await getCurrentMember();
        const ownedAddresses = mockAddresses
          .filter((address) => address.memberId === member.id)
          .map(({ memberId: _memberId, ...address }) => address);
        return respondList(ownedAddresses, options);
      },
    },
    notices: {
      list: (options) =>
        respondList(
          adminNotices
            .filter(
              (notice): notice is AdminNotice & { publishedAt: string } =>
                notice.isVisible && typeof notice.publishedAt === 'string',
            )
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map(({ isVisible: _isVisible, sortOrder: _sortOrder, ...notice }) => notice),
          options,
        ),
      async getById(noticeId, options) {
        const notices = await respondList(
          adminNotices
            .filter(
              (notice): notice is AdminNotice & { publishedAt: string } =>
                notice.isVisible && typeof notice.publishedAt === 'string',
            )
            .map(({ isVisible: _isVisible, sortOrder: _sortOrder, ...notice }) => notice),
          options,
        );
        const notice = notices.find((entry) => entry.id === noticeId);
        if (!notice) throw new ApiError('NOT_FOUND', '공지를 찾을 수 없습니다.');
        return notice;
      },
      async adminListPage(params = {}, options) {
        const notices = await respondList(
          [...adminNotices].sort((a, b) => a.sortOrder - b.sortOrder),
          options,
        );
        return pageItems(notices, params);
      },
      async saveAdmin(input: AdminNoticeInput, options) {
        await prepareMutation(options, '공지');
        if (!input.title.trim() || !input.body.trim())
          throw new ApiError('VALIDATION', '공지 제목과 내용을 입력해 주세요.');
        const item: AdminNotice = {
          ...structuredClone(input),
          id: input.id ?? `ntc-admin-${adminNotices.length + 1}`,
        };
        const index = adminNotices.findIndex((notice) => notice.id === item.id);
        if (index < 0) adminNotices.unshift(item);
        else adminNotices[index] = item;
        return structuredClone(item);
      },
      async deleteAdmin(noticeId, options) {
        await prepareMutation(options, '공지');
        const index = adminNotices.findIndex((notice) => notice.id === noticeId);
        if (index < 0) throw new ApiError('NOT_FOUND', '공지를 찾을 수 없습니다.');
        adminNotices.splice(index, 1);
      },
    },
    popups: {
      list: (options) => respondList([structuredClone(mockBuyerPopup)], options),
      adminList: (options) =>
        respondList(
          [...adminPopups].sort((left, right) => left.sortOrder - right.sortOrder),
          options,
        ),
      async saveAdmin(input: AdminPopupInput, options) {
        await prepareMutation(options, '팝업');
        if (
          !Number.isInteger(input.sortOrder) ||
          input.sortOrder < 0 ||
          !isValidPopupImageUrl(input.imageUrl)
        ) {
          throw new ApiError('VALIDATION', '팝업 이미지와 정렬 순서를 확인해 주세요.');
        }
        let popupId = input.id;
        if (!popupId) {
          do {
            popupId = `popup-admin-${String(popupSequence++).padStart(3, '0')}`;
          } while (adminPopups.some((popup) => popup.id === popupId));
        }
        const popup: AdminPopup = {
          ...structuredClone(input),
          title: input.title ?? '',
          body: input.body ?? '',
          imageUrl: input.imageUrl?.trim() || null,
          id: popupId,
        };
        const existingIndex = adminPopups.findIndex(
          (existingPopup) => existingPopup.id === popup.id,
        );
        if (existingIndex < 0) adminPopups.unshift(popup);
        else adminPopups[existingIndex] = popup;
        return structuredClone(popup);
      },
      async deleteAdmin(popupId, options) {
        await prepareMutation(options, '팝업');
        const popupIndex = adminPopups.findIndex((popup) => popup.id === popupId);
        if (popupIndex < 0) throw new ApiError('NOT_FOUND', '팝업을 찾을 수 없습니다.');
        adminPopups.splice(popupIndex, 1);
      },
    },
    events: {
      list: (options) => respondList(events, options),
      async getById(eventId, options) {
        const foundEvent = events.find((shopEvent) => shopEvent.id === eventId);
        return respondOne(foundEvent, '이벤트', options);
      },
    },
    faqs: {
      list: (options) =>
        respondList(
          adminFaqs
            .filter((faq) => faq.isVisible)
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map(({ isVisible: _isVisible, sortOrder: _sortOrder, ...faq }) => faq),
          options,
        ),
      adminList: (options) =>
        respondList(
          [...adminFaqs].sort((a, b) => a.sortOrder - b.sortOrder),
          options,
        ),
      async saveAdmin(input: AdminFaqInput, options) {
        await prepareMutation(options, 'FAQ');
        if (!input.category.trim() || !input.question.trim() || !input.answer.trim())
          throw new ApiError('VALIDATION', 'FAQ 분류, 질문, 답변을 입력해 주세요.');
        const item: AdminFaq = {
          ...structuredClone(input),
          id: input.id ?? `faq-admin-${adminFaqs.length + 1}`,
        };
        const index = adminFaqs.findIndex((faq) => faq.id === item.id);
        if (index < 0) adminFaqs.unshift(item);
        else adminFaqs[index] = item;
        return structuredClone(item);
      },
      async deleteAdmin(faqId, options) {
        await prepareMutation(options, 'FAQ');
        const index = adminFaqs.findIndex((faq) => faq.id === faqId);
        if (index < 0) throw new ApiError('NOT_FOUND', 'FAQ를 찾을 수 없습니다.');
        adminFaqs.splice(index, 1);
      },
    },
    inquiries: {
      async submit(input, options) {
        await prepareMutation(options, '1:1 문의');
        const member = await assertCurrentMember(input.memberId);
        const title = input.title.trim();
        const body = input.body.trim();
        if (!title || !body || title.length > 200 || body.length > 5000) {
          throw new ApiError(
            'VALIDATION',
            '문의 제목은 200자, 내용은 5,000자 이내로 입력해 주세요.',
          );
        }
        const createdAt = new Date().toISOString();
        const inquiry: AdminInquiry = {
          id: `inq-web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          memberId: member.id,
          title,
          body,
          status: 'waiting',
          createdAt,
          answer: null,
          adminMemo: '',
          statusHistory: [{ status: 'waiting', occurredAt: createdAt, note: '문의 접수' }],
        };
        persistInquiryChange(inquiry);
        return structuredClone({
          id: inquiry.id,
          memberId: member.id,
          title: inquiry.title,
          body: inquiry.body,
          status: inquiry.status,
          createdAt: inquiry.createdAt,
          answer: inquiry.answer,
        });
      },
      async listByMember(memberId, options) {
        await assertCurrentMember(memberId);
        await wait(config.mockLatencyMs, options?.signal);
        if (config.mockScenario === 'error')
          throw new ApiError('NETWORK', '목 API 오류 시나리오입니다.');
        if (config.mockScenario === 'empty') return [];
        return structuredClone(
          refreshInquiries()
            .filter(
              (inquiry): inquiry is AdminInquiry & { memberId: string } =>
                inquiry.memberId === memberId,
            )
            .sort((first, second) => second.createdAt.localeCompare(first.createdAt))
            .map(({ adminMemo: _adminMemo, statusHistory: _statusHistory, ...inquiry }) => inquiry),
        );
      },
      async adminList(options) {
        await wait(config.mockLatencyMs, options?.signal);
        if (config.mockScenario === 'error')
          throw new ApiError('NETWORK', '목 API 오류 시나리오입니다.');
        if (config.mockScenario === 'empty') return [];
        return structuredClone(
          [...refreshInquiries()].sort((first, second) =>
            second.createdAt.localeCompare(first.createdAt),
          ),
        );
      },
      async adminListPage(params: AdminInquiryListParams = {}, options) {
        const inquiryRecords = await this.adminList(options);
        const filteredRecords = inquiryRecords.filter(
          (inquiry) => params.status === undefined || inquiry.status === params.status,
        );
        const summaries: AdminInquirySummary[] = filteredRecords.map((inquiry) => ({
          id: inquiry.id,
          memberId: inquiry.memberId,
          title: inquiry.title,
          status: inquiry.status,
          createdAt: inquiry.createdAt,
          ...(inquiry.inquiryType === undefined ? {} : { inquiryType: inquiry.inquiryType }),
        }));
        return pageItems(summaries, params);
      },
      async adminGetById(inquiryId, options) {
        return respondOne(
          refreshInquiries().find((inquiry) => inquiry.id === inquiryId),
          '1:1 문의',
          options,
        );
      },
      async updateAdmin(inquiryId, update: AdminInquiryUpdate, options) {
        await prepareMutation(options, '1:1 문의');
        const latestInquiries = refreshInquiries();
        const inquiryIndex = latestInquiries.findIndex((item) => item.id === inquiryId);
        const inquiry = latestInquiries.find((item) => item.id === inquiryId);
        if (inquiryIndex < 0 || !inquiry)
          throw new ApiError('NOT_FOUND', '1:1 문의를 찾을 수 없습니다.');
        if (update.answer !== undefined && update.answer !== null && update.answer.length > 5000)
          throw new ApiError('VALIDATION', '공개 답변은 5,000자 이내로 입력해 주세요.');
        if (update.status === 'answered' && !(update.answer ?? inquiry.answer)?.trim())
          throw new ApiError('VALIDATION', '답변을 입력한 뒤 완료 처리해 주세요.');
        const previousStatus = inquiry.status;
        const updatedInquiry: AdminInquiry = {
          ...inquiry,
          ...structuredClone(update),
          statusHistory: [...inquiry.statusHistory],
        };
        if (update.status && update.status !== previousStatus)
          updatedInquiry.statusHistory.push({
            status: update.status,
            occurredAt: new Date().toISOString(),
            note: update.status === 'answered' ? '답변 등록' : '답변 상태 변경',
          });
        persistInquiryChange(updatedInquiry);
        return structuredClone(updatedInquiry);
      },
    },
    adminMembers: {
      list: async () => {
        throw new ApiError('NOT_IMPLEMENTED', '관리자 계약 API는 real 모드에서만 사용합니다.');
      },
      getById: async () => {
        throw new ApiError('NOT_IMPLEMENTED', '관리자 계약 API는 real 모드에서만 사용합니다.');
      },
      updateStatus: async () => {
        throw new ApiError('NOT_IMPLEMENTED', '관리자 계약 API는 real 모드에서만 사용합니다.');
      },
      resetMfa: async () => {
        throw new ApiError(
          'NOT_IMPLEMENTED',
          '관리자 OTP 초기화는 실제 서버에서만 실행할 수 있습니다.',
        );
      },
      updateRole: async () => {
        throw new ApiError('NOT_IMPLEMENTED', '관리자 계약 API는 real 모드에서만 사용합니다.');
      },
    },
    adminAuditLogs: {
      listPage: async () => {
        throw new ApiError('NOT_IMPLEMENTED', '관리자 계약 API는 real 모드에서만 사용합니다.');
      },
    },
    payments: {
      // 목 주문의 결제 대기 주문만 승인합니다. 금액은 목 주문 총액과 같아야 합니다.
      async confirm(input, options) {
        await prepareMutation(options, '결제');
        const order = orders.find((item) => item.orderNumber === input.orderId);
        if (!order) throw new ApiError('NOT_FOUND', '주문을 찾을 수 없습니다.');
        if (input.amount !== order.paymentTotal)
          throw new ApiError('VALIDATION', '결제 금액이 주문 금액과 다릅니다.');
        if (order.status === 'paymentPending') {
          order.status = 'paid';
          order.statusHistory.push({
            status: 'paid',
            occurredAt: new Date().toISOString(),
            note: '결제 승인',
          });
        }
        return { state: 'confirmed', order: structuredClone(order) };
      },
    },
    members: {
      async getCurrent(options) {
        return respondOne(await getCurrentMember(), '구매자 회원', options);
      },
      async list(options) {
        return respondList([toMemberContract(await getCurrentMember())], options);
      },
      adminList: (options) => respondList(members.map(toMemberContract), options),
    },
  };
  return api;
}
