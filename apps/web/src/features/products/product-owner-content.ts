import { ApiError } from '@eum/api/errors';
import { queryKeys } from '@eum/api/query-keys';
import type { QueryClient } from '@tanstack/react-query';

/**
 * 본인 리뷰·문의 수정·삭제 실패를 고정 문구로 바꿉니다. 서버 message 원문은 화면에 쓰지 않습니다.
 * 분기는 HTTP 상태 코드로 합니다(409 PRODUCT_QUESTION_ANSWERED, 404 REVIEW_NOT_FOUND 등).
 */
export function getOwnerContentErrorMessage(error: unknown, target: 'review' | 'question'): string {
  if (error instanceof ApiError) {
    if (error.status === 409 && target === 'question') {
      return '답변이 등록된 문의는 삭제할 수 없습니다. 목록을 새로고침해 주세요.';
    }
    if (error.status === 404) {
      return target === 'review'
        ? '리뷰를 찾을 수 없습니다. 목록을 새로고침해 주세요.'
        : '문의를 찾을 수 없습니다. 목록을 새로고침해 주세요.';
    }
    if (error.status === 401 || error.code === 'INVALID_CREDENTIALS') {
      return '로그인 상태를 확인한 뒤 다시 시도해 주세요.';
    }
    if (error.status === 429) return '요청이 많습니다. 잠시 후 다시 시도해 주세요.';
    if (error.code === 'VALIDATION') return '입력 내용을 확인해 주세요.';
  }
  return target === 'review'
    ? '리뷰 처리에 실패했습니다. 다시 시도해 주세요.'
    : '문의 삭제에 실패했습니다. 다시 시도해 주세요.';
}

/**
 * 리뷰 수정·삭제 뒤 다시 받아야 하는 쿼리입니다. 목록(페이지별 포함), 요약, 상품 상세의 평점·리뷰 수,
 * 작성 가능 목록을 무효화합니다. reviewable-items 키는 query-keys.ts에 없어 기존 화면과 같은 문자열을 씁니다.
 */
export function invalidateProductReviewQueries(queryClient: QueryClient, productId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.products.reviews(productId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.products.reviewSummary(productId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.products.detail(productId) }),
    queryClient.invalidateQueries({ queryKey: ['reviewable-items'] }),
  ]);
}
