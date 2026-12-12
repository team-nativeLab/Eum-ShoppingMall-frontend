import { ApiError } from '@eum/api/errors';
import type { PurchaseMarkSentResult, PurchaseSkipReason } from '@eum/api/shop-api';
import type {
  PurchaseLine,
  PurchaseLineKey,
  PurchaseOrderStatus,
  PurchaseStage,
  PurchaseSupplierGroup,
  PurchaseWindowState,
} from '@eum/api/types';

/** 발주 관리 화면에서 쓰는 순수 표시·검증 로직입니다. 서버 묶음과 응답을 그대로 해석하며 값을 추정하지 않습니다. */

/** 발주처 미지정 묶음의 선택 상태 키(supplierId가 null이면 이 값을 씁니다). */
export const UNASSIGNED_PURCHASE_GROUP_KEY = '__unassigned__';

export const PURCHASE_WINDOW_STATE_LABELS: Record<PurchaseWindowState, string> = {
  waiting: '수집 중',
  closed: '마감',
  auto_target: '자동 발주 대상',
  empty: '대상 없음',
};

export const PURCHASE_STAGE_LABELS: Record<PurchaseStage, string> = {
  waiting: '발주 대기',
  sent: '발주 전송됨',
  shipping: '배송중',
  delivered: '배송 완료',
};

export const PURCHASE_ORDER_STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  paid: '결제 완료',
  preparing: '상품 준비중',
  shipping: '배송중',
  delivered: '배송 완료',
};

export const SHIPMENT_FIELD_MAX_LENGTH = 50;

/** 발주 전송 한 번에 보낼 수 있는 라인 수 상한(서버 계약 maxItems 500). */
export const PURCHASE_MARK_SENT_MAX_LINE_KEYS = 500;
export const SELECTION_LIMIT_MESSAGE = `발주 전송은 한 번에 ${PURCHASE_MARK_SENT_MAX_LINE_KEYS}개까지 선택할 수 있습니다. 선택을 줄인 뒤 다시 시도해 주세요.`;

export function isSelectionAtLimit(selectedCount: number): boolean {
  return selectedCount >= PURCHASE_MARK_SENT_MAX_LINE_KEYS;
}

/** 발주처 묶음 패널의 DOM id. 전송 뒤 포커스를 같은 묶음 제목으로 되돌릴 때 씁니다. */
export function getPurchaseGroupDomId(groupKey: string): string {
  return `purchase-group-${groupKey}`;
}

/**
 * 주문 처리 버튼을 한 번만 보여 줄 라인 키 집합입니다. 결제 완료 주문은 발주 대기 라인에,
 * 그 외 상태는 화면에서 처음 등장한 라인에 둡니다. 주문 품목이 여러 발주처에 걸쳐도 한 번만 표시합니다.
 */
export function findOrderActionLineKeyIds(groups: readonly PurchaseSupplierGroup[]): Set<string> {
  const actionLinesByOrderId = new Map<string, PurchaseLine>();
  const actionLineKeyIds = new Set<string>();
  for (const group of groups) {
    for (const line of group.lines) {
      const orderId = line.key.orderId;
      const existingLine = actionLinesByOrderId.get(orderId);
      if (!existingLine) {
        actionLinesByOrderId.set(orderId, line);
        continue;
      }
      if (
        existingLine.orderStatus === 'paid' &&
        existingLine.purchaseStage !== 'waiting' &&
        line.orderStatus === 'paid' &&
        line.purchaseStage === 'waiting'
      ) {
        actionLinesByOrderId.set(orderId, line);
      }
    }
  }
  for (const line of actionLinesByOrderId.values()) {
    if (line.orderStatus === 'paid' && line.purchaseStage !== 'waiting') continue;
    actionLineKeyIds.add(buildPurchaseLineKeyId(line.key));
  }
  return actionLineKeyIds;
}

const PURCHASE_SKIP_REASON_MESSAGES: Record<PurchaseSkipReason, string> = {
  ALREADY_SENT: '이미 발주 전송된 품목입니다.',
  NOT_WAITING: '상품 준비중·결제 완료 상태가 아니거나 취소된 품목이라 전송하지 않았습니다.',
  SUPPLIER_UNASSIGNED: '발주처가 지정되지 않은 품목입니다.',
  SUPPLIER_MISMATCH:
    '선택한 발주처의 품목이 아니어서 전송하지 않았습니다. 새로고침 후 다시 확인해 주세요.',
  NOT_FOUND: '주문 또는 품목을 찾을 수 없습니다.',
};

/** 주문 상태별로 화면이 열어 주는 주문 처리 동작입니다. 전이 외의 변경은 만들지 않습니다. */
export type PurchaseOrderAction =
  | { kind: 'prepare'; label: '상품 준비중으로 변경' }
  | { kind: 'shipment'; label: '배송 시작(송장 등록)' }
  | { kind: 'deliver'; label: '배송 완료로 변경' };

export function getPurchaseOrderAction(status: PurchaseOrderStatus): PurchaseOrderAction | null {
  if (status === 'paid') return { kind: 'prepare', label: '상품 준비중으로 변경' };
  if (status === 'preparing') return { kind: 'shipment', label: '배송 시작(송장 등록)' };
  if (status === 'shipping') return { kind: 'deliver', label: '배송 완료로 변경' };
  return null;
}

export function getPurchaseGroupKey(group: PurchaseSupplierGroup): string {
  return group.supplierId ?? UNASSIGNED_PURCHASE_GROUP_KEY;
}

/** 라인 키 문자열. 화면 선택 상태에만 쓰며 사용자에게 보여 주지 않습니다. */
export function buildPurchaseLineKeyId(key: PurchaseLineKey): string {
  return `${key.orderId}:${key.lineIndex}`;
}

export function isPurchaseLineSelectable(line: PurchaseLine): boolean {
  return line.purchaseStage === 'waiting';
}

/** 선택 상태 중 지금도 전송 가능한(waiting) 라인만 골라 돌려줍니다. 재조회로 바뀐 라인은 자동으로 빠집니다. */
export function getSelectedPurchaseLines(
  group: PurchaseSupplierGroup,
  selectedLineKeyIds: ReadonlySet<string>,
): PurchaseLine[] {
  return group.lines.filter(
    (line) =>
      isPurchaseLineSelectable(line) && selectedLineKeyIds.has(buildPurchaseLineKeyId(line.key)),
  );
}

export function formatOrderDeadlineDays(orderDeadlineDays: number | null): string {
  return orderDeadlineDays === null ? '—' : `${orderDeadlineDays}일`;
}

/** 전송 확인 모달과 건너뜀 안내에 쓰는 라인 설명입니다. */
export function describePurchaseLine(
  line: Pick<PurchaseLine, 'orderNumber' | 'productName' | 'optionName'>,
): string {
  const optionSuffix = line.optionName ? ` (${line.optionName})` : '';
  return `주문 ${line.orderNumber} · ${line.productName}${optionSuffix}`;
}

/** 서버 묶음에서 라인 키별 설명을 찾을 수 있는 맵을 만듭니다. */
export function buildPurchaseLineDescriptionMap(
  groups: readonly PurchaseSupplierGroup[],
): ReadonlyMap<string, string> {
  const descriptions = new Map<string, string>();
  for (const group of groups) {
    for (const line of group.lines) {
      descriptions.set(buildPurchaseLineKeyId(line.key), describePurchaseLine(line));
    }
  }
  return descriptions;
}

export interface PurchaseNotice {
  message: string;
  skippedItems: readonly { key: string; label: string; reason: string }[];
}

/** 발주 전송 응답을 사용자 안내로 바꿉니다. 건너뜀은 사유별 문구로 보여 줍니다. */
export function buildMarkSentNotice(
  response: PurchaseMarkSentResponseLike,
  describeLine: (lineKeyId: string) => string | undefined,
): PurchaseNotice {
  const skippedItems = response.skippedLines.map((skipped) => {
    const lineKeyId = buildPurchaseLineKeyId(skipped.key);
    return {
      key: lineKeyId,
      label: describeLine(lineKeyId) ?? '선택한 품목',
      reason: PURCHASE_SKIP_REASON_MESSAGES[skipped.reason],
    };
  });
  const message =
    response.updated > 0
      ? `${response.updated}건을 발주 전송 완료로 기록했습니다.`
      : '새로 기록된 품목이 없습니다.';
  return { message, skippedItems };
}

/** buildMarkSentNotice가 읽는 응답 모양(PurchaseMarkSentResult의 부분). */
export type PurchaseMarkSentResponseLike = Pick<PurchaseMarkSentResult, 'updated' | 'skippedLines'>;

export interface ShipmentFormValues {
  courier: string;
  trackingNumber: string;
}

export type ShipmentFormErrors = Partial<Record<keyof ShipmentFormValues, string>>;

/** 송장 입력 검증. 공백만 입력하면 빈 값으로 보고, 길이는 trim 뒤 기준입니다. */
export function validateShipmentForm(values: ShipmentFormValues): ShipmentFormErrors {
  const errors: ShipmentFormErrors = {};
  const courier = values.courier.trim();
  const trackingNumber = values.trackingNumber.trim();
  if (courier === '') errors.courier = '택배사를 입력해 주세요.';
  else if (courier.length > SHIPMENT_FIELD_MAX_LENGTH)
    errors.courier = `택배사는 ${SHIPMENT_FIELD_MAX_LENGTH}자 이하로 입력해 주세요.`;
  if (trackingNumber === '') errors.trackingNumber = '송장번호를 입력해 주세요.';
  else if (trackingNumber.length > SHIPMENT_FIELD_MAX_LENGTH)
    errors.trackingNumber = `송장번호는 ${SHIPMENT_FIELD_MAX_LENGTH}자 이하로 입력해 주세요.`;
  return errors;
}

export function hasShipmentFormErrors(errors: ShipmentFormErrors): boolean {
  return Object.keys(errors).length > 0;
}

function readServerCode(error: unknown): string | undefined {
  return error instanceof ApiError ? error.serverCode : undefined;
}

export function isInvoiceRequiredError(error: unknown): boolean {
  return readServerCode(error) === 'INVOICE_REQUIRED';
}

/** 주문 상태·송장 변경 실패를 사용자 문구로 바꿉니다. 내부 endpoint 이름은 넣지 않습니다. */
export function getOrderUpdateErrorMessage(error: unknown): string {
  switch (readServerCode(error)) {
    case 'ORDER_CANCEL_CLAIM_PENDING':
      return '취소 신청 처리 중인 주문은 배송 시작할 수 없습니다. 취소를 먼저 완료하거나 거절해 주세요.';
    case 'INVALID_ORDER_STATUS':
      return '현재 주문 상태에서는 변경할 수 없습니다. 새로고침 후 다시 확인해 주세요.';
    case 'INVOICE_REQUIRED':
      return '택배사와 송장번호를 모두 입력해 주세요.';
    default:
      return '주문 상태를 변경하지 못했습니다. 잠시 후 다시 시도해 주세요.';
  }
}

export function getMarkSentErrorMessage(error: unknown): string {
  if (readServerCode(error) === 'SUPPLIER_NOT_FOUND') {
    return '발주처 정보를 찾을 수 없습니다. 새로고침 후 다시 시도해 주세요.';
  }
  return '발주 전송 완료 처리를 하지 못했습니다. 목록을 새로고침한 뒤 다시 확인해 주세요.';
}
