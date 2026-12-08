'use client';

import type { ProductQuestion } from '@eum/api/types';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { useRef, useState } from 'react';
import { getOwnerContentErrorMessage } from './product-owner-content';
import { useDeleteProductQuestionMutation } from './use-delete-product-question-mutation';

/**
 * 본인 상품 문의의 삭제 버튼과 확인 대화상자입니다. 호출부가 isMine === true이고 답변 전(waiting)일 때만 렌더합니다.
 * 삭제는 확인 대화상자를 한 번 거칩니다.
 */
export function ProductQuestionOwnerControls({
  productId,
  question,
}: {
  productId: string;
  question: ProductQuestion;
}) {
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [actionError, setActionError] = useState('');
  // 연타와 같은 틱 재진입을 막습니다(state 갱신 전에 들어오는 클릭).
  const actionGuardRef = useRef(false);
  const deleteQuestion = useDeleteProductQuestionMutation(productId);

  function handleDelete() {
    if (actionGuardRef.current) return;
    actionGuardRef.current = true;
    setActionError('');
    deleteQuestion.mutate(question.id, {
      onSuccess: () => {
        setIsDeleteOpen(false);
      },
      onError: (error) => {
        setIsDeleteOpen(false);
        setActionError(getOwnerContentErrorMessage(error, 'question'));
      },
      onSettled: () => {
        actionGuardRef.current = false;
      },
    });
  }

  return (
    <div className="mt-12 flex flex-col gap-8">
      <div>
        <Button
          type="button"
          variant="secondary"
          size="s"
          disabled={deleteQuestion.isPending}
          onClick={() => {
            setActionError('');
            setIsDeleteOpen(true);
          }}
        >
          삭제
        </Button>
      </div>
      {actionError ? (
        <p role="alert" className="text-caption text-danger">
          {actionError}
        </p>
      ) : null}
      <Modal
        isOpen={isDeleteOpen}
        onClose={() => {
          if (!deleteQuestion.isPending) setIsDeleteOpen(false);
        }}
        title="문의를 삭제할까요?"
        description="삭제한 문의는 되돌릴 수 없습니다."
        tone="danger"
        actions={
          <>
            <Button
              variant="secondary"
              disabled={deleteQuestion.isPending}
              onClick={() => setIsDeleteOpen(false)}
            >
              취소
            </Button>
            <Button variant="danger" disabled={deleteQuestion.isPending} onClick={handleDelete}>
              {deleteQuestion.isPending ? '삭제 중…' : '삭제하기'}
            </Button>
          </>
        }
      />
    </div>
  );
}
