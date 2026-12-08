'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getShopApi } from '@/lib/shop-api';
import { invalidateProductReviewQueries } from './product-owner-content';

/** 본인 리뷰 수정 mutation. 호출부는 바꾼 항목만 input에 담습니다. 성공·실패 뒤 리뷰 관련 쿼리를 다시 받습니다. */
export function useUpdateProductReviewMutation(productId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      reviewId,
      input,
    }: {
      reviewId: string;
      input: { rating?: number; content?: string };
    }) => (await getShopApi()).products.updateReview(productId, reviewId, input),
    onSettled: () => invalidateProductReviewQueries(queryClient, productId),
  });
}
