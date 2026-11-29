import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@eum/ui/components/Button';
import { Pagination } from '@eum/ui/components/Pagination';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  formatAdminDateTime,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import { getAdminApiConfig } from '@/lib/api-config';
import { getAdminMutationErrorMessage } from '@/lib/admin-api-message';

/** 상품 리뷰 공개 여부와 공개 답변·내부 메모를 관리합니다. */
export function AdminReviewsPage() {
  const queryClient = useQueryClient();
  const isRealMode = getAdminApiConfig().mode === 'real';
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const [reply, setReply] = useState<string | null>(null);
  const [memo, setMemo] = useState<string | null>(null);
  const [visible, setVisible] = useState<boolean | null>(null);
  const [message, setMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const reviewsQuery = useQuery({
    queryKey: ['admin', 'reviews', page, 'id,DESC'],
    queryFn: async ({ signal }) =>
      (await getShopApi()).products.adminListReviewsPage(
        { page, pageSize: 20, sort: 'id,DESC' },
        { signal },
      ),
  });
  const productsQuery = useQuery({
    queryKey: ['admin', 'products', 'review-labels'],
    queryFn: async ({ signal }) => (await getShopApi()).products.adminList({ signal }),
    enabled: !isRealMode,
  });
  const reviews = reviewsQuery.data?.items ?? [];
  const active = reviews.find((review) => review.id === selectedId) ?? reviews[0];
  const totalPages = Math.max(1, Math.ceil((reviewsQuery.data?.totalCount ?? 0) / 20));
  useEffect(() => {
    if (page > totalPages) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPage(totalPages);
    }
  }, [page, totalPages]);
  useEffect(() => {
    if (active && active.id !== selectedId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedId(active.id);
      setReply(null);
      setMemo(null);
      setVisible(null);
      setMessage('');
    } else if (!active && selectedId) {
      setSelectedId('');
      setReply(null);
      setMemo(null);
      setVisible(null);
    }
  }, [active, selectedId]);
  if (reviewsQuery.isPending || (!isRealMode && productsQuery.isPending))
    return <AdminLoading label="상품 리뷰를 불러오고 있습니다." />;
  if (reviewsQuery.isError || (!isRealMode && productsQuery.isError))
    return (
      <AdminError
        onRetry={() => {
          void reviewsQuery.refetch();
          if (!isRealMode) void productsQuery.refetch();
        }}
      />
    );
  const activeReply = reply ?? active?.adminReply ?? '';
  const activeMemo = memo ?? active?.adminMemo ?? '';
  const activeVisibility = visible ?? active?.isVisible ?? true;
  const productName = (review: (typeof reviews)[number]) =>
    review.productName ??
    productsQuery.data?.find((product) => product.id === review.productId)?.name ??
    '상품 정보 없음';
  const save = async () => {
    if (!active || isSaving) return;
    setIsSaving(true);
    setMessage('');
    try {
      await (
        await getShopApi()
      ).products.updateReviewAdmin(active.id, {
        adminReply: activeReply.trim(),
        adminMemo: activeMemo,
        isVisible: activeVisibility,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'reviews'] }),
        queryClient.invalidateQueries({ queryKey: ['reviews'] }),
        queryClient.invalidateQueries({ queryKey: ['product-reviews'] }),
      ]);
      setReply(null);
      setMemo(null);
      setVisible(null);
      setMessage(
        isRealMode
          ? '서버 API에 리뷰 공개 여부와 답변을 저장했습니다.'
          : '리뷰 노출과 답변을 목 API에 저장했습니다. 공개 답변은 Web 리뷰 목록에 반영됩니다.',
      );
    } catch (error) {
      setMessage(getAdminMutationErrorMessage(error, '리뷰', '저장'));
    } finally {
      setIsSaving(false);
    }
  };
  return (
    <section aria-label="상품 리뷰 관리">
      <AdminPageHeader
        title="상품 리뷰"
        description={`전체 ${(reviewsQuery.data?.totalCount ?? 0).toLocaleString('ko-KR')}건`}
      />
      <AdminNotice tone="warning" className="mb-16">
        {isRealMode
          ? '공개 여부는 서버의 visible 필드에 저장됩니다. 리뷰 답변과 내부 메모는 계약된 관리자 필드에 각각 저장됩니다.'
          : '숨김 처리된 리뷰는 Web 상세와 리뷰 목록에서 제외됩니다. 공개 답변과 내부 메모는 별도로 저장됩니다.'}
      </AdminNotice>
      <div className="grid items-start gap-16 xl:grid-cols-[minmax(360px,1fr)_minmax(420px,1.2fr)]">
        <div>
          <section aria-label="리뷰 목록" className="rounded-12 border border-line bg-bg">
            {reviews.length ? (
              <ul className="divide-y divide-line">
                {reviews.map((review) => (
                  <li key={review.id}>
                    <button
                      type="button"
                      aria-pressed={active?.id === review.id}
                      onClick={() => {
                        setSelectedId(review.id);
                        setReply(null);
                        setMemo(null);
                        setVisible(null);
                        setMessage('');
                      }}
                      className="w-full p-16 text-left focus-ring hover:bg-surface"
                    >
                      <span className="flex items-center justify-between gap-8">
                        <span className="font-medium">
                          {productName(review)} · {'★'.repeat(review.rating)}
                        </span>
                        <span className="text-caption text-text-3">
                          {review.isVisible ? '노출' : '숨김'}
                        </span>
                      </span>
                      <span className="mt-4 block truncate text-body-s text-text-2">
                        {review.content}
                      </span>
                      <span className="mt-4 block text-caption text-text-3">
                        {review.authorName} · {formatAdminDateTime(review.createdAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <AdminEmpty title="등록된 리뷰가 없습니다" />
            )}
          </section>
          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={(nextPage) => {
              setSelectedId('');
              setReply(null);
              setMemo(null);
              setVisible(null);
              setPage(nextPage);
            }}
            className="mt-16 flex justify-center"
          />
        </div>
        {active ? (
          <section aria-label="리뷰 상세" className="rounded-12 border border-line bg-bg p-24">
            <h2 className="text-h3">{productName(active)}</h2>
            <p className="mt-8 text-caption text-text-3">
              {active.authorName} · {formatAdminDateTime(active.createdAt)} · 평점 {active.rating}점
            </p>
            {active.optionLabel ? (
              <p className="mt-8 text-caption text-text-3">옵션 {active.optionLabel}</p>
            ) : null}
            <p className="mt-20 text-body-s whitespace-pre-wrap">{active.content}</p>
            <label className="mt-20 flex items-center gap-8 text-body-s">
              <input
                type="checkbox"
                checked={activeVisibility}
                onChange={(event) => setVisible(event.target.checked)}
              />
              Web에 공개
            </label>
            <label className="mt-16 grid gap-8 text-label-m">
              고객 공개 답변
              <textarea
                value={activeReply}
                onChange={(event) => setReply(event.target.value)}
                maxLength={2000}
                className="min-h-96 rounded-8 border border-line-control p-12 text-body-s"
              />
            </label>
            <label className="mt-16 grid gap-8 text-label-m">
              내부 메모
              <textarea
                value={activeMemo}
                onChange={(event) => setMemo(event.target.value)}
                maxLength={2000}
                className="min-h-80 rounded-8 border border-line-control p-12 text-body-s"
              />
            </label>
            <div className="mt-16 flex items-center justify-between gap-8">
              <span role="status" className="text-caption text-info">
                {message}
              </span>
              <Button disabled={isSaving} onClick={() => void save()}>
                변경 저장
              </Button>
            </div>
          </section>
        ) : (
          <AdminEmpty title="리뷰를 선택해 주세요" />
        )}
      </div>
    </section>
  );
}
