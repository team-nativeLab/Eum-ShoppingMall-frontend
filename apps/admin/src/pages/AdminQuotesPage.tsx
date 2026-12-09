import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminQuote, QuoteStatus } from '@eum/api/types';
import { Badge, type BadgeTone } from '@eum/ui/components/Badge';
import { Button } from '@eum/ui/components/Button';
import { Pagination } from '@eum/ui/components/Pagination';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminSelect,
  AdminTabs,
  formatAdminDateTime,
  type AdminTabOption,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import { getAdminMutationErrorMessage } from '@/lib/admin-api-message';

type QuoteStatusFilter = 'all' | QuoteStatus;

const PAGE_SIZE = 20;

const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  received: '접수',
  inProgress: '처리 중',
  completed: '완료',
};

const QUOTE_STATUS_TONE: Record<QuoteStatus, BadgeTone> = {
  received: 'warning',
  inProgress: 'neutral',
  completed: 'success',
};

const QUOTE_STATUS_OPTIONS: readonly AdminTabOption<QuoteStatusFilter>[] = [
  { value: 'all', label: '전체' },
  { value: 'received', label: '접수' },
  { value: 'inProgress', label: '처리 중' },
  { value: 'completed', label: '완료' },
];

const QUOTE_STATUS_CHANGE_OPTIONS: readonly QuoteStatus[] = ['received', 'inProgress', 'completed'];

/** 견적 문의를 처리 상태로 거르고, 선택한 문의의 처리 상태를 바꿉니다. */
export function AdminQuotesPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<QuoteStatusFilter>('all');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const [statusDraft, setStatusDraft] = useState<QuoteStatus | null>(null);
  const [message, setMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const quotesQuery = useQuery({
    queryKey: ['admin', 'quotes', statusFilter, page],
    queryFn: async ({ signal }) =>
      (await getShopApi()).quotes.adminListPage(
        {
          page,
          pageSize: PAGE_SIZE,
          ...(statusFilter === 'all' ? {} : { status: statusFilter }),
        },
        { signal },
      ),
  });
  const quotes: AdminQuote[] = quotesQuery.data?.items ?? [];
  const activeQuote = quotes.find((quote) => quote.id === selectedId) ?? quotes[0];
  const totalPages = Math.max(1, Math.ceil((quotesQuery.data?.totalCount ?? 0) / PAGE_SIZE));

  // 처리 상태 변경으로 목록이 줄면 현재 페이지가 범위를 벗어날 수 있어 마지막 페이지로 맞춥니다.
  useEffect(() => {
    if (page > totalPages) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPage(totalPages);
    }
  }, [page, totalPages]);

  if (quotesQuery.isPending) return <AdminLoading label="견적 문의를 불러오고 있습니다." />;
  if (quotesQuery.isError) return <AdminError onRetry={() => void quotesQuery.refetch()} />;

  const activeStatus = activeQuote ? (statusDraft ?? activeQuote.status) : null;
  const resetSelection = () => {
    setSelectedId('');
    setStatusDraft(null);
    setMessage('');
  };

  const saveStatus = async () => {
    if (!activeQuote || activeStatus === null || isSaving) return;
    setIsSaving(true);
    setMessage('');
    try {
      await (await getShopApi()).quotes.updateAdminStatus(activeQuote.id, activeStatus);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'quotes'] });
      setStatusDraft(null);
      setMessage('처리 상태를 저장했습니다.');
    } catch (error) {
      setMessage(getAdminMutationErrorMessage(error, '견적 문의', '저장'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section aria-label="견적 문의 관리">
      <AdminPageHeader
        title="견적 문의"
        description={`전체 ${(quotesQuery.data?.totalCount ?? 0).toLocaleString('ko-KR')}건`}
      />
      <AdminNotice tone="warning" className="mb-16">
        견적 문의에는 연락처와 이메일 같은 개인정보가 들어 있습니다. 처리 상태만 바꾸고, 처리 목적
        밖에서 사용하지 마세요.
      </AdminNotice>
      <AdminTabs
        label="처리 상태 필터"
        options={QUOTE_STATUS_OPTIONS}
        value={statusFilter}
        onChange={(nextFilter) => {
          setStatusFilter(nextFilter);
          setPage(1);
          resetSelection();
        }}
      />
      <div className="mt-16 grid items-start gap-16 xl:grid-cols-[minmax(360px,1fr)_minmax(420px,1.2fr)]">
        <div>
          <section aria-label="견적 문의 목록" className="rounded-12 border border-line bg-bg">
            {quotes.length ? (
              <ul className="divide-y divide-line">
                {quotes.map((quote) => (
                  <li key={quote.id}>
                    <button
                      type="button"
                      aria-pressed={activeQuote?.id === quote.id}
                      onClick={() => {
                        setSelectedId(quote.id);
                        setStatusDraft(null);
                        setMessage('');
                      }}
                      className="w-full p-16 text-left focus-ring hover:bg-surface"
                    >
                      <span className="flex items-center justify-between gap-8">
                        <span className="font-medium">{quote.companyName}</span>
                        <Badge tone={QUOTE_STATUS_TONE[quote.status]}>
                          {QUOTE_STATUS_LABEL[quote.status]}
                        </Badge>
                      </span>
                      <span className="mt-4 block text-caption text-text-3">
                        {quote.memberId === null ? '비회원' : `회원 ${quote.memberId}`} ·{' '}
                        {formatAdminDateTime(quote.createdAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <AdminEmpty title="접수된 견적 문의가 없습니다" />
            )}
          </section>
          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={(nextPage) => {
              setPage(nextPage);
              resetSelection();
            }}
            className="mt-16 flex justify-center"
          />
        </div>
        {activeQuote && activeStatus !== null ? (
          <section aria-label="견적 문의 상세" className="rounded-12 border border-line bg-bg p-24">
            <h2 className="text-h3">{activeQuote.companyName}</h2>
            <p className="mt-8 text-caption text-text-3">
              {activeQuote.memberId === null ? '비회원' : `회원 ID ${activeQuote.memberId}`} ·{' '}
              {formatAdminDateTime(activeQuote.createdAt)}
            </p>
            <dl className="mt-16 grid grid-cols-[96px_minmax(0,1fr)] gap-y-8 text-body-s">
              <dt className="text-text-3">담당자</dt>
              <dd>{activeQuote.managerName}</dd>
              <dt className="text-text-3">연락처</dt>
              <dd>{activeQuote.phone}</dd>
              <dt className="text-text-3">이메일</dt>
              <dd>{activeQuote.email ?? '—'}</dd>
              <dt className="text-text-3">상품</dt>
              <dd>
                {activeQuote.productId === null
                  ? '특정 상품 없음'
                  : `상품 ID ${activeQuote.productId}`}
              </dd>
            </dl>
            <p className="mt-16 text-body-s whitespace-pre-wrap">{activeQuote.content}</p>
            <div className="mt-20 flex flex-wrap items-end gap-12 border-t border-line pt-16">
              <label className="grid gap-8 text-label-m" htmlFor="quote-status-select">
                처리 상태
                <AdminSelect
                  id="quote-status-select"
                  value={activeStatus}
                  disabled={isSaving}
                  onChange={(event) => {
                    setStatusDraft(event.currentTarget.value as QuoteStatus);
                    setMessage('');
                  }}
                  className="h-44 rounded-8 border border-line-control bg-bg px-12 text-body-s"
                >
                  {QUOTE_STATUS_CHANGE_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {QUOTE_STATUS_LABEL[status]}
                    </option>
                  ))}
                </AdminSelect>
              </label>
              <Button
                disabled={isSaving || statusDraft === null || statusDraft === activeQuote.status}
                onClick={() => void saveStatus()}
              >
                처리 상태 저장
              </Button>
            </div>
            {message ? (
              <p role="status" className="mt-12 text-caption text-info">
                {message}
              </p>
            ) : null}
          </section>
        ) : (
          <AdminEmpty title="견적 문의를 선택해 주세요" />
        )}
      </div>
    </section>
  );
}
