'use client';

import { calculateCartTotals, resolveCartOption } from '@eum/api/cart';
import { ApiError } from '@eum/api/errors';
import { formatKrw } from '@eum/api/price';
import type { Address, CartItem, OrderReceipt, PaymentMethod } from '@eum/api/types';
import { Button, buttonClassName } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { Modal } from '@eum/ui/components/Modal';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { Radio } from '@eum/ui/components/Radio';
import { TextField } from '@eum/ui/components/TextField';
import { cx } from '@eum/ui/lib/cx';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCart } from '@/features/cart/cart-context';
import { useMemberSession } from '@/features/auth/member-session';
import { getShopApi } from '@/lib/shop-api';
import { queryKeys } from '@eum/api/query-keys';
import { getWebApiConfig } from '@/lib/api-config';
import { useCheckout } from './checkout-context';
import {
  CheckoutOrderSummary,
  CheckoutPageShell,
  CheckoutPageTitle,
  CheckoutSection,
  MockOnlyNotice,
} from './checkout-common';
import {
  getCouponDiscount,
  resolveAvailablePaymentMethod,
  resolveCheckoutOptions,
} from './checkout-utils';
import { buildCheckoutOrderLines, buildServerCheckoutItems } from './direct-checkout-items';
import {
  useCheckoutOptionsQuery,
  useCouponsQuery,
  useOrderPreviewQuery,
} from './use-checkout-queries';
import { useDirectCheckoutItems } from './use-direct-checkout-items';
import { writeOrderNotice } from './accepted-order-notice';
import { runWithOrderRecordLock } from './member-record-storage';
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
type ReceiptType = 'cash' | 'tax' | 'none';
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

/** W-07 결제: 쿠폰·적립금·목 결제수단·약관 동의 후 mock receipt만 생성합니다. */
export function PaymentPageView() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isRealMode = getWebApiConfig().mode === 'real';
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
  const couponsQuery = useCouponsQuery();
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
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(checkout.paymentMethod);
  const [couponId, setCouponId] = useState<string | null>(checkout.couponId);
  const [pointsInput, setPointsInput] = useState(
    checkout.pointsToUse ? String(checkout.pointsToUse) : '0',
  );
  const [receiptType, setReceiptType] = useState<ReceiptType>('cash');
  const [businessNumber, setBusinessNumber] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState<Record<RequiredTerm, boolean>>({
    order: false,
    privacy: false,
    payment: false,
  });
  const [paymentFormMemberId, setPaymentFormMemberId] = useState<string | null>(member?.id ?? null);
  const [orderError, setOrderError] = useState<OrderError | null>(null);
  // 접수 안내는 완료 처리로 세대가 바뀌어도 남아야 하므로 세대 없이 다음 주문 시도 전까지 유지합니다.
  const [orderNotice, setOrderNotice] = useState<string | null>(null);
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
      setPointsInput('0');
      setAcceptedTerms({ order: false, privacy: false, payment: false });
      setOrderError(null);
    }
  }, [member?.id, memberStatus]);

  const availableCoupons = couponsQuery.data?.filter((coupon) => !coupon.isUsed) ?? [];
  const selectedCoupon = availableCoupons.find((coupon) => coupon.id === couponId);
  const requestedPoints = Math.max(0, Number(pointsInput) || 0);
  const isCheckoutMemberDataReady =
    Boolean(member) &&
    memberStatus === 'ready' &&
    checkout.checkoutOwnerMemberId === member?.id &&
    paymentFormMemberId === member?.id;
  const previewQuery = useOrderPreviewQuery(
    {
      items: serverItems ?? [],
      zipCode: isCheckoutMemberDataReady ? (checkout.shippingAddress?.postalCode ?? null) : null,
      memberCouponId:
        isCheckoutMemberDataReady && isRealMode && couponId && /^\d+$/.test(couponId)
          ? Number(couponId)
          : null,
      pointsToUse: isCheckoutMemberDataReady && isRealMode ? requestedPoints : 0,
    },
    isRealMode &&
      isCheckoutMemberDataReady &&
      Boolean(checkout.shippingAddress) &&
      Boolean(serverItems?.length),
  );
  const currentPreview = previewQuery.isFetching ? undefined : previewQuery.data;
  const productTotal = isRealMode
    ? (currentPreview?.itemAmount ?? 0)
    : calculateCartTotals(checkoutItems, new Set(selectedIds)).productTotal;
  const pointsBalance = isRealMode ? currentPreview?.pointBalance : member?.pointBalance;
  const hasPointBalance = typeof pointsBalance === 'number';
  const pointsToUse = isRealMode
    ? (currentPreview?.pointsUsed ?? requestedPoints)
    : hasPointBalance
      ? Math.min(requestedPoints, pointsBalance)
      : 0;
  const areTermsAccepted = REQUIRED_TERMS.every((term) => acceptedTerms[term]);
  const selectedPaymentMethod = options
    ? resolveAvailablePaymentMethod(paymentMethod, options.paymentMethods)
    : null;

  const toggleAllTerms = (checked: boolean) =>
    setAcceptedTerms({ order: checked, privacy: checked, payment: checked });
  const toggleTerm = (term: RequiredTerm, checked: boolean) =>
    setAcceptedTerms((current) => ({ ...current, [term]: checked }));

  const handleOrder = async () => {
    if (
      !member ||
      !checkout.shippingAddress ||
      !options ||
      (!isRealMode && !selectedPaymentMethod) ||
      (isRealMode && (!currentPreview || previewQuery.isError || couponsQuery.isError)) ||
      selectedIds.length === 0 ||
      !areTermsAccepted ||
      isOrdering
    )
      return;
    const requestId = checkout.beginOrderRequest(checkout.checkoutGeneration);
    if (requestId === null) return;
    setOrderError(null);
    setOrderNotice(null);
    const couponDiscount = isRealMode
      ? (currentPreview?.discountAmount ?? 0)
      : selectedCoupon
        ? getCouponDiscount(selectedCoupon, productTotal)
        : 0;
    const safePoints = isRealMode
      ? (currentPreview?.pointsUsed ?? 0)
      : Math.min(pointsToUse, Math.max(0, productTotal - couponDiscount));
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
      items: serverItems ?? [],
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
      memberCouponId: isRealMode && couponId && /^\d+$/.test(couponId) ? Number(couponId) : null,
      pointsToUse: safePoints,
    };
    try {
      const orderInput = {
        lines: buildCheckoutOrderLines(selectedItems),
        shippingAddress: checkout.shippingAddress,
        deliveryRequest: resolveDeliveryRequestLabel(
          options.deliveryRequests,
          checkout.deliveryRequest,
        ),
        paymentMethod: selectedPaymentMethod ?? 'creditCard',
        couponId,
        pointsToUse: safePoints,
      };
      // 서버로 가는 값이 같으면 결제 수단만 바꾼 재시도도 같은 키를 씁니다.
      const fingerprint = isRealMode
        ? (JSON.stringify(serverOrderInput) ?? '')
        : buildOrderRequestFingerprint(orderInput);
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
      if (isRealMode) {
        if (!serverItems?.length)
          throw new ApiError('VALIDATION', '주문 상품 옵션을 확인해 주세요.');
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
              shippingFee: detail.shippingFee,
            };
          }
        } catch {
          // 주문 접수는 201 응답이 기준입니다. 상세 조회 실패 시에는 서버가 준 주문 금액만 사용합니다.
        }
      } else {
        createdReceipt = await api.orders.create(
          { ...orderInput, idempotencyKey: startedAttempt.key },
          { signal: orderRequestController.signal },
        );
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
          if (checkout.isOrderRequestCurrent(requestId, expectedGeneration)) {
            setOrderError({
              generation: expectedGeneration,
              message: '주문을 완료하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.',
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
        <MockOnlyNotice>
          장바구니 상품을 복원하지 못했습니다. 장바구니로 돌아가 다시 확인하거나 복원을 다시 시도해
          주세요.
        </MockOnlyNotice>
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
        <MockOnlyNotice>
          회원 세션을 확인하지 못했습니다. 회원 정보와 배송지를 보호하기 위해 입력 영역을
          숨겼습니다.
        </MockOnlyNotice>
        <div className="mt-24 flex flex-col gap-20">
          <CheckoutSection title={`주문 상품 (${selectedItems.length})`}>
            <p className="text-body-s text-text-2">
              {selectedItems.length > 0
                ? `선택한 주문 가능 상품 ${selectedItems.length}개`
                : '주문할 상품을 선택하면 이곳에 표시됩니다.'}
            </p>
          </CheckoutSection>
          <CheckoutSection title="배송지">
            <p className="text-body-s text-text-2">배송지 정보는 로그인 후 확인할 수 있습니다.</p>
          </CheckoutSection>
          <CheckoutSection title="할인">
            <p className="text-body-s text-text-2">쿠폰과 적립금은 로그인 후 확인할 수 있습니다.</p>
          </CheckoutSection>
          <CheckoutSection title="결제 수단">
            <p className="text-body-s text-text-2">주문 접수는 로그인 후 이용할 수 있습니다.</p>
          </CheckoutSection>
        </div>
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
    (!hasOptionsError && (optionsQuery.isPending || (!isRealMode && couponsQuery.isPending)))
  ) {
    return (
      <CheckoutPageShell>
        <div aria-busy="true" className="h-600 animate-pulse rounded-12 bg-surface" />
      </CheckoutPageShell>
    );
  }
  if (hasOptionsError || couponsQuery.isError) {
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
          {couponsQuery.isError ? (
            <div className="flex w-full flex-col items-start gap-8 sm:flex-row sm:items-center">
              <NoticeInline tone="danger" role="alert" className="w-full sm:flex-1">
                쿠폰 정보를 불러오지 못했습니다. 다시 시도해 주세요.
              </NoticeInline>
              <Button
                variant="secondary"
                size="s"
                disabled={couponsQuery.isFetching}
                onClick={() => void couponsQuery.refetch()}
              >
                {couponsQuery.isFetching ? '불러오는 중…' : '다시 시도'}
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
        <MockOnlyNotice>
          결제 선택지를 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.
        </MockOnlyNotice>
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
        <MockOnlyNotice>
          비회원도 결제 화면 구성을 확인할 수 있습니다. 쿠폰·적립금·주문자 정보와 주문 접수는 로그인
          후 이용할 수 있습니다.
        </MockOnlyNotice>
        <div className="mt-24 grid items-start gap-24 lg:grid-cols-[minmax(0,1fr)_416px]">
          <div className="flex min-w-0 flex-col gap-20">
            <CheckoutSection title={`주문 상품 (${selectedItems.length})`}>
              <p className="text-body-s text-text-2">
                {selectedItems.length > 0
                  ? `선택한 주문 가능 상품 ${selectedItems.length}개`
                  : '주문할 상품을 선택하면 이곳에 표시됩니다.'}
              </p>
            </CheckoutSection>
            <CheckoutSection title="배송지">
              <p className="text-body-s text-text-2">배송지 정보는 로그인 후 확인할 수 있습니다.</p>
            </CheckoutSection>
            <CheckoutSection title="할인">
              <p className="text-body-s text-text-2">
                쿠폰과 적립금은 로그인 후 확인할 수 있습니다.
              </p>
            </CheckoutSection>
            <CheckoutSection title="결제 수단">
              <p className="text-body-s text-text-2">주문 접수는 로그인 후 이용할 수 있습니다.</p>
            </CheckoutSection>
          </div>
          <CheckoutOrderSummary
            cartItems={checkoutItems}
            selectedCartItemIds={selectedIds}
            options={options}
            showPointsRow={false}
            amountsStatus={isRealMode ? 'loading' : 'ready'}
            buttonLabel="주문 접수하기"
            buttonDisabled
            onSubmit={() => undefined}
            caption="로그인 후 배송지와 주문 정보를 확인하고 접수할 수 있습니다."
          />
        </div>
        <div className="mt-24 flex flex-wrap items-center gap-8">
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

  const couponDiscount = isRealMode
    ? (currentPreview?.discountAmount ?? 0)
    : selectedCoupon
      ? getCouponDiscount(selectedCoupon, productTotal)
      : 0;
  const canUsePoints = isRealMode
    ? (currentPreview?.maxUsablePoints ?? 0)
    : Math.max(0, productTotal - couponDiscount);

  return (
    <CheckoutPageShell>
      <CheckoutPageTitle>주문/결제</CheckoutPageTitle>
      <MockOnlyNotice>
        {isRealMode
          ? '주문을 접수하면 결제는 아직 진행되지 않습니다. 결제 연동은 추후 제공됩니다.'
          : '결제 수단은 화면 확인용 선택입니다. 카드 정보는 받지 않으며 실제 주문이나 결제는 처리되지 않습니다.'}
      </MockOnlyNotice>
      <div className="mt-24 grid items-start gap-24 lg:grid-cols-[minmax(0,1fr)_416px]">
        <div className="flex min-w-0 flex-col gap-20">
          <CheckoutSection
            title={`주문 상품 (${selectedItems.length})`}
            aside={
              <details>
                <summary className="cursor-pointer rounded-4 text-caption text-text-2 focus-ring">
                  상품 보기
                </summary>
                <ul className="mt-12 divide-y divide-line">
                  {selectedItems.map((item) => (
                    <li key={item.id} className="flex justify-between gap-12 py-8 text-body-s">
                      <span>
                        {item.product.name} · {item.quantity}개
                      </span>
                      <span>
                        {isRealMode
                          ? isDirectCheckout
                            ? '확인 필요'
                            : formatOptionalAmount(
                                serverCart?.items.find(
                                  (serverItem) => `server-cart-${serverItem.skuId}` === item.id,
                                )?.amount ?? null,
                              )
                          : formatKrw(
                              ((item.product.price ?? 0) + getOptionDelta(item)) * item.quantity,
                            )}
                      </span>
                    </li>
                  ))}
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
            {couponsQuery.isError ? (
              <div className="mb-12 flex flex-wrap items-center gap-8">
                <NoticeInline tone="danger" role="alert">
                  사용 가능한 쿠폰을 불러오지 못했습니다.
                </NoticeInline>
                <Button
                  variant="secondary"
                  size="s"
                  onClick={() =>
                    void queryClient.invalidateQueries({
                      queryKey: queryKeys.coupons.byMember(member?.id ?? 'anonymous'),
                    })
                  }
                  disabled={isOrdering}
                >
                  다시 시도
                </Button>
              </div>
            ) : null}
            <label className="flex flex-col gap-8 text-label-m">
              쿠폰
              <div className="relative">
                <select
                  disabled={isOrdering}
                  value={couponId ?? ''}
                  onChange={(event) => setCouponId(event.target.value || null)}
                  className="h-48 w-full appearance-none rounded-8 border border-line-strong bg-bg pr-40 pl-14 text-body-m focus-ring"
                >
                  <option value="">사용 가능한 쿠폰을 선택해 주세요</option>
                  {availableCoupons.map((coupon) => (
                    <option
                      key={coupon.id}
                      value={coupon.id}
                      disabled={productTotal < coupon.minOrderAmount}
                    >
                      {coupon.name} ·{' '}
                      {productTotal >= coupon.minOrderAmount
                        ? '사용 가능'
                        : `${formatKrw(coupon.minOrderAmount)} 이상`}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={20}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-14 -translate-y-1/2 text-text-1"
                />
              </div>
            </label>
            {selectedCoupon ? (
              <p className="mt-8 text-caption text-success">
                {formatKrw(couponDiscount)} 할인이 적용됩니다.
              </p>
            ) : null}
            <div className="mt-16 grid gap-8 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <TextField
                label="적립금"
                type="number"
                disabled={isOrdering || !hasPointBalance}
                inputMode="numeric"
                min={0}
                max={
                  isRealMode
                    ? (currentPreview?.maxUsablePoints ?? 0)
                    : Math.min(pointsBalance ?? 0, canUsePoints)
                }
                value={pointsInput}
                onChange={(event) => setPointsInput(event.target.value.replace(/\D/g, ''))}
                helperText={
                  hasPointBalance
                    ? `보유 적립금 ${formatKrw(pointsBalance)}`
                    : '적립금 정보가 제공되지 않아 사용할 수 없습니다.'
                }
              />
              <Button
                variant="secondary"
                size="s"
                className="mb-24"
                disabled={isOrdering || !hasPointBalance}
                onClick={() =>
                  setPointsInput(
                    String(
                      isRealMode
                        ? (currentPreview?.maxUsablePoints ?? 0)
                        : Math.min(pointsBalance ?? 0, canUsePoints),
                    ),
                  )
                }
              >
                전액 사용
              </Button>
            </div>
          </CheckoutSection>
          {isRealMode ? (
            <NoticeInline tone="info">
              결제 수단 선택과 승인은 결제 연동 후 진행할 수 있습니다.
            </NoticeInline>
          ) : (
            <CheckoutSection title="결제 수단">
              <fieldset>
                <legend className="sr-only">결제 수단 선택</legend>
                <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 md:grid-cols-3">
                  {options.paymentMethods.map((method) => (
                    <label
                      key={method.id}
                      className="flex min-h-52 cursor-pointer items-center gap-10 rounded-8 border border-line px-16 py-12 focus-within:ring-2 focus-within:ring-text-1 has-[:checked]:border-text-1 has-[:checked]:bg-bg-subtle"
                    >
                      <Radio
                        name="payment-method"
                        value={method.id}
                        disabled={isOrdering}
                        checked={selectedPaymentMethod === method.id}
                        onChange={() => setPaymentMethod(method.id)}
                      />
                      <span className="text-label-m">{method.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <p className="mt-12 text-caption text-text-2">
                카드·계좌 정보는 받지 않으며 결제 수단 선택만 확인합니다.
              </p>
            </CheckoutSection>
          )}
          {!isRealMode ? (
            <CheckoutSection title="현금영수증">
              <fieldset>
                <legend className="sr-only">현금영수증 발급 여부</legend>
                <div className="flex flex-wrap gap-x-20 gap-y-12">
                  <Radio
                    name="receipt-type"
                    value="cash"
                    disabled={isOrdering}
                    checked={receiptType === 'cash'}
                    onChange={() => setReceiptType('cash')}
                  >
                    소득공제용
                  </Radio>
                  <Radio
                    name="receipt-type"
                    value="tax"
                    disabled={isOrdering}
                    checked={receiptType === 'tax'}
                    onChange={() => setReceiptType('tax')}
                  >
                    지출증빙용
                  </Radio>
                  <Radio
                    name="receipt-type"
                    value="none"
                    disabled={isOrdering}
                    checked={receiptType === 'none'}
                    onChange={() => setReceiptType('none')}
                  >
                    신청 안 함
                  </Radio>
                </div>
              </fieldset>
              {receiptType === 'tax' ? (
                <TextField
                  className="mt-16 max-w-360"
                  label="사업자등록번호"
                  type="tel"
                  disabled={isOrdering}
                  inputMode="numeric"
                  autoComplete="off"
                  value={businessNumber}
                  onChange={(event) => setBusinessNumber(event.target.value)}
                  helperText="입력 값은 저장하지 않으며 목 화면에서만 사용합니다."
                />
              ) : null}
              {receiptType === 'cash' ? (
                <p className="mt-16 text-caption text-text-2">
                  소득공제용은 결제 후 고객센터에서 발급 방법을 안내해 드립니다.
                </p>
              ) : null}
            </CheckoutSection>
          ) : null}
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
                {isRealMode ? '주문 접수에 동의합니다. (필수)' : '결제 진행에 동의합니다. (필수)'}
              </Checkbox>
            </div>
            <p className="mt-16 text-caption text-text-3">
              {isRealMode
                ? '주문이 접수되면 결제 전 상태로 저장됩니다.'
                : '이 데모에서는 약관 선택 상태만 확인하며 실제 주문이나 결제는 처리되지 않습니다.'}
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
                  {isRealMode
                    ? '실제 주문 접수 시 개인정보를 처리합니다. 자세한 내용은 개인정보처리방침을 확인해 주세요.'
                    : '이 화면은 목 데모이며 실제 주문과 개인정보 처리는 발생하지 않습니다.'}
                </p>
              </div>
            </Modal>
          </CheckoutSection>
          {error ? (
            <p role="alert" className="rounded-8 bg-danger-tint p-12 text-body-s text-danger">
              {error}
            </p>
          ) : null}
          {isRealMode && previewQuery.isError ? (
            <div className="flex flex-wrap items-center gap-8">
              <NoticeInline tone="danger" role="alert">
                주문 금액을 확인하지 못했습니다.
              </NoticeInline>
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
          {orderNotice ? <OrderNoticeLine message={orderNotice} /> : null}
        </div>
        <CheckoutOrderSummary
          cartItems={checkoutItems}
          selectedCartItemIds={selectedIds}
          options={options}
          coupon={selectedCoupon}
          serverPreview={isRealMode ? currentPreview : undefined}
          amountsStatus={
            isRealMode
              ? previewQuery.isError
                ? 'error'
                : currentPreview
                  ? 'ready'
                  : 'loading'
              : 'ready'
          }
          pointsToUse={pointsToUse}
          buttonLabel={isRealMode ? '주문 접수하기' : '결제하기'}
          buttonDisabled={
            (isRealMode &&
              (!currentPreview ||
                previewQuery.isFetching ||
                previewQuery.isError ||
                couponsQuery.isError)) ||
            !areTermsAccepted ||
            pointsToUse > (pointsBalance ?? 0) ||
            isOrdering ||
            (!isRealMode && !selectedPaymentMethod)
          }
          isPending={checkout.isOrderPending}
          onSubmit={() => void handleOrder()}
          caption={
            isRealMode
              ? '주문 접수 후 결제는 추후 연동됩니다.'
              : '결제 버튼을 눌러도 실제 주문·결제는 처리되지 않습니다.'
          }
        />
      </div>
    </CheckoutPageShell>
  );
}

function getOptionDelta(item: CartItem): number {
  const resolvedOption = resolveCartOption(item.product, item.optionId);
  return resolvedOption.isAvailable ? resolvedOption.priceDelta : 0;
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

/**
 * 서버로 실제 전송되는 값만 모아 재시도 키를 같이 쓸지 정합니다.
 * 결제 수단·쿠폰·적립금은 주문 생성 계약에 없으므로 여기서 뺍니다.
 */
function buildOrderRequestFingerprint(orderInput: {
  lines: { productId: string; optionId: string | null; quantity: number; skuId?: string | null }[];
  shippingAddress: Address;
  deliveryRequest: string;
}): string {
  const { recipientName, phone, postalCode, address1, address2 } = orderInput.shippingAddress;
  return JSON.stringify({
    lines: orderInput.lines.map(({ productId, optionId, quantity, skuId }) => ({
      productId,
      optionId,
      quantity,
      skuId: skuId ?? null,
    })),
    shippingAddress: { recipientName, phone, postalCode, address1, address2 },
    deliveryRequest: orderInput.deliveryRequest,
  });
}

type OrderFailureOutcome = 'rejected' | 'notProcessed' | 'unverified';

/**
 * 주문 요청 실패를 세 가지로 나눕니다. 표식을 지울지, 되돌릴지, 미확인으로 남길지는 이 결과만 보고 정합니다.
 * - rejected: 요청을 보내기 전 클라이언트 사전 검증 실패(VALIDATION, status 없음)만 해당합니다. 이 시도의 기록을 지웁니다.
 * - notProcessed: 요청 전 실패 전부와 INVALID_CREDENTIALS입니다. 이 시도의 진행 중 표식만 되돌립니다.
 * - unverified: 접수 여부를 알 수 없습니다(서버 400·422와 401은 백엔드 계약 확인 전까지 미확인으로 둠(보안 재검토 권장), 429, 403, 그 밖의 4xx, 네트워크·타임아웃·5xx·409·응답 형식 오류).
 *   미확인 표식을 남깁니다. 429는 처리 여부가 보장되지 않으므로 되돌리지 않습니다.
 */
function classifyOrderFailure(error: unknown, isRequestSent: boolean): OrderFailureOutcome {
  // 요청 전 실패는 오류 코드·상태와 무관하게 처리 전 실패입니다. 코드 판정보다 먼저 봅니다.
  if (!isRequestSent) return 'notProcessed';
  if (error instanceof ApiError) {
    // 클라이언트 사전 검증 실패(요청 전이라 status가 없음)만 확정 거절입니다. 서버가 보낸 VALIDATION은 미확인으로 둡니다.
    if (error.code === 'VALIDATION' && error.status === undefined) return 'rejected';
    if (error.code === 'INVALID_CREDENTIALS') return 'notProcessed';
    // 서버 400·422는 계약 확인 전까지 미확인으로 둠(보안 재검토 권장).
    // 401도 주문 생성 여부를 계약으로 확인하지 못했으므로 미확인으로 둡니다. 백엔드 계약 확인 전까지 미확인으로 둠(보안 재검토 권장). 2분 가드가 유지됩니다.
  }
  return 'unverified';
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
