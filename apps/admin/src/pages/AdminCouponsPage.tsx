import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { Pagination } from '@eum/ui/components/Pagination';
import type { AdminCoupon, AdminCouponStatus } from '@eum/api/types';
import type { AdminCouponInput } from '@eum/api/shop-api';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  formatAdminCurrency,
  formatAdminDate,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import { getAdminMutationErrorMessage } from '@/lib/admin-api-message';

interface CouponDraft {
  id?: string;
  name: string;
  code: string;
  benefitType: 'rate' | 'amount';
  benefitValue: string;
  maxDiscountAmount: string;
  minimumOrderAmount: string;
  issueMethod: 'automatic' | 'download' | 'code';
  issueLimit: string;
  validityMode: 'period' | 'issueDays';
  validityDays: string;
  startsAt: string;
  endsAt: string;
  paused: boolean;
  notice: string;
}

const STATUS_LABEL: Record<AdminCouponStatus, string> = {
  active: '진행 중',
  scheduled: '시작 예정',
  paused: '중지',
  ended: '종료',
};

export function emptyDraft(now: Date = new Date()): CouponDraft {
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .formatToParts(now)
    .reduce<Record<string, string>>((parts, part) => {
      if (part.type !== 'literal') parts[part.type] = part.value;
      return parts;
    }, {});
  const today = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
  return {
    name: '',
    code: '',
    benefitType: 'amount',
    benefitValue: '',
    maxDiscountAmount: '',
    minimumOrderAmount: '0',
    issueMethod: 'download',
    issueLimit: '',
    validityMode: 'period',
    validityDays: '',
    startsAt: today,
    endsAt: today,
    paused: false,
    notice: '',
  };
}

function toDraft(coupon: AdminCoupon): CouponDraft {
  return {
    id: coupon.id,
    name: coupon.name,
    code: coupon.code,
    benefitType: coupon.benefitType,
    benefitValue: String(coupon.benefitValue),
    maxDiscountAmount: coupon.maxDiscountAmount === null ? '' : String(coupon.maxDiscountAmount),
    minimumOrderAmount: String(coupon.minimumOrderAmount),
    issueMethod: coupon.issueMethod,
    issueLimit: coupon.issueLimit === null ? '' : String(coupon.issueLimit),
    validityMode: coupon.validityMode,
    validityDays: coupon.validityDays === null ? '' : String(coupon.validityDays),
    startsAt: coupon.startsAt,
    endsAt: coupon.endsAt,
    paused: coupon.status === 'paused',
    notice: coupon.notice ?? '',
  };
}

function couponStatusLabel(status: AdminCouponStatus): string {
  return STATUS_LABEL[status] ?? '상태 미제공';
}

export function AdminCouponsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const couponsQuery = useQuery({
    queryKey: ['admin', 'coupons', page, pageSize],
    queryFn: async ({ signal }) =>
      (await getShopApi()).coupons.adminListPage({ page: page - 1, size: pageSize }, { signal }),
  });
  const [draft, setDraft] = useState<CouponDraft | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminCoupon | null>(null);
  const [message, setMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const closeEditor = () => {
    if (!isSaving) setDraft(null);
  };

  const saveCoupon = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || isSaving) return;
    const benefitValue = Number(draft.benefitValue);
    const minimumOrderAmount = Number(draft.minimumOrderAmount);
    const maxDiscountAmount = draft.maxDiscountAmount ? Number(draft.maxDiscountAmount) : null;
    const issueLimit = draft.issueLimit ? Number(draft.issueLimit) : null;
    const validityDays = draft.validityDays ? Number(draft.validityDays) : null;
    if (
      !draft.name.trim() ||
      !draft.code.trim() ||
      !Number.isFinite(benefitValue) ||
      benefitValue <= 0 ||
      (draft.benefitType === 'rate' && benefitValue > 100) ||
      !Number.isFinite(minimumOrderAmount) ||
      minimumOrderAmount < 0 ||
      (maxDiscountAmount !== null &&
        (!Number.isFinite(maxDiscountAmount) || maxDiscountAmount < 0)) ||
      (issueLimit !== null && (!Number.isInteger(issueLimit) || issueLimit < 0)) ||
      (draft.validityMode === 'issueDays' && (!validityDays || validityDays < 1)) ||
      draft.startsAt > draft.endsAt
    ) {
      setMessage('쿠폰 입력값을 확인해 주세요.');
      return;
    }

    const input = {
      id: draft.id,
      name: draft.name.trim(),
      code: draft.code.trim().toUpperCase(),
      benefitType: draft.benefitType,
      benefitValue,
      maxDiscountAmount,
      minimumOrderAmount,
      issueMethod: draft.issueMethod,
      issueLimit,
      validityMode: draft.validityMode,
      validityDays: draft.validityMode === 'issueDays' ? validityDays : null,
      startsAt: draft.startsAt,
      endsAt: draft.endsAt,
      status: draft.paused ? 'paused' : 'active',
      notice: draft.notice.trim(),
    } satisfies AdminCouponInput;

    setIsSaving(true);
    setMessage('');
    try {
      await (await getShopApi()).coupons.saveAdmin(input);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'coupons'] });
      setDraft(null);
      setMessage('쿠폰을 서버에 저장했습니다. 최신 발급 수와 사용 수를 다시 불러왔습니다.');
    } catch (error) {
      setMessage(getAdminMutationErrorMessage(error, '쿠폰', '저장'));
    } finally {
      setIsSaving(false);
    }
  };

  const deleteCoupon = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setMessage('');
    try {
      await (await getShopApi()).coupons.deleteAdmin(deleteTarget.id);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'coupons'] });
      setMessage(`${deleteTarget.name} 쿠폰을 서버에서 삭제했습니다.`);
    } catch (error) {
      setMessage(getAdminMutationErrorMessage(error, '쿠폰', '삭제'));
    } finally {
      setDeleteTarget(null);
      setIsDeleting(false);
    }
  };

  if (couponsQuery.isPending) return <AdminLoading label="쿠폰 정보를 불러오고 있습니다." />;
  if (couponsQuery.isError)
    return (
      <AdminError
        title="쿠폰 정보를 불러오지 못했습니다"
        onRetry={() => void couponsQuery.refetch()}
      />
    );

  const coupons = couponsQuery.data?.content ?? [];
  const totalPages = Math.max(1, couponsQuery.data?.totalPages ?? 1);
  const totalElements = couponsQuery.data?.totalElements ?? 0;
  return (
    <section aria-label="쿠폰 관리">
      <AdminPageHeader
        title="쿠폰 관리"
        description={`서버 쿠폰 ${totalElements.toLocaleString('ko-KR')}개`}
        action={
          <Button
            type="button"
            onClick={() => {
              setMessage('');
              setDraft(emptyDraft());
            }}
          >
            쿠폰 등록
          </Button>
        }
      />
      <AdminNotice tone="info" className="mb-16">
        쿠폰은 모든 상품과 회원에게 적용되며 주문 한 건에 한 장만 사용할 수 있습니다. 상품·회원별
        대상 지정과 중복 할인은 서버 계약에서 지원하지 않습니다.
      </AdminNotice>
      {message ? (
        <p role="status" className="mb-12 text-body-s text-text-2">
          {message}
        </p>
      ) : null}
      {totalElements === 0 ? (
        <AdminEmpty title="등록된 쿠폰이 없습니다" description="새 쿠폰을 등록해 주세요." />
      ) : (
        <div className="overflow-x-auto rounded-12 border border-line bg-bg">
          <table className="w-full min-w-900 border-collapse text-left text-body-s">
            <thead className="bg-surface text-label-s text-text-2">
              <tr>
                {[
                  '쿠폰',
                  '코드',
                  '혜택',
                  '발급 방식',
                  '유효 기간',
                  '발급/사용',
                  '상태',
                  '관리',
                ].map((heading) => (
                  <th key={heading} scope="col" className="px-12 py-12">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {coupons.map((coupon) => (
                <tr key={coupon.id} className="border-t border-line">
                  <td className="px-12 py-12">
                    <p className="font-medium">{coupon.name}</p>
                    <p className="mt-2 text-caption text-text-3">
                      최소 주문 {formatAdminCurrency(coupon.minimumOrderAmount)}
                    </p>
                  </td>
                  <td className="px-12 py-12 font-mono text-caption">{coupon.code}</td>
                  <td className="px-12 py-12">
                    {coupon.benefitType === 'rate'
                      ? `${coupon.benefitValue}% 할인`
                      : `${formatAdminCurrency(coupon.benefitValue)} 할인`}
                  </td>
                  <td className="px-12 py-12">
                    {coupon.issueMethod === 'automatic'
                      ? '자동 발급'
                      : coupon.issueMethod === 'download'
                        ? '받기'
                        : '코드 입력'}
                  </td>
                  <td className="px-12 py-12 whitespace-nowrap">
                    {formatAdminDate(coupon.startsAt)} ~ {formatAdminDate(coupon.endsAt)}
                  </td>
                  <td className="px-12 py-12">
                    {coupon.issuedCount.toLocaleString('ko-KR')} /{' '}
                    {coupon.usedCount.toLocaleString('ko-KR')}
                  </td>
                  <td className="px-12 py-12">{couponStatusLabel(coupon.status)}</td>
                  <td className="px-12 py-12">
                    <div className="flex gap-6">
                      <Button
                        type="button"
                        size="s"
                        variant="secondary"
                        onClick={() => {
                          setMessage('');
                          setDraft(toDraft(coupon));
                        }}
                      >
                        수정
                      </Button>
                      <Button
                        type="button"
                        size="s"
                        variant="ghost"
                        onClick={() => setDeleteTarget(coupon)}
                      >
                        삭제
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {totalElements > pageSize ? (
        <Pagination
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
          className="mt-20 flex justify-center"
        />
      ) : null}
      <Modal
        isOpen={draft !== null}
        onClose={closeEditor}
        title={draft?.id ? '쿠폰 수정' : '쿠폰 등록'}
        description="쿠폰 혜택과 발급 조건은 서버가 지원하는 항목만 설정할 수 있습니다."
        actions={
          <>
            <Button type="button" variant="secondary" onClick={closeEditor} disabled={isSaving}>
              취소
            </Button>
            <Button type="submit" form="admin-coupon-form" disabled={isSaving}>
              {isSaving ? '저장 중…' : '저장'}
            </Button>
          </>
        }
      >
        {draft ? (
          <form
            id="admin-coupon-form"
            onSubmit={(event) => void saveCoupon(event)}
            className="mt-16 grid gap-12 sm:grid-cols-2"
          >
            <label className="grid gap-4 text-label-s sm:col-span-2">
              쿠폰 이름
              <input
                required
                maxLength={100}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
            <label className="grid gap-4 text-label-s">
              쿠폰 코드
              <input
                required
                maxLength={50}
                pattern="[A-Za-z0-9_-]+"
                value={draft.code}
                onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
            <label className="grid gap-4 text-label-s">
              발급 방식
              <select
                value={draft.issueMethod}
                onChange={(e) =>
                  setDraft({ ...draft, issueMethod: e.target.value as CouponDraft['issueMethod'] })
                }
                className="h-40 rounded-8 border border-line-control px-10"
              >
                <option value="automatic">자동 발급</option>
                <option value="download">받기</option>
                <option value="code">코드 입력</option>
              </select>
            </label>
            <label className="grid gap-4 text-label-s">
              할인 방식
              <select
                value={draft.benefitType}
                onChange={(e) =>
                  setDraft({ ...draft, benefitType: e.target.value as CouponDraft['benefitType'] })
                }
                className="h-40 rounded-8 border border-line-control px-10"
              >
                <option value="amount">정액 할인</option>
                <option value="rate">정률 할인</option>
              </select>
            </label>
            <label className="grid gap-4 text-label-s">
              할인 값 {draft.benefitType === 'rate' ? '(%)' : '(원)'}
              <input
                required
                type="number"
                min={1}
                max={draft.benefitType === 'rate' ? 100 : undefined}
                step="1"
                value={draft.benefitValue}
                onChange={(e) => setDraft({ ...draft, benefitValue: e.target.value })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
            <label className="grid gap-4 text-label-s">
              최대 할인 금액 (원, 제한 없음은 비움)
              <input
                type="number"
                min={0}
                step="1"
                value={draft.maxDiscountAmount}
                onChange={(e) => setDraft({ ...draft, maxDiscountAmount: e.target.value })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
            <label className="grid gap-4 text-label-s">
              최소 주문 금액 (원)
              <input
                required
                type="number"
                min={0}
                step="1"
                value={draft.minimumOrderAmount}
                onChange={(e) => setDraft({ ...draft, minimumOrderAmount: e.target.value })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
            <label className="grid gap-4 text-label-s">
              발급 수 제한 (제한 없음은 비움)
              <input
                type="number"
                min={0}
                step="1"
                value={draft.issueLimit}
                onChange={(e) => setDraft({ ...draft, issueLimit: e.target.value })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
            <label className="grid gap-4 text-label-s">
              유효 기간 기준
              <select
                value={draft.validityMode}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    validityMode: e.target.value as CouponDraft['validityMode'],
                  })
                }
                className="h-40 rounded-8 border border-line-control px-10"
              >
                <option value="period">시작일·종료일</option>
                <option value="issueDays">발급일부터 일수</option>
              </select>
            </label>
            {draft.validityMode === 'issueDays' ? (
              <label className="grid gap-4 text-label-s">
                발급일부터 유효 기간 (일)
                <input
                  required
                  type="number"
                  min={1}
                  max={3650}
                  step="1"
                  value={draft.validityDays}
                  onChange={(e) => setDraft({ ...draft, validityDays: e.target.value })}
                  className="h-40 rounded-8 border border-line-control px-10"
                />
              </label>
            ) : (
              <span className="hidden sm:block" aria-hidden="true" />
            )}
            <label className="grid gap-4 text-label-s">
              발급 시작일
              <input
                required
                type="date"
                value={draft.startsAt}
                onChange={(e) => setDraft({ ...draft, startsAt: e.target.value })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
            <label className="grid gap-4 text-label-s">
              발급 종료일
              <input
                required
                type="date"
                value={draft.endsAt}
                onChange={(e) => setDraft({ ...draft, endsAt: e.target.value })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
            <label className="flex items-center gap-8 text-label-s sm:col-span-2">
              <input
                type="checkbox"
                checked={draft.paused}
                onChange={(e) => setDraft({ ...draft, paused: e.target.checked })}
              />
              쿠폰 발급 및 사용 중지
            </label>
            <label className="grid gap-4 text-label-s sm:col-span-2">
              안내 문구
              <textarea
                maxLength={1000}
                value={draft.notice}
                onChange={(e) => setDraft({ ...draft, notice: e.target.value })}
                className="min-h-72 rounded-8 border border-line-control p-10"
              />
            </label>
          </form>
        ) : null}
      </Modal>
      <Modal
        isOpen={deleteTarget !== null}
        onClose={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        tone="danger"
        title="쿠폰 삭제"
        description={deleteTarget ? `${deleteTarget.name} 쿠폰을 서버에서 삭제할까요?` : undefined}
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={isDeleting}
              onClick={() => setDeleteTarget(null)}
            >
              취소
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={isDeleting}
              onClick={() => void deleteCoupon()}
            >
              {isDeleting ? '삭제 중…' : '쿠폰 삭제'}
            </Button>
          </>
        }
      />
    </section>
  );
}
