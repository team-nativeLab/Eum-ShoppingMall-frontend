'use client';

import { useQuery } from '@tanstack/react-query';
import { getShopApi } from '@/lib/shop-api';

/** 공개 상품 문의와 운영 답변을 상품 상세에서 조회합니다. */
export function useProductQuestionsQuery(productId: string) {
  return useQuery({
    queryKey: ['product-questions', productId],
    queryFn: async ({ signal }) => {
      const result = await (await getShopApi()).products.listQuestions(productId, { signal });
      return Array.isArray(result)
        ? { items: result, page: 0, pageSize: result.length, totalCount: result.length }
        : result;
    },
    enabled: productId.length > 0,
  });
}
