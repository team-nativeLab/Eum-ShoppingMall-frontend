'use client';

import { queryKeys } from '@eum/api/query-keys';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getShopApi } from '@/lib/shop-api';

/** 본인 상품 문의 삭제 mutation. 실패(답변 완료 409 등)도 목록을 다시 받아 현재 상태를 보여 줍니다. */
export function useDeleteProductQuestionMutation(productId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (questionId: string) =>
      (await getShopApi()).products.deleteQuestion(productId, questionId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.productQuestions.all }),
  });
}
