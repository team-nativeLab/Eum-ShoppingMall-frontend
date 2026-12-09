import type {
  AdminSupplier,
  Order,
  OrderStatus,
  PurchaseLine,
  PurchaseOrderStatus,
  PurchaseStage,
  PurchaseSupplierGroup,
  PurchaseWindowState,
} from './types';

/** 발주처에 기한 값이 없을 때 쓰는 마감 기한(일). 목 시드도 같은 값을 씁니다. */
export const DEFAULT_ORDER_DEADLINE_DAYS = 2;
/** 발주처 마감 기한의 허용 최소값(일) */
export const MIN_ORDER_DEADLINE_DAYS = 1;
/** 발주처 마감 기한의 허용 최대값(일) */
export const MAX_ORDER_DEADLINE_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;
/** 발주 관리에 들어오는 주문 상태(결제 완료 이후). paymentPending·canceled는 제외합니다. */
const PURCHASE_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set<OrderStatus>([
  'paid',
  'preparing',
  'shipping',
  'delivered',
]);

/** 발주 집계가 읽는 주문 필드. 구매자 응답 모델과 무관하게 필요한 값만 받습니다. */
export type PurchaseOrderSource = Pick<
  Order,
  'id' | 'orderNumber' | 'orderedAt' | 'status' | 'lines'
>;

/** groupPurchaseLinesBySupplier 입력 */
export interface GroupPurchaseLinesInput {
  orders: readonly PurchaseOrderSource[];
  /**
   * 키 `${orderId}:${lineIndex}` → 발주처 ID(null 가능).
   * 주문 생성 시점의 스냅샷이거나, 스냅샷이 없는 시드 주문은 호출자가 현재 상품의 발주처로 채운 값입니다.
   * 키가 없거나 값이 null이면 '발주처 미지정' 버킷에 들어갑니다.
   */
  lineSupplierIds: ReadonlyMap<string, string | null>;
  /** 발주처 목록. 목록에 없는 발주처 ID를 가진 라인도 미지정 버킷으로 보냅니다. */
  suppliers: readonly AdminSupplier[];
  /** 키 → 발주 전송 시각(ISO). 전송 기록이 있는 라인만 담습니다. */
  sentAtByLineKey: ReadonlyMap<string, string>;
  /** 수집 창 마감 판정에 쓰는 현재 시각 */
  now: Date;
}

/** 주문 라인 키 문자열을 만듭니다. Map 키로만 쓰며 화면에는 그대로 노출하지 않습니다. */
export function buildPurchaseLineKey(orderId: string, lineIndex: number): string {
  return `${orderId}:${lineIndex}`;
}

/** 주문 상태가 발주 관리 대상(결제 완료 이후)인지 판정합니다. */
export function isPurchaseOrderStatus(status: OrderStatus): status is PurchaseOrderStatus {
  return PURCHASE_ORDER_STATUSES.has(status);
}

/**
 * 라인의 발주 단계를 파생합니다.
 * 배송중·완료는 주문 상태에서만 판정하고, 발주 전송 시각은 paid·preparing 주문에서만 쓰입니다.
 * 발주 대상이 아닌 주문 상태면 null을 돌려줍니다.
 */
export function getPurchaseStage(
  orderStatus: OrderStatus,
  sentAt: string | null | undefined,
): PurchaseStage | null {
  if (!isPurchaseOrderStatus(orderStatus)) return null;
  if (orderStatus === 'delivered') return 'delivered';
  if (orderStatus === 'shipping') return 'shipping';
  return sentAt ? 'sent' : 'waiting';
}

/**
 * 발주처별 수집 묶음을 만듭니다. 순수 함수이며 입력을 바꾸지 않습니다.
 * - 목록의 모든 발주처마다 묶음을 만듭니다(수집 대상이 없으면 windowState empty).
 * - 발주처를 알 수 없는 라인이 하나라도 있으면 마지막에 supplierId null 버킷을 붙입니다.
 * - 수집 창: 수집 대상(waiting) 라인 중 가장 이른 주문 시각 + 기한 × 24시간이 마감입니다.
 *   now가 마감 이상이면 닫힌 것으로 보고, 자동 발주 설정이 켜져 있으면 auto_target입니다.
 */
export function groupPurchaseLinesBySupplier(
  input: GroupPurchaseLinesInput,
): PurchaseSupplierGroup[] {
  const supplierIds = new Set(input.suppliers.map((supplier) => supplier.id));
  const linesBySupplierId = new Map<string, PurchaseLine[]>();
  const unassignedLines: PurchaseLine[] = [];

  for (const order of input.orders) {
    const orderStatus = order.status;
    if (!isPurchaseOrderStatus(orderStatus)) continue;
    order.lines.forEach((line, lineIndex) => {
      const lineKey = buildPurchaseLineKey(order.id, lineIndex);
      const sentAt = input.sentAtByLineKey.get(lineKey) ?? null;
      const purchaseStage = getPurchaseStage(orderStatus, sentAt);
      // 발주 대상 상태에서는 항상 단계가 정해집니다.
      if (purchaseStage === null) return;
      const purchaseLine: PurchaseLine = {
        key: { orderId: order.id, lineIndex },
        orderNumber: order.orderNumber,
        orderedAt: order.orderedAt,
        productName: line.productName,
        optionName: line.optionLabel ?? '',
        quantity: line.quantity,
        orderStatus,
        sentAt,
        purchaseStage,
      };
      const supplierId = input.lineSupplierIds.get(lineKey) ?? null;
      if (supplierId === null || !supplierIds.has(supplierId)) {
        unassignedLines.push(purchaseLine);
        return;
      }
      const bucket = linesBySupplierId.get(supplierId) ?? [];
      bucket.push(purchaseLine);
      linesBySupplierId.set(supplierId, bucket);
    });
  }

  const groups = input.suppliers.map((supplier) =>
    buildSupplierGroup({
      supplierId: supplier.id,
      supplierName: supplier.companyName,
      orderDeadlineDays: supplier.orderDeadlineDays ?? DEFAULT_ORDER_DEADLINE_DAYS,
      autoOrderEnabled: supplier.autoOrderEnabled ?? false,
      lines: linesBySupplierId.get(supplier.id) ?? [],
      now: input.now,
    }),
  );
  if (unassignedLines.length > 0) {
    groups.push(
      buildSupplierGroup({
        supplierId: null,
        supplierName: '발주처 미지정',
        orderDeadlineDays: null,
        autoOrderEnabled: false,
        lines: unassignedLines,
        now: input.now,
      }),
    );
  }
  return groups;
}

interface BuildSupplierGroupArgs {
  supplierId: string | null;
  supplierName: string;
  orderDeadlineDays: number | null;
  autoOrderEnabled: boolean;
  lines: PurchaseLine[];
  now: Date;
}

// 한 발주처 묶음의 수집 창 상태와 라인 순서를 정합니다.
function buildSupplierGroup({
  supplierId,
  supplierName,
  orderDeadlineDays,
  autoOrderEnabled,
  lines,
  now,
}: BuildSupplierGroupArgs): PurchaseSupplierGroup {
  const sortedLines = [...lines].sort(comparePurchaseLines);
  const waitingLines = sortedLines.filter((line) => line.purchaseStage === 'waiting');
  const earliestWaitingLine = waitingLines[0];

  if (!earliestWaitingLine) {
    return {
      supplierId,
      supplierName,
      orderDeadlineDays,
      autoOrderEnabled,
      windowStartedAt: null,
      windowClosesAt: null,
      windowState: 'empty',
      lines: sortedLines,
    };
  }

  const windowStartedMs = Date.parse(earliestWaitingLine.orderedAt);
  const windowStartedAt = new Date(windowStartedMs).toISOString();
  // 마감 기한이 없는 미지정 버킷은 마감을 계산하지 않고, 수집 대상이 있으면 waiting으로 둡니다.
  if (orderDeadlineDays === null) {
    return {
      supplierId,
      supplierName,
      orderDeadlineDays,
      autoOrderEnabled,
      windowStartedAt,
      windowClosesAt: null,
      windowState: 'waiting',
      lines: sortedLines,
    };
  }

  const windowClosesMs = windowStartedMs + orderDeadlineDays * DAY_MS;
  const windowState: PurchaseWindowState = resolveWindowState({
    isClosed: now.getTime() >= windowClosesMs,
    autoOrderEnabled,
  });
  return {
    supplierId,
    supplierName,
    orderDeadlineDays,
    autoOrderEnabled,
    windowStartedAt,
    windowClosesAt: new Date(windowClosesMs).toISOString(),
    windowState,
    lines: sortedLines,
  };
}

// 마감 전이면 waiting, 마감 후에는 자동 발주 설정에 따라 auto_target 또는 closed입니다.
function resolveWindowState({
  isClosed,
  autoOrderEnabled,
}: {
  isClosed: boolean;
  autoOrderEnabled: boolean;
}): PurchaseWindowState {
  if (!isClosed) return 'waiting';
  return autoOrderEnabled ? 'auto_target' : 'closed';
}

// 주문 시각(오래된 순), 같은 시각이면 주문번호와 라인 순서로 안정적으로 정렬합니다.
function comparePurchaseLines(left: PurchaseLine, right: PurchaseLine): number {
  const timeDifference = Date.parse(left.orderedAt) - Date.parse(right.orderedAt);
  if (timeDifference !== 0) return timeDifference;
  if (left.orderNumber !== right.orderNumber) {
    return left.orderNumber < right.orderNumber ? -1 : 1;
  }
  return left.key.lineIndex - right.key.lineIndex;
}
