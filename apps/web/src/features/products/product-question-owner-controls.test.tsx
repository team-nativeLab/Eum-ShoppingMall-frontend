import { ApiError } from '@eum/api/errors';
import type { ProductQuestion } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getShopApi } from '@/lib/shop-api';
import { ProductQuestionOwnerControls } from './product-question-owner-controls';

vi.mock('@/lib/shop-api', () => ({ getShopApi: vi.fn() }));

const myQuestion: ProductQuestion = {
  id: 'question-1',
  productId: 'product-1',
  authorName: '김*리',
  title: '배송 일정 문의',
  body: '언제 받을 수 있나요?',
  isPrivate: false,
  status: 'waiting',
  createdAt: '2026-10-01T00:00:00.000Z',
  answer: null,
  isMine: true,
};

const deleteQuestion = vi.fn<(...args: unknown[]) => Promise<void>>();

function renderWithQuery(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  deleteQuestion.mockReset().mockResolvedValue(undefined);
  vi.mocked(getShopApi).mockResolvedValue({
    products: { deleteQuestion },
  } as unknown as Awaited<ReturnType<typeof getShopApi>>);
});

describe('ProductQuestionOwnerControls', () => {
  it('삭제는 확인 대화상자를 거친 뒤 문의 id로 요청합니다', async () => {
    renderWithQuery(<ProductQuestionOwnerControls productId="product-1" question={myQuestion} />);

    fireEvent.click(screen.getByRole('button', { name: '삭제' }));
    fireEvent.click(screen.getByRole('button', { name: '삭제하기' }));

    await waitFor(() => expect(deleteQuestion).toHaveBeenCalledTimes(1));
    expect(deleteQuestion).toHaveBeenCalledWith('product-1', 'question-1');
  });

  it('취소하면 요청하지 않습니다', async () => {
    renderWithQuery(<ProductQuestionOwnerControls productId="product-1" question={myQuestion} />);

    fireEvent.click(screen.getByRole('button', { name: '삭제' }));
    fireEvent.click(screen.getByRole('button', { name: '취소' }));

    expect(deleteQuestion).not.toHaveBeenCalled();
  });

  it('409 답변 완료 실패는 서버 message 대신 고정 문구를 보여 줍니다', async () => {
    deleteQuestion.mockRejectedValueOnce(
      new ApiError('HTTP', '서버 원문 답변 완료', {
        status: 409,
        serverCode: 'PRODUCT_QUESTION_ANSWERED',
      }),
    );
    renderWithQuery(<ProductQuestionOwnerControls productId="product-1" question={myQuestion} />);

    fireEvent.click(screen.getByRole('button', { name: '삭제' }));
    fireEvent.click(screen.getByRole('button', { name: '삭제하기' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '답변이 등록된 문의는 삭제할 수 없습니다. 목록을 새로고침해 주세요.',
    );
    expect(screen.queryByText(/서버 원문/)).not.toBeInTheDocument();
  });
});
