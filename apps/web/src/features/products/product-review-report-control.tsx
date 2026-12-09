'use client';

import { ApiError } from '@eum/api/errors';
import type { ProductReview, ReviewReportReason } from '@eum/api/types';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { SelectField } from '@eum/ui/components/TextField';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useMemberSession } from '@/features/auth/member-session';
import { useReportProductReviewMutation } from './use-report-product-review-mutation';

/**
 * 신고 상세 내용 글자 수 상한. 화면 입력을 막는 UX용 값이며, 서버 검증을 대체하지 않습니다.
 * 서버가 거절하면 getReviewReportErrorMessage의 VALIDATION 문구로 안내합니다.
 */
const REVIEW_REPORT_DETAIL_MAX_LENGTH = 500;

const REVIEW_REPORT_REASON_OPTIONS: { value: ReviewReportReason; label: string }[] = [
  { value: 'SPAM', label: '스팸·광고' },
  { value: 'ABUSE', label: '욕설·비방' },
  { value: 'OBSCENE', label: '음란·선정성' },
  { value: 'PRIVACY', label: '개인정보 노출' },
  { value: 'IRRELEVANT', label: '상품과 무관한 내용' },
  { value: 'OTHER', label: '기타' },
];

/** select 값을 신고 사유 enum으로 좁힙니다. 목록에 없는 값이면 null입니다. */
function parseReportReason(value: string): ReviewReportReason | null {
  return REVIEW_REPORT_REASON_OPTIONS.find((option) => option.value === value)?.value ?? null;
}

/**
 * 리뷰 신고 실패를 고정 문구로 바꿉니다. 서버 message 원문은 화면에 쓰지 않습니다.
 * 본인 리뷰(400)와 중복 신고(409)는 serverCode로 나눕니다.
 */
export function getReviewReportErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.serverCode === 'REVIEW_REPORT_OWN_REVIEW') return '본인 리뷰는 신고할 수 없습니다.';
    if (error.serverCode === 'REVIEW_REPORT_DUPLICATED') return '이미 신고한 리뷰입니다.';
    if (error.serverCode === 'REVIEW_NOT_FOUND' || error.status === 404) {
      return '리뷰를 찾을 수 없습니다. 목록을 새로고침해 주세요.';
    }
    if (error.status === 429) return '요청이 많습니다. 잠시 후 다시 시도해 주세요.';
    if (error.status === 401 || error.code === 'INVALID_CREDENTIALS') {
      return '로그인 상태를 확인한 뒤 다시 시도해 주세요.';
    }
    if (error.code === 'NOT_IMPLEMENTED') return '리뷰 신고 기능을 준비하고 있습니다.';
    // 상세 글자 수 등 입력 검사는 서버가 맡고, 화면은 고정 문구로 안내합니다.
    if (error.code === 'VALIDATION' || error.status === 400) return '입력 내용을 확인해 주세요.';
  }
  return '신고 접수에 실패했습니다. 다시 시도해 주세요.';
}

/**
 * 리뷰 카드의 신고 버튼과 신고 사유 대화상자입니다. 호출부가 review.isMine !== true일 때만 렌더합니다.
 * 접수에 성공하거나 이미 신고한 리뷰(409)면 버튼을 "신고 접수됨"으로 바꾸고 다시 신고하지 못하게 막습니다.
 */
export function ProductReviewReportControl({
  productId,
  review,
  authorName,
  dateLabel,
}: {
  productId: string;
  review: Pick<ProductReview, 'id'>;
  /** 카드 작성자 표시명(버튼 접근성 이름에 씁니다) */
  authorName: string;
  /** 카드 작성일 표시 문자열(버튼 접근성 이름에 씁니다) */
  dateLabel: string;
}) {
  const reportFormId = useId();
  const reportReasonId = useId();
  const reportDetailId = useId();
  const reportErrorId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [reasonValue, setReasonValue] = useState('');
  const [detail, setDetail] = useState('');
  const [formError, setFormError] = useState('');
  const [cardNotice, setCardNotice] = useState('');
  const [isReported, setIsReported] = useState(false);
  const [isLoginNeeded, setIsLoginNeeded] = useState(false);
  const [isSessionError, setIsSessionError] = useState(false);
  const { member, status: memberStatus } = useMemberSession();
  // 연타와 같은 틱 재진입을 막습니다(state 갱신 전에 들어오는 제출).
  const submitGuardRef = useRef(false);
  const reportMutation = useReportProductReviewMutation(productId);

  function openDialog() {
    // 세션을 확인하기 전(loading)에는 버튼을 막습니다. 세션 확인이 실패하면 대화상자 대신 안내만 띄웁니다.
    if (memberStatus === 'error') {
      setIsSessionError(true);
      setIsLoginNeeded(false);
      return;
    }
    // 확인이 끝난 비회원에게만 로그인 안내를 띄웁니다.
    if (memberStatus === 'ready' && !member) {
      setIsLoginNeeded(true);
      setIsSessionError(false);
      return;
    }
    setIsLoginNeeded(false);
    setIsSessionError(false);
    setCardNotice('');
    setReasonValue('');
    setDetail('');
    setFormError('');
    setIsOpen(true);
  }

  function closeDialog() {
    if (!reportMutation.isPending) setIsOpen(false);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isReported) {
      // 이미 접수된 신고라면 대화상자를 닫고 접수됨 상태를 보여 줍니다.
      setIsOpen(false);
      return;
    }
    if (submitGuardRef.current) return;
    const selectedReason = parseReportReason(reasonValue);
    if (!selectedReason) {
      setFormError('신고 사유를 선택해 주세요.');
      return;
    }
    const trimmedDetail = detail.trim();
    submitGuardRef.current = true;
    setFormError('');
    reportMutation.mutate(
      {
        reviewId: review.id,
        input: {
          reason: selectedReason,
          ...(trimmedDetail ? { detail: trimmedDetail } : {}),
        },
      },
      {
        onSuccess: () => {
          setIsReported(true);
          setIsOpen(false);
        },
        onError: (error) => {
          if (error instanceof ApiError && error.serverCode === 'REVIEW_REPORT_DUPLICATED') {
            // 중복 신고는 이미 접수된 상태이므로 대화상자를 닫고 카드 버튼을 접수됨으로 바꿉니다.
            setIsReported(true);
            setIsOpen(false);
            setCardNotice(getReviewReportErrorMessage(error));
            return;
          }
          setFormError(getReviewReportErrorMessage(error));
        },
        onSettled: () => {
          submitGuardRef.current = false;
        },
      },
    );
  }

  // 접근성 이름은 미완료 상태에서만 작성자·날짜를 붙입니다. 접수됨 상태는 가시 텍스트와 같게 둡니다.
  return (
    <>
      <div className="flex flex-col items-end gap-8">
        <Button
          type="button"
          variant="secondary"
          size="s"
          disabled={isReported || memberStatus === 'loading'}
          aria-label={isReported ? undefined : `${authorName} ${dateLabel} 리뷰 신고하기`}
          onClick={openDialog}
        >
          {isReported ? '신고 접수됨' : '신고하기'}
        </Button>
        {isLoginNeeded ? (
          <p role="status" className="text-caption text-text-2">
            리뷰 신고는 로그인 후 이용할 수 있습니다.
          </p>
        ) : null}
        {isSessionError ? (
          <p role="alert" className="text-caption text-danger">
            로그인 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.
          </p>
        ) : null}
        {cardNotice ? (
          <p role="alert" className="text-caption text-danger">
            {cardNotice}
          </p>
        ) : null}
      </div>
      <Modal
        isOpen={isOpen}
        onClose={closeDialog}
        title="리뷰 신고"
        description="신고 사유를 선택해 주세요. 접수된 신고는 운영팀이 검토합니다."
        showCloseButton
        actions={
          <>
            <Button variant="secondary" disabled={reportMutation.isPending} onClick={closeDialog}>
              취소
            </Button>
            <Button type="submit" form={reportFormId} disabled={reportMutation.isPending}>
              {reportMutation.isPending ? '접수 중…' : '신고 접수'}
            </Button>
          </>
        }
      >
        <form id={reportFormId} onSubmit={handleSubmit} className="mt-20 space-y-16" noValidate>
          <SelectField
            id={reportReasonId}
            label="신고 사유"
            showRequiredIndicator
            placeholder="사유를 선택해 주세요"
            options={REVIEW_REPORT_REASON_OPTIONS}
            value={reasonValue}
            onChange={(event) => {
              setReasonValue(event.currentTarget.value);
              setFormError('');
            }}
          />
          <div className="flex flex-col gap-8">
            <label htmlFor={reportDetailId} className="text-label-m">
              상세 내용 (선택)
            </label>
            <textarea
              id={reportDetailId}
              rows={4}
              maxLength={REVIEW_REPORT_DETAIL_MAX_LENGTH}
              value={detail}
              onChange={(event) => {
                setDetail(event.currentTarget.value);
                setFormError('');
              }}
              aria-invalid={formError ? true : undefined}
              aria-describedby={formError ? reportErrorId : undefined}
              className="w-full resize-y rounded-8 border border-line-strong bg-bg p-12 text-body-m focus-ring outline-none"
            />
            <p className="text-caption text-text-3">
              {detail.length}/{REVIEW_REPORT_DETAIL_MAX_LENGTH}자 이내로 입력해 주세요.
            </p>
          </div>
          {formError ? (
            <p id={reportErrorId} role="alert" className="text-caption text-danger">
              {formError}
            </p>
          ) : null}
        </form>
      </Modal>
    </>
  );
}
