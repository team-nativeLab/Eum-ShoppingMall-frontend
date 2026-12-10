import { queryKeys } from '@eum/api/query-keys';
import type { AdminOrderUpdate, PurchaseMarkSentResult } from '@eum/api/shop-api';
import type {
  PurchaseLine,
  PurchaseLineKey,
  PurchaseStage,
  PurchaseSupplierGroup,
  PurchaseWindowState,
} from '@eum/api/types';
import { Badge, type BadgeTone } from '@eum/ui/components/Badge';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminPageHeader,
  AdminPanel,
  formatAdminDateTime,
} from '@/components/AdminUI';
import {
  SELECTION_LIMIT_MESSAGE,
  buildMarkSentNotice,
  buildPurchaseLineDescriptionMap,
  buildPurchaseLineKeyId,
  describePurchaseLine,
  findOrderActionLineKeyIds,
  formatOrderDeadlineDays,
  getMarkSentErrorMessage,
  getOrderUpdateErrorMessage,
  getPurchaseGroupDomId,
  getPurchaseGroupKey,
  getPurchaseOrderAction,
  getSelectedPurchaseLines,
  hasShipmentFormErrors,
  isInvoiceRequiredError,
  isPurchaseLineSelectable,
  isSelectionAtLimit,
  PURCHASE_ORDER_STATUS_LABELS,
  PURCHASE_STAGE_LABELS,
  PURCHASE_WINDOW_STATE_LABELS,
  validateShipmentForm,
  type PurchaseNotice,
  type ShipmentFormErrors,
  type ShipmentFormValues,
} from '@/lib/purchase-order-view';
import { getShopApi } from '@/lib/shop-api';

const EMPTY_SELECTION: ReadonlySet<string> = new Set<string>();
const EMPTY_GROUPS: PurchaseSupplierGroup[] = [];
const SHIPMENT_FORM_ID = 'purchase-shipment-form';
const COURIER_INPUT_ID = 'purchase-shipment-courier';
const TRACKING_INPUT_ID = 'purchase-shipment-tracking';
const COURIER_ERROR_ID = 'purchase-shipment-courier-error';
const TRACKING_ERROR_ID = 'purchase-shipment-tracking-error';

// 전송 대상이 아닌 라인의 체크박스 aria-label에 붙이는 상태 문구입니다. 화면 표시 라벨(배송중 등)과 맞춥니다.
// waiting은 전송 대상이라 여기 없습니다. 조회 결과에 없는 단계는 undefined가 되어 대기 라인 문구로 처리됩니다.
const LINE_STAGE_ARIA_LABELS: Partial<Record<PurchaseStage, string>> = {
  sent: '발주 전송 완료',
  shipping: '배송중',
  delivered: '배송 완료',
};

const WINDOW_STATE_TONES: Record<PurchaseWindowState, BadgeTone> = {
  waiting: 'neutral',
  closed: 'warning',
  auto_target: 'dark',
  empty: 'outline',
};

/** 한 번에 하나만 열리는 확인 모달의 상태입니다. */
type PurchaseDialogState =
  | {
      kind: 'markSent';
      groupKey: string;
      supplierId: string;
      supplierName: string;
      lines: PurchaseLine[];
    }
  | { kind: 'orderPrepare'; orderId: string; orderNumber: string }
  | { kind: 'orderDeliver'; orderId: string; orderNumber: string }
  | {
      kind: 'shipmentForm';
      orderId: string;
      orderNumber: string;
      values: ShipmentFormValues;
      errors: ShipmentFormErrors;
    }
  | { kind: 'shipmentConfirm'; orderId: string; orderNumber: string; values: ShipmentFormValues };

/** 열린 모달을 호출한 트리거와 그 발주처 묶음. 닫은 뒤 포커스 복귀에 씁니다. */
interface ReturnTarget {
  trigger: HTMLElement;
  groupKey: string;
}

/** 시각 문자열이 없거나 파싱되지 않으면 '—'로 표시해 Invalid Date가 나오지 않게 합니다. */
function formatPurchaseDateTime(dateValue: string | null): string {
  if (dateValue === null || Number.isNaN(Date.parse(dateValue))) return '—';
  return formatAdminDateTime(dateValue);
}

function isDisabledControl(element: HTMLElement): boolean {
  return element instanceof HTMLButtonElement && element.disabled;
}

export function AdminPurchaseOrdersPage() {
  const queryClient = useQueryClient();
  const purchaseQuery = useQuery({
    queryKey: queryKeys.purchaseOrders.collection,
    queryFn: async ({ signal }) => (await getShopApi()).purchaseOrders.getCollection({ signal }),
  });
  const purchaseGroups = purchaseQuery.data ?? EMPTY_GROUPS;
  const lineDescriptions = useMemo(
    () => buildPurchaseLineDescriptionMap(purchaseGroups),
    [purchaseGroups],
  );
  // 주문 처리 버튼은 주문 단위로 화면 전체에서 한 번만 보여 줍니다.
  const orderActionLineKeyIds = useMemo(
    () => findOrderActionLineKeyIds(purchaseGroups),
    [purchaseGroups],
  );
  const [selectedLineKeyIdsByGroup, setSelectedLineKeyIdsByGroup] = useState<
    Record<string, ReadonlySet<string>>
  >({});
  const [dialog, setDialog] = useState<PurchaseDialogState | null>(null);
  const [dialogMessage, setDialogMessage] = useState('');
  const [isMutationPending, setIsMutationPending] = useState(false);
  const [notice, setNotice] = useState<PurchaseNotice | null>(null);
  // 재조회가 끝난 뒤 포커스를 옮기도록 올리는 신호입니다(값 자체는 의미가 없고 렌더를 일으킵니다).
  const [focusTick, setFocusTick] = useState(0);
  // 연타로 같은 변경이 두 번 나가지 않도록 렌더 전에 바로 바뀌는 동기 가드입니다.
  const mutationGuardRef = useRef(false);
  const returnTargetRef = useRef<ReturnTarget | null>(null);
  const pageRootRef = useRef<HTMLDivElement>(null);

  // 포커스는 DOM이 갱신된 뒤에 옮깁니다. 트리거가 살아 있고 활성 상태면 그 버튼으로, 아니면 같은 묶음 제목으로,
  // 그것도 없으면 페이지 제목으로 옮깁니다.
  useEffect(() => {
    if (focusTick === 0) return;
    const target = returnTargetRef.current;
    returnTargetRef.current = null;
    if (target && target.trigger.isConnected && !isDisabledControl(target.trigger)) {
      target.trigger.focus();
      return;
    }
    const groupHeading = target
      ? document
          .getElementById(getPurchaseGroupDomId(target.groupKey))
          ?.querySelector<HTMLElement>('h2')
      : null;
    const fallbackHeading =
      groupHeading ?? pageRootRef.current?.querySelector<HTMLElement>('h1') ?? null;
    if (fallbackHeading) {
      fallbackHeading.setAttribute('tabindex', '-1');
      fallbackHeading.focus();
    }
  }, [focusTick]);

  const requestFocusRestore = () => setFocusTick((tick) => tick + 1);

  const openDialog = (nextDialog: PurchaseDialogState, trigger: HTMLElement, groupKey: string) => {
    returnTargetRef.current = { trigger, groupKey };
    setDialogMessage('');
    setDialog(nextDialog);
  };
  const closeDialog = () => {
    if (mutationGuardRef.current) return;
    setDialog(null);
    requestFocusRestore();
  };
  const beginMutation = (): boolean => {
    if (mutationGuardRef.current) return false;
    mutationGuardRef.current = true;
    setIsMutationPending(true);
    setDialogMessage('');
    return true;
  };
  // 가드는 재조회 전에 풀어야 재조회 동안에도 취소·닫기가 동작합니다.
  const endMutation = () => {
    mutationGuardRef.current = false;
    setIsMutationPending(false);
  };
  const refreshPurchaseQueries = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.all });
  };
  const refreshOrderRelatedQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.adminList }),
    ]);
  };

  // 상한은 실제 전송 대상(지금도 waiting인 선택) 개수로 셉니다. 재조회로 빠진 stale 선택은 세지 않습니다.
  // 전송 대상이 아닌 라인(waiting이 아닌 라인)은 선택 상태만 바꾸고, 상한에 걸리지 않습니다.
  const handleToggleLineSelection = (
    group: PurchaseSupplierGroup,
    line: PurchaseLine,
    isChecked: boolean,
  ) => {
    // 전송 대상이 아닌 라인은 체크박스가 비활성이므로 여기서 선택 상태를 바꾸지 않습니다.
    if (!isPurchaseLineSelectable(line)) return;
    const groupKey = getPurchaseGroupKey(group);
    const lineKeyId = buildPurchaseLineKeyId(line.key);
    const currentSelection = selectedLineKeyIdsByGroup[groupKey] ?? EMPTY_SELECTION;
    const sendableCount = getSelectedPurchaseLines(group, currentSelection).length;
    if (isChecked && isSelectionAtLimit(sendableCount)) {
      setNotice({ message: SELECTION_LIMIT_MESSAGE, skippedItems: [] });
      return;
    }
    setSelectedLineKeyIdsByGroup((current) => {
      const nextSelection = new Set(current[groupKey] ?? EMPTY_SELECTION);
      if (isChecked) nextSelection.add(lineKeyId);
      else nextSelection.delete(lineKeyId);
      return { ...current, [groupKey]: nextSelection };
    });
  };

  const handleOpenMarkSentDialog = (group: PurchaseSupplierGroup, trigger: HTMLElement) => {
    if (group.supplierId === null) return;
    const groupKey = getPurchaseGroupKey(group);
    const selectedLines = getSelectedPurchaseLines(
      group,
      selectedLineKeyIdsByGroup[groupKey] ?? EMPTY_SELECTION,
    );
    if (selectedLines.length === 0) return;
    openDialog(
      {
        kind: 'markSent',
        groupKey,
        supplierId: group.supplierId,
        supplierName: group.supplierName,
        lines: selectedLines,
      },
      trigger,
      groupKey,
    );
  };

  const handleConfirmMarkSent = async (
    markSentDialog: Extract<PurchaseDialogState, { kind: 'markSent' }>,
  ) => {
    if (!beginMutation()) return;
    const lineKeys: PurchaseLineKey[] = markSentDialog.lines.map((line) => line.key);
    let markSentResponse: PurchaseMarkSentResult | null = null;
    let failureMessage = '';
    try {
      markSentResponse = await (
        await getShopApi()
      ).purchaseOrders.markSent({ supplierId: markSentDialog.supplierId, lineKeys });
    } catch (error) {
      failureMessage = getMarkSentErrorMessage(error);
    }
    if (markSentResponse) {
      setSelectedLineKeyIdsByGroup((current) => ({
        ...current,
        [markSentDialog.groupKey]: new Set<string>(),
      }));
      setNotice(
        buildMarkSentNotice(markSentResponse, (lineKeyId) => lineDescriptions.get(lineKeyId)),
      );
      setDialog(null);
      endMutation();
      await refreshPurchaseQueries();
      requestFocusRestore();
      return;
    }
    setDialogMessage(failureMessage);
    endMutation();
    await refreshPurchaseQueries();
  };

  const handleConfirmOrderStatus = async (
    orderDialog: Extract<PurchaseDialogState, { kind: 'orderPrepare' | 'orderDeliver' }>,
  ) => {
    if (!beginMutation()) return;
    const update: AdminOrderUpdate =
      orderDialog.kind === 'orderPrepare' ? { status: 'preparing' } : { status: 'delivered' };
    try {
      await (await getShopApi()).adminOrders.update(orderDialog.orderId, update);
      setDialog(null);
      setNotice({
        message: `주문 ${orderDialog.orderNumber} 상태를 변경했습니다.`,
        skippedItems: [],
      });
      endMutation();
      await refreshOrderRelatedQueries();
      requestFocusRestore();
    } catch (error) {
      setDialogMessage(getOrderUpdateErrorMessage(error));
      endMutation();
      await refreshOrderRelatedQueries();
    }
  };

  const handleShipmentFormSubmit = (
    event: FormEvent<HTMLFormElement>,
    shipmentDialog: Extract<PurchaseDialogState, { kind: 'shipmentForm' }>,
  ) => {
    event.preventDefault();
    const errors = validateShipmentForm(shipmentDialog.values);
    if (hasShipmentFormErrors(errors)) {
      setDialog({ ...shipmentDialog, errors });
      return;
    }
    setDialog({
      kind: 'shipmentConfirm',
      orderId: shipmentDialog.orderId,
      orderNumber: shipmentDialog.orderNumber,
      values: {
        courier: shipmentDialog.values.courier.trim(),
        trackingNumber: shipmentDialog.values.trackingNumber.trim(),
      },
    });
  };

  const handleConfirmShipment = async (
    shipmentDialog: Extract<PurchaseDialogState, { kind: 'shipmentConfirm' }>,
  ) => {
    if (!beginMutation()) return;
    try {
      await (
        await getShopApi()
      ).adminOrders.update(shipmentDialog.orderId, {
        status: 'shipping',
        courier: shipmentDialog.values.courier,
        trackingNumber: shipmentDialog.values.trackingNumber,
      });
      setDialog(null);
      setNotice({
        message: `주문 ${shipmentDialog.orderNumber}을(를) 배송 시작 처리했습니다.`,
        skippedItems: [],
      });
      endMutation();
      await refreshOrderRelatedQueries();
      requestFocusRestore();
    } catch (error) {
      // 송장 누락은 입력 단계로 되돌려 필드에서 고칠 수 있게 합니다.
      if (isInvoiceRequiredError(error)) {
        setDialog({
          kind: 'shipmentForm',
          orderId: shipmentDialog.orderId,
          orderNumber: shipmentDialog.orderNumber,
          values: shipmentDialog.values,
          errors: {},
        });
      }
      setDialogMessage(getOrderUpdateErrorMessage(error));
      endMutation();
      await refreshOrderRelatedQueries();
    }
  };

  // 확인 버튼은 현재 다이얼로그 상태로 분기합니다. 렌더 중에 ref를 읽는 클로저를 만들지 않도록 여기서 한 번만 연결합니다.
  const handleDialogConfirm = () => {
    if (dialog === null) return;
    if (dialog.kind === 'markSent') void handleConfirmMarkSent(dialog);
    else if (dialog.kind === 'orderPrepare' || dialog.kind === 'orderDeliver')
      void handleConfirmOrderStatus(dialog);
    else if (dialog.kind === 'shipmentConfirm') void handleConfirmShipment(dialog);
  };

  const updateShipmentValues = (field: keyof ShipmentFormValues, value: string) => {
    setDialog((current) =>
      current?.kind === 'shipmentForm'
        ? { ...current, values: { ...current.values, [field]: value } }
        : current,
    );
  };

  const renderDialogView = (
    currentDialog: PurchaseDialogState,
  ): { title: string; description?: ReactNode; body?: ReactNode; actions: ReactNode } => {
    const cancelButton = (
      <Button variant="secondary" disabled={isMutationPending} onClick={closeDialog}>
        취소
      </Button>
    );
    switch (currentDialog.kind) {
      case 'markSent':
        return {
          title: '발주 전송 완료 처리',
          description: (
            <p>
              선택한 {currentDialog.lines.length}건을 {currentDialog.supplierName} 발주 전송 완료로
              기록합니다. <strong>기록한 뒤에는 되돌릴 수 없습니다.</strong> 이미 보낸 품목은
              건너뜁니다.
            </p>
          ),
          body: (
            <ul className="mt-12 grid gap-4 text-body-s text-text-2">
              {currentDialog.lines.map((line) => (
                <li key={buildPurchaseLineKeyId(line.key)}>{describePurchaseLine(line)}</li>
              ))}
            </ul>
          ),
          actions: (
            <>
              {cancelButton}
              <Button disabled={isMutationPending} onClick={handleDialogConfirm}>
                {`${currentDialog.lines.length}건 전송 완료로 기록`}
              </Button>
            </>
          ),
        };
      case 'orderPrepare':
        return {
          title: '상품 준비중으로 변경',
          description: (
            <p>
              주문 {currentDialog.orderNumber}을(를) 상품 준비중으로 바꿉니다. 이 주문의 모든 품목에
              반영됩니다.
            </p>
          ),
          actions: (
            <>
              {cancelButton}
              <Button disabled={isMutationPending} onClick={handleDialogConfirm}>
                상품 준비중으로 변경 확인
              </Button>
            </>
          ),
        };
      case 'orderDeliver':
        return {
          title: '배송 완료로 변경',
          description: (
            <p>
              주문 {currentDialog.orderNumber}을(를) 배송 완료로 바꿉니다. 배송 완료 후에는 배송중
              상태로 되돌릴 수 없습니다.
            </p>
          ),
          actions: (
            <>
              {cancelButton}
              <Button disabled={isMutationPending} onClick={handleDialogConfirm}>
                배송 완료로 변경 확인
              </Button>
            </>
          ),
        };
      case 'shipmentForm':
        return {
          title: '배송 시작(송장 등록)',
          description: <p>주문 {currentDialog.orderNumber}의 택배사와 송장번호를 입력해 주세요.</p>,
          body: (
            <form
              id={SHIPMENT_FORM_ID}
              className="mt-16 grid gap-12"
              onSubmit={(event) => handleShipmentFormSubmit(event, currentDialog)}
              noValidate
            >
              <label className="grid gap-4 text-label-s" htmlFor={COURIER_INPUT_ID}>
                택배사
                <input
                  id={COURIER_INPUT_ID}
                  name="courier"
                  required
                  disabled={isMutationPending}
                  value={currentDialog.values.courier}
                  aria-invalid={currentDialog.errors.courier ? true : undefined}
                  aria-describedby={currentDialog.errors.courier ? COURIER_ERROR_ID : undefined}
                  onChange={(event) => updateShipmentValues('courier', event.target.value)}
                  className="h-40 w-full rounded-6 border border-line-control px-12"
                />
              </label>
              {currentDialog.errors.courier ? (
                <p id={COURIER_ERROR_ID} className="text-caption text-danger">
                  {currentDialog.errors.courier}
                </p>
              ) : null}
              <label className="grid gap-4 text-label-s" htmlFor={TRACKING_INPUT_ID}>
                송장번호
                <input
                  id={TRACKING_INPUT_ID}
                  name="trackingNumber"
                  required
                  disabled={isMutationPending}
                  value={currentDialog.values.trackingNumber}
                  aria-invalid={currentDialog.errors.trackingNumber ? true : undefined}
                  aria-describedby={
                    currentDialog.errors.trackingNumber ? TRACKING_ERROR_ID : undefined
                  }
                  onChange={(event) => updateShipmentValues('trackingNumber', event.target.value)}
                  className="h-40 w-full rounded-6 border border-line-control px-12"
                />
              </label>
              {currentDialog.errors.trackingNumber ? (
                <p id={TRACKING_ERROR_ID} className="text-caption text-danger">
                  {currentDialog.errors.trackingNumber}
                </p>
              ) : null}
            </form>
          ),
          actions: (
            <>
              {cancelButton}
              <Button type="submit" form={SHIPMENT_FORM_ID} disabled={isMutationPending}>
                다음
              </Button>
            </>
          ),
        };
      case 'shipmentConfirm':
        return {
          title: '배송 시작(송장 등록)',
          description: (
            <p>
              주문 {currentDialog.orderNumber}을(를) 배송 시작 처리합니다. 배송 시작 후에는 상품
              준비중으로 되돌릴 수 없습니다.
            </p>
          ),
          body: (
            <div className="mt-12 grid gap-4 text-body-s text-text-2">
              <p>택배사: {currentDialog.values.courier}</p>
              <p>송장번호: {currentDialog.values.trackingNumber}</p>
            </div>
          ),
          actions: (
            <>
              <Button
                variant="secondary"
                disabled={isMutationPending}
                onClick={() =>
                  setDialog({
                    kind: 'shipmentForm',
                    orderId: currentDialog.orderId,
                    orderNumber: currentDialog.orderNumber,
                    values: currentDialog.values,
                    errors: {},
                  })
                }
              >
                입력 수정
              </Button>
              <Button disabled={isMutationPending} onClick={handleDialogConfirm}>
                배송 시작 처리 확인
              </Button>
            </>
          ),
        };
    }
  };

  const dialogView = dialog ? renderDialogView(dialog) : null;

  const renderGroupTable = (group: PurchaseSupplierGroup) => {
    const hasSendableLines = group.supplierId !== null;
    const groupKey = getPurchaseGroupKey(group);
    const selectedLineKeyIds = selectedLineKeyIdsByGroup[groupKey] ?? EMPTY_SELECTION;
    return (
      <div className="overflow-x-auto">
        <table
          aria-label={`${group.supplierName} 발주 라인`}
          className="w-full text-left text-body-s"
        >
          <thead>
            <tr className="border-b border-line text-text-3">
              {hasSendableLines ? (
                <th scope="col" className="p-12">
                  선택
                </th>
              ) : null}
              <th scope="col" className="p-12">
                주문번호
              </th>
              <th scope="col" className="p-12">
                주문 시각
              </th>
              <th scope="col" className="p-12">
                상품 · 옵션
              </th>
              <th scope="col" className="p-12">
                수량
              </th>
              <th scope="col" className="p-12">
                주문 상태
              </th>
              <th scope="col" className="p-12">
                발주 단계
              </th>
              <th scope="col" className="p-12">
                발주 전송 시각
              </th>
              <th scope="col" className="p-12">
                주문 처리
              </th>
            </tr>
          </thead>
          <tbody>
            {group.lines.map((line) => {
              const lineKeyId = buildPurchaseLineKeyId(line.key);
              const isOrderActionLine = orderActionLineKeyIds.has(lineKeyId);
              const orderAction = getPurchaseOrderAction(line.orderStatus);
              const isSelectable = isPurchaseLineSelectable(line);
              // 전송 대상이 아닌 라인은 이미 처리된 상태를 알리려고 항상 체크 표시하고 선택할 수 없게 합니다.
              const linePlainLabel = describePurchaseLine(line);
              const stageAriaLabel = LINE_STAGE_ARIA_LABELS[line.purchaseStage];
              const lineCheckboxLabel =
                stageAriaLabel === undefined
                  ? `${linePlainLabel} 발주 전송 선택`
                  : `${linePlainLabel} ${stageAriaLabel} (선택 불가)`;
              return (
                <tr key={lineKeyId} className="border-b border-line">
                  {hasSendableLines ? (
                    <td className="p-12">
                      <input
                        type="checkbox"
                        aria-label={lineCheckboxLabel}
                        checked={isSelectable ? selectedLineKeyIds.has(lineKeyId) : true}
                        disabled={!isSelectable || isMutationPending}
                        onChange={(event) =>
                          handleToggleLineSelection(group, line, event.target.checked)
                        }
                      />
                    </td>
                  ) : null}
                  <td className="p-12">{line.orderNumber}</td>
                  <td className="p-12">{formatPurchaseDateTime(line.orderedAt)}</td>
                  <td className="p-12">
                    {line.productName}
                    {line.optionName ? (
                      <small className="block text-caption text-text-3">{line.optionName}</small>
                    ) : null}
                  </td>
                  <td className="p-12">{line.quantity}</td>
                  <td className="p-12">{PURCHASE_ORDER_STATUS_LABELS[line.orderStatus]}</td>
                  <td className="p-12">{PURCHASE_STAGE_LABELS[line.purchaseStage]}</td>
                  <td className="p-12">{formatPurchaseDateTime(line.sentAt)}</td>
                  <td className="p-12">
                    {isOrderActionLine ? (
                      orderAction === null ? (
                        <span className="text-text-3">변경 없음</span>
                      ) : (
                        <Button
                          type="button"
                          variant="secondary"
                          size="s"
                          aria-label={`주문 ${line.orderNumber} ${orderAction.label}`}
                          disabled={isMutationPending}
                          onClick={(event) => {
                            const orderDialogBase = {
                              orderId: line.key.orderId,
                              orderNumber: line.orderNumber,
                            };
                            const trigger = event.currentTarget;
                            if (orderAction.kind === 'prepare') {
                              openDialog(
                                { kind: 'orderPrepare', ...orderDialogBase },
                                trigger,
                                groupKey,
                              );
                            } else if (orderAction.kind === 'deliver') {
                              openDialog(
                                { kind: 'orderDeliver', ...orderDialogBase },
                                trigger,
                                groupKey,
                              );
                            } else {
                              openDialog(
                                {
                                  kind: 'shipmentForm',
                                  ...orderDialogBase,
                                  values: { courier: '', trackingNumber: '' },
                                  errors: {},
                                },
                                trigger,
                                groupKey,
                              );
                            }
                          }}
                        >
                          {orderAction.label}
                        </Button>
                      )
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  let content: ReactNode;
  if (purchaseQuery.isPending) {
    content = <AdminLoading label="발주 현황을 불러오고 있습니다." />;
  } else if (purchaseQuery.isError) {
    content = (
      <AdminError
        title="발주 현황을 불러오지 못했습니다"
        onRetry={() => void purchaseQuery.refetch()}
      />
    );
  } else if (purchaseGroups.length === 0) {
    content = (
      <AdminEmpty
        title="발주 대상 주문이 없습니다"
        description="결제 완료된 주문이 생기면 발주처별로 여기에 표시됩니다."
      />
    );
  } else {
    content = purchaseGroups.map((group) => {
      const groupKey = getPurchaseGroupKey(group);
      const selectedCount = getSelectedPurchaseLines(
        group,
        selectedLineKeyIdsByGroup[groupKey] ?? EMPTY_SELECTION,
      ).length;
      return (
        <AdminPanel
          key={groupKey}
          id={getPurchaseGroupDomId(groupKey)}
          title={group.supplierName}
          action={
            group.supplierId === null ? null : (
              <Button
                type="button"
                variant="secondary"
                size="s"
                disabled={selectedCount === 0 || isMutationPending}
                onClick={(event) => handleOpenMarkSentDialog(group, event.currentTarget)}
              >
                {`발주 전송 완료 처리 (${selectedCount}건)`}
              </Button>
            )
          }
        >
          <div className="flex flex-wrap items-center gap-12 px-24 pb-16 text-body-s text-text-2">
            <Badge tone={WINDOW_STATE_TONES[group.windowState]}>
              {PURCHASE_WINDOW_STATE_LABELS[group.windowState]}
            </Badge>
            <span>마감 기한 {formatOrderDeadlineDays(group.orderDeadlineDays)}</span>
            <span>수집 마감 {formatPurchaseDateTime(group.windowClosesAt)}</span>
            <span>라인 {group.lines.length}건</span>
            {group.supplierId === null ? (
              <span className="text-text-3">발주처를 상품에 지정하면 발주 전송할 수 있습니다.</span>
            ) : null}
          </div>
          {group.lines.length === 0 ? (
            <AdminEmpty title="이 발주처의 발주 대상 주문이 없습니다" className="min-h-96" />
          ) : (
            renderGroupTable(group)
          )}
        </AdminPanel>
      );
    });
  }

  return (
    <div ref={pageRootRef} className="grid gap-16">
      <AdminPageHeader
        title="발주 관리"
        description="결제 완료 주문을 발주처별로 모아 발주 전송과 배송 진행을 관리합니다."
      />
      {/* 안내 영역은 항상 마운트해 두고 내용만 바꿉니다(스크린리더가 변화를 알 수 있게). */}
      <div
        role="status"
        className={
          notice
            ? 'rounded-8 border border-info-tint bg-info-tint p-12 text-body-s text-info'
            : undefined
        }
      >
        {notice ? (
          <>
            <p>{notice.message}</p>
            {notice.skippedItems.length > 0 ? (
              <>
                <p className="mt-8">{notice.skippedItems.length}건은 기록하지 않았습니다.</p>
                <ul className="mt-4 grid gap-2">
                  {notice.skippedItems.map((skippedItem) => (
                    <li key={skippedItem.key}>
                      {skippedItem.label}: {skippedItem.reason}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </>
        ) : null}
      </div>
      {content}
      <Modal
        isOpen={dialog !== null}
        onClose={closeDialog}
        title={dialogView?.title ?? ''}
        description={dialogView?.description}
        actions={dialogView?.actions ?? null}
      >
        {dialogView?.body}
        {dialogMessage ? (
          <p role="alert" className="mt-12 text-caption text-danger">
            {dialogMessage}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
