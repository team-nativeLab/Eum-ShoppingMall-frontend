'use client';
import type {
  BuyerOrderDetail,
  BuyerOrderStatus,
  BuyerOrderSummary,
  Coupon,
  Order,
  OrderStatus,
  PagedResult,
} from '@eum/api/types';
import { ApiError } from '@eum/api/errors';
import { queryKeys } from '@eum/api/query-keys';
import type { RefundAccountInput } from '@eum/api/shop-api';
import { useQueryClient } from '@tanstack/react-query';
import { Badge } from '@eum/ui/components/Badge';
import { Button } from '@eum/ui/components/Button';
import { EmptyState } from '@eum/ui/components/EmptyState';
import { isValidOrderNo } from '@eum/api/order-no';
import { Modal } from '@eum/ui/components/Modal';
import { Pagination } from '@eum/ui/components/Pagination';
import { cx } from '@eum/ui/lib/cx';
import { ArrowRight, Check, ChevronRight, Package, ShoppingBag, UserRound, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMemberSession } from '@/features/auth/member-session';
import {
  clearAcceptedOrderNoticeOf,
  readOrderNotice,
} from '@/features/checkout/accepted-order-notice';
import { runWithOrderRecordLock } from '@/features/checkout/member-record-storage';
import {
  answerUnknownOrderAttempt,
  hasUnconfirmedOrderAttempt,
  readUnconfirmedOrderState,
  type UnconfirmedOrderState,
  type UnknownOrderAnswer,
} from '@/features/checkout/order-idempotency-storage';
import { getWebApiConfig } from '@/lib/api-config';
import { getShopApi } from '@/lib/shop-api';
import { MyPageActionLink } from './mypage-shell';
import { formatMyPageDate, formatMyPagePrice, type MyPageData } from './mypage-data';
import {
  dateInputValue,
  getTrackingProgressIndex,
  isCouponExpired,
  shouldShowPresentationRows,
  subtractMonthsClamped,
} from './mypage-utils';
import { DateRangeFilter, DividerTitle, StatusBadge, TabBar } from './mypage-ui';
import { ORDER_LAYOUT_SAMPLE } from './mypage-presentation-fixtures';

type OrderTab = OrderStatus | 'all';

const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; tone: 'dark' | 'warning' | 'outline' | 'success' | 'neutral' }
> = {
  paymentPending: { label: '입금대기', tone: 'warning' },
  paid: { label: '결제완료', tone: 'neutral' },
  preparing: { label: '배송준비', tone: 'neutral' },
  shipping: { label: '배송중', tone: 'dark' },
  delivered: { label: '배송완료', tone: 'success' },
  canceled: { label: '취소완료', tone: 'neutral' },
};

const ORDER_TABS: { value: OrderTab; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: 'paymentPending', label: '입금대기' },
  { value: 'paid', label: '결제완료' },
  { value: 'preparing', label: '배송준비' },
  { value: 'shipping', label: '배송중' },
  { value: 'delivered', label: '배송완료' },
  { value: 'canceled', label: '취소' },
];

const ORDER_STAGE_ORDER: OrderStatus[] = [
  'paymentPending',
  'paid',
  'preparing',
  'shipping',
  'delivered',
];

export function DashboardSummary({
  member,
  coupons,
  wishlistCount,
  recentCount,
}: {
  member: NonNullable<MyPageData['member']>;
  coupons: Coupon[];
  wishlistCount: number;
  recentCount: number;
}) {
  const today = dateInputValue(new Date());
  const isRealMode = getWebApiConfig().mode === 'real';
  const availableCouponCount = coupons.filter(
    (coupon) => !coupon.isUsed && !isCouponExpired(coupon, today),
  ).length;
  const stats = [
    ...(!isRealMode
      ? [{ label: '쿠폰', value: availableCouponCount, href: '/mypage/coupons' }]
      : []),
    ...(!isRealMode && member.pointBalance !== undefined
      ? [{ label: '적립금', value: member.pointBalance, href: '/mypage/points' }]
      : []),
    { label: '찜', value: wishlistCount, href: '/mypage/wishlist' },
    { label: '최근 본', value: recentCount, href: '/mypage/recent' },
  ];
  return (
    <section className="mb-24 flex flex-col gap-20 rounded-12 border border-line bg-surface px-20 py-20 sm:flex-row sm:items-center sm:justify-between lg:mb-32 lg:px-32 lg:py-28">
      <div className="flex min-w-0 items-center gap-16">
        <div className="flex size-56 shrink-0 items-center justify-center rounded-capsule bg-surface-2 text-text-2">
          <UserRound size={28} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-8">
            <h2 className="text-h2">{member.name}님</h2>
            <Badge tone="neutral">회원</Badge>
          </div>
          <p className="mt-4 text-body-s break-all text-text-3">{member.email}</p>
        </div>
      </div>
      <dl
        className={`grid ${stats.length === 2 ? 'grid-cols-2' : 'grid-cols-4'} divide-x divide-line border-t border-line pt-16 text-center sm:w-[440px] sm:border-t-0 sm:pt-0`}
      >
        {stats.map((stat) => (
          <div key={stat.label} className="px-4">
            <dt className="text-caption text-text-3">{stat.label}</dt>
            <dd className="mt-4 text-h2 tabular-nums">
              {stat.value === undefined ? (
                <span className="text-body-s text-text-3">미제공</span>
              ) : (
                <Link href={stat.href} className="rounded-4 focus-ring hover:underline">
                  {new Intl.NumberFormat('ko-KR').format(stat.value)}
                </Link>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function DashboardView({
  data,
}: {
  data: MyPageData & { member: NonNullable<MyPageData['member']> };
}) {
  const isRealMode = getWebApiConfig().mode === 'real';
  const buyerOrderPage = data.buyerOrders;
  const buyerOrders = Array.isArray(buyerOrderPage)
    ? buyerOrderPage
    : (buyerOrderPage?.items ?? []);
  const orderProgress = ORDER_STAGE_ORDER.map((status) => ({
    status,
    count: isRealMode
      ? buyerOrders.filter((order) => {
          if (status === 'paymentPending')
            return ['PENDING', 'PAYMENT_PROCESSING', 'WAITING_DEPOSIT'].includes(order.status);
          if (status === 'paid') return order.status === 'PAID';
          if (status === 'preparing') return order.status === 'PREPARING';
          if (status === 'shipping') return order.status === 'SHIPPED';
          return order.status === 'DELIVERED';
        }).length
      : data.orders.filter((order) => order.status === status).length,
  }));
  return (
    <div className="space-y-24 lg:space-y-32">
      <OrderNoticeBanner />
      <section className="rounded-12 border border-line px-16 py-20 lg:px-32 lg:py-28">
        <h2 className="text-h3">주문 현황</h2>
        {isRealMode &&
        !Array.isArray(buyerOrderPage) &&
        buyerOrderPage &&
        buyerOrderPage.totalCount > buyerOrders.length ? (
          <p className="mt-8 text-caption text-text-3">
            최근 주문 {buyerOrders.length}건을 표시합니다. 전체 주문은 {buyerOrderPage.totalCount}
            건입니다.
          </p>
        ) : null}
        <ol className="mt-20 grid grid-cols-2 gap-y-20 sm:grid-cols-5 sm:gap-12">
          {orderProgress.map(({ status, count }, index) => (
            <li key={status} className="relative flex min-w-0 flex-col items-center text-center">
              {index > 0 ? (
                <ChevronRight
                  className="absolute top-8 -left-8 hidden text-text-3 sm:block"
                  size={18}
                  aria-hidden="true"
                />
              ) : null}
              <Link href="/mypage/orders" className="rounded-4 focus-ring">
                <span className="block text-h2 tabular-nums">{count}</span>
                <span className="mt-4 block text-caption text-text-2">
                  {ORDER_STATUS_META[status].label}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section>
        <div className="mb-12 flex items-center justify-between gap-12">
          <h2 className="text-h3">최근 주문</h2>
          <Link
            href="/mypage/orders"
            className="inline-flex items-center gap-4 rounded-4 text-label-s focus-ring hover:underline"
          >
            전체 보기 <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        {isRealMode ? (
          buyerOrders.length === 0 ? (
            <EmptyState
              icon={ShoppingBag}
              title="주문 내역이 없습니다."
              description="상품을 둘러보고 필요한 안전용품을 찾아보세요."
              action={
                <MyPageActionLink href="/" variant="primary">
                  상품 보러 가기
                </MyPageActionLink>
              }
            />
          ) : (
            <ul className="space-y-12">
              {buyerOrders.slice(0, 2).map((order) => (
                <li
                  key={order.orderNo}
                  className="rounded-12 border border-line px-16 py-16 lg:px-24 lg:py-20"
                >
                  <div className="flex flex-wrap items-center justify-between gap-8">
                    <time className="text-label-m" dateTime={order.createdAt}>
                      {formatMyPageDate(order.createdAt)}
                    </time>
                    <Link
                      href={`/mypage/orders/${encodeURIComponent(order.orderNo)}`}
                      className="rounded-4 text-label-s focus-ring hover:underline"
                    >
                      주문 상세
                    </Link>
                  </div>
                  <p className="mt-12 text-label-m">{order.orderName}</p>
                  <p className="mt-4 text-caption text-text-2">
                    {formatMyPagePrice(order.totalAmount)}
                  </p>
                </li>
              ))}
            </ul>
          )
        ) : data.orders.length === 0 ? (
          <EmptyState
            icon={ShoppingBag}
            title="주문 내역이 없습니다."
            description="상품을 둘러보고 필요한 안전용품을 찾아보세요."
            action={
              <MyPageActionLink href="/" variant="primary">
                상품 보러 가기
              </MyPageActionLink>
            }
          />
        ) : (
          <div className="space-y-12">
            {data.orders.slice(0, 2).map((order) => (
              <OrderCard key={order.id} order={order} compact />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function OrderCard({ order, compact = false }: { order: Order; compact?: boolean }) {
  const firstLine = order.lines[0];
  const lineSummary = firstLine
    ? `${firstLine.productName}${order.lines.length > 1 ? ` 외 ${order.lines.length - 1}건` : ''}`
    : '상품 정보가 없습니다.';
  return (
    <article className="rounded-12 border border-line px-16 py-16 lg:px-24 lg:py-20">
      <div className="flex flex-wrap items-center justify-between gap-8 border-b border-line pb-12">
        <div className="flex flex-wrap items-center gap-10">
          <time className="text-label-m">{formatMyPageDate(order.orderedAt)}</time>
          <span className="text-caption text-text-3">주문번호 {order.orderNumber}</span>
        </div>
        <Link
          href={`/mypage/orders/${encodeURIComponent(order.id)}`}
          className="inline-flex items-center gap-4 rounded-4 text-label-s focus-ring hover:underline"
        >
          주문 상세 <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <div className="mt-16 flex flex-col gap-16 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-12">
          <div
            aria-hidden="true"
            className="flex size-64 shrink-0 items-center justify-center rounded-8 bg-surface text-text-3"
          >
            <Package size={24} />
          </div>
          <div className="min-w-0">
            <StatusBadge {...ORDER_STATUS_META[order.status]} />
            <p className="mt-6 truncate text-label-m">{lineSummary}</p>
            {firstLine ? (
              <p className="mt-4 text-caption text-text-2">
                {formatMyPagePrice(firstLine.unitPrice)} · {firstLine.quantity}개
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-8 sm:justify-end">
          {!compact && ['shipping', 'delivered'].includes(order.status) ? (
            <TrackingButton order={order} />
          ) : null}
          {!compact && ['shipping', 'delivered'].includes(order.status) ? (
            <MyPageActionLink href={`/mypage/claims/new?orderId=${encodeURIComponent(order.id)}`}>
              교환/반품
            </MyPageActionLink>
          ) : null}
          {!compact && ['paymentPending', 'paid'].includes(order.status) ? (
            <MyPageActionLink
              href={`/mypage/claims/new?orderId=${encodeURIComponent(order.id)}&type=cancel`}
            >
              주문 취소 신청
            </MyPageActionLink>
          ) : null}
          <span className="min-w-104 text-right text-price-m">
            {formatMyPagePrice(order.paymentTotal)}
          </span>
        </div>
      </div>
    </article>
  );
}

function TrackingButton({ order }: { order: Order }) {
  const [isOpen, setIsOpen] = useState(false);
  const activeIndex = getTrackingProgressIndex(order.status);
  const shipmentSteps = ['결제완료', '상품준비', '배송시작', '배송중', '배송완료'];
  return (
    <>
      <Button size="s" variant="secondary" onClick={() => setIsOpen(true)}>
        배송 조회
      </Button>
      <Modal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="배송 조회"
        className="relative max-w-560"
        actions={<Button onClick={() => setIsOpen(false)}>확인</Button>}
      >
        <button
          type="button"
          aria-label="배송 조회 닫기"
          onClick={() => setIsOpen(false)}
          className="absolute top-20 right-20 rounded-4 p-4 text-text-2 focus-ring hover:text-text-1"
        >
          <X size={20} aria-hidden="true" />
        </button>
        <div className="mt-20 rounded-12 bg-surface px-16 py-16">
          <dl className="grid gap-12 sm:grid-cols-3">
            {[
              ['도착 예정일', '목 데이터에 미제공'],
              ['택배사', order.trackingCarrier || '등록되지 않음'],
              ['송장 번호', order.trackingNumber || '등록되지 않음'],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-caption text-text-3">{label}</dt>
                <dd className="mt-4 text-label-m">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-12 border-t border-line pt-12 text-caption text-text-2">
            주문번호 {order.orderNumber} · 배송 정보는 현재 목 데이터에 연결되어 있지 않습니다.
          </p>
        </div>
        <ol aria-label="배송 진행 5단계" className="mt-24 grid grid-cols-5 gap-4">
          {shipmentSteps.map((step, index) => {
            const complete = index <= activeIndex;
            return (
              <li key={step} className="relative min-w-0 text-center">
                {index < shipmentSteps.length - 1 ? (
                  <span
                    aria-hidden="true"
                    className={cx(
                      'absolute top-10 left-1/2 h-2 w-full',
                      index < activeIndex ? 'bg-text-1' : 'bg-line',
                    )}
                  />
                ) : null}
                <span
                  className={cx(
                    'relative z-1 mx-auto flex size-24 items-center justify-center rounded-capsule border bg-bg',
                    complete
                      ? 'border-text-1 bg-text-1 text-inverse'
                      : 'border-line-strong text-text-3',
                  )}
                >
                  {complete ? <Check size={14} aria-hidden="true" /> : index + 1}
                </span>
                <span
                  className={cx(
                    'mt-8 block text-caption break-keep',
                    complete ? 'text-text-1' : 'text-text-3',
                  )}
                >
                  {step}
                </span>
              </li>
            );
          })}
        </ol>
        <section className="mt-24 border-t border-line pt-16">
          <h3 className="text-label-m">배송 진행 내역</h3>
          <ol className="mt-12 space-y-0">
            {shipmentSteps.map((step) => (
              <li
                key={step}
                className="flex min-h-48 items-center gap-12 border-b border-line py-10"
              >
                <span
                  className="size-8 shrink-0 rounded-capsule bg-line-strong"
                  aria-hidden="true"
                />
                <span className="min-w-100 text-body-s">{step}</span>
                <span className="text-caption text-text-3">배송 이력 미제공</span>
              </li>
            ))}
          </ol>
        </section>
      </Modal>
    </>
  );
}

export function OrdersView({ orders }: { orders: Order[] }) {
  const today = new Date();
  const [startDate, setStartDate] = useState(() => dateInputValue(subtractMonthsClamped(today, 1)));
  const [endDate, setEndDate] = useState(() => dateInputValue(today));
  const [selectedPreset, setSelectedPreset] = useState<number | null>(1);
  const [appliedRange, setAppliedRange] = useState(() => ({
    start: dateInputValue(subtractMonthsClamped(today, 1)),
    end: dateInputValue(today),
  }));
  const [tab, setTab] = useState<OrderTab>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 5;
  const dateFilteredOrders = orders.filter((order) => {
    const day = dateInputValue(new Date(order.orderedAt));
    return day >= appliedRange.start && day <= appliedRange.end;
  });
  const visibleOrders = dateFilteredOrders.filter((order) => tab === 'all' || order.status === tab);
  const pageOrders = visibleOrders.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const showLayoutSamples =
    shouldShowPresentationRows(getWebApiConfig().mode) &&
    appliedRange.start === dateInputValue(subtractMonthsClamped(today, 1)) &&
    appliedRange.end === dateInputValue(today) &&
    (tab === 'all' || tab === 'paymentPending' || tab === 'paid');
  const presetRange = (months: number) => {
    const now = new Date();
    setStartDate(dateInputValue(subtractMonthsClamped(now, months)));
    setEndDate(dateInputValue(now));
    setCurrentPage(1);
  };
  const counts = Object.fromEntries(
    ORDER_TABS.map((item) => [
      item.value,
      item.value === 'all'
        ? dateFilteredOrders.length
        : dateFilteredOrders.filter((order) => order.status === item.value).length,
    ]),
  );
  return (
    <div className="space-y-16 lg:space-y-20">
      <DateRangeFilter
        startDate={startDate}
        endDate={endDate}
        onStartDateChange={(value) => {
          setStartDate(value);
          setSelectedPreset(null);
          setCurrentPage(1);
        }}
        onEndDateChange={(value) => {
          setEndDate(value);
          setSelectedPreset(null);
          setCurrentPage(1);
        }}
        selectedPreset={selectedPreset}
        onPreset={(months) => {
          setSelectedPreset(months);
          presetRange(months);
        }}
        onApply={() => {
          setAppliedRange({ start: startDate, end: endDate });
          setCurrentPage(1);
        }}
      />
      <TabBar
        options={ORDER_TABS}
        value={tab}
        onChange={(next) => {
          setTab(next);
          setCurrentPage(1);
        }}
        label="주문 상태"
        counts={counts}
      />
      {pageOrders.length === 0 && !showLayoutSamples ? (
        <EmptyState
          icon={ShoppingBag}
          title="주문 내역이 없습니다."
          description="선택한 기간과 상태에 해당하는 주문이 없습니다."
          action={
            <MyPageActionLink href="/" variant="primary">
              상품 보러 가기
            </MyPageActionLink>
          }
        />
      ) : (
        <div className="space-y-12">
          {pageOrders.map((order) => (
            <OrderCard key={order.id} order={order} />
          ))}
          {showLayoutSamples && (tab === 'all' || tab === 'paymentPending') ? (
            <OrderLayoutSampleCard status="paymentPending" />
          ) : null}
          {showLayoutSamples && (tab === 'all' || tab === 'paid') ? (
            <OrderLayoutSampleCard status="paid" />
          ) : null}
        </div>
      )}
      <Pagination
        currentPage={currentPage}
        totalPages={Math.ceil(visibleOrders.length / pageSize)}
        onPageChange={setCurrentPage}
      />
    </div>
  );
}

const BUYER_ORDER_STATUS_LABEL: Record<BuyerOrderStatus, string> = {
  PENDING: '결제 대기',
  PAYMENT_PROCESSING: '결제 확인 중',
  WAITING_DEPOSIT: '입금 대기',
  PAID: '결제 완료',
  PREPARING: '상품 준비중',
  CANCEL_REQUESTED: '취소 처리 중',
  SHIPPED: '배송중',
  DELIVERED: '배송완료',
  CANCELED: '취소',
  EXPIRED: '결제 기한 만료',
};

/**
 * 결제 화면을 떠났거나 완료 화면으로 가지 못한 주문을 한 번 알립니다. 접수 확인 알림과 접수 여부 확인 알림을 구분해 보여 줍니다.
 * 접수 여부 확인 알림은 배너에서 풀 수 없고, 주문 내역의 답변 패널에서만 풉니다.
 */
type OrderNoticeView = { kind: 'unverified' } | { kind: 'accepted' };

/** 현재 회원의 알림 중 화면에 보일 것을 고릅니다. 확인 필요 항목이 접수 확인 알림보다 우선합니다. */
function readOrderNoticeView(memberId: string): OrderNoticeView | null {
  const notice = readOrderNotice(memberId);
  if (hasUnconfirmedOrderAttempt(memberId) || notice?.kind === 'unverified') {
    return { kind: 'unverified' };
  }
  if (notice?.kind === 'accepted') return { kind: 'accepted' };
  return null;
}

/**
 * 현재 로그인 회원의 접수 알림과 접수 여부 확인 필요 알림을 보여 줍니다.
 * 확인 필요 항목은 링크로 주문 내역에 보내기만 합니다. 주문 내역 패널이 같은 항목을 보여 주므로 hideUnverified로 숨길 수 있습니다.
 */
function OrderNoticeBanner({
  refreshKey = 0,
  hideUnverified = false,
}: {
  refreshKey?: number;
  hideUnverified?: boolean;
}) {
  const { member } = useMemberSession();
  const memberId = member?.id ?? null;
  const [view, setView] = useState<OrderNoticeView | null>(null);
  useEffect(() => {
    let isActive = true;
    // 저장소는 브라우저에만 있으므로 서버 렌더 뒤 마운트 시점에 읽어 hydration 불일치를 피합니다(checkout-context와 같은 방식).
    void Promise.resolve().then(() => {
      if (isActive) setView(memberId ? readOrderNoticeView(memberId) : null);
    });
    return () => {
      isActive = false;
    };
  }, [memberId, refreshKey]);
  if (!view || (view.kind === 'unverified' && hideUnverified)) return null;
  if (view.kind === 'unverified') {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-12 rounded-12 bg-warning-tint p-14 text-body-s text-warning"
      >
        <span>접수 여부를 확인해야 하는 주문이 있습니다. 주문 내역에서 확인해 주세요</span>
        <Link href="/mypage/orders" className="rounded-4 text-label-s underline focus-ring">
          주문 내역으로 이동
        </Link>
      </div>
    );
  }
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-12 rounded-12 bg-info-tint p-14 text-body-s text-info"
    >
      <span>최근 접수된 주문이 있습니다. 주문 내역에서 확인해 주세요</span>
      <Button
        variant="ghost"
        size="s"
        onClick={() => {
          if (memberId) clearAcceptedOrderNoticeOf(memberId);
          setView(null);
        }}
      >
        확인
      </Button>
    </div>
  );
}

/**
 * 접수 여부를 모르는 주문이 있으면 주문 내역 상단에 보여 주고, 사용자가 목록을 보고 직접 고르게 합니다.
 * 목록을 자동으로 판정하지 않습니다. "접수됨"은 시도 시각 이후 주문 중 고른 주문번호를 접수 알림에 남기고 표식을 지웁니다.
 * "접수 안 됨"은 확인 대화상자를 거친 뒤에만 표식을 지웁니다. 진행 중 요청에 응답을 기다리는 동안에는 답변을 잠급니다.
 */
function UnconfirmedOrderPanel({
  memberId,
  orders,
  loadedCount,
  totalCount,
  onAnswered,
}: {
  memberId: string | null;
  orders: readonly BuyerOrderSummary[];
  /** 지금까지 읽은 주문 수입니다. totalCount보다 작으면 목록을 끝까지 읽지 못한 상태입니다. */
  loadedCount: number;
  totalCount: number;
  onAnswered: () => void;
}) {
  const [state, setState] = useState<UnconfirmedOrderState>({ kind: 'none' });
  const [selectedOrderNo, setSelectedOrderNo] = useState('');
  const [isNotAcceptedConfirmOpen, setIsNotAcceptedConfirmOpen] = useState(false);
  const refreshState = useCallback(() => {
    setState(memberId ? readUnconfirmedOrderState(memberId) : { kind: 'none' });
  }, [memberId]);
  useEffect(() => {
    let isActive = true;
    // 저장소는 브라우저에만 있으므로 마운트 뒤에 읽어 hydration 불일치를 피합니다.
    void Promise.resolve().then(() => {
      if (isActive) refreshState();
    });
    return () => {
      isActive = false;
    };
  }, [refreshState]);
  // 진행 중 잠금이 풀리는 시각에 다시 읽어 답변 버튼을 엽니다.
  const answerLockedUntil = state.kind === 'unverified' ? state.answerLockedUntil : null;
  useEffect(() => {
    if (answerLockedUntil === null) return;
    const timer = window.setTimeout(refreshState, Math.max(0, answerLockedUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [answerLockedUntil, refreshState]);
  if (memberId === null || state.kind === 'none') return null;
  if (state.kind === 'corrupt') {
    return (
      <section role="alert" className="rounded-12 border border-danger p-16 lg:p-24">
        <p className="text-body-s text-danger">
          저장된 주문 기록을 읽을 수 없습니다. 브라우저 저장 데이터를 확인해 주세요
        </p>
      </section>
    );
  }
  const isAnswerLocked = state.answerLockedUntil !== null;
  // 목록을 끝까지 읽지 못했으면 같은 주문이 뒤 페이지에 있을 수 있으므로 "접수 안 됨"을 열지 않습니다.
  const isListComplete = loadedCount >= totalCount;
  const candidateOrders = findCandidateOrders(orders, state.attemptedAt);
  const isAcceptSelectable =
    !isAnswerLocked && candidateOrders.some((order) => order.orderNo === selectedOrderNo);
  const answerUnconfirmed = async (answer: UnknownOrderAnswer) => {
    const isAnswered = await runWithOrderRecordLock(() =>
      answerUnknownOrderAttempt(memberId, answer, new Date().toISOString()),
    );
    setIsNotAcceptedConfirmOpen(false);
    setSelectedOrderNo('');
    if (isAnswered) onAnswered();
    refreshState();
  };
  return (
    <section
      aria-labelledby="unconfirmed-order-heading"
      className="rounded-12 border border-warning bg-warning-tint p-16 lg:p-24"
    >
      <h2 id="unconfirmed-order-heading" className="text-label-m text-warning">
        이 주문을 시도한 뒤 주문 목록에 같은 주문이 있나요?
      </h2>
      <p className="mt-4 text-body-s text-text-2">
        시도 시각 {formatMyPageDate(state.attemptedAt, { hour: '2-digit', minute: '2-digit' })}.
        목록에서 같은 주문을 고르거나, 없으면 &quot;접수 안 됨&quot;을 선택해 주세요.
      </p>
      {isAnswerLocked ? (
        <p role="status" className="mt-12 text-body-s text-text-2">
          응답을 기다리는 중입니다. 잠시 뒤에 다시 답할 수 있습니다.
        </p>
      ) : null}
      {candidateOrders.length > 0 ? (
        <fieldset className="mt-12 space-y-8">
          <legend className="text-label-s text-text-2">시도 시각 이후의 주문</legend>
          {candidateOrders.map((order) => (
            <label
              key={order.orderNo}
              className="flex min-h-44 cursor-pointer items-center gap-12 rounded-8 border border-line bg-surface px-12 focus-within:ring-2 focus-within:ring-text-1"
            >
              <input
                type="radio"
                name="unconfirmed-order"
                value={order.orderNo}
                checked={selectedOrderNo === order.orderNo}
                disabled={isAnswerLocked}
                onChange={() => setSelectedOrderNo(order.orderNo)}
                className="size-16 accent-text-1"
              />
              <span className="text-body-s">
                {order.orderName} · {order.orderNo} ·{' '}
                {formatMyPageDate(order.createdAt, { hour: '2-digit', minute: '2-digit' })}
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="mt-12 text-body-s text-text-2">
          시도 시각 이후 주문을 찾지 못했습니다. 주문 내역 전체를 확인하세요.
        </p>
      )}
      {!isListComplete ? (
        <p role="status" className="mt-12 text-body-s text-text-2">
          주문 내역 전체를 확인한 뒤 다시 와 주세요
        </p>
      ) : null}
      <div className="mt-12 flex flex-wrap gap-8">
        <Button
          variant="primary"
          size="s"
          disabled={!isAcceptSelectable}
          onClick={() => void answerUnconfirmed({ kind: 'accepted', orderNo: selectedOrderNo })}
        >
          접수됨
        </Button>
        <Button
          variant="secondary"
          size="s"
          disabled={isAnswerLocked || !isListComplete}
          onClick={() => setIsNotAcceptedConfirmOpen(true)}
        >
          접수 안 됨
        </Button>
      </div>
      <Modal
        isOpen={isNotAcceptedConfirmOpen}
        onClose={() => setIsNotAcceptedConfirmOpen(false)}
        title="같은 주문이 목록에 없는지 확인했나요?"
        description={`시도 시각 ${formatMyPageDate(state.attemptedAt, { hour: '2-digit', minute: '2-digit' })} 이후 주문을 확인했습니다(읽은 주문 ${loadedCount}건 / 전체 ${totalCount}건). 같은 주문이 없을 때만 확인해 주세요. 확인하면 이 회원의 새 주문 차단이 풀립니다.`}
        actions={
          <>
            <Button variant="secondary" onClick={() => setIsNotAcceptedConfirmOpen(false)}>
              취소
            </Button>
            <Button onClick={() => void answerUnconfirmed({ kind: 'notAccepted' })}>확인</Button>
          </>
        }
      />
    </section>
  );
}

/** 후보 창의 시작을 시도 시각보다 이만큼 앞당깁니다. 응답 전에 서버가 만든 주문의 시각 오차를 흡수하려는 여유입니다. */
const CANDIDATE_LOOKBACK_MS = 5 * 60 * 1000;

/** 시도 시각 5분 전 이후에 만들어졌고 주문번호 형식이 맞는 주문만 "접수됨" 후보로 보여 줍니다. */
function findCandidateOrders(
  orders: readonly BuyerOrderSummary[],
  attemptedAt: string,
): readonly BuyerOrderSummary[] {
  const attemptedMs = Date.parse(attemptedAt);
  if (Number.isNaN(attemptedMs)) return [];
  const windowStartMs = attemptedMs - CANDIDATE_LOOKBACK_MS;
  return orders.filter(
    (order) => isValidOrderNo(order.orderNo) && Date.parse(order.createdAt) >= windowStartMs,
  );
}

export function BuyerOrdersView({
  orderPage: initialPage,
}: {
  orderPage: PagedResult<BuyerOrderSummary>;
}) {
  const [orderPage, setOrderPage] = useState(initialPage);
  const orders = orderPage.items;
  const [error, setError] = useState('');
  const [pendingOrderNo, setPendingOrderNo] = useState<string | null>(null);
  const [unconfirmedCancelOrderNo, setUnconfirmedCancelOrderNo] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<BuyerOrderSummary | null>(null);
  const [cancelDetail, setCancelDetail] = useState<BuyerOrderDetail | null>(null);
  const [refundBanks, setRefundBanks] = useState<{ code: string; name: string }[]>([]);
  const [refundBankCode, setRefundBankCode] = useState('');
  const [refundAccountNumber, setRefundAccountNumber] = useState('');
  const [refundHolderName, setRefundHolderName] = useState('');
  const refundAccountInputRef = useRef({ bankCode: '', accountNumber: '', holderName: '' });
  const selectedOrderNoRef = useRef<string | null>(null);
  const [verifiedRefundOrderNo, setVerifiedRefundOrderNo] = useState<string | null>(null);
  const refundAccountVerified = selectedOrder?.orderNo === verifiedRefundOrderNo;
  const [isVerifyingRefundAccount, setIsVerifyingRefundAccount] = useState(false);
  const [refundAccountError, setRefundAccountError] = useState('');
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const { member } = useMemberSession();
  const memberId = member?.id ?? null;
  const queryClient = useQueryClient();
  const clearCancelRefundAccount = () => {
    refundAccountInputRef.current = { bankCode: '', accountNumber: '', holderName: '' };
    setRefundBanks([]);
    setRefundBankCode('');
    setRefundAccountNumber('');
    setRefundHolderName('');
    setVerifiedRefundOrderNo(null);
    setRefundAccountError('');
  };
  const closeCancelModal = (force = false) => {
    if (pendingOrderNo !== null && !force) return;
    selectedOrderNoRef.current = null;
    setSelectedOrder(null);
    setCancelDetail(null);
    clearCancelRefundAccount();
  };
  useEffect(
    () => () => {
      selectedOrderNoRef.current = null;
      setRefundBanks([]);
      setRefundBankCode('');
      setRefundAccountNumber('');
      setRefundHolderName('');
      setVerifiedRefundOrderNo(null);
    },
    [],
  );
  useEffect(() => {
    if (!selectedOrder || getWebApiConfig().mode !== 'real') return;
    let active = true;
    void getShopApi()
      .then(async (api) => {
        if (!api.orders.getBuyerDetail) throw new Error('주문 상세 API를 사용할 수 없습니다.');
        const detail = await api.orders.getBuyerDetail(selectedOrder.orderNo);
        const banks = detail.refundAccountRequired
          ? ((await api.orders.listRefundBanks?.()) ?? [])
          : [];
        return { detail, banks };
      })
      .then(({ detail, banks }) => {
        if (!active) return;
        setCancelDetail(detail);
        setRefundBanks(banks);
        setRefundBankCode((current) => {
          const bankCode = current || banks[0]?.code || '';
          refundAccountInputRef.current = { ...refundAccountInputRef.current, bankCode };
          return bankCode;
        });
      })
      .catch(() => {
        if (active) setRefundAccountError('취소 조건을 불러오지 못했습니다. 다시 시도해 주세요.');
      });
    return () => {
      active = false;
    };
  }, [selectedOrder]);
  const [noticeRevision, setNoticeRevision] = useState(0);
  const handleUnconfirmedAnswered = () => setNoticeRevision((revision) => revision + 1);
  const verifyCancelRefundAccount = async () => {
    const requestOrderNo = selectedOrder?.orderNo;
    const requestAccount = {
      bankCode: refundAccountInputRef.current.bankCode,
      accountNumber: refundAccountInputRef.current.accountNumber,
      holderName: refundAccountInputRef.current.holderName.trim(),
    };
    if (
      !requestOrderNo ||
      !requestAccount.bankCode ||
      !/^[0-9](?:-?[0-9]){5,19}$/.test(requestAccount.accountNumber) ||
      !requestAccount.holderName
    ) {
      setRefundAccountError('은행, 계좌번호, 예금주를 확인해 주세요.');
      return;
    }
    setIsVerifyingRefundAccount(true);
    setRefundAccountError('');
    try {
      const api = await getShopApi();
      if (!api.orders.verifyRefundAccount)
        throw new Error('환불 계좌 확인 API를 사용할 수 없습니다.');
      const valid = await api.orders.verifyRefundAccount(requestOrderNo, requestAccount);
      const isCurrentInput =
        selectedOrderNoRef.current === requestOrderNo &&
        refundAccountInputRef.current.bankCode === requestAccount.bankCode &&
        refundAccountInputRef.current.accountNumber === requestAccount.accountNumber &&
        refundAccountInputRef.current.holderName.trim() === requestAccount.holderName;
      if (!isCurrentInput) {
        setVerifiedRefundOrderNo(null);
        if (selectedOrderNoRef.current === requestOrderNo)
          setRefundAccountError('입력 정보가 바뀌었습니다. 현재 계좌 정보를 다시 확인해 주세요.');
        return;
      }
      setVerifiedRefundOrderNo(valid ? requestOrderNo : null);
      if (!valid)
        setRefundAccountError('계좌번호와 예금주가 일치하지 않습니다. 다시 입력해 주세요.');
    } catch {
      setVerifiedRefundOrderNo(null);
      setRefundAccountError('환불 계좌를 확인하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setIsVerifyingRefundAccount(false);
    }
  };
  const cancelOrder = async (orderNo: string, refundAccount?: RefundAccountInput) => {
    setPendingOrderNo(orderNo);
    setError('');
    try {
      const api = await getShopApi();
      if (!api.orders.cancelBuyerOrder) throw new Error('주문 취소 API를 사용할 수 없습니다.');
      const updated = refundAccount
        ? await api.orders.cancelBuyerOrderWithRefundAccount?.(orderNo, refundAccount)
        : await api.orders.cancelBuyerOrder(orderNo);
      if (!updated) throw new Error('주문 취소 API를 사용할 수 없습니다.');
      setOrderPage((current) => ({
        ...current,
        items: current.items.map((order) =>
          order.orderNo === orderNo
            ? { ...order, status: updated.status, cancellable: updated.cancellable }
            : order,
        ),
      }));
      closeCancelModal(true);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.orders.allByMember }),
        queryClient.invalidateQueries({ queryKey: queryKeys.myPage.all }),
      ]);
    } catch (error) {
      const code = error instanceof ApiError ? error.serverCode : undefined;
      const isUnconfirmed =
        !(error instanceof ApiError) ||
        error.status === undefined ||
        error.status >= 500 ||
        error.code === 'INVALID_RESPONSE' ||
        code === 'CANCEL_PENDING_CONFIRMATION' ||
        code === 'CANCEL_FAILED';
      if (isUnconfirmed) {
        setUnconfirmedCancelOrderNo(orderNo);
        clearCancelRefundAccount();
      }
      setError(
        isUnconfirmed
          ? '취소 접수 여부가 확인되지 않았습니다. 같은 요청을 다시 보내기 전에 주문 상태를 확인해 주세요.'
          : code === 'REFUND_ACCOUNT_REQUIRED'
            ? '환불 계좌를 확인해 주세요.'
            : code === 'CANCEL_NOT_ALLOWED'
              ? '현재 상태에서는 주문을 취소할 수 없습니다.'
              : code === 'CANCEL_PENDING_CONFIRMATION'
                ? '취소 처리 상태를 확인한 뒤 주문 내역을 새로고침해 주세요.'
                : '주문을 취소하지 못했습니다. 주문 내역에서 처리 상태를 확인해 주세요.',
      );
    } finally {
      setPendingOrderNo(null);
    }
  };
  const confirmCancelStatus = async (orderNo: string) => {
    setError('');
    try {
      const api = await getShopApi();
      if (!api.orders.getBuyerDetail) throw new Error('주문 상세 API를 사용할 수 없습니다.');
      const detail = await api.orders.getBuyerDetail(orderNo);
      setOrderPage((current) => ({
        ...current,
        items: current.items.map((order) =>
          order.orderNo === orderNo
            ? { ...order, status: detail.status, cancellable: detail.cancellable }
            : order,
        ),
      }));
      setUnconfirmedCancelOrderNo(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.orders.allByMember });
    } catch {
      setError('주문 상태를 확인하지 못했습니다. 새로고침 후 다시 확인해 주세요.');
    }
  };
  const loadMore = async () => {
    if (isLoadingMore || orders.length >= orderPage.totalCount) return;
    setIsLoadingMore(true);
    setError('');
    try {
      const api = await getShopApi();
      if (!api.orders.listBuyerSummaries) throw new Error('주문 목록 API를 사용할 수 없습니다.');
      const nextPage = await api.orders.listBuyerSummaries(orderPage.page + 1);
      setOrderPage((current) => ({
        ...nextPage,
        items: [...current.items, ...nextPage.items],
      }));
    } catch {
      setError('다음 주문 내역을 불러오지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setIsLoadingMore(false);
    }
  };
  if (!orders.length)
    return (
      <div className="space-y-16">
        <OrderNoticeBanner refreshKey={noticeRevision} hideUnverified />
        <UnconfirmedOrderPanel
          memberId={memberId}
          orders={orders}
          loadedCount={orders.length}
          totalCount={orderPage.totalCount}
          onAnswered={handleUnconfirmedAnswered}
        />
        <EmptyState icon={ShoppingBag} title="주문 내역이 없습니다." />
      </div>
    );
  return (
    <div className="space-y-16">
      <OrderNoticeBanner refreshKey={noticeRevision} hideUnverified />
      <UnconfirmedOrderPanel
        memberId={memberId}
        orders={orders}
        loadedCount={orders.length}
        totalCount={orderPage.totalCount}
        onAnswered={handleUnconfirmedAnswered}
      />
      <p className="text-body-s text-text-2">
        주문 {orders.length}건 표시 / 전체 {orderPage.totalCount}건
      </p>
      {error ? (
        <p role="alert" className="rounded-8 bg-danger-tint p-12 text-body-s text-danger">
          {error}
        </p>
      ) : null}
      {orders.map((order) => (
        <article key={order.orderNo} className="rounded-12 border border-line p-16 lg:p-24">
          <div className="flex flex-wrap items-center justify-between gap-12">
            <div>
              <p className="text-label-m">{formatMyPageDate(order.createdAt)}</p>
              <p className="mt-4 text-caption text-text-3">주문번호 {order.orderNo}</p>
            </div>
            <Badge tone="outline">{BUYER_ORDER_STATUS_LABEL[order.status]}</Badge>
          </div>
          <p className="mt-16 text-body-m">{order.orderName}</p>
          <p className="mt-8 text-price-m">{formatMyPagePrice(order.totalAmount)}</p>
          <div className="mt-16 flex flex-wrap gap-8">
            <Link
              href={`/mypage/orders/${encodeURIComponent(order.orderNo)}`}
              className="inline-flex min-h-40 items-center rounded-8 border border-line-strong px-12 text-label-s focus-ring"
            >
              주문 상세
            </Link>
            {order.cancellable ? (
              <Button
                size="s"
                variant="secondary"
                disabled={pendingOrderNo !== null || unconfirmedCancelOrderNo === order.orderNo}
                onClick={() => {
                  clearCancelRefundAccount();
                  setCancelDetail(null);
                  selectedOrderNoRef.current = order.orderNo;
                  setSelectedOrder(order);
                }}
              >
                주문 취소
              </Button>
            ) : null}
            {unconfirmedCancelOrderNo === order.orderNo ? (
              <Button
                size="s"
                variant="secondary"
                onClick={() => void confirmCancelStatus(order.orderNo)}
              >
                취소 상태 확인
              </Button>
            ) : null}
          </div>
        </article>
      ))}
      {orders.length < orderPage.totalCount ? (
        <Button variant="secondary" disabled={isLoadingMore} onClick={() => void loadMore()}>
          {isLoadingMore ? '불러오는 중…' : '더 보기'}
        </Button>
      ) : null}
      <Modal
        isOpen={selectedOrder !== null}
        onClose={closeCancelModal}
        title="주문 취소 확인"
        className="relative max-w-560"
        actions={
          <>
            <Button
              variant="secondary"
              disabled={pendingOrderNo !== null}
              onClick={() => closeCancelModal()}
            >
              닫기
            </Button>
            <Button
              disabled={
                pendingOrderNo !== null ||
                selectedOrder === null ||
                unconfirmedCancelOrderNo === selectedOrder.orderNo ||
                (getWebApiConfig().mode === 'real' &&
                  (cancelDetail?.orderNo !== selectedOrder.orderNo ||
                    (cancelDetail.refundAccountRequired && !refundAccountVerified)))
              }
              onClick={() =>
                selectedOrder &&
                void cancelOrder(
                  selectedOrder.orderNo,
                  cancelDetail?.orderNo === selectedOrder.orderNo &&
                    cancelDetail.refundAccountRequired
                    ? {
                        bankCode: refundBankCode,
                        accountNumber: refundAccountNumber,
                        holderName: refundHolderName.trim(),
                      }
                    : undefined,
                )
              }
            >
              {pendingOrderNo ? '취소 중…' : '취소 요청'}
            </Button>
          </>
        }
      >
        {selectedOrder ? (
          <div className="mt-16 space-y-8 text-body-s">
            <p>
              주문번호: <strong>{selectedOrder.orderNo}</strong>
            </p>
            <p>주문 상품: {selectedOrder.orderName}</p>
            <p>이 주문을 취소 요청하시겠습니까?</p>
            {getWebApiConfig().mode === 'real' &&
            cancelDetail?.orderNo !== selectedOrder.orderNo ? (
              <p role="status">주문 취소 조건을 확인하고 있습니다.</p>
            ) : null}
            {getWebApiConfig().mode === 'real' &&
            cancelDetail?.orderNo === selectedOrder.orderNo &&
            cancelDetail.refundAccountRequired ? (
              <section
                className="space-y-8 rounded-8 border border-line p-12"
                aria-label="환불 계좌 확인"
              >
                <label className="grid gap-4">
                  은행
                  <select
                    aria-label="환불 은행"
                    value={refundBankCode}
                    onChange={(event) => {
                      refundAccountInputRef.current = {
                        ...refundAccountInputRef.current,
                        bankCode: event.target.value,
                      };
                      setRefundBankCode(event.target.value);
                      setVerifiedRefundOrderNo(null);
                      setRefundAccountError('');
                    }}
                    className="h-40 rounded-8 border border-line-strong bg-bg px-10"
                  >
                    {refundBanks.map((bank) => (
                      <option key={bank.code} value={bank.code}>
                        {bank.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-4">
                  계좌번호
                  <input
                    aria-label="환불 계좌번호"
                    autoComplete="off"
                    inputMode="numeric"
                    value={refundAccountNumber}
                    onChange={(event) => {
                      refundAccountInputRef.current = {
                        ...refundAccountInputRef.current,
                        accountNumber: event.target.value,
                      };
                      setRefundAccountNumber(event.target.value);
                      setVerifiedRefundOrderNo(null);
                      setRefundAccountError('');
                    }}
                    className="h-40 rounded-8 border border-line-strong px-10"
                  />
                </label>
                <label className="grid gap-4">
                  예금주
                  <input
                    aria-label="예금주"
                    autoComplete="off"
                    value={refundHolderName}
                    onChange={(event) => {
                      refundAccountInputRef.current = {
                        ...refundAccountInputRef.current,
                        holderName: event.target.value,
                      };
                      setRefundHolderName(event.target.value);
                      setVerifiedRefundOrderNo(null);
                      setRefundAccountError('');
                    }}
                    className="h-40 rounded-8 border border-line-strong px-10"
                  />
                </label>
                <Button
                  type="button"
                  variant="secondary"
                  size="s"
                  disabled={isVerifyingRefundAccount || !refundBanks.length}
                  onClick={() => void verifyCancelRefundAccount()}
                >
                  {isVerifyingRefundAccount
                    ? '계좌 확인 중…'
                    : refundAccountVerified
                      ? '계좌 확인 완료'
                      : '계좌 확인'}
                </Button>
                {refundAccountError ? (
                  <p role="alert" className="text-danger">
                    {refundAccountError}
                  </p>
                ) : null}
                {refundAccountVerified ? (
                  <p role="status" className="text-success">
                    환불 계좌를 확인했습니다.
                  </p>
                ) : null}
                <p className="text-caption text-text-2">
                  주문 취소 접수와 환불 처리는 별도로 진행됩니다.
                </p>
              </section>
            ) : null}
            {refundAccountError &&
            !(
              cancelDetail?.orderNo === selectedOrder.orderNo && cancelDetail.refundAccountRequired
            ) ? (
              <p role="alert" className="text-danger">
                {refundAccountError}
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

export function BuyerOrderDetailView({ order }: { order: BuyerOrderDetail | null }) {
  if (!order) return <EmptyState icon={ShoppingBag} title="주문 상세를 불러오지 못했습니다." />;
  return (
    <article className="space-y-20 rounded-12 border border-line p-16 lg:p-24">
      <header className="border-b border-line pb-16">
        <p className="text-caption text-text-3">주문번호 {order.orderNo}</p>
        <h2 className="mt-8 text-h3">{order.orderName}</h2>
        <p className="mt-8 text-body-s">
          {formatMyPageDate(order.createdAt)} · {BUYER_ORDER_STATUS_LABEL[order.status]}
        </p>
      </header>
      <section>
        <h3 className="text-label-m">주문 상품</h3>
        <ul className="mt-8 divide-y divide-line">
          {order.items.map((item) => (
            <li key={item.id} className="flex flex-wrap justify-between gap-8 py-12">
              <span>
                {item.productName}
                {item.optionName ? ` · ${item.optionName}` : ''} × {item.quantity}
              </span>
              <span>{formatMyPagePrice(item.orderPrice * item.quantity)}</span>
            </li>
          ))}
        </ul>
      </section>
      {order.shippingAddress ? (
        <section>
          <h3 className="text-label-m">배송지</h3>
          <p className="mt-8 text-body-s">
            {order.shippingAddress.recipient} · {order.shippingAddress.recipientPhone}
          </p>
          <p className="mt-4 text-body-s">
            {order.shippingAddress.zipCode} {order.shippingAddress.address}{' '}
            {order.shippingAddress.addressDetail}
          </p>
          {order.shippingAddress.deliveryRequest ? (
            <p className="mt-4 text-body-s text-text-2">
              요청사항: {order.shippingAddress.deliveryRequest}
            </p>
          ) : null}
        </section>
      ) : null}
      <section className="border-t border-line pt-16">
        <p>상품 금액 {formatMyPagePrice(order.itemAmount)}</p>
        <p className="mt-4">할인 {formatMyPagePrice(order.discountAmount)}</p>
        <p className="mt-4">배송비 {formatMyPagePrice(order.shippingFee)}</p>
        <strong className="mt-8 block text-price-m">
          결제 금액 {formatMyPagePrice(order.totalAmount)}
        </strong>
      </section>
    </article>
  );
}

function OrderLayoutSampleCard({ status }: { status: 'paymentPending' | 'paid' }) {
  return (
    <article className="rounded-12 border border-line px-16 py-16 lg:px-24 lg:py-20">
      <div className="flex flex-wrap items-center justify-between gap-8 border-b border-line pb-12">
        <div className="flex flex-wrap items-center gap-10">
          <time className="text-label-m">{ORDER_LAYOUT_SAMPLE.date}</time>
          <span className="text-caption text-text-3">
            주문번호 {ORDER_LAYOUT_SAMPLE.orderNumber}
          </span>
        </div>
        <span className="text-label-s text-text-2">주문 상세</span>
      </div>
      <div className="mt-16 flex flex-col gap-16 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-12">
          <div aria-hidden="true" className="size-64 shrink-0 rounded-8 bg-surface" />
          <div className="min-w-0">
            <StatusBadge {...ORDER_STATUS_META[status]} />
            <p className="mt-6 truncate text-label-m">{ORDER_LAYOUT_SAMPLE.productName}</p>
            <p className="mt-4 text-caption text-text-2">
              {ORDER_LAYOUT_SAMPLE.unitPrice} · {ORDER_LAYOUT_SAMPLE.quantity}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-8 sm:justify-end">
          <Button size="s" variant="secondary" disabled>
            주문 취소
          </Button>
          <span className="min-w-104 text-right text-price-m">
            {ORDER_LAYOUT_SAMPLE.totalPrice}
          </span>
        </div>
      </div>
    </article>
  );
}

export function OrderDetailView({ order }: { order?: Order }) {
  const router = useRouter();
  if (!order)
    return (
      <EmptyState
        icon={Package}
        title="주문을 찾을 수 없습니다."
        action={
          <Button variant="secondary" onClick={() => router.push('/mypage/orders')}>
            주문 목록으로
          </Button>
        }
      />
    );
  const address = order.shippingAddress;
  return (
    <div className="space-y-20 lg:space-y-24">
      <div className="flex flex-wrap items-center justify-between gap-8">
        <StatusBadge {...ORDER_STATUS_META[order.status]} />
        <p className="text-body-s text-text-3">
          {formatMyPageDate(order.orderedAt)} 주문 · 주문번호 {order.orderNumber}
        </p>
      </div>
      <section>
        <DividerTitle>주문 상품</DividerTitle>
        <div className="hidden grid-cols-[minmax(0,1fr)_72px_120px_96px_104px] gap-12 border-b border-line-strong bg-surface px-16 py-12 text-label-s text-text-2 lg:grid">
          <span>상품정보</span>
          <span className="text-center">수량</span>
          <span className="text-right">상품 금액</span>
          <span className="text-center">상태</span>
          <span className="text-center">관리</span>
        </div>
        <ul className="divide-y divide-line">
          {order.lines.map((line, index) => (
            <li
              key={`${line.productId}-${index}`}
              className="grid gap-12 py-16 lg:grid-cols-[minmax(0,1fr)_72px_120px_96px_104px] lg:items-center lg:px-16"
            >
              <div className="flex min-w-0 items-center gap-12">
                <div
                  aria-hidden="true"
                  className="flex size-56 shrink-0 items-center justify-center rounded-8 bg-surface text-text-3"
                >
                  <Package size={22} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-label-m">{line.productName}</p>
                  {line.optionLabel ? (
                    <p className="mt-4 text-caption text-text-2">옵션 {line.optionLabel}</p>
                  ) : null}
                  <p className="mt-4 text-caption text-text-3">상품번호 {line.productId}</p>
                </div>
              </div>
              <p className="text-body-s lg:text-center">수량 {line.quantity}개</p>
              <p className="text-label-m lg:text-right">
                {formatMyPagePrice(line.unitPrice * line.quantity)}
              </p>
              <div className="lg:justify-self-center">
                <StatusBadge {...ORDER_STATUS_META[order.status]} />
              </div>
              <div className="flex flex-wrap gap-8 lg:flex-col">
                {['shipping', 'delivered'].includes(order.status) ? (
                  <TrackingButton order={order} />
                ) : null}
                {['shipping', 'delivered'].includes(order.status) ? (
                  <MyPageActionLink
                    href={`/mypage/claims/new?orderId=${encodeURIComponent(order.id)}`}
                  >
                    교환/반품
                  </MyPageActionLink>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-12 border border-line p-16 lg:p-24">
        <h2 className="text-h3">배송지 정보</h2>
        <dl className="mt-16 grid gap-12 text-body-s sm:grid-cols-[120px_minmax(0,1fr)]">
          <dt className="text-text-3">받는 분</dt>
          <dd>{address.recipientName}</dd>
          <dt className="text-text-3">연락처</dt>
          <dd>{address.phone}</dd>
          <dt className="text-text-3">주소</dt>
          <dd>
            {address.postalCode} {address.address1} {address.address2}
          </dd>
        </dl>
      </section>
      <section className="grid gap-16 lg:grid-cols-[minmax(0,1fr)_minmax(260px,0.7fr)]">
        <div className="rounded-12 border border-line p-16 lg:p-24">
          <h2 className="text-h3">결제 정보</h2>
          <dl className="mt-16 space-y-10 text-body-s">
            <PriceRow label="상품 금액" amount={order.productTotal} />
            <PriceRow label="배송비" amount={order.shippingFee} />
            <PriceRow label="쿠폰 할인" amount={-order.discountTotal} />
            <PriceRow label="적립금 사용" amount={-order.pointUsed} />
          </dl>
        </div>
        <p className="mt-12 text-caption text-text-3">배송 추적 서비스 연동은 제공하지 않습니다.</p>
        <div className="rounded-12 bg-surface p-16 lg:p-24">
          <p className="text-label-m">총 결제 금액</p>
          <p className="mt-8 text-web-price-xl">{formatMyPagePrice(order.paymentTotal)}</p>
          <p className="mt-12 border-t border-line pt-12 text-body-s text-text-2">
            결제 수단 정보는 목 데이터에서 제공하지 않습니다.
          </p>
        </div>
      </section>
      <section>
        <DividerTitle>증빙 서류</DividerTitle>
        <div className="mt-12 flex flex-wrap items-center gap-8">
          <Button variant="secondary" disabled>
            거래명세서 출력
          </Button>
          <Button variant="secondary" disabled>
            영수증 출력
          </Button>
          <span className="text-caption text-text-3">
            증빙 서류는 현재 목 데이터에서 제공하지 않습니다.
          </span>
        </div>
      </section>
      <div className="flex justify-center">
        <Button size="l" variant="secondary" onClick={() => router.push('/mypage/orders')}>
          목록으로
        </Button>
      </div>
    </div>
  );
}

export function PriceRow({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="flex items-center justify-between gap-12">
      <dt className="text-text-2">{label}</dt>
      <dd className="tabular-nums">
        {amount < 0 ? `-${formatMyPagePrice(Math.abs(amount))}` : formatMyPagePrice(amount)}
      </dd>
    </div>
  );
}
