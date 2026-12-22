import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ApiProductDetail, CartItem, Product } from '@eum/api/types';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getShopApi } from '@/lib/shop-api';
import { buildCheckoutOrderLines } from './direct-checkout-items';
import { useDirectCheckoutItems } from './use-direct-checkout-items';

const apiMocks = vi.hoisted(() => ({ getDetailById: vi.fn() }));

vi.mock('@/lib/shop-api', () => ({
  getShopApi: vi.fn(async () => ({ products: { getDetailById: apiMocks.getDetailById } })),
}));

const product: Product = {
  id: 'product-a',
  name: '목 상품',
  brand: '안전맛집',
  categoryId: 'cat-1',
  price: 18000,
  listPrice: null,
  priceVisible: true,
  stockStatus: 'inStock',
  thumbnailUrl: null,
  summary: '',
  modelName: null,
  images: [],
  options: [],
  specifications: [],
  certifications: [],
  shipping: {
    method: '일반 배송',
    estimate: '2~3일',
    fee: 0,
    countryOfOrigin: '대한민국',
    policy: '',
  },
  purchaseNotices: [],
  rating: null,
  reviewCount: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  isFeatured: false,
};

const apiProductDetail: ApiProductDetail = {
  kind: 'api-detail',
  id: 'product-a',
  name: '실제 상품',
  brand: null,
  categoryId: null,
  price: 18000,
  listPrice: null,
  priceVisible: true,
  stockStatus: 'inStock',
  thumbnailUrl: null,
  summary: null,
  detailDescription: '',
  detailDescriptionFormat: 'plain',
  modelName: null,
  images: [],
  skus: [
    { id: '12001', optionName: '대형', price: 20000, soldOut: false },
    { id: '12003', optionName: '소형', price: 18000, soldOut: false },
  ],
  specifications: [],
  certifications: [],
  countryOfOrigin: null,
  shippingEstimate: null,
  rating: null,
  reviewCount: 0,
  isFeatured: false,
  todayDeal: false,
  shippingFeeType: 'DEFAULT',
  shippingFee: null,
  freeShippingThreshold: null,
};

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

beforeEach(() => {
  vi.mocked(getShopApi).mockClear();
  apiMocks.getDetailById.mockReset();
});

describe('useDirectCheckoutItems', () => {
  it('passes selected real SKU IDs for multi-SKU and automatically selected single-SKU lines', () => {
    const multiSkuProduct: Product = {
      ...product,
      options: [
        {
          id: 'server-sku',
          label: '옵션',
          required: true,
          choices: [{ id: '12001', label: '대형', priceDelta: 2000 }],
        },
      ],
      skus: [
        {
          id: '12001',
          optionLabels: ['옵션: 대형'],
          priceDelta: 2000,
          isAvailable: true,
          imageUrl: null,
        },
      ],
    };
    const singleSkuProduct: Product = {
      ...product,
      id: 'product-single-sku',
      skus: [
        {
          id: '12002',
          optionLabels: [],
          priceDelta: 0,
          isAvailable: true,
          imageUrl: null,
        },
      ],
    };
    const items: CartItem[] = [
      {
        id: 'multi-line',
        productId: multiSkuProduct.id,
        quantity: 2,
        optionId: 'server-sku:12001',
        optionLabel: '옵션: 대형',
        product: multiSkuProduct,
      },
      {
        id: 'single-line',
        productId: singleSkuProduct.id,
        quantity: 1,
        optionId: null,
        optionLabel: null,
        product: singleSkuProduct,
      },
      {
        id: 'mock-line',
        productId: product.id,
        quantity: 1,
        optionId: null,
        optionLabel: null,
        product,
      },
    ];

    expect(buildCheckoutOrderLines(items)).toEqual([
      { productId: multiSkuProduct.id, quantity: 2, optionId: 'server-sku:12001', skuId: '12001' },
      { productId: singleSkuProduct.id, quantity: 1, optionId: null, skuId: '12002' },
      { productId: product.id, quantity: 1, optionId: null },
    ]);
  });

  it('does not send an invented SKU ID when a real SKU selection cannot be resolved', () => {
    const productWithSku: Product = {
      ...product,
      options: [
        {
          id: 'server-sku',
          label: '옵션',
          required: true,
          choices: [{ id: '12001', label: '대형', priceDelta: 2000 }],
        },
      ],
      skus: [
        {
          id: '12001',
          optionLabels: ['옵션: 대형'],
          priceDelta: 2000,
          isAvailable: true,
          imageUrl: null,
        },
      ],
    };

    expect(
      buildCheckoutOrderLines([
        {
          id: 'unresolved-line',
          productId: productWithSku.id,
          quantity: 1,
          optionId: 'server-sku:99999',
          optionLabel: null,
          product: productWithSku,
        },
      ]),
    ).toEqual([
      {
        productId: productWithSku.id,
        quantity: 1,
        optionId: 'server-sku:99999',
        skuId: null,
      },
    ]);
  });

  it('uses the implemented detail method and preserves mock Product checkout behavior', async () => {
    apiMocks.getDetailById.mockResolvedValue(product);
    const { result } = renderHook(
      () => useDirectCheckoutItems([{ productId: product.id, optionId: null, quantity: 1 }], true),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(apiMocks.getDetailById).toHaveBeenCalledWith(product.id, expect.anything());
    expect(result.current.data).toMatchObject({ isValid: true });
  });

  it('revalidates the exact selected SKU from the latest multi-SKU detail response', async () => {
    apiMocks.getDetailById.mockResolvedValue(apiProductDetail);
    const { result } = renderHook(
      () =>
        useDirectCheckoutItems(
          [
            {
              productId: apiProductDetail.id,
              optionId: null,
              skuId: '12001',
              quantity: 1,
            },
          ],
          true,
        ),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toMatchObject({ isValid: true });
    if (result.current.data?.isValid) {
      expect(result.current.data.items[0]?.product.price).toBe(20000);
      expect(result.current.data.items[0]?.product.listPrice).toBeNull();
      expect(buildCheckoutOrderLines(result.current.data.items)).toEqual([
        { productId: apiProductDetail.id, quantity: 1, optionId: null, skuId: '12001' },
      ]);
    }
  });

  it('rejects a selected SKU removed or sold out since product detail selection', async () => {
    apiMocks.getDetailById.mockResolvedValue({
      ...apiProductDetail,
      skus: [{ id: '12003', optionName: '소형', price: 18000, soldOut: true }],
    });
    const { result } = renderHook(
      () =>
        useDirectCheckoutItems(
          [{ productId: apiProductDetail.id, optionId: null, skuId: '12001', quantity: 1 }],
          true,
        ),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ isValid: false, reason: 'productUnavailable' });
  });

  it('uses a single real SKU automatically without requiring an option ID', async () => {
    apiMocks.getDetailById.mockResolvedValue({
      ...apiProductDetail,
      skus: [{ id: 'sku-only', optionName: '기본형', price: 20000, soldOut: false }],
    });
    const { result } = renderHook(
      () =>
        useDirectCheckoutItems(
          [{ productId: apiProductDetail.id, optionId: null, skuId: 'sku-only', quantity: 1 }],
          true,
        ),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toMatchObject({
      isValid: true,
      items: [
        {
          product: {
            options: [],
            skus: [{ optionLabels: [], priceDelta: 0, isAvailable: true }],
          },
          optionId: null,
        },
      ],
    });
  });

  it('rejects a real product with no SKUs as unavailable', async () => {
    apiMocks.getDetailById.mockResolvedValue({ ...apiProductDetail, skus: [] });
    const { result } = renderHook(
      () =>
        useDirectCheckoutItems(
          [{ productId: apiProductDetail.id, optionId: null, quantity: 1 }],
          true,
        ),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toEqual({ isValid: false, reason: 'productUnavailable' });
  });

  it('blocks an automatically selected real SKU when the server marks it sold out', async () => {
    apiMocks.getDetailById.mockResolvedValue({
      ...apiProductDetail,
      skus: [{ id: 'sku-only', optionName: '기본형', price: 20000, soldOut: true }],
    });
    const { result } = renderHook(
      () =>
        useDirectCheckoutItems(
          [{ productId: apiProductDetail.id, optionId: null, quantity: 1 }],
          true,
        ),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toEqual({ isValid: false, reason: 'productUnavailable' });
  });
});
