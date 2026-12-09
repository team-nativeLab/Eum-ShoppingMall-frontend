'use client';

import { queryKeys } from '@eum/api/query-keys';
import type { ProductReviewListParams } from '@eum/api/shop-api';
import { useQuery } from '@tanstack/react-query';
import { getShopApi } from '@/lib/shop-api';

/**
 * 상품 리뷰 목록을 조회하는 훅(최신순). photoOnly 필터별로 캐시를 나눕니다.
 * 같은 필터 안의 페이지 이동에서만 이전 결과를 유지합니다(isPlaceholderData). 필터가 바뀌면 이전 결과를 쓰지 않습니다.
 */
export function useProductReviewsQuery(productId: string, params: ProductReviewListParams = {}) {
  return useQuery({
    queryKey: queryKeys.products.reviews(productId, params),
    queryFn: async ({ signal }) =>
      (await getShopApi()).products.listReviews(productId, params, { signal }),
    enabled: productId.length > 0,
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[3]?.photoOnly === params.photoOnly ? previousData : undefined,
  });
}
