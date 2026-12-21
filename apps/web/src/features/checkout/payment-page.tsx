'use client';

import { ApiError } from '@eum/api/errors';
import { formatKrw } from '@eum/api/price';
import type { OrderPreview, OrderReceipt } from '@eum/api/types';
import { Button, buttonClassName } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { Modal } from '@eum/ui/components/Modal';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { TextField } from '@eum/ui/components/TextField';
import { cx } from '@eum/ui/lib/cx';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCart } from '@/features/cart/cart-context';
import { useMemberSession } from '@/features/auth/member-session';
import { getShopApi } from '@/lib/shop-api';
import { queryKeys } from '@eum/api/query-keys';
import { useCheckout } from './checkout-context';
import {
  CheckoutOrderSummary,
  CheckoutPageShell,
  CheckoutPageTitle,
  CheckoutSection,
  CheckoutNotice,
} from './checkout-common';
import { resolveAvailablePaymentMethod, resolveCheckoutOptions } from './checkout-utils';
import { buildServerCheckoutItems } from './direct-checkout-items';
import { useCheckoutOptionsQuery, useOrderPreviewQuery } from './use-checkout-queries';
import {
  applyItemCoupons,
  selectOrderCouponOptions,
  selectProductCouponOptions,
  type ItemCouponSelection,
} from './order-coupon-options';
import { OrderCouponSelect } from './order-coupon-select';
import { useDirectCheckoutItems } from './use-direct-checkout-items';
import { writeOrderNotice } from './accepted-order-notice';
import { runWithOrderRecordLock } from './member-record-storage';
import {
  getCouponPreviewErrorMessage,
  classifyOrderFailure,
  getOrderRejectionMessage,
  shouldRefreshPreviewAfterFailure,
} from './order-failure';
import {
  clearOwnOrderAttempt,
  hashOrderFingerprint,
  recordOrderAttemptUnverified,
  revertOrderAttemptInFlight,
  startOrderAttempt,
  type StartedOrderAttempt,
  ORDER_REQUEST_TIMEOUT_MS,
} from './order-idempotency-storage';

const REQUIRED_TERMS = ['order', 'privacy', 'payment'] as const;
type RequiredTerm = (typeof REQUIRED_TERMS)[number];
interface OrderError {
  generation: number;
  message: string;
}

const ACCEPTANCE_UNKNOWN_MESSAGE = '접수 확인이 필요합니다. 주문 내역에서 확인해 주세요';
// 401(세션 만료)에서만 쓰는 미확인 안내입니다. 원인을 드러내 사용자가 다음 행동을 알 수 있게 합니다.
const SESSION_EXPIRED_UNVERIFIED_MESSAGE =
  '세션이 만료되어 확인이 필요합니다. 주문 내역에서 확인해 주세요';
const PREVIOUS_ATTEMPT_CHECK_MESSAGE =
  '이전 주문 시도의 확인이 필요합니다. 주문 내역에서 확인해 주세요';
const ACCEPTED_MESSAGE = '주문이 접수되었습니다. 주문 내역에서 확인해 주세요';
const ORDER_LIST_CHECK_MESSAGE =
  '접수 여부를 확인할 주문이 있습니다. 주문 내역에서 먼저 확인해 주세요';

/** W-07 주문 접수: 서버 금액을 확인하고 결제 연동 전 주문 접수까지만 처리합니다. */
export function PaymentPageView() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const {
    cartItems,
    cartGroups,
    hasRestored,
    restoreError,
    orderCleanupError,
    isOrderPending: isCartOperationPending,
    retryRestore,
    serverCart,
  } = useCart();
  const { member, status: memberStatus, refreshMember } = useMemberSession();
  const checkout = useCheckout();
  const optionsQuery = useCheckoutOptionsQuery();
  const resolvedOptions = optionsQuery.isError ? null : resolveCheckoutOptions(optionsQuery.data);
  const options = resolvedOptions?.options;
  const hasOptionsError = optionsQuery.isError || (optionsQuery.isSuccess && !resolvedOptions);
  const isDirectCheckout = checkout.selectionSource === 'direct';
  const directItemsQuery = useDirectCheckoutItems(
    checkout.directLines,
    isDirectCheckout && checkout.checkoutStarted,
  );
  const directItems = directItemsQuery.data?.isValid ? directItemsQuery.data.items : [];
  const selectedIds = isDirectCheckout
    ? directItems.map((item) => item.id)
    : checkout.checkoutStarted
      ? checkout.cartItemIds.filter((id) =>
          cartGroups.orderableItems.some((item) => item.id === id),
        )
      : [];
  const selectedItems = isDirectCheckout
    ? directItems
    : cartItems.filter((item) => selectedIds.includes(item.id));
  const checkoutItems = isDirectCheckout ? directItems : cartItems;
  const serverItems = buildServerCheckoutItems(selectedItems);
  const paymentMethod = checkout.paymentMethod;
  const [couponId, setCouponId] = useState<string | null>(checkout.couponId);
  // 옵션(SKU)별 상품 쿠폰 선택. 한 쿠폰은 한 옵션에만 쓸 수 있습니다.
  const [itemCouponIds, setItemCouponIds] = useState<ItemCouponSelection>({});
  const [isItemCouponCleared, setIsItemCouponCleared] = useState(false);
  // 미리보기가 쿠폰·적립금 코드로 거절돼 선택을 해제했을 때 보여 줄 로컬 문구
  const [previewRejectionMessage, setPreviewRejectionMessage] = useState<string | null>(null);
  const [pointsInput, setPointsInput] = useState(
    checkout.pointsToUse ? String(checkout.pointsToUse) : '0',
  );
  const [acceptedTerms, setAcceptedTerms] = useState<Record<RequiredTerm, boolean>>({
    order: false,
    privacy: false,
    payment: false,
  });
  const [paymentFormMemberId, setPaymentFormMemberId] = useState<string | null>(member?.id ?? null);
  const [orderError, setOrderError] = useState<OrderError | null>(null);
  // 접수 안내는 완료 처리로 세대가 바뀌어도 남아야 하므로 세대 없이 다음 주문 시도 전까지 유지합니다.
  const [orderNotice, setOrderNotice] = useState<string | null>(null);
  // 쿠폰 해제·적립금 해제·금액 재조회 안내. 사용자 동작 결과를 role="status"/"alert"로 알립니다.
  const [couponNotice, setCouponNotice] = useState<'cleared' | null>(null);
  const [isPointsClearedNotice, setIsPointsClearedNotice] = useState(false);
  const [isPreviewRefreshedNotice, setIsPreviewRefreshedNotice] = useState(false);
  // 재조회 중에도 옵션이 사라지지 않도록 마지막으로 성공한 미리보기를 회원별로 보관합니다.
  const [lastGoodPreview, setLastGoodPreview] = useState<{
    memberId: string;
    preview: OrderPreview;
  } | null>(null);
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const activeOrderControllerRef = useRef<AbortController | null>(null);
  const previousMemberIdRef = useRef<string | null>(member?.id ?? null);
  const isOrdering = checkout.isOrderPending || isCartOperationPending;
  const error = orderError?.generation === checkout.checkoutGeneration ? orderError.message : '';

  useEffect(() => {
    if (memberStatus === 'loading') return;
    const nextMemberId = member?.id ?? null;
    if (previousMemberIdRef.current !== nextMemberId) {
      activeOrderControllerRef.current?.abort();
      previousMemberIdRef.current = nextMemberId;
      setPaymentFormMemberId(nextMemberId);
      setCouponId(null);
      setItemCouponIds({});
      setPreviewRejectionMessage(null);
      setPointsInput('0');
      setAcceptedTerms({ order: false, privacy: false, payment: false });
      setOrderError(null);
    }
  }, [member?.id, memberStatus]);

  const couponPolicyPreview =
    lastGoodPreview?.memberId === member?.id ? lastGoodPreview?.preview : undefined;
  // 쿠폰과 적립금을 함께 쓸 수 없는 정책이면 쿠폰 선택 중에는 적립금 0으로 미리보기를 요청합니다.
  const hasItemCoupon = Object.keys(itemCouponIds).length > 0;
  const isPointsLockedByCoupon =
    couponPolicyPreview?.couponWithPointsAllowed === false && (couponId !== null || hasItemCoupon);
  // 상품 쿠폰과 주문 쿠폰을 함께 쓸 수 없는 정책이면 한쪽을 고른 동안 다른 쪽을 막습니다(자동 해제하지 않음).
  const isExclusiveCouponPolicy = couponPolicyPreview?.productAndOrderCouponAllowed === false;
  const requestedPoints = isPointsLockedByCoupon ? 0 : Math.max(0, Number(pointsInput) || 0);
  const isCheckoutMemberDataReady =
    Boolean(member) &&
    memberStatus === 'ready' &&
    checkout.checkoutOwnerMemberId === member?.id &&
    paymentFormMemberId === member?.id;
  const previewQuery = useOrderPreviewQuery(
    {
      items: applyItemCoupons(serverItems ?? [], isCheckoutMemberDataReady ? itemCouponIds : {}),
      zipCode: isCheckoutMemberDataReady ? (checkout.shippingAddress?.postalCode ?? null) : null,
      memberCouponId:
        isCheckoutMemberDataReady && couponId && /^\d+$/.test(couponId) ? Number(couponId) : null,
      pointsToUse: isCheckoutMemberDataReady ? requestedPoints : 0,
    },
    isCheckoutMemberDataReady && Boolean(checkout.shippingAddress) && Boolean(serverItems?.length),
  );
  const currentPreview = previewQuery.isFetching ? undefined : previewQuery.data;
  const pointsBalance = currentPreview?.pointBalance;
  const hasPointBalance = typeof pointsBalance === 'number';
  const pointsToUse = currentPreview?.pointsUsed ?? requestedPoints;
  const orderCouponOptions = selectOrderCouponOptions(couponPolicyPreview?.availableCoupons ?? []);
  const isCouponListLoading = !couponPolicyPreview && !previewQuery.isError;
  const selectedOrderCoupon = couponId
    ? orderCouponOptions.find((coupon) => String(coupon.memberCouponId) === couponId)
    : undefined;
  const isOrderCouponBlockedByItemCoupon = isExclusiveCouponPolicy && hasItemCoupon;
  const isItemCouponBlockedByOrderCoupon = isExclusiveCouponPolicy && couponId !== null;
  const hasProductCouponOption = (couponPolicyPreview?.availableCoupons ?? []).some(
    (coupon) => coupon.couponType === 'PRODUCT',
  );
  const selectedItemCouponIdSet = new Set(Object.values(itemCouponIds));
  const areTermsAccepted = REQUIRED_TERMS.every((term) => acceptedTerms[term]);
  const selectedPaymentMethod = options
    ? resolveAvailablePaymentMethod(paymentMethod, options.paymentMethods)
    : null;

  const toggleAllTerms = (checked: boolean) =>
    setAcceptedTerms({ order: checked, privacy: checked, payment: checked });
  const toggleTerm = (term: RequiredTerm, checked: boolean) =>
    setAcceptedTerms((current) => ({ ...current, [term]: checked }));

  // 아래 세 가지는 서버 미리보기 응답에서 파생되는 상태 보정이라 렌더 중 조건부 setState로 처리합니다(effect 연쇄 렌더 방지).
  // 1) 재조회가 끝난 최신 미리보기만 기억합니다. 응답은 요청 키별이라 오래된 응답이 최신 선택을 덮지 않습니다.
  if (
    member &&
    !previewQuery.isFetching &&
    previewQuery.data &&
    (lastGoodPreview?.memberId !== member.id || lastGoodPreview.preview !== previewQuery.data)
  ) {
    setLastGoodPreview({ memberId: member.id, preview: previewQuery.data });
  }
  // 2) 선택한 쿠폰이 목록에서 사라졌거나 적용 불가가 되면 해제하고 알립니다.
  if (couponId && !previewQuery.isFetching && previewQuery.data) {
    const stillApplicable = selectOrderCouponOptions(previewQuery.data.availableCoupons).some(
      (coupon) => String(coupon.memberCouponId) === couponId && coupon.applicable,
    );
    if (!stillApplicable) {
      setCouponId(null);
      setCouponNotice('cleared');
    }
  }
  // 2-1) 미리보기가 문서화된 쿠폰·적립금 코드로 거절되면 선택을 해제해 새 요청으로 복구합니다. 서버 message는 쓰지 않습니다.
  const previewRejection = previewQuery.isError
    ? getCouponPreviewErrorMessage(previewQuery.error)
    : null;
  if (previewRejection && !previewQuery.isFetching) {
    const isPointsRejection =
      previewQuery.error instanceof ApiError &&
      previewQuery.error.serverCode?.startsWith('POINTS_') === true;
    if (isPointsRejection ? pointsInput !== '0' : couponId !== null || hasItemCoupon) {
      if (isPointsRejection) {
        setPointsInput('0');
      } else {
        setCouponId(null);
        setItemCouponIds({});
      }
      setPreviewRejectionMessage(previewRejection);
    }
  }
  // 2-2) 상품 쿠폰도 같은 방식으로, 서버 목록에서 사라졌거나 적용 불가가 된 품목 선택만 해제합니다.
  if (hasItemCoupon && !previewQuery.isFetching && previewQuery.data) {
    const freshCoupons = previewQuery.data.availableCoupons;
    const retainedEntries = Object.entries(itemCouponIds).filter(([skuId, memberCouponId]) =>
      selectProductCouponOptions(freshCoupons, Number(skuId)).some(
        (coupon) => String(coupon.memberCouponId) === memberCouponId && coupon.applicable,
      ),
    );
    if (retainedEntries.length !== Object.keys(itemCouponIds).length) {
      setItemCouponIds(Object.fromEntries(retainedEntries));
      setIsItemCouponCleared(true);
    }
  }
  // 3) 쿠폰과 적립금을 함께 쓸 수 없는 정책에서 쿠폰을 고르면 입력된 적립금을 0으로 되돌리고 한 번 알립니다.
  if (isPointsLockedByCoupon && pointsInput !== '0') {
    if (Number(pointsInput) > 0) setIsPointsClearedNotice(true);
    setPointsInput('0');
  }

  const handleOrder = async () => {
    const isSelectionReadyForSubmission =
      checkout.isSelectionReady &&
      checkout.checkoutStarted &&
      (isDirectCheckout
        ? checkout.directLines.length > 0 &&
          !directItemsQuery.isPending &&
          !directItemsQuery.isFetching &&
          directItemsQuery.data?.isValid === true &&
          directItems.length > 0
        : hasRestored && selectedIds.length > 0);
    if (!isCheckoutMemberDataReady || !isSelectionReadyForSubmission) {
      setOrderError({
        generation: checkout.checkoutGeneration,
        message: '회원 세션과 주문 정보를 다시 확인해 주세요.',
      });
      return;
    }
    if (
      !member ||
      !checkout.shippingAddress ||
      !options ||
      !currentPreview ||
      previewQuery.isError ||
      selectedIds.length === 0 ||
      !areTermsAccepted ||
      isOrdering
    )
      return;
    const requestId = checkout.beginOrderRequest(checkout.checkoutGeneration);
    if (requestId === null) return;
    setOrderError(null);
    setOrderNotice(null);
    setIsPreviewRefreshedNotice(false);
    const safePoints = currentPreview?.pointsUsed ?? 0;
    const expectedGeneration = checkout.setPayment(
      selectedPaymentMethod ?? 'creditCard',
      couponId,
      safePoints,
      requestId,
    );
    // 키 생성(randomUUID)과 해시도 실패할 수 있으므로 요청 상태를 풀 수 있도록 이 try 안에서 만듭니다.
    let attempt: StartedOrderAttempt | null = null;
    let isOrderRequestSent = false;
    // 타임아웃은 이 컨트롤러로 요청을 끊습니다. 끊긴 요청은 접수 여부를 모르므로 전송 후 미확인으로 남깁니다.
    const orderRequestController = new AbortController();
    activeOrderControllerRef.current = orderRequestController;
    let orderTimeoutId: ReturnType<typeof setTimeout> | undefined;
    let createdReceipt: OrderReceipt;
    let acceptedAttempt: StartedOrderAttempt;
    const serverOrderInput = {
      items: applyItemCoupons(serverItems ?? [], itemCouponIds),
      delivery: {
        recipient: checkout.shippingAddress.recipientName,
        recipientPhone: checkout.shippingAddress.phone,
        zipCode: checkout.shippingAddress.postalCode,
        address: checkout.shippingAddress.address1,
        ...(checkout.shippingAddress.address2
          ? { addressDetail: checkout.shippingAddress.address2 }
          : {}),
        ...(resolveDeliveryRequestLabel(options.deliveryRequests, checkout.deliveryRequest)
          ? {
              deliveryRequest: resolveDeliveryRequestLabel(
                options.deliveryRequests,
                checkout.deliveryRequest,
              ),
            }
          : {}),
      },
      memberCouponId: couponId && /^\d+$/.test(couponId) ? Number(couponId) : null,
      pointsToUse: safePoints,
    };
    try {
      // 서버로 가는 값이 같으면 결제 수단만 바꾼 재시도도 같은 키를 씁니다.
      const fingerprint = JSON.stringify(serverOrderInput) ?? '';
      const fingerprintHash = await hashOrderFingerprint(fingerprint);
      // 판정과 진행 중 표식 기록은 같은 잠금 안에서 동기적으로 합니다. 두 번째 제출이 판정과 기록 사이에 끼어들 수 없습니다.
      const startedAttempt = await runWithOrderRecordLock(() => {
        // 타임아웃 시계는 표식의 시도 시각(attemptedAt)과 같은 시점(잠금 안)에 시작합니다. 가드는 attemptedAt+2분까지입니다.
        const attemptedAt = new Date().toISOString();
        const started = startOrderAttempt({
          memberId: member.id,
          fingerprintHash,
          attemptedAt,
          now: Date.now(),
          createKey: () => globalThis.crypto.randomUUID(),
        });
        if (started !== null) {
          orderTimeoutId = setTimeout(() => {
            orderRequestController.abort();
          }, ORDER_REQUEST_TIMEOUT_MS);
        }
        return started;
      });
      // 접수 여부를 모르는 주문이 있거나 저장 값이 손상됐으면 같은 내용이라도 보내지 않습니다.
      if (startedAttempt === null) {
        setOrderNotice(ORDER_LIST_CHECK_MESSAGE);
        checkout.finishOrderRequest(requestId);
        return;
      }
      attempt = startedAttempt;
      // 주문 클라이언트를 얻지 못하면 요청 전 실패입니다. 바깥 catch가 이 시도의 진행 중 표식을 되돌립니다.
      const api = await getShopApi();
      // 클라이언트를 얻는 동안 시간 초과로 끊겼다면 요청을 보내지 않습니다. 전송 전 실패로 되돌립니다.
      if (orderRequestController.signal.aborted) {
        throw new DOMException('주문 요청 시간이 초과되었습니다.', 'AbortError');
      }
      isOrderRequestSent = true;
      acceptedAttempt = startedAttempt;
      if (!serverItems?.length) throw new ApiError('VALIDATION', '주문 상품 옵션을 확인해 주세요.');
      createdReceipt = await api.orders.createFromCheckout(serverOrderInput, startedAttempt.key, {
        signal: orderRequestController.signal,
      });
      try {
        const detail = api.orders.getBuyerDetail
          ? await api.orders.getBuyerDetail(createdReceipt.orderNumber, {
              signal: orderRequestController.signal,
            })
          : null;
        if (detail && detail.totalAmount === createdReceipt.paymentTotal) {
          createdReceipt = {
            ...createdReceipt,
            productTotal: detail.itemAmount,
            discountTotal: detail.discountAmount,
            couponDiscountAmount: detail.couponDiscountAmount,
            businessDiscountAmount: detail.businessDiscountAmount,
            firstPurchaseDiscountAmount: detail.firstPurchaseDiscountAmount,
            shippingFee: detail.shippingFee,
          };
        }
      } catch {
        // 주문 접수는 201 응답이 기준입니다. 상세 조회 실패 시에는 서버가 준 주문 금액만 사용합니다.
      }
      clearTimeout(orderTimeoutId);
    } catch (orderFailure: unknown) {
      clearTimeout(orderTimeoutId);
      const failedAttempt = attempt;
      const outcome = classifyOrderFailure(orderFailure, isOrderRequestSent);
      // 401은 세션 만료로 보고 원인이 드러나는 안내를 씁니다. 그 밖의 미확인은 기존 접수 확인 안내를 씁니다.
      const unverifiedNotice =
        orderFailure instanceof ApiError && orderFailure.status === 401
          ? SESSION_EXPIRED_UNVERIFIED_MESSAGE
          : ACCEPTANCE_UNKNOWN_MESSAGE;
      try {
        if (failedAttempt && outcome === 'unverified') {
          // 서버가 이미 접수했을 수 있으므로 미확인 표식을 이 시도 기준으로 남깁니다. 실패로 표시하지 않습니다.
          // 전송 뒤 접수 여부를 모르는 모든 경우(타임아웃·네트워크·5xx·403·429 등)는 진행 중 가드를 보낸 시각부터 2분까지 유지합니다.
          await runWithOrderRecordLock(() => {
            recordOrderAttemptUnverified(failedAttempt.memberId, {
              attemptedAt: failedAttempt.attemptedAt,
              key: failedAttempt.key,
            });
            writeOrderNotice({
              kind: 'unverified',
              memberId: failedAttempt.memberId,
              createdAt: new Date().toISOString(),
            });
          });
          void invalidateOrderListQueries(queryClient, member.id);
          setOrderNotice(unverifiedNotice);
        } else {
          if (failedAttempt && outcome === 'rejected') {
            // 서버가 주문을 만들지 않았다고 확정된 경우에만 이 시도의 기록을 지웁니다.
            await runWithOrderRecordLock(() =>
              clearOwnOrderAttempt(failedAttempt.memberId, {
                key: failedAttempt.key,
                attemptedAt: failedAttempt.attemptedAt,
              }),
            );
          }
          if (failedAttempt && outcome === 'notProcessed') {
            // 처리 전 거절이거나 요청 전 실패이므로 이 시도의 진행 중 표식만 되돌립니다.
            await runWithOrderRecordLock(() =>
              revertOrderAttemptInFlight(failedAttempt.memberId, failedAttempt.attemptedAt),
            );
          }
          if (outcome === 'rejected' && shouldRefreshPreviewAfterFailure(orderFailure)) {
            // 쿠폰·적립금·첫 구매 할인이 서버 판단과 달라졌으므로 금액을 서버에서 다시 받아 옵니다.
            setIsPreviewRefreshedNotice(true);
            void previewQuery.refetch();
          }
          if (checkout.isOrderRequestCurrent(requestId, expectedGeneration)) {
            setOrderError({
              generation: expectedGeneration,
              message:
                getOrderRejectionMessage(orderFailure) ??
                '주문을 완료하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.',
            });
          }
        }
      } catch {
        // 표식 기록(잠금 포함)이 실패했습니다. 처리되지 않은 rejection은 남기지 않습니다.
        if (outcome === 'unverified') {
          // 전송 뒤 미확인이면 접수 확인 안내와 확인 필요 알림을 남깁니다. 진행 중 표식은 시작 단계에서 이미 남아 있어 2분 가드가 유지됩니다.
          writeOrderNotice({
            kind: 'unverified',
            memberId: member.id,
            createdAt: new Date().toISOString(),
          });
          void invalidateOrderListQueries(queryClient, member.id);
          setOrderNotice(unverifiedNotice);
        } else if (checkout.isOrderRequestCurrent(requestId, expectedGeneration)) {
          // rejected·notProcessed의 잠금 실패는 이전 시도의 표식이 남은 상태입니다. 차단과 알림은 그대로 두고 확인 안내만 씁니다.
          setOrderNotice(PREVIOUS_ATTEMPT_CHECK_MESSAGE);
        }
      } finally {
        // 잠금 호출이 실패해도 주문 중 상태가 남지 않도록 항상 풉니다. finishOrderRequest는 이 요청일 때만 상태를 바꿉니다.
        checkout.finishOrderRequest(requestId);
        if (activeOrderControllerRef.current === orderRequestController) {
          activeOrderControllerRef.current = null;
        }
      }
      return;
    }

    // 여기부터는 주문이 접수된 뒤입니다(201). 이후 처리가 실패해도 주문 실패로 표시하지 않습니다.
    const reportAcceptedOrder = () => {
      const orderedAttempt = acceptedAttempt;
      void runWithOrderRecordLock(() => {
        clearOwnOrderAttempt(member.id, {
          key: orderedAttempt.key,
          attemptedAt: orderedAttempt.attemptedAt,
        });
        writeOrderNotice({
          kind: 'accepted',
          memberId: member.id,
          orderNo: createdReceipt.orderNumber,
          createdAt: new Date().toISOString(),
        });
      });
      void invalidateOrderListQueries(queryClient, member.id);
      setOrderNotice(ACCEPTED_MESSAGE);
    };
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.products.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.coupons.all }),
        invalidateOrderListQueries(queryClient, member.id),
      ]);
      const paymentLabel =
        options.paymentMethods.find((method) => method.id === selectedPaymentMethod)?.label ??
        '선택한 결제 수단';
      if (!checkout.isOrderRequestCurrent(requestId, expectedGeneration)) {
        reportAcceptedOrder();
        return;
      }
      const didCompleteCheckout = checkout.completeCheckout(
        {
          ...createdReceipt,
          paymentMethod: selectedPaymentMethod ?? 'creditCard',
          paymentMethodLabel: paymentLabel,
          shippingAddress: checkout.shippingAddress,
        },
        expectedGeneration,
        requestId,
      );
      if (!didCompleteCheckout) {
        reportAcceptedOrder();
        return;
      }
      router.push('/checkout/complete');
      // 완료 화면으로 넘긴 뒤에만 이 시도의 재시도 기록을 지웁니다. 다른 시도의 표식은 건드리지 않습니다.
      const completedAttempt = acceptedAttempt;
      void runWithOrderRecordLock(() =>
        clearOwnOrderAttempt(member.id, {
          key: completedAttempt.key,
          attemptedAt: completedAttempt.attemptedAt,
        }),
      );
    } catch {
      reportAcceptedOrder();
    } finally {
      checkout.finishOrderRequest(requestId);
      if (activeOrderControllerRef.current === orderRequestController) {
        activeOrderControllerRef.current = null;
      }
    }
  };

  if (!isDirectCheckout && restoreError && !orderCleanupError) {
    return (
      <CheckoutPageShell>
        <CheckoutNotice>
          장바구니 상품을 복원하지 못했습니다. 장바구니로 돌아가 다시 확인하거나 복원을 다시 시도해
          주세요.
        </CheckoutNotice>
        <div className="mt-24 flex flex-wrap gap-8">
          <Button variant="secondary" disabled={isOrdering} onClick={retryRestore}>
            장바구니 복원 다시 시도
          </Button>
          {isOrdering ? (
            <span aria-disabled="true" className="text-body-s text-text-3">
              주문 처리 중입니다.
            </span>
          ) : (
            <Link href="/cart" className={buttonClassName({ variant: 'secondary', size: 'm' })}>
              장바구니로 돌아가기
            </Link>
          )}
        </div>
      </CheckoutPageShell>
    );
  }
  if (memberStatus === 'error') {
    return (
      <CheckoutPageShell>
        <CheckoutPageTitle>주문/결제</CheckoutPageTitle>
        <CheckoutNotice>
          회원 세션을 확인하지 못했습니다. 회원 정보와 배송지를 보호하기 위해 입력 영역을
          숨겼습니다.
        </CheckoutNotice>
        <div className="mt-24 flex flex-wrap items-center gap-8">
          <Button variant="secondary" onClick={() => void refreshMember()}>
            회원 정보 다시 확인
          </Button>
          <Link
            href="/login?redirect=%2Fcheckout%2Fpayment"
            className={buttonClassName({ size: 'm' })}
          >
            로그인
          </Link>
        </div>
      </CheckoutPageShell>
    );
  }
  if (
    memberStatus === 'loading' ||
    (Boolean(member) && !isCheckoutMemberDataReady) ||
    !checkout.isSelectionReady ||
    (!isDirectCheckout && !hasRestored) ||
    (isDirectCheckout &&
      checkout.directLines.length > 0 &&
      (directItemsQuery.isPending || directItemsQuery.isFetching)) ||
    (!hasOptionsError && optionsQuery.isPending)
  ) {
    return (
      <CheckoutPageShell>
        <div aria-busy="true" className="h-600 animate-pulse rounded-12 bg-surface" />
      </CheckoutPageShell>
    );
  }
  if (hasOptionsError) {
    return (
      <CheckoutPageShell>
        <CheckoutPageTitle>주문/결제</CheckoutPageTitle>
        <div className="flex flex-col items-start gap-12">
          {hasOptionsError ? (
            <div className="flex w-full flex-col items-start gap-8 sm:flex-row sm:items-center">
              <NoticeInline tone="danger" role="alert" className="w-full sm:flex-1">
                주문서 선택지를 확인할 수 없습니다. 다시 시도해 주세요.
              </NoticeInline>
              <Button
                variant="secondary"
                size="s"
                disabled={optionsQuery.isFetching}
                onClick={() => void optionsQuery.refetch()}
              >
                {optionsQuery.isFetching ? '불러오는 중…' : '다시 시도'}
              </Button>
            </div>
          ) : null}
        </div>
      </CheckoutPageShell>
    );
  }
  if (!options) {
    return (
      <CheckoutPageShell>
        <CheckoutNotice>
          결제 선택지를 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.
        </CheckoutNotice>
        <Button
          variant="secondary"
          size="s"
          className="mt-16"
          disabled={optionsQuery.isFetching}
          onClick={() => void optionsQuery.refetch()}
        >
          {optionsQuery.isFetching ? '불러오는 중…' : '다시 시도'}
        </Button>
      </CheckoutPageShell>
    );
  }
  if (!member) {
    return (
      <CheckoutPageShell>
        <CheckoutPageTitle>주문/결제</CheckoutPageTitle>
        <CheckoutNotice>
          쿠폰·적립금·주문자 정보 확인과 주문 접수는 로그인 후 이용할 수 있습니다.
        </CheckoutNotice>
        <div className="mt-24">
          <Link
            href="/login?redirect=%2Fcheckout%2Fpayment"
            className={buttonClassName({ size: 'm' })}
          >
            로그인
          </Link>
        </div>
      </CheckoutPageShell>
    );
  }
  if (isDirectCheckout && directItemsQuery.isError) {
    return (
      <CheckoutPageShell>
        <CheckoutPageTitle>주문/결제</CheckoutPageTitle>
        <NoticeInline tone="danger" role="alert">
          바로 구매 상품을 최신 정보로 확인하지 못했습니다. 다시 시도해 주세요.
        </NoticeInline>
        <div className="mt-24 flex flex-wrap gap-8">
          <Button
            variant="secondary"
            onClick={() => void directItemsQuery.refetch()}
            disabled={isOrdering || directItemsQuery.isFetching}
          >
            {directItemsQuery.isFetching ? '불러오는 중…' : '상품 정보 다시 확인'}
          </Button>
          {isOrdering ? (
            <span aria-disabled="true" className="text-body-s text-text-3">
              주문 처리 중입니다.
            </span>
          ) : (
            <Link href="/search" className={buttonClassName({ variant: 'secondary', size: 'm' })}>
              상품 다시 선택
            </Link>
          )}
        </div>
      </CheckoutPageShell>
    );
  }
  if (isDirectCheckout && directItemsQuery.data && !directItemsQuery.data.isValid) {
    return (
      <CheckoutPageShell>
        <CheckoutPageTitle>주문/결제</CheckoutPageTitle>
        <NoticeInline tone="danger" role="alert">
          선택한 상품이나 옵션을 더 이상 바로 구매할 수 없습니다. 상품을 다시 선택해 주세요.
        </NoticeInline>
        {isOrdering ? (
          <span aria-disabled="true" className="mt-24 text-body-s text-text-3">
            주문 처리 중입니다.
          </span>
        ) : (
          <Link
            href="/search"
            className={buttonClassName({ variant: 'secondary', size: 'm' }) + ' mt-24'}
          >
            상품 다시 선택
          </Link>
        )}
      </CheckoutPageShell>
    );
  }
  if (!checkout.shippingAddress || selectedIds.length === 0) {
    return (
      <CheckoutPageShell>
        <h1 className="text-h1">주문/결제</h1>
        <p className="mt-16 text-body-m text-text-2">배송지나 주문할 상품이 없습니다.</p>
        {orderNotice ? <OrderNoticeLine message={orderNotice} className="mt-16" /> : null}
        {isOrdering ? (
          <span aria-disabled="true" className="mt-24 text-body-s text-text-3">
            주문 처리 중입니다.
          </span>
        ) : (
          <Link
            href="/checkout/shipping"
            className={buttonClassName({ variant: 'secondary', size: 'm' }) + ' mt-24'}
          >
            배송지 단계로 돌아가기
          </Link>
        )}
      </CheckoutPageShell>
    );
  }

  return (
    <CheckoutPageShell>
      <CheckoutPageTitle>주문/결제</CheckoutPageTitle>
      <CheckoutNotice>
        주문을 접수하면 결제는 아직 진행되지 않습니다. 결제 연동은 추후 제공됩니다.
      </CheckoutNotice>
      <div className="mt-24 grid items-start gap-24 lg:grid-cols-[minmax(0,1fr)_416px]">
        <div className="flex min-w-0 flex-col gap-20">
          <CheckoutSection
            title={`주문 상품 (${selectedItems.length})`}
            aside={
              <details open={hasProductCouponOption || undefined}>
                <summary className="cursor-pointer rounded-4 text-caption text-text-2 focus-ring">
                  상품 보기
                </summary>
                <ul className="mt-12 divide-y divide-line">
                  {selectedItems.map((item, itemIndex) => {
                    const itemSkuId = serverItems?.[itemIndex]?.skuId;
                    const productCouponOptions =
                      itemSkuId === undefined
                        ? []
                        : selectProductCouponOptions(
                            couponPolicyPreview?.availableCoupons ?? [],
                            itemSkuId,
                          );
                    const selectedItemCouponId =
                      itemSkuId === undefined ? undefined : itemCouponIds[itemSkuId];
                    const selectedItemCoupon = productCouponOptions.find(
                      (coupon) => String(coupon.memberCouponId) === selectedItemCouponId,
                    );
                    return (
                      <li key={item.id} className="py-8 text-body-s">
                        <div className="flex justify-between gap-12">
                          <span>
                            {item.product.name} · {item.quantity}개
                          </span>
                          <span>
                            {isDirectCheckout
                              ? '확인 필요'
                              : formatOptionalAmount(
                                  serverCart?.items.find(
                                    (serverItem) => `server-cart-${serverItem.skuId}` === item.id,
                                  )?.amount ?? null,
                                )}
                          </span>
                        </div>
                        {itemSkuId !== undefined && productCouponOptions.length > 0 ? (
                          <div className="mt-8">
                            <OrderCouponSelect
                              size="item"
                              label={`${item.product.name} 상품 쿠폰`}
                              coupons={productCouponOptions}
                              value={selectedItemCouponId ?? null}
                              blockedCouponIds={selectedItemCouponIdSet}
                              disabled={isOrdering || isItemCouponBlockedByOrderCoupon}
                              isBusy={previewQuery.isFetching}
                              helperText={
                                isItemCouponBlockedByOrderCoupon
                                  ? '주문 쿠폰을 사용 중이라 상품 쿠폰은 함께 쓸 수 없어요.'
                                  : undefined
                              }
                              onChange={(nextCouponId) => {
                                setPreviewRejectionMessage(null);
                                setIsItemCouponCleared(false);
                                setIsPointsClearedNotice(false);
                                setItemCouponIds((current) => {
                                  const { [itemSkuId]: _removed, ...rest } = current;
                                  return nextCouponId
                                    ? { ...rest, [itemSkuId]: nextCouponId }
                                    : rest;
                                });
                              }}
                            />
                            {selectedItemCoupon ? (
                              <p className="mt-4 text-caption text-success">
                                상품 쿠폰 {selectedItemCoupon.name} 적용
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </details>
            }
          >
            <p className="text-body-s text-text-2">
              선택한 주문 가능 상품 {selectedItems.length}개
            </p>
          </CheckoutSection>
          <CheckoutSection
            title="배송지"
            aside={
              isOrdering ? (
                <span aria-disabled="true" className="rounded-4 text-label-s text-text-3">
                  변경
                </span>
              ) : (
                <Link
                  href="/checkout/shipping"
                  className="rounded-4 text-label-s underline focus-ring"
                >
                  변경
                </Link>
              )
            }
          >
            <p className="text-body-s">
              <strong>{checkout.shippingAddress.recipientName}</strong>
              <span className="ml-8 text-text-2">{checkout.shippingAddress.phone}</span>
            </p>
            <p className="mt-8 text-body-s">
              {checkout.shippingAddress.postalCode} {checkout.shippingAddress.address1}{' '}
              {checkout.shippingAddress.address2}
            </p>
            {checkout.deliveryRequest ? (
              <p className="mt-8 text-body-s text-text-2">
                요청사항:{' '}
                {options.deliveryRequests.find((option) => option.id === checkout.deliveryRequest)
                  ?.label ?? checkout.deliveryRequest}
              </p>
            ) : null}
          </CheckoutSection>
          <CheckoutSection title="할인">
            {previewQuery.isError ? (
              <div className="mb-12 flex flex-wrap items-center gap-8">
                {previewRejectionMessage ? null : (
                  <NoticeInline tone="danger" role="alert">
                    쿠폰 정보를 불러오지 못했어요. 다시 시도해 주세요.
                  </NoticeInline>
                )}
                <Button
                  variant="secondary"
                  size="s"
                  disabled={previewQuery.isFetching || isOrdering}
                  onClick={() => void previewQuery.refetch()}
                >
                  다시 시도
                </Button>
              </div>
            ) : null}
            {couponNotice === 'cleared' ? (
              <NoticeInline tone="warning" role="status" className="mb-12">
                선택한 쿠폰을 사용할 수 없게 되어 해제했어요.
              </NoticeInline>
            ) : null}
            {previewRejectionMessage ? (
              <NoticeInline tone="warning" role="alert" className="mb-12">
                {previewRejectionMessage}
              </NoticeInline>
            ) : null}
            {isExclusiveCouponPolicy ? (
              <NoticeInline tone="info" className="mb-12">
                상품 쿠폰과 주문 쿠폰은 둘 중 하나만 쓸 수 있어요.
              </NoticeInline>
            ) : null}
            {isItemCouponCleared ? (
              <NoticeInline tone="warning" role="status" className="mb-12">
                선택한 상품 쿠폰을 사용할 수 없게 되어 해제했어요.
              </NoticeInline>
            ) : null}
            <OrderCouponSelect
              label="주문 쿠폰"
              coupons={orderCouponOptions}
              value={couponId}
              disabled={isOrdering || isOrderCouponBlockedByItemCoupon}
              isLoading={isCouponListLoading}
              isBusy={previewQuery.isFetching}
              emptyLabel="사용 가능한 주문 쿠폰이 없어요"
              helperText={
                isOrderCouponBlockedByItemCoupon
                  ? '상품 쿠폰을 사용 중이라 주문 쿠폰은 함께 쓸 수 없어요.'
                  : undefined
              }
              onChange={(nextCouponId) => {
                setPreviewRejectionMessage(null);
                setCouponNotice(null);
                setIsPointsClearedNotice(false);
                setCouponId(nextCouponId);
              }}
            />
            <p aria-live="polite" className="mt-8 min-h-20 text-caption text-text-2">
              {selectedOrderCoupon
                ? currentPreview
                  ? `쿠폰 할인 ${formatKrw(currentPreview.couponDiscountAmount)} 적용`
                  : '할인액 확인 중…'
                : ''}
            </p>
            {isPointsClearedNotice ? (
              <NoticeInline tone="info" role="status" className="mt-8">
                쿠폰을 선택해 적립금 사용이 해제됐어요.
              </NoticeInline>
            ) : null}
            <div className="mt-16 grid gap-8 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <TextField
                label="적립금"
                type="number"
                disabled={isOrdering || !hasPointBalance || isPointsLockedByCoupon}
                inputMode="numeric"
                min={0}
                max={currentPreview?.maxUsablePoints ?? 0}
                value={pointsInput}
                onChange={(event) => setPointsInput(event.target.value.replace(/\D/g, ''))}
                helperText={
                  isPointsLockedByCoupon
                    ? '쿠폰과 적립금은 함께 쓸 수 없어요. 쿠폰을 해제하면 적립금을 쓸 수 있어요.'
                    : hasPointBalance
                      ? `보유 적립금 ${formatKrw(pointsBalance)}`
                      : '적립금 정보가 제공되지 않아 사용할 수 없습니다.'
                }
              />
              <Button
                variant="secondary"
                size="s"
                className="mb-24"
                disabled={isOrdering || !hasPointBalance || isPointsLockedByCoupon}
                onClick={() => {
                  setIsPointsClearedNotice(false);
                  setPointsInput(String(currentPreview?.maxUsablePoints ?? 0));
                }}
              >
                전액 사용
              </Button>
            </div>
          </CheckoutSection>
          <NoticeInline tone="info">
            결제 수단 선택과 승인은 결제 연동 후 진행할 수 있습니다.
          </NoticeInline>
          <CheckoutSection
            title="주문 동의"
            aside={
              <Checkbox
                checked={areTermsAccepted}
                disabled={isOrdering}
                onChange={(event) => toggleAllTerms(event.target.checked)}
              >
                전체 동의
              </Checkbox>
            }
          >
            <div className="flex flex-col gap-12">
              <Checkbox
                checked={acceptedTerms.order}
                disabled={isOrdering}
                onChange={(event) => toggleTerm('order', event.target.checked)}
              >
                주문 상품 및 결제 금액을 확인했습니다. (필수)
              </Checkbox>
              <div className="flex flex-wrap items-center justify-between gap-8">
                <Checkbox
                  checked={acceptedTerms.privacy}
                  disabled={isOrdering}
                  onChange={(event) => toggleTerm('privacy', event.target.checked)}
                >
                  개인정보 수집·이용에 동의합니다. (필수)
                </Checkbox>
                <button
                  type="button"
                  disabled={isOrdering}
                  onClick={() => setIsPrivacyModalOpen(true)}
                  className="min-h-40 rounded-4 px-8 text-caption text-text-2 underline focus-ring"
                >
                  내용 보기
                </button>
              </div>
              <Checkbox
                checked={acceptedTerms.payment}
                disabled={isOrdering}
                onChange={(event) => toggleTerm('payment', event.target.checked)}
              >
                주문 접수에 동의합니다. (필수)
              </Checkbox>
            </div>
            <p className="mt-16 text-caption text-text-3">
              주문이 접수되면 결제 전 상태로 저장됩니다.
            </p>
            <Modal
              isOpen={isPrivacyModalOpen}
              onClose={() => setIsPrivacyModalOpen(false)}
              title="개인정보 수집·이용 동의"
              description="주문 접수와 배송, 결제 안내를 위해 필요한 정보를 처리합니다."
              actions={
                <>
                  <Link
                    href="/privacy"
                    className="inline-flex min-h-36 items-center rounded-8 px-12 text-label-m underline focus-ring"
                  >
                    개인정보처리방침
                  </Link>
                  <Button onClick={() => setIsPrivacyModalOpen(false)}>확인</Button>
                </>
              }
            >
              <div className="mt-16 max-h-[60dvh] overflow-y-auto rounded-8 border border-line p-16 text-body-s text-text-2">
                <p>처리 목적: 주문 확인, 결제 처리, 상품 배송과 고객 문의 응대</p>
                <p className="mt-12">
                  처리 항목: 주문자와 수령인 정보, 연락처, 배송지, 주문 상품 정보
                </p>
                <p className="mt-12">
                  보유 기간: 관련 법령에 따른 보관 기간 또는 처리 목적 달성 시까지
                </p>
                <p className="mt-12">
                  실제 주문 접수 시 개인정보를 처리합니다. 자세한 내용은 개인정보처리방침을 확인해
                  주세요.
                </p>
              </div>
            </Modal>
          </CheckoutSection>
          {error ? (
            <p role="alert" className="rounded-8 bg-danger-tint p-12 text-body-s text-danger">
              {error}
            </p>
          ) : null}
          {previewQuery.isError ? (
            <div className="flex flex-wrap items-center gap-8">
              {previewRejectionMessage ? null : (
                <NoticeInline tone="danger" role="alert">
                  주문 금액을 확인하지 못했습니다.
                </NoticeInline>
              )}
              <Button
                variant="secondary"
                size="s"
                disabled={previewQuery.isFetching}
                onClick={() => void previewQuery.refetch()}
              >
                다시 확인
              </Button>
            </div>
          ) : null}
          {isPreviewRefreshedNotice ? (
            <NoticeInline tone="warning" role="alert">
              주문서 금액을 다시 불러왔어요. 할인이 달라졌을 수 있으니 확인 후 다시 주문해 주세요.
            </NoticeInline>
          ) : null}
          {orderNotice ? <OrderNoticeLine message={orderNotice} /> : null}
        </div>
        <CheckoutOrderSummary
          cartItems={checkoutItems}
          selectedCartItemIds={selectedIds}
          options={options}
          serverPreview={currentPreview}
          amountsStatus={previewQuery.isError ? 'error' : currentPreview ? 'ready' : 'loading'}
          pointsToUse={pointsToUse}
          buttonLabel="주문 접수하기"
          buttonDisabled={
            !currentPreview ||
            previewQuery.isFetching ||
            previewQuery.isError ||
            !areTermsAccepted ||
            pointsToUse > (pointsBalance ?? 0) ||
            isOrdering
          }
          isPending={checkout.isOrderPending}
          onSubmit={() => void handleOrder()}
          caption="주문 접수 후 결제는 추후 연동됩니다."
        />
      </div>
    </CheckoutPageShell>
  );
}

function formatOptionalAmount(amount: number | null): string {
  return amount === null ? '확인 필요' : formatKrw(amount);
}

/** 배송 요청 옵션 id는 서버로 보내지 않고 문구로 바꿉니다. 목록에 없으면 직접 입력한 글을 그대로 씁니다. */
function resolveDeliveryRequestLabel(
  deliveryRequestOptions: readonly { id: string; label: string }[],
  deliveryRequest: string,
): string {
  return (
    deliveryRequestOptions.find((option) => option.id === deliveryRequest)?.label ?? deliveryRequest
  );
}

/** 접수됐거나 접수 여부를 모르는 주문이 생기면 해당 회원의 주문 목록 캐시를 다시 불러오게 합니다. */
function invalidateOrderListQueries(queryClient: QueryClient, memberId: string): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.orders.byMember(memberId) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.myPage.byMember(memberId) }),
  ]).then(() => undefined);
}

/** 주문 안내 문구와 주문 내역 링크를 함께 보여 줍니다. 문구는 role=alert로 알립니다. */
function OrderNoticeLine({ message, className }: { message: string; className?: string }) {
  return (
    <NoticeInline
      tone="info"
      role="alert"
      className={cx('flex-wrap items-center justify-between', className)}
    >
      <span>{message}</span>
      <Link href="/mypage/orders" className="rounded-4 text-label-s underline focus-ring">
        주문 내역 보기
      </Link>
    </NoticeInline>
  );
}
