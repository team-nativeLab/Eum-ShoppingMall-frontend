'use client';

import { queryKeys } from '@eum/api/query-keys';
import { useQuery } from '@tanstack/react-query';
import { useMemberSession } from '@/features/auth/member-session';
import { getShopApi } from '@/lib/shop-api';

/** 공개 상품 문의와 운영 답변을 상품 상세에서 조회합니다. */
export function useProductQuestionsQuery(productId: string) {
  const { member, status, refreshMember } = useMemberSession();
  const questionsQuery = useQuery({
    queryKey: [...queryKeys.productQuestions.byMember(member?.id ?? 'anonymous'), productId],
    queryFn: async ({ signal }) => {
      const result = await (await getShopApi()).products.listQuestions(productId, { signal });
      return Array.isArray(result)
        ? { items: result, page: 0, pageSize: result.length, totalCount: result.length }
        : result;
    },
    enabled: productId.length > 0 && status === 'ready',
  });
  return {
    ...questionsQuery,
    // Disabled queries retain cached data. Never expose it while the session is unresolved.
    data: status === 'ready' ? questionsQuery.data : undefined,
    sessionStatus: status,
    refreshSession: refreshMember,
  };
}
