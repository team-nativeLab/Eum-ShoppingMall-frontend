'use client';

import { Button, buttonClassName } from '@eum/ui/components/Button';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { getShopApi } from '@/lib/shop-api';
import { formatMyPageDate } from './mypage-data';

/** 주문 내역 화면에서 리뷰를 아직 쓰지 않은 구매 품목을 보여 주고 상품별 리뷰 작성 화면으로 연결합니다. */
export function MyPageReviewableSection({ memberId }: { memberId: string }) {
  // 상품 리뷰 작성 화면과 같은 쿼리 키를 써서 작성 뒤 두 화면의 목록이 함께 갱신되게 합니다.
  const reviewableQuery = useQuery({
    queryKey: ['reviewable-items', memberId],
    queryFn: async ({ signal }) => (await getShopApi()).products.listReviewableItems({ signal }),
  });

  if (reviewableQuery.isPending) {
    return (
      <p role="status" className="mb-16 text-body-s text-text-3">
        리뷰를 작성할 수 있는 구매 내역을 확인하는 중입니다.
      </p>
    );
  }

  if (reviewableQuery.isError) {
    return (
      <NoticeInline tone="danger" role="alert" className="mb-16">
        <div className="flex flex-wrap items-center justify-between gap-12">
          <span>리뷰 작성 가능한 구매 내역을 불러오지 못했습니다.</span>
          <Button
            size="s"
            variant="secondary"
            disabled={reviewableQuery.isFetching}
            onClick={() => void reviewableQuery.refetch()}
          >
            다시 시도
          </Button>
        </div>
      </NoticeInline>
    );
  }

  const items = reviewableQuery.data;
  if (items.length === 0) {
    return (
      <p className="mb-16 text-body-s text-text-3">리뷰를 작성할 수 있는 구매 내역이 없습니다.</p>
    );
  }

  return (
    <section aria-labelledby="reviewable-items-heading" className="mb-24">
      <h2 id="reviewable-items-heading" className="text-h4 mb-12">
        리뷰 작성 가능한 상품 ({items.length})
      </h2>
      <ul className="divide-y divide-line border-y border-line">
        {items.map((item) => (
          <li
            key={item.orderItemId}
            className="flex flex-wrap items-center justify-between gap-12 py-16"
          >
            <div className="min-w-0">
              <p className="text-label-m break-words">{item.productName}</p>
              {item.optionLabel ? (
                <p className="text-caption break-words text-text-3">{item.optionLabel}</p>
              ) : null}
              <p className="text-caption text-text-3">
                주문 {item.orderNo} · {formatMyPageDate(item.orderedAt)}
              </p>
            </div>
            <Link
              href={`/products/${encodeURIComponent(item.productId)}/reviews?orderItemId=${item.orderItemId}`}
              className={buttonClassName({ variant: 'secondary', size: 's' })}
            >
              리뷰 작성
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
