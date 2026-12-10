import { describe, expect, it, vi } from 'vitest';
import type {
  AdminProductDetailResponse,
  AdminProductSummaryResponse,
  PagedResult,
} from '@eum/api/types';
import {
  buildDashboardProductSummary,
  collectDashboardProducts,
  DASHBOARD_LOW_STOCK_THRESHOLD,
  DASHBOARD_PRODUCT_LIST_LIMIT,
  DASHBOARD_STOCK_PRODUCT_LIMIT,
  hasLowStockActiveSku,
  selectStockCandidates,
  summarizeLowStock,
} from './dashboard-product-aggregation';

function detail(
  product: AdminProductSummaryResponse,
  skus: { stock: number; active: boolean }[],
): AdminProductDetailResponse {
  return {
    ...product,
    description: '',
    updatedAt: product.createdAt,
    modelName: null,
    summary: null,
    countryOfOrigin: null,
    shippingEstimate: null,
    skus: skus.map((sku, index) => ({
      id: `sku-${index}`,
      optionName: `옵션 ${index}`,
      price: 1000,
      stock: sku.stock,
      active: sku.active,
    })),
  };
}

function product(
  id: number,
  overrides: Partial<AdminProductSummaryResponse> = {},
): AdminProductSummaryResponse {
  return {
    id: String(id),
    categoryId: null,
    name: `상품 ${id}`,
    brand: null,
    imageUrl: null,
    basePrice: 1000,
    listPrice: null,
    priceVisible: true,
    status: 'ON_SALE',
    createdAt: '2026-12-01T00:00:00.000Z',
    productCode: null,
    supplierId: null,
    ...overrides,
  };
}

function pagedResult(
  items: AdminProductSummaryResponse[],
  totalCount: number,
): PagedResult<AdminProductSummaryResponse> {
  return { items, page: 1, pageSize: 100, totalCount };
}

describe('buildDashboardProductSummary', () => {
  it('counts sale, sold-out, hidden or deleted, and hidden-price products', () => {
    const summary = buildDashboardProductSummary(
      [
        product(1),
        product(2, { status: 'SOLD_OUT', priceVisible: false }),
        product(3, { status: 'HIDDEN' }),
        product(4, { status: 'DELETED' }),
        product(5),
      ],
      false,
      summarizeLowStock(0, [], false),
    );

    expect(summary.onSaleCount).toBe(2);
    expect(summary.soldOutCount).toBe(1);
    expect(summary.hiddenOrDeletedCount).toBe(2);
    expect(summary.priceHiddenCount).toBe(1);
    expect(summary.collectedCount).toBe(5);
    expect(summary.isPartial).toBe(false);
  });

  it('keeps only the first five products in server order for the list', () => {
    const products = Array.from({ length: 8 }, (_, index) => product(index + 1));

    const summary = buildDashboardProductSummary(products, true, summarizeLowStock(0, [], true));

    expect(summary.topProducts).toHaveLength(DASHBOARD_PRODUCT_LIST_LIMIT);
    expect(summary.topProducts[0]?.id).toBe('1');
    expect(summary.topProducts[4]?.id).toBe('5');
    expect(summary.isPartial).toBe(true);
  });
});

describe('collectDashboardProducts', () => {
  it('walks pages until the total count is collected', async () => {
    const fetchPage = vi
      .fn<(page: number) => Promise<PagedResult<AdminProductSummaryResponse>>>()
      .mockResolvedValueOnce(pagedResult([product(1), product(2)], 3))
      .mockResolvedValueOnce(pagedResult([product(3)], 3));

    const collection = await collectDashboardProducts(fetchPage, 20);

    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(collection.products.map((item) => item.id)).toEqual(['1', '2', '3']);
    expect(collection.isPartial).toBe(false);
  });

  it('marks the result as partial when the page cap is reached before the total count', async () => {
    const fetchPage = vi.fn(async (pageIndex: number) =>
      pagedResult([product(pageIndex + 1)], 500),
    );

    const collection = await collectDashboardProducts(fetchPage, 3);

    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(collection.products).toHaveLength(3);
    expect(collection.isPartial).toBe(true);
  });

  it('stops on an empty page even when the total count says more exist', async () => {
    const fetchPage = vi.fn(async () => pagedResult([], 50));

    const collection = await collectDashboardProducts(fetchPage, 20);

    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(collection.products).toHaveLength(0);
    expect(collection.isPartial).toBe(false);
  });
});

describe('SKU-level low stock', () => {
  it('flags a product when one active SKU has 1 to 5 units', () => {
    expect(
      hasLowStockActiveSku(
        detail(product(1), [
          { stock: 0, active: true },
          { stock: 3, active: true },
          { stock: 40, active: true },
        ]),
      ),
    ).toBe(true);
  });

  it('flags a product when an individual SKU is at the threshold even if the total is above it', () => {
    expect(
      hasLowStockActiveSku(
        detail(product(1), [
          { stock: DASHBOARD_LOW_STOCK_THRESHOLD, active: true },
          { stock: 50, active: true },
        ]),
      ),
    ).toBe(true);
  });

  it('does not flag a product whose only low-count SKU is out of stock (0)', () => {
    expect(
      hasLowStockActiveSku(
        detail(product(1), [
          { stock: 0, active: true },
          { stock: 30, active: true },
        ]),
      ),
    ).toBe(false);
  });

  it('ignores inactive SKUs even when their stock is low', () => {
    expect(
      hasLowStockActiveSku(
        detail(product(1), [
          { stock: 2, active: false },
          { stock: 30, active: true },
        ]),
      ),
    ).toBe(false);
  });

  it('does not flag a SKU just above the threshold', () => {
    expect(
      hasLowStockActiveSku(
        detail(product(1), [{ stock: DASHBOARD_LOW_STOCK_THRESHOLD + 1, active: true }]),
      ),
    ).toBe(false);
  });

  it('counts products per SKU check, excludes failed detail lookups, and reports the threshold', () => {
    const results: PromiseSettledResult<AdminProductDetailResponse>[] = [
      {
        status: 'fulfilled',
        value: detail(product(1), [{ stock: DASHBOARD_LOW_STOCK_THRESHOLD, active: true }]),
      },
      {
        status: 'fulfilled',
        value: detail(product(2), [
          { stock: 0, active: true },
          { stock: 12, active: true },
        ]),
      },
      {
        status: 'fulfilled',
        value: detail(product(3), [
          { stock: 0, active: true },
          { stock: 2, active: false },
        ]),
      },
      { status: 'rejected', reason: new Error('detail failed') },
    ];

    const lowStock = summarizeLowStock(4, results, true);

    expect(lowStock.thresholdQuantity).toBe(DASHBOARD_LOW_STOCK_THRESHOLD);
    expect(lowStock.thresholdQuantity).toBe(5);
    expect(lowStock.candidateCount).toBe(4);
    expect(lowStock.checkedCount).toBe(3);
    expect(lowStock.failedCount).toBe(1);
    expect(lowStock.lowStockCount).toBe(1);
    expect(lowStock.isPartial).toBe(true);
  });
});

describe('stock candidates', () => {
  it('keeps only the newest 100 products and then only ON_SALE or SOLD_OUT ones', () => {
    const products = [
      product(1, { status: 'HIDDEN' }),
      product(2),
      product(3, { status: 'DELETED' }),
      product(4, { status: 'SOLD_OUT' }),
      ...Array.from({ length: 200 }, (_, index) => product(index + 10)),
    ];

    const candidates = selectStockCandidates(products);

    expect(candidates.map((item) => item.id)).toEqual([
      '2',
      '4',
      ...Array.from({ length: DASHBOARD_STOCK_PRODUCT_LIMIT - 4 }, (_, index) =>
        String(index + 10),
      ),
    ]);
  });
});
