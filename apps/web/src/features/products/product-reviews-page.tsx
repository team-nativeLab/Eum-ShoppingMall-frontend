'use client';

import { ApiError, getApiFailureKind } from '@eum/api/errors';
import { Button } from '@eum/ui/components/Button';
import { EmptyState } from '@eum/ui/components/EmptyState';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { PageContainer } from '@/components/page-container';
import { useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { SearchX, Star } from 'lucide-react';
import { useProductQuery } from './use-product-query';
import { useProductReviewsQuery } from './use-product-reviews-query';
import { useProductReviewSummaryQuery } from './use-product-review-summary-query';
import { ProductRatingStars } from './product-rating-stars';
import { ProductReviewOwnerControls } from './product-review-owner-controls';
import {
  getReviewSubmitErrorMessage,
  REVIEW_IMAGE_ACCEPT_TYPES,
  REVIEW_IMAGE_MAX_COUNT,
  uploadReviewImages,
  validateReviewImageFile,
} from './review-photo-upload';
import { useMemberSession } from '@/features/auth/member-session';
import { getShopApi } from '@/lib/shop-api';
import { queryKeys } from '@eum/api/query-keys';

const PAGE_SIZE = 5;

/** 같은 사진인지 이름·크기·수정 시각으로 판단합니다(브라우저가 준 File 객체 동일성에 의존하지 않습니다). */
function isSamePhoto(first: File, second: File) {
  return (
    first.name === second.name &&
    first.size === second.size &&
    first.lastModified === second.lastModified
  );
}
const REVIEW_RATINGS = [5, 4, 3, 2, 1] as const;

function formatReviewDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '날짜 미제공';
  return new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Seoul',
  }).format(date);
}

function Failure({ onRetry, message }: { onRetry?: () => void; message: string }) {
  return (
    <NoticeInline tone="danger" role="alert">
      <div className="flex flex-wrap items-center justify-between gap-12">
        <span>{message}</span>
        {onRetry ? (
          <Button size="s" variant="secondary" onClick={onRetry}>
            다시 시도
          </Button>
        ) : null}
      </div>
    </NoticeInline>
  );
}

export function ProductReviewsPage({
  productId,
  initialOrderItemId,
}: {
  productId: string;
  /** 주문 내역 등에서 넘어온 구매 품목 ID. 작성 가능한 품목일 때만 선택됩니다. */
  initialOrderItemId?: string;
}) {
  const [page, setPage] = useState(1);
  const [photoOnly, setPhotoOnly] = useState(false);
  const [orderItemId, setOrderItemId] = useState(initialOrderItemId ?? '');
  const [rating, setRating] = useState('5');
  const [reviewContent, setReviewContent] = useState('');
  const [reviewNotice, setReviewNotice] = useState('');
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [photoError, setPhotoError] = useState('');
  const [isPhotoDragActive, setIsPhotoDragActive] = useState(false);
  // 등록 실패 뒤 재시도에서 이미 올라간 사진을 다시 올리지 않도록 fileKey를 보관합니다.
  const uploadedPhotoKeysRef = useRef(new Map<File, string>());
  const reviewSubmitLock = useRef(false);
  const { member, status: memberStatus } = useMemberSession();
  const queryClient = useQueryClient();
  const reviewableItems = useQuery({
    queryKey: ['reviewable-items', member?.id ?? 'anonymous'],
    enabled: memberStatus === 'ready' && Boolean(member),
    queryFn: async ({ signal }) => (await getShopApi()).products.listReviewableItems({ signal }),
  });
  const createReview = useMutation({
    mutationFn: async (input: {
      orderItemId: number;
      rating: number;
      content: string;
      files: File[];
    }) => {
      // 사진을 올리기 전에 구매 내역·평점·내용을 먼저 검사해, 실패할 등록에 사진을 올리지 않습니다.
      if (
        !Number.isSafeInteger(input.orderItemId) ||
        input.orderItemId < 1 ||
        !Number.isInteger(input.rating) ||
        input.rating < 1 ||
        input.rating > 5 ||
        !input.content.trim()
      ) {
        throw new ApiError('VALIDATION', '리뷰 내용을 확인해 주세요.');
      }
      const shopApi = await getShopApi();
      // 사진이 없으면 imageKeys를 보내지 않습니다.
      const imageKeys =
        input.files.length > 0
          ? await uploadReviewImages(shopApi, input.files, uploadedPhotoKeysRef.current)
          : undefined;
      return shopApi.products.createReview(productId, {
        orderItemId: input.orderItemId,
        rating: input.rating,
        content: input.content,
        ...(imageKeys ? { imageKeys } : {}),
      });
    },
    onSuccess: async () => {
      setReviewContent('');
      setOrderItemId('');
      setPhotoFiles([]);
      setPhotoError('');
      uploadedPhotoKeysRef.current.clear();
      setReviewNotice('리뷰를 등록했습니다.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.products.reviews(productId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.products.reviewSummary(productId) }),
        queryClient.invalidateQueries({
          queryKey: ['reviewable-items', member?.id ?? 'anonymous'],
        }),
      ]);
    },
    onSettled: () => {
      reviewSubmitLock.current = false;
    },
  });
  const productQuery = useProductQuery(productId);
  const summaryQuery = useProductReviewSummaryQuery(productId);
  const reviewsQuery = useProductReviewsQuery(productId, {
    page,
    pageSize: PAGE_SIZE,
    photoOnly,
  });

  if (productQuery.isPending)
    return (
      <PageContainer className="py-64">
        <p role="status" className="text-center text-body-s text-text-3">
          상품 정보를 불러오는 중입니다.
        </p>
      </PageContainer>
    );
  if (productQuery.isError)
    return (
      <PageContainer className="py-64">
        <section className="mx-auto max-w-560 text-center">
          <h1 className="text-h3">
            {getApiFailureKind(productQuery.error) === 'notFound'
              ? '상품을 찾을 수 없습니다.'
              : getApiFailureKind(productQuery.error) === 'notImplemented'
                ? '실제 상품 조회 API는 아직 연결되지 않았습니다.'
                : '상품 정보를 불러오지 못했습니다.'}
          </h1>
          <Link
            href="/search"
            className="mt-20 inline-flex min-h-48 items-center rounded-8 border border-line-strong px-16 focus-ring"
          >
            상품 목록으로
          </Link>
        </section>
      </PageContainer>
    );

  const product = productQuery.data;
  // 포토 리뷰 필터는 상품 전체 리뷰 수를 쓰지 않고, 필터 결과의 수만 보여 줍니다.
  const totalCount = photoOnly
    ? (reviewsQuery.data?.totalCount ?? 0)
    : (reviewsQuery.data?.totalCount ?? product.reviewCount);
  const pageCount = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const reviews = reviewsQuery.data?.items ?? [];
  const eligibleItems =
    reviewableItems.data?.filter((item) => String(item.productId) === product.id) ?? [];
  // 넘어온 ID가 이 상품의 작성 가능 품목이 아니면 선택하지 않습니다(화면 표시와 제출 값을 일치시킵니다).
  const selectedOrderItemId = eligibleItems.some((item) => String(item.orderItemId) === orderItemId)
    ? orderItemId
    : '';

  // 필터를 바꾸면 1페이지로 돌아갑니다. 새 필터의 결과를 받기 전까지 이전 결과는 보여 주지 않습니다.
  function selectReviewFilter(nextPhotoOnly: boolean) {
    if (nextPhotoOnly === photoOnly) return;
    setPhotoOnly(nextPhotoOnly);
    setPage(1);
  }

  function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedOrderItemId || !reviewContent.trim() || reviewSubmitLock.current) return;
    reviewSubmitLock.current = true;
    setReviewNotice('');
    createReview.mutate({
      orderItemId: Number(selectedOrderItemId),
      rating: Number(rating),
      content: reviewContent.trim(),
      files: photoFiles,
    });
  }

  // 선택하거나 끌어 놓은 사진을 더합니다. 최대 개수를 넘으면 한 장도 더하지 않고 안내합니다.
  function handlePhotoFiles(pickedFiles: File[]) {
    if (
      pickedFiles.length === 0 ||
      createReview.isPending ||
      photoFiles.length >= REVIEW_IMAGE_MAX_COUNT
    )
      return;
    // 이미 첨부했거나 이번에 중복으로 고른 사진은 한 번만 첨부합니다.
    const selectedFiles = pickedFiles.filter(
      (file, index) =>
        !photoFiles.some((attached) => isSamePhoto(attached, file)) &&
        pickedFiles.findIndex((other) => isSamePhoto(other, file)) === index,
    );
    if (selectedFiles.length === 0) {
      setPhotoError('이미 첨부한 사진입니다.');
      return;
    }
    if (photoFiles.length + selectedFiles.length > REVIEW_IMAGE_MAX_COUNT) {
      setPhotoError(`사진은 최대 ${REVIEW_IMAGE_MAX_COUNT}장까지 첨부할 수 있습니다.`);
      return;
    }
    // 형식·용량이 맞지 않는 사진이 하나라도 있으면 한 장도 더하지 않습니다.
    for (const file of selectedFiles) {
      const fileError = validateReviewImageFile(file);
      if (fileError) {
        setPhotoError(fileError);
        return;
      }
    }
    setPhotoError('');
    setPhotoFiles([...photoFiles, ...selectedFiles]);
  }

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const pickedFiles = Array.from(event.target.files ?? []);
    // 같은 파일을 다시 고를 수 있도록 입력값을 비웁니다(목록은 pickedFiles에 복사해 둠).
    event.target.value = '';
    handlePhotoFiles(pickedFiles);
  }

  function handlePhotoDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!createReview.isPending && photoFiles.length < REVIEW_IMAGE_MAX_COUNT)
      setIsPhotoDragActive(true);
  }

  function handlePhotoDragLeave(event: DragEvent<HTMLDivElement>) {
    const relatedTarget = event.relatedTarget;
    if (relatedTarget instanceof Node && event.currentTarget.contains(relatedTarget)) return;
    setIsPhotoDragActive(false);
  }

  function handlePhotoDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsPhotoDragActive(false);
    if (createReview.isPending || photoFiles.length >= REVIEW_IMAGE_MAX_COUNT) return;
    handlePhotoFiles(Array.from(event.dataTransfer.files));
  }

  function handlePhotoRemove(removeIndex: number) {
    const removedFile = photoFiles[removeIndex];
    if (removedFile) uploadedPhotoKeysRef.current.delete(removedFile);
    setPhotoError('');
    setPhotoFiles(photoFiles.filter((_, index) => index !== removeIndex));
  }

  return (
    <PageContainer className="px-16 pt-24 pb-64 sm:px-20 lg:pt-40 lg:pb-80">
      <nav aria-label="현재 위치" className="mb-20 text-caption text-text-3">
        <Link href={`/products/${encodeURIComponent(product.id)}`} className="rounded-4 focus-ring">
          상품 상세
        </Link>
        <span aria-hidden="true" className="px-8">
          /
        </span>
        <span aria-current="page">리뷰</span>
      </nav>
      <header className="border-b border-line pb-24">
        <p className="text-caption text-text-3">{product.brand}</p>
        <h1 className="mt-8 text-h1">{product.name} 리뷰</h1>
      </header>
      {memberStatus === 'ready' && !member ? (
        <div id="write-review" className="mt-20 scroll-mt-24">
          <NoticeInline tone="neutral">
            <Link
              href={`/login?redirect=${encodeURIComponent(`/products/${product.id}/reviews#write-review`)}`}
              className="underline focus-ring"
            >
              로그인 후 구매한 상품의 리뷰를 작성할 수 있습니다.
            </Link>
          </NoticeInline>
        </div>
      ) : null}
      {member ? (
        <section
          id="write-review"
          aria-labelledby="write-review-heading"
          className="mt-24 scroll-mt-24 rounded-12 border border-line p-16 sm:p-24"
        >
          <h2 id="write-review-heading" className="text-h3">
            구매 리뷰 작성
          </h2>
          {reviewableItems.isPending ? (
            <p role="status" className="mt-12 text-body-s text-text-3">
              작성 가능한 구매 내역을 확인하는 중입니다.
            </p>
          ) : null}
          {reviewableItems.isError ? (
            <Failure
              message="작성 가능한 구매 내역을 불러오지 못했습니다."
              onRetry={() => void reviewableItems.refetch()}
            />
          ) : null}
          {reviewableItems.isSuccess && eligibleItems.length === 0 ? (
            <p className="mt-12 text-body-s text-text-3">
              이 상품에 작성할 수 있는 리뷰가 없습니다.
            </p>
          ) : null}
          {eligibleItems.length > 0 ? (
            <form onSubmit={submitReview} className="mt-16 grid gap-12 sm:grid-cols-2">
              <label className="text-body-s">
                구매 상품
                <select
                  required
                  value={selectedOrderItemId}
                  onChange={(event) => setOrderItemId(event.target.value)}
                  className="mt-8 min-h-44 w-full rounded-8 border border-line-strong px-12 focus-ring"
                >
                  <option value="">구매 내역 선택</option>
                  {eligibleItems.map((item) => (
                    <option key={item.orderItemId} value={item.orderItemId}>
                      {item.productName}
                      {item.optionLabel ? ` · ${item.optionLabel}` : ''} · 주문 {item.orderNo}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-body-s">
                평점
                <select
                  value={rating}
                  onChange={(event) => setRating(event.target.value)}
                  className="mt-8 min-h-44 w-full rounded-8 border border-line-strong px-12 focus-ring"
                >
                  {[5, 4, 3, 2, 1].map((value) => (
                    <option key={value} value={value}>
                      {value}점
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-body-s sm:col-span-2">
                리뷰 내용
                <textarea
                  required
                  maxLength={2000}
                  rows={4}
                  value={reviewContent}
                  onChange={(event) => setReviewContent(event.target.value)}
                  className="mt-8 w-full rounded-8 border border-line-strong p-12 focus-ring"
                />
              </label>
              <div className="flex flex-col gap-8 text-body-s sm:col-span-2">
                <div
                  role="group"
                  aria-label="사진 파일 놓기 영역"
                  aria-disabled={
                    photoFiles.length >= REVIEW_IMAGE_MAX_COUNT || createReview.isPending
                  }
                  onDragOver={handlePhotoDragOver}
                  onDragLeave={handlePhotoDragLeave}
                  onDrop={handlePhotoDrop}
                  className={`rounded-8 border border-dashed border-line-strong p-12 ${isPhotoDragActive ? 'bg-surface-2' : ''}`}
                >
                  <label className="block">
                    사진 첨부 (선택, 최대 {REVIEW_IMAGE_MAX_COUNT}장)
                    <span className="mt-8 block text-caption text-text-3">
                      사진을 여기에 끌어 놓거나 파일 선택을 눌러 추가해 주세요.
                    </span>
                    <input
                      type="file"
                      accept={REVIEW_IMAGE_ACCEPT_TYPES.join(',')}
                      multiple
                      disabled={
                        photoFiles.length >= REVIEW_IMAGE_MAX_COUNT || createReview.isPending
                      }
                      onChange={handlePhotoChange}
                      className="mt-8 block w-full text-caption focus-ring file:mr-12 file:min-h-36 file:rounded-8 file:border file:border-line-strong file:bg-surface file:px-12 file:text-label-m"
                    />
                  </label>
                </div>
                {photoFiles.length > 0 ? (
                  <ul aria-label="첨부한 사진" className="flex flex-col gap-4 text-caption">
                    {photoFiles.map((file, index) => (
                      <li key={`${index}-${file.name}`} className="flex items-center gap-8">
                        <span className="min-w-0 flex-1 truncate">{file.name}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="s"
                          disabled={createReview.isPending}
                          aria-label={`${file.name} 첨부 취소`}
                          onClick={() => handlePhotoRemove(index)}
                        >
                          삭제
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {photoError ? (
                  <p role="alert" className="text-caption text-danger">
                    {photoError}
                  </p>
                ) : null}
              </div>
              {createReview.isError ? (
                <p role="alert" className="text-body-s text-danger sm:col-span-2">
                  {getReviewSubmitErrorMessage(createReview.error)}
                </p>
              ) : null}
              {reviewNotice ? (
                <p role="status" className="text-body-s text-text-2 sm:col-span-2">
                  {reviewNotice}
                </p>
              ) : null}
              <div className="sm:col-span-2 sm:justify-self-end">
                <Button
                  type="submit"
                  disabled={!selectedOrderItemId || !reviewContent.trim() || createReview.isPending}
                >
                  {createReview.isPending ? '등록 중…' : '리뷰 등록'}
                </Button>
              </div>
            </form>
          ) : null}
        </section>
      ) : null}
      {summaryQuery.isSuccess ? (
        <section
          aria-label="리뷰 통계"
          className="my-24 grid gap-20 rounded-12 bg-surface p-20 sm:grid-cols-[200px_minmax(0,1fr)] sm:p-24 lg:my-32 lg:grid-cols-[260px_minmax(0,1fr)] lg:p-32"
        >
          <div className="flex flex-col items-center justify-center border-b border-line pb-20 sm:border-r sm:border-b-0 sm:pr-20 sm:pb-0">
            <p className="text-caption text-text-3">전체 평점</p>
            <strong className="mt-8 text-web-display-l">
              {summaryQuery.data.averageRating?.toFixed(1) ?? '—'}
            </strong>
            <ProductRatingStars rating={summaryQuery.data.averageRating ?? 0} />
            <span className="mt-8 text-caption text-text-3">
              리뷰 {summaryQuery.data.totalCount.toLocaleString('ko-KR')}개
            </span>
          </div>
          <div className="space-y-8" aria-label="별점별 리뷰 수">
            {REVIEW_RATINGS.map((rating) => {
              const count = summaryQuery.data.ratingCounts[rating];
              const width =
                summaryQuery.data.totalCount === 0
                  ? 0
                  : Math.min(100, (count / summaryQuery.data.totalCount) * 100);
              return (
                <div
                  key={rating}
                  className="grid grid-cols-[32px_minmax(0,1fr)_48px] items-center gap-8 text-caption"
                >
                  <span>{rating}점</span>
                  <div className="h-8 overflow-hidden rounded-capsule bg-surface-2">
                    <div
                      className="h-full rounded-capsule bg-rating-star-fill"
                      style={{ width: `${width}%` }}
                    />
                  </div>
                  <span className="text-right tabular-nums">{count}</span>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
      {summaryQuery.isPending ? (
        <p role="status" className="my-24 text-center text-body-s text-text-3">
          리뷰 요약을 불러오는 중입니다.
        </p>
      ) : null}
      {summaryQuery.isError ? (
        <Failure
          message="리뷰 요약을 불러오지 못했습니다."
          onRetry={
            getApiFailureKind(summaryQuery.error) === 'temporary'
              ? () => void summaryQuery.refetch()
              : undefined
          }
        />
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-12 border-b border-line pb-16">
        <h2 className="text-h3">
          전체 리뷰 <span className="text-text-3">{totalCount}</span>
        </h2>
        <div role="group" aria-label="리뷰 종류" className="flex gap-8">
          <button
            type="button"
            aria-pressed={!photoOnly}
            onClick={() => selectReviewFilter(false)}
            className={`min-h-40 rounded-capsule border px-14 text-label-s focus-ring ${
              photoOnly ? 'border-line text-text-2' : 'border-text-1 bg-text-1 text-inverse'
            }`}
          >
            전체
          </button>
          <button
            type="button"
            aria-pressed={photoOnly}
            onClick={() => selectReviewFilter(true)}
            className={`min-h-40 rounded-capsule border px-14 text-label-s focus-ring ${
              photoOnly ? 'border-text-1 bg-text-1 text-inverse' : 'border-line text-text-2'
            }`}
          >
            <span className="inline-flex items-center gap-4">
              <Star size={14} aria-hidden="true" />
              포토 리뷰
            </span>
          </button>
        </div>
      </div>
      {reviewsQuery.isPending ? (
        <p role="status" className="py-40 text-center text-body-s text-text-3">
          리뷰를 불러오는 중입니다.
        </p>
      ) : null}
      {reviewsQuery.isError ? (
        <Failure
          message={
            getApiFailureKind(reviewsQuery.error) === 'notImplemented'
              ? '리뷰 조회 기능을 준비하고 있습니다.'
              : '리뷰를 불러오지 못했습니다.'
          }
          onRetry={
            getApiFailureKind(reviewsQuery.error) === 'temporary'
              ? () => void reviewsQuery.refetch()
              : undefined
          }
        />
      ) : null}
      {reviewsQuery.isSuccess && reviews.length === 0 ? (
        <EmptyState
          className="py-40"
          icon={SearchX}
          title={photoOnly ? '포토 리뷰가 없습니다' : '아직 작성된 리뷰가 없습니다'}
          description={
            photoOnly
              ? '사진이 첨부된 리뷰가 등록되면 여기에 표시됩니다.'
              : '구매 후 첫 리뷰를 남겨 주세요.'
          }
          headingLevel="h3"
        />
      ) : null}
      {reviewsQuery.isSuccess && reviews.length > 0 ? (
        <ul aria-label="전체 리뷰" className="divide-y divide-line border-b border-line">
          {reviews.map((review) => (
            <li
              key={review.id}
              className="grid gap-8 py-20 sm:grid-cols-[96px_minmax(0,1fr)] sm:gap-16 lg:py-24"
            >
              <time
                className="text-caption text-text-3"
                dateTime={
                  Number.isNaN(new Date(review.createdAt).getTime()) ? undefined : review.createdAt
                }
              >
                {formatReviewDate(review.createdAt)}
              </time>
              <div>
                <div className="flex flex-wrap items-center gap-8">
                  <span className="text-label-m">{review.authorName}</span>
                  <ProductRatingStars rating={review.rating} />
                </div>
                {review.optionLabel ? (
                  <p className="mt-8 text-caption text-text-3">옵션 · {review.optionLabel}</p>
                ) : null}
                <p className="mt-12 text-body-m whitespace-pre-line">{review.content}</p>
                {review.adminReply ? (
                  <div className="mt-12 rounded-8 bg-surface p-12 text-body-s">
                    <p className="font-medium">판매자 답변</p>
                    <p className="mt-4 whitespace-pre-line">{review.adminReply}</p>
                  </div>
                ) : null}
                {review.isMine === true ? (
                  <div className="mt-12">
                    <ProductReviewOwnerControls productId={productId} review={review} />
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {reviewsQuery.isSuccess && pageCount > 1 ? (
        <nav aria-label="리뷰 페이지" className="mt-24 flex items-center justify-center gap-12">
          <Button
            variant="secondary"
            size="s"
            disabled={page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            이전
          </Button>
          <span aria-live="polite" className="text-caption tabular-nums">
            {page} / {pageCount}
          </span>
          <Button
            variant="secondary"
            size="s"
            disabled={page >= pageCount || reviewsQuery.isPlaceholderData}
            onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
          >
            다음
          </Button>
        </nav>
      ) : null}
      <div className="mt-32 flex justify-center">
        <Link
          href={`/products/${encodeURIComponent(product.id)}`}
          className="inline-flex min-h-48 items-center rounded-8 border border-line-strong px-20 text-label-m focus-ring"
        >
          상품 상세로
        </Link>
      </div>
    </PageContainer>
  );
}
