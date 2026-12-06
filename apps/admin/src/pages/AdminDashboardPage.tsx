import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AdminCountTile,
  AdminError,
  AdminLoading,
  AdminPageHeader,
  AdminSelect,
  formatAdminCurrency,
  formatAdminDateTime,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import type { AdminDashboardPeriod, AdminDashboardSummary } from '@eum/api/types';

const DASHBOARD_SUMMARY_QUERY_KEY = (period: AdminDashboardPeriod) =>
  ['admin', 'dashboard', 'summary', period] as const;
const ADMIN_DASHBOARD_PERIOD_OPTIONS = [
  { value: 'TODAY', label: '오늘' },
  { value: 'WEEK', label: '최근 7일' },
  { value: 'MONTH', label: '최근 30일' },
] as const;

async function loadAdminDashboardSummary(
  period: AdminDashboardPeriod,
  signal: AbortSignal,
): Promise<AdminDashboardSummary> {
  const api = await getShopApi();
  return api.dashboard.getAdminSummary(period, { signal });
}

function AdminDashboardSummaryCards({
  summary,
  periodLabel,
}: {
  summary: AdminDashboardSummary | undefined;
  periodLabel: string;
}) {
  return (
    <section
      className="mb-16 grid grid-cols-4 gap-12"
      aria-label={`운영 지표: 주문·매출·신규 회원 ${periodLabel}, 대기 문의 현재 기준`}
    >
      <AdminCountTile
        label="결제 완료 주문"
        value={summary?.paidOrderCount ?? '—'}
        href="/orders"
        hint={periodLabel}
      />
      <AdminCountTile
        label="매출"
        value={summary?.salesAmount == null ? '—' : formatAdminCurrency(summary.salesAmount)}
        href="/orders"
        hint={periodLabel}
      />
      <AdminCountTile
        label="신규 회원"
        value={summary?.newMemberCount ?? '—'}
        href="/members"
        hint={periodLabel}
      />
      <AdminCountTile
        label="대기 문의"
        value={summary?.pendingInquiryCount ?? '—'}
        href="/content/inquiries"
        hint="현재 대기"
      />
    </section>
  );
}

export function AdminDashboardPage() {
  const [selectedPeriod, setSelectedPeriod] = useState<AdminDashboardPeriod>('WEEK');
  const summaryQuery = useQuery({
    queryKey: DASHBOARD_SUMMARY_QUERY_KEY(selectedPeriod),
    queryFn: ({ signal }) => loadAdminDashboardSummary(selectedPeriod, signal),
  });

  const periodLabel =
    ADMIN_DASHBOARD_PERIOD_OPTIONS.find((option) => option.value === selectedPeriod)?.label ??
    '최근 7일';
  const periodStartLabel = summaryQuery.data?.from
    ? formatAdminDateTime(summaryQuery.data.from)
    : '—';

  return (
    <section>
      <AdminPageHeader
        title="대시보드"
        description={`기간 시작 ${periodStartLabel}`}
        action={
          <label className="flex items-center gap-8 text-label-m">
            조회 기간
            <AdminSelect
              aria-label="조회 기간"
              value={selectedPeriod}
              onChange={(event) => {
                const nextPeriod = ADMIN_DASHBOARD_PERIOD_OPTIONS.find(
                  (option) => option.value === event.currentTarget.value,
                )?.value;
                if (nextPeriod) setSelectedPeriod(nextPeriod);
              }}
              className="h-40 rounded-8 border border-line-control bg-bg px-12"
            >
              {ADMIN_DASHBOARD_PERIOD_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </AdminSelect>
          </label>
        }
      />
      <AdminDashboardSummaryCards summary={summaryQuery.data} periodLabel={periodLabel} />
      {summaryQuery.isPending ? (
        <AdminLoading label="대시보드 현황을 불러오고 있습니다." />
      ) : null}
      {summaryQuery.isError || (!summaryQuery.isPending && !summaryQuery.data) ? (
        <AdminError onRetry={() => void summaryQuery.refetch()} />
      ) : null}
    </section>
  );
}
