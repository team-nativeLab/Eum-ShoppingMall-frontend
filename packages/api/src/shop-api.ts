import type {
  Address,
  AdminProduct,
  AdminProductDetailResponse,
  AdminProductStatus,
  AdminProductSummaryResponse,
  AdminBrand,
  AdminHomeContentInput,
  AdminDashboardPeriod,
  AdminDashboardSummary,
  AdminShopEvent,
  AdminSupplier,
  AdminOrder,
  AdminApiPage,
  AdminOrderSummaryDto,
  AdminOrderApiStatus,
  AdminOrderDetailDto,
  AdminMemberSummaryDto,
  AdminMemberDetailDto,
  AdminClaim,
  Brand,
  BrandSummary,
  Category,
  Claim,
  ClaimStatus,
  ClaimSubmitInput,
  CompanyInfo,
  Coupon,
  CouponOffer,
  BuyerSessionMember,
  BuyerOrderSummary,
  BuyerOrderDetail,
  AdminCoupon,
  AdminFaq,
  AdminNotice,
  AdminPopup,
  AdminInquiry,
  AdminInquirySummary,
  InquiryStatus,
  AdminProductReview,
  AdminProductQuestion,
  AdminLegalDocument,
  LegalDocumentId,
  AdminPoint,
  AdminShopSettings,
  AdminShippingPolicy,
  CheckoutOptions,
  ShippingPolicy,
  ServerCart,
  CartItemInput,
  CartItemUpdateInput,
  OrderPreviewInput,
  OrderPreview,
  ServerOrderCreateInput,
  RemoteAreaPolicy,
  MemberCheckoutCoupon,
  CreateOrderInput,
  Faq,
  HomeContent,
  Inquiry,
  Member,
  Notice,
  Order,
  OrderReceipt,
  PagedResult,
  Point,
  Product,
  ProductDetailItem,
  ProductListItem,
  ProductFacets,
  ProductReview,
  ProductQuestion,
  ProductQuestionStatus,
  ProductReviewSummary,
  ProductSuggestion,
  PurchaseLineKey,
  PurchaseSupplierGroup,
  ShopEvent,
  ShopPopup,
} from './types';

/** 상품 목록 조회 조건 */
export interface ProductListParams {
  categoryId?: string;
  keyword?: string;
  minPrice?: number;
  maxPrice?: number;
  brand?: string[];
  certification?: string[];
  excludeSoldOut?: boolean;
  sortBy?: 'recommended' | 'priceAsc' | 'priceDesc' | 'newest' | 'ratingDesc' | 'popular';
  page?: number;
  pageSize?: number;
  collection?: 'featured' | 'discounted';
}

/** Swagger 관리자 상품 목록 필터. page는 zero-based입니다. */
export interface AdminProductListParams {
  status?: AdminProductStatus;
  categoryId?: string;
  keyword?: string;
  page?: number;
  pageSize?: number;
  sort?: string[];
}

export interface AdminProductSkuCreateInput {
  optionName: string;
  price: number;
  stock: number;
}

export interface AdminProductSkuUpdateInput {
  optionName: string;
  price: number;
}

export interface AdminProductStockAdjustmentInput {
  delta: number;
  reason?: string;
}

/** 필터 개수 조회 조건. 개수는 브랜드·인증·가격 선택과 무관하게 카테고리·검색어 범위에서 셉니다. */
export type ProductFacetParams = Pick<ProductListParams, 'categoryId' | 'keyword'>;

/** 개수만 정하는 목록 조회 조건(관련·추천 상품) */
export interface ProductLimitParams {
  /** 최대 개수. 없으면 서버 기본값 */
  limit?: number;
}

/** 페이지 조회 조건 */
export interface PageParams {
  page?: number;
  pageSize?: number;
}

export type AddressInput = Omit<Address, 'id'>;

export interface AdminApiPageParams {
  page: number;
  size: number;
  keyword?: string;
  status?: AdminOrderApiStatus;
  memberId?: string;
  orderNo?: string;
}

export interface AdminInquiryListParams extends PageParams {
  status?: InquiryStatus;
}

export interface AdminProductQuestionListParams extends PageParams {
  status?: ProductQuestionStatus;
  productId?: string;
}

export interface AdminProductReviewListParams extends PageParams {
  productId?: string;
  isVisible?: boolean;
  rating?: number;
  sort?: string;
}

/** 모든 조회에 공통으로 넘길 수 있는 옵션 */
export interface RequestOptions {
  /** 화면을 떠나거나 쿼리가 취소되면 요청을 멈춥니다(TanStack Query의 signal을 그대로 넘김). */
  signal?: AbortSignal;
}

export type AdminProductInput = Omit<
  AdminProduct,
  'id' | 'createdAt' | 'rating' | 'reviewCount'
> & {
  id?: string;
};

export type AdminProductCertification = 'KCS' | 'SELF_CONFIRMATION' | 'TYPE_APPROVAL';
export type AdminProductDescriptionFormat = 'PLAIN' | 'RICH_V1';

/** Swagger ProductCreateRequest의 상세 이미지 항목입니다. URL은 이미지 업로드 API 응답이어야 합니다. */
export interface AdminProductImageInput {
  url: string;
  alt?: string;
}

/** Swagger ProductCreateRequest의 사양 항목입니다. */
export interface AdminProductSpecificationInput {
  label: string;
  value: string;
}

/** Swagger POST /api/v1/admin/products 요청 DTO. */
export interface AdminProductCreateInput {
  name: string;
  basePrice: number;
  categoryId?: number;
  description?: string;
  imageUrl?: string;
  listPrice?: number;
  priceVisible?: boolean;
  brand?: string;
  certifications?: AdminProductCertification[];
  recommendScore?: number;
  status?: AdminProductStatus;
  skus?: AdminProductSkuCreateInput[];
  productCode?: string;
  modelName?: string;
  summary?: string;
  countryOfOrigin?: string;
  shippingEstimate?: string;
  descriptionFormat?: AdminProductDescriptionFormat;
  images?: AdminProductImageInput[];
  specifications?: AdminProductSpecificationInput[];
  featured?: boolean;
  todayDeal?: boolean;
  supplierId?: number;
}

/** Swagger PATCH /api/v1/admin/products/{productId} 요청 DTO. SKU는 별도 endpoint에서 관리합니다. */
export type AdminProductUpdateInput = Partial<Omit<AdminProductCreateInput, 'skus'>>;

export type AdminSupplierInput = Omit<AdminSupplier, 'id'> & { id?: string };
/** 발주 전송 처리 입력(목 전용). lineKeys 중 supplierId 소속이 아니거나 이미 전송된 라인은 건너뜁니다. */
export interface PurchaseMarkSentInput {
  supplierId: string;
  lineKeys: PurchaseLineKey[];
}
/** 발주 전송 처리 결과. updated는 이번에 전송 처리한 라인 수, skipped는 건너뛴 라인 수입니다. */
export interface PurchaseMarkSentResult {
  updated: number;
  skipped: number;
}
export type AdminBrandInput = Omit<AdminBrand, 'id' | 'productCount'> & { id?: string };
export type AdminShopEventInput = Omit<AdminShopEvent, 'id'> & { id?: string };
export type AdminOrderUpdate = Partial<
  Pick<AdminOrder, 'status' | 'trackingCarrier' | 'trackingNumber' | 'adminMemo'>
>;
export interface AdminOrderMemoUpdate {
  adminMemo: string;
}
export type AdminClaimUpdate = Partial<Pick<AdminClaim, 'adminMemo'>> & {
  status?: ClaimStatus;
};
export type AdminCouponInput = Omit<AdminCoupon, 'id' | 'issuedCount' | 'usedCount'> & {
  id?: string;
};
export type AdminNoticeInput = Omit<AdminNotice, 'id'> & { id?: string };
export type AdminPopupInput = Omit<AdminPopup, 'id'> & { id?: string };
export type AdminFaqInput = Omit<AdminFaq, 'id'> & { id?: string };
export type AdminInquiryUpdate = Partial<Pick<AdminInquiry, 'status' | 'answer' | 'adminMemo'>>;

/**
 * 1:1 문의 접수 입력. memberId가 있으면 회원 토큰으로 보내고, 없으면 비회원 접수입니다.
 * 비회원 접수는 contactEmail과 privacyAgreed(true)가 필수입니다(real 모드 검증).
 */
export interface InquirySubmitInput {
  memberId?: string;
  title: string;
  body: string;
  inquiryType?: string;
  contactEmail?: string;
  privacyAgreed?: boolean;
}

export interface RefundAccountInput {
  bankCode: string;
  accountNumber: string;
  holderName: string;
}

export interface RefundBank {
  code: string;
  name: string;
}

export interface ClaimCreateItemInput {
  orderItemId: string;
  quantity: number;
}

/** 접수 결과. 비회원 접수는 memberId를 돌려받지 않습니다. */
export type InquirySubmitResult = Omit<Inquiry, 'memberId'> & { memberId?: string };
export type AdminProductReviewUpdate = Partial<
  Pick<AdminProductReview, 'isVisible' | 'adminReply' | 'adminMemo'>
>;
export type AdminProductQuestionUpdate = Partial<
  Pick<AdminProductQuestion, 'status' | 'answer' | 'adminMemo'>
>;

/**
 * 화면이 쓰는 조회 함수 묶음. mock(mock-api.ts)과 real(real-api.ts)이 같은 모양을 구현합니다.
 * 어느 구현을 쓸지는 각 앱의 src/lib/shop-api.ts가 빌드 상수(API_MODE)로 정해서,
 * real 빌드에서는 목 구현과 목 데이터가 번들에서 빠지게 합니다.
 */
export interface ShopApi {
  dashboard: {
    getAdminSummary(
      period: AdminDashboardPeriod,
      options?: RequestOptions,
    ): Promise<AdminDashboardSummary>;
  };
  suppliers: {
    adminList(options?: RequestOptions): Promise<AdminSupplier[]>;
    saveAdmin(input: AdminSupplierInput, options?: RequestOptions): Promise<AdminSupplier>;
    deleteAdmin(supplierId: string, options?: RequestOptions): Promise<void>;
  };
  /** 발주 관리(목 전용, real 계약 확정 전). 결제 완료 주문 라인을 발주처별로 모아 보고 발주 전송을 기록합니다. */
  purchaseOrders: {
    /** 발주처별 수집 묶음 목록. 수집 대상이 없는 발주처도 windowState empty로 포함하며, 발주처 미지정 라인이 있으면 supplierId null 버킷을 마지막에 붙입니다. */
    getCollection(options?: RequestOptions): Promise<PurchaseSupplierGroup[]>;
    /** 같은 발주처의 대기(waiting) 라인만 발주 전송 처리합니다. 멱등이며 두 번째 호출은 skipped로 집계됩니다. */
    markSent(
      input: PurchaseMarkSentInput,
      options?: RequestOptions,
    ): Promise<PurchaseMarkSentResult>;
  };
  products: {
    list(params?: ProductListParams, options?: RequestOptions): Promise<PagedResult<Product>>;
    /** 탐색 화면용 요약 목록. 상세·구매 정보가 없는 실제 API 응답을 그대로 표현합니다. */
    listCatalog(
      params?: ProductListParams,
      options?: RequestOptions,
    ): Promise<PagedResult<ProductListItem>>;
    getById(productId: string, options?: RequestOptions): Promise<Product>;
    getDetailById(productId: string, options?: RequestOptions): Promise<ProductDetailItem>;
    suggest(keyword: string, options?: RequestOptions): Promise<ProductSuggestion[]>;
    /** 목록 필터에 표시할 카테고리·브랜드·인증별 상품 수 */
    facets(params?: ProductFacetParams, options?: RequestOptions): Promise<ProductFacets>;
    /** 상세 화면 "함께 구매하면 좋은 제품". 기준 상품은 결과에서 빠지며, 고르는 규칙은 서버가 정합니다. */
    listRelated(
      productId: string,
      params?: ProductLimitParams,
      options?: RequestOptions,
    ): Promise<ProductListItem[]>;
    /** 검색 결과 없음 화면의 "추천 상품". 고르는 규칙은 서버가 정합니다. */
    listRecommended(params?: ProductLimitParams, options?: RequestOptions): Promise<Product[]>;
    listCatalogRecommended(
      params?: ProductLimitParams,
      options?: RequestOptions,
    ): Promise<ProductListItem[]>;
    /** 관리자용 전체 상품과 판매가·재고 편집 모델 */
    adminList(options?: RequestOptions): Promise<AdminProduct[]>;
    adminPage(
      params?: AdminProductListParams,
      options?: RequestOptions,
    ): Promise<PagedResult<AdminProductSummaryResponse>>;
    getAdminById(productId: string, options?: RequestOptions): Promise<AdminProductDetailResponse>;
    createAdmin(
      input: AdminProductCreateInput,
      options?: RequestOptions,
    ): Promise<AdminProductDetailResponse>;
    updateAdmin(
      productId: string,
      input: AdminProductUpdateInput,
      options?: RequestOptions,
    ): Promise<AdminProductDetailResponse>;
    createAdminSku(
      productId: string,
      input: AdminProductSkuCreateInput,
      options?: RequestOptions,
    ): Promise<AdminProductDetailResponse>;
    updateAdminSku(
      productId: string,
      skuId: string,
      input: AdminProductSkuUpdateInput,
      options?: RequestOptions,
    ): Promise<AdminProductDetailResponse>;
    deactivateAdminSku(
      productId: string,
      skuId: string,
      options?: RequestOptions,
    ): Promise<AdminProductDetailResponse>;
    adjustAdminSkuStock(
      productId: string,
      skuId: string,
      input: AdminProductStockAdjustmentInput,
      options?: RequestOptions,
    ): Promise<AdminProductDetailResponse>;
    saveAdmin(input: AdminProductInput, options?: RequestOptions): Promise<AdminProduct>;
    deleteAdmin(productId: string, options?: RequestOptions): Promise<void>;
    /** 상품 리뷰(최신순) */
    listReviews(
      productId: string,
      params?: PageParams,
      options?: RequestOptions,
    ): Promise<PagedResult<ProductReview>>;
    /** 전체 리뷰 화면의 평점·사진 리뷰 요약 */
    getReviewSummary(productId: string, options?: RequestOptions): Promise<ProductReviewSummary>;
    adminListReviews(options?: RequestOptions): Promise<AdminProductReview[]>;
    adminListReviewsPage(
      params?: AdminProductReviewListParams,
      options?: RequestOptions,
    ): Promise<PagedResult<AdminProductReview>>;
    updateReviewAdmin(
      reviewId: string,
      update: AdminProductReviewUpdate,
      options?: RequestOptions,
    ): Promise<AdminProductReview>;
    listQuestions(
      productId: string,
      options?: RequestOptions,
    ): Promise<ProductQuestion[] | PagedResult<ProductQuestion>>;
    adminListQuestions(options?: RequestOptions): Promise<AdminProductQuestion[]>;
    adminListQuestionsPage(
      params?: AdminProductQuestionListParams,
      options?: RequestOptions,
    ): Promise<PagedResult<AdminProductQuestion>>;
    adminGetQuestionById(
      questionId: string,
      options?: RequestOptions,
    ): Promise<AdminProductQuestion>;
    updateQuestionAdmin(
      questionId: string,
      update: AdminProductQuestionUpdate,
      options?: RequestOptions,
    ): Promise<AdminProductQuestion>;
  };
  /** 구매자에게 노출하는 브랜드. 비노출 브랜드는 목록에서 빠지고 상세는 NOT_FOUND입니다. */
  brands: {
    /** W-32 디렉터리용 전체 노출 브랜드 목록 */
    list(options?: RequestOptions): Promise<BrandSummary[]>;
    getById(brandId: string, options?: RequestOptions): Promise<Brand>;
    adminList(options?: RequestOptions): Promise<AdminBrand[]>;
    saveAdmin(input: AdminBrandInput, options?: RequestOptions): Promise<AdminBrand>;
    deleteAdmin(brandId: string, options?: RequestOptions): Promise<void>;
  };
  /** 검색 결과가 없을 때 보여 줄 추천 검색어 */
  search: { recommendedKeywords(options?: RequestOptions): Promise<string[]> };
  /** 주문서의 mock 배송·결제 선택지. real API 미연결 상태에서는 NOT_IMPLEMENTED입니다. */
  checkout: {
    getOptions(options?: RequestOptions): Promise<CheckoutOptions>;
    preview(input: OrderPreviewInput, options?: RequestOptions): Promise<OrderPreview>;
  };
  cart: {
    get(options?: RequestOptions): Promise<ServerCart>;
    add(input: CartItemInput, options?: RequestOptions): Promise<ServerCart>;
    update(
      skuId: number,
      input: CartItemUpdateInput,
      options?: RequestOptions,
    ): Promise<ServerCart>;
    delete(skuId: number, options?: RequestOptions): Promise<ServerCart>;
  };
  shippingPolicy?: {
    get(options?: RequestOptions): Promise<ShippingPolicy>;
    getRemoteArea(zipCode: string, options?: RequestOptions): Promise<RemoteAreaPolicy>;
    adminGet?(options?: RequestOptions): Promise<AdminShippingPolicy>;
    saveAdmin?(
      input: Omit<AdminShippingPolicy, 'updatedAt'>,
      options?: RequestOptions,
    ): Promise<AdminShippingPolicy>;
  };
  categories: {
    list(options?: RequestOptions): Promise<Category[]>;
    adminList(options?: RequestOptions): Promise<Category[]>;
    save(
      input: Omit<Category, 'id'> & { id?: string },
      options?: RequestOptions,
    ): Promise<Category>;
    delete(categoryId: string, options?: RequestOptions): Promise<void>;
  };
  home: {
    getContent(options?: RequestOptions): Promise<HomeContent>;
    getAdminContent(options?: RequestOptions): Promise<AdminHomeContentInput>;
    saveAdminContent(
      input: AdminHomeContentInput,
      options?: RequestOptions,
    ): Promise<AdminHomeContentInput>;
  };
  /** 푸터 사업자·고객센터 정보 */
  company: {
    getInfo(options?: RequestOptions): Promise<CompanyInfo>;
    getAdminInfo(options?: RequestOptions): Promise<CompanyInfo | null>;
    saveAdminInfo(input: CompanyInfo, options?: RequestOptions): Promise<CompanyInfo>;
  };
  legalDocuments: {
    getPublished(
      documentId: LegalDocumentId,
      options?: RequestOptions,
    ): Promise<AdminLegalDocument>;
    adminList(options?: RequestOptions): Promise<AdminLegalDocument[]>;
    saveAdmin(input: AdminLegalDocument, options?: RequestOptions): Promise<AdminLegalDocument>;
  };
  orders: {
    adminList(options?: RequestOptions): Promise<AdminOrder[]>;
    adminGetById(orderId: string, options?: RequestOptions): Promise<AdminOrder>;
    updateAdmin(
      orderId: string,
      update: AdminOrderUpdate,
      options?: RequestOptions,
    ): Promise<AdminOrder>;
    listByMember(memberId: string, options?: RequestOptions): Promise<Order[]>;
    listBuyerSummaries?(
      page?: number,
      options?: RequestOptions,
    ): Promise<PagedResult<BuyerOrderSummary>>;
    listBuyerDetailsPage?(
      page?: number,
      size?: number,
      options?: RequestOptions,
    ): Promise<PagedResult<Order>>;
    getBuyerDetail?(orderNo: string, options?: RequestOptions): Promise<BuyerOrderDetail>;
    cancelBuyerOrder?(orderNo: string, options?: RequestOptions): Promise<BuyerOrderDetail>;
    cancelBuyerOrderWithRefundAccount?(
      orderNo: string,
      account: RefundAccountInput,
      options?: RequestOptions,
    ): Promise<BuyerOrderDetail>;
    listRefundBanks?(options?: RequestOptions): Promise<RefundBank[]>;
    verifyRefundAccount?(
      orderNo: string,
      account: RefundAccountInput,
      options?: RequestOptions,
    ): Promise<boolean>;
    getById(orderId: string, options?: RequestOptions): Promise<Order>;
    create(input: CreateOrderInput, options?: RequestOptions): Promise<OrderReceipt>;
    createFromCheckout(
      input: ServerOrderCreateInput,
      idempotencyKey: string,
      options?: RequestOptions,
    ): Promise<OrderReceipt>;
  };
  adminOrders: {
    list(
      params: AdminApiPageParams,
      options?: RequestOptions,
    ): Promise<AdminApiPage<AdminOrderSummaryDto>>;
    getById(orderId: string, options?: RequestOptions): Promise<AdminOrderDetailDto>;
    update(
      orderId: string,
      update: AdminOrderMemoUpdate,
      options?: RequestOptions,
    ): Promise<AdminOrderDetailDto>;
    cancel(orderId: string, reason: string, options?: RequestOptions): Promise<AdminOrderDetailDto>;
  };
  claims: {
    adminList(options?: RequestOptions): Promise<AdminClaim[]>;
    updateAdmin(
      claimId: string,
      update: AdminClaimUpdate,
      options?: RequestOptions,
    ): Promise<AdminClaim>;
    submit(input: ClaimSubmitInput, options?: RequestOptions): Promise<Claim>;
    /** 취소 요청과 주문 상태를 단일 mock mutation으로 처리합니다. */
    completeOrderCancellation(
      orderId: string,
      claimId: string,
      reason: string,
      options?: RequestOptions,
    ): Promise<{ order: AdminOrder; claim: AdminClaim }>;
    listByMember(memberId: string, options?: RequestOptions): Promise<Claim[]>;
    listBuyerPage?(
      page?: number,
      size?: number,
      options?: RequestOptions,
    ): Promise<PagedResult<Claim>>;
    getBuyerById?(claimId: string, options?: RequestOptions): Promise<Claim | null>;
    submitBuyer?(
      orderNo: string,
      input: ClaimSubmitInput,
      refundAccount?: RefundAccountInput,
      options?: RequestOptions,
    ): Promise<Claim>;
  };
  coupons: {
    /** Coupons currently eligible for checkout. */
    list(options?: RequestOptions): Promise<Coupon[]>;
    listCheckoutAvailable(options?: RequestOptions): Promise<MemberCheckoutCoupon[]>;
    historyList(options?: RequestOptions): Promise<Coupon[]>;
    availableList(options?: RequestOptions): Promise<CouponOffer[]>;
    acquire(couponId: string, options?: RequestOptions): Promise<Coupon>;
    redeemCode(code: string, options?: RequestOptions): Promise<Coupon>;
    adminList(options?: RequestOptions): Promise<AdminCoupon[]>;
    saveAdmin(input: AdminCouponInput, options?: RequestOptions): Promise<AdminCoupon>;
    deleteAdmin(couponId: string, options?: RequestOptions): Promise<void>;
  };
  settings: {
    getAdmin(options?: RequestOptions): Promise<AdminShopSettings>;
    saveAdmin(input: AdminShopSettings, options?: RequestOptions): Promise<AdminShopSettings>;
  };
  points: {
    list(options?: RequestOptions): Promise<Point[]>;
    listBuyerPage?(
      page?: number,
      size?: number,
      options?: RequestOptions,
    ): Promise<PagedResult<Point>>;
    getBuyerBalance?(options?: RequestOptions): Promise<number>;
    adminList(options?: RequestOptions): Promise<AdminPoint[]>;
    adjustAdmin(
      input: { memberId: string; amount: number; reason: string; expiresAt: string | null },
      options?: RequestOptions,
    ): Promise<AdminPoint>;
  };
  addresses: {
    list(options?: RequestOptions): Promise<Address[]>;
    create?(input: AddressInput, options?: RequestOptions): Promise<Address>;
    update?(addressId: string, input: AddressInput, options?: RequestOptions): Promise<Address>;
    delete?(addressId: string, options?: RequestOptions): Promise<void>;
  };
  notices: {
    list(options?: RequestOptions): Promise<Notice[]>;
    listBuyerPage?(options?: RequestOptions): Promise<PagedResult<Notice>>;
    getById(noticeId: string, options?: RequestOptions): Promise<Notice>;
    adminList(options?: RequestOptions): Promise<AdminNotice[]>;
    adminListPage(params?: PageParams, options?: RequestOptions): Promise<PagedResult<AdminNotice>>;
    saveAdmin(input: AdminNoticeInput, options?: RequestOptions): Promise<AdminNotice>;
    deleteAdmin(noticeId: string, options?: RequestOptions): Promise<void>;
  };
  popups: {
    list(options?: RequestOptions): Promise<ShopPopup[]>;
    adminList(options?: RequestOptions): Promise<AdminPopup[]>;
    saveAdmin(input: AdminPopupInput, options?: RequestOptions): Promise<AdminPopup>;
    deleteAdmin(popupId: string, options?: RequestOptions): Promise<void>;
  };
  events: {
    list(options?: RequestOptions): Promise<ShopEvent[]>;
    getById(eventId: string, options?: RequestOptions): Promise<ShopEvent>;
    adminList(options?: RequestOptions): Promise<AdminShopEvent[]>;
    saveAdmin(input: AdminShopEventInput, options?: RequestOptions): Promise<AdminShopEvent>;
    deleteAdmin(eventId: string, options?: RequestOptions): Promise<void>;
  };
  faqs: {
    list(options?: RequestOptions): Promise<Faq[]>;
    adminList(options?: RequestOptions): Promise<AdminFaq[]>;
    saveAdmin(input: AdminFaqInput, options?: RequestOptions): Promise<AdminFaq>;
    deleteAdmin(faqId: string, options?: RequestOptions): Promise<void>;
  };
  inquiries: {
    /**
     * 접수 후 응답 매핑에 실패하면 real 구현은 InquirySubmitUnconfirmedError를 던집니다.
     * 서버에는 이미 접수됐을 수 있으므로 호출 측은 재제출을 막아야 합니다.
     */
    submit(input: InquirySubmitInput, options?: RequestOptions): Promise<InquirySubmitResult>;
    listByMember(memberId: string, options?: RequestOptions): Promise<Inquiry[]>;
    listBuyerPage?(options?: RequestOptions): Promise<PagedResult<Inquiry>>;
    getBuyerById?(inquiryId: string, memberId: string, options?: RequestOptions): Promise<Inquiry>;
    adminList(options?: RequestOptions): Promise<AdminInquiry[]>;
    adminListPage(
      params?: AdminInquiryListParams,
      options?: RequestOptions,
    ): Promise<PagedResult<AdminInquirySummary>>;
    adminGetById(inquiryId: string, options?: RequestOptions): Promise<AdminInquiry>;
    updateAdmin(
      inquiryId: string,
      update: AdminInquiryUpdate,
      options?: RequestOptions,
    ): Promise<AdminInquiry>;
  };
  members: {
    /** Returns only the current buyer session member. The mock does not implement real authentication. */
    getCurrent(options?: RequestOptions): Promise<BuyerSessionMember>;
    updateCurrentProfile?(input: { name?: string }, options?: RequestOptions): Promise<void>;
    /** Buyer-safe single-member list; never enumerates other member records. */
    list(options?: RequestOptions): Promise<Member[]>;
    /** Admin-only member directory contract; the mock has no server-side authorization. */
    adminList(options?: RequestOptions): Promise<Member[]>;
  };
  adminMembers: {
    list(
      params: Pick<AdminApiPageParams, 'page' | 'size' | 'keyword'>,
      options?: RequestOptions,
    ): Promise<AdminApiPage<AdminMemberSummaryDto>>;
    getById(memberId: string, options?: RequestOptions): Promise<AdminMemberDetailDto>;
    updateStatus(
      memberId: string,
      status: 'ACTIVE' | 'SUSPENDED',
      reason?: string,
      options?: RequestOptions,
    ): Promise<AdminMemberDetailDto>;
  };
}
