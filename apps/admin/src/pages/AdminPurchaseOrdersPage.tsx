import { useId, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@eum/api/query-keys';
import type {
  PurchaseLine,
  PurchaseLineKey,
  PurchaseStage,
  PurchaseSupplierGroup,
  PurchaseWindowState,
} from '@eum/api/types';
import { Badge, type BadgeTone } from '@eum/ui/components/Badge';
import { Button } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { Modal } from '@eum/ui/components/Modal';
import { TextField } from '@eum/ui/components/TextField';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminStatusBadge,
  AdminTabs,
  adminPanelClassName,
  formatAdminDateTime,
  type AdminTabOption,
} from '@/components/AdminUI';
import { getAdminMutationErrorMessage } from '@/lib/admin-api-message';
import { getAdminApiConfig } from '@/lib/api-config';
import { getShopApi } from '@/lib/shop-api';

const PURCHASE_STAGE_PRESENTATION: Record<PurchaseStage, { label: string; tone: BadgeTone }> = {
  waiting: { label: '대기', tone: 'warning' },
  sent: { label: '발주 전송 완료', tone: 'outline' },
  shipping: { label: '배송중', tone: 'outline' },
  delivered: { label: '완료', tone: 'success' },
};

/** waiting은 마감 시각을 붙여 따로 만들기 때문에 여기서 뺍니다. */
const WINDOW_STATE_PRESENTATION: Record<
  Exclude<PurchaseWindowState, 'waiting'>,
  { label: string; tone: BadgeTone }
> = {
  closed: { label: '수집 마감', tone: 'neutral' },
  auto_target: { label: '자동 발주 대상 (발송은 하지 않음)', tone: 'dark' },
  empty: { label: '발주 대기 주문 없음', tone: 'neutral' },
};

/** 발주처 탭에서 발주처 미지정 묶음을 고르는 값. 발주처 ID와 겹치지 않는 문자열입니다. */
const UNASSIGNED_SUPPLIER_FILTER = '__unassigned__';
const ALL_SUPPLIER_FILTER = 'all';
const MOCK_DATA_NOTICE = '목 데이터입니다. 새로고침하면 발주 전송 기록이 초기화됩니다.';
const REAL_MODE_NOTICE = '발주 관리 기능은 서버 연결 후 사용할 수 있습니다.';
const MOCK_SEND_NOTICE = '목 상태만 바꿉니다. 실제 이메일·팩스·택배 발송은 하지 않습니다.';
const SHIPMENT_NOTICE =
  '목 상태만 바꿉니다. 주문 상태를 배송중으로 바꾸며 실제 택배 등록은 하지 않습니다.';
const SHIPMENT_CARRIER_MAX_CHARACTERS = 30;
const SHIPMENT_TRACKING_NUMBER_MAX_CHARACTERS = 30;
const CARRIER_TOO_LONG_ERROR = `택배사명은 ${SHIPMENT_CARRIER_MAX_CHARACTERS}자 이하로 입력해 주세요`;
const TRACKING_NUMBER_TOO_LONG_ERROR = `송장번호는 ${SHIPMENT_TRACKING_NUMBER_MAX_CHARACTERS}자 이하로 입력해 주세요`;
const OTHER_SUPPLIER_BLOCK_REASON = '다른 발주처 상품이 함께 있어 주문 상세에서 처리해 주세요';
const HIDDEN_LINE_BLOCK_REASON =
  '같은 주문에 검색이나 필터로 가린 라인이 있어 배송 처리할 수 없습니다';
const AUTO_TARGET_SEND_NOTICE = '자동 발주 대상 (발송은 하지 않음) 묶음입니다. 목 상태만 바꿉니다.';
const WAITING_LINE_BLOCK_REASON =
  '같은 주문에 발주 전송 전 라인이 남아 있어 발주 전송 처리 후 배송 처리해 주세요';
/**
 * 데이터 모델상 발주 전송 완료 라인과 배송중·완료 라인은 같은 주문에 함께 있지 않지만,
 * 배송 처리 조건(주문의 모든 라인이 sent)을 코드에서도 빠짐없이 막기 위한 사유입니다.
 */
const SHIPPED_LINE_BLOCK_REASON = '배송중·완료 라인이 함께 있어 주문 상세에서 처리해 주세요';
const UNASSIGNED_WAITING_NOTICE_SUFFIX =
  '은 발주처가 없어 발주 전송할 수 없으므로 건너뜁니다. 발주처를 지정한 뒤 처리해 주세요.';

/** 브라우저 시간대에 따라 마감 날짜가 바뀌지 않도록 한국 시간으로 고정합니다. */
const KOREA_DEADLINE_PARTS_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function formatDeadlineInKorea(isoValue: string): string {
  const deadline = new Date(isoValue);
  if (Number.isNaN(deadline.getTime())) return '마감 시각 확인 불가';
  const parts = KOREA_DEADLINE_PARTS_FORMATTER.formatToParts(deadline);
  const partValue = (partType: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === partType)?.value ?? '';
  return `${partValue('year')}-${partValue('month')}-${partValue('day')} ${partValue('hour')}:${partValue('minute')}`;
}

/** 발주처 묶음의 수집 창 배지. 미지정 묶음은 마감 문구 대신 '마감 없음'을 씁니다. */
function getWindowBadge(group: PurchaseSupplierGroup): { label: string; tone: BadgeTone } {
  if (group.supplierId === null) return { label: '마감 없음', tone: 'neutral' };
  if (group.windowState === 'waiting') {
    return {
      label: group.windowClosesAt
        ? `마감 ${formatDeadlineInKorea(group.windowClosesAt)}까지 수집 중`
        : '수집 중',
      tone: 'warning',
    };
  }
  return WINDOW_STATE_PRESENTATION[group.windowState];
}

function getSupplierSettingSummary(group: PurchaseSupplierGroup): string {
  const deadlineText =
    group.orderDeadlineDays === null ? '기한 미설정' : `기한 ${group.orderDeadlineDays}일`;
  return `${deadlineText} · 자동 발주 ${group.autoOrderEnabled ? '켜짐' : '꺼짐'}`;
}

function getSupplierFilterValue(group: PurchaseSupplierGroup): string {
  return group.supplierId ?? UNASSIGNED_SUPPLIER_FILTER;
}

function getLineSelectionKey(lineKey: PurchaseLineKey): string {
  return `${lineKey.orderId}:${lineKey.lineIndex}`;
}

function isWaitingLine(line: PurchaseLine): boolean {
  return line.purchaseStage === 'waiting';
}

/** 배송중·완료 라인은 발주 관리의 일괄 처리 대상이 아니므로 건너뜁니다. */
function isSkippedStage(stage: PurchaseStage): boolean {
  return stage === 'shipping' || stage === 'delivered';
}

function matchesSearchKeyword(line: PurchaseLine, normalizedKeyword: string): boolean {
  if (normalizedKeyword === '') return true;
  return (
    line.orderNumber.toLowerCase().includes(normalizedKeyword) ||
    line.productName.toLowerCase().includes(normalizedKeyword)
  );
}

function getVisibleLines(group: PurchaseSupplierGroup, normalizedKeyword: string): PurchaseLine[] {
  return group.lines.filter((line) => matchesSearchKeyword(line, normalizedKeyword));
}

function getVisibleWaitingLines(
  group: PurchaseSupplierGroup,
  normalizedKeyword: string,
): PurchaseLine[] {
  return getVisibleLines(group, normalizedKeyword).filter(isWaitingLine);
}

interface VisibleLineEntry {
  group: PurchaseSupplierGroup;
  line: PurchaseLine;
  lineSelectionKey: string;
}

interface PendingSupplierBatch {
  supplierId: string;
  supplierName: string;
  lineKeys: PurchaseLineKey[];
  /** 자동 발주 대상은 발송되지 않는다는 점을 확인 모달에서 다시 알려야 해서 따로 둡니다. */
  isAutoTarget: boolean;
}

interface PendingBatch {
  batches: PendingSupplierBatch[];
}

function isAutoTargetGroup(group: PurchaseSupplierGroup): boolean {
  return group.windowState === 'auto_target';
}

/** 발주처 미지정 라인은 보낼 발주처가 없어서 묶음에서 뺍니다. */
function buildSupplierSendBatches(entries: readonly VisibleLineEntry[]): PendingSupplierBatch[] {
  const batchesBySupplier = new Map<string, PendingSupplierBatch>();
  for (const { group, line } of entries) {
    if (group.supplierId === null) continue;
    const existingBatch = batchesBySupplier.get(group.supplierId);
    if (existingBatch) {
      existingBatch.lineKeys.push(line.key);
    } else {
      batchesBySupplier.set(group.supplierId, {
        supplierId: group.supplierId,
        supplierName: group.supplierName,
        lineKeys: [line.key],
        isAutoTarget: isAutoTargetGroup(group),
      });
    }
  }
  return [...batchesBySupplier.values()];
}

/**
 * 주문 하나의 전체 라인 기준 상태입니다. 검색·발주처 탭과 무관하게 전체 묶음에서 모읍니다.
 * 배송 처리는 주문 단위로 일어나므로 판정도 주문의 모든 라인을 기준으로 합니다.
 */
interface OrderPurchaseIndexEntry {
  orderNumber: string;
  productNames: string[];
  /** 주문이 걸쳐 있는 발주처 묶음 키(발주처 미지정 포함). 2개 이상이면 다른 발주처가 섞인 주문입니다. */
  groupKeys: Set<string>;
  /** 주문의 전체 라인 수입니다. 화면에 보이는 라인 수와 비교해 가려진 라인을 찾습니다. */
  lineCount: number;
  hasWaitingLine: boolean;
  hasSkippedStageLine: boolean;
}

function buildOrderPurchaseIndex(
  groups: readonly PurchaseSupplierGroup[],
): Map<string, OrderPurchaseIndexEntry> {
  const index = new Map<string, OrderPurchaseIndexEntry>();
  for (const group of groups) {
    const groupKey = getSupplierFilterValue(group);
    for (const line of group.lines) {
      const current = index.get(line.key.orderId) ?? {
        orderNumber: line.orderNumber,
        productNames: [],
        groupKeys: new Set<string>(),
        lineCount: 0,
        hasWaitingLine: false,
        hasSkippedStageLine: false,
      };
      current.groupKeys.add(groupKey);
      current.productNames.push(line.productName);
      current.lineCount += 1;
      if (isWaitingLine(line)) current.hasWaitingLine = true;
      if (isSkippedStage(line.purchaseStage)) current.hasSkippedStageLine = true;
      index.set(line.key.orderId, current);
    }
  }
  return index;
}

interface ShipmentTargetOrder {
  orderId: string;
  orderNumber: string;
  productSummary: string;
}

interface BlockedShipmentOrder {
  orderNumber: string;
  reason: string;
}

/**
 * 주문이 배송 처리 대상이 아닌 사유를 돌려줍니다. 대상이면 null입니다.
 * 순서는 사유가 하나만 보이도록 정한 것입니다(발주처 → 가려진 라인 → 대기 → 배송중·완료).
 */
function getShipmentBlockReason(
  orderInfo: OrderPurchaseIndexEntry | undefined,
  visibleLineCount: number,
): string | null {
  if (!orderInfo || orderInfo.groupKeys.size > 1) return OTHER_SUPPLIER_BLOCK_REASON;
  if (visibleLineCount < orderInfo.lineCount) return HIDDEN_LINE_BLOCK_REASON;
  if (orderInfo.hasWaitingLine) return WAITING_LINE_BLOCK_REASON;
  if (orderInfo.hasSkippedStageLine) return SHIPPED_LINE_BLOCK_REASON;
  return null;
}

/**
 * 선택한 화면 라인으로 처리할 주문을 고르고, 배송 처리 대상은 주문의 모든 라인이 발주 전송 완료(sent)이면서
 * 화면에 모두 보이는 주문뿐입니다. 검색으로 가린 라인은 주문 상태에 포함되므로 주문 전체를 막습니다.
 * 취소 주문은 발주 관리 응답에 없어 여기서 따로 거르지 않습니다.
 */
function buildShipmentPlan(
  selectedEntries: readonly VisibleLineEntry[],
  visibleEntries: readonly VisibleLineEntry[],
  orderIndex: ReadonlyMap<string, OrderPurchaseIndexEntry>,
): { targets: ShipmentTargetOrder[]; blocked: BlockedShipmentOrder[] } {
  const visibleLineCountByOrder = new Map<string, number>();
  for (const { line } of visibleEntries) {
    visibleLineCountByOrder.set(
      line.key.orderId,
      (visibleLineCountByOrder.get(line.key.orderId) ?? 0) + 1,
    );
  }
  const candidateOrderNumbers = new Map<string, string>();
  for (const { line } of selectedEntries) {
    if (line.purchaseStage !== 'sent') continue;
    if (candidateOrderNumbers.has(line.key.orderId)) continue;
    candidateOrderNumbers.set(line.key.orderId, line.orderNumber);
  }

  const targets: ShipmentTargetOrder[] = [];
  const blocked: BlockedShipmentOrder[] = [];
  candidateOrderNumbers.forEach((orderNumber, orderId) => {
    const orderInfo = orderIndex.get(orderId);
    const blockReason = getShipmentBlockReason(
      orderInfo,
      visibleLineCountByOrder.get(orderId) ?? 0,
    );
    if (!orderInfo || blockReason) {
      blocked.push({ orderNumber, reason: blockReason ?? OTHER_SUPPLIER_BLOCK_REASON });
      return;
    }
    targets.push({
      orderId,
      orderNumber: orderInfo.orderNumber,
      // 주문 전체를 처리하므로 요약도 선택 라인이 아니라 주문의 모든 라인 상품명을 씁니다.
      productSummary: orderInfo.productNames.join(', '),
    });
  });
  return { targets, blocked };
}

interface ShipmentRow extends ShipmentTargetOrder {
  carrier: string;
  trackingNumber: string;
}

interface ShipmentFailure {
  orderNumber: string;
  message: string;
}

interface ShipmentDraft {
  rows: ShipmentRow[];
  failures: ShipmentFailure[];
  /** 요청 전체가 실패했을 때(주문 행 단위가 아닌) 모달 안에 남기는 오류입니다. 입력값은 그대로 둡니다. */
  formError: string | null;
}

function isShipmentFieldTooLong(value: string, maxCharacters: number): boolean {
  return value.trim().length > maxCharacters;
}

function getCarrierErrorMessage(carrier: string): string | undefined {
  return isShipmentFieldTooLong(carrier, SHIPMENT_CARRIER_MAX_CHARACTERS)
    ? CARRIER_TOO_LONG_ERROR
    : undefined;
}

function getTrackingNumberErrorMessage(trackingNumber: string): string | undefined {
  return isShipmentFieldTooLong(trackingNumber, SHIPMENT_TRACKING_NUMBER_MAX_CHARACTERS)
    ? TRACKING_NUMBER_TOO_LONG_ERROR
    : undefined;
}

function isShipmentRowComplete(row: ShipmentRow): boolean {
  return (
    row.carrier.trim() !== '' &&
    row.trackingNumber.trim() !== '' &&
    getCarrierErrorMessage(row.carrier) === undefined &&
    getTrackingNumberErrorMessage(row.trackingNumber) === undefined
  );
}

function removeSelectionKeys(
  currentKeys: ReadonlySet<string>,
  keysToRemove: ReadonlySet<string>,
): ReadonlySet<string> {
  return new Set([...currentKeys].filter((key) => !keysToRemove.has(key)));
}

type SubmitOutcome =
  | { kind: 'send'; updated: number; skipped: number; failureMessages: string[] }
  | { kind: 'shipment'; shippedCount: number; failureCount: number }
  | { kind: 'error'; message: string };

function renderSubmitOutcome(outcome: SubmitOutcome): ReactNode {
  if (outcome.kind === 'error') {
    return <AdminNotice tone="error">{outcome.message}</AdminNotice>;
  }
  if (outcome.kind === 'shipment') {
    if (outcome.shippedCount === 0) {
      return (
        <AdminNotice tone="warning">저장한 주문이 없습니다. 아래 사유를 확인해 주세요.</AdminNotice>
      );
    }
    return (
      <>
        <AdminNotice tone="info">
          {`${outcome.shippedCount}건 주문을 배송중으로 목 API에 저장했습니다. 목 상태만 바뀌었으며 실제 택배 등록은 하지 않았습니다.`}
        </AdminNotice>
        {outcome.failureCount > 0 ? (
          <AdminNotice tone="warning">
            {`${outcome.failureCount}건은 저장하지 못했습니다. 배송 처리 창에서 사유를 확인해 주세요.`}
          </AdminNotice>
        ) : null}
      </>
    );
  }
  return (
    <>
      <AdminNotice tone="info">
        {`${outcome.updated}건을 발주 전송 처리했습니다. ${outcome.skipped}건은 이미 처리되어 건너뛰었습니다. 목 상태만 바뀌었으며 실제 이메일·팩스는 발송되지 않았습니다.`}
      </AdminNotice>
      {outcome.failureMessages.length > 0 ? (
        <AdminNotice tone="warning">
          {`일부 발주처는 전송 처리하지 못했습니다. ${outcome.failureMessages.join(' ')}`}
        </AdminNotice>
      ) : null}
    </>
  );
}

interface PurchaseSupplierSectionProps {
  group: PurchaseSupplierGroup;
  normalizedKeyword: string;
  selectedLineSelectionKeys: ReadonlySet<string>;
  isSubmitting: boolean;
  onToggleLine: (lineSelectionKey: string, isChecked: boolean) => void;
  onRequestBatch: (group: PurchaseSupplierGroup) => void;
}

function PurchaseSupplierSection({
  group,
  normalizedKeyword,
  selectedLineSelectionKeys,
  isSubmitting,
  onToggleLine,
  onRequestBatch,
}: PurchaseSupplierSectionProps) {
  const headingId = useId();
  const isUnassigned = group.supplierId === null;
  const visibleLines = getVisibleLines(group, normalizedKeyword);
  const waitingLineCount = visibleLines.filter(isWaitingLine).length;
  const windowBadge = getWindowBadge(group);

  return (
    <section aria-labelledby={headingId} className={`${adminPanelClassName} mb-16`}>
      <header className="flex flex-wrap items-start justify-between gap-16 px-24 pt-24">
        <div className="min-w-0">
          <h2 id={headingId} className="text-h3">
            {group.supplierName}
          </h2>
          {isUnassigned ? null : (
            <p className="mt-4 text-caption text-text-3">{getSupplierSettingSummary(group)}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-8">
          <Badge tone={windowBadge.tone}>{windowBadge.label}</Badge>
          {isUnassigned ? null : (
            <Button
              variant="primary"
              size="s"
              disabled={isSubmitting || waitingLineCount === 0}
              onClick={() => onRequestBatch(group)}
            >
              {`이 발주처 대기 주문 ${waitingLineCount}건 발주 전송 처리`}
            </Button>
          )}
        </div>
      </header>
      {group.lines.length === 0 ? null : (
        <div className="px-24 pt-16 pb-24">
          {visibleLines.length === 0 ? (
            <p className="py-24 text-center text-body-s text-text-3">
              검색 조건에 맞는 주문이 없습니다.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-720 border-collapse text-left text-body-s">
                <caption className="sr-only">{`${group.supplierName} 발주 대상 주문 목록`}</caption>
                <thead className="text-caption text-text-3">
                  <tr className="border-b border-line">
                    <th scope="col" className="w-48 px-12 py-12 font-normal">
                      <span className="sr-only">선택</span>
                    </th>
                    <th scope="col" className="px-12 py-12 font-normal">
                      주문번호
                    </th>
                    <th scope="col" className="px-12 py-12 font-normal">
                      주문일시
                    </th>
                    <th scope="col" className="px-12 py-12 font-normal">
                      상품명
                    </th>
                    <th scope="col" className="px-12 py-12 text-right font-normal">
                      수량
                    </th>
                    <th scope="col" className="px-12 py-12 font-normal">
                      주문 상태
                    </th>
                    <th scope="col" className="px-12 py-12 font-normal">
                      발주 단계
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleLines.map((line) => {
                    const lineSelectionKey = getLineSelectionKey(line.key);
                    const stagePresentation = PURCHASE_STAGE_PRESENTATION[line.purchaseStage];
                    return (
                      <tr key={lineSelectionKey} className="border-b border-line">
                        <td className="px-12 py-12">
                          {/* 같은 주문·같은 상품명 라인도 구분되도록 라인 번호를 이름에 넣습니다. */}
                          <Checkbox
                            aria-label={`${line.orderNumber} ${line.productName} (라인 ${line.key.lineIndex + 1}) 선택`}
                            checked={selectedLineSelectionKeys.has(lineSelectionKey)}
                            disabled={isSubmitting}
                            onChange={(event) =>
                              onToggleLine(lineSelectionKey, event.target.checked)
                            }
                          />
                        </td>
                        <td className="px-12 py-12">{line.orderNumber}</td>
                        <td className="px-12 py-12">{formatAdminDateTime(line.orderedAt)}</td>
                        <td className="px-12 py-12">{line.productName}</td>
                        <td className="px-12 py-12 text-right">
                          {line.quantity.toLocaleString('ko-KR')}
                        </td>
                        <td className="px-12 py-12">
                          <AdminStatusBadge status={line.orderStatus} kind="order" />
                        </td>
                        <td className="px-12 py-12">
                          <Badge tone={stagePresentation.tone}>{stagePresentation.label}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** 발주 관리(목 전용). 결제 완료 주문 라인을 발주처별로 묶어 발주 전송 처리를 기록하고, 선택 라인을 발주 단계별로 일괄 처리합니다. */
export function AdminPurchaseOrdersPage() {
  const isRealMode = getAdminApiConfig().mode === 'real';
  const queryClient = useQueryClient();
  const collectionQuery = useQuery({
    queryKey: queryKeys.purchaseOrders.collection,
    queryFn: async ({ signal }) => (await getShopApi()).purchaseOrders.getCollection({ signal }),
    enabled: !isRealMode,
  });
  const suppliersQuery = useQuery({
    queryKey: queryKeys.suppliers.adminList,
    queryFn: async ({ signal }) => (await getShopApi()).suppliers.adminList({ signal }),
    enabled: !isRealMode,
  });
  const [supplierFilter, setSupplierFilter] = useState<string>(ALL_SUPPLIER_FILTER);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [selectedLineSelectionKeys, setSelectedLineSelectionKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [pendingBatch, setPendingBatch] = useState<PendingBatch | null>(null);
  const [shipmentDraft, setShipmentDraft] = useState<ShipmentDraft | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitOutcome, setSubmitOutcome] = useState<SubmitOutcome | null>(null);
  // 상태 갱신 전에 들어오는 두 번째 클릭도 막도록 동기 잠금을 함께 씁니다.
  const submitLockRef = useRef(false);

  const groups = collectionQuery.data ?? [];
  const hasUnassignedGroup = groups.some((group) => group.supplierId === null);
  const supplierTabOptions: AdminTabOption<string>[] = [
    { value: ALL_SUPPLIER_FILTER, label: '전체' },
    ...(suppliersQuery.data ?? []).map((supplier) => ({
      value: supplier.id,
      label: supplier.companyName,
    })),
    ...(hasUnassignedGroup ? [{ value: UNASSIGNED_SUPPLIER_FILTER, label: '발주처 미지정' }] : []),
  ];
  const visibleGroups =
    supplierFilter === ALL_SUPPLIER_FILTER
      ? groups
      : groups.filter((group) => getSupplierFilterValue(group) === supplierFilter);
  const normalizedKeyword = searchKeyword.trim().toLowerCase();

  // 일괄 처리 대상은 발주처 탭과 검색을 적용한 화면의 라인입니다.
  const visibleLineEntries: VisibleLineEntry[] = visibleGroups.flatMap((group) =>
    getVisibleLines(group, normalizedKeyword).map((line) => ({
      group,
      line,
      lineSelectionKey: getLineSelectionKey(line.key),
    })),
  );
  const selectedEntries = visibleLineEntries.filter((entry) =>
    selectedLineSelectionKeys.has(entry.lineSelectionKey),
  );
  const selectedWaitingEntries = selectedEntries.filter((entry) => isWaitingLine(entry.line));
  const sendableWaitingEntries = selectedWaitingEntries.filter(
    (entry) => entry.group.supplierId !== null,
  );
  const unassignedWaitingCount = selectedWaitingEntries.length - sendableWaitingEntries.length;
  const selectedSentCount = selectedEntries.filter(
    (entry) => entry.line.purchaseStage === 'sent',
  ).length;
  const selectedSkippedCount = selectedEntries.filter((entry) =>
    isSkippedStage(entry.line.purchaseStage),
  ).length;
  // 주문 판정은 검색·탭과 무관하게 전체 묶음 기준입니다. 여러 발주처에 걸친 주문과 가려진 라인을 찾아야 하기 때문입니다.
  const orderPurchaseIndex = buildOrderPurchaseIndex(groups);
  const shipmentPlan = buildShipmentPlan(selectedEntries, visibleLineEntries, orderPurchaseIndex);

  const handleToggleLine = (lineSelectionKey: string, isChecked: boolean) => {
    setSelectedLineSelectionKeys((currentKeys) => {
      const nextKeys = new Set(currentKeys);
      if (isChecked) nextKeys.add(lineSelectionKey);
      else nextKeys.delete(lineSelectionKey);
      return nextKeys;
    });
  };

  const handleRequestBatch = (group: PurchaseSupplierGroup) => {
    if (group.supplierId === null || isSubmitting) return;
    const lineKeys = getVisibleWaitingLines(group, normalizedKeyword).map((line) => line.key);
    if (lineKeys.length === 0) return;
    setSubmitOutcome(null);
    setPendingBatch({
      batches: [
        {
          supplierId: group.supplierId,
          supplierName: group.supplierName,
          lineKeys,
          isAutoTarget: isAutoTargetGroup(group),
        },
      ],
    });
  };

  const handleRequestSelectedSend = () => {
    if (isSubmitting) return;
    const batches = buildSupplierSendBatches(sendableWaitingEntries);
    if (batches.length === 0) return;
    setSubmitOutcome(null);
    setPendingBatch({ batches });
  };

  const handleCloseBatch = () => {
    if (isSubmitting) return;
    setPendingBatch(null);
  };

  const handleConfirmBatch = async () => {
    if (!pendingBatch || submitLockRef.current) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    const failureMessages: string[] = [];
    const sentLineSelectionKeys = new Set<string>();
    let updatedTotal = 0;
    let skippedTotal = 0;
    try {
      const api = await getShopApi();
      // 발주처별 요청은 서로 독립이라 한 발주처가 실패해도 나머지는 계속 보냅니다.
      for (const batch of pendingBatch.batches) {
        try {
          const result = await api.purchaseOrders.markSent({
            supplierId: batch.supplierId,
            lineKeys: batch.lineKeys,
          });
          updatedTotal += result.updated;
          skippedTotal += result.skipped;
          batch.lineKeys.forEach((lineKey) =>
            sentLineSelectionKeys.add(getLineSelectionKey(lineKey)),
          );
        } catch (error: unknown) {
          failureMessages.push(
            `${batch.supplierName}: ${getAdminMutationErrorMessage(error, '발주', '전송 처리')}`,
          );
        }
      }
      if (updatedTotal + skippedTotal === 0 && failureMessages.length > 0) {
        setSubmitOutcome({ kind: 'error', message: failureMessages.join(' ') });
      } else {
        setSubmitOutcome({
          kind: 'send',
          updated: updatedTotal,
          skipped: skippedTotal,
          failureMessages,
        });
      }
      setSelectedLineSelectionKeys((currentKeys) =>
        removeSelectionKeys(currentKeys, sentLineSelectionKeys),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders.adminList });
    } catch (error: unknown) {
      setSubmitOutcome({
        kind: 'error',
        message: getAdminMutationErrorMessage(error, '발주', '전송 처리'),
      });
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
      setPendingBatch(null);
    }
  };

  const handleRequestShipment = () => {
    if (isSubmitting || shipmentPlan.targets.length === 0) return;
    setSubmitOutcome(null);
    setShipmentDraft({
      rows: shipmentPlan.targets.map((target) => ({
        ...target,
        carrier: '',
        trackingNumber: '',
      })),
      failures: [],
      formError: null,
    });
  };

  const handleCloseShipment = () => {
    if (isSubmitting) return;
    setShipmentDraft(null);
  };

  const handleShipmentFieldChange = (
    orderId: string,
    field: 'carrier' | 'trackingNumber',
    value: string,
  ) => {
    setShipmentDraft((currentDraft) => {
      if (!currentDraft) return currentDraft;
      return {
        ...currentDraft,
        rows: currentDraft.rows.map((row) => {
          if (row.orderId !== orderId) return row;
          return field === 'carrier'
            ? { ...row, carrier: value }
            : { ...row, trackingNumber: value };
        }),
      };
    });
  };

  const incompleteShipmentCount =
    shipmentDraft?.rows.filter((row) => !isShipmentRowComplete(row)).length ?? 0;
  const canSaveShipment =
    shipmentDraft !== null &&
    shipmentDraft.rows.length > 0 &&
    incompleteShipmentCount === 0 &&
    !isSubmitting;

  const handleConfirmShipment = async () => {
    if (!shipmentDraft || !canSaveShipment || submitLockRef.current) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    const rowsToSave = shipmentDraft.rows;
    setShipmentDraft((currentDraft) =>
      currentDraft ? { ...currentDraft, formError: null } : currentDraft,
    );
    try {
      const api = await getShopApi();
      // 주문마다 한 번만 호출합니다. 실패한 주문은 입력을 남겨 다시 저장할 수 있게 합니다.
      const results = await Promise.allSettled(
        rowsToSave.map((row) =>
          api.orders.updateAdmin(row.orderId, {
            status: 'shipping',
            trackingCarrier: row.carrier.trim(),
            trackingNumber: row.trackingNumber.trim(),
          }),
        ),
      );
      const shippedOrderIds = new Set<string>();
      const failedRows: ShipmentRow[] = [];
      const failures: ShipmentFailure[] = [];
      results.forEach((result, index) => {
        const row = rowsToSave[index];
        if (!row) return;
        if (result.status === 'fulfilled') {
          shippedOrderIds.add(row.orderId);
          return;
        }
        const reason: unknown = result.reason;
        failedRows.push(row);
        failures.push({
          orderNumber: row.orderNumber,
          message: getAdminMutationErrorMessage(reason, '주문', '배송 처리'),
        });
      });
      const shippedLineSelectionKeys = new Set(
        selectedEntries
          .filter(
            (entry) =>
              entry.line.purchaseStage === 'sent' && shippedOrderIds.has(entry.line.key.orderId),
          )
          .map((entry) => entry.lineSelectionKey),
      );
      setSelectedLineSelectionKeys((currentKeys) =>
        removeSelectionKeys(currentKeys, shippedLineSelectionKeys),
      );
      setSubmitOutcome({
        kind: 'shipment',
        shippedCount: shippedOrderIds.size,
        failureCount: failedRows.length,
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders.adminList });
      if (failedRows.length === 0) {
        setShipmentDraft(null);
      } else {
        setShipmentDraft({ rows: failedRows, failures, formError: null });
      }
    } catch (error: unknown) {
      // 요청 전체가 실패해도 입력한 택배사·송장번호는 지우지 않고 모달에 오류만 남깁니다.
      const formError = getAdminMutationErrorMessage(error, '주문', '배송 처리');
      setShipmentDraft((currentDraft) =>
        currentDraft ? { ...currentDraft, formError } : currentDraft,
      );
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  let content: ReactNode;
  if (isRealMode) {
    content = <AdminNotice tone="info">{REAL_MODE_NOTICE}</AdminNotice>;
  } else if (collectionQuery.isPending) {
    content = <AdminLoading label="발주 대상 주문을 불러오고 있습니다." />;
  } else if (collectionQuery.isError) {
    content = (
      <AdminError
        title="발주 대상 주문을 불러오지 못했습니다"
        onRetry={() => void collectionQuery.refetch()}
      />
    );
  } else {
    content = (
      <>
        {suppliersQuery.isError ? (
          <AdminNotice className="mb-16" tone="warning">
            발주처 목록을 불러오지 못해 발주처 탭을 일부만 표시합니다.
          </AdminNotice>
        ) : null}
        <div className="mb-16 flex flex-wrap items-center gap-12">
          <AdminTabs
            label="발주처 필터"
            options={supplierTabOptions}
            value={supplierFilter}
            onChange={setSupplierFilter}
          />
          <label className="flex h-40 min-w-240 flex-1 items-center rounded-8 border border-line-control px-12">
            <span className="sr-only">주문번호 또는 상품명 검색</span>
            <input
              type="search"
              value={searchKeyword}
              onChange={(event) => setSearchKeyword(event.target.value)}
              placeholder="주문번호 · 상품명"
              className="w-full min-w-0 border-0 bg-transparent text-body-s outline-none placeholder:text-text-3"
            />
          </label>
        </div>
        {selectedEntries.length > 0 ? (
          <section
            aria-label="선택 주문 일괄 처리"
            className="mb-16 grid gap-12 rounded-12 border border-line bg-bg p-16"
          >
            <p className="text-body-s text-text-2">
              {`화면에 보이는 선택 ${selectedEntries.length}건 기준입니다. 검색이나 발주처 필터로 가린 라인은 처리되지 않습니다.`}
            </p>
            <p className="text-body-s">
              {`발주 대기 ${selectedWaitingEntries.length}건 · 발주 전송 완료 ${selectedSentCount}건 · 배송중·완료 ${selectedSkippedCount}건은 건너뜁니다`}
            </p>
            {sendableWaitingEntries.length > 0 || shipmentPlan.targets.length > 0 ? (
              <div className="flex flex-wrap items-center gap-8">
                {sendableWaitingEntries.length > 0 ? (
                  <Button
                    variant="primary"
                    size="s"
                    disabled={isSubmitting}
                    onClick={handleRequestSelectedSend}
                  >
                    {`선택 대기 라인 ${sendableWaitingEntries.length}건 발주 전송 처리`}
                  </Button>
                ) : null}
                {shipmentPlan.targets.length > 0 ? (
                  <Button
                    variant="primary"
                    size="s"
                    disabled={isSubmitting}
                    onClick={handleRequestShipment}
                  >
                    {`발주 전송 완료 주문 ${shipmentPlan.targets.length}건 배송 처리`}
                  </Button>
                ) : null}
              </div>
            ) : null}
            {unassignedWaitingCount > 0 ? (
              <AdminNotice tone="warning">
                {`발주처 미지정 대기 라인 ${unassignedWaitingCount}건${UNASSIGNED_WAITING_NOTICE_SUFFIX}`}
              </AdminNotice>
            ) : null}
            {shipmentPlan.blocked.map((blockedOrder) => (
              <AdminNotice key={blockedOrder.orderNumber} tone="warning">
                {`${blockedOrder.orderNumber} · ${blockedOrder.reason}`}
              </AdminNotice>
            ))}
          </section>
        ) : null}
        {visibleGroups.length === 0 ? (
          <AdminEmpty title="표시할 발주처가 없습니다" />
        ) : (
          visibleGroups.map((group) => (
            <PurchaseSupplierSection
              key={getSupplierFilterValue(group)}
              group={group}
              normalizedKeyword={normalizedKeyword}
              selectedLineSelectionKeys={selectedLineSelectionKeys}
              isSubmitting={isSubmitting}
              onToggleLine={handleToggleLine}
              onRequestBatch={handleRequestBatch}
            />
          ))
        )}
      </>
    );
  }

  // 결과 영역은 항상 마운트해 두고 문구만 바꿔야 스크린리더가 새 결과를 읽습니다.
  const statusOutcome = submitOutcome?.kind === 'error' ? null : submitOutcome;
  const alertOutcome = submitOutcome?.kind === 'error' ? submitOutcome : null;

  return (
    <section aria-label="발주 관리">
      <AdminPageHeader
        title="발주 관리"
        description="결제 완료 주문을 발주처별로 모아 발주 전송을 처리합니다."
      />
      {isRealMode ? null : (
        <AdminNotice className="mb-16" tone="info">
          {MOCK_DATA_NOTICE}
        </AdminNotice>
      )}
      <div
        role="status"
        aria-live="polite"
        className={statusOutcome ? 'mb-16 grid gap-8' : undefined}
      >
        {statusOutcome ? renderSubmitOutcome(statusOutcome) : null}
      </div>
      <div
        role="alert"
        aria-live="assertive"
        className={alertOutcome ? 'mb-16 grid gap-8' : undefined}
      >
        {alertOutcome ? renderSubmitOutcome(alertOutcome) : null}
      </div>
      {content}
      <Modal
        isOpen={pendingBatch !== null}
        onClose={handleCloseBatch}
        title="발주 전송 처리 확인"
        description={
          pendingBatch ? (
            <>
              {pendingBatch.batches.map((batch) => (
                <div key={batch.supplierId} className="grid gap-4">
                  <p>
                    {`${batch.supplierName} 대기 주문 ${batch.lineKeys.length}건을 발주 전송 처리합니다.`}
                  </p>
                  {batch.isAutoTarget ? <p>{AUTO_TARGET_SEND_NOTICE}</p> : null}
                </div>
              ))}
              <p>{MOCK_SEND_NOTICE}</p>
            </>
          ) : undefined
        }
        actions={
          <>
            <Button variant="secondary" disabled={isSubmitting} onClick={handleCloseBatch}>
              취소
            </Button>
            <Button
              variant="primary"
              disabled={isSubmitting}
              onClick={() => void handleConfirmBatch()}
            >
              발주 전송 처리
            </Button>
          </>
        }
      />
      <Modal
        isOpen={shipmentDraft !== null}
        onClose={handleCloseShipment}
        title="배송 처리 확인"
        description={
          shipmentDraft ? (
            <>
              <p>{SHIPMENT_NOTICE}</p>
              <p>주문마다 택배사와 송장번호를 입력해 주세요.</p>
            </>
          ) : undefined
        }
        actions={
          <>
            <Button variant="secondary" disabled={isSubmitting} onClick={handleCloseShipment}>
              취소
            </Button>
            <Button
              variant="primary"
              disabled={!canSaveShipment}
              onClick={() => void handleConfirmShipment()}
            >
              배송 처리
            </Button>
          </>
        }
      >
        {shipmentDraft ? (
          <div className="mt-16 grid gap-16">
            {shipmentDraft.formError ? (
              <AdminNotice tone="error">{shipmentDraft.formError}</AdminNotice>
            ) : null}
            {shipmentDraft.failures.map((failure) => (
              <AdminNotice key={failure.orderNumber} tone="error">
                {`${failure.orderNumber} 저장 실패: ${failure.message}`}
              </AdminNotice>
            ))}
            {incompleteShipmentCount > 0 ? (
              <p className="text-body-s text-text-2">
                {`택배사나 송장번호가 비어 있거나 너무 긴 주문 ${incompleteShipmentCount}건이 있어 저장할 수 없습니다.`}
              </p>
            ) : null}
            {shipmentDraft.rows.map((row) => (
              <div key={row.orderId} className="grid gap-8 border-b border-line pb-16">
                <p className="text-body-s text-text-2">{`${row.orderNumber} · ${row.productSummary}`}</p>
                <div className="grid grid-cols-2 gap-8">
                  <TextField
                    label={`${row.orderNumber} 택배사`}
                    isLabelHidden
                    placeholder="택배사명"
                    value={row.carrier}
                    disabled={isSubmitting}
                    errorMessage={getCarrierErrorMessage(row.carrier)}
                    onChange={(event) =>
                      handleShipmentFieldChange(row.orderId, 'carrier', event.target.value)
                    }
                  />
                  <TextField
                    label={`${row.orderNumber} 송장번호`}
                    isLabelHidden
                    placeholder="송장번호"
                    value={row.trackingNumber}
                    disabled={isSubmitting}
                    errorMessage={getTrackingNumberErrorMessage(row.trackingNumber)}
                    onChange={(event) =>
                      handleShipmentFieldChange(row.orderId, 'trackingNumber', event.target.value)
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
