import { useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { AdminAuditLog } from '@eum/api/types';
import type { AdminAuditLogListParams } from '@eum/api/shop-api';
import { Button } from '@eum/ui/components/Button';
import { Pagination } from '@eum/ui/components/Pagination';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPanel,
  AdminSelect,
  formatAdminDateTime,
} from '@/components/AdminUI';
import { ApiError } from '@eum/api/errors';
import { getShopApi } from '@/lib/shop-api';

const PAGE_SIZE = 20;

type AuditLogKind = NonNullable<AdminAuditLogListParams['kind']>;
type AuditLogSort = 'id,DESC' | 'id,ASC';

/** 입력 중인 필터 값. 검색 버튼을 눌러야 조회 조건으로 반영됩니다. */
interface AuditLogFilterDraft {
  actorMemberId: string;
  targetType: string;
  kind: '' | AuditLogKind;
  fromDate: string;
  toDate: string;
  sort: AuditLogSort;
}

const EMPTY_FILTER: AuditLogFilterDraft = {
  actorMemberId: '',
  targetType: '',
  kind: '',
  fromDate: '',
  toDate: '',
  sort: 'id,DESC',
};

const KIND_OPTIONS: readonly { value: '' | AuditLogKind; label: string }[] = [
  { value: '', label: '전체' },
  { value: 'READ', label: '조회' },
  { value: 'CHANGE', label: '변경' },
  { value: 'LOGIN', label: '로그인' },
];

const SORT_OPTIONS: readonly { value: AuditLogSort; label: string }[] = [
  { value: 'id,DESC', label: '최신순' },
  { value: 'id,ASC', label: '오래된순' },
];

/**
 * 조회 조건을 어댑터 입력으로 바꿉니다. 화면 페이지는 1부터 시작하고, 서버 페이지는 0부터 시작합니다.
 * 필터 값은 앞뒤 공백을 뗀 뒤 비어 있으면 보내지 않습니다.
 */
function toListParams(filter: AuditLogFilterDraft, page: number): AdminAuditLogListParams {
  const actorMemberId = filter.actorMemberId.trim();
  const targetType = filter.targetType.trim();
  return {
    actorMemberId: actorMemberId || undefined,
    targetType: targetType || undefined,
    kind: filter.kind || undefined,
    fromDate: filter.fromDate || undefined,
    toDate: filter.toDate || undefined,
    page: page - 1,
    size: PAGE_SIZE,
    sort: [filter.sort],
  };
}

/**
 * 필터 검사. 서버는 관리자 회원 ID를 숫자 int64로 받으므로 숫자가 아니면 보내지 않고 먼저 알립니다.
 * 시작일이 종료일보다 늦으면 조회하지 않습니다.
 */
function getFilterError(filter: AuditLogFilterDraft): string {
  const actorMemberId = filter.actorMemberId.trim();
  if (actorMemberId !== '' && !/^[1-9]\d*$/.test(actorMemberId)) {
    return '관리자 회원 ID는 숫자로만 입력해 주세요.';
  }
  if (filter.fromDate && filter.toDate && filter.fromDate > filter.toDate) {
    return '시작일이 종료일보다 늦습니다. 날짜를 다시 선택해 주세요.';
  }
  return '';
}

/**
 * 감사 로그 조회 실패 원인별 안내 문구. 서버 응답 본문은 노출하지 않습니다.
 * 401은 관리자 세션 만료, 403은 권한 부족, 400은 조회 조건 형식 오류로 구분합니다.
 */
function getAuditLogErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'NETWORK') return '네트워크 연결을 확인한 뒤 다시 시도해 주세요.';
    if (error.code === 'INVALID_CREDENTIALS' || error.status === 401) {
      return '관리자 로그인이 만료되었습니다. 다시 로그인한 뒤 조회해 주세요.';
    }
    if (error.status === 403) {
      return '이 계정에는 감사 로그를 볼 권한이 없습니다. 권한이 필요하면 최고 관리자에게 문의해 주세요.';
    }
    if (error.status === 400 || error.code === 'VALIDATION') {
      return '조회 조건(관리자 회원 ID, 날짜 형식)을 확인한 뒤 다시 시도해 주세요.';
    }
    // 5xx는 본문이 JSON이 아니면 INVALID_RESPONSE로도 올라오므로, 형식 문구보다 먼저 검사합니다.
    if (error.status !== undefined && error.status >= 500) {
      return '서버에서 감사 로그를 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    }
    if (error.code === 'INVALID_RESPONSE') {
      return '서버 응답 형식이 예상과 달라 감사 로그를 표시하지 못했습니다.';
    }
  }
  return '잠시 후 다시 시도해 주세요.';
}

function AuditLogRow({ log }: { log: AdminAuditLog }) {
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const detailId = `audit-log-details-${log.id}`;
  return (
    <tr className="border-t border-line align-top">
      <td className="px-12 py-12 whitespace-nowrap">{formatAdminDateTime(log.createdAt)}</td>
      <td className="px-12 py-12">{log.actorMemberId ?? '시스템'}</td>
      <td className="px-12 py-12">{log.action}</td>
      <td className="px-12 py-12">
        {log.targetType}
        {log.targetId ? ` · ${log.targetId}` : ''}
      </td>
      <td className="px-12 py-12">{log.summary}</td>
      <td className="px-12 py-12 tabular-nums">{log.responseStatus}</td>
      <td className="px-12 py-12">{log.ipAddress}</td>
      <td className="px-12 py-12">
        <Button
          type="button"
          variant="ghost"
          size="s"
          aria-expanded={isDetailOpen}
          aria-controls={detailId}
          onClick={() => setIsDetailOpen((open) => !open)}
        >
          {isDetailOpen ? '상세 닫기' : '상세 보기'}
        </Button>
        {isDetailOpen ? (
          <pre id={detailId} className="mt-8 max-w-320 text-caption whitespace-pre-wrap">
            {log.details}
          </pre>
        ) : null}
      </td>
    </tr>
  );
}

/** 관리자 감사 로그 조회 화면. 필터를 모두 노출하고, 상세 내용은 펼쳐 볼 때만 보입니다. */
export function AdminAuditLogsPage() {
  const [draft, setDraft] = useState<AuditLogFilterDraft>(EMPTY_FILTER);
  const [appliedFilter, setAppliedFilter] = useState<AuditLogFilterDraft>(EMPTY_FILTER);
  const [page, setPage] = useState(1);
  const [filterError, setFilterError] = useState('');
  const auditLogsQuery = useQuery({
    queryKey: ['admin', 'audit-logs', appliedFilter, page],
    // 페이지를 옮기는 동안 이전 결과를 유지해 Pagination이 사라지지 않게 합니다.
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) =>
      (await getShopApi()).adminAuditLogs.listPage(toListParams(appliedFilter, page), { signal }),
  });

  const updateDraft = <Key extends keyof AuditLogFilterDraft>(
    key: Key,
    value: AuditLogFilterDraft[Key],
  ) => setDraft((previous) => ({ ...previous, [key]: value }));

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextFilterError = getFilterError(draft);
    setFilterError(nextFilterError);
    if (nextFilterError) return;
    setAppliedFilter(draft);
    setPage(1);
  };

  const handleReset = () => {
    setDraft(EMPTY_FILTER);
    setAppliedFilter(EMPTY_FILTER);
    setFilterError('');
    setPage(1);
  };

  // 검색 조건·페이지를 바꾼 뒤 새 결과를 기다리는 동안에는 이전 결과를 흐리게 보여 줍니다.
  const isSwitchingPage = auditLogsQuery.isPlaceholderData;
  const result = auditLogsQuery.data;
  const logs = result?.content ?? [];
  const totalPages = Math.max(1, result?.totalPages ?? 1);
  const totalElements = result?.totalElements ?? 0;

  return (
    <section aria-label="감사 로그">
      <AdminPageHeader
        title="감사 로그"
        description="관리자 조회·변경·로그인 기록을 확인합니다. 기록은 조회만 할 수 있습니다."
      />
      <AdminPanel title="검색 조건" className="mb-16">
        <form
          onSubmit={handleSearchSubmit}
          className="grid min-w-0 gap-x-16 gap-y-12 p-20 sm:grid-cols-2 lg:grid-cols-3"
        >
          <label className="grid min-w-0 gap-4 text-body-s">
            관리자 회원 ID
            <input
              type="text"
              inputMode="numeric"
              value={draft.actorMemberId}
              onChange={(event) => updateDraft('actorMemberId', event.target.value)}
              className="h-40 w-full min-w-0 rounded-8 border border-line-control px-8"
            />
          </label>
          <label className="grid min-w-0 gap-4 text-body-s">
            대상 유형
            <input
              type="text"
              value={draft.targetType}
              onChange={(event) => updateDraft('targetType', event.target.value)}
              className="h-40 w-full min-w-0 rounded-8 border border-line-control px-8"
            />
          </label>
          <label className="grid min-w-0 gap-4 text-body-s">
            구분
            <AdminSelect
              value={draft.kind}
              onChange={(event) => updateDraft('kind', event.target.value as '' | AuditLogKind)}
              className="h-40 w-full min-w-0"
            >
              {KIND_OPTIONS.map((option) => (
                <option key={option.label} value={option.value}>
                  {option.label}
                </option>
              ))}
            </AdminSelect>
          </label>
          <label className="grid min-w-0 gap-4 text-body-s">
            시작일
            <input
              type="date"
              value={draft.fromDate}
              onChange={(event) => updateDraft('fromDate', event.target.value)}
              className="h-40 w-full min-w-0 rounded-8 border border-line-control px-8"
            />
          </label>
          <label className="grid min-w-0 gap-4 text-body-s">
            종료일
            <input
              type="date"
              value={draft.toDate}
              onChange={(event) => updateDraft('toDate', event.target.value)}
              className="h-40 w-full min-w-0 rounded-8 border border-line-control px-8"
            />
          </label>
          <label className="grid min-w-0 gap-4 text-body-s">
            정렬
            <AdminSelect
              value={draft.sort}
              onChange={(event) => updateDraft('sort', event.target.value as AuditLogSort)}
              className="h-40 w-full min-w-0"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </AdminSelect>
          </label>
          {filterError ? (
            <p role="alert" className="text-caption text-danger sm:col-span-2 lg:col-span-3">
              {filterError}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-8 sm:col-span-2 lg:col-span-3">
            <Button type="submit">검색</Button>
            <Button type="button" variant="secondary" onClick={handleReset}>
              초기화
            </Button>
          </div>
        </form>
      </AdminPanel>
      {auditLogsQuery.isPending ? <AdminLoading label="감사 로그를 불러오고 있습니다." /> : null}
      {auditLogsQuery.isError ? (
        <AdminError
          title="감사 로그를 불러오지 못했습니다"
          description={getAuditLogErrorMessage(auditLogsQuery.error)}
          onRetry={() => void auditLogsQuery.refetch()}
        />
      ) : null}
      {auditLogsQuery.isSuccess && logs.length === 0 ? (
        <AdminEmpty title="조건에 맞는 감사 로그가 없습니다." />
      ) : null}
      {auditLogsQuery.isSuccess && logs.length > 0 ? (
        <div
          aria-busy={isSwitchingPage}
          className={
            isSwitchingPage
              ? 'opacity-60 transition-opacity motion-reduce:transition-none'
              : undefined
          }
        >
          <AdminPanel title={`감사 로그 ${totalElements.toLocaleString('ko-KR')}건`}>
            <div className="overflow-x-auto">
              <table className="w-full text-body-s">
                <thead className="text-left text-text-2">
                  <tr>
                    <th scope="col" className="px-12 py-12">
                      시각
                    </th>
                    <th scope="col" className="px-12 py-12">
                      관리자 ID
                    </th>
                    <th scope="col" className="px-12 py-12">
                      작업
                    </th>
                    <th scope="col" className="px-12 py-12">
                      대상
                    </th>
                    <th scope="col" className="px-12 py-12">
                      요약
                    </th>
                    <th scope="col" className="px-12 py-12">
                      응답
                    </th>
                    <th scope="col" className="px-12 py-12">
                      IP 주소
                    </th>
                    <th scope="col" className="px-12 py-12">
                      상세
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <AuditLogRow key={log.id} log={log} />
                  ))}
                </tbody>
              </table>
            </div>
          </AdminPanel>
        </div>
      ) : null}
      {auditLogsQuery.isSuccess && totalPages > 1 ? (
        <Pagination
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
          className="mt-20 flex justify-center"
        />
      ) : null}
      {auditLogsQuery.isSuccess ? (
        <AdminNotice className="mt-16">시각은 서버에 기록된 시각입니다.</AdminNotice>
      ) : null}
    </section>
  );
}
