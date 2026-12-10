import type { AdminOrderApiStatus } from '@eum/api/types';

export type AdminOrderUpdateTarget = 'preparing' | 'shipping' | 'delivered';

/** 한 번에 진행할 수 있는 다음 상태 변경 단계입니다. */
export interface AdminOrderStatusStep {
  status: AdminOrderUpdateTarget;
  label: string;
  /** true면 같은 요청에 택배사·송장번호를 함께 보내야 합니다(서버 INVOICE_REQUIRED 규칙). */
  needsInvoice: boolean;
}

/**
 * 서버 전이표(PAID→PREPARING→SHIPPED→DELIVERED)만 담습니다. 건너뛰기·되돌리기·취소 전이는 넣지 않으므로
 * 여기에 없는 현재 상태에서는 상태 변경 버튼을 만들지 않습니다.
 */
const ORDER_STATUS_STEP_TABLE: Partial<Record<AdminOrderApiStatus, AdminOrderStatusStep>> = {
  PAID: { status: 'preparing', label: '상품 준비중으로 변경', needsInvoice: false },
  PREPARING: { status: 'shipping', label: '배송중으로 변경', needsInvoice: true },
  SHIPPED: { status: 'delivered', label: '배송완료로 변경', needsInvoice: false },
};

/** 현재 주문 상태에서 화면이 진행할 수 있는 다음 단계를 돌려줍니다. 없으면 undefined입니다. */
export function getNextOrderStatusStep(
  currentStatus: AdminOrderApiStatus | null | undefined,
): AdminOrderStatusStep | undefined {
  if (currentStatus === null || currentStatus === undefined) return undefined;
  // 상속된 키(constructor, __proto__ 등)가 단계로 잡히지 않도록 자기 키만 봅니다.
  if (!Object.hasOwn(ORDER_STATUS_STEP_TABLE, currentStatus)) return undefined;
  return ORDER_STATUS_STEP_TABLE[currentStatus];
}

/**
 * 주문 취소 버튼을 활성화하는 상태(확정 기준). 주문 상세와 클레임 화면이 이 목록을 함께 씁니다.
 * 배송 이후 상태는 포함하지 않습니다.
 */
export const CANCELABLE_ORDER_STATUSES: readonly AdminOrderApiStatus[] = [
  'WAITING_DEPOSIT',
  'PAID',
  'PREPARING',
];

/** 주문 상태가 취소 가능 단계인지 판정합니다. 값이 없으면 false입니다. */
export function isCancelableOrderStatus(status: string | null | undefined): boolean {
  if (status === null || status === undefined) return false;
  return CANCELABLE_ORDER_STATUSES.some((cancelable) => cancelable === status);
}

/** 현재 상태에서 목표 상태로 바꾸는 것이 전이표에 있는지 판정합니다. */
export function isAllowedOrderStatusTransition(
  currentStatus: AdminOrderApiStatus | null | undefined,
  target: AdminOrderUpdateTarget,
): boolean {
  return getNextOrderStatusStep(currentStatus)?.status === target;
}
