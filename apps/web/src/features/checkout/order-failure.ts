import { ApiError } from '@eum/api/errors';

/** 주문 요청 실패가 접수에 미치는 영향. 표식을 지울지, 되돌릴지, 미확인으로 남길지를 이 값으로만 정합니다. */
export type OrderFailureOutcome = 'rejected' | 'notProcessed' | 'unverified';

/**
 * POST /orders 명세가 "주문을 만들지 않았다"고 확정해 문서화한 거절입니다(상태 코드와 함께 확인).
 * 이 코드들은 서버가 주문 생성 전에 검증하다 거절한 경우라 접수 여부가 모호하지 않습니다.
 */
const DOCUMENTED_ORDER_REJECTIONS: Readonly<Record<string, { status: number; message: string }>> = {
  FIRST_PURCHASE_DISCOUNT_UNAVAILABLE: {
    status: 409,
    message: '첫 구매 할인 적용 여부가 바뀌어 주문 금액이 달라졌습니다. 금액을 다시 확인해 주세요.',
  },
  COUPON_NOT_APPLICABLE: {
    status: 409,
    message: '선택한 쿠폰을 사용할 수 없습니다. 쿠폰을 다시 선택해 주세요.',
  },
  COUPON_MINIMUM_ORDER_NOT_MET: {
    status: 409,
    message: '선택한 쿠폰의 최소 주문 금액을 채우지 못했습니다. 쿠폰을 다시 선택해 주세요.',
  },
  COUPON_TARGET_MISMATCH: {
    status: 409,
    message: '선택한 쿠폰을 쓸 수 없는 상품이 있습니다. 쿠폰을 다시 선택해 주세요.',
  },
  COUPON_MEMBER_TARGET_MISMATCH: {
    status: 409,
    message: '회원 유형이 맞지 않아 쓸 수 없는 쿠폰입니다. 쿠폰을 다시 선택해 주세요.',
  },
  COUPON_NOT_COMBINABLE: {
    status: 409,
    message: '선택한 쿠폰은 함께 사용할 수 없습니다. 쿠폰을 다시 선택해 주세요.',
  },
  COUPON_WITH_POINTS_NOT_ALLOWED: {
    status: 409,
    message: '쿠폰과 적립금은 함께 사용할 수 없습니다. 하나만 선택해 주세요.',
  },
  POINTS_INSUFFICIENT: {
    status: 409,
    message: '보유 적립금이 부족합니다. 사용할 적립금을 줄여 주세요.',
  },
  COUPON_TYPE_MISMATCH: {
    status: 400,
    message: '쿠폰 종류가 맞지 않습니다. 상품 쿠폰은 상품에, 주문 쿠폰은 주문에 선택해 주세요.',
  },
  COUPON_NOT_FOUND: {
    status: 404,
    message: '선택한 쿠폰을 찾을 수 없습니다. 쿠폰을 다시 선택해 주세요.',
  },
  POINTS_EXCEED_ORDER: {
    status: 400,
    message: '쿠폰 할인 후 상품 금액보다 많은 적립금을 사용할 수 없습니다.',
  },
};

function findDocumentedRejection(error: unknown) {
  if (!(error instanceof ApiError) || error.serverCode === undefined) return null;
  const rejection = Object.hasOwn(DOCUMENTED_ORDER_REJECTIONS, error.serverCode)
    ? DOCUMENTED_ORDER_REJECTIONS[error.serverCode]
    : undefined;
  // 문서와 다른 상태 코드로 온 같은 코드는 계약 밖이므로 확정 거절로 보지 않습니다.
  return rejection && rejection.status === error.status ? rejection : null;
}

/**
 * 주문 요청 실패를 세 가지로 나눕니다.
 * - rejected: 요청 전 클라이언트 사전 검증 실패(VALIDATION, status 없음)와, 서버가 주문 생성 전 거절했다고 문서화한 쿠폰·적립금·첫 구매 할인 코드.
 *   이 시도의 기록을 지웁니다. 서버 코드는 상태 코드까지 문서와 같을 때만 믿습니다.
 * - notProcessed: 요청 전 실패 전부와 INVALID_CREDENTIALS입니다. 이 시도의 진행 중 표식만 되돌립니다.
 * - unverified: 접수 여부를 알 수 없습니다(문서에 없는 400·422와 401은 백엔드 계약 확인 전까지 미확인으로 둠(보안 재검토 권장),
 *   CONCURRENT_UPDATE 409, 429, 403, 그 밖의 4xx, 네트워크·타임아웃·5xx·응답 형식 오류). 미확인 표식을 남깁니다.
 */
export function classifyOrderFailure(error: unknown, isRequestSent: boolean): OrderFailureOutcome {
  // 요청 전 실패는 오류 코드·상태와 무관하게 처리 전 실패입니다. 코드 판정보다 먼저 봅니다.
  if (!isRequestSent) return 'notProcessed';
  if (error instanceof ApiError) {
    // 클라이언트 사전 검증 실패(요청 전이라 status가 없음)만 확정 거절입니다. 서버가 보낸 VALIDATION은 코드로 따로 봅니다.
    if (error.code === 'VALIDATION' && error.status === undefined) return 'rejected';
    if (error.code === 'INVALID_CREDENTIALS') return 'notProcessed';
    if (findDocumentedRejection(error)) return 'rejected';
  }
  return 'unverified';
}

/** 서버가 금액·쿠폰 상태가 달라졌다고 거절한 경우, 주문서 금액을 서버에서 다시 받아 와야 합니다. */
export function shouldRefreshPreviewAfterFailure(error: unknown): boolean {
  return findDocumentedRejection(error) !== null;
}

/**
 * 미리보기 오류가 문서화된 쿠폰·적립금 코드일 때의 로컬 문구입니다. 서버 message는 쓰지 않습니다.
 * 미리보기 엔드포인트의 상태 코드는 주문 생성과 달라질 수 있어 코드만 보고, 해당하지 않으면 null입니다.
 * 첫 구매 할인 코드는 주문 생성에서만 의미가 있어 제외합니다.
 */
export function getCouponPreviewErrorMessage(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.serverCode === undefined) return null;
  if (error.serverCode === 'FIRST_PURCHASE_DISCOUNT_UNAVAILABLE') return null;
  return Object.hasOwn(DOCUMENTED_ORDER_REJECTIONS, error.serverCode)
    ? (DOCUMENTED_ORDER_REJECTIONS[error.serverCode]?.message ?? null)
    : null;
}

/** 확정 거절 사유를 사용자에게 보여 줄 로컬 문구. 서버 message는 쓰지 않습니다. 해당하지 않으면 null입니다. */
export function getOrderRejectionMessage(error: unknown): string | null {
  return findDocumentedRejection(error)?.message ?? null;
}
