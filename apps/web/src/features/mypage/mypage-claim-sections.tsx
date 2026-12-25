'use client';
import type {
  Address,
  ClaimAttachmentInput,
  Claim,
  BuyerClaimStatus,
  ClaimType,
  Order,
  PagedResult,
} from '@eum/api/types';
import { ApiError } from '@eum/api/errors';
import { queryKeys } from '@eum/api/query-keys';
import { Button } from '@eum/ui/components/Button';
import { useQueryClient } from '@tanstack/react-query';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { EmptyState } from '@eum/ui/components/EmptyState';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { Pagination } from '@eum/ui/components/Pagination';
import { cx } from '@eum/ui/lib/cx';
import { ArrowDownToLine, Check, ChevronDown, Package, X } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { getShopApi } from '@/lib/shop-api';
import { getClaimAttachmentError, MAX_CLAIM_ATTACHMENTS } from './claim-attachment';
import { MyPageActionLink } from './mypage-shell';
import { formatMyPageDate, formatMyPagePrice } from './mypage-data';
import {
  calculateSelectedOrderAmount,
  clampReturnQuantity,
  dateInputValue,
  getInitialClaimOrderId,
  getOrderLineKey,
  subtractMonthsClamped,
} from './mypage-utils';
import { DateRangeFilter, StatusBadge, TabBar } from './mypage-ui';

type ClaimTab = ClaimType | 'all';

type ClaimAttachmentUpload = ClaimAttachmentInput & {
  id: number;
  file: File;
  previewUrl: string;
  status: 'uploading' | 'ready' | 'error';
  url?: string;
};

const CLAIM_STATUS_META: Record<
  BuyerClaimStatus,
  { label: string; tone: 'dark' | 'warning' | 'outline' | 'success' | 'danger' }
> = {
  requested: { label: '신청 접수', tone: 'warning' },
  processing: { label: '처리중', tone: 'dark' },
  completed: { label: '처리 완료', tone: 'success' },
  rejected: { label: '반려', tone: 'danger' },
  withdrawn: { label: '철회', tone: 'outline' },
};

const CLAIM_TABS: { value: ClaimTab; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: 'cancel', label: '취소' },
  { value: 'return', label: '반품' },
  { value: 'exchange', label: '교환' },
];

function claimSubmitMessage(error: unknown) {
  if (
    error instanceof ApiError &&
    (error.serverCode === 'CLAIM_ACCEPTED_UNVERIFIED' ||
      (error.status !== undefined &&
        error.status >= 200 &&
        error.status < 300 &&
        error.code === 'INVALID_RESPONSE'))
  )
    return '접수 여부를 확인할 수 없습니다. 신청 내역을 새로고침해 주세요.';
  if (!(error instanceof ApiError))
    return '신청을 접수하지 못했습니다. 신청 내역에서 접수 여부를 확인해 주세요.';
  if (error.serverCode === 'CLAIM_NOT_ALLOWED')
    return '현재 주문 상태에서는 이 신청을 접수할 수 없습니다.';
  if (error.serverCode === 'CLAIM_IN_PROGRESS') return '이 주문은 이미 처리 중인 신청이 있습니다.';
  if (error.serverCode === 'CLAIM_RETURN_INFO_REQUIRED') return '회수 방법과 주소를 확인해 주세요.';
  if (error.serverCode === 'CLAIM_ITEMS_REQUIRED' || error.serverCode === 'CLAIM_ITEM_INVALID')
    return '신청할 상품을 다시 선택해 주세요.';
  if (error.serverCode === 'CLAIM_QUANTITY_EXCEEDED')
    return '신청 수량이 남은 상품 수량을 초과했습니다.';
  if (error.serverCode === 'CLAIM_PARTIAL_CANCEL_NOT_SUPPORTED')
    return '주문 전체 취소만 신청할 수 있습니다.';
  if (
    error.serverCode === 'REFUND_ACCOUNT_REQUIRED' ||
    error.serverCode === 'REFUND_ACCOUNT_INVALID' ||
    error.serverCode === 'REFUND_ACCOUNT_HOLDER_MISMATCH'
  )
    return '환불 계좌를 다시 확인해 주세요.';
  if (error.fieldErrors?.length) return error.fieldErrors.map((field) => field.reason).join(' ');
  return '신청을 접수하지 못했습니다. 신청 내역에서 접수 여부를 확인해 주세요.';
}

export function ClaimsView({
  claims,
  orders,
  initialPage,
}: {
  claims: Claim[];
  orders: Order[];
  initialPage?: PagedResult<Claim>;
}) {
  const [loadedClaims, setLoadedClaims] = useState(claims);
  const [claimPage, setClaimPage] = useState(initialPage);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState('');
  const today = new Date();
  const [startDate, setStartDate] = useState(() => dateInputValue(subtractMonthsClamped(today, 1)));
  const [endDate, setEndDate] = useState(() => dateInputValue(today));
  const [selectedPreset, setSelectedPreset] = useState<number | null>(1);
  const [appliedRange, setAppliedRange] = useState(() => ({
    start: dateInputValue(subtractMonthsClamped(today, 1)),
    end: dateInputValue(today),
  }));
  const [tab, setTab] = useState<ClaimTab>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 8;
  const labels: Record<ClaimType, string> = { cancel: '취소', return: '반품', exchange: '교환' };
  const dateFilteredClaims = loadedClaims.filter((claim) => {
    const day = dateInputValue(new Date(claim.requestedAt));
    return day >= appliedRange.start && day <= appliedRange.end;
  });
  const filteredClaims = dateFilteredClaims.filter((claim) => tab === 'all' || claim.type === tab);
  const pageClaims = filteredClaims.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const displayClaims = pageClaims;
  const loadMoreClaims = async () => {
    if (!claimPage || isLoadingMore || loadedClaims.length >= claimPage.totalCount) return;
    setIsLoadingMore(true);
    setLoadMoreError('');
    try {
      const api = await getShopApi();
      if (!api.claims.listBuyerPage) throw new Error('신청 목록을 더 불러올 수 없습니다.');
      const nextPage = await api.claims.listBuyerPage(claimPage.page + 1, claimPage.pageSize);
      setLoadedClaims((current) => [...current, ...nextPage.items]);
      setClaimPage(nextPage);
    } catch {
      setLoadMoreError('신청 내역을 불러오지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setIsLoadingMore(false);
    }
  };
  const counts = Object.fromEntries(
    CLAIM_TABS.map((item) => [
      item.value,
      item.value === 'all'
        ? dateFilteredClaims.length
        : dateFilteredClaims.filter((claim) => claim.type === item.value).length,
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
          const now = new Date();
          setSelectedPreset(months);
          setStartDate(dateInputValue(subtractMonthsClamped(now, months)));
          setEndDate(dateInputValue(now));
          setCurrentPage(1);
        }}
        onApply={() => {
          setAppliedRange({ start: startDate, end: endDate });
          setCurrentPage(1);
        }}
      />
      <TabBar
        options={CLAIM_TABS}
        value={tab}
        onChange={(next) => {
          setTab(next);
          setCurrentPage(1);
        }}
        label="신청 종류"
        counts={claimPage ? undefined : counts}
      />
      {displayClaims.length === 0 && (!claimPage || loadedClaims.length >= claimPage.totalCount) ? (
        <EmptyState
          icon={Package}
          title="신청 내역이 없습니다."
          description="주문 내역에서 취소·반품·교환을 신청할 수 있습니다."
          action={
            <MyPageActionLink href="/mypage/orders" variant="primary">
              주문 내역 보기
            </MyPageActionLink>
          }
        />
      ) : (
        <>
          <div className="hidden grid-cols-[128px_52px_minmax(140px,1.2fr)_minmax(132px,1fr)_72px_58px_112px_96px_104px] gap-12 border-y border-line bg-surface px-12 py-12 text-label-s text-text-2 lg:grid">
            <span>신청일 · 주문번호</span>
            <span aria-hidden="true" />
            <span>상품 정보</span>
            <span>신청 사유</span>
            <span>구분</span>
            <span className="text-center">수량</span>
            <span className="text-right">환불 금액</span>
            <span>상태</span>
            <span className="text-center">관리</span>
          </div>
          <ul className="divide-y divide-line">
            {displayClaims.map((claim) => {
              const order = orders.find((candidate) => candidate.id === claim.orderId);
              return (
                <li
                  key={claim.id}
                  className="grid gap-10 py-16 lg:grid-cols-[128px_52px_minmax(140px,1.2fr)_minmax(132px,1fr)_72px_58px_112px_96px_104px] lg:items-center lg:px-12"
                >
                  <div>
                    <time className="text-body-s">{formatMyPageDate(claim.requestedAt)}</time>
                    <p className="mt-4 text-caption text-text-3">
                      {order?.orderNumber ?? claim.orderId}
                    </p>
                  </div>
                  <div
                    aria-hidden="true"
                    className="flex size-48 items-center justify-center rounded-8 bg-surface text-text-3"
                  >
                    <Package size={20} />
                  </div>
                  <p className="truncate text-label-m">
                    {order?.lines.length
                      ? order.lines.map((line) => line.productName).join(', ')
                      : '상품 정보 미제공'}
                  </p>
                  <p className="truncate text-body-s text-text-2">{claim.reason}</p>
                  <p className="text-body-s">{labels[claim.type]}</p>
                  <p className="text-body-s lg:text-center">{order?.lines[0]?.quantity ?? '—'}개</p>
                  <p className="text-body-s text-text-3 lg:text-right">미제공</p>
                  <div>
                    <StatusBadge {...CLAIM_STATUS_META[claim.status]} />
                  </div>
                  <div className="lg:justify-self-center">
                    <Link
                      href={`/mypage/claims/${encodeURIComponent(claim.id)}`}
                      className="inline-flex min-h-44 items-center justify-center rounded-8 border border-line-strong px-12 text-label-m focus-ring"
                    >
                      신청 상세
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {filteredClaims.length > pageSize ? (
        <Pagination
          currentPage={currentPage}
          totalPages={Math.ceil(filteredClaims.length / pageSize)}
          onPageChange={setCurrentPage}
        />
      ) : null}
      {claimPage && loadedClaims.length < claimPage.totalCount ? (
        <div className="flex flex-col items-center gap-8">
          <p className="text-caption text-text-2">
            {loadedClaims.length} / {claimPage.totalCount}건 조회
          </p>
          {loadMoreError ? (
            <p role="alert" className="text-body-s text-danger">
              {loadMoreError}
            </p>
          ) : null}
          <Button variant="secondary" onClick={loadMoreClaims} disabled={isLoadingMore}>
            {isLoadingMore ? '불러오는 중…' : '신청 내역 더 보기'}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function ClaimFormView({
  orders: initialOrders,
  addresses,
  preferredOrderId,
  preferredClaimType,
  memberId,
  initialOrderPage,
}: {
  orders: Order[];
  addresses: Address[];
  preferredOrderId?: string;
  preferredClaimType?: ClaimType;
  memberId: string;
  initialOrderPage?: PagedResult<Order>;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [orders, setOrders] = useState(initialOrders);
  const [orderPage, setOrderPage] = useState(initialOrderPage);
  const [isLoadingMoreOrders, setIsLoadingMoreOrders] = useState(false);
  const [loadOrdersError, setLoadOrdersError] = useState('');
  const [claimType, setClaimType] = useState<ClaimType>(preferredClaimType ?? 'return');
  const eligible = orders.filter((order) =>
    claimType === 'cancel'
      ? order.claimCancelEligible === true
      : order.claimReturnEligible === true,
  );
  const [orderId, setOrderId] = useState(() =>
    getInitialClaimOrderId(
      eligible.map((order) => order.id),
      preferredOrderId,
    ),
  );
  const selectedOrderIdRef = useRef<string | null>(orderId || null);
  const [isOrderSelectionInvalid, setIsOrderSelectionInvalid] = useState(false);
  const [selectedLines, setSelectedLines] = useState<string[]>([]);
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [attachments, setAttachments] = useState<ClaimAttachmentUpload[]>([]);
  const attachmentsRef = useRef<ClaimAttachmentUpload[]>([]);
  const nextAttachmentIdRef = useRef(0);
  const [attachmentError, setAttachmentError] = useState('');
  const [isDraggingAttachments, setIsDraggingAttachments] = useState(false);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const [returnMethod, setReturnMethod] = useState<'pickup' | 'direct'>('pickup');
  const [addressId, setAddressId] = useState(
    addresses.find((address) => address.isDefault)?.id ?? addresses[0]?.id ?? '',
  );
  const [submittedClaimId, setSubmittedClaimId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitUnconfirmed, setSubmitUnconfirmed] = useState(false);
  const [refundBanks, setRefundBanks] = useState<{ code: string; name: string }[]>([]);
  const [refundBankCode, setRefundBankCode] = useState('');
  const [refundAccountNumber, setRefundAccountNumber] = useState('');
  const [refundHolderName, setRefundHolderName] = useState('');
  const refundAccountInputRef = useRef({ bankCode: '', accountNumber: '', holderName: '' });
  const [verifiedRefundOrderId, setVerifiedRefundOrderId] = useState<string | null>(null);
  const [isVerifyingRefundAccount, setIsVerifyingRefundAccount] = useState(false);
  const [refundAccountError, setRefundAccountError] = useState('');
  useEffect(
    () => () => {
      selectedOrderIdRef.current = null;
      refundAccountInputRef.current = { bankCode: '', accountNumber: '', holderName: '' };
      setRefundBankCode('');
      setRefundAccountNumber('');
      setRefundHolderName('');
      setVerifiedRefundOrderId(null);
    },
    [],
  );
  const order = eligible.find((candidate) => candidate.id === orderId);
  const activeSelectedLines =
    claimType === 'cancel' && order ? order.lines.map(getOrderLineKey) : selectedLines;
  const reasonOptions =
    claimType === 'cancel'
      ? ['주문 변경', '주문 실수', '배송 지연', '기타']
      : ['단순 변심', '상품 불량·파손', '오배송', '배송 지연', '기타'];
  const selectedAmount = calculateSelectedOrderAmount(
    order?.lines ?? [],
    activeSelectedLines,
    claimType === 'return' ? returnQuantities : {},
  );
  const isReasonValid = reasonOptions.includes(reason);
  const needsReturnAddress = claimType !== 'cancel';
  const needsRefundAccount = Boolean(order?.refundAccountRequired) && claimType !== 'exchange';
  const refundAccountVerified = order?.id === verifiedRefundOrderId;
  const clearRefundAccount = () => {
    refundAccountInputRef.current = { bankCode: '', accountNumber: '', holderName: '' };
    setRefundBankCode('');
    setRefundAccountNumber('');
    setRefundHolderName('');
    setVerifiedRefundOrderId(null);
    setRefundAccountError('');
  };
  const updateAttachments = (
    updater: (current: ClaimAttachmentUpload[]) => ClaimAttachmentUpload[],
  ) => {
    const next = updater(attachmentsRef.current);
    attachmentsRef.current = next;
    setAttachments(next);
  };
  const uploadAttachment = async (attachment: ClaimAttachmentUpload) => {
    updateAttachments((current) =>
      current.map((item) => (item.id === attachment.id ? { ...item, status: 'uploading' } : item)),
    );
    try {
      const api = await getShopApi();
      if (!api.members.uploadImage)
        throw new ApiError('NOT_IMPLEMENTED', '사진 첨부 기능을 사용할 수 없습니다.');
      const uploaded = await api.members.uploadImage(attachment.file);
      updateAttachments((current) =>
        current.map((item) =>
          item.id === attachment.id
            ? { ...item, fileKey: uploaded.fileKey, url: uploaded.url, status: 'ready' }
            : item,
        ),
      );
      URL.revokeObjectURL(attachment.previewUrl);
      setAttachmentError((current) =>
        current === '사진을 업로드하지 못했습니다. 다시 시도해 주세요.' ? '' : current,
      );
    } catch (error) {
      updateAttachments((current) =>
        current.map((item) => (item.id === attachment.id ? { ...item, status: 'error' } : item)),
      );
      if (attachmentsRef.current.some((item) => item.id === attachment.id))
        setAttachmentError(
          error instanceof ApiError && error.code === 'NOT_IMPLEMENTED'
            ? error.message
            : '사진을 업로드하지 못했습니다. 다시 시도해 주세요.',
        );
    }
  };
  const addAttachmentFiles = (files: FileList | File[]) => {
    setAttachmentError('');
    for (const file of Array.from(files)) {
      if (attachmentsRef.current.length >= MAX_CLAIM_ATTACHMENTS) {
        setAttachmentError(`사진은 최대 ${MAX_CLAIM_ATTACHMENTS}장까지 첨부할 수 있습니다.`);
        break;
      }
      const validationError = getClaimAttachmentError(file);
      if (validationError) {
        setAttachmentError(validationError);
        continue;
      }
      const attachment: ClaimAttachmentUpload = {
        id: nextAttachmentIdRef.current++,
        file,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        previewUrl: URL.createObjectURL(file),
        status: 'uploading',
      };
      updateAttachments((current) => [...current, attachment]);
      void uploadAttachment(attachment);
    }
  };
  const removeAttachment = (attachment: ClaimAttachmentUpload) => {
    updateAttachments((current) => current.filter((item) => item.id !== attachment.id));
    URL.revokeObjectURL(attachment.previewUrl);
  };
  useEffect(
    () => () => {
      for (const attachment of attachmentsRef.current) URL.revokeObjectURL(attachment.previewUrl);
    },
    [],
  );
  const refreshClaimsBeforeNavigation = async () => {
    await Promise.allSettled([
      queryClient.invalidateQueries({
        queryKey: [...queryKeys.myPage.byMember(memberId), 'claims'],
        refetchType: 'all',
      }),
    ]);
    router.push('/mypage/claims');
  };
  const loadMoreOrders = async () => {
    if (!orderPage || isLoadingMoreOrders || orders.length >= orderPage.totalCount) return;
    setIsLoadingMoreOrders(true);
    setLoadOrdersError('');
    try {
      const api = await getShopApi();
      if (!api.orders.listBuyerDetailsPage) throw new Error('주문 목록을 더 불러올 수 없습니다.');
      const nextPage = await api.orders.listBuyerDetailsPage(
        orderPage.page + 1,
        orderPage.pageSize,
      );
      setOrders((current) => [...current, ...nextPage.items]);
      setOrderPage(nextPage);
    } catch {
      setLoadOrdersError('주문 목록을 불러오지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setIsLoadingMoreOrders(false);
    }
  };
  useEffect(() => {
    if (!needsRefundAccount) return;
    let active = true;
    void getShopApi()
      .then((api) => api.orders.listRefundBanks?.())
      .then((banks) => {
        if (active && banks) {
          setRefundBanks(banks);
          setRefundBankCode((value) => {
            const bankCode = value || banks[0]?.code || '';
            refundAccountInputRef.current = { ...refundAccountInputRef.current, bankCode };
            return bankCode;
          });
        }
      })
      .catch(() => {
        if (active) setRefundAccountError('은행 목록을 불러오지 못했습니다. 다시 시도해 주세요.');
      });
    return () => {
      active = false;
    };
  }, [needsRefundAccount, order?.id]);
  const verifyRefundAccount = async () => {
    const requestOrderId = order?.id;
    const requestAccount = {
      bankCode: refundAccountInputRef.current.bankCode,
      accountNumber: refundAccountInputRef.current.accountNumber,
      holderName: refundAccountInputRef.current.holderName.trim(),
    };
    if (
      !requestOrderId ||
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
      if (!api.orders.verifyRefundAccount) throw new Error('계좌 확인 기능을 사용할 수 없습니다.');
      const valid = await api.orders.verifyRefundAccount(requestOrderId, requestAccount);
      const isCurrentInput =
        selectedOrderIdRef.current === requestOrderId &&
        refundAccountInputRef.current.bankCode === requestAccount.bankCode &&
        refundAccountInputRef.current.accountNumber === requestAccount.accountNumber &&
        refundAccountInputRef.current.holderName.trim() === requestAccount.holderName;
      if (!isCurrentInput) {
        setVerifiedRefundOrderId(null);
        if (selectedOrderIdRef.current === requestOrderId)
          setRefundAccountError('입력 정보가 바뀌었습니다. 현재 계좌 정보를 다시 확인해 주세요.');
        return;
      }
      setVerifiedRefundOrderId(valid ? requestOrderId : null);
      if (!valid)
        setRefundAccountError('계좌번호와 예금주가 일치하지 않습니다. 다시 입력해 주세요.');
    } catch {
      setVerifiedRefundOrderId(null);
      setRefundAccountError(
        '계좌를 확인하지 못했습니다. 입력 내용을 확인한 뒤 다시 시도해 주세요.',
      );
    } finally {
      setIsVerifyingRefundAccount(false);
    }
  };
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (needsReturnAddress && attachments.some((attachment) => attachment.status !== 'ready')) {
      setAttachmentError('첨부 사진 업로드를 마친 뒤 신청해 주세요.');
      return;
    }
    if (
      isSubmitting ||
      !(
        order &&
        activeSelectedLines.length > 0 &&
        isReasonValid &&
        details.trim() &&
        (!needsRefundAccount || refundAccountVerified) &&
        (!needsReturnAddress ||
          (Boolean(returnMethod) && addresses.some((address) => address.id === addressId)))
      )
    )
      return;
    setIsSubmitting(true);
    setSubmitError('');
    try {
      const items = order.lines.flatMap((line, index) => {
        const lineId = getOrderLineKey(line, index);
        if (!activeSelectedLines.includes(lineId)) return [];
        const maxQuantity = line.remainingQuantity ?? line.quantity;
        return [
          {
            ...(line.productId ? { productId: line.productId } : {}),
            ...(line.orderItemId ? { orderItemId: line.orderItemId } : {}),
            quantity:
              claimType === 'return'
                ? clampReturnQuantity(returnQuantities[lineId] ?? maxQuantity, maxQuantity)
                : line.quantity,
            ...(line.skuId ? { skuId: line.skuId } : {}),
          },
        ];
      });
      const api = await getShopApi();
      const returnAddress = needsReturnAddress
        ? addresses.find((address) => address.id === addressId)
        : undefined;
      const claimInput = {
        orderId: order.id,
        type: claimType,
        reason,
        description: details.trim(),
        items,
        ...(needsReturnAddress && returnAddress
          ? {
              returnMethod,
              returnAddress: {
                recipientName: returnAddress.recipientName,
                phone: returnAddress.phone,
                postalCode: returnAddress.postalCode,
                address1: returnAddress.address1,
                address2: returnAddress.address2,
              },
            }
          : {}),
        ...(needsReturnAddress && attachments.length
          ? {
              attachments: attachments.map(({ fileName, mimeType, sizeBytes, fileKey }) => ({
                fileName,
                mimeType,
                sizeBytes,
                fileKey,
              })),
            }
          : {}),
      };
      const claim = await api.claims.submitBuyer?.(
        order.id,
        claimInput,
        needsRefundAccount
          ? {
              bankCode: refundBankCode,
              accountNumber: refundAccountNumber,
              holderName: refundHolderName.trim(),
            }
          : undefined,
      );
      if (!claim) throw new Error('신청 API를 사용할 수 없습니다.');
      setSubmittedClaimId(claim.id);
      clearRefundAccount();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.myPage.byMember(memberId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.myPage.all }),
      ]);
    } catch (error) {
      const submissionMayHaveSucceeded =
        !(error instanceof ApiError) ||
        error.status === undefined ||
        error.status >= 500 ||
        (error.status >= 200 && error.status < 300 && error.code === 'INVALID_RESPONSE') ||
        error.serverCode === 'CLAIM_ACCEPTED_UNVERIFIED';
      if (submissionMayHaveSucceeded) {
        setSubmitUnconfirmed(true);
        clearRefundAccount();
        await Promise.allSettled([
          queryClient.invalidateQueries({
            queryKey: [...queryKeys.myPage.byMember(memberId), 'claims'],
            refetchType: 'all',
          }),
        ]);
      }
      setSubmitError(claimSubmitMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submittedClaimId)
    return (
      <div className="mx-auto max-w-560 rounded-12 border border-line p-24 text-center lg:p-40">
        <div className="mx-auto flex size-56 items-center justify-center rounded-capsule bg-success-tint text-success">
          <Check size={28} aria-hidden="true" />
        </div>
        <h2 className="mt-16 text-h3">신청이 접수되었습니다.</h2>
        <p className="mt-8 text-body-s text-text-2">
          신청번호 {submittedClaimId} · 신청이 접수되었습니다. 회수·환불 완료 여부는 별도 처리
          결과를 확인해 주세요.
        </p>
        <Button
          className="mt-24"
          onClick={() => {
            clearRefundAccount();
            void refreshClaimsBeforeNavigation();
          }}
        >
          신청 내역 보기
        </Button>
      </div>
    );

  return (
    <form onSubmit={handleSubmit} className="space-y-20">
      <div className="flex flex-wrap items-center gap-8 text-body-s text-text-2">
        <span>주문번호</span>
        <div className="relative max-w-full">
          <select
            aria-label="주문 선택"
            value={orderId}
            onChange={(event) => {
              clearRefundAccount();
              selectedOrderIdRef.current = event.target.value || null;
              setOrderId(event.target.value);
              setIsOrderSelectionInvalid(false);
              setSelectedLines([]);
              setReturnQuantities({});
            }}
            className="h-40 max-w-full appearance-none rounded-8 border border-line-strong bg-bg pr-40 pl-12 text-body-s focus-ring"
          >
            <option value="">주문을 선택해 주세요</option>
            {eligible.map((option) => (
              <option key={option.id} value={option.id}>
                {option.orderNumber} · {formatMyPageDate(option.orderedAt)}
              </option>
            ))}
          </select>
          <ChevronDown
            size={20}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-14 -translate-y-1/2 text-text-1"
          />
        </div>
      </div>
      {orderPage && orders.length < orderPage.totalCount ? (
        <div className="flex flex-col items-start gap-8">
          <p className="text-caption text-text-2">
            {orders.length} / {orderPage.totalCount}건 조회
          </p>
          {loadOrdersError ? (
            <p role="alert" className="text-body-s text-danger">
              {loadOrdersError}
            </p>
          ) : null}
          <Button
            variant="secondary"
            size="s"
            onClick={loadMoreOrders}
            disabled={isLoadingMoreOrders}
          >
            {isLoadingMoreOrders ? '불러오는 중…' : '신청 대상 주문 더 보기'}
          </Button>
        </div>
      ) : null}
      {!order && (isOrderSelectionInvalid || !eligible.length) ? (
        <NoticeInline tone="warning" role="status">
          {claimType === 'cancel'
            ? '취소 신청은 입금대기·결제완료·배송준비 주문에서만 가능합니다.'
            : '반품·교환 신청은 배송중·배송완료 주문에서만 가능합니다.'}{' '}
          {eligible.length
            ? '신청할 수 있는 주문을 선택해 주세요.'
            : '현재 신청 가능한 주문이 없습니다.'}
        </NoticeInline>
      ) : null}
      <TabBar
        options={[
          { value: 'cancel', label: '취소' },
          { value: 'return', label: '반품' },
          { value: 'exchange', label: '교환' },
        ]}
        value={claimType}
        onChange={(nextType) => {
          clearRefundAccount();
          setClaimType(nextType);
          setReason('');
          const matchingOrder = orders.find((candidate) => candidate.id === orderId);
          const isMatchingOrderEligible = matchingOrder
            ? nextType === 'cancel'
              ? ['paymentPending', 'paid', 'preparing'].includes(matchingOrder.status)
              : ['shipping', 'delivered'].includes(matchingOrder.status)
            : false;
          if (!isMatchingOrderEligible) {
            selectedOrderIdRef.current = null;
            setOrderId('');
            setIsOrderSelectionInvalid(Boolean(matchingOrder));
          } else {
            selectedOrderIdRef.current = matchingOrder?.id ?? null;
            setIsOrderSelectionInvalid(false);
          }
          setSelectedLines([]);
          setReturnQuantities({});
        }}
        label="신청 종류"
      />
      {order ? (
        <>
          <ClaimFormSection title="상품 선택">
            <ul className="divide-y divide-line">
              {order.lines.map((line, index) => {
                const lineId = getOrderLineKey(line, index);
                const lineLabel = `${line.productName}${line.optionLabel ? ` 옵션 ${line.optionLabel}` : ''} 주문 품목 ${index + 1}`;
                const maxQuantity = line.remainingQuantity ?? line.quantity;
                const isSelected = activeSelectedLines.includes(lineId);
                const selectedQuantity = clampReturnQuantity(
                  returnQuantities[lineId] ?? maxQuantity,
                  maxQuantity,
                );
                return (
                  <li key={lineId} className="flex flex-wrap items-center gap-12 py-14">
                    <Checkbox
                      aria-label={`${lineLabel} 선택`}
                      checked={isSelected}
                      disabled={claimType === 'cancel' || maxQuantity === 0}
                      onChange={(event) => {
                        if (event.target.checked) {
                          setSelectedLines((previous) =>
                            previous.includes(lineId) ? previous : [...previous, lineId],
                          );
                          setReturnQuantities((previous) => ({
                            ...previous,
                            [lineId]: previous[lineId] ?? maxQuantity,
                          }));
                          return;
                        }
                        setSelectedLines((previous) => previous.filter((id) => id !== lineId));
                        setReturnQuantities((previous) => {
                          const next = { ...previous };
                          delete next[lineId];
                          return next;
                        });
                      }}
                    />
                    <div
                      aria-hidden="true"
                      className="flex size-48 shrink-0 items-center justify-center rounded-8 bg-surface text-text-3"
                    >
                      <Package size={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-label-m">{line.productName}</p>
                      {line.optionLabel ? (
                        <p className="mt-4 text-caption text-text-2">옵션 {line.optionLabel}</p>
                      ) : null}
                      <p className="mt-4 text-caption text-text-2">
                        {claimType === 'cancel'
                          ? `주문 ${line.quantity}개`
                          : `신청 가능 ${maxQuantity}개`}{' '}
                        · {formatMyPagePrice(line.unitPrice)}
                      </p>
                    </div>
                    {claimType === 'return' && isSelected ? (
                      <div className="ml-auto flex shrink-0 items-center gap-8">
                        <Button
                          type="button"
                          size="s"
                          variant="secondary"
                          aria-label={`${lineLabel} 수량 감소`}
                          disabled={selectedQuantity <= 1}
                          onClick={() =>
                            setReturnQuantities((previous) => ({
                              ...previous,
                              [lineId]: clampReturnQuantity(selectedQuantity - 1, maxQuantity),
                            }))
                          }
                        >
                          −
                        </Button>
                        <span aria-live="polite" className="min-w-32 text-center text-body-s">
                          {selectedQuantity}개
                        </span>
                        <Button
                          type="button"
                          size="s"
                          variant="secondary"
                          aria-label={`${lineLabel} 수량 증가`}
                          disabled={selectedQuantity >= maxQuantity}
                          onClick={() =>
                            setReturnQuantities((previous) => ({
                              ...previous,
                              [lineId]: clampReturnQuantity(selectedQuantity + 1, maxQuantity),
                            }))
                          }
                        >
                          +
                        </Button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </ClaimFormSection>
          <ClaimFormSection title="사유">
            <div
              role="radiogroup"
              aria-label="사유"
              className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-4"
            >
              {reasonOptions.map((option) => (
                <label
                  key={option}
                  className={cx(
                    'flex min-h-44 cursor-pointer items-center justify-center rounded-8 border px-12 text-center text-body-s focus-within:ring-2 focus-within:ring-text-1',
                    reason === option
                      ? 'border-text-1 bg-bg text-text-1'
                      : reason
                        ? 'border-line bg-surface text-text-2'
                        : 'border-line bg-bg text-text-1',
                  )}
                >
                  <input
                    className="sr-only"
                    type="radio"
                    name="claim-reason"
                    value={option}
                    checked={reason === option}
                    onChange={() => setReason(option)}
                  />
                  {option}
                </label>
              ))}
            </div>
            <label className="mt-12 block">
              <span className="sr-only">상세 사유</span>
              <textarea
                value={details}
                maxLength={1000}
                onChange={(event) => setDetails(event.target.value)}
                placeholder="상세 사유를 입력해 주세요."
                className="min-h-104 w-full resize-y rounded-8 border border-line-strong p-12 text-body-s outline-none placeholder:text-text-3 focus:border-text-1 focus:ring-1 focus:ring-text-1"
              />
              <span className="mt-4 block text-right text-caption text-text-3">
                {details.length}/1000
              </span>
            </label>
          </ClaimFormSection>
          {needsRefundAccount ? (
            <ClaimFormSection title="환불 계좌 확인">
              <div className="grid gap-10 sm:grid-cols-2">
                <label className="grid gap-6 text-body-s">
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
                      setVerifiedRefundOrderId(null);
                      setRefundAccountError('');
                    }}
                    className="h-44 rounded-8 border border-line-strong bg-bg px-12"
                  >
                    {refundBanks.map((bank) => (
                      <option key={bank.code} value={bank.code}>
                        {bank.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-6 text-body-s">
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
                      setVerifiedRefundOrderId(null);
                      setRefundAccountError('');
                    }}
                    className="h-44 rounded-8 border border-line-strong px-12"
                  />
                </label>
                <label className="grid gap-6 text-body-s">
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
                      setVerifiedRefundOrderId(null);
                      setRefundAccountError('');
                    }}
                    className="h-44 rounded-8 border border-line-strong px-12"
                  />
                </label>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isVerifyingRefundAccount || refundBanks.length === 0}
                  onClick={() => void verifyRefundAccount()}
                >
                  {isVerifyingRefundAccount
                    ? '계좌 확인 중…'
                    : refundAccountVerified
                      ? '계좌 확인 완료'
                      : '계좌 확인'}
                </Button>
              </div>
              {refundAccountError ? (
                <p role="alert" className="mt-8 text-body-s text-danger">
                  {refundAccountError}
                </p>
              ) : null}
              {refundAccountVerified ? (
                <p role="status" className="mt-8 text-body-s text-success">
                  환불 계좌를 확인했습니다.
                </p>
              ) : null}
            </ClaimFormSection>
          ) : null}
          {needsReturnAddress ? (
            <ClaimFormSection title="사진 첨부">
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDraggingAttachments(true);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                    setIsDraggingAttachments(false);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setIsDraggingAttachments(false);
                  addAttachmentFiles(event.dataTransfer.files);
                }}
                className={cx(
                  'mt-12 rounded-8 border border-dashed px-16 py-20 text-center',
                  isDraggingAttachments ? 'border-text-1 bg-surface' : 'border-line-strong',
                )}
              >
                <ArrowDownToLine size={20} aria-hidden="true" className="mx-auto text-text-2" />
                <p className="mt-8 text-body-s">사진을 여기에 끌어 놓거나 파일을 선택해 주세요.</p>
                <p className="mt-4 text-caption text-text-3">
                  JPG, PNG, GIF, WEBP · 5MB 이하 · 최대 {MAX_CLAIM_ATTACHMENTS}장
                </p>
                <input
                  ref={attachmentInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp"
                  multiple
                  className="sr-only"
                  disabled={isSubmitting || attachments.length >= MAX_CLAIM_ATTACHMENTS}
                  aria-label="사진 파일 선택"
                  onChange={(event) => {
                    if (event.currentTarget.files) addAttachmentFiles(event.currentTarget.files);
                    event.currentTarget.value = '';
                  }}
                />
                <Button
                  variant="secondary"
                  type="button"
                  className="mt-12"
                  disabled={isSubmitting || attachments.length >= MAX_CLAIM_ATTACHMENTS}
                  onClick={() => attachmentInputRef.current?.click()}
                >
                  파일 선택
                </Button>
              </div>
              {attachmentError ? (
                <p role="alert" className="mt-8 text-body-s text-danger">
                  {attachmentError}
                </p>
              ) : null}
              {attachments.length ? (
                <ul className="mt-12 grid gap-8 sm:grid-cols-2">
                  {attachments.map((attachment) => (
                    <li
                      key={attachment.id}
                      className="flex min-w-0 items-center gap-12 rounded-8 border border-line p-12"
                    >
                      <Image
                        src={attachment.url ?? attachment.previewUrl}
                        alt=""
                        width={56}
                        height={56}
                        unoptimized
                        className="size-56 shrink-0 rounded-4 object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-body-s">{attachment.fileName}</p>
                        <p
                          role={attachment.status === 'uploading' ? 'status' : undefined}
                          className={cx(
                            'mt-4 text-caption',
                            attachment.status === 'error' ? 'text-danger' : 'text-text-3',
                          )}
                        >
                          {attachment.status === 'uploading'
                            ? '업로드 중…'
                            : attachment.status === 'error'
                              ? '업로드 실패'
                              : `${(attachment.sizeBytes / 1024).toFixed(1)} KB`}
                        </p>
                        {attachment.status === 'error' ? (
                          <button
                            type="button"
                            className="mt-4 text-caption underline focus-ring"
                            disabled={isSubmitting}
                            onClick={() => void uploadAttachment(attachment)}
                          >
                            다시 업로드
                          </button>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        aria-label={`${attachment.fileName} 첨부 제거`}
                        disabled={isSubmitting || attachment.status === 'uploading'}
                        onClick={() => removeAttachment(attachment)}
                        className="rounded-4 p-4 text-text-2 focus-ring disabled:opacity-50"
                      >
                        <X size={18} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </ClaimFormSection>
          ) : null}
          {needsReturnAddress ? (
            <ClaimFormSection title="상품 회수 방법">
              <div className="mt-12 grid gap-8 sm:grid-cols-2">
                {[
                  { value: 'pickup' as const, label: '택배 회수 신청' },
                  { value: 'direct' as const, label: '직접 발송' },
                ].map((method) => (
                  <label
                    key={method.value}
                    className={cx(
                      'flex min-h-48 cursor-pointer items-center gap-8 rounded-8 border px-14 text-body-s focus-within:ring-2 focus-within:ring-text-1',
                      returnMethod === method.value ? 'border-text-1' : 'border-line',
                    )}
                  >
                    <input
                      type="radio"
                      name="return-method"
                      value={method.value}
                      checked={returnMethod === method.value}
                      onChange={() => setReturnMethod(method.value)}
                    />
                    {method.label}
                  </label>
                ))}
              </div>
              <label className="mt-16 block max-w-560">
                <span className="mb-8 block text-label-m">회수 주소</span>
                {addresses.length ? (
                  <div className="relative w-full">
                    <select
                      aria-label="회수 주소 선택"
                      value={addressId}
                      onChange={(event) => setAddressId(event.target.value)}
                      className="h-48 w-full appearance-none rounded-8 border border-line-strong bg-bg pr-40 pl-14 text-body-m focus-ring"
                    >
                      {addresses.map((address) => (
                        <option key={address.id} value={address.id}>
                          {address.label} · {address.recipientName} · {address.address1}{' '}
                          {address.address2}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      size={20}
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 right-14 -translate-y-1/2 text-text-1"
                    />
                  </div>
                ) : (
                  <span className="block rounded-8 border border-line p-12 text-body-s text-text-3">
                    등록된 회수 주소가 없습니다. 배송지 관리에서 주소를 추가해 주세요.
                  </span>
                )}
              </label>
            </ClaimFormSection>
          ) : null}
          <ClaimFormSection title="환불 예상액">
            <div className="rounded-12 bg-surface p-16 lg:p-20">
              <dl className="divide-y divide-line text-body-s">
                <div className="flex items-center justify-between gap-12 py-10 first:pt-0">
                  <dt className="text-text-3">상품 금액</dt>
                  <dd>{activeSelectedLines.length ? formatMyPagePrice(selectedAmount) : '—'}</dd>
                </div>
                <div className="flex items-center justify-between gap-12 py-10">
                  <dt className="text-text-3">배송비</dt>
                  <dd>미제공</dd>
                </div>
                <div className="flex items-center justify-between gap-12 py-10">
                  <dt className="font-medium">예정 환불액</dt>
                  <dd className="text-web-price-xl">
                    {activeSelectedLines.length ? formatMyPagePrice(selectedAmount) : '—'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-12 py-10 last:pb-0">
                  <dt className="text-text-3">환불 수단</dt>
                  <dd>미제공</dd>
                </div>
              </dl>
              <p className="mt-12 border-t border-line pt-12 text-caption text-text-2">
                예정 환불액은 선택 상품 금액 기준입니다. 배송비·할인 조정과 실제 환불은 현재
                연결되어 있지 않습니다.
              </p>
            </div>
          </ClaimFormSection>
          <NoticeInline tone="warning">
            신청 접수 후 회수·환불은 별도 처리 결과를 확인해 주세요.
          </NoticeInline>
          {submitError ? (
            <p role="alert" className="text-body-s text-danger">
              {submitError}
            </p>
          ) : null}
          {submitUnconfirmed ? (
            <div className="flex justify-center">
              <Button
                variant="secondary"
                onClick={() => {
                  clearRefundAccount();
                  void refreshClaimsBeforeNavigation();
                }}
              >
                신청 내역 확인
              </Button>
            </div>
          ) : null}
          <div className="flex flex-wrap justify-center gap-8 pt-4">
            <Button
              variant="secondary"
              size="l"
              onClick={() => {
                clearRefundAccount();
                router.push('/mypage/orders');
              }}
            >
              취소
            </Button>
            <Button
              type="submit"
              size="l"
              disabled={
                isSubmitting ||
                submitUnconfirmed ||
                attachments.some((attachment) => attachment.status !== 'ready') ||
                activeSelectedLines.length === 0 ||
                !isReasonValid ||
                !details.trim() ||
                (needsRefundAccount && !refundAccountVerified) ||
                (needsReturnAddress && !addresses.some((address) => address.id === addressId))
              }
            >
              {isSubmitting ? '접수 중…' : '신청하기'}
            </Button>
          </div>
        </>
      ) : null}
    </form>
  );
}

function ClaimFormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-12 border-b border-line pb-20 lg:grid-cols-[140px_minmax(0,1fr)] lg:gap-24">
      <h2 className="text-label-m lg:pt-12">{title}</h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
