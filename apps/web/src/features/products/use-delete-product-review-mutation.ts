'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getShopApi } from '@/lib/shop-api';
import { invalidateProductReviewQueries } from './product-owner-content';

/** 본인 리뷰 삭제 mutation. 성공·실패 뒤 리뷰 관련 쿼리를 다시 받습니다. */
export function useDeleteProductReviewMutation(productId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (reviewId: string) =>
      (await getShopApi()).products.deleteReview(productId, reviewId),
    onSettled: () => invalidateProductReviewQueries(queryClient, productId),
  });
}
