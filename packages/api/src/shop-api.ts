import type {
  Address,
  AdminProduct,
  AdminProductDetailResponse,
  AdminProductStatus,
  AdminProductSummaryResponse,
  AdminBrand,
  AdminBanner,
  AdminBannerCreateInput,
  AdminBannerUpdateInput,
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
  AdminClaimRefundPreview,
  AdminClaimResponseStatus,
  Brand,
  BrandSummary,
  Category,
  Claim,
  ClaimType,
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
  AdminQuote,
  Quote,
  QuoteStatus,
  AdminProductReview,
  AdminProductQuestion,
  AdminLegalDocument,
  AdminLegalDocumentVersion,
  AdminAuditLog,
  LegalDocumentId,
  LegalDocumentVersion,
  PaymentConfirmResult,
  AdminPoint,
  AdminPointIdempotencyResponse,
  AdminReviewReportResponse,
  AdminShopSettings,
  CustomerUploadResponse,
  PresignedUrlResponse,
  ReviewReportReason,
  ReviewReportResponse,
  ReviewReportStatus,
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

/** 상품 리뷰 목록 조회 조건. photoOnly는 true일 때만 서버에 보냅니다(기본 false). */
export interface ProductReviewListParams extends PageParams {
  photoOnly?: boolean;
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

export interface AdminClaimListParams {
  type?: 'CANCEL' | 'RETURN' | 'EXCHANGE';
  status?: AdminClaimResponseStatus;
  orderNo?: string;
  memberId?: string;
  page?: number;
  size?: number;
  sort?: string;
}

export interface AdminLedgerPageParams {
  memberId?: string;
  page?: number;
  size?: number;
  sort?: string;
}

export interface ReviewableItem {
  orderItemId: number;
  orderNo: string;
  orderedAt: string;
  productId: string;
  productName: string;
  optionLabel: string | null;
  imageUrl: string | null;
}

export interface FixedContent {
  code: string;
  title: string;
  body: string;
  updatedAt?: string;
}

export interface WithdrawalCheck {
  withdrawable: boolean;
  activeOrderCount: number;
  passwordRequired: boolean;
}

export interface AdminInquiryListParams extends PageParams {
  status?: InquiryStatus;
}

export interface AdminQuoteListParams extends PageParams {
  status?: QuoteStatus;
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

/** 회원의 리뷰 신고 생성 입력. 중복 신고는 서버가 409로 거절합니다. */
export interface ReviewReportCreateInput {
  reason: ReviewReportReason;
  detail?: string;
}

export interface AdminReviewReportListParams extends PageParams {
  status?: ReviewReportStatus;
  sort?: string;
}

/** 리뷰 신고 처리 입력. 생략한 항목은 바꾸지 않습니다. 빈 객체는 거절합니다. */
export interface AdminReviewReportUpdate {
  status?: ReviewReportStatus;
  adminMemo?: string;
}

/** presigned URL 발급 입력(둘 다 필수) */
export interface PresignedUrlRequest {
  contentType: string;
  contentLength: number;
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
/**
 * 발주 전송 처리 입력. 화면은 발주처 묶음 단위로 보내므로 supplierId를 항상 넣습니다(서버는 생략도 허용).
 * lineKeys는 최대 500개입니다.
 */
export interface PurchaseMarkSentInput {
  /** 의도적으로 필수(서버는 생략 허용). 화면은 발주처 묶음 단위로 보내므로 항상 값을 넣습니다. */
  supplierId: string;
  lineKeys: PurchaseLineKey[];
}
/** 발주 전송 건너뜀 사유. 서버 PurchaseOrderSkippedLine.reason과 같습니다. */
export type PurchaseSkipReason =
  'ALREADY_SENT' | 'NOT_WAITING' | 'SUPPLIER_UNASSIGNED' | 'SUPPLIER_MISMATCH' | 'NOT_FOUND';
/** 건너뛴 라인 키와 사유 */
export interface PurchaseMarkSentSkippedLine {
  key: PurchaseLineKey;
  reason: PurchaseSkipReason;
}
/**
 * 발주 전송 처리 결과. updated는 이번에 전송 기록한 라인 수, skipped는 건너뛴 라인 수입니다.
 * 같은 요청을 다시 보내도 이미 보낸 라인은 ALREADY_SENT로 건너뛰므로 이중 기록되지 않습니다.
 */
export interface PurchaseMarkSentResult {
  updated: number;
  skipped: number;
  /** 이번 요청에서 기록한 발주 전송 시각(ISO). 기록한 라인이 없으면 null. */
  sentAt: string | null;
  updatedLines: PurchaseLineKey[];
  skippedLines: PurchaseMarkSentSkippedLine[];
}
export type AdminBrandInput = Omit<AdminBrand, 'id' | 'productCount'> & {
  id?: string;
};
export type AdminShopEventInput = Omit<AdminShopEvent, 'id'> & { id?: string };
/** 택배사는 서버 필드명 courier로 보냅니다(목 도메인의 표시용 trackingCarrier와 구분). status는 목 도메인 상태를 유지합니다. */
export type AdminOrderUpdate = Partial<
  Pick<AdminOrder, 'status' | 'trackingNumber' | 'adminMemo'>
> & {
  courier?: string;
};
/** 서버가 받는 회원 권한 값(USER·ADMIN). SUPER_ADMIN은 변경 대상이 아닙니다. */
export type AdminAssignableRole = 'USER' | 'ADMIN';
export interface AdminOrderCancelInput {
  reason: string;
  refundAccount?: RefundAccountInput;
}
export interface PaymentConfirmInput {
  paymentKey: string;
  orderId: string;
  /** 서버에 저장된 주문 금액과 비교하는 검증용 값입니다. 클라이언트가 계산해 보내지 않습니다. */
  amount: number;
}
export interface AdminAuditLogListParams {
  actorMemberId?: string;
  targetType?: string;
  kind?: 'READ' | 'CHANGE' | 'LOGIN';
  fromDate?: string;
  toDate?: string;
  page?: number;
  size?: number;
  sort?: string[];
}
export interface AdminOrderMemoUpdate {
  adminMemo: string;
}
export type AdminClaimUpdate = Partial<Pick<AdminClaim, 'adminMemo'>> & {
  status?: ClaimStatus;
  returnCourier?: string;
  returnTrackingNumber?: string;
  exchangeCourier?: string;
  exchangeTrackingNumber?: string;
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

/**
 * 견적 문의 접수 입력. memberId가 있으면 회원 토큰으로 보내고, 없으면 비회원 접수입니다.
 * 비회원 접수는 privacyAgreed(true)가 필요합니다. 연락 이메일은 서버 계약상 선택입니다.
 * 회원 접수는 memberId를 본문에 넣지 않습니다.
 */
export interface QuoteSubmitInput {
  memberId?: string;
  productId?: string;
  companyName: string;
  managerName: string;
  phone: string;
  email?: string;
  content: string;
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
export type InquirySubmitResult = Omit<Inquiry, 'memberId'> & {
  memberId?: string;
};
export type AdminProductReviewUpdate = Partial<
  Pick<AdminProductReview, 'isVisible' | 'adminReply' | 'adminMemo'>
>;
export type AdminProductQuestionUpdate = Partial<
  Pick<AdminProductQuestion, 'status' | 'answer' | 'adminMemo'>
>;

/**
 * 화면이 사용하는 API 계약입니다. 앱 runtime은 real adapter를 사용하고, mock 구현은 테스트에 한정합니다.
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
  /** 발주 관리. 결제 완료 주문 라인을 발주처별로 모아 보고 발주 전송을 기록합니다. 묶음 계산은 서버가 합니다. */
  purchaseOrders: {
    /** 발주처별 수집 묶음 목록. 수집 대상이 없는 발주처도 windowState empty로 포함하며, 발주처 미지정 라인이 있으면 supplierId null 버킷을 마지막에 붙입니다. */
    getCollection(options?: RequestOptions): Promise<PurchaseSupplierGroup[]>;
    /** 보낸 라인 중 대기(waiting) 라인만 발주 전송으로 기록합니다. 이미 보낸 라인은 다시 기록하지 않고 skipped(ALREADY_SENT)로 돌려줍니다. */
    markSent(
      input: PurchaseMarkSentInput,
      options?: RequestOptions,
    ): Promise<PurchaseMarkSentResult>;
  };
  products: {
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
      params?: ProductReviewListParams,
      options?: RequestOptions,
    ): Promise<PagedResult<ProductReview>>;
    /** 전체 리뷰 화면의 평점·사진 리뷰 요약 */
    getReviewSummary(productId: string, options?: RequestOptions): Promise<ProductReviewSummary>;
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
    createQuestion(
      productId: string,
      input: { title: string; content: string; isPrivate?: boolean },
      options?: RequestOptions,
    ): Promise<void>;
    listReviewableItems(options?: RequestOptions): Promise<ReviewableItem[]>;
    createReview(
      productId: string,
      input: { orderItemId: number; rating: number; content: string; imageKeys?: string[] },
      options?: RequestOptions,
    ): Promise<void>;
    /** 본인 리뷰 수정. 생략한 항목은 바꾸지 않습니다. 남의 리뷰는 서버가 NOT_FOUND로 거절합니다. */
    updateReview(
      productId: string,
      reviewId: string,
      input: { rating?: number; content?: string },
      options?: RequestOptions,
    ): Promise<void>;
    /** 본인 리뷰 삭제. 남의 리뷰는 서버가 NOT_FOUND로 거절합니다. */
    deleteReview(productId: string, reviewId: string, options?: RequestOptions): Promise<void>;
    /** 본인 상품 문의 삭제. 남의 문의는 서버가 NOT_FOUND로 거절합니다. */
    deleteQuestion(productId: string, questionId: string, options?: RequestOptions): Promise<void>;
    /** 리뷰 신고(로그인 필요). 본인 리뷰는 400, 중복 신고는 409로 서버가 거절합니다. */
    reportReview?(
      productId: string,
      reviewId: string,
      input: ReviewReportCreateInput,
      options?: RequestOptions,
    ): Promise<ReviewReportResponse>;
  };
  /** 관리자 리뷰 신고 관리 */
  reviewReports: {
    adminListPage(
      params?: AdminReviewReportListParams,
      options?: RequestOptions,
    ): Promise<PagedResult<AdminReviewReportResponse>>;
    adminUpdate(
      reportId: string,
      update: AdminReviewReportUpdate,
      options?: RequestOptions,
    ): Promise<AdminReviewReportResponse>;
  };
  contents: {
    get(code: string, options?: RequestOptions): Promise<FixedContent>;
  };
  /** 관리자 고정 콘텐츠. 이번 범위는 company 코드만 사용합니다(terms·privacy-policy는 legalDocuments가 관리). */
  adminContents: {
    list(options?: RequestOptions): Promise<FixedContent[]>;
    get(code: string, options?: RequestOptions): Promise<FixedContent>;
    save(
      code: string,
      input: { title: string; body: string },
      options?: RequestOptions,
    ): Promise<FixedContent>;
  };
  /** 구매자에게 노출하는 브랜드. 비노출 브랜드는 목록에서 빠지고 상세는 NOT_FOUND입니다. */
  brands: {
    /** W-32 디렉터리용 전체 노출 브랜드 목록 */
    list(options?: RequestOptions): Promise<BrandSummary[]>;
    getById(brandId: string, options?: RequestOptions): Promise<Brand>;
    /** 대표 브랜드. 설정이 없으면 null입니다. 로그인 토큰이 있으면 회원으로 처리됩니다. */
    featured(options?: RequestOptions): Promise<Brand | null>;
    adminList(options?: RequestOptions): Promise<AdminBrand[]>;
    saveAdmin(input: AdminBrandInput, options?: RequestOptions): Promise<AdminBrand>;
    deleteAdmin(brandId: string, options?: RequestOptions): Promise<void>;
  };
  /** 검색 결과가 없을 때 보여 줄 추천 검색어 */
  search: {
    recommendedKeywords(options?: RequestOptions): Promise<string[]>;
    getAdminRecommendedKeywords(options?: RequestOptions): Promise<string[]>;
    saveAdminRecommendedKeywords(keywords: string[], options?: RequestOptions): Promise<string[]>;
  };
  adminBanners: {
    list(options?: RequestOptions): Promise<AdminBanner[]>;
    create(input: AdminBannerCreateInput, options?: RequestOptions): Promise<AdminBanner>;
    update(
      bannerId: string,
      input: AdminBannerUpdateInput,
      options?: RequestOptions,
    ): Promise<AdminBanner>;
    delete(bannerId: string, options?: RequestOptions): Promise<void>;
  };
  adminUploads: {
    uploadImage(file: File, options?: RequestOptions): Promise<string>;
    /** presigned URL 발급. 501·503은 호출 측이 오류로 처리합니다. */
    getPresignedUrl?(
      input: PresignedUrlRequest,
      options?: RequestOptions,
    ): Promise<PresignedUrlResponse>;
    /** presigned 업로드 완료 확정. 결과 url을 돌려줍니다. */
    completePresignedUpload?(fileKey: string, options?: RequestOptions): Promise<string>;
  };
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
    /** 공개 버전 목록(시행 예정 포함, 본문 제외). */
    listVersions(
      documentId: LegalDocumentId,
      options?: RequestOptions,
    ): Promise<LegalDocumentVersion[]>;
    /** 관리자용 버전 목록(공개하지 않은 버전 포함). */
    adminListVersions(
      documentId: LegalDocumentId,
      options?: RequestOptions,
    ): Promise<AdminLegalDocumentVersion[]>;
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
      update: AdminOrderUpdate,
      options?: RequestOptions,
    ): Promise<AdminOrderDetailDto>;
    cancel(
      orderId: string,
      input: AdminOrderCancelInput,
      options?: RequestOptions,
    ): Promise<AdminOrderDetailDto>;
  };
  claims: {
    adminList(options?: RequestOptions): Promise<AdminClaim[]>;
    adminListPage(
      params?: AdminClaimListParams,
      options?: RequestOptions,
    ): Promise<AdminApiPage<AdminClaim>>;
    adminGetById(claimId: string, options?: RequestOptions): Promise<AdminClaim>;
    getAdminRefundPreview(
      claimId: string,
      buyerPaysShipping?: boolean,
      options?: RequestOptions,
    ): Promise<AdminClaimRefundPreview>;
    updateAdmin(
      claimId: string,
      update: AdminClaimUpdate,
      options?: RequestOptions,
    ): Promise<AdminClaim>;
    completeAdmin(
      claimId: string,
      input: {
        claimType: ClaimType;
        buyerPaysShipping?: boolean;
        restock?: boolean;
        reason?: string;
        refundAccount?: RefundAccountInput;
      },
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
    withdrawBuyer(claimId: string, options?: RequestOptions): Promise<void>;
    submitReturnInvoice(
      claimId: string,
      input: { courier: string; trackingNumber: string },
      options?: RequestOptions,
    ): Promise<void>;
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
    adminListPage(
      params?: Omit<AdminLedgerPageParams, 'memberId'>,
      options?: RequestOptions,
    ): Promise<AdminApiPage<AdminCoupon>>;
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
    adminListPage(
      params?: AdminLedgerPageParams,
      options?: RequestOptions,
    ): Promise<AdminApiPage<AdminPoint>>;
    adjustAdmin(
      input: {
        memberId: string;
        amount: number;
        reason: string;
        description?: string | null;
        expiresAt?: string | null;
      },
      options?: RequestOptions,
    ): Promise<AdminPoint>;
    /** 멱등 키로 처리된 적립금 조정 결과 조회(읽기 전용) */
    adminIdempotencyResult?(
      idempotencyKey: string,
      options?: RequestOptions,
    ): Promise<AdminPointIdempotencyResponse>;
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
    /**
     * 회원 본인 1:1 문의 취소(DELETE). 405는 서버 취소 API가 아직 없다는 뜻이라 준비 중으로 처리하고, 그 밖의 실패(404 포함)는 일반 실패로 처리합니다.
     */
    cancelMine?(inquiryId: string, options?: RequestOptions): Promise<void>;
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
  quotes: {
    /** 견적 문의 접수. 비회원도 보낼 수 있습니다(privacyAgreed 필요). 재시도 방지 키는 서버 계약에 없습니다. */
    create(input: QuoteSubmitInput, options?: RequestOptions): Promise<Quote>;
    /** 로그인한 회원 본인의 견적 문의 내역(페이지 단위, 1부터 시작). */
    listMine(params?: PageParams, options?: RequestOptions): Promise<PagedResult<Quote>>;
    /** 회원 본인 견적 문의 취소(DELETE). 405는 준비 중, 그 밖의 실패(404 포함)는 일반 실패로 처리합니다. */
    cancelMine?(quoteId: string, options?: RequestOptions): Promise<void>;
    adminListPage(
      params?: AdminQuoteListParams,
      options?: RequestOptions,
    ): Promise<PagedResult<AdminQuote>>;
    updateAdminStatus(
      quoteId: string,
      status: QuoteStatus,
      options?: RequestOptions,
    ): Promise<AdminQuote>;
  };
  members: {
    /** Returns only the current buyer session member. The mock does not implement real authentication. */
    getCurrent(options?: RequestOptions): Promise<BuyerSessionMember>;
    updateCurrentProfile?(input: { name?: string }, options?: RequestOptions): Promise<void>;
    /** Buyer-safe single-member list; never enumerates other member records. */
    list(options?: RequestOptions): Promise<Member[]>;
    /** Admin-only member directory contract; the mock has no server-side authorization. */
    adminList(options?: RequestOptions): Promise<Member[]>;
    /** 회원 이미지 업로드(로그인 필요). 파일 키와 url을 돌려줍니다. */
    uploadImage?(file: File, options?: RequestOptions): Promise<CustomerUploadResponse>;
  };
  adminMembers: {
    list(
      params: Pick<AdminApiPageParams, 'page' | 'size' | 'keyword'> & {
        status?: NonNullable<AdminMemberSummaryDto['status']>;
      },
      options?: RequestOptions,
    ): Promise<AdminApiPage<AdminMemberSummaryDto>>;
    getById(memberId: string, options?: RequestOptions): Promise<AdminMemberDetailDto>;
    updateStatus(
      memberId: string,
      status: 'ACTIVE' | 'SUSPENDED',
      reason?: string,
      options?: RequestOptions,
    ): Promise<AdminMemberDetailDto>;
    resetMfa(userId: string, options?: RequestOptions): Promise<void>;
    /** 회원 권한 변경. role은 USER·ADMIN만 받습니다. */
    updateRole(
      memberId: string,
      role: AdminAssignableRole,
      options?: RequestOptions,
    ): Promise<AdminMemberDetailDto>;
  };
  adminAuditLogs: {
    listPage(
      params?: AdminAuditLogListParams,
      options?: RequestOptions,
    ): Promise<AdminApiPage<AdminAuditLog>>;
  };
  payments: {
    /** 결제창 성공 후 결제를 승인합니다. 자동 재시도는 하지 않습니다. */
    confirm(input: PaymentConfirmInput, options?: RequestOptions): Promise<PaymentConfirmResult>;
  };
}
