/** 적립금 조정 방향 라벨. 색만으로 구분하지 않도록 텍스트로 함께 씁니다. */
export type PointDirectionLabel = '지급' | '차감';

export type PointAdjustmentField = 'memberId' | 'amount' | 'reason';
export type PointAdjustmentFieldErrors = Partial<Record<PointAdjustmentField, string>>;

export interface PointAdjustmentDraftInput {
  memberId: string;
  direction: 'add' | 'subtract';
  amount: string;
  reason: string;
}

const POINT_ADJUSTMENT_MAX_AMOUNT = 1_000_000_000;

/** 부호는 금액 앞에, 통화 기호는 항상 ₩로 둡니다. 예: +₩3,000, -₩2,000, ₩0 */
export function formatSignedPointAmount(amount: number): string {
  const sign = amount < 0 ? '-' : amount > 0 ? '+' : '';
  return `${sign}₩${new Intl.NumberFormat('ko-KR').format(Math.abs(amount))}`;
}

/** 음수 금액은 차감, 그 밖은 지급으로 표시합니다. */
export function getPointDirectionLabel(amount: number): PointDirectionLabel {
  return amount < 0 ? '차감' : '지급';
}

/** 회원 ID는 API에 보낼 수 있는 1 이상의 안전한 정수여야 합니다. */
export function getMemberIdError(rawValue: string): string | null {
  const value = rawValue.trim();
  if (!value) return '회원 ID를 입력해 주세요.';
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) <= 0) {
    return '회원 ID는 1 이상의 안전한 정수로 입력해 주세요.';
  }
  return null;
}

/**
 * 조정 금액은 양수만 입력합니다. 차감은 조정 방향에서 고르므로 음수를 직접 쓰면 거부합니다.
 */
export function getAdjustmentAmountError(rawValue: string): string | null {
  const value = rawValue.trim();
  if (!value) return '지급 또는 차감할 금액을 입력해 주세요.';
  if (value.startsWith('-')) {
    return '음수는 직접 입력하지 않습니다. 조정 방향에서 차감을 고르고 양수 금액을 입력해 주세요.';
  }
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > POINT_ADJUSTMENT_MAX_AMOUNT) {
    return '적립금 조정 금액은 1원부터 10억 원까지 정수로 입력해 주세요.';
  }
  return null;
}

/** 입력 오류를 필드별로 모으고, 화면 상단 요약에 쓸 첫 번째 메시지를 함께 돌려줍니다. */
export function validatePointAdjustmentDraft(draft: PointAdjustmentDraftInput): {
  fieldErrors: PointAdjustmentFieldErrors;
  firstMessage: string | null;
} {
  const fieldErrors: PointAdjustmentFieldErrors = {};
  const memberIdError = getMemberIdError(draft.memberId);
  if (memberIdError) fieldErrors.memberId = memberIdError;
  const amountError = getAdjustmentAmountError(draft.amount);
  if (amountError) fieldErrors.amount = amountError;
  if (!draft.reason.trim()) fieldErrors.reason = '관리자 전용 조정 사유를 입력해 주세요.';
  return {
    fieldErrors,
    firstMessage: fieldErrors.memberId ?? fieldErrors.amount ?? fieldErrors.reason ?? null,
  };
}

/** 조회 입력: 빈 값은 전체 내역 버튼을 안내하고, 나머지는 회원 ID 규칙을 따릅니다. */
export function getMemberFilterError(rawValue: string): string | null {
  if (!rawValue.trim()) {
    return '회원 ID를 입력하거나, 전체 내역은 "전체 내역" 버튼으로 확인해 주세요.';
  }
  return getMemberIdError(rawValue);
}
