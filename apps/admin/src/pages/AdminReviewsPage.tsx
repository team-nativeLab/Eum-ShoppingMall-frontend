import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdminReviewReportResponse,
  ReviewReportReason,
  ReviewReportStatus,
} from '@eum/api/types';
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

type ReviewsView = 'reviews' | 'reports';

const REVIEWS_VIEW_OPTIONS: readonly AdminTabOption<ReviewsView>[] = [
  { value: 'reviews', label: '상품 리뷰' },
  { value: 'reports', label: '리뷰 신고' },
];

/** 상품 리뷰 공개 여부와 공개 답변·내부 메모, 리뷰 신고 처리를 관리합니다. */
export function AdminReviewsPage() {
  const [view, setView] = useState<ReviewsView>('reviews');
  return (
    <section aria-label="상품 리뷰 관리">
      <AdminPageHeader title="상품 리뷰" />
      <AdminTabs
        label="리뷰 관리 화면"
        options={REVIEWS_VIEW_OPTIONS}
        value={view}
        onChange={setView}
      />
      <div className="mt-16">
        {view === 'reviews' ? <ProductReviewsPanel /> : <ReviewReportsPanel />}
      </div>
    </section>
  );
}

function ProductReviewsPanel() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const [reply, setReply] = useState<string | null>(null);
  const [memo, setMemo] = useState<string | null>(null);
  const [visible, setVisible] = useState<boolean | null>(null);
  const [message, setMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const reviewsQuery = useQuery({
    queryKey: ['admin', 'reviews', page, 'id,DESC'],
    queryFn: async ({ signal }) =>
      (await getShopApi()).products.adminListReviewsPage(
        { page, pageSize: 20, sort: 'id,DESC' },
        { signal },
      ),
  });
  const reviews = reviewsQuery.data?.items ?? [];
  const active = reviews.find((review) => review.id === selectedId) ?? reviews[0];
  const totalPages = Math.max(1, Math.ceil((reviewsQuery.data?.totalCount ?? 0) / 20));
  useEffect(() => {
    if (page > totalPages) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPage(totalPages);
    }
  }, [page, totalPages]);
  useEffect(() => {
    if (active && active.id !== selectedId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedId(active.id);
      setReply(null);
      setMemo(null);
      setVisible(null);
      setMessage('');
    } else if (!active && selectedId) {
      setSelectedId('');
      setReply(null);
      setMemo(null);
      setVisible(null);
    }
  }, [active, selectedId]);
  if (reviewsQuery.isPending) return <AdminLoading label="상품 리뷰를 불러오고 있습니다." />;
  if (reviewsQuery.isError)
    return (
      <AdminError
        title="상품 리뷰를 불러오지 못했습니다"
        onRetry={() => {
          void reviewsQuery.refetch();
        }}
      />
    );
  const activeReply = reply ?? active?.adminReply ?? '';
  const activeMemo = memo ?? active?.adminMemo ?? '';
  const activeVisibility = visible ?? active?.isVisible ?? true;
  const productName = (review: (typeof reviews)[number]) => review.productName ?? '상품 정보 없음';
  const save = async () => {
    if (!active || isSaving) return;
    setIsSaving(true);
    setMessage('');
    try {
      await (
        await getShopApi()
      ).products.updateReviewAdmin(active.id, {
        adminReply: activeReply.trim(),
        adminMemo: activeMemo,
        isVisible: activeVisibility,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'reviews'] }),
        queryClient.invalidateQueries({ queryKey: ['reviews'] }),
        queryClient.invalidateQueries({ queryKey: ['product-reviews'] }),
      ]);
      setReply(null);
      setMemo(null);
      setVisible(null);
      setMessage('서버 API에 리뷰 공개 여부와 답변을 저장했습니다.');
    } catch (error) {
      setMessage(getAdminMutationErrorMessage(error, '리뷰', '저장'));
    } finally {
      setIsSaving(false);
    }
  };
  return (
    <div>
      <p className="mb-16 text-caption text-text-3">
        전체 {(reviewsQuery.data?.totalCount ?? 0).toLocaleString('ko-KR')}건
      </p>
      <AdminNotice tone="warning" className="mb-16">
        공개 여부는 서버의 visible 필드에 저장됩니다. 리뷰 답변과 내부 메모는 계약된 관리자 필드에
        각각 저장됩니다.
      </AdminNotice>
      <div className="grid items-start gap-16 xl:grid-cols-[minmax(360px,1fr)_minmax(420px,1.2fr)]">
        <div>
          <section aria-label="리뷰 목록" className="rounded-12 border border-line bg-bg">
            {reviews.length ? (
              <ul className="divide-y divide-line">
                {reviews.map((review) => (
                  <li key={review.id}>
                    <button
                      type="button"
                      aria-pressed={active?.id === review.id}
                      onClick={() => {
                        setSelectedId(review.id);
                        setReply(null);
                        setMemo(null);
                        setVisible(null);
                        setMessage('');
                      }}
                      className="w-full p-16 text-left focus-ring hover:bg-surface"
                    >
                      <span className="flex items-center justify-between gap-8">
                        <span className="font-medium">
                          {productName(review)} · {'★'.repeat(review.rating)}
                        </span>
                        <span className="text-caption text-text-3">
                          {review.isVisible ? '노출' : '숨김'}
                        </span>
                      </span>
                      <span className="mt-4 block truncate text-body-s text-text-2">
                        {review.content}
                      </span>
                      <span className="mt-4 block text-caption text-text-3">
                        {review.authorName} · {formatAdminDateTime(review.createdAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <AdminEmpty title="등록된 리뷰가 없습니다" />
            )}
          </section>
          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={(nextPage) => {
              setSelectedId('');
              setReply(null);
              setMemo(null);
              setVisible(null);
              setPage(nextPage);
            }}
            className="mt-16 flex justify-center"
          />
        </div>
        {active ? (
          <section aria-label="리뷰 상세" className="rounded-12 border border-line bg-bg p-24">
            <h2 className="text-h3">{productName(active)}</h2>
            <p className="mt-8 text-caption text-text-3">
              {active.authorName} · {formatAdminDateTime(active.createdAt)} · 평점 {active.rating}점
            </p>
            {active.optionLabel ? (
              <p className="mt-8 text-caption text-text-3">옵션 {active.optionLabel}</p>
            ) : null}
            <p className="mt-20 text-body-s whitespace-pre-wrap">{active.content}</p>
            <label className="mt-20 flex items-center gap-8 text-body-s">
              <input
                type="checkbox"
                checked={activeVisibility}
                onChange={(event) => setVisible(event.target.checked)}
              />
              Web에 공개
            </label>
            <label className="mt-16 grid gap-8 text-label-m">
              고객 공개 답변
              <textarea
                value={activeReply}
                onChange={(event) => setReply(event.target.value)}
                maxLength={2000}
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
                변경 저장
              </Button>
            </div>
          </section>
        ) : (
          <AdminEmpty title="리뷰를 선택해 주세요" />
        )}
      </div>
    </div>
  );
}

type ReportStatusFilter = '' | ReviewReportStatus;

const REPORT_PAGE_SIZE = 20;

const REPORT_STATUS_FILTER_OPTIONS: readonly { value: ReportStatusFilter; label: string }[] = [
  { value: '', label: '전체' },
  { value: 'RECEIVED', label: '접수' },
  { value: 'RESOLVED', label: '처리 완료' },
  { value: 'REJECTED', label: '반려' },
];

const REPORT_STATUS_LABELS: Record<ReviewReportStatus, string> = {
  RECEIVED: '접수',
  RESOLVED: '처리 완료',
  REJECTED: '반려',
};

const REPORT_REASON_LABELS: Record<ReviewReportReason, string> = {
  SPAM: '광고·홍보',
  ABUSE: '욕설·비방',
  OBSCENE: '음란·선정적인 내용',
  PRIVACY: '개인정보 노출',
  IRRELEVANT: '상품과 무관한 내용',
  OTHER: '기타',
};

/** 고객이 접수한 리뷰 신고를 상태 필터·페이지로 보고 처리 상태와 관리자 메모를 저장합니다. */
function ReviewReportsPanel() {
  const [statusFilter, setStatusFilter] = useState<ReportStatusFilter>('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const reportsQuery = useQuery({
    queryKey: ['admin', 'review-reports', statusFilter, page],
    queryFn: async ({ signal }) =>
      (await getShopApi()).reviewReports.adminListPage(
        {
          page,
          pageSize: REPORT_PAGE_SIZE,
          ...(statusFilter === '' ? {} : { status: statusFilter }),
        },
        { signal },
      ),
  });
  const reports = reportsQuery.data?.items ?? [];
  const activeReport = reports.find((report) => report.id === selectedId) ?? reports[0];
  const totalPages = Math.max(
    1,
    Math.ceil((reportsQuery.data?.totalCount ?? 0) / REPORT_PAGE_SIZE),
  );
  useEffect(() => {
    if (page > totalPages) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPage(totalPages);
    }
  }, [page, totalPages]);
  const renderReportList = () => {
    if (reportsQuery.isPending) return <AdminLoading label="리뷰 신고를 불러오고 있습니다." />;
    if (reportsQuery.isError)
      return (
        <AdminError
          onRetry={() => {
            void reportsQuery.refetch();
          }}
        />
      );
    if (reports.length === 0) return <AdminEmpty title="리뷰 신고가 없습니다" />;
    return (
      <ul className="divide-y divide-line">
        {reports.map((report) => (
          <li key={report.id}>
            <button
              type="button"
              aria-pressed={activeReport?.id === report.id}
              onClick={() => setSelectedId(report.id)}
              className="w-full p-16 text-left focus-ring hover:bg-surface"
            >
              <span className="flex items-center justify-between gap-8">
                <span className="font-medium">
                  {REPORT_REASON_LABELS[report.reason]} · {report.productName ?? '상품 정보 없음'}
                </span>
                <span className="text-caption text-text-3">
                  {REPORT_STATUS_LABELS[report.status]}
                </span>
              </span>
              <span className="mt-4 block truncate text-body-s text-text-2">
                {report.reviewContent}
              </span>
              <span className="mt-4 block text-caption text-text-3">
                {report.reporterName ?? '신고자 정보 없음'} ·{' '}
                {formatAdminDateTime(report.createdAt)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    );
  };
  return (
    <div>
      <AdminNotice tone="warning" className="mb-16">
        신고 처리 상태와 관리자 메모만 바꿉니다. 리뷰를 숨기려면 상품 리뷰 탭에서 공개 여부를 바꿔
        주세요.
      </AdminNotice>
      <div className="mb-16 flex flex-wrap items-center justify-between gap-8">
        <p className="text-caption text-text-3">
          전체 {(reportsQuery.data?.totalCount ?? 0).toLocaleString('ko-KR')}건
        </p>
        <label className="flex items-center gap-8 text-body-s">
          처리 상태
          <AdminSelect
            aria-label="신고 처리 상태 필터"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as ReportStatusFilter);
              setPage(1);
              setSelectedId('');
            }}
            wrapperClassName="w-160"
            className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
          >
            {REPORT_STATUS_FILTER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </AdminSelect>
        </label>
      </div>
      <div className="grid items-start gap-16 xl:grid-cols-[minmax(360px,1fr)_minmax(420px,1.2fr)]">
        <div>
          <section aria-label="리뷰 신고 목록" className="rounded-12 border border-line bg-bg">
            {renderReportList()}
          </section>
          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={(nextPage) => {
              setSelectedId('');
              setPage(nextPage);
            }}
            className="mt-16 flex justify-center"
          />
        </div>
        {activeReport ? (
          <ReviewReportDetail key={activeReport.id} report={activeReport} />
        ) : (
          <AdminEmpty title="신고를 선택해 주세요" />
        )}
      </div>
    </div>
  );
}

const REPORT_STATUS_CHOICES: readonly ReviewReportStatus[] = ['RECEIVED', 'RESOLVED', 'REJECTED'];

/** 신고 한 건의 사유·대상 리뷰를 보여 주고 처리 상태와 관리자 메모를 저장합니다. 목록에서 신고가 바뀌면 key로 초기화합니다. */
function ReviewReportDetail({ report }: { report: AdminReviewReportResponse }) {
  const queryClient = useQueryClient();
  const [draftStatus, setDraftStatus] = useState<ReviewReportStatus>(report.status);
  const [draftMemo, setDraftMemo] = useState<string>(report.adminMemo ?? '');
  const [message, setMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const isStatusChanged = draftStatus !== report.status;
  const isMemoChanged = draftMemo !== (report.adminMemo ?? '');
  const hasChanges = isStatusChanged || isMemoChanged;
  const reviewStateLabel = report.reviewDeleted
    ? '작성자가 삭제한 리뷰'
    : report.reviewVisible
      ? '고객에게 노출 중'
      : '숨김 처리됨';
  const save = async () => {
    if (!hasChanges || isSaving) return;
    setIsSaving(true);
    setMessage('');
    try {
      // 바뀐 항목만 보냅니다. 처리 시각은 상태가 바뀔 때만 서버가 갱신합니다.
      await (
        await getShopApi()
      ).reviewReports.adminUpdate(report.id, {
        ...(isStatusChanged ? { status: draftStatus } : {}),
        ...(isMemoChanged ? { adminMemo: draftMemo } : {}),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'review-reports'] });
      setMessage('서버 API에 신고 처리 상태와 관리자 메모를 저장했습니다.');
    } catch (error) {
      setMessage(getAdminMutationErrorMessage(error, '신고', '저장'));
    } finally {
      setIsSaving(false);
    }
  };
  return (
    <section aria-label="리뷰 신고 상세" className="rounded-12 border border-line bg-bg p-24">
      <h2 className="text-h3">{report.productName ?? '상품 정보 없음'}</h2>
      <p className="mt-8 text-caption text-text-3">
        신고 사유 {REPORT_REASON_LABELS[report.reason]} · 신고자{' '}
        {report.reporterName ?? '정보 없음'} · {formatAdminDateTime(report.createdAt)}
      </p>
      {report.detail ? (
        <p className="mt-8 text-body-s whitespace-pre-wrap">신고 상세: {report.detail}</p>
      ) : null}
      <div className="mt-20 rounded-8 border border-line p-12">
        <p className="text-caption text-text-3">대상 리뷰 · {reviewStateLabel}</p>
        <p className="mt-8 text-body-s whitespace-pre-wrap">{report.reviewContent}</p>
      </div>
      <p className="mt-16 text-caption text-text-3">
        처리 시각 {report.handledAt === null ? '—' : formatAdminDateTime(report.handledAt)}
      </p>
      <label className="mt-16 grid gap-8 text-label-m">
        처리 상태
        <AdminSelect
          aria-label="신고 처리 상태 변경"
          value={draftStatus}
          onChange={(event) => setDraftStatus(event.target.value as ReviewReportStatus)}
          wrapperClassName="w-full"
          className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
        >
          {REPORT_STATUS_CHOICES.map((status) => (
            <option key={status} value={status}>
              {REPORT_STATUS_LABELS[status]}
            </option>
          ))}
        </AdminSelect>
      </label>
      <label className="mt-16 grid gap-8 text-label-m">
        관리자 메모
        <textarea
          value={draftMemo}
          onChange={(event) => setDraftMemo(event.target.value)}
          maxLength={2000}
          className="min-h-80 rounded-8 border border-line-control p-12 text-body-s"
        />
      </label>
      <div className="mt-16 flex items-center justify-between gap-8">
        <span role="status" className="text-caption text-info">
          {message}
        </span>
        <Button disabled={!hasChanges || isSaving} onClick={() => void save()}>
          신고 처리 저장
        </Button>
      </div>
    </section>
  );
}
