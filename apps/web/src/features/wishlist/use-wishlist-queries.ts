import { queryKeys } from '@eum/api/query-keys';
import { useQuery } from '@tanstack/react-query';
import { useMemberSession } from '@/features/auth/member-session';
import { getShopApi } from '@/lib/shop-api';

/** 회원의 서버 찜 목록 한 페이지(0부터, 최근 찜 먼저)를 가져옵니다. totalCount가 찜 개수의 기준입니다. */
export function useWishlistPage(page: number, size = 20, isEnabled = true) {
  const { member, status } = useMemberSession();
  const memberId = member?.id ?? null;
  return useQuery({
    queryKey: queryKeys.wishlist.page(memberId ?? '', page, size),
    queryFn: async ({ signal }) => (await getShopApi()).wishlist.list(page, size, { signal }),
    enabled: isEnabled && status === 'ready' && memberId !== null,
    // 회원이 바뀌면 이전 회원의 목록을 자리 표시로 보여 주지 않습니다(쿼리 키의 3번째 값이 회원 ID).
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[2] === memberId ? previousData : undefined,
  });
}
