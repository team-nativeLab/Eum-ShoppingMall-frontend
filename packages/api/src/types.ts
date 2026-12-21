/**
 * 쇼핑몰 도메인 타입.
 * 실제 API 스펙이 확정되면 이 파일을 기준으로 맞춥니다. 화면 코드는 이 타입만 의존합니다.
 * 금액 단위는 모두 원(KRW, 정수)이고, 날짜는 ISO 8601 문자열입니다.
 */

/** 재고 상태 */
export type StockStatus = 'inStock' | 'soldOut';

/** 관리자 대시보드 조회 기간 */
export type AdminDashboardPeriod = 'TODAY' | 'WEEK' | 'MONTH';

/** 관리자 대시보드에서 서버가 집계한 운영 지표 */
export interface AdminDashboardSummary {
  period: AdminDashboardPeriod;
  from: string | null;
  paidOrderCount: number | null;
  salesAmount: number | null;
  newMemberCount: number | null;
  pendingInquiryCount: number | null;
}

/** 상품 카테고리 */
export interface Category {
  id: string;
  slug: string;
  name: string;
  parentId: string | null;
  /** 홈 카테고리 바에 이름 아래 보여 줄 짧은 소개. 없으면 null */
  description: string | null;
  /**
   * 홈 카테고리 바 아이콘 키(예: "hard-hat"). 화면이 아는 키가 아니거나 null이면 기본 아이콘을 씁니다.
   * 서버가 아이콘 이미지 URL을 주게 되면 이 필드를 대체합니다.
   */
  iconKey: string | null;
  isVisible?: boolean;
  sortOrder?: number;
  filterAttributes?: { id: string; name: string; values: string[] }[];
}

/** 브랜드 목록 항목(W-32 디렉터리·전체 메뉴). 구매자에게 노출하는 브랜드만 내려옵니다. */
export interface BrandImageSettings {
  fit: 'contain' | 'cover';
  width: number;
  height: number;
}

export interface BrandSummary {
  id: string;
  name: string;
  /** 영문 표기. 없으면 null */
  englishName: string | null;
  /** 로고 이미지 URL. 아직 없으면 null(플레이스홀더 표시) */
  logoUrl: string | null;
  /** 로고 표시 방식과 영역 크기. 누락된 기존 데이터는 화면 기본값을 씁니다. */
  logoSettings?: BrandImageSettings;
  /** 브랜드 선택 패널과 CTA에 사용할 대표 색상. 이전 레코드는 기본 색상을 사용합니다. */
  accentColor?: string;
  /** 한 줄 소개(관리자 입력 텍스트). 없으면 null */
  tagline: string | null;
  /** 구매자에게 노출되는 이 브랜드 상품 수 */
  productCount: number;
}

/** 브랜드 상세(W-33). 관리자 입력 텍스트는 화면에서 텍스트 노드로만 그립니다. */
export interface Brand extends BrandSummary {
  /** 히어로 사진 URL. 없으면 null(로고 패널로 대체) */
  coverImageUrl: string | null;
  /** 커버 표시 방식과 영역 크기. 누락된 기존 데이터는 화면 기본값을 씁니다. */
  coverSettings?: BrandImageSettings;
  /** 주력 분야. 없으면 null */
  mainField: string | null;
  /** 원산지. 없으면 null */
  originCountry: string | null;
  /** 주요 인증 표시 문구. 없으면 null */
  certification: string | null;
  /** 브랜드 스토리. 등록하지 않았으면 null */
  story: { title: string; body: string } | null;
}

/** 관리자에서 편집하는 브랜드 운영 상태 */
export interface AdminBrand extends Brand {
  isVisible: boolean;
  sortOrder?: number;
}

/** 상품 */
export interface Product {
  id: string;
  name: string;
  brand: string;
  categoryId: string;
  /** 구매자 응답 가격. 금액 비공개 상품은 실제 금액 대신 null을 받습니다. */
  price: number | null;
  /** 할인 전 정가. 할인이 없으면 null */
  listPrice: number | null;
  /**
   * 관리자의 "금액 표시 / 금액 미표시" 토글. price 값과 독립입니다.
   * false이면 가격 자리에 "구매 불가"를 보여 주고 바로 구매를 막습니다(장바구니 담기·찜은 가능).
   */
  priceVisible: boolean;
  stockStatus: StockStatus;
  /** 대표 이미지 URL. 아직 이미지가 없으면 null(플레이스홀더 표시) */
  thumbnailUrl: string | null;
  summary: string;
  /** 상세 본문 콘텐츠. 없으면 summary를 노출합니다. */
  detailDescription?: string;
  /** 상세 본문 서식. 이전 데이터처럼 없으면 평문으로 표시합니다. */
  detailDescriptionFormat?: 'plain' | 'rich-v1';
  /** 모델명. 등록하지 않았으면 null */
  modelName: string | null;
  /** 상세 갤러리. 서버 이미지가 아직 없으면 빈 배열입니다. */
  images: ProductImage[];
  /** 필수 여부를 포함한 구매 옵션 */
  options: ProductOption[];
  /** 옵션 조합별 추가금·재고·판매 상태. SKU 편집 행이 있는 경우에만 제공합니다. */
  skus?: ProductSku[];
  /** 상품에 노출할 사양 */
  specifications: ProductSpecification[];
  /** 상품 인증 표시명 */
  certifications: string[];
  /** 배송 및 반품 안내 */
  shipping: ProductShipping;
  /** 구매 전 안내(출고·증빙·교환·반품 등). 운영에서 정한 항목을 순서대로 보여 줍니다. */
  purchaseNotices: ProductPurchaseNotice[];
  /** 상품 평점. 리뷰가 없으면 null */
  rating: number | null;
  reviewCount: number;
  /** 최근 등록 상품 정렬에 쓰는 ISO 날짜 */
  createdAt: string;
  /** 홈 베스트 상품에 포함할지 여부 */
  isFeatured: boolean;
}

/** 상세 응답에 포함된 SKU. 옵션 그룹과 가격 계산 방식은 별도 계약이 필요합니다. */
export interface ApiProductDetailSku {
  id: string;
  optionName: string;
  price: number | null;
  soldOut: boolean;
}

/** 실제 상세 API가 제공하는 필드만 담는 구매자 상세 모델입니다. */
export interface ApiProductDetail {
  kind: 'api-detail';
  id: string;
  name: string;
  brand: string | null;
  categoryId: string | null;
  price: number | null;
  listPrice: number | null;
  priceVisible: boolean;
  stockStatus: StockStatus;
  thumbnailUrl: string | null;
  summary: string | null;
  detailDescription: string;
  detailDescriptionFormat: 'plain' | 'rich-v1';
  modelName: string | null;
  images: ProductImage[];
  skus: ApiProductDetailSku[];
  specifications: ProductSpecification[];
  certifications: string[];
  countryOfOrigin: string | null;
  shippingEstimate: string | null;
  rating: number | null;
  reviewCount: number;
  isFeatured: boolean;
  todayDeal: boolean;
  shippingFeeType: ProductShippingFeeType;
  /** FIXED·CONDITIONAL_FREE일 때 서버가 주는 상품 배송비. 그 밖에는 null일 수 있습니다. */
  shippingFee: number | null;
  /** CONDITIONAL_FREE의 무료배송 기준 금액 */
  freeShippingThreshold: number | null;
}

/** 상품 배송비 유형. DEFAULT는 전역 기본 배송비 정책을 따릅니다. */
export type ProductShippingFeeType = 'DEFAULT' | 'FREE' | 'FIXED' | 'CONDITIONAL_FREE';

export type ProductDetailItem = Product | ApiProductDetail;

/** 검색·탐색 목록 API가 제공하는 요약 모델. 상세·구매 필드는 의도적으로 포함하지 않습니다. */
export interface ProductSummary {
  kind: 'summary';
  id: string;
  name: string;
  brand: string;
  categoryId: string | null;
  price: number | null;
  listPrice: number | null;
  priceVisible: boolean;
  stockStatus: StockStatus;
  thumbnailUrl: string | null;
  rating: number | null;
  reviewCount: number;
  certifications: string[];
  isFeatured: boolean;
  todayDeal: boolean;
  optionRequired: boolean;
  /** 옵션이 하나뿐인 상품의 기본 SKU ID. 없으면 null입니다. */
  defaultSkuId: string | null;
}

export type ProductListItem = Product | ProductSummary;

/** 발주처 주문 수신 채널 */
export type SupplierOrderChannel = 'email' | 'fax';

/** 관리자 발주처 관리 정보 */
export interface AdminSupplier {
  id: string;
  companyName: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  orderChannel: SupplierOrderChannel;
  orderEmail: string | null;
  orderFax: string | null;
  address: string;
  memo: string;
  /**
   * 발주 수집 마감 기한(일). 정수 1~14. 서버 기본값은 새 발주처 2일입니다.
   * 응답에 이 필드가 없으면 undefined로 두고, 화면은 기본값 2일로 보여 줍니다.
   */
  orderDeadlineDays?: number;
  /**
   * 수집 창이 닫히면 발주 관리에서 자동 발주 대상으로 표시할지 여부. 기본 false.
   * 서버가 발주 자체를 보내지는 않습니다.
   */
  autoOrderEnabled?: boolean;
}

/** 구매자에게 공개할 옵션 조합별 판매 정보 */
export interface ProductSku {
  id: string;
  optionLabels: string[];
  priceDelta: number;
  isAvailable: boolean;
  imageUrl: string | null;
}

/** 구매자 응답과 별도로 실제 가격을 보관하는 Admin 편집 모델 */
export interface AdminProduct extends Omit<Product, 'price' | 'skus'> {
  price: number;
  /** 관리자용 상품 응답에서만 쓰는 발주처 ID */
  supplierId?: string;
  productCode?: string;
  stockCount?: number;
  /** SKU 재고가 모두 0이면 구매자 상품 상태도 품절로 표시합니다. */
  autoSoldOut?: boolean;
  salesStatus?: 'active' | 'paused' | 'ended';
  isVisible?: boolean;
  manufacturer?: string;
  material?: string;
  dimensions?: string;
  weight?: string;
  detailDescription?: string;
  skus?: AdminProductSku[];
}

/** 관리자가 옵션 조합별로 관리하는 SKU 재고 행 */
export interface AdminProductSku {
  id: string;
  optionLabels: string[];
  productCode: string;
  priceDelta: number;
  stockCount: number;
  salesStatus: 'active' | 'paused' | 'ended';
  imageId: string | null;
}

/** Swagger 관리자 상품 목록 응답. 레거시 편집 모델과 섞지 않습니다. */
export type AdminProductStatus = 'ON_SALE' | 'SOLD_OUT' | 'HIDDEN' | 'DELETED';

export interface AdminProductSummaryResponse {
  id: string;
  categoryId: string | null;
  name: string;
  brand: string | null;
  imageUrl: string | null;
  basePrice: number;
  listPrice: number | null;
  priceVisible: boolean;
  status: AdminProductStatus;
  createdAt: string;
  productCode: string | null;
  supplierId: string | null;
}

/** Swagger 관리자 SKU 응답. price는 할인 전 기준가가 아닌 최종 판매가입니다. */
export interface AdminProductSkuResponse {
  id: string;
  optionName: string;
  price: number;
  stock: number;
  active: boolean;
}

/** Swagger 관리자 상품 상세 응답. */
export interface AdminProductDetailResponse extends AdminProductSummaryResponse {
  description: string;
  skus: AdminProductSkuResponse[];
  updatedAt: string;
  modelName: string | null;
  summary: string | null;
  countryOfOrigin: string | null;
  shippingEstimate: string | null;
}

/** 상품 상세 이미지 */
export interface ProductImage {
  id: string;
  url: string;
  alt: string;
}

/** 상품 옵션 선택지 */
export interface ProductOptionChoice {
  id: string;
  label: string;
  priceDelta: number;
}

/** 상품 구매 옵션 */
export interface ProductOption {
  id: string;
  label: string;
  required: boolean;
  choices: ProductOptionChoice[];
}

/** 상세 화면 사양 표의 한 행 */
export interface ProductSpecification {
  label: string;
  value: string;
}

/** 상품 배송 정보 */
export interface ProductShipping {
  method: string;
  estimate: string;
  fee: number;
  countryOfOrigin: string;
  /** 상세 "배송/교환/반품 안내" 본문 */
  policy: string;
}

/** 상세 구매 영역의 안내 한 줄(예: 출고 / 평일 오후 2시 이전 결제 시 당일 출고) */
export interface ProductPurchaseNotice {
  label: string;
  description: string;
}

/** 상품 리뷰 */
export interface ProductReview {
  id: string;
  productId: string;
  /** 화면에 그대로 보여 주는 작성자 표시명(서버가 마스킹해서 내려줌) */
  authorName: string;
  /** 1~5 정수 평점 */
  rating: number;
  content: string;
  /** 구매한 옵션 문구. 옵션 없는 상품이면 null */
  optionLabel: string | null;
  createdAt: string;
  /** 공개된 관리자 답변. 내부 메모는 포함하지 않습니다. */
  adminReply?: string;
  /** 로그인한 회원 본인 리뷰 여부(표시용). 권한은 서버가 강제합니다. */
  isMine?: boolean;
}

export interface AdminProductReview extends Omit<ProductReview, 'optionLabel'> {
  productName?: string;
  optionLabel?: string | null;
  isVisible: boolean;
  adminReply: string;
  adminMemo: string;
}

/** 상품 전체 리뷰 요약 */
export interface ProductReviewSummary {
  productId: string;
  averageRating: number | null;
  totalCount: number;
  /** 별점별 작성 건수. 키는 1~5입니다. */
  ratingCounts: Record<1 | 2 | 3 | 4 | 5, number>;
  photoReviewCount: number;
}

/** 목록 필터의 값별 상품 수 */
export interface FacetCount {
  /** 필터 값(브랜드명, 인증명, 카테고리 ID) */
  value: string;
  /** 필터 표시 이름. mock 등 이전 데이터에는 값이 없을 수 있습니다. */
  label?: string;
  count: number;
}

/**
 * 목록·검색 결과의 필터 개수 묶음. 필드마다 세는 범위가 다르므로 화면은 필드 설명대로만 씁니다.
 * - 브랜드·인증·가격 선택은 어느 개수에도 반영하지 않습니다(선택 전 범위의 개수).
 */
export interface ProductFacets {
  /** 요청한 카테고리(하위 포함)와 검색어 범위의 상품 수 */
  totalCount: number;
  /**
   * 카테고리 선택과 무관하게 검색어 범위 전체에서 센 상품 수.
   * 검색 결과 없음 판정과 검색 카테고리 칩 "전체 N"에 씁니다. 검색어가 없으면 전체 상품 수입니다.
   */
  keywordTotalCount: number;
  /**
   * 상위 카테고리별 상품 수. 요청한 categoryId와 무관하게 검색어 범위 전체에서 세며,
   * 결과가 있는 상위 카테고리만 담습니다. 합계가 keywordTotalCount와 같다고 가정하지 않습니다.
   */
  categories: FacetCount[];
  /** 요청한 카테고리·검색어 범위의 브랜드별 상품 수 */
  brands: FacetCount[];
  /** 요청한 카테고리·검색어 범위의 인증별 상품 수(상품 하나가 여러 인증에 들어갈 수 있음) */
  certifications: FacetCount[];
}

/** 홈/검색 자동완성 상품 추천 */
export interface ProductSuggestion {
  productId: string;
  name: string;
  brand: string;
}

/** 홈 히어로 슬라이드 */
export interface HeroSlide {
  id: string;
  eyebrow: string;
  title: string[];
  /** 부제. 줄바꿈(\n)으로 줄을 나눕니다. 모바일에서는 첫 줄만 보여 줍니다. */
  description: string;
  /** 데스크톱 히어로 오른쪽 위 세로 문구(줄 단위). 없으면 빈 배열 */
  tagline: string[];
  imageUrl: string;
  destination: string;
  /** 주 버튼 문구(destination으로 이동) */
  ctaLabel: string;
  /** 데스크톱에서만 보여 주는 보조 링크. 없으면 그리지 않습니다. */
  secondaryCta?: HomeLink;
}

/** 홈 콘텐츠의 문구 + 이동 경로 묶음 */
export interface HomeLink {
  label: string;
  destination: string;
}

/** 홈 프로모션 배너 */
export interface PromoBanner {
  id: string;
  title: string[];
  description: string;
  imageUrl: string;
}

/** 홈 배송/서비스 안내 */
export interface ServiceBenefit {
  id: string;
  title: string;
  description: string;
  /** 표시 여부. 저장된 기존 데이터에서 누락된 경우 표시 상태로 취급합니다. */
  isVisible?: boolean;
}

/** 홈 화면 조회 결과 */
export interface HomeContent {
  heroSlides: HeroSlide[];
  promoBanners: PromoBanner[];
  serviceBenefits: ServiceBenefit[];
  featuredProducts: ProductListItem[];
  newProducts: ProductListItem[];
}

/** 관리자 홈 편성 저장 모델. 상품 상세는 ID로 연결해 Web 응답에서 최신 데이터를 구성합니다. */
export interface AdminHomeContentInput {
  heroSlides: AdminHeroSlide[];
  promoBanners: AdminPromoBanner[];
  serviceBenefits: AdminServiceBenefit[];
  featuredProductIds: string[];
}

/** Admin 편성 API에서 선택적으로 제공될 수 있는 필드를 그대로 보존합니다. */
export type AdminHeroSlide = Omit<HeroSlide, 'description' | 'tagline' | 'secondaryCta'> & {
  description?: string;
  tagline?: string[];
  secondaryCta?: HomeLink | null;
};
export type AdminPromoBanner = Omit<PromoBanner, 'description'> & { description?: string };
export interface AdminBanner {
  id: string;
  imageUrl: string;
  linkUrl: string | null;
  sortOrder: number;
  visible: boolean;
}
export type AdminBannerCreateInput = Pick<AdminBanner, 'imageUrl'> &
  Partial<Pick<AdminBanner, 'sortOrder' | 'visible'>> & { linkUrl?: string };
export type AdminBannerUpdateInput = Partial<
  Pick<AdminBanner, 'imageUrl' | 'sortOrder' | 'visible'>
> & { linkUrl?: string };
export type AdminServiceBenefit = Omit<ServiceBenefit, 'description'> & {
  description?: string;
};

/** 푸터에 표시하는 사업자·고객센터 정보 */
export interface CompanyInfo {
  /** 상호 */
  companyName: string;
  /** 대표자 */
  representative: string;
  businessRegistrationNumber: string;
  /** 통신판매업 신고번호 */
  mailOrderSalesNumber: string;
  address: string;
  email: string;
  /** 개인정보보호책임자 */
  privacyOfficer: string;
  /** 화면에 그대로 보여 주는 고객센터 번호(내선 안내 등 포함 가능) */
  customerCenterPhone: string;
  /** 전화 걸기(tel:) 링크용 번호. 숫자와 +만 씁니다. 없으면 표시 문자열에서 추출합니다. */
  customerCenterTel?: string | null;
  /** 견적 문의 이메일. 서버 미설정이면 누락되거나 null일 수 있습니다. */
  quoteEmail?: string | null;
  /** 고객센터 운영 시간 안내 문구 */
  customerCenterHours: string;
}

export type LegalDocumentId = 'terms' | 'privacy' | 'guide' | 'shipping';

/** 관리자에서 공개할 법률·운영 문서의 버전 모델입니다. 본문은 텍스트로만 렌더링합니다. */
export interface AdminLegalDocument {
  id: LegalDocumentId;
  title: string;
  version: string;
  effectiveAt: string;
  body: string;
  isPublished: boolean;
  /** 서버가 시행 중이거나 과거 공개 버전을 잠근 경우 true입니다. */
  locked?: boolean;
}

/** 공개 버전 목록의 한 줄(본문 제외). 시행 예정 버전도 포함됩니다. */
export interface LegalDocumentVersion {
  version: string;
  title: string;
  effectiveAt: string;
  /** 지금 시행 중인 버전이면 true입니다. 시행일이 뒤면 시행 예정입니다. */
  isCurrent: boolean;
}

/** 관리자 화면의 문서 버전(공개하지 않은 버전 포함). */
export interface AdminLegalDocumentVersion {
  id: string;
  documentId: LegalDocumentId;
  version: string;
  title: string;
  effectiveAt: string;
  body: string;
  isPublished: boolean;
  /** 시행 중이거나 지난 공개 버전이라 고칠 수 없으면 true입니다. */
  locked: boolean;
  updatedAt: string;
}

/** 관리자 감사 로그 한 건. 관리자의 변경·개인정보 조회·로그인을 남깁니다. */
export interface AdminAuditLog {
  id: string;
  actorMemberId: string | null;
  createdAt: string;
  ipAddress: string;
  action: string;
  targetType: string;
  targetId: string | null;
  summary: string;
  details: string;
  responseStatus: number;
}

/** 결제 승인 결과. 202(결제 결과 확인 중)면 주문 상세를 다시 조회해야 합니다. */
export type PaymentConfirmResult =
  { state: 'confirmed'; order: Order } | { state: 'pending'; orderNo: string };

export interface AdminShippingPolicy {
  shippingFee: number;
  freeShippingThreshold: number | null;
  remoteAreaFeeEnabled: boolean;
  jejuExtraFee: number;
  islandExtraFee: number;
  islandZipRanges: string;
  returnShippingFee: number;
  exchangeShippingFee: number;
  combineReturnShipping: boolean;
  updatedAt: string | null;
}

/** 장바구니 항목 */
export interface CartItem {
  id: string;
  productId: string;
  quantity: number;
  /** 동일 상품의 옵션별 줄을 구분합니다. */
  optionId: string | null;
  optionLabel: string | null;
  /** 화면 표시를 위해 API에서 다시 조회한 최신 상품 정보 */
  product: Product;
}

/** 배송지 */
export interface Address {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  postalCode: string;
  address1: string;
  address2: string;
  isDefault: boolean;
}

/** Internal mock address owner. `memberId` is removed from buyer responses. */
export interface AdminAddress extends Address {
  memberId: string;
}

/** 주문서에서 선택할 수 있는 mock 결제 수단. 실제 결제 연동은 포함하지 않습니다. */
export type PaymentMethod =
  'creditCard' | 'bankTransfer' | 'virtualAccount' | 'simpleA' | 'simpleB' | 'mobile';

/** 배송·결제 화면에 필요한 정책 선택지. 실제 API 연결 전까지 mock 응답만 제공합니다. */
export interface CheckoutOptions {
  freeShippingThreshold: number | null;
  shippingFee: number;
  freeShippingScope?: 'all' | 'cart';
  baseFeeMode?: 'customer' | 'included';
  deliveryRequests: { id: string; label: string }[];
  shippingMethods: { id: string; label: string; description: string }[];
  paymentMethods: { id: PaymentMethod; label: string }[];
}

/** 쇼핑몰 공통 공개 배송비 정책 */
export interface ShippingPolicy {
  shippingFee: number;
  freeShippingThreshold: number | null;
  updatedAt: string | null;
}

export type ServerCartItemStatus = 'ORDERABLE' | 'PRICE_HIDDEN' | 'NOT_ON_SALE' | 'OUT_OF_STOCK';
export interface ServerCartItem {
  skuId: number;
  productId: number;
  productName: string;
  optionName: string;
  imageUrl: string | null;
  priceVisible: boolean;
  price: number | null;
  quantity: number;
  amount: number | null;
  selected: boolean;
  status: ServerCartItemStatus;
}
export interface ServerCart {
  items: ServerCartItem[];
  orderableCount: number;
  itemAmount: number;
  shippingFee: number;
  paymentAmount: number;
  totalAmount: number;
}
export interface CartItemInput {
  skuId: number;
  quantity: number;
}
export interface CartItemUpdateInput {
  quantity?: number;
  selected?: boolean;
}
/** 주문서·주문 생성 품목. 상품 쿠폰(couponType PRODUCT)은 품목별 memberCouponId로만 보냅니다. */
export type OrderItemInput = CartItemInput & { memberCouponId?: number | null };
export interface OrderPreviewInput {
  items: OrderItemInput[];
  zipCode?: string | null;
  /** 주문 쿠폰(couponType ORDER) 전용. 상품 쿠폰을 보내면 서버가 400 COUPON_TYPE_MISMATCH를 돌려줍니다. */
  memberCouponId?: number | null;
  pointsToUse?: number | null;
}

export type CouponKind = 'PRODUCT' | 'ORDER';
export type CouponTargetType = 'ALL' | 'PRODUCTS' | 'CATEGORIES';
export type CouponMemberTarget = 'ALL' | 'BUSINESS' | 'PERSONAL';

/** 주문서 미리보기가 돌려주는 쿠폰 후보. 할인액·적용 가능 여부는 서버가 계산한 값만 씁니다. */
export interface OrderPreviewCoupon {
  memberCouponId: number;
  couponId: number;
  name: string;
  couponType: CouponKind;
  discountType: 'RATE' | 'AMOUNT';
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number | null;
  expectedDiscountAmount: number;
  expiresAt: string;
  applicable: boolean;
  /** 적용 불가 사유. 서버 값이 늘어날 수 있어 알 수 없는 문자열도 그대로 보관합니다. */
  unavailableReason: string | null;
  applicableSkuIds: number[];
}

export interface OrderPreview {
  itemAmount: number;
  /** 쿠폰·사업자·첫 구매 할인의 합계. 항목별 값과 다르더라도 서버 값을 그대로 보관합니다. */
  discountAmount: number;
  couponDiscountAmount: number;
  businessDiscountAmount: number;
  firstPurchaseDiscountAmount: number;
  availableCoupons: OrderPreviewCoupon[];
  /** false이면 쿠폰과 적립금을 함께 쓸 수 없습니다. */
  couponWithPointsAllowed: boolean;
  /** false이면 상품 쿠폰과 주문 쿠폰을 함께 쓸 수 없습니다. */
  productAndOrderCouponAllowed: boolean;
  shippingFee: number;
  remoteAreaFee: number;
  pointsUsed: number;
  totalAmount: number;
  pointBalance: number;
  maxUsablePoints: number;
}
export interface ServerOrderCreateInput {
  items: OrderItemInput[];
  memberCouponId?: number | null;
  pointsToUse?: number | null;
  delivery: {
    recipient: string;
    recipientPhone: string;
    zipCode: string;
    address: string;
    addressDetail?: string | null;
    deliveryRequest?: string | null;
  };
}
export interface RemoteAreaPolicy {
  zipCode: string;
  area: 'NONE' | 'JEJU' | 'ISLAND';
  extraFee: number;
}
export interface MemberCheckoutCoupon {
  id: number;
  name: string;
  discountType: 'AMOUNT' | 'RATE';
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  expiresAt: string;
  status: 'AVAILABLE' | 'PAUSED' | 'USED' | 'EXPIRED';
  couponType: CouponKind;
  targetType: CouponTargetType;
  memberTarget: CouponMemberTarget;
  productIds: string[];
  categoryIds: string[];
}

/** 관리자 배송·할인 정책. 목 주문의 배송비 계산과 checkout 표시에서 사용합니다. */
export interface AdminShopSettings {
  baseShippingFee: number;
  baseFeeMode: 'customer' | 'included';
  freeShippingEnabled: boolean;
  freeShippingThreshold: number;
  freeShippingScope: 'all' | 'cart';
  remoteFeeEnabled: boolean;
  jejuFee: number;
  islandFee: number;
  returnFee: number;
  exchangeFee: number;
  combineReturnShipping: boolean;
  businessDiscountEnabled: boolean;
  businessDiscountRate: number;
  businessDiscountScope: 'direct' | 'category';
  businessCouponStacking: boolean;
  firstPurchaseEnabled: boolean;
  firstPurchaseBenefitType: 'rate' | 'amount';
  firstPurchaseBenefitValue: number;
  firstPurchaseMaxDiscount: number;
  firstPurchaseMinimumOrder: number;
  firstPurchasePaymentScope: 'all' | 'newOnly';
  /** 목 주문 전용 쿠폰 정책. 없으면 허용(true)입니다. */
  couponWithPointsAllowed?: boolean;
  /** 목 주문 전용 쿠폰 정책. 없으면 허용(true)입니다. */
  productAndOrderCouponAllowed?: boolean;
}

/** 목 주문 생성 요청. real API에서는 서버가 상품·쿠폰·배송비·합계를 다시 계산해야 합니다. */
export interface CreateOrderInput {
  /** Same key and payload reuse the prior mock receipt without applying inventory or benefits twice. */
  idempotencyKey?: string;
  lines: {
    productId: string;
    quantity: number;
    optionId: string | null;
    /** 옵션(SKU) ID. 장바구니 줄에는 아직 없습니다. real 어댑터는 값이 없거나 안전한 양의 정수가 아니면 주문 전에 실패합니다. mock은 무시합니다. */
    skuId?: string | null;
  }[];
  shippingAddress: Address;
  deliveryRequest: string;
  paymentMethod: PaymentMethod;
  couponId: string | null;
  pointsToUse: number;
}

/**
 * 주문 생성 응답. 목 응답은 모든 금액 내역을 채웁니다.
 * real API는 201 응답 뒤 상세 조회가 실패하거나 금액이 맞지 않으면 금액 내역 필드를 비우고 paymentTotal만 채웁니다.
 */
export interface OrderReceipt {
  orderNumber: string;
  productTotal?: number;
  discountTotal?: number;
  /** 항목별 할인액. 주문 상세 응답에서 받은 값만 채웁니다. */
  couponDiscountAmount?: number;
  businessDiscountAmount?: number;
  firstPurchaseDiscountAmount?: number;
  shippingFee?: number;
  pointsUsed: number;
  paymentTotal: number;
  /** 이 시각까지 결제하지 않으면 주문이 만료됩니다(ISO 8601). real API에서만 옵니다. */
  expiresAt?: string;
}

/** 주문 상태 */
export type OrderStatus =
  'paymentPending' | 'paid' | 'preparing' | 'shipping' | 'delivered' | 'canceled';

/** 주문 상품 한 줄 */
export interface OrderLine {
  orderItemId?: string;
  remainingQuantity?: number;
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  /** Mock checkout snapshot used by Admin and claim quantity validation. */
  optionId?: string | null;
  skuId?: string | null;
  optionLabel?: string | null;
}

/** 주문 */
export interface Order {
  id: string;
  orderNumber: string;
  orderedAt: string;
  status: OrderStatus;
  /** Internal mock ownership key. Buyer order projections omit this field. */
  memberId?: string;
  lines: OrderLine[];
  productTotal: number;
  shippingFee: number;
  discountTotal: number;
  pointUsed: number;
  paymentTotal: number;
  refundAccountRequired?: boolean;
  claimCancelEligible?: boolean;
  claimReturnEligible?: boolean;
  shippingAddress: Address;
  trackingCarrier?: string | null;
  trackingNumber?: string | null;
  /** 구매자 주문 상세 응답에서만 채워지는 항목별 할인액. 서버 값 그대로입니다. */
  couponDiscountAmount?: number;
  businessDiscountAmount?: number;
  firstPurchaseDiscountAmount?: number;
}

export type BuyerOrderStatus =
  | 'PENDING'
  | 'PAYMENT_PROCESSING'
  | 'WAITING_DEPOSIT'
  | 'PAID'
  | 'PREPARING'
  | 'CANCEL_REQUESTED'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'CANCELED'
  | 'EXPIRED';

export interface BuyerOrderSummary {
  orderNo: string;
  status: BuyerOrderStatus;
  orderName: string;
  totalAmount: number;
  createdAt: string;
  cancellable: boolean;
}

export interface BuyerOrderDetail extends BuyerOrderSummary {
  refundAccountRequired: boolean;
  itemAmount: number;
  discountAmount: number;
  couponDiscountAmount: number;
  businessDiscountAmount: number;
  firstPurchaseDiscountAmount: number;
  pointsUsed: number;
  shippingFee: number;
  shippingAddress: {
    recipient: string;
    recipientPhone: string;
    zipCode: string;
    address: string;
    addressDetail: string | null;
    deliveryRequest: string | null;
  } | null;
  courier: string | null;
  trackingNumber: string | null;
  items: {
    id: string;
    skuId: string;
    productName: string;
    optionName: string;
    orderPrice: number;
    quantity: number;
    returnedQuantity: number;
  }[];
}

/** 관리자 주문 처리 데이터. 구매자 주문 응답에서는 이 필드를 제외합니다. */
export interface AdminOrder extends Order {
  memberId: string;
  trackingCarrier: string | null;
  trackingNumber: string | null;
  adminMemo: string;
  statusHistory: { status: OrderStatus; occurredAt: string; note: string }[];
  /** Internal mock ownership key of a coupon consumed by this order. */
  usedCouponId?: string | null;
  /** Internal mock ownership keys of every coupon (product and order) consumed by this order. */
  usedCouponIds?: string[];
}

/**
 * 발주 관리 대상 주문 상태. 결제 완료 이후 상태만 포함합니다.
 * 서버 응답 orderStatus(paid, preparing, shipping, delivered)와 같습니다.
 */
export type PurchaseOrderStatus = Extract<
  OrderStatus,
  'paid' | 'preparing' | 'shipping' | 'delivered'
>;

/**
 * 발주 진행 단계. 서버가 계산해 내려주며(purchaseStage), 화면은 그대로 표시합니다.
 * waiting: 발주 전송 전 · sent: 발주 전송 완료 · shipping: 배송중 · delivered: 배송 완료
 */
export type PurchaseStage = 'waiting' | 'sent' | 'shipping' | 'delivered';

/**
 * 발주처별 수집 창 상태(서버 windowState).
 * waiting: 창 안에서 수집 중 · closed: 마감 후 수동 처리 대상 · auto_target: 마감 후 자동 발주 대상(발주를 직접 보내지는 않음) · empty: 수집 대상 없음
 */
export type PurchaseWindowState = 'waiting' | 'closed' | 'auto_target' | 'empty';

/** 주문 라인 식별자. 같은 주문 안에서는 주문 품목 순서(lineIndex, 0부터)로 구분합니다. */
export interface PurchaseLineKey {
  orderId: string;
  lineIndex: number;
}

/** 발주 관리 화면의 주문 라인 한 줄 */
export interface PurchaseLine {
  key: PurchaseLineKey;
  orderNumber: string;
  orderedAt: string;
  productName: string;
  /** 주문 시점 옵션명(발주에 필요한 사이즈·색상 등). 옵션이 없으면 빈 문자열입니다. */
  optionName: string;
  quantity: number;
  orderStatus: PurchaseOrderStatus;
  /** 발주 전송 시각(ISO, +09:00). 전송 전이면 null. */
  sentAt: string | null;
  purchaseStage: PurchaseStage;
}

/**
 * 발주처별 수집 묶음. 서버 응답 PurchaseOrderGroupResponse와 같습니다.
 * supplierId가 null이면 상품에 발주처가 없는 '발주처 미지정' 묶음입니다(마감 기한·자동 발주 대상 없음).
 */
export interface PurchaseSupplierGroup {
  supplierId: string | null;
  supplierName: string;
  orderDeadlineDays: number | null;
  autoOrderEnabled: boolean;
  /** 수집 대상(waiting) 라인 중 가장 이른 주문 시각(ISO). 수집 대상이 없으면 null. */
  windowStartedAt: string | null;
  /** windowStartedAt + orderDeadlineDays × 24시간(ISO). 마감이 없으면 null. */
  windowClosesAt: string | null;
  windowState: PurchaseWindowState;
  lines: PurchaseLine[];
}

/** Swagger 관리자 주문 목록 DTO. 구매자 주문 타입과 별개로 유지합니다. */
export type AdminOrderApiStatus =
  | 'PENDING'
  | 'PAYMENT_PROCESSING'
  | 'WAITING_DEPOSIT'
  | 'PAID'
  | 'PREPARING'
  | 'CANCEL_REQUESTED'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'CANCELED'
  | 'EXPIRED';
export interface AdminOrderSummaryDto {
  id: string;
  orderNo: string;
  memberId: string;
  status: AdminOrderApiStatus;
  orderName: string;
  totalAmount: number;
  createdAt: string;
  paidAt?: string | null;
}
export interface AdminOrderDetailDto extends Omit<
  AdminOrderSummaryDto,
  'id' | 'orderNo' | 'memberId' | 'status' | 'orderName' | 'totalAmount' | 'createdAt'
> {
  /** Swagger optional fields: null means the server did not provide a usable decision. */
  cancellable?: boolean | null;
  refundAccountRequired?: boolean | null;
  id?: string;
  orderNo?: string;
  memberId?: string;
  status?: AdminOrderApiStatus;
  orderName?: string;
  totalAmount?: number;
  createdAt?: string;
  itemAmount?: number;
  discountAmount?: number;
  shippingFee?: number;
  shippingAddress?: {
    recipient?: string;
    recipientPhone?: string;
    zipCode?: string;
    address?: string;
    addressDetail?: string;
    deliveryRequest?: string;
  } | null;
  courier?: string | null;
  trackingNumber?: string | null;
  items?: {
    id?: string;
    skuId?: string | null;
    productName?: string;
    optionName?: string;
    orderPrice?: number;
    quantity?: number;
    status?: 'ORDERED' | 'CANCELED' | 'RETURNED';
  }[];
  payment?: {
    method?: string;
    status?: 'READY' | 'WAITING_DEPOSIT' | 'DONE' | 'CANCELED' | 'FAILED';
    approvedAmount?: number;
    balanceAmount?: number;
    approvedAt?: string | null;
    virtualAccount?: {
      bankCode?: string;
      accountNumber?: string;
      customerName?: string;
      dueDate?: string;
      expired?: boolean;
    } | null;
  } | null;
  cancelReason?: string | null;
  cancelledByMemberId?: string | null;
  cancelledAt?: string | null;
  adminMemo?: string | null;
  statusHistory?: { status?: string; occurredAt?: string; note?: string }[];
}
export type AdminMemberRole = 'USER' | 'ADMIN' | 'SUPER_ADMIN';
export type AdminMemberStatus = 'ACTIVE' | 'SUSPENDED' | 'WITHDRAWN';
/**
 * 관리자 회원 목록 항목. 서버 Swagger에 required 목록이 없어 id 외 필드는 누락·형식 오류 시 null로 둡니다.
 * 화면은 null을 '—'로 표시합니다(추천안 적용, 사용자 확인 대기: 2026-11-30 보류 기록은 2026-12-07 지시로 갱신).
 */
export interface AdminMemberSummaryDto {
  id: string;
  email: string | null;
  name: string | null;
  role: AdminMemberRole | null;
  status: AdminMemberStatus | null;
  createdAt: string | null;
}
export interface AdminMemberDetailDto extends Omit<
  AdminMemberSummaryDto,
  'id' | 'email' | 'name' | 'role' | 'status' | 'createdAt'
> {
  id?: string;
  email?: string;
  name?: string;
  role?: AdminMemberSummaryDto['role'];
  status?: AdminMemberSummaryDto['status'];
  createdAt?: string;
  phone?: string | null;
  withdrawnAt?: string | null;
  withdrawalReason?: string | null;
  withdrawalReasonDetail?: string | null;
  pointBalance?: number;
  suspensionReason?: string | null;
  recentOrders?: {
    id?: string;
    orderNo?: string;
    status?: AdminOrderApiStatus;
    orderName?: string;
    totalAmount?: number;
    createdAt?: string;
  }[];
}
export interface AdminApiPage<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

/** 취소·반품·교환 유형 */
export type ClaimType = 'cancel' | 'return' | 'exchange';

/** 관리자 취소·반품·교환 처리 상태 */
export type ClaimStatus = 'requested' | 'processing' | 'completed' | 'rejected';

/** 구매자 신청 내역에 표시되는 상태 */
export type BuyerClaimStatus = ClaimStatus | 'withdrawn';

export type ClaimReturnMethod = 'pickup' | 'direct';

export interface ClaimAttachmentMetadata {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

/** 신청 생성 요청 첨부 파일. 업로드한 파일이면 fileKey를 함께 보냅니다. */
export interface ClaimAttachmentInput extends ClaimAttachmentMetadata {
  fileKey?: string;
}

export type ClaimReturnAddress = Pick<
  Address,
  'recipientName' | 'phone' | 'postalCode' | 'address1' | 'address2'
>;

/** 취소·반품·교환 신청 */
export interface Claim {
  id: string;
  orderId: string;
  type: ClaimType;
  status: BuyerClaimStatus;
  reason: string;
  description?: string;
  items?: {
    productId: string;
    quantity: number;
    skuId?: string | null;
    optionLabel?: string | null;
    productName?: string;
    optionName?: string;
    unitPrice?: number;
  }[];
  returnMethod?: ClaimReturnMethod;
  returnAddress?: ClaimReturnAddress;
  attachments?: ClaimAttachmentMetadata[];
  requestedAt: string;
}

/** 구매자 취소·반품·교환 신청. 주문 소유자는 mock API 세션에서 결정합니다. */
export interface ClaimSubmitInput {
  orderId: string;
  type: ClaimType;
  reason: string;
  description: string;
  items: {
    productId: string;
    quantity: number;
    skuId?: string | null;
    orderItemId?: string;
  }[];
  returnMethod?: ClaimReturnMethod;
  returnAddress?: ClaimReturnAddress;
  attachments?: ClaimAttachmentInput[];
}

export interface AdminClaim extends Omit<Claim, 'status'> {
  status: BuyerClaimStatus;
  adminMemo: string;
  returnCourier?: string | null;
  returnTrackingNumber?: string | null;
  exchangeCourier?: string | null;
  exchangeTrackingNumber?: string | null;
  statusHistory: {
    status: BuyerClaimStatus;
    occurredAt: string;
    note: string;
  }[];
}

/** Swagger AdminClaimResponse wire enum. */
export type AdminClaimResponseStatus =
  'REQUESTED' | 'PROCESSING' | 'COMPLETED' | 'REJECTED' | 'WITHDRAWN';
export type AdminClaimResponseType = 'CANCEL' | 'RETURN' | 'EXCHANGE';
export type AdminClaimResponseReturnMethod = 'PICKUP' | 'DIRECT';

export interface AdminClaimResponseReturnAddress {
  recipient?: string;
  recipientPhone?: string;
  zipCode?: string;
  address?: string;
  addressDetail?: string | null;
}

export interface AdminClaimResponseAttachment {
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
}

export interface AdminClaimResponseStatusHistory {
  status?: string;
  occurredAt?: string;
  note?: string;
}

/** Swagger AdminClaimResponse wire DTO. */
export interface AdminClaimResponse {
  id?: number;
  orderId?: number;
  orderNo?: string;
  memberId?: number;
  type?: AdminClaimResponseType;
  status?: AdminClaimResponseStatus;
  reason?: string;
  description?: string;
  items?: {
    orderItemId?: number;
    productId?: number;
    skuId?: number;
    productName?: string;
    optionName?: string;
    orderPrice?: number;
    quantity?: number;
    exchangeSkuId?: number | null;
    exchangeOptionName?: string | null;
  }[];
  returnMethod?: AdminClaimResponseReturnMethod | null;
  returnAddress?: AdminClaimResponseReturnAddress | null;
  returnCourier?: string | null;
  returnTrackingNumber?: string | null;
  exchangeCourier?: string | null;
  exchangeTrackingNumber?: string | null;
  attachments?: AdminClaimResponseAttachment[];
  adminMemo?: string;
  shippingFee?: number;
  refundAmount?: number;
  refundPoints?: number;
  couponDiscountShare?: number;
  shippingFeeRefund?: number;
  restock?: boolean | null;
  refundStatus?: 'REQUESTED' | 'DONE' | null;
  requestedAt?: string;
  completedAt?: string | null;
  statusHistory?: AdminClaimResponseStatusHistory[] | null;
}

export interface AdminClaimRefundPreview {
  refundAmount: number;
  refundPoints: number;
  pointsShare: number;
  couponDiscountShare: number;
  returnShippingFee: number;
  shippingFeeRefund: number;
  couponRestored: boolean;
  refundAccountRequired: boolean;
  refundAccountSaved: boolean;
}

/** Swagger AdminClaimUpdateRequest wire DTO; not the internal Admin UI mutation model. */
export type AdminClaimUpdateRequestStatus = 'PROCESSING' | 'REJECTED';

export interface AdminClaimUpdateRequest {
  status?: AdminClaimUpdateRequestStatus;
  adminMemo?: string;
  returnCourier?: string;
  returnTrackingNumber?: string;
  exchangeCourier?: string;
  exchangeTrackingNumber?: string;
}

/** 쿠폰 */
export interface Coupon {
  id: string;
  name: string;
  discountType: 'amount' | 'rate';
  /** amount이면 원, rate이면 % */
  discountValue: number;
  /** 운영 카탈로그 할인 한도. 없으면 주문 금액까지만 할인합니다. */
  maxDiscountAmount?: number;
  minOrderAmount: number;
  expiresAt: string;
  isUsed: boolean;
  status?: 'available' | 'paused' | 'used' | 'expired';
  /** 회원에게 이미 발급된 쿠폰의 운영 카탈로그 ID */
  adminCouponId?: string;
  couponType: CouponKind;
  targetType: CouponTargetType;
  memberTarget: CouponMemberTarget;
  /** targetType이 PRODUCTS일 때 대상 상품 ID */
  productIds: string[];
  /** targetType이 CATEGORIES일 때 대상 카테고리 ID */
  categoryIds: string[];
  /** 발급 시각. 서버 쿠폰 목록에서만 제공합니다. */
  issuedAt?: string;
  /** 사용 시각. 사용하지 않았으면 null입니다. */
  usedAt?: string | null;
}

/** 쿠폰 제안 발급 방법. admin은 운영자 지급 쿠폰입니다. */
export type CouponOfferIssueMethod = 'automatic' | 'download' | 'code' | 'admin';

/** 구매자가 획득할 수 있는 운영 쿠폰 제안. 실제 코드와 회원 식별자는 포함하지 않습니다. */
export interface CouponOffer {
  id: string;
  name: string;
  discountType: 'amount' | 'rate';
  discountValue: number;
  maxDiscountAmount?: number;
  minOrderAmount: number;
  expiresAt: string;
  issueMethod: CouponOfferIssueMethod;
  isAcquired: boolean;
  couponType: CouponKind;
  targetType: CouponTargetType;
  memberTarget: CouponMemberTarget;
  productIds: string[];
  categoryIds: string[];
}

export type AdminCouponStatus = 'active' | 'scheduled' | 'paused' | 'ended';
export interface AdminCoupon {
  id: string;
  name: string;
  code: string;
  benefitType: 'rate' | 'amount';
  benefitValue: number;
  maxDiscountAmount: number | null;
  minimumOrderAmount: number;
  issueMethod: 'automatic' | 'download' | 'code';
  issueLimit: number | null;
  validityMode: 'period' | 'issueDays';
  validityDays: number | null;
  startsAt: string;
  endsAt: string;
  issuedCount: number;
  usedCount: number;
  status: AdminCouponStatus;
  notice: string | null;
  /** 목 쿠폰 대상 설정. 없으면 전체 주문·전체 상품·전체 회원 대상의 주문 쿠폰으로 봅니다. */
  couponType?: CouponKind;
  targetType?: CouponTargetType;
  memberTarget?: CouponMemberTarget;
  productIds?: string[];
  categoryIds?: string[];
}

/** 적립금 내역 한 줄 */
export interface Point {
  id: string;
  description: string;
  /** 적립은 양수, 사용·소멸은 음수 */
  amount: number;
  occurredAt: string;
  expiresAt: string | null;
}

/** 운영에서 조정한 적립금 원장 행. 회원 식별자는 관리자 전용 응답에만 포함됩니다. */
export interface AdminPoint extends Omit<Point, 'description'> {
  memberId: string;
  reason: string;
  orderId?: string | null;
  description: string | null;
}

/** 일반 회원 */
export interface Member {
  id: string;
  email: string;
  name: string;
  phone: string;
  joinedAt: string;
  pointBalance: number;
}

export type BusinessProfileStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

/** 사업자 회원 신청 정보. 사업자등록번호 등은 로그·분석에 남기지 않습니다. */
export interface BusinessProfile {
  status: BusinessProfileStatus;
  businessRegistrationNumber: string;
  companyName: string;
  representative: string;
  requestedAt: string;
  reviewedAt: string | null;
  rejectReason: string | null;
}

/** 실제 구매자 인증 응답. 서버가 제공하지 않는 가입일·포인트는 합성하지 않습니다. */
export interface BuyerSessionMember {
  id: string;
  email: string;
  name: string;
  // 서버 계약 확인 전 유지, UI 미사용(휴대폰 UI·로직은 제거됨).
  phone?: string | null;
  joinedAt?: string;
  pointBalance?: number;
  marketingAgreed?: boolean;
  /** 사업자 신청 정보. 없거나 형식이 올바르지 않으면 null이며 로그인에는 영향이 없습니다. */
  business?: BusinessProfile | null;
}

/** 관리자 권한 */
export type AdminRole = 'owner' | 'manager' | 'ADMIN' | 'SUPER_ADMIN';

/** 관리자 계정(일반 회원과 분리) */
export interface AdminUser {
  id: string;
  loginId: string;
  email?: string;
  name: string;
  role: AdminRole;
  status?: string;
}

/** 공지사항 */
export interface Notice {
  id: string;
  title: string;
  body: string;
  isPinned: boolean;
  publishedAt: string;
  /** 조회수를 제공하는 API만 전달합니다. 값이 없으면 화면은 미제공으로 표시합니다. */
  viewCount?: number;
  /** Figma 상세 샘플의 본문 이미지 영역. 이미지가 아직 없으면 자리표시자를 표시합니다. */
  bodyImage?: { src: string | null; alt: string };
  /** Figma 상세 샘플의 첨부 행. URL이 없으면 파일 정보만 표시합니다. */
  attachments?: {
    id: string;
    fileName: string;
    sizeBytes: number;
    downloadUrl?: string;
  }[];
}

export type AdminNoticeStatus = 'PUBLISHED' | 'SCHEDULED' | 'HIDDEN';

export interface AdminNotice extends Omit<Notice, 'publishedAt'> {
  /** 서버 시간대가 포함된 예약 게시 시각. 예약하지 않았으면 null입니다. */
  publishedAt?: string;
  status?: AdminNoticeStatus;
  createdAt?: string;
  updatedAt?: string;
  isVisible: boolean;
  sortOrder: number;
}

/** 구매자 홈 중앙 팝업 */
export interface ShopPopup {
  id: string;
  title: string;
  imageUrl: string | null;
  body: string;
}

/** 관리자에서 편집하는 팝업 */
export interface AdminPopup extends ShopPopup {
  isVisible: boolean;
  sortOrder: number;
}

/** 구매자에게 노출하는 이벤트·기획전 */
export type ShopEventStatus = 'ongoing' | 'upcoming' | 'ended';

export interface ShopEvent {
  id: string;
  title: string;
  subtitle: string;
  status: ShopEventStatus;
  startAt: string;
  endAt: string;
  eyebrow: string;
  heroTitle: string[];
  heroDescription: string;
  body: string;
  sections: { heading: string; body: string }[];
  searchKeyword: string;
}

/** 자주 묻는 질문 */
export interface Faq {
  id: string;
  category: string;
  question: string;
  answer: string;
}

export interface AdminFaq extends Faq {
  isVisible: boolean;
  sortOrder: number;
}

/** 1:1 문의 상태 */
export type InquiryStatus = 'waiting' | 'answered';

/** 1:1 문의 */
export interface Inquiry {
  id: string;
  memberId: string;
  title: string;
  body: string;
  status: InquiryStatus;
  createdAt: string;
  answer: string | null;
  attachments?: {
    id: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    dataUrl?: string;
  }[];
}

export interface AdminInquiry extends Omit<Inquiry, 'memberId'> {
  memberId: string | null;
  inquiryType?: string;
  adminMemo: string;
  statusHistory: { status: string; occurredAt: string; note: string }[];
}

/** 관리자 1:1 문의 목록에서 상세 API 없이 표시하는 서버 요약입니다. */
export interface AdminInquirySummary {
  id: string;
  memberId: string | null;
  inquiryType?: string;
  title: string;
  status: InquiryStatus;
  createdAt: string;
}

export type ProductQuestionStatus = 'waiting' | 'answered';

/** 상품 상세에 표시하는 구매자 상품 문의입니다. 작성자 표시는 마스킹된 이름만 포함합니다. */
export interface ProductQuestion {
  id: string;
  productId: string;
  authorName: string;
  title: string;
  body: string;
  isPrivate: boolean;
  status: ProductQuestionStatus;
  createdAt: string;
  answer: string | null;
  /** 로그인한 회원 본인 문의 여부(표시용). 권한은 서버가 강제합니다. */
  isMine?: boolean;
}

/** 관리자 답변·메모·처리 이력을 포함하는 상품 문의 모델입니다. */
export interface AdminProductQuestion extends ProductQuestion {
  productName?: string;
  adminMemo: string;
  statusHistory?: { status: string; occurredAt: string; note: string }[];
}

/** 목록 조회 응답(페이지네이션) */
export interface PagedResult<TItem> {
  items: TItem[];
  page: number;
  pageSize: number;
  totalCount: number;
}

/** 리뷰 신고 사유(서버 enum 그대로) */
export type ReviewReportReason = 'SPAM' | 'ABUSE' | 'OBSCENE' | 'PRIVACY' | 'IRRELEVANT' | 'OTHER';

/** 리뷰 신고 처리 상태(서버 enum 그대로) */
export type ReviewReportStatus = 'RECEIVED' | 'RESOLVED' | 'REJECTED';

/** 회원이 리뷰를 신고한 직후 응답 */
export interface ReviewReportResponse {
  id: string;
  reviewId: string;
  reason: ReviewReportReason;
  detail: string | null;
  status: ReviewReportStatus;
  createdAt: string;
}

/** 관리자 리뷰 신고 목록·처리 응답 */
export interface AdminReviewReportResponse {
  id: string;
  reviewId: string;
  productId: string;
  productName: string | null;
  reviewAuthorId: string;
  reviewContent: string;
  /** 리뷰 공개 여부. 리뷰가 없어진 경우 null일 수 있습니다. */
  reviewVisible: boolean | null;
  reviewDeleted: boolean;
  reporterId: string;
  reporterName: string | null;
  reason: ReviewReportReason;
  detail: string | null;
  status: ReviewReportStatus;
  adminMemo: string | null;
  createdAt: string;
  handledAt: string | null;
  handledBy: string | null;
}

/** 멱등 키로 처리된 적립금 조정 결과 */
export interface AdminPointIdempotencyResponse {
  idempotencyKey: string;
  result: AdminPoint;
  processedAt: string;
  expiresAt: string;
}

/** 파일 직접 업로드용 presigned URL 응답 */
export interface PresignedUrlResponse {
  presignedUrl: string;
  fileKey: string;
  /** 업로드 요청에 함께 실어야 하는 헤더 */
  headers: Record<string, string>;
  expiresAt: string;
}

/** 회원 이미지 업로드 응답 */
export interface CustomerUploadResponse {
  fileKey: string;
  url: string;
}
