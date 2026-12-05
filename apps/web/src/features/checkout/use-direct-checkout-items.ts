'use client';

import { useQuery } from '@tanstack/react-query';
import type { ApiProductDetail, Product, ProductDetailItem } from '@eum/api/types';
import { getShopApi } from '@/lib/shop-api';
import type { DirectCheckoutLine } from './checkout-selection-storage';
import { resolveDirectCheckoutItems } from './direct-checkout-items';

function mapApiProductDetailToProduct(detail: ApiProductDetail): Product {
  return {
    id: detail.id,
    name: detail.name,
    brand: detail.brand ?? '',
    categoryId: detail.categoryId ?? '',
    price: detail.price,
    listPrice: detail.listPrice,
    priceVisible: detail.priceVisible,
    stockStatus: detail.stockStatus,
    thumbnailUrl: detail.thumbnailUrl,
    summary: detail.summary ?? '',
    detailDescription: detail.detailDescription,
    detailDescriptionFormat: detail.detailDescriptionFormat,
    modelName: detail.modelName,
    images: detail.images,
    options: [],
    skus:
      detail.skus.length === 1
        ? [
            {
              id: detail.skus[0]?.id ?? '',
              optionLabels: [],
              priceDelta: 0,
              isAvailable: !detail.skus[0]?.soldOut,
              imageUrl: null,
            },
          ]
        : [],
    specifications: detail.specifications,
    certifications: detail.certifications,
    shipping: {
      method: '',
      estimate: detail.shippingEstimate ?? '',
      // 레거시 Product 타입이 숫자를 요구하지만 checkout은 배송비 표시를 별도 API에서 처리합니다.
      fee: 0,
      countryOfOrigin: detail.countryOfOrigin ?? '',
      policy: '',
    },
    purchaseNotices: [],
    rating: detail.rating,
    reviewCount: detail.reviewCount,
    createdAt: '',
    isFeatured: detail.isFeatured,
  };
}

function toCheckoutProduct(detail: ProductDetailItem): Product {
  return 'kind' in detail ? mapApiProductDetailToProduct(detail) : detail;
}

/** 직접 주문에 포함된 상품을 다시 조회해 가격·재고·옵션을 최신 응답으로 확인합니다. */
export function useDirectCheckoutItems(
  directLines: readonly DirectCheckoutLine[],
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['checkout', 'direct-items', directLines],
    enabled: enabled && directLines.length > 0,
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async ({ signal }) => {
      const productIds = [...new Set(directLines.map((line) => line.productId))];
      const api = await getShopApi();
      const productEntries = await Promise.all(
        productIds.map(async (productId): Promise<[string, ProductDetailItem]> => [
          productId,
          await api.products.getDetailById(productId, { signal }),
        ]),
      );
      if (
        productEntries.some(
          ([, productDetail]) => 'kind' in productDetail && productDetail.skus.length !== 1,
        ) ||
        directLines.some((line) =>
          productEntries.some(
            ([productId, productDetail]) =>
              productId === line.productId && 'kind' in productDetail && line.optionId !== null,
          ),
        )
      ) {
        return { isValid: false, reason: 'productUnavailable' } as const;
      }
      const productsById = new Map<string, Product>();
      for (const [productId, productDetail] of productEntries) {
        productsById.set(productId, toCheckoutProduct(productDetail));
      }
      return resolveDirectCheckoutItems(directLines, productsById);
    },
  });
}
