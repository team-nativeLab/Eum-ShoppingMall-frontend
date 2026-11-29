import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button } from '@eum/ui/components/Button';
import { Pagination } from '@eum/ui/components/Pagination';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  formatAdminDateTime,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import { getAdminApiConfig } from '@/lib/api-config';
import { getAdminMutationErrorMessage } from '@/lib/admin-api-message';

/** 상품 문의 처리 화면. 공개 답변과 내부 메모를 분리해 저장합니다. */
export function AdminProductQuestionsPage() {
  const queryClient = useQueryClient();
  const isRealMode = getAdminApiConfig().mode === 'real';
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [memo, setMemo] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const questionsQuery = useQuery({
    queryKey: ['admin', 'product-questions', page],
    queryFn: async ({ signal }) =>
      (await getShopApi()).products.adminListQuestionsPage({ page, pageSize: 20 }, { signal }),
  });
  const productsQuery = useQuery({
    queryKey: ['admin', 'products', 'question-labels'],
    queryFn: async ({ signal }) => (await getShopApi()).products.adminList({ signal }),
    enabled: !isRealMode,
  });
  const questions = questionsQuery.data?.items ?? [];
  const activeSummary = questions.find((question) => question.id === selectedId) ?? questions[0];
  const activeId = activeSummary?.id ?? '';
  const detailQuery = useQuery({
    queryKey: ['admin', 'product-questions', 'detail', activeId],
    queryFn: async ({ signal }) =>
      (await getShopApi()).products.adminGetQuestionById(activeId, { signal }),
    enabled: activeId !== '',
  });
  const totalPages = Math.max(1, Math.ceil((questionsQuery.data?.totalCount ?? 0) / 20));
  useEffect(() => {
    if (page > totalPages) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPage(totalPages);
    }
  }, [page, totalPages]);
  useEffect(() => {
    if (activeSummary && activeSummary.id !== selectedId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedId(activeSummary.id);
      setAnswer(null);
      setMemo(null);
      setMessage('');
    } else if (!activeSummary && selectedId) {
      setSelectedId('');
      setAnswer(null);
      setMemo(null);
    }
  }, [activeSummary, selectedId]);
  if (questionsQuery.isPending || (!isRealMode && productsQuery.isPending))
    return <AdminLoading label="상품 문의를 불러오고 있습니다." />;
  if (questionsQuery.isError || (!isRealMode && productsQuery.isError))
    return (
      <AdminError
        title="상품 문의를 불러오지 못했습니다"
        onRetry={() => {
          void questionsQuery.refetch();
          if (!isRealMode) void productsQuery.refetch();
        }}
      />
    );

  const active = detailQuery.data?.id === activeId ? detailQuery.data : undefined;
  const activeAnswer = answer ?? active?.answer ?? '';
  const activeMemo = memo ?? active?.adminMemo ?? '';
  const productName = (question: (typeof questions)[number]) =>
    question.productName ??
    productsQuery.data?.find((product) => product.id === question.productId)?.name ??
    '상품 정보 없음';
  const save = async () => {
    if (!active || isSaving) return;
    setIsSaving(true);
    setMessage('');
    try {
      await (
        await getShopApi()
      ).products.updateQuestionAdmin(active.id, {
        ...(isRealMode ? {} : { status: activeAnswer.trim() ? 'answered' : 'waiting' }),
        answer: isRealMode ? activeAnswer.trim() : activeAnswer.trim() || null,
        adminMemo: activeMemo,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'product-questions'] }),
        queryClient.invalidateQueries({ queryKey: ['product-questions', active.productId] }),
      ]);
      setAnswer(null);
      setMemo(null);
      setMessage(
        isRealMode
          ? '서버 API에 상품 문의 답변과 내부 메모를 저장했습니다.'
          : '상품 문의 답변을 목 API에 저장했습니다. 공개 답변은 같은 목 API 인스턴스의 Web 상품 상세에 반영됩니다.',
      );
    } catch (error) {
      setMessage(getAdminMutationErrorMessage(error, '상품 문의', '저장'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section aria-label="상품 문의 관리">
      <AdminPageHeader
        title="상품 문의"
        description={`전체 ${(questionsQuery.data?.totalCount ?? 0).toLocaleString('ko-KR')}건`}
      />
      <AdminNotice tone="warning" className="mb-16">
        {isRealMode
          ? '상품 문의는 1:1 문의와 별도 API로 관리합니다. 상품명과 문의 내용은 서버 응답을 표시합니다.'
          : '구매자 Web에는 아직 상품 문의 작성 화면이 연결되지 않았습니다. 이 화면은 기존 문의에 답변하는 운영 도구입니다.'}
      </AdminNotice>
      <div className="grid items-start gap-16 xl:grid-cols-[minmax(360px,1fr)_minmax(420px,1.2fr)]">
        <div>
          <section aria-label="상품 문의 목록" className="rounded-12 border border-line bg-bg">
            {questions.length ? (
              <ul className="divide-y divide-line">
                {questions.map((question) => (
                  <li key={question.id}>
                    <button
                      type="button"
                      aria-pressed={activeSummary?.id === question.id}
                      onClick={() => {
                        setSelectedId(question.id);
                        setAnswer(null);
                        setMemo(null);
                        setMessage('');
                      }}
                      className="w-full p-16 text-left focus-ring hover:bg-surface"
                    >
                      <span className="flex items-center justify-between gap-8">
                        <span className="font-medium">
                          {productName(question)} · {question.title}
                        </span>
                        <span className="text-caption text-text-3">
                          {question.status === 'answered' ? '답변 완료' : '대기'}
                        </span>
                      </span>
                      <span className="mt-4 block truncate text-body-s text-text-2">
                        {question.body}
                      </span>
                      <span className="mt-4 block text-caption text-text-3">
                        {question.authorName} · {question.isPrivate ? '비밀 문의' : '공개 문의'} ·{' '}
                        {formatAdminDateTime(question.createdAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <AdminEmpty title="등록된 상품 문의가 없습니다" />
            )}
          </section>
          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={(nextPage) => {
              setSelectedId('');
              setAnswer(null);
              setMemo(null);
              setPage(nextPage);
            }}
            className="mt-16 flex justify-center"
          />
        </div>
        {activeId && detailQuery.isPending ? (
          <AdminLoading label="상품 문의 상세를 불러오고 있습니다." />
        ) : activeId && detailQuery.isError ? (
          <AdminError
            title="상품 문의 상세를 불러오지 못했습니다"
            onRetry={() => void detailQuery.refetch()}
          />
        ) : active ? (
          <section aria-label="상품 문의 상세" className="rounded-12 border border-line bg-bg p-24">
            <h2 className="text-h3">{productName(active)}</h2>
            <p className="mt-8 text-caption text-text-3">
              {active.authorName} · {formatAdminDateTime(active.createdAt)} ·{' '}
              {active.isPrivate ? '비밀 문의' : '공개 문의'}
            </p>
            <h3 className="mt-20 text-title">{active.title}</h3>
            <p className="mt-8 text-body-s whitespace-pre-wrap">{active.body}</p>
            {active.statusHistory?.length ? (
              <ol aria-label="처리 이력" className="mt-16 grid gap-6 text-caption text-text-3">
                {active.statusHistory.map((item, index) => (
                  <li key={`${item.occurredAt}-${index}`}>
                    {formatAdminDateTime(item.occurredAt)} · {item.note}
                  </li>
                ))}
              </ol>
            ) : null}
            <label className="mt-20 grid gap-8 text-label-m">
              고객 공개 답변
              <textarea
                value={activeAnswer}
                onChange={(event) => setAnswer(event.target.value)}
                maxLength={isRealMode ? 2000 : 5000}
                className="min-h-96 rounded-8 border border-line-control p-12 text-body-s"
              />
            </label>
            <label className="mt-16 grid gap-8 text-label-m">
              내부 메모
              <textarea
                value={activeMemo}
                onChange={(event) => setMemo(event.target.value)}
                maxLength={2000}
                className="min-h-80 rounded-8 border border-line-control p-12 text-body-s"
              />
            </label>
            <div className="mt-16 flex items-center justify-between gap-8">
              <span role="status" className="text-caption text-info">
                {message}
              </span>
              <Button disabled={isSaving} onClick={() => void save()}>
                답변 저장
              </Button>
            </div>
          </section>
        ) : (
          <AdminEmpty title="문의 내용을 선택해 주세요" />
        )}
      </div>
    </section>
  );
}
