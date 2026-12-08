'use client';

import type { ProductReview } from '@eum/api/types';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { SelectField } from '@eum/ui/components/TextField';
import { useId, useRef, useState, type FormEvent } from 'react';
import { getOwnerContentErrorMessage } from './product-owner-content';
import { useDeleteProductReviewMutation } from './use-delete-product-review-mutation';
import { useUpdateProductReviewMutation } from './use-update-product-review-mutation';

/** 리뷰 내용 최대 길이. 서버 계약(2,000자 이하)과 같습니다. */
const REVIEW_CONTENT_MAX_LENGTH = 2000;
const REVIEW_RATING_OPTIONS = [5, 4, 3, 2, 1].map((rating) => ({
  value: String(rating),
  label: `별점 ${rating}점`,
}));

/**
 * 본인 리뷰의 수정·삭제 버튼과 확인 대화상자입니다. 호출부가 review.isMine === true일 때만 렌더합니다.
 * 수정은 바꾼 항목만 보내고, 삭제는 확인 대화상자를 한 번 거칩니다.
 */
export function ProductReviewOwnerControls({
  productId,
  review,
}: {
  productId: string;
  review: ProductReview;
}) {
  const editFormId = useId();
  const editContentId = useId();
  const editErrorId = useId();
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [editRating, setEditRating] = useState(String(review.rating));
  const [editContent, setEditContent] = useState(review.content);
  const [editError, setEditError] = useState('');
  const [actionError, setActionError] = useState('');
  const [feedback, setFeedback] = useState('');
  // 연타와 같은 틱 재진입을 막습니다(state 갱신 전에 들어오는 클릭).
  const actionGuardRef = useRef(false);
  const updateReview = useUpdateProductReviewMutation(productId);
  const deleteReview = useDeleteProductReviewMutation(productId);
  const isBusy = updateReview.isPending || deleteReview.isPending;

  function openEdit() {
    setEditRating(String(review.rating));
    setEditContent(review.content);
    setEditError('');
    setActionError('');
    setFeedback('');
    setIsEditOpen(true);
  }

  function closeEdit() {
    if (!updateReview.isPending) setIsEditOpen(false);
  }

  function handleEditSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (actionGuardRef.current) return;
    const nextContent = editContent.trim();
    if (!nextContent) {
      setEditError('리뷰 내용을 입력해 주세요.');
      return;
    }
    if (nextContent.length > REVIEW_CONTENT_MAX_LENGTH) {
      setEditError('리뷰 내용은 2,000자 이하로 입력해 주세요.');
      return;
    }
    const nextRating = Number(editRating);
    // 바뀐 항목만 보냅니다. 서버는 보낸 항목만 바꿉니다.
    const input: { rating?: number; content?: string } = {};
    if (nextRating !== review.rating) input.rating = nextRating;
    if (nextContent !== review.content) input.content = nextContent;
    if (input.rating === undefined && input.content === undefined) {
      setIsEditOpen(false);
      return;
    }
    actionGuardRef.current = true;
    setEditError('');
    updateReview.mutate(
      { reviewId: review.id, input },
      {
        onSuccess: () => {
          setIsEditOpen(false);
          setFeedback('리뷰를 수정했습니다.');
        },
        onError: (error) => {
          setEditError(getOwnerContentErrorMessage(error, 'review'));
        },
        onSettled: () => {
          actionGuardRef.current = false;
        },
      },
    );
  }

  function handleDelete() {
    if (actionGuardRef.current) return;
    actionGuardRef.current = true;
    setActionError('');
    deleteReview.mutate(review.id, {
      // 성공하면 목록이 다시 받아져 이 리뷰가 사라지므로 별도 완료 문구는 두지 않습니다.
      onSuccess: () => {
        setIsDeleteOpen(false);
      },
      onError: (error) => {
        setIsDeleteOpen(false);
        setActionError(getOwnerContentErrorMessage(error, 'review'));
      },
      onSettled: () => {
        actionGuardRef.current = false;
      },
    });
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center gap-8">
        <Button type="button" variant="secondary" size="s" disabled={isBusy} onClick={openEdit}>
          수정
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="s"
          disabled={isBusy}
          onClick={() => {
            setActionError('');
            setIsDeleteOpen(true);
          }}
        >
          삭제
        </Button>
      </div>
      {feedback ? (
        <p role="status" className="text-caption text-text-2">
          {feedback}
        </p>
      ) : null}
      {actionError ? (
        <p role="alert" className="text-caption text-danger">
          {actionError}
        </p>
      ) : null}
      <Modal
        isOpen={isEditOpen}
        onClose={closeEdit}
        title="리뷰 수정"
        description="별점과 리뷰 내용을 고칠 수 있습니다."
        showCloseButton
        actions={
          <>
            <Button variant="secondary" disabled={updateReview.isPending} onClick={closeEdit}>
              취소
            </Button>
            <Button type="submit" form={editFormId} disabled={updateReview.isPending}>
              {updateReview.isPending ? '저장 중…' : '저장'}
            </Button>
          </>
        }
      >
        <form id={editFormId} onSubmit={handleEditSubmit} className="mt-20 space-y-16" noValidate>
          <SelectField
            label="별점"
            options={REVIEW_RATING_OPTIONS}
            value={editRating}
            onChange={(event) => setEditRating(event.currentTarget.value)}
          />
          <div className="flex flex-col gap-8">
            <label htmlFor={editContentId} className="text-label-m">
              리뷰 내용
            </label>
            <textarea
              id={editContentId}
              rows={6}
              maxLength={REVIEW_CONTENT_MAX_LENGTH}
              value={editContent}
              onChange={(event) => {
                setEditContent(event.currentTarget.value);
                setEditError('');
              }}
              aria-invalid={editError ? true : undefined}
              aria-describedby={editError ? editErrorId : undefined}
              className="w-full resize-y rounded-8 border border-line-strong bg-bg p-12 text-body-m focus-ring outline-none"
            />
          </div>
          {editError ? (
            <p id={editErrorId} role="alert" className="text-caption text-danger">
              {editError}
            </p>
          ) : null}
        </form>
      </Modal>
      <Modal
        isOpen={isDeleteOpen}
        onClose={() => {
          if (!deleteReview.isPending) setIsDeleteOpen(false);
        }}
        title="리뷰를 삭제할까요?"
        description="삭제한 리뷰는 되돌릴 수 없습니다."
        tone="danger"
        actions={
          <>
            <Button
              variant="secondary"
              disabled={deleteReview.isPending}
              onClick={() => setIsDeleteOpen(false)}
            >
              취소
            </Button>
            <Button variant="danger" disabled={deleteReview.isPending} onClick={handleDelete}>
              {deleteReview.isPending ? '삭제 중…' : '삭제하기'}
            </Button>
          </>
        }
      />
    </div>
  );
}
