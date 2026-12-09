'use client';

import { ApiError } from '@eum/api/errors';
import type { ReviewReportCreateInput } from '@eum/api/shop-api';
import { useMutation } from '@tanstack/react-query';
import { getShopApi } from '@/lib/shop-api';

/**
 * 리뷰 신고 mutation. products.reportReview는 ShopApi에서 optional이라 없으면 NOT_IMPLEMENTED로 실패시킵니다.
 * 신고 목록은 리뷰 조회 응답에 없으므로 성공 뒤 쿼리를 무효화하지 않습니다.
 */
export function useReportProductReviewMutation(productId: string) {
  return useMutation({
    mutationFn: async ({
      reviewId,
      input,
    }: {
      reviewId: string;
      input: ReviewReportCreateInput;
    }) => {
      const shopApi = await getShopApi();
      if (!shopApi.products.reportReview) {
        throw new ApiError('NOT_IMPLEMENTED', '리뷰 신고 API가 연결되지 않았습니다.');
      }
      return shopApi.products.reportReview(productId, reviewId, input);
    },
  });
}
