import type {
  AdminProductDetailResponse,
  AdminProductStatus,
  AdminProductSummaryResponse,
  PagedResult,
} from '@eum/api/types';

/** 상품 목록 한 페이지 요청 크기. 서버 최대값은 OpenAPI에 명시되어 있지 않아 100으로 요청합니다. */
export const DASHBOARD_PRODUCT_PAGE_SIZE = 100;
/** 대시보드 상품 집계의 최대 페이지 수. 넘으면 부분 결과로 표시합니다. */
export const DASHBOARD_PRODUCT_MAX_PAGES = 20;
/** 상품 재고 패널의 목록 행 수. */
export const DASHBOARD_PRODUCT_LIST_LIMIT = 5;
/** 재고 부족 기준: 상품의 활성 SKU 재고 합계가 이 값 이하이면 재고 부족입니다. */
export const DASHBOARD_LOW_STOCK_THRESHOLD = 5;
/** 재고 부족 집계에 쓰는 최근 등록순 상품 수(상품 상세 호출 수의 상한). */
export const DASHBOARD_STOCK_PRODUCT_LIMIT = 100;
/** 재고 부족 집계 상세 조회의 동시 요청 수. */
export const DASHBOARD_STOCK_DETAIL_CONCURRENCY = 5;

/** 판매 대상 상태. 숨김(HIDDEN)·삭제(DELETED)는 재고 부족 집계에서 제외합니다. */
const STOCK_ELIGIBLE_STATUSES = new Set<AdminProductStatus>(['ON_SALE', 'SOLD_OUT']);

export interface DashboardLowStockSummary {
  thresholdQuantity: number;
  /** 상세 조회를 시도한 상품 수. */
  candidateCount: number;
  /** 상세 조회에 성공해 재고를 확인한 상품 수. */
  checkedCount: number;
  /** 상세 조회에 실패해 재고를 확인하지 못한 상품 수. */
  failedCount: number;
  lowStockCount: number;
  /** 최근 등록순 상한 밖에도 상품이 있어 일부만 집계했으면 true. */
  isPartial: boolean;
}

export interface DashboardProductSummary {
  /** 집계한 상품 수(부분 결과면 조회된 만큼). */
  collectedCount: number;
  onSaleCount: number;
  soldOutCount: number;
  /** 숨김(HIDDEN)·삭제(DELETED) 상태 상품 수. */
  hiddenOrDeletedCount: number;
  /** 금액을 고객에게 숨긴 상품 수(priceVisible=false). */
  priceHiddenCount: number;
  topProducts: AdminProductSummaryResponse[];
  isPartial: boolean;
  lowStock: DashboardLowStockSummary;
}

/**
 * 관리자 상품 목록 페이지를 순회해 집계 대상 상품을 모읍니다.
 * 전체 개수(totalCount)에 도달하면 끝, 상한에 걸리면 부분 결과입니다.
 */
export async function collectDashboardProducts(
  fetchPage: (page: number) => Promise<PagedResult<AdminProductSummaryResponse>>,
  maxPages: number = DASHBOARD_PRODUCT_MAX_PAGES,
): Promise<{ products: AdminProductSummaryResponse[]; isPartial: boolean }> {
  const products: AdminProductSummaryResponse[] = [];
  for (let page = 0; page < maxPages; page += 1) {
    const pageResult = await fetchPage(page);
    products.push(...pageResult.items);
    const isComplete = pageResult.items.length === 0 || products.length >= pageResult.totalCount;
    if (isComplete) return { products, isPartial: false };
  }
  return { products, isPartial: true };
}

/** 재고 부족 상세 조회 대상: 최근 등록순 상한 안에서 판매 대상 상태인 상품만 고릅니다. */
export function selectStockCandidates(
  products: readonly AdminProductSummaryResponse[],
): AdminProductSummaryResponse[] {
  return products
    .slice(0, DASHBOARD_STOCK_PRODUCT_LIMIT)
    .filter((product) => STOCK_ELIGIBLE_STATUSES.has(product.status));
}

/** 활성 SKU 재고 합계입니다. 활성 SKU가 없으면 null이라 재고 부족으로 세지 않습니다. */
export function getActiveSkuStockTotal(detail: AdminProductDetailResponse): number | null {
  const activeSkus = detail.skus.filter((sku) => sku.active);
  if (activeSkus.length === 0) return null;
  return activeSkus.reduce((sum, sku) => sum + sku.stock, 0);
}

/** 상세 조회 결과(성공·실패 포함)를 재고 부족 개수로 요약합니다. */
export function summarizeLowStock(
  candidateCount: number,
  detailResults: readonly PromiseSettledResult<AdminProductDetailResponse>[],
  isPartial: boolean,
): DashboardLowStockSummary {
  let checkedCount = 0;
  let lowStockCount = 0;
  for (const result of detailResults) {
    if (result.status === 'rejected') continue;
    checkedCount += 1;
    const stockTotal = getActiveSkuStockTotal(result.value);
    if (stockTotal !== null && stockTotal <= DASHBOARD_LOW_STOCK_THRESHOLD) lowStockCount += 1;
  }
  return {
    thresholdQuantity: DASHBOARD_LOW_STOCK_THRESHOLD,
    candidateCount,
    checkedCount,
    failedCount: candidateCount - checkedCount,
    lowStockCount,
    isPartial,
  };
}

/** 수집된 상품을 상태별로 세고, 목록 앞쪽 몇 건을 보여 줄 대상으로 고릅니다. */
export function buildDashboardProductSummary(
  products: readonly AdminProductSummaryResponse[],
  isPartial: boolean,
  lowStock: DashboardLowStockSummary,
): DashboardProductSummary {
  let onSaleCount = 0;
  let soldOutCount = 0;
  let hiddenOrDeletedCount = 0;
  let priceHiddenCount = 0;
  for (const product of products) {
    if (product.status === 'ON_SALE') onSaleCount += 1;
    else if (product.status === 'SOLD_OUT') soldOutCount += 1;
    else hiddenOrDeletedCount += 1;
    if (!product.priceVisible) priceHiddenCount += 1;
  }
  return {
    collectedCount: products.length,
    onSaleCount,
    soldOutCount,
    hiddenOrDeletedCount,
    priceHiddenCount,
    topProducts: products.slice(0, DASHBOARD_PRODUCT_LIST_LIMIT),
    isPartial,
    lowStock,
  };
}
